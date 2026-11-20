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
  return {
    ...actual,
    Setting: TextAreaSetting,
    PluginSettingTab: fakes.FakePluginSettingTab,
  };
});

vi.mock("../providers/provider-interface", () => ({
  getProvider: vi.fn(),
  getProviderFor: vi.fn(),
  getScoutProvider: vi.fn(),
}));

import { getProvider, getProviderFor, getScoutProvider } from "../providers/provider-interface";
import {
  GStackSettingTab,
  formatFolderList,
  migrateSettings,
  modelMismatchWarning,
  parseFolderList,
  testConnection,
  validateOllamaHost,
  GStackSettings,
} from "../settings";
import { FakeSetting } from "./obsidian-fakes";

function tokens(...t: string[]) {
  return {
    stream: async function* () {
      for (const x of t) yield x;
    },
  };
}

describe("modelMismatchWarning (A34)", () => {
  it("is silent when the model matches the provider or is blank", () => {
    expect(modelMismatchWarning("claude", "claude-sonnet-4-6")).toBeNull();
    expect(modelMismatchWarning("openai", "gpt-4o")).toBeNull();
    expect(modelMismatchWarning("openai", "o3-mini")).toBeNull();
    expect(modelMismatchWarning("gemini", "gemini-2.0-flash")).toBeNull();
    expect(modelMismatchWarning("grok", "grok-2-latest")).toBeNull();
    expect(modelMismatchWarning("claude", "")).toBeNull();
    expect(modelMismatchWarning("claude-cli", "sonnet")).toBeNull(); // alias, not recognisable
    expect(modelMismatchWarning("codex-cli", "gpt-5")).toBeNull();
    expect(modelMismatchWarning("ollama", "llama3.2")).toBeNull();
  });

  it("warns when the name belongs to another vendor", () => {
    expect(modelMismatchWarning("openai", "claude-sonnet-4-6")).toMatch(/Claude model/);
    expect(modelMismatchWarning("claude", "gpt-4o")).toMatch(/OpenAI model/);
    expect(modelMismatchWarning("gemini", "grok-2-latest")).toMatch(/Grok model/);
    expect(modelMismatchWarning("grok", "gemini-2.0-flash")).toMatch(/Gemini model/);
    expect(modelMismatchWarning("gemini-cli", "claude-opus-4")).not.toBeNull();
  });

  it("warns for cloud model names on Ollama", () => {
    expect(modelMismatchWarning("ollama", "gpt-4o")).toMatch(/local models/);
  });
});

describe("validateOllamaHost (A81)", () => {
  it("accepts localhost without a warning and strips trailing slashes", () => {
    expect(validateOllamaHost("http://localhost:11434/")).toEqual({ ok: true, value: "http://localhost:11434" });
    expect(validateOllamaHost("http://127.0.0.1:11434").warning).toBeUndefined();
  });

  it("treats blank as the default", () => {
    expect(validateOllamaHost("  ")).toEqual({ ok: true, value: "http://localhost:11434" });
  });

  it("rejects a missing scheme and garbage", () => {
    expect(validateOllamaHost("localhost:11434").ok).toBe(false);
    expect(validateOllamaHost("ftp://x").ok).toBe(false);
    expect(validateOllamaHost("http://").ok).toBe(false);
  });

  it("warns about plain http to a remote machine but allows it", () => {
    const r = validateOllamaHost("http://192.168.1.20:11434");
    expect(r.ok).toBe(true);
    expect(r.warning).toMatch(/unencrypted/);
  });

  it("does not warn for https remote hosts", () => {
    const r = validateOllamaHost("https://ollama.example.com");
    expect(r).toEqual({ ok: true, value: "https://ollama.example.com" });
  });
});

describe("folder list helpers (A32)", () => {
  it("parses commas and newlines, trims, de-duplicates and strips slashes", () => {
    expect(parseFolderList("Journal, /Private/Diary/ \n Journal,,  ")).toEqual(["Journal", "Private/Diary"]);
    expect(parseFolderList("")).toEqual([]);
  });

  it("round-trips through format", () => {
    expect(parseFolderList(formatFolderList(["A", "B/C"]))).toEqual(["A", "B/C"]);
  });
});

describe("testConnection (A81)", () => {
  beforeEach(() => {
    vi.mocked(getProvider).mockReset();
    vi.mocked(getProviderFor).mockReset();
    vi.mocked(getScoutProvider).mockReset();
  });

  it("reports a missing key without any network call", async () => {
    const s = migrateSettings({ provider: "claude", scoutEnabled: false });
    const r = await testConnection(s, undefined);
    expect(r).toHaveLength(1);
    expect(r[0].level).toBe("err");
    expect(r[0].message).toMatch(/no API key/);
    expect(getProvider).not.toHaveBeenCalled();
  });

  it("does not require a key for CLI or Ollama providers", async () => {
    vi.mocked(getProvider).mockReturnValue(tokens("pong") as never);
    vi.mocked(getProviderFor).mockReturnValue(tokens("pong") as never);
    const r = await testConnection(migrateSettings({ provider: "claude-cli", scoutEnabled: false }), undefined);
    expect(r[0].level).toBe("ok");
    const o = await testConnection(migrateSettings({ provider: "ollama", scoutEnabled: false }), undefined);
    expect(o[0].level).toBe("ok");
  });

  it("tests a CLI main provider as a tool-free side run with no output cap", async () => {
    const seen: Array<Record<string, unknown>> = [];
    vi.mocked(getProviderFor).mockReturnValue({
      stream: async function* (req: Record<string, unknown>) { seen.push(req); yield "pong"; },
    } as never);
    await testConnection(migrateSettings({ provider: "codex-cli", scoutEnabled: false }), "/vault");
    expect(vi.mocked(getProviderFor).mock.calls.at(-1)).toEqual([expect.anything(), { provider: "codex-cli", purpose: "side" }, "/vault"]);
    expect(seen[0]).not.toHaveProperty("maxOutputTokens");
  });

  it("checks both the main provider and the ranking provider", async () => {
    vi.mocked(getProvider).mockReturnValue(tokens("pong") as never);
    vi.mocked(getScoutProvider).mockReturnValue(tokens("[]") as never);
    const s = migrateSettings({ provider: "claude", apiKeys: { claude: "k" }, scoutEnabled: true });
    const r = await testConnection(s, undefined);
    expect(r.map((x) => x.message.split(":")[0])).toEqual(["Main provider", "Note ranking"]);
    expect(r.every((x) => x.level === "ok")).toBe(true);
  });

  it("gives up after the timeout instead of hanging", async () => {
    vi.mocked(getProvider).mockReturnValue({
      stream: async function* () {
        await new Promise(() => undefined); // never yields
      },
    } as never);
    const s = migrateSettings({ provider: "claude", apiKeys: { claude: "k" }, scoutEnabled: false });
    const r = await testConnection(s, undefined, 30);
    expect(r[0].level).toBe("err");
    expect(r[0].message).toMatch(/too long/);
  });

  it("turns a 401 into plain words, not raw JSON", async () => {
    vi.mocked(getProvider).mockReturnValue({
      stream: async function* () {
        throw { status: 401, body: '{"error":{"message":"invalid x-api-key"}}' };
      },
    } as never);
    const s = migrateSettings({ provider: "openai", apiKeys: { openai: "bad" }, scoutEnabled: false });
    const r = await testConnection(s, undefined);
    expect(r[0].message).toMatch(/key for openai was rejected/);
    expect(r[0].message).not.toContain("{");
  });

  it("warns when the stream ends with no text", async () => {
    vi.mocked(getProvider).mockReturnValue(tokens() as never);
    const s = migrateSettings({ provider: "claude", apiKeys: { claude: "k" }, scoutEnabled: false });
    const r = await testConnection(s, undefined);
    expect(r[0].level).toBe("warn");
  });

  it("reports a ranking provider without a key", async () => {
    vi.mocked(getProviderFor).mockReturnValue(tokens("pong") as never);
    const s = migrateSettings({
      provider: "claude-cli",
      scoutEnabled: true,
      scoutProvider: "gemini",
      scoutApiKey: "",
    });
    const r = await testConnection(s, undefined);
    expect(r[1].level).toBe("err");
    expect(r[1].message).toMatch(/ranking provider/);
    expect(getScoutProvider).not.toHaveBeenCalled();
  });
});

// ── Settings tab behaviour (fake Setting) ─────────────────────────

function makePlugin(over: Partial<GStackSettings> = {}) {
  const settings = migrateSettings(over);
  return {
    settings,
    manifest: { id: "ogstack" },
    saveSettings: vi.fn().mockResolvedValue(undefined),
    scheduleSaveSettings: vi.fn(),
    flushSettings: vi.fn().mockResolvedValue(undefined),
    usesSecretStorage: vi.fn().mockReturnValue(false),
    secretStorageAvailable: vi.fn().mockReturnValue(false),
    keysLeftInFile: vi.fn().mockReturnValue(0),
    setKeysInSecretStorage: vi.fn().mockResolvedValue({ ok: true, failed: 0 }),
    installGstackSkills: vi.fn().mockResolvedValue(undefined),
  };
}

function render(plugin: ReturnType<typeof makePlugin>) {
  FakeSetting.reset();
  const app = { vault: { adapter: {} }, hotkeyManager: undefined };
  const tab = new GStackSettingTab(app as never, plugin as never);
  tab.display();
  return tab;
}

describe("GStackSettingTab", () => {
  it("shows each provider's own key and model after switching", async () => {
    const plugin = makePlugin({
      provider: "claude",
      apiKeys: { claude: "ant-key", openai: "oa-key" },
      models: { claude: "claude-sonnet-4-6", openai: "gpt-4o-mini" },
    });
    const tab = render(plugin);
    expect(FakeSetting.byName("API key").text[0].inputEl.value).toBe("ant-key");
    expect(FakeSetting.byName("Model").text[0].inputEl.value).toBe("claude-sonnet-4-6");

    await FakeSetting.byName("AI provider").dropdowns[0].choose("openai");
    expect(plugin.settings.provider).toBe("openai");
    expect(plugin.saveSettings).toHaveBeenCalled();
    // choose() triggers a re-render through this.display(); render again as Obsidian would
    FakeSetting.reset();
    tab.display();
    expect(FakeSetting.byName("API key").text[0].inputEl.value).toBe("oa-key");
    expect(FakeSetting.byName("Model").text[0].inputEl.value).toBe("gpt-4o-mini");
  });

  it("does not show a key from another provider when the new one has none", async () => {
    const plugin = makePlugin({ provider: "gemini", apiKeys: { claude: "ant-key" } });
    render(plugin);
    expect(FakeSetting.byName("API key").text[0].inputEl.value).toBe("");
  });

  it("writes typed keys and models to the per-provider maps, debounced, never the legacy fields", async () => {
    const plugin = makePlugin({ provider: "openai" });
    render(plugin);
    await FakeSetting.byName("API key").text[0].type("  sk-typed ");
    await FakeSetting.byName("Model").text[0].type("gpt-4o");
    expect(plugin.settings.apiKeys.openai).toBe("sk-typed");
    expect(plugin.settings.models.openai).toBe("gpt-4o");
    expect(plugin.settings.apiKey).toBe("");
    expect(plugin.settings.model).toBe("");
    expect(plugin.scheduleSaveSettings).toHaveBeenCalledTimes(2);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("warns on a model that belongs to another provider but still saves it", async () => {
    const plugin = makePlugin({ provider: "openai" });
    render(plugin);
    const model = FakeSetting.byName("Model");
    await model.text[0].type("claude-sonnet-4-6");
    expect(model.desc).toMatch(/looks like a Claude model/);
    expect(model.settingEl.classList.contains("mod-warning")).toBe(true);
    expect(plugin.settings.models.openai).toBe("claude-sonnet-4-6");

    await model.text[0].type("gpt-4o");
    expect(model.settingEl.classList.contains("mod-warning")).toBe(false);
  });

  it("warns on load when a saved model does not fit the provider", () => {
    const plugin = makePlugin({ provider: "openai", models: { openai: "gemini-2.0-flash" } });
    render(plugin);
    expect(FakeSetting.byName("Model").desc).toMatch(/Gemini model/);
  });

  it("rejects unsafe model names without saving", async () => {
    const plugin = makePlugin({ provider: "claude", models: { claude: "keep" } });
    render(plugin);
    await FakeSetting.byName("Model").text[0].type("bad name; rm -rf");
    expect(plugin.settings.models.claude).toBe("keep");
    expect(plugin.scheduleSaveSettings).not.toHaveBeenCalled();
  });

  it("hides the key field for providers that need none", () => {
    render(makePlugin({ provider: "claude-cli" }));
    expect(FakeSetting.byName("API key").settingEl.classList.contains("gstack-hidden")).toBe(true);
    expect(FakeSetting.byName("CLI binary path").settingEl.classList.contains("gstack-hidden")).toBe(false);
  });

  it("says keys are in secret storage when they are", () => {
    const plugin = makePlugin();
    plugin.usesSecretStorage.mockReturnValue(true);
    const tab = render(plugin);
    expect(tab.containerEl.textContent).toContain("secret storage");
    expect(tab.containerEl.textContent).not.toContain("plaintext");
  });

  it("defaults the secure key storage switch to off and accepts only a real true", () => {
    expect(migrateSettings({}).keysInSecretStorage).toBe(false);
    expect(migrateSettings({ keysInSecretStorage: true }).keysInSecretStorage).toBe(true);
    expect(migrateSettings({ keysInSecretStorage: "yes" as never }).keysInSecretStorage).toBe(false);
  });

  it("offers no toggle and explains why when this Obsidian has no secret storage", () => {
    const tab = render(makePlugin());
    expect(() => FakeSetting.byName("Keep API keys out of data.json")).toThrow();
    expect(tab.containerEl.textContent).toContain("does not offer secret storage");
    expect(tab.containerEl.textContent).toContain("Stored in data.json");
  });

  it("shows the data.json status and an off toggle when storage exists but is not used", () => {
    const plugin = makePlugin();
    plugin.secretStorageAvailable.mockReturnValue(true);
    const tab = render(plugin);
    expect(tab.containerEl.textContent).toContain("Stored in data.json");
    expect(tab.containerEl.textContent).toContain("synced with your vault");
    expect(FakeSetting.byName("Keep API keys out of data.json").toggles[0].value).toBe(false);
  });

  it("flipping the toggle moves keys through the plugin and re-renders", async () => {
    const plugin = makePlugin();
    plugin.secretStorageAvailable.mockReturnValue(true);
    const tab = render(plugin);
    const display = vi.spyOn(tab, "display");
    await FakeSetting.byName("Keep API keys out of data.json").toggles[0].flip(true);
    expect(plugin.setKeysInSecretStorage).toHaveBeenCalledWith(true);
    expect(display).toHaveBeenCalled();
  });

  it("shows the secret-storage status when it is on, and notes keys that could not move", () => {
    const plugin = makePlugin({ keysInSecretStorage: true });
    plugin.secretStorageAvailable.mockReturnValue(true);
    plugin.usesSecretStorage.mockReturnValue(true);
    const tab = render(plugin);
    expect(tab.containerEl.textContent).toContain("Stored in secret storage");
    expect(FakeSetting.byName("Keep API keys out of data.json").toggles[0].value).toBe(true);

    plugin.keysLeftInFile.mockReturnValue(2);
    const tab2 = render(plugin);
    expect(tab2.containerEl.textContent).toContain("2 keys that could not be moved");
  });

  it("reports a failed switch instead of pretending it worked", async () => {
    const plugin = makePlugin();
    plugin.secretStorageAvailable.mockReturnValue(true);
    plugin.setKeysInSecretStorage.mockResolvedValue({ ok: false, failed: 0 });
    const tab = render(plugin);
    await FakeSetting.byName("Keep API keys out of data.json").toggles[0].flip(true);
    expect(tab.containerEl.textContent).toContain("could not change");
  });

  it("explains a stale switch when storage is missing on this device", () => {
    const tab = render(makePlugin({ keysInSecretStorage: true }));
    expect(tab.containerEl.textContent).toContain("does not offer it");
  });

  it("has an Auto-insert replies toggle, off by default, that saves immediately", async () => {
    const plugin = makePlugin();
    render(plugin);
    const row = FakeSetting.byName("Auto-insert replies");
    expect(row.toggles[0].value).toBe(false);
    expect(row.desc).toMatch(/OFF \(default\)/);
    expect(row.desc).toMatch(/without you pressing Insert/);
    await row.toggles[0].flip(true);
    expect(plugin.settings.autoInsertReplies).toBe(true);
    expect(plugin.saveSettings).toHaveBeenCalled();
    await row.toggles[0].flip(false);
    expect(plugin.settings.autoInsertReplies).toBe(false);
  });

  it("warns about plaintext keys when there is no secret storage", () => {
    const tab = render(makePlugin());
    expect(tab.containerEl.textContent).toContain("plaintext");
  });

  it("validates the Ollama host: invalid is not saved, remote http warns", async () => {
    const plugin = makePlugin({ provider: "ollama" });
    render(plugin);
    const host = FakeSetting.byName("Ollama host");
    await host.text[0].type("localhost:11434");
    expect(host.desc).toMatch(/must start with http/);
    expect(plugin.settings.ollamaHost).toBe("http://localhost:11434");

    await host.text[0].type("http://10.0.0.5:11434");
    expect(host.desc).toMatch(/unencrypted/);
    expect(plugin.settings.ollamaHost).toBe("http://10.0.0.5:11434");
  });

  it("edits exclude folders and the private-note key", async () => {
    const plugin = makePlugin();
    render(plugin);
    await FakeSetting.byName("Excluded folders").text[0].type("Journal, Private/Diary");
    await FakeSetting.byName("Private-note frontmatter key").text[0].type(" secret ");
    expect(plugin.settings.excludeFolders).toEqual(["Journal", "Private/Diary"]);
    expect(plugin.settings.excludeFrontmatterKey).toBe("secret");
  });

  it("sets the send key", async () => {
    const plugin = makePlugin();
    render(plugin);
    await FakeSetting.byName("Send key").dropdowns[0].choose("mod-enter");
    expect(plugin.settings.sendKey).toBe("mod-enter");
    expect(plugin.saveSettings).toHaveBeenCalled();
  });

  it("shows a read-only hotkey hint", () => {
    render(makePlugin());
    const hint = FakeSetting.byName("Open the AI bar");
    expect(hint.desc).toContain("Show AI bar");
    expect(hint.desc).toContain("Settings → Hotkeys");
  });

  it("resets the saved bar position", async () => {
    const plugin = makePlugin({ barGeometry: { left: 1, top: 2, width: 3, height: 4 } });
    render(plugin);
    await FakeSetting.byName("Reset bar position").buttons[0].click();
    expect(plugin.settings.barGeometry).toBeUndefined();
    expect(plugin.saveSettings).toHaveBeenCalled();
  });

  it("no longer offers the misleading default output mode, and explains where replies go", () => {
    const tab = render(makePlugin());
    expect(FakeSetting.all.some((s) => s.name === "Default output mode")).toBe(false);
    expect(FakeSetting.all.some((s) => s.name === "Where replies go" && s.heading)).toBe(true);
    expect(tab.containerEl.textContent).toContain("auto_insert");
  });

  it("describes Scout in plain language and lets the model stay blank", async () => {
    const plugin = makePlugin();
    render(plugin);
    expect(FakeSetting.all.some((s) => s.name === "Smart note ranking" && s.heading)).toBe(true);
    const model = FakeSetting.byName("Ranking model");
    expect(model.text[0].inputEl.value).toBe("");
    expect(model.desc).toMatch(/blank/);
    await model.text[0].type("gpt-4o-mini");
    expect(model.settingEl.classList.contains("mod-warning")).toBe(true); // claude provider
    expect(plugin.settings.scoutModel).toBe("gpt-4o-mini");
  });

  it("debounces sliders and flushes on hide", async () => {
    const plugin = makePlugin();
    const tab = render(plugin);
    await FakeSetting.byName("Token budget").sliders[0].drag(9000);
    expect(plugin.settings.maxTokens).toBe(9000);
    expect(plugin.scheduleSaveSettings).toHaveBeenCalled();
    tab.hide();
    expect(plugin.flushSettings).toHaveBeenCalled();
  });

  it("runs the optional skill install only on click", async () => {
    const plugin = makePlugin();
    render(plugin);
    expect(plugin.installGstackSkills).not.toHaveBeenCalled();
    await FakeSetting.byName("Install gstack skills (optional)").buttons[0].click();
    expect(plugin.installGstackSkills).toHaveBeenCalledTimes(1);
  });

  it("test connection button reports the result in plain words", async () => {
    vi.mocked(getProvider).mockReturnValue(tokens("pong") as never);
    vi.mocked(getScoutProvider).mockReturnValue(tokens("[]") as never);
    const plugin = makePlugin({ provider: "claude", apiKeys: { claude: "k" } });
    const tab = render(plugin);
    await FakeSetting.byName("Test connection").buttons[0].click();
    const out = tab.containerEl.querySelector(".gstack-test-connection-result");
    expect(out?.textContent).toContain("Main provider: responded.");
    expect(out?.textContent).toContain("Note ranking: responded.");
  });
});
