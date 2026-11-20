import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const fakes = await import("./obsidian-fakes");
  // The shared fake has no textarea (the CLI environment box uses one): a chainable stub is enough here.
  class TextAreaSetting extends fakes.FakeSetting {
    addTextArea(cb: (t: Record<string, unknown>) => void): this {
      const ta: Record<string, unknown> = {};
      for (const m of ["setValue", "setPlaceholder", "setDisabled", "onChange"]) ta[m] = () => ta;
      cb(ta);
      return this;
    }
  }
  return { ...actual, Setting: TextAreaSetting, PluginSettingTab: fakes.FakePluginSettingTab };
});

vi.mock("../providers/provider-interface", () => ({
  getProvider: vi.fn(),
  getProviderFor: vi.fn(),
  getScoutProvider: vi.fn(),
}));
vi.mock("../providers/ollama", () => ({ listOllamaModels: vi.fn() }));
// Real transport module, but with spies so a test can pretend an origin needed the fallback.
vi.mock("../providers/transport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../providers/transport")>();
  return {
    ...actual,
    getTransportMode: vi.fn(actual.getTransportMode),
    resetTransportCache: vi.fn(actual.resetTransportCache),
  };
});
const desktop = vi.hoisted(() => ({ value: true }));
vi.mock("../providers/platform", () => ({
  isDesktop: () => desktop.value,
  cliUnavailableOnMobile: (p: string) => new Error(`${p} is desktop only`),
}));

import { getProviderFor, getScoutProvider } from "../providers/provider-interface";
import { listOllamaModels } from "../providers/ollama";
import { getTransportMode, resetTransportCache } from "../providers/transport";
import { GStackSettingTab, GStackSettings, migrateSettings, testProviderConnection, testScoutConnection } from "../settings";
import { contextWindowTokens, modelSuggestions, DEFAULT_MODELS, defaultScoutModel, budgetWindowTokens, CLI_PROMPT_OVERHEAD_TOKENS } from "../providers/models";
import { describeScoutChoice, estimatePrompt } from "../providers/health";
import { ProviderNetworkError } from "../providers/errors";
import { FakeSetting } from "./obsidian-fakes";

function tokens(...t: string[]) {
  return { stream: async function* () { for (const x of t) yield x; } };
}

function makePlugin(over: Partial<GStackSettings> = {}) {
  return {
    settings: migrateSettings({ scoutEnabled: false, ...over }),
    manifest: { id: "ogstack" },
    saveSettings: vi.fn().mockResolvedValue(undefined),
    scheduleSaveSettings: vi.fn(),
    flushSettings: vi.fn().mockResolvedValue(undefined),
    usesSecretStorage: vi.fn().mockReturnValue(false),
    installGstackSkills: vi.fn().mockResolvedValue(undefined),
  };
}

function render(plugin: ReturnType<typeof makePlugin>, app: Record<string, unknown> = {}) {
  FakeSetting.reset();
  const tab = new GStackSettingTab({ vault: { adapter: {} }, ...app } as never, plugin as never);
  tab.display();
  return tab;
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const optionsOf = (name: string) => Object.keys(FakeSetting.byName(name).dropdowns[0].options);

beforeEach(() => {
  desktop.value = true;
  vi.mocked(getProviderFor).mockReset();
  vi.mocked(getScoutProvider).mockReset();
  vi.mocked(listOllamaModels).mockReset();
});

describe("model picker (A68)", () => {
  it("lists the provider default and scout default, backed by DEFAULT_MODELS", () => {
    render(makePlugin({ provider: "claude" }));
    expect(optionsOf("Model list")).toEqual(["", DEFAULT_MODELS.claude, defaultScoutModel("claude")]);
    expect(FakeSetting.byName("Model list").dropdowns[0].options[""]).toContain(DEFAULT_MODELS.claude);
  });

  it("choosing fills the text field and saves, with the usual mismatch warning", async () => {
    const plugin = makePlugin({ provider: "openai" });
    render(plugin);
    const field = FakeSetting.byName("Model");
    await FakeSetting.byName("Model list").dropdowns[0].choose("gpt-4o-mini");
    expect(field.text[0].inputEl.value).toBe("gpt-4o-mini");
    expect(plugin.settings.models.openai).toBe("gpt-4o-mini");
    expect(plugin.scheduleSaveSettings).toHaveBeenCalled();
    expect(field.settingEl.classList.contains("mod-warning")).toBe(false);
  });

  it("choosing the default entry clears the override", async () => {
    const plugin = makePlugin({ provider: "claude", models: { claude: "claude-x" } });
    render(plugin);
    await FakeSetting.byName("Model list").dropdowns[0].choose("");
    expect(plugin.settings.models.claude).toBe("");
    expect(FakeSetting.byName("Model").text[0].inputEl.value).toBe("");
  });

  it("keeps a custom saved model selectable and free text still works", async () => {
    const plugin = makePlugin({ provider: "claude", models: { claude: "claude-my-own" } });
    render(plugin);
    expect(optionsOf("Model list")).toContain("claude-my-own");
    expect(FakeSetting.byName("Model list").dropdowns[0].options["claude-my-own"]).toMatch(/custom/);
    await FakeSetting.byName("Model").text[0].type("claude-typed");
    expect(plugin.settings.models.claude).toBe("claude-typed");
  });

  it("has a ranking-model picker with the scout default", async () => {
    const plugin = makePlugin({ provider: "gemini", scoutEnabled: true });
    render(plugin);
    expect(optionsOf("Ranking model list")).toContain("gemini-2.0-flash-lite");
    await FakeSetting.byName("Ranking model list").dropdowns[0].choose("gemini-2.0-flash-lite");
    expect(plugin.settings.scoutModel).toBe("gemini-2.0-flash-lite");
  });

  it("offers CLI aliases for Claude Code only; Codex and Gemini CLI have no stale hard-coded names (A22)", () => {
    render(makePlugin({ provider: "claude-cli" }));
    expect(optionsOf("Model list")).toEqual(["", "sonnet", "opus", "haiku"]);
    expect(FakeSetting.byName("Model list").dropdowns[0].options[""]).toMatch(/command-line tool/);
    for (const provider of ["codex-cli", "gemini-cli"] as const) {
      render(makePlugin({ provider }));
      expect(optionsOf("Model list")).toEqual([""]);
      expect(FakeSetting.byName("Model").text[0].placeholder).toBe("CLI default");
      expect(FakeSetting.byName("Model").desc).toMatch(/CLI's own default/);
    }
  });
});

describe("Ollama model list", () => {
  it("is not fetched until Refresh is pressed, then lists installed models", async () => {
    const plugin = makePlugin({ provider: "ollama", ollamaHost: "http://box:11434" });
    const tab = render(plugin);
    expect(listOllamaModels).not.toHaveBeenCalled();
    expect(FakeSetting.byName("Model list").desc).toMatch(/Press Refresh/);

    vi.mocked(listOllamaModels).mockResolvedValue([{ name: "qwen2.5:7b" }, { name: "llama3.1:8b" }]);
    FakeSetting.byName("Model list").buttons[0].clickCb && (await FakeSetting.byName("Model list").buttons[0].click());
    expect(listOllamaModels).toHaveBeenCalledWith("http://box:11434");
    // the tab re-rendered itself with the cached list
    const again = FakeSetting.all.filter((s) => s.name === "Model list").pop()!;
    expect(Object.keys(again.dropdowns[0].options)).toEqual(["", "qwen2.5:7b", "llama3.1:8b"]);
    expect(again.desc).toMatch(/2 models installed on http:\/\/box:11434/);
    expect(tab).toBeDefined();
  });

  it("fails gracefully: plain message, typing still allowed", async () => {
    const plugin = makePlugin({ provider: "ollama" });
    render(plugin);
    vi.mocked(listOllamaModels).mockRejectedValue(new ProviderNetworkError("ECONNREFUSED"));
    await FakeSetting.byName("Model list").buttons[0].click();
    const again = FakeSetting.all.filter((s) => s.name === "Model list").pop()!;
    expect(again.desc).toMatch(/Could not load the model list: Ollama is not reachable/);
    expect(Object.keys(again.dropdowns[0].options)).toEqual(["", DEFAULT_MODELS.ollama]);
    const field = FakeSetting.all.filter((s) => s.name === "Model").pop()!;
    await field.text[0].type("mistral");
    expect(plugin.settings.models.ollama).toBe("mistral");
  });

  it("says so when nothing is installed", async () => {
    render(makePlugin({ provider: "ollama" }));
    vi.mocked(listOllamaModels).mockResolvedValue([]);
    await FakeSetting.byName("Model list").buttons[0].click();
    expect(FakeSetting.all.filter((s) => s.name === "Model list").pop()!.desc).toMatch(/ollama pull/);
  });

  it("has no Refresh button for other providers", () => {
    render(makePlugin({ provider: "claude" }));
    expect(FakeSetting.byName("Model list").buttons).toHaveLength(0);
  });
});

describe("provider health panel (A68 enhancement)", () => {
  it("shows the main provider and any other provider that has a key, but not unused ones", () => {
    render(makePlugin({ provider: "claude", apiKeys: { claude: "k", openai: "o" } }));
    const names = FakeSetting.all.map((s) => s.name);
    expect(names).toContain("Claude (API key)");
    expect(names).toContain("OpenAI (API key)");
    expect(names).not.toContain("Gemini (API key)");
    expect(FakeSetting.byName("Claude (API key)").desc).toMatch(/Main provider\. Model: claude-sonnet/);
    expect(FakeSetting.byName("OpenAI (API key)").desc).toMatch(/Also set up/);
  });

  it("tests one provider with its own key and reports the result in words", async () => {
    vi.mocked(getProviderFor).mockReturnValue(tokens("pong") as never);
    const plugin = makePlugin({ provider: "claude", apiKeys: { claude: "k", openai: "o" } });
    render(plugin);
    const row = FakeSetting.byName("OpenAI (API key)");
    await row.buttons[0].click();
    expect(vi.mocked(getProviderFor).mock.calls[0][1]).toEqual({ provider: "openai" });
    expect(row.desc).toContain("✓ responded.");
    expect(row.buttons[0].disabled).toBe(false);
  });

  it("a failing provider is flagged without crashing", async () => {
    vi.mocked(getProviderFor).mockReturnValue({
      stream: async function* () { throw { status: 401, body: "{}" }; },
    } as never);
    const plugin = makePlugin({ provider: "claude", apiKeys: { claude: "k" } });
    render(plugin);
    const row = FakeSetting.byName("Claude (API key)");
    await row.buttons[0].click();
    expect(row.desc).toMatch(/✕ the API key for claude was rejected/);
    expect(row.settingEl.classList.contains("mod-warning")).toBe(true);
  });

  it("says which ranking model will be used, and tests the ranking provider", async () => {
    vi.mocked(getScoutProvider).mockReturnValue(tokens("[]") as never);
    const plugin = makePlugin({ provider: "claude", apiKeys: { claude: "k" }, scoutEnabled: true });
    render(plugin);
    const row = FakeSetting.byName("Note ranking model");
    expect(row.desc).toContain("claude-haiku-4-5");
    expect(row.desc).toContain("on claude");
    await row.buttons[0].click();
    expect(row.desc).toContain("Note ranking: responded.");
  });

  it("explains when ranking is off and offers no test", () => {
    render(makePlugin({ scoutEnabled: false }));
    const row = FakeSetting.byName("Note ranking model");
    expect(row.desc).toMatch(/off/);
    expect(row.buttons).toHaveLength(0);
  });

  it("shows an estimate vs the window, refined with the open note", async () => {
    const plugin = makePlugin({ provider: "claude", maxTokens: 6000 });
    const app = {
      workspace: { getActiveFile: () => ({ path: "a.md" }) },
      vault: { adapter: {}, cachedRead: async () => "word ".repeat(4000) },
    };
    render(plugin, app);
    const row = FakeSetting.byName("Request size");
    expect(row.desc).toMatch(/200,000-token window for “claude-sonnet-4-6”/);
    expect(row.desc).not.toMatch(/open note/);
    await flush();
    expect(row.desc).toMatch(/open note [\d,]+/);
  });

  it("survives having no active note", async () => {
    render(makePlugin(), { workspace: { getActiveFile: () => null } });
    await flush();
    expect(FakeSetting.byName("Request size").desc).toMatch(/window/);
  });
});

describe("provider health panel: transport mode", () => {
  it("shows streaming by default and offers no retry button", () => {
    render(makePlugin({ provider: "claude", apiKeys: { claude: "k" } }));
    const row = FakeSetting.byName("Claude (API key)");
    expect(row.desc).toContain("Connection: streaming.");
    expect(row.buttons.map((b) => b.text)).toEqual(["Test"]);
  });

  it("shows compatibility mode for the right origin and Retry streaming resets the cache", () => {
    const compat = "compatibility (non-streaming)" as const;
    vi.mocked(getTransportMode).mockImplementation((url) => (url.includes("api.openai.com") ? compat : "streaming"));
    render(makePlugin({ provider: "claude", apiKeys: { claude: "k", openai: "o" } }));
    expect(FakeSetting.byName("Claude (API key)").desc).toContain("Connection: streaming.");
    const row = FakeSetting.byName("OpenAI (API key)");
    expect(row.desc).toContain("Connection: compatibility (non-streaming).");
    expect(row.buttons.map((b) => b.text)).toEqual(["Test", "Retry streaming"]);

    vi.mocked(getTransportMode).mockReturnValue("streaming");
    void row.buttons[1].click();
    expect(resetTransportCache).toHaveBeenCalledTimes(1);
    expect(row.desc).toContain("Connection: streaming.");
    vi.mocked(getTransportMode).mockReset();
  });

  it("uses the Ollama host as its origin and leaves CLI providers without a connection line", () => {
    vi.mocked(getTransportMode).mockClear();
    render(makePlugin({ provider: "ollama", ollamaHost: "http://box:11434" }));
    expect(vi.mocked(getTransportMode).mock.calls.some(([u]) => u === "http://box:11434")).toBe(true);
    render(makePlugin({ provider: "claude-cli" }));
    expect(FakeSetting.byName("Claude Code CLI").desc).not.toContain("Connection:");
  });
});

describe("health helpers", () => {
  it("estimatePrompt flags a request that cannot fit", () => {
    const small = migrateSettings({ provider: "ollama", maxTokens: 16000, maxOutputTokens: 32768 });
    const est = estimatePrompt(small);
    expect(est.windowTokens).toBe(32768);
    expect(est.level).toBe("err");
    expect(est.text).toMatch(/more than the model can take/);
    expect(estimatePrompt(migrateSettings({ provider: "claude" })).level).toBe("ok");
  });

  it("estimatePrompt plans an unknown model against the budget window and says so", () => {
    const est = estimatePrompt(migrateSettings({ provider: "openai", models: { openai: "some-new-model" } }));
    expect(est.windowTokens).toBe(budgetWindowTokens("openai", "some-new-model"));
    expect(est.windowKnown).toBe(false);
    expect(est.text).toMatch(/isn't known/);
  });

  it("estimatePrompt uses the budget window and counts the CLI's own prompt for CLI providers (A17)", () => {
    const est = estimatePrompt(migrateSettings({ provider: "gemini-cli", maxTokens: 6000 }));
    expect(est.windowTokens).toBe(budgetWindowTokens("gemini-cli", ""));
    expect(est.promptTokens).toBeGreaterThanOrEqual(6000 + CLI_PROMPT_OVERHEAD_TOKENS);
    expect(est.text).toContain("the CLI's own prompt 25,000");
    const api = estimatePrompt(migrateSettings({ provider: "gemini", maxTokens: 6000 }));
    expect(api.text).not.toContain("the CLI's own prompt");
  });

  it("describeScoutChoice covers inherit, explicit and unknown providers", () => {
    const s = migrateSettings({ provider: "ollama", scoutEnabled: true });
    expect(describeScoutChoice(s)).toMatch(/on ollama \(same provider/);
    expect(describeScoutChoice(migrateSettings({ scoutEnabled: true, scoutProvider: "openai", scoutModel: "gpt-x" }))).toContain("“gpt-x” on openai");
    expect(describeScoutChoice(migrateSettings({ scoutEnabled: true, scoutProvider: "bogus" as never }))).toMatch(/not recognised/);
  });

  it("context windows and suggestions", () => {
    expect(contextWindowTokens("claude", "")).toBe(200_000);
    expect(contextWindowTokens("openai", "gpt-4.1-mini")).toBe(1_000_000);
    expect(contextWindowTokens("openai", "gpt-4o")).toBe(128_000);
    expect(contextWindowTokens("openai", "mystery")).toBeNull();
    expect(contextWindowTokens("claude-cli", "")).toBe(200_000);
    expect(modelSuggestions("ollama")).toEqual(["llama3.2"]);
  });
});

describe("testProviderConnection / testScoutConnection", () => {
  it("refuses a keyless cloud provider without building it", async () => {
    const r = await testProviderConnection(migrateSettings({}), "openai", undefined);
    expect(r.level).toBe("err");
    expect(r.message).toMatch(/no API key set for OpenAI/);
    expect(getProviderFor).not.toHaveBeenCalled();
  });

  it("explains CLI providers on mobile", async () => {
    desktop.value = false;
    const r = await testProviderConnection(migrateSettings({}), "claude-cli", undefined);
    expect(r.message).toMatch(/needs Obsidian Desktop/);
    expect(getProviderFor).not.toHaveBeenCalled();
  });

  it("scout test needs the ranking key when it differs from the main provider", async () => {
    const r = await testScoutConnection(migrateSettings({ provider: "claude-cli", scoutProvider: "gemini" }), undefined);
    expect(r.level).toBe("err");
    expect(getScoutProvider).not.toHaveBeenCalled();
  });
});

describe("agent token limit (per-run cap setting)", () => {
  it("defaults to no limit, accepts whole numbers and 0, rejects the rest", async () => {
    const plugin = makePlugin();
    expect(plugin.settings.agentMaxRunTokens).toBe(0);
    render(plugin);
    const row = FakeSetting.byName("Agent token limit");
    expect(row.text[0].inputEl.value).toBe("");
    await row.text[0].type("50000");
    expect(plugin.settings.agentMaxRunTokens).toBe(50000);
    await row.text[0].type("12.5");
    expect(plugin.settings.agentMaxRunTokens).toBe(50000);
    expect(row.desc).toMatch(/not saved/);
    await row.text[0].type("-3");
    expect(plugin.settings.agentMaxRunTokens).toBe(50000);
    await row.text[0].type("");
    expect(plugin.settings.agentMaxRunTokens).toBe(0);
    expect(row.settingEl.classList.contains("mod-warning")).toBe(false);
  });

  it("migrateSettings repairs a bad saved value", () => {
    expect(migrateSettings({ agentMaxRunTokens: "lots" as never }).agentMaxRunTokens).toBe(0);
    expect(migrateSettings({ agentMaxRunTokens: -4 }).agentMaxRunTokens).toBe(0);
    expect(migrateSettings({ agentMaxRunTokens: 9000.7 }).agentMaxRunTokens).toBe(9000);
  });
});

describe("output limit wording", () => {
  it("is exposed in plain words and mentions the per-skill override", () => {
    render(makePlugin());
    const row = FakeSetting.byName("Max output tokens");
    expect(row.sliders).toHaveLength(1);
    expect(row.desc).toMatch(/cut off/);
    expect(row.desc).toContain("max_output_tokens");
  });
});

describe("mobile gating of CLI providers", () => {
  it("hides CLI providers from both dropdowns and explains why", () => {
    desktop.value = false;
    const tab = render(makePlugin({ provider: "claude" }));
    const main = Object.keys(FakeSetting.byName("AI provider").dropdowns[0].options);
    expect(main).toEqual(["claude", "openai", "gemini", "grok", "ollama"]);
    const scout = Object.keys(FakeSetting.byName("Ranking provider").dropdowns[0].options);
    expect(scout).toEqual(["inherit", "claude", "openai", "gemini", "grok", "ollama"]);
    expect(tab.containerEl.textContent).toContain("only work in Obsidian Desktop");
  });

  it("keeps a saved CLI provider visible but marked, and hides its path field", () => {
    desktop.value = false;
    render(makePlugin({ provider: "claude-cli" }));
    const opts = FakeSetting.byName("AI provider").dropdowns[0].options;
    expect(opts["claude-cli"]).toMatch(/desktop only/);
    expect(FakeSetting.byName("CLI binary path").settingEl.classList.contains("gstack-hidden")).toBe(true);
    expect(FakeSetting.byName("Claude Code CLI").desc).toMatch(/Not available on mobile/);
  });

  it("shows everything on desktop with no note", () => {
    const tab = render(makePlugin({ provider: "claude" }));
    expect(Object.keys(FakeSetting.byName("AI provider").dropdowns[0].options)).toHaveLength(8);
    expect(tab.containerEl.textContent).not.toContain("only work in Obsidian Desktop");
  });
});
