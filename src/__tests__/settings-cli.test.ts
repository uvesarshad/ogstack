import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The shared fakes have no textarea, so this file extends FakeSetting with one.
vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const fakes = await import("./obsidian-fakes");
  class AreaText {
    inputEl = document.createElement("textarea");
    placeholder = "";
    disabled = false;
    changeCb: ((v: string) => unknown) | null = null;
    setValue(v: string): this { this.inputEl.value = v; return this; }
    setPlaceholder(p: string): this { this.placeholder = p; return this; }
    setDisabled(d: boolean): this { this.disabled = d; return this; }
    onChange(cb: (v: string) => unknown): this { this.changeCb = cb; return this; }
    async type(v: string): Promise<void> { this.inputEl.value = v; await this.changeCb?.(v); }
  }
  class AreaSetting extends fakes.FakeSetting {
    areas: AreaText[] = [];
    addTextArea(cb: (t: AreaText) => void): this { const t = new AreaText(); this.areas.push(t); cb(t); return this; }
  }
  return { ...actual, Setting: AreaSetting, PluginSettingTab: fakes.FakePluginSettingTab };
});

vi.mock("../providers/provider-interface", () => ({
  getProvider: vi.fn(),
  getProviderFor: vi.fn(),
  getScoutProvider: vi.fn(),
}));
vi.mock("../providers/ollama", () => ({ listOllamaModels: vi.fn() }));
vi.mock("../providers/cli/status", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../providers/cli/status")>();
  return { ...actual, getCliStatusCached: vi.fn() };
});
vi.mock("../providers/cli/binary", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../providers/cli/binary")>();
  return { ...actual, probeLoginShellPath: vi.fn(), findCliBinary: vi.fn() };
});
const desktop = vi.hoisted(() => ({ value: true }));
vi.mock("../providers/platform", () => ({
  isDesktop: () => desktop.value,
  cliUnavailableOnMobile: (p: string) => new Error(`${p} is desktop only`),
}));

import { getProviderFor } from "../providers/provider-interface";
import { getCliStatusCached, type CliStatus } from "../providers/cli/status";
import { findCliBinary, probeLoginShellPath } from "../providers/cli/binary";
import { GStackSettingTab, GStackSettings, cliPrivacyWarning, migrateSettings } from "../settings";
import { FakeSetting } from "./obsidian-fakes";
import { setLocale } from "../i18n";

interface AreaLike { inputEl: HTMLTextAreaElement; placeholder: string; disabled: boolean; type(v: string): Promise<void> }
const areaOf = (s: FakeSetting): AreaLike => (s as unknown as { areas: AreaLike[] }).areas[0];

function makePlugin(over: Partial<GStackSettings> = {}, store: { available?: boolean; inUse?: boolean } = {}) {
  return {
    settings: migrateSettings({ scoutEnabled: false, ...over }),
    manifest: { id: "ogstack" },
    saveSettings: vi.fn().mockResolvedValue(undefined),
    scheduleSaveSettings: vi.fn(),
    flushSettings: vi.fn().mockResolvedValue(undefined),
    usesSecretStorage: vi.fn().mockReturnValue(store.inUse === true),
    secretStorageAvailable: vi.fn().mockReturnValue(store.available === true),
    keysLeftInFile: vi.fn().mockReturnValue(0),
    setKeysInSecretStorage: vi.fn().mockResolvedValue({ ok: true, failed: 0 }),
    installGstackSkills: vi.fn().mockResolvedValue(undefined),
  };
}

function render(plugin: ReturnType<typeof makePlugin>) {
  FakeSetting.reset();
  const tab = new GStackSettingTab({ vault: { adapter: {} } } as never, plugin as never);
  tab.display();
  return tab;
}

const last = (name: string): FakeSetting => FakeSetting.all.filter((s) => s.name === name).pop()!;
const button = (row: FakeSetting, text: string) => {
  const b = row.buttons.find((x) => x.text === text);
  if (!b) throw new Error(`no button "${text}"; have ${row.buttons.map((x) => x.text).join(", ")}`);
  return b;
};
const hidden = (name: string): boolean => FakeSetting.byName(name).settingEl.classList.contains("gstack-hidden");

const READY: CliStatus = {
  installed: true, path: "/usr/local/bin/claude", source: "path", version: "2.1.329",
  signedIn: true, billing: "subscription", detail: "Signed in with your Claude account (max).",
};

beforeEach(() => {
  desktop.value = true;
  vi.mocked(getProviderFor).mockReset();
  vi.mocked(getCliStatusCached).mockReset();
  vi.mocked(probeLoginShellPath).mockReset();
  vi.mocked(findCliBinary).mockReset();
});

// ---------------------------------------------------------------------------
// A4: one path per CLI
// ---------------------------------------------------------------------------

describe("per-CLI binary path (A4)", () => {
  it("shows the selected CLI's own path and writes cliPaths, never the legacy cliPath", async () => {
    const plugin = makePlugin({ provider: "claude-cli", cliPaths: { "claude-cli": "/opt/claude", "codex-cli": "/opt/codex" } });
    render(plugin);
    const field = FakeSetting.byName("CLI binary path");
    expect(field.text[0].inputEl.value).toBe("/opt/claude");
    expect(field.settingEl.classList.contains("gstack-hidden")).toBe(false);

    await field.text[0].type("  /Users/me/.local/bin/claude  ");
    expect(plugin.settings.cliPaths).toEqual({ "claude-cli": "/Users/me/.local/bin/claude", "codex-cli": "/opt/codex" });
    expect(plugin.settings.cliPath).toBe("");
    expect(plugin.scheduleSaveSettings).toHaveBeenCalled();

    render(makePlugin({ provider: "codex-cli", cliPaths: { "claude-cli": "/opt/claude" } }));
    expect(FakeSetting.byName("CLI binary path").text[0].inputEl.value).toBe("");
  });

  it("clearing the field removes that CLI's entry only", async () => {
    const plugin = makePlugin({ provider: "claude-cli", cliPaths: { "claude-cli": "/opt/claude", "gemini-cli": "/opt/gemini" } });
    render(plugin);
    await FakeSetting.byName("CLI binary path").text[0].type("");
    expect(plugin.settings.cliPaths).toEqual({ "gemini-cli": "/opt/gemini" });
  });

  it("refuses a path that is another CLI's program, with a clear message, and keeps the old value", async () => {
    const plugin = makePlugin({ provider: "claude-cli", cliPaths: { "claude-cli": "/opt/claude" } });
    render(plugin);
    const field = FakeSetting.byName("CLI binary path");
    await field.text[0].type("/usr/local/bin/codex");
    expect(plugin.settings.cliPaths["claude-cli"]).toBe("/opt/claude");
    expect(field.desc).toMatch(/different CLI's program, not Claude Code CLI/);
    expect(field.desc).toMatch(/not saved/);
    expect(field.settingEl.classList.contains("mod-warning")).toBe(true);
    await field.text[0].type("C:\\npm\\Gemini.CMD");
    expect(plugin.settings.cliPaths["claude-cli"]).toBe("/opt/claude");
    await field.text[0].type("/opt/wrapper/run-claude.sh");
    expect(plugin.settings.cliPaths["claude-cli"]).toBe("/opt/wrapper/run-claude.sh");
    expect(field.settingEl.classList.contains("mod-warning")).toBe(false);
  });

  it("rejects a multi-line path", async () => {
    const plugin = makePlugin({ provider: "claude-cli" });
    render(plugin);
    await FakeSetting.byName("CLI binary path").text[0].type("claude\n--evil");
    expect(plugin.settings.cliPaths).toEqual({});
  });

  it("is hidden for API providers and on mobile", () => {
    render(makePlugin({ provider: "claude" }));
    expect(hidden("CLI binary path")).toBe(true);
    desktop.value = false;
    render(makePlugin({ provider: "codex-cli" }));
    expect(hidden("CLI binary path")).toBe(true);
  });

  it("the ranking CLI path gets the same check, and switching ranking CLI drops a path from another CLI", async () => {
    const plugin = makePlugin({ provider: "claude", scoutProvider: "codex-cli", scoutCliPath: "/opt/codex" });
    render(plugin);
    const field = FakeSetting.byName("Ranking CLI path");
    expect(field.settingEl.classList.contains("gstack-hidden")).toBe(false);
    await field.text[0].type("/x/claude");
    expect(plugin.settings.scoutCliPath).toBe("/opt/codex");
    expect(field.desc).toMatch(/not Codex CLI/);
    await field.text[0].type("/x/codex");
    expect(plugin.settings.scoutCliPath).toBe("/x/codex");

    await FakeSetting.byName("Ranking provider").dropdowns[0].choose("gemini-cli");
    expect(plugin.settings.scoutCliPath).toBe("");
  });
});

// ---------------------------------------------------------------------------
// A6: status card
// ---------------------------------------------------------------------------

describe("CLI status card (A6)", () => {
  it("starts unchecked, offers Check, Detect and a separate test message, and never checks by itself", () => {
    render(makePlugin({ provider: "claude-cli" }));
    const row = FakeSetting.byName("Claude Code CLI");
    expect(row.buttons.map((b) => b.text)).toEqual(["Check", "Detect", "Send a test message"]);
    expect(row.desc).toContain("Not checked yet");
    expect(row.desc).toContain("sends nothing to the model");
    expect(getCliStatusCached).not.toHaveBeenCalled();
    expect(getProviderFor).not.toHaveBeenCalled();
  });

  it("Check runs the free status (forced), shows version, path and billing, and remembers billing", async () => {
    vi.mocked(getCliStatusCached).mockResolvedValue(READY);
    const plugin = makePlugin({ provider: "claude-cli" });
    render(plugin);
    const row = FakeSetting.byName("Claude Code CLI");
    await button(row, "Check").click();
    expect(vi.mocked(getCliStatusCached).mock.calls[0][0]).toBe("claude-cli");
    expect(vi.mocked(getCliStatusCached).mock.calls[0][2]).toEqual({ force: true });
    expect(row.desc).toContain("✓ Installed v2.1.329 at /usr/local/bin/claude (found on your PATH)");
    expect(row.desc).toContain("Signed in with your Claude account (max).");
    expect(row.settingEl.classList.contains("mod-warning")).toBe(false);
    expect(plugin.settings.cliLastBilling["claude-cli"]).toBe("subscription");
    expect(button(row, "Check").disabled).toBe(false);
    expect(getProviderFor).not.toHaveBeenCalled(); // free: no message sent
  });

  it("warns when the CLI is billing an API key, is missing, or is signed out", async () => {
    const row = (): FakeSetting => FakeSetting.byName("Claude Code CLI");
    render(makePlugin({ provider: "claude-cli" }));
    vi.mocked(getCliStatusCached).mockResolvedValue({ ...READY, billing: "api-key", detail: "Using an API key from ANTHROPIC_API_KEY. Usage is billed to that API account, not a subscription.", fix: "Keep login-only on." });
    await button(row(), "Check").click();
    expect(row().desc).toContain("⚠ Installed");
    expect(row().desc).toContain("not a subscription");
    expect(row().settingEl.classList.contains("mod-warning")).toBe(true);

    vi.mocked(getCliStatusCached).mockResolvedValue({ installed: false, path: "", source: null, signedIn: null, billing: "unknown", detail: "Claude Code CLI wasn't found on this computer.", fix: "Install it." });
    await button(row(), "Check").click();
    expect(row().desc).toContain("✕ Not found.");
    expect(row().settingEl.classList.contains("mod-warning")).toBe(true);

    vi.mocked(getCliStatusCached).mockResolvedValue({ ...READY, signedIn: false, billing: "none", detail: "Not signed in.", fix: "Run `claude auth login`." });
    await button(row(), "Check").click();
    expect(row().desc).toContain("✕ Installed");
    expect(row().desc).toContain("claude auth login");
  });

  it("survives a failing check", async () => {
    vi.mocked(getCliStatusCached).mockRejectedValue(new Error("boom"));
    render(makePlugin({ provider: "claude-cli" }));
    const row = FakeSetting.byName("Claude Code CLI");
    await button(row, "Check").click();
    expect(row.desc).toContain("The check failed");
    expect(button(row, "Check").disabled).toBe(false);
  });

  it("Send a test message is an explicit second step: side purpose, no output cap", async () => {
    const seen: Array<Record<string, unknown>> = [];
    vi.mocked(getProviderFor).mockReturnValue({
      stream: async function* (req: Record<string, unknown>) { seen.push(req); yield "pong"; },
    } as never);
    render(makePlugin({ provider: "codex-cli" }));
    const row = FakeSetting.byName("Codex CLI");
    await button(row, "Send a test message").click();
    expect(vi.mocked(getProviderFor).mock.calls[0][1]).toEqual({ provider: "codex-cli", purpose: "side" });
    expect(seen[0]).not.toHaveProperty("maxOutputTokens");
    expect(row.desc).toContain("✓ responded.");
    expect(button(row, "Send a test message").disabled).toBe(false);
  });

  it("explains a failed test message in words", async () => {
    vi.mocked(getProviderFor).mockReturnValue({ stream: async function* () { throw new Error("CLI exploded"); } } as never);
    render(makePlugin({ provider: "gemini-cli" }));
    const row = FakeSetting.byName("Gemini CLI");
    await button(row, "Send a test message").click();
    expect(row.desc).toContain("✕");
    expect(row.settingEl.classList.contains("mod-warning")).toBe(true);
  });

  it("says the CLI needs the desktop app on mobile and offers no buttons", () => {
    desktop.value = false;
    render(makePlugin({ provider: "claude-cli" }));
    const row = FakeSetting.byName("Claude Code CLI");
    expect(row.desc).toMatch(/Not available on mobile/);
    expect(row.buttons).toHaveLength(0);
  });

  it("every CLI that is in use gets a card, including a different CLI used for ranking", () => {
    render(makePlugin({ provider: "claude-cli", scoutEnabled: true, scoutProvider: "gemini-cli" }));
    expect(FakeSetting.byName("Claude Code CLI").buttons.map((b) => b.text)).toContain("Check");
    expect(FakeSetting.byName("Gemini CLI").buttons.map((b) => b.text)).toContain("Check");
  });
});

// ---------------------------------------------------------------------------
// A5: Detect
// ---------------------------------------------------------------------------

describe("Detect (A5)", () => {
  it("probes the login shell, then offers to use a path found in a standard folder", async () => {
    vi.mocked(probeLoginShellPath).mockResolvedValue(["/Users/me/.local/bin"]);
    vi.mocked(findCliBinary).mockReturnValue({ path: "/Users/me/.local/bin/claude", source: "known-folder" });
    const plugin = makePlugin({ provider: "claude-cli" });
    render(plugin);
    const row = FakeSetting.byName("Claude Code CLI");
    expect(probeLoginShellPath).not.toHaveBeenCalled();
    await button(row, "Detect").click();
    expect(probeLoginShellPath).toHaveBeenCalledTimes(1);
    expect(vi.mocked(findCliBinary).mock.calls[0]).toEqual(["claude-cli", ""]);
    expect(row.desc).toContain("Found at /Users/me/.local/bin/claude");
    expect(row.buttons.map((b) => b.text)).toContain("Use this path");
    expect(plugin.settings.cliPaths).toEqual({}); // nothing is saved until the user agrees

    await button(row, "Use this path").click();
    expect(plugin.settings.cliPaths).toEqual({ "claude-cli": "/Users/me/.local/bin/claude" });
    expect(plugin.saveSettings).toHaveBeenCalled();
    // the tab re-rendered with the saved path in the field
    expect(last("CLI binary path").text[0].inputEl.value).toBe("/Users/me/.local/bin/claude");
  });

  it("says when nothing was found, and offers no path", async () => {
    vi.mocked(probeLoginShellPath).mockResolvedValue([]);
    vi.mocked(findCliBinary).mockReturnValue(null);
    render(makePlugin({ provider: "codex-cli" }));
    const row = FakeSetting.byName("Codex CLI");
    await button(row, "Detect").click();
    expect(row.desc).toContain("✕ Not found");
    expect(row.desc).toContain("paste the full path");
    expect(row.buttons.map((b) => b.text)).not.toContain("Use this path");
    expect(row.settingEl.classList.contains("mod-warning")).toBe(true);
  });

  it("a program already on PATH needs no path", async () => {
    vi.mocked(probeLoginShellPath).mockResolvedValue(["/usr/bin"]);
    vi.mocked(findCliBinary).mockReturnValue({ path: "/usr/bin/gemini", source: "path" });
    render(makePlugin({ provider: "gemini-cli" }));
    const row = FakeSetting.byName("Gemini CLI");
    await button(row, "Detect").click();
    expect(row.desc).toContain("Nothing to set");
    expect(row.buttons.map((b) => b.text)).not.toContain("Use this path");
  });

  it("survives a failing probe", async () => {
    vi.mocked(probeLoginShellPath).mockRejectedValue(new Error("no shell"));
    render(makePlugin({ provider: "claude-cli" }));
    const row = FakeSetting.byName("Claude Code CLI");
    await button(row, "Detect").click();
    expect(row.desc).toContain("Detect failed");
    expect(button(row, "Detect").disabled).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// A1 / A2: safety switches
// ---------------------------------------------------------------------------

const DIRECT = "Let the CLI edit files directly (not protected by ogstack's write gate)";
const LOGIN_ONLY = "Use the CLI's own login only (ignore API keys in the environment)";

describe("direct edits switch (A1)", () => {
  it("is shown for CLI providers, off by default, and says what it does and does not protect", () => {
    const plugin = makePlugin({ provider: "claude-cli" });
    render(plugin);
    const row = FakeSetting.byName(DIRECT);
    expect(row.toggles[0].value).toBe(false);
    expect(plugin.settings.cliDirectEdits).toBe(false);
    expect(row.desc).toMatch(/Only Claude Code can edit/);
    expect(row.desc).toMatch(/never edits Obsidian's settings folder, _agent or excluded folders/);
    expect(row.desc).toMatch(/no diff approval and no snapshot/);
    expect(row.desc).toMatch(/Allow agent file writes/);
    expect(row.desc).toMatch(/Codex CLI and Gemini CLI always stay read-only/);
  });

  it("is not shown for API providers, unless it is already on", () => {
    render(makePlugin({ provider: "claude" }));
    expect(() => FakeSetting.byName(DIRECT)).toThrow();
    render(makePlugin({ provider: "claude", cliDirectEdits: true }));
    expect(FakeSetting.byName(DIRECT).toggles[0].value).toBe(true);
    desktop.value = false;
    render(makePlugin({ provider: "claude-cli" }));
    expect(() => FakeSetting.byName(DIRECT)).toThrow();
  });

  it("saves the choice and warns until Allow agent file writes and a folder are set", async () => {
    const plugin = makePlugin({ provider: "claude-cli" });
    render(plugin);
    const row = FakeSetting.byName(DIRECT);
    await row.toggles[0].flip(true);
    expect(plugin.settings.cliDirectEdits).toBe(true);
    expect(plugin.saveSettings).toHaveBeenCalled();
    expect(row.desc).toContain("Not active yet: turn on “Allow agent file writes” and add at least one folder below");
    expect(row.settingEl.classList.contains("mod-warning")).toBe(true);

    await FakeSetting.byName("Allow agent file writes").toggles[0].flip(true);
    expect(row.desc).toContain("Not active yet: add at least one folder below");
    expect(row.desc).not.toContain("Allow agent file writes” and");

    await FakeSetting.byName("Folders agents may write to").text[0].type("Drafts");
    expect(row.desc).not.toContain("Not active yet");
    expect(row.settingEl.classList.contains("mod-warning")).toBe(false);

    await row.toggles[0].flip(false);
    expect(plugin.settings.cliDirectEdits).toBe(false);
  });

  it("rewrites the write-gate switch so it says what really happens", () => {
    render(makePlugin({ provider: "claude" }));
    const desc = FakeSetting.byName("Allow agent file writes").desc;
    expect(desc).toMatch(/approval/);
    expect(desc).toMatch(/snapshot/);
    expect(desc).toMatch(/API provider or Ollama/);
    expect(desc).toMatch(/Let the CLI edit files directly/);
    expect(desc).not.toMatch(/write_note and append_note/);
  });
});

describe("login-only switch (A2)", () => {
  it("is on by default, explains why in one sentence, and saves a change", async () => {
    const plugin = makePlugin({ provider: "codex-cli" });
    render(plugin);
    const row = FakeSetting.byName(LOGIN_ONLY);
    expect(row.toggles[0].value).toBe(true);
    expect(row.desc).toMatch(/API key is set in your environment/);
    expect(row.desc).toMatch(/charge that key instead of the account you signed in with/);
    await row.toggles[0].flip(false);
    expect(plugin.settings.cliLoginOnly).toBe(false);
    expect(plugin.saveSettings).toHaveBeenCalled();
  });

  it("is not shown for API providers", () => {
    render(makePlugin({ provider: "openai" }));
    expect(() => FakeSetting.byName(LOGIN_ONLY)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// A3 wording, A8 privacy text, A15 hint
// ---------------------------------------------------------------------------

describe("wording and privacy text (A3, A8)", () => {
  it("labels the CLI providers without '(subscription)' and describes who bills and whose terms apply", () => {
    render(makePlugin({ provider: "claude-cli" }));
    const labels = Object.values(FakeSetting.byName("AI provider").dropdowns[0].options);
    expect(labels).toContain("Claude Code CLI");
    expect(labels).toContain("Codex CLI");
    expect(labels).toContain("Gemini CLI");
    expect(labels.join(" ")).not.toMatch(/subscription/i);
    const desc = FakeSetting.byName("API key").desc;
    expect(desc).toContain("the account it is signed in to");
    expect(desc).toContain("terms and usage limits apply");
    expect(desc).not.toMatch(/subscription/i);
  });

  it("shows the right privacy limits per CLI", () => {
    expect(cliPrivacyWarning("claude-cli")).toMatch(/Excluded folders, Obsidian's settings folder and ogstack's chat and snapshot folders are blocked/);
    expect(cliPrivacyWarning("claude-cli")).toMatch(/per-note frontmatter exclusion can't be enforced/);
    expect(cliPrivacyWarning("codex-cli")).toBe(
      "Private-folder exclusions can't be enforced inside Codex CLI: it can read any file in your vault (Codex can also read outside it)."
    );
    expect(cliPrivacyWarning("gemini-cli")).toBe(
      "Private-folder exclusions can't be enforced inside Gemini CLI: it can read any file in your vault."
    );
  });

  it("puts that text in the settings for a CLI provider only", () => {
    const tab = render(makePlugin({ provider: "gemini-cli" }));
    expect(tab.containerEl.textContent).toContain("can read any file in your vault");
    const api = render(makePlugin({ provider: "claude" }));
    expect(api.containerEl.textContent).not.toContain("can read any file in your vault");
  });

  it("recommends secret storage near the key-storage setting when a CLI is selected", () => {
    const withStore = render(makePlugin({ provider: "claude-cli" }, { available: true }));
    expect(withStore.containerEl.textContent).toContain("Secret storage is recommended");
    const noStore = render(makePlugin({ provider: "claude-cli" }, { available: false }));
    expect(noStore.containerEl.textContent).toContain("which this Obsidian does not offer");
    const api = render(makePlugin({ provider: "claude" }, { available: true }));
    expect(api.containerEl.textContent).not.toContain("Secret storage is recommended");
  });

  it("describes the main Test connection as one message through the CLI", () => {
    render(makePlugin({ provider: "claude-cli" }));
    const desc = FakeSetting.byName("Test connection").desc;
    expect(desc).toMatch(/60 seconds/);
    expect(desc).toMatch(/uses a little of the account/);
    expect(desc).toMatch(/click Check/);
  });
});

describe("ranking with a CLI (A15)", () => {
  const HINT = "Ranking would run through";

  it("recommends an API or Ollama ranking model when the ranking inherits a CLI main provider", () => {
    const tab = render(makePlugin({ provider: "claude-cli", scoutEnabled: true }));
    expect(tab.containerEl.textContent).toContain(`${HINT} Claude Code CLI`);
    expect(tab.containerEl.textContent).toContain("or Ollama");
  });

  it("also fires for an explicitly chosen ranking CLI, and stays quiet otherwise", () => {
    expect(render(makePlugin({ provider: "claude", scoutEnabled: true, scoutProvider: "codex-cli" })).containerEl.textContent).toContain(`${HINT} Codex CLI`);
    expect(render(makePlugin({ provider: "claude-cli", scoutEnabled: true, scoutProvider: "gemini" })).containerEl.textContent).not.toContain(HINT);
    expect(render(makePlugin({ provider: "claude-cli", scoutEnabled: false })).containerEl.textContent).not.toContain(HINT);
    desktop.value = false;
    expect(render(makePlugin({ provider: "claude-cli", scoutEnabled: true })).containerEl.textContent).not.toContain(HINT);
  });
});

// ---------------------------------------------------------------------------
// Environment box
// ---------------------------------------------------------------------------

describe("per-CLI environment box", () => {
  const NAME = "Environment variables for Claude Code CLI (advanced)";

  it("is enabled only with secret storage on, shows the saved lines, and saves what is typed", async () => {
    const plugin = makePlugin({ provider: "claude-cli", cliEnv: { "claude-cli": "HTTPS_PROXY=http://p:3128", "codex-cli": "OTHER=1" } }, { available: true, inUse: true });
    render(plugin);
    const row = FakeSetting.byName(NAME);
    const area = areaOf(row);
    expect(area.disabled).toBe(false);
    expect(area.inputEl.value).toBe("HTTPS_PROXY=http://p:3128");
    expect(row.desc).toMatch(/KEY=VALUE/);
    expect(row.desc).toMatch(/secret storage only, never in data\.json/);
    expect(row.desc).toMatch(/ANTHROPIC_API_KEY/);
    await area.type("HTTPS_PROXY=http://p:3128\nNO_PROXY=localhost");
    expect(plugin.settings.cliEnv).toEqual({ "claude-cli": "HTTPS_PROXY=http://p:3128\nNO_PROXY=localhost", "codex-cli": "OTHER=1" });
    expect(plugin.scheduleSaveSettings).toHaveBeenCalled();
  });

  it("is disabled, with the reason, when the key-storage switch is off", () => {
    render(makePlugin({ provider: "claude-cli" }, { available: true, inUse: false }));
    const row = FakeSetting.byName(NAME);
    expect(areaOf(row).disabled).toBe(true);
    expect(row.desc).toContain("turn on “Keep API keys out of data.json”");
  });

  it("is disabled, with the reason, when this Obsidian has no secret storage", () => {
    render(makePlugin({ provider: "claude-cli" }, { available: false }));
    const row = FakeSetting.byName(NAME);
    expect(areaOf(row).disabled).toBe(true);
    expect(row.desc).toContain("does not offer secret storage");
  });

  it("is per CLI and absent for API providers", () => {
    render(makePlugin({ provider: "codex-cli", cliEnv: { "claude-cli": "A=1", "codex-cli": "B=2" } }, { available: true, inUse: true }));
    expect(areaOf(FakeSetting.byName("Environment variables for Codex CLI (advanced)")).inputEl.value).toBe("B=2");
    render(makePlugin({ provider: "claude" }, { available: true, inUse: true }));
    expect(() => FakeSetting.byName(NAME)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Translated text (src/i18n): English stays the default, German swaps the copy
// ---------------------------------------------------------------------------

describe("CLI settings in German", () => {
  beforeEach(() => setLocale("de"));
  afterEach(() => setLocale("en"));

  it("translates the CLI path row, switches, privacy text and environment box", () => {
    render(makePlugin({ provider: "claude-cli" }, { available: true, inUse: true }));
    expect(FakeSetting.byName("Pfad zur CLI").desc).toContain("Leer lassen: ogstack sucht im PATH");
    expect(FakeSetting.byName("Pfad zur CLI").text[0].placeholder).toBe("automatisch erkennen");
    const loginOnly = FakeSetting.byName("Nur die eigene Anmeldung der CLI verwenden (API-Schlüssel in der Umgebung ignorieren)");
    expect(loginOnly.desc).toContain("Empfohlen.");
    expect(FakeSetting.byName("Umgebungsvariablen für Claude Code CLI (erweitert)").desc).toContain("Ein KEY=VALUE pro Zeile");
    expect(FakeSetting.byName("CLI darf Dateien direkt bearbeiten (nicht durch das Schreib-Gate von ogstack geschützt)").desc).toContain("Standardmäßig aus");
    expect(FakeSetting.byName("API key").desc).toContain("Nutzt die installierte Claude Code CLI");
    expect(cliPrivacyWarning("codex-cli")).toBe(
      "Ausschlüsse privater Ordner lassen sich innerhalb von Codex CLI nicht durchsetzen: Sie kann jede Datei im Tresor lesen (Codex kann auch außerhalb lesen)."
    );
  });

  it("translates the status card and its notes, and keeps the buttons working", async () => {
    vi.mocked(probeLoginShellPath).mockResolvedValue(["/Users/me/.local/bin"]);
    vi.mocked(findCliBinary).mockReturnValue({ path: "/Users/me/.local/bin/claude", source: "known-folder" });
    const plugin = makePlugin({ provider: "claude-cli" });
    render(plugin);
    const row = FakeSetting.byName("Claude Code CLI");
    expect(row.buttons.map((b) => b.text)).toEqual(["Prüfen", "Erkennen", "Testnachricht senden"]);
    expect(row.desc).toContain("Hauptanbieter.");
    expect(row.desc).toContain("Noch nicht geprüft");

    await button(row, "Erkennen").click();
    expect(row.desc).toContain("Gefunden unter /Users/me/.local/bin/claude");
    await button(row, "Diesen Pfad verwenden").click();
    expect(plugin.settings.cliPaths).toEqual({ "claude-cli": "/Users/me/.local/bin/claude" });
  });

  it("says in German when nothing was found", async () => {
    vi.mocked(probeLoginShellPath).mockResolvedValue([]);
    vi.mocked(findCliBinary).mockReturnValue(null);
    render(makePlugin({ provider: "codex-cli" }));
    const row = FakeSetting.byName("Codex CLI");
    await button(row, "Erkennen").click();
    expect(row.desc).toContain("✕ In den üblichen Installationsordnern nicht gefunden. Codex CLI installieren");
    expect(row.settingEl.classList.contains("mod-warning")).toBe(true);
  });
});
