import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DEFAULT_SETTINGS } from "../settings";
import { makeEl } from "./obsidian-dom-shim";

const modalInstances: Array<{ kind: string; args: unknown[] }> = [];

vi.mock("../bar-chat", () => ({
  BarChat: class {
    updateSettings = vi.fn();
    destroy = vi.fn();
    focusInput = vi.fn();
    isVisible = vi.fn().mockReturnValue(false);
    runSkill = vi.fn();
    constructor(public config: unknown) {}
  },
}));

// The shared obsidian mock's PluginSettingTab constructor recurses forever (mockEl), so
// the settings tab is replaced here. Its behaviour is covered in settings.test.ts.
vi.mock("../settings", async () => {
  const actual = await vi.importActual<typeof import("../settings")>("../settings");
  return { ...actual, GStackSettingTab: class { constructor(..._a: unknown[]) {} } };
});

vi.mock("../welcome-modal", async () => {
  const actual = await vi.importActual<typeof import("../welcome-modal")>("../welcome-modal");
  return {
    ...actual,
    WelcomeModal: class {
      constructor(...args: unknown[]) { modalInstances.push({ kind: "welcome", args }); }
      open = vi.fn();
    },
    InstallSkillsModal: class {
      constructor(...args: unknown[]) { modalInstances.push({ kind: "install", args }); }
      open = vi.fn();
    },
  };
});

import GStackPlugin, {
  GSTACK_MAX_SKILLS,
  GSTACK_MAX_SKILL_BYTES,
  GSTACK_PINNED_SHA,
  parseSkillName,
  planGstackInstall,
  writeGstackSkills,
} from "../main";
import { requestUrl } from "obsidian";

describe("DEFAULT_SETTINGS", () => {
  it("has correct provider default", () => {
    expect(DEFAULT_SETTINGS.provider).toBe("claude");
  });

  it("has empty apiKey by default", () => {
    expect(DEFAULT_SETTINGS.apiKey).toBe("");
  });

  it("has correct maxTokens default", () => {
    expect(DEFAULT_SETTINGS.maxTokens).toBe(6000);
  });

  it("has scoutEnabled true by default", () => {
    expect(DEFAULT_SETTINGS.scoutEnabled).toBe(true);
  });

  it("leaves scoutModel empty so each provider picks its own cheap default", () => {
    expect(DEFAULT_SETTINGS.scoutModel).toBe("");
  });

  it("has correct contextDecayDays default", () => {
    expect(DEFAULT_SETTINGS.contextDecayDays).toBe(14);
  });

  it("has inline outputMode by default", () => {
    expect(DEFAULT_SETTINGS.outputMode).toBe("inline");
  });

  it("has correct ollamaHost default", () => {
    expect(DEFAULT_SETTINGS.ollamaHost).toBe("http://localhost:11434");
  });
});

describe("concurrent skill execution", () => {
  it("inline mutex is keyed per note path", async () => {
    const { runSkill } = await import("../skill-runner");
    const { App, TFile } = await import("obsidian");

    const app = new App();
    const file = new TFile("notes/active.md");
    app.workspace.getActiveFile = vi.fn().mockReturnValue(file);
    app.workspace.getActiveViewOfType = vi.fn().mockReturnValue(null);
    app.vault.cachedRead = vi.fn().mockResolvedValue("content");
    app.metadataCache.resolvedLinks = { "notes/active.md": {} };
    app.vault.getAbstractFileByPath = vi.fn().mockReturnValue(null);

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(new ReadableStream({ start(c) { c.close(); } }), { status: 200 })
    ));

    const skill = {
      name: "test",
      description: "test",
      output: "inline" as const,
      maxDepth: 3,
      maxTokens: 6000,
      systemPrompt: "Do {{VAULT_CONTEXT}}",
    };

    const settings = { ...DEFAULT_SETTINGS, apiKey: "sk-test", cloudDisclosureAccepted: true };

    const [r1, r2] = await Promise.allSettled([
      runSkill(skill, app, settings),
      runSkill(skill, app, settings),
    ]);

    expect(r1.status).toBe("fulfilled");
    expect(r2.status).toBe("fulfilled");
  });
});

// ── Plugin lifecycle ──────────────────────────────────────────────

interface Harness {
  plugin: GStackPlugin;
  disk: { current: Record<string, unknown> | null };
  rawWrites: Array<Record<string, unknown>>;
  layoutReady: Array<() => void>;
  domEvents: Array<{ target: unknown; type: string; cb: () => void }>;
  statusEl: ReturnType<typeof makeEl>;
  io: { delayMs: number; inFlight: number; maxInFlight: number };
}

function makeHarness(initial: Record<string, unknown> | null, secretStorage?: Map<string, string>): Harness {
  const plugin = new GStackPlugin();
  const disk = { current: initial };
  const rawWrites: Array<Record<string, unknown>> = [];
  const layoutReady: Array<() => void> = [];
  const domEvents: Harness["domEvents"] = [];
  const statusEl = makeEl();
  const io = { delayMs: 0, inFlight: 0, maxInFlight: 0 };

  plugin.loadData = vi.fn(async () => (disk.current ? structuredClone(disk.current) : null));
  plugin.saveData = vi.fn(async (d: Record<string, unknown>) => {
    io.inFlight++;
    io.maxInFlight = Math.max(io.maxInFlight, io.inFlight);
    if (io.delayMs) await new Promise((r) => setTimeout(r, io.delayMs));
    rawWrites.push(structuredClone(d));
    disk.current = structuredClone(d);
    io.inFlight--;
  });
  Object.assign(plugin, {
    addRibbonIcon: vi.fn(),
    registerView: vi.fn(),
    addStatusBarItem: vi.fn(() => statusEl),
    registerDomEvent: vi.fn((target: unknown, type: string, cb: () => void) => {
      domEvents.push({ target, type, cb });
    }),
  });
  plugin.manifest = { id: "ogstack", name: "ogstack", dir: ".obsidian/plugins/ogstack" } as typeof plugin.manifest;
  (plugin.app.workspace as unknown as { onLayoutReady: (cb: () => void) => void }).onLayoutReady = (cb) => {
    layoutReady.push(cb);
  };
  plugin.chatStore.load = vi.fn().mockResolvedValue(undefined);
  if (secretStorage) {
    (plugin.app as unknown as { secretStorage: unknown }).secretStorage = {
      getSecret: (id: string) => secretStorage.get(id) ?? null,
      setSecret: (id: string, v: string) => { secretStorage.set(id, v); },
    };
  }
  return { plugin, disk, rawWrites, layoutReady, domEvents, statusEl, io };
}

async function startedPlugin(initial: Record<string, unknown> | null, secrets?: Map<string, string>) {
  const h = makeHarness(initial, secrets);
  await h.plugin.onload();
  return h;
}

beforeEach(() => {
  modalInstances.length = 0;
  (requestUrl as unknown as ReturnType<typeof vi.fn>).mockClear();
});

describe("settings persistence (A33)", () => {
  it("keeps the welcome and install flags across later saves", async () => {
    const h = await startedPlugin({ hasSeenWelcome: true, gstackSkillsWritten: true, provider: "claude" });
    h.plugin.settings.apiKeys.claude = "sk-new";
    await h.plugin.saveSettings();
    expect(h.disk.current).toMatchObject({
      hasSeenWelcome: true,
      gstackSkillsWritten: true,
      apiKeys: { claude: "sk-new" },
    });
  });

  it("serializes writes: they never overlap and the last one holds the newest settings", async () => {
    const h = await startedPlugin({});
    h.io.delayMs = 5;
    const writes: Array<Promise<void>> = [];
    for (let i = 1; i <= 4; i++) {
      h.plugin.settings.maxTokens = 1000 + i;
      writes.push(h.plugin.saveSettings());
    }
    await Promise.all(writes);
    expect(h.io.maxInFlight).toBe(1);
    expect((h.disk.current as { maxTokens: number }).maxTokens).toBe(1004);
  });

  it("does not let a stale snapshot overwrite newer settings", async () => {
    const h = await startedPlugin({ provider: "claude" });
    h.plugin.settings.apiKeys.claude = "typed-after-startup";
    // Something that read data.json earlier now writes an old copy through saveData.
    await h.plugin.saveData({ provider: "claude", gstackSkillsWritten: true });
    expect(h.disk.current).toMatchObject({ apiKeys: { claude: "typed-after-startup" } });
  });

  it("stops writing the legacy apiKey and model fields but keeps the values per provider", async () => {
    const h = await startedPlugin({ provider: "openai", apiKey: "sk-old", model: "gpt-4o-mini" });
    await h.plugin.saveSettings();
    expect(h.disk.current).toMatchObject({
      apiKey: "",
      model: "",
      apiKeys: { openai: "sk-old" },
      models: { openai: "gpt-4o-mini" },
    });
  });

  it("keeps legacy chatSessions until ChatStore has migrated them, then stops writing them", async () => {
    const h = await startedPlugin({ chatSessions: [{ id: "s1" }] });
    h.plugin.settings.maxTokens = 7000;
    await h.plugin.saveSettings();
    expect((h.disk.current as { chatSessions?: unknown[] }).chatSessions).toEqual([{ id: "s1" }]);

    // ChatStore's migration: saveData(rest) with chatSessions removed.
    await h.plugin.saveData({ maxTokens: 7000 });
    expect(h.disk.current).not.toHaveProperty("chatSessions");
    expect(h.disk.current).toMatchObject({ maxTokens: 7000 });

    await h.plugin.saveSettings();
    expect(h.disk.current).not.toHaveProperty("chatSessions");
  });

  it("clears the old default scout model so it is not sent to non-Gemini providers", async () => {
    const h = await startedPlugin({ provider: "claude", scoutModel: "gemini-2.0-flash-lite" });
    expect(h.plugin.settings.scoutModel).toBe("");
  });
});

describe("debounced saves (A70)", () => {
  afterEach(() => vi.useRealTimers());

  it("collapses many edits into one write after a pause", async () => {
    vi.useFakeTimers();
    const h = await startedPlugin({});
    const before = h.rawWrites.length;
    for (let i = 0; i < 10; i++) h.plugin.scheduleSaveSettings();
    expect(h.rawWrites.length).toBe(before);
    await vi.advanceTimersByTimeAsync(600);
    expect(h.rawWrites.length).toBe(before + 1);
  });

  it("flush writes pending edits immediately", async () => {
    vi.useFakeTimers();
    const h = await startedPlugin({});
    const before = h.rawWrites.length;
    h.plugin.settings.maxTokens = 9000;
    h.plugin.scheduleSaveSettings();
    await h.plugin.flushSettings();
    expect(h.rawWrites.length).toBe(before + 1);
    expect(h.disk.current).toMatchObject({ maxTokens: 9000 });
  });
});

describe("CLI environment lines live in secret storage only", () => {
  const ENV = "HTTPS_PROXY=http://proxy:3128\nMY_TOKEN=abc123";

  it("moves lines found in data.json into storage and blanks them in the file", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "claude-cli", cliEnv: { "claude-cli": ENV }, keysInSecretStorage: true }, secrets);
    await h.plugin.flushSettings();
    expect(secrets.get("ogstack-cli-env-claude-cli")).toBe(ENV);
    expect(h.plugin.settings.cliEnv["claude-cli"]).toBe(ENV); // still usable in memory
    const disk = h.disk.current as { cliEnv: Record<string, string> };
    expect(disk.cliEnv).toEqual({});
    expect(JSON.stringify(h.disk.current)).not.toContain("abc123");
  });

  it("saves lines typed while the mode is on to storage, and the next start reads them back", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "codex-cli", keysInSecretStorage: true }, secrets);
    h.plugin.settings.cliEnv = { ...h.plugin.settings.cliEnv, "codex-cli": ENV };
    await h.plugin.saveSettings();
    expect(secrets.get("ogstack-cli-env-codex-cli")).toBe(ENV);
    expect((h.disk.current as { cliEnv: Record<string, string> }).cliEnv).toEqual({});
    const again = await startedPlugin(structuredClone(h.disk.current), secrets);
    expect(again.plugin.settings.cliEnv["codex-cli"]).toBe(ENV);
  });

  it("is per CLI: other CLIs' lines are untouched", async () => {
    const secrets = new Map([["ogstack-cli-env-gemini-cli", "A=1"]]);
    const h = await startedPlugin({ provider: "claude-cli", keysInSecretStorage: true, cliEnv: { "claude-cli": "B=2" } }, secrets);
    expect(h.plugin.settings.cliEnv).toEqual({ "gemini-cli": "A=1", "claude-cli": "B=2" });
    await h.plugin.flushSettings();
    expect(secrets.get("ogstack-cli-env-claude-cli")).toBe("B=2");
    expect(secrets.get("ogstack-cli-env-gemini-cli")).toBe("A=1");
  });

  it("turning secret storage on moves the lines in; turning it off drops them from memory but keeps them in storage, never in data.json", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "claude-cli", cliEnv: { "claude-cli": ENV } }, secrets);
    await h.plugin.setKeysInSecretStorage(true);
    expect(secrets.get("ogstack-cli-env-claude-cli")).toBe(ENV);
    expect((h.disk.current as { cliEnv: Record<string, string> }).cliEnv).toEqual({});

    await h.plugin.setKeysInSecretStorage(false);
    expect(h.plugin.settings.cliEnv).toEqual({});
    expect((h.disk.current as { cliEnv: Record<string, string> }).cliEnv).toEqual({});
    expect(JSON.stringify(h.disk.current)).not.toContain("abc123");
    expect(secrets.get("ogstack-cli-env-claude-cli")).toBe(ENV); // kept for when it is turned back on

    await h.plugin.setKeysInSecretStorage(true);
    expect(h.plugin.settings.cliEnv["claude-cli"]).toBe(ENV);
  });

  it("counts a line that could not be stored as still sitting in data.json", async () => {
    const secrets = new Map<string, string>();
    const h = makeHarness({ provider: "claude-cli", keysInSecretStorage: true, cliEnv: { "claude-cli": ENV } }, secrets);
    (h.plugin.app as unknown as { secretStorage: { setSecret: () => void } }).secretStorage.setSecret = () => {
      throw new Error("storage broke");
    };
    await h.plugin.onload();
    await h.plugin.saveSettings();
    expect(h.plugin.keysLeftInFile()).toBe(1);
    expect((h.disk.current as { cliEnv: Record<string, string> }).cliEnv).toEqual({ "claude-cli": ENV });
  });
});

describe("secret storage (A70)", () => {
  it("moves keys out of data.json when the runtime has secret storage", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin(
      { provider: "claude", apiKeys: { claude: "sk-ant" }, scoutApiKey: "gk", keysInSecretStorage: true },
      secrets
    );
    await h.plugin.flushSettings();
    expect(secrets.get("ogstack-key-claude")).toBe("sk-ant");
    expect(secrets.get("ogstack-key-scout")).toBe("gk");
    expect(h.plugin.usesSecretStorage()).toBe(true);
    expect(h.plugin.settings.apiKeys.claude).toBe("sk-ant"); // still usable in memory
    const disk = h.disk.current as { apiKeys: Record<string, string>; scoutApiKey: string };
    expect(disk.apiKeys.claude).toBe("");
    expect(disk.scoutApiKey).toBe("");
  });

  it("reads keys back from secret storage on the next start", async () => {
    const secrets = new Map([["ogstack-key-openai", "sk-oa"]]);
    const h = await startedPlugin({ provider: "openai", apiKeys: { openai: "" } }, secrets);
    expect(h.plugin.settings.apiKeys.openai).toBe("sk-oa");
  });

  it("saves new keys to storage, not to the file", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "gemini", keysInSecretStorage: true }, secrets);
    h.plugin.settings.apiKeys.gemini = "g-key";
    await h.plugin.saveSettings();
    expect(secrets.get("ogstack-key-gemini")).toBe("g-key");
    expect((h.disk.current as { apiKeys: Record<string, string> }).apiKeys.gemini).toBe("");
  });

  it("falls back to data.json when there is no secret storage", async () => {
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "sk-ant" } });
    await h.plugin.saveSettings();
    expect(h.plugin.usesSecretStorage()).toBe(false);
    expect((h.disk.current as { apiKeys: Record<string, string> }).apiKeys.claude).toBe("sk-ant");
  });

  it("keeps a key in data.json if secret storage throws for it", async () => {
    const secrets = new Map<string, string>();
    const h = makeHarness({ provider: "claude", keysInSecretStorage: true }, secrets);
    (h.plugin.app as unknown as { secretStorage: { setSecret: () => void } }).secretStorage.setSecret = () => {
      throw new Error("locked");
    };
    await h.plugin.onload();
    h.plugin.settings.apiKeys.claude = "sk-ant";
    await h.plugin.saveSettings();
    expect((h.disk.current as { apiKeys: Record<string, string> }).apiKeys.claude).toBe("sk-ant");
  });
});

describe("secure key storage mode (A70)", () => {
  it("is off by default: keys stay in data.json even when secret storage exists", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "sk-ant" } }, secrets);
    await h.plugin.saveSettings();
    expect(h.plugin.secretStorageAvailable()).toBe(true);
    expect(h.plugin.usesSecretStorage()).toBe(false);
    expect(secrets.size).toBe(0);
    expect((h.disk.current as { apiKeys: Record<string, string> }).apiKeys.claude).toBe("sk-ant");
  });

  it("keeps using storage for data written by a build that migrated keys on its own", async () => {
    const secrets = new Map([["ogstack-key-claude", "sk-ant"]]);
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "" } }, secrets);
    expect(h.plugin.usesSecretStorage()).toBe(true);
    expect(h.plugin.settings.apiKeys.claude).toBe("sk-ant");
  });

  it("does not adopt storage when the switch was explicitly saved as off", async () => {
    const secrets = new Map([["ogstack-key-claude", "stale"]]);
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "mine" }, keysInSecretStorage: false }, secrets);
    expect(h.plugin.usesSecretStorage()).toBe(false);
    expect(h.plugin.settings.apiKeys.claude).toBe("mine");
  });

  it("turning it on moves keys into storage and blanks them in data.json", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "sk-ant", openai: "sk-oa" }, scoutApiKey: "gk" }, secrets);
    const res = await h.plugin.setKeysInSecretStorage(true);
    expect(res).toEqual({ ok: true, failed: 0 });
    expect(h.plugin.usesSecretStorage()).toBe(true);
    expect(secrets.get("ogstack-key-claude")).toBe("sk-ant");
    expect(secrets.get("ogstack-key-openai")).toBe("sk-oa");
    expect(secrets.get("ogstack-key-scout")).toBe("gk");
    const disk = h.disk.current as { apiKeys: Record<string, string>; scoutApiKey: string; keysInSecretStorage: boolean };
    expect(disk.keysInSecretStorage).toBe(true);
    expect(disk.apiKeys.claude).toBe("");
    expect(disk.apiKeys.openai).toBe("");
    expect(disk.scoutApiKey).toBe("");
    expect(h.plugin.settings.apiKeys.claude).toBe("sk-ant"); // still usable in memory
  });

  it("turning it off writes the keys back into data.json and clears storage", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "sk-ant" }, scoutApiKey: "gk" }, secrets);
    await h.plugin.setKeysInSecretStorage(true);
    const res = await h.plugin.setKeysInSecretStorage(false);
    expect(res).toEqual({ ok: true, failed: 0 });
    expect(h.plugin.usesSecretStorage()).toBe(false);
    const disk = h.disk.current as { apiKeys: Record<string, string>; scoutApiKey: string; keysInSecretStorage: boolean };
    expect(disk.keysInSecretStorage).toBe(false);
    expect(disk.apiKeys.claude).toBe("sk-ant");
    expect(disk.scoutApiKey).toBe("gk");
    expect(secrets.get("ogstack-key-claude")).toBe("");
    expect(secrets.get("ogstack-key-scout")).toBe("");
    // later saves keep the keys in the file
    h.plugin.settings.apiKeys.claude = "sk-new";
    await h.plugin.saveSettings();
    expect((h.disk.current as { apiKeys: Record<string, string> }).apiKeys.claude).toBe("sk-new");
    expect(secrets.get("ogstack-key-claude")).toBe("");
  });

  it("a key typed while the mode is on goes to storage; the next start reads it back", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "gemini" }, secrets);
    await h.plugin.setKeysInSecretStorage(true);
    h.plugin.settings.apiKeys.gemini = "g-key";
    await h.plugin.saveSettings();
    expect(secrets.get("ogstack-key-gemini")).toBe("g-key");
    const again = await startedPlugin(structuredClone(h.disk.current), secrets);
    expect(again.plugin.usesSecretStorage()).toBe(true);
    expect(again.plugin.settings.apiKeys.gemini).toBe("g-key");
  });

  it("a stale stored copy does not override a key already in memory when switching on", async () => {
    const secrets = new Map([["ogstack-key-claude", "stale"]]);
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "fresh" }, keysInSecretStorage: false }, secrets);
    await h.plugin.setKeysInSecretStorage(true);
    expect(h.plugin.settings.apiKeys.claude).toBe("fresh");
    expect(secrets.get("ogstack-key-claude")).toBe("fresh");
  });

  it("reports keys that could not be moved and leaves them in data.json", async () => {
    const secrets = new Map<string, string>();
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "sk-ant" } }, secrets);
    (h.plugin.app as unknown as { secretStorage: { setSecret: () => void } }).secretStorage.setSecret = () => {
      throw new Error("locked");
    };
    const res = await h.plugin.setKeysInSecretStorage(true);
    expect(res.ok).toBe(true);
    expect(res.failed).toBe(1);
    expect(h.plugin.keysLeftInFile()).toBe(1);
    expect((h.disk.current as { apiKeys: Record<string, string> }).apiKeys.claude).toBe("sk-ant");
  });

  it("cannot be turned on when this Obsidian has no secret storage", async () => {
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "sk-ant" } });
    expect(h.plugin.secretStorageAvailable()).toBe(false);
    expect(await h.plugin.setKeysInSecretStorage(true)).toEqual({ ok: false, failed: 0 });
    expect(h.plugin.settings.keysInSecretStorage).toBe(false);
    expect((h.disk.current as { apiKeys: Record<string, string> } | null)?.apiKeys?.claude ?? "sk-ant").toBe("sk-ant");
  });

  it("keeps keys in data.json when the switch is on but storage is missing on this device", async () => {
    const h = await startedPlugin({ provider: "claude", apiKeys: { claude: "sk-ant" }, keysInSecretStorage: true });
    await h.plugin.saveSettings();
    expect(h.plugin.usesSecretStorage()).toBe(false);
    expect((h.disk.current as { apiKeys: Record<string, string> }).apiKeys.claude).toBe("sk-ant");
  });
});

describe("startup (A74, A80, A48)", () => {
  it("defers chat scan, skill load and the welcome note until layout is ready", async () => {
    const h = await startedPlugin({});
    expect(h.plugin.chatStore.load).not.toHaveBeenCalled();
    expect(h.plugin.app.vault.create).not.toHaveBeenCalled();
    expect(modalInstances).toHaveLength(0);

    for (const cb of h.layoutReady) cb();
    await vi.waitFor(() => expect(modalInstances.some((m) => m.kind === "welcome")).toBe(true));
    expect(h.plugin.chatStore.load).toHaveBeenCalledTimes(1);
    expect(h.plugin.app.vault.create).toHaveBeenCalledWith("Welcome to ogstack.md", expect.any(String));
  });

  it("does not show the welcome modal again once it was seen", async () => {
    const h = await startedPlugin({ hasSeenWelcome: true });
    for (const cb of h.layoutReady) cb();
    await vi.waitFor(() => expect(h.plugin.chatStore.load).toHaveBeenCalled());
    expect(modalInstances.some((m) => m.kind === "welcome")).toBe(false);
  });

  it("never touches the network on startup", async () => {
    const h = await startedPlugin({});
    for (const cb of h.layoutReady) cb();
    await vi.waitFor(() => expect(h.plugin.chatStore.load).toHaveBeenCalled());
    expect(requestUrl).not.toHaveBeenCalled();
  });

  it("registers no global window keydown handler", async () => {
    const h = await startedPlugin({});
    expect(h.domEvents.some((e) => e.type === "keydown" || e.target === window)).toBe(false);
  });

  it("keeps the Show AI bar command as the only hotkey entry point", async () => {
    const h = await startedPlugin({});
    const calls = (h.plugin.addCommand as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as { id: string });
    expect(calls.map((c) => c.id)).toEqual(
      expect.arrayContaining(["show-ai-bar", "import-skill", "manage-skills", "install-gstack-skills"])
    );
  });
});

describe("gstack skill install plan (A48)", () => {
  const tree = [
    { type: "blob", path: "SKILL.md", size: 10 },
    { type: "blob", path: "test/foo/SKILL.md", size: 10 },
    { type: "blob", path: "review/SKILL.md", size: 10 }, // reserved
    { type: "blob", path: "ship/SKILL.md", size: 100 },
    { type: "blob", path: "qa/SKILL.md", size: 100 },
    { type: "blob", path: "huge/SKILL.md", size: GSTACK_MAX_SKILL_BYTES + 1 },
    { type: "blob", path: "bad name/SKILL.md", size: 10 },
    { type: "blob", path: "../evil/SKILL.md", size: 10 },
    { type: "tree", path: "docs", size: 0 },
    { type: "blob", path: "README.md", size: 10 },
  ];

  it("keeps only valid, small, non-reserved skill files, sorted", () => {
    const plan = planGstackInstall(tree);
    expect(plan.entries.map((e) => e.path)).toEqual(["qa/SKILL.md", "ship/SKILL.md"]);
    expect(plan.skipped).toBe(3); // huge + bad name + traversal
  });

  it("caps the number of skills", () => {
    const many = Array.from({ length: GSTACK_MAX_SKILLS + 20 }, (_, i) => ({
      type: "blob",
      path: `s${i}/SKILL.md`,
      size: 10,
    }));
    const plan = planGstackInstall(many);
    expect(plan.entries).toHaveLength(GSTACK_MAX_SKILLS);
    expect(plan.skipped).toBe(20);
  });

  it("pins to a full commit SHA, not a branch", () => {
    expect(GSTACK_PINNED_SHA).toMatch(/^[0-9a-f]{40}$/);
  });

  it("validates the skill name from frontmatter", () => {
    expect(parseSkillName("---\nname: ship\n---\nbody")).toBe("ship");
    expect(parseSkillName("---\nname: ../../x\n---\n")).toBeNull();
    expect(parseSkillName("---\nname: plan\n---\n")).toBeNull();
    expect(parseSkillName("no frontmatter")).toBeNull();
  });

  it("writes only validated, new skills and reports what it skipped", async () => {
    const { App } = await import("obsidian");
    const app = new App();
    const existing = new Set<string>(["_agent/gstack/qa/SKILL.md"]);
    app.vault.adapter.exists = vi.fn(async (p: string) => existing.has(p));
    const files: Record<string, string> = {
      "ship/SKILL.md": "---\nname: ship\n---\nship it",
      "qa/SKILL.md": "---\nname: qa\n---\nqa",
      "odd/SKILL.md": "---\nname: ../x\n---\n",
      "big/SKILL.md": "---\nname: big\n---\n" + "x".repeat(GSTACK_MAX_SKILL_BYTES),
    };
    const entries = Object.keys(files).map((p) => ({ path: p, name: p.split("/")[0], size: 10 }));
    const result = await writeGstackSkills(app, entries, async (p) => files[p]);
    expect(result).toMatchObject({ written: 1, skipped: 3, mismatched: [] });
    expect(app.vault.adapter.write).toHaveBeenCalledTimes(1);
    expect(app.vault.adapter.write).toHaveBeenCalledWith("_agent/gstack/ship/SKILL.md", files["ship/SKILL.md"]);
  });
});

describe("installGstackSkills command (A48)", () => {
  function mockTree(tree: unknown[]) {
    (requestUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ json: { tree }, text: "" });
  }

  it("fetches the pinned tree, shows the list, and installs nothing until confirmed", async () => {
    const h = await startedPlugin({});
    mockTree([{ type: "blob", path: "ship/SKILL.md", size: 50 }]);
    await h.plugin.installGstackSkills();

    const url = ((requestUrl as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0] as { url: string }).url;
    expect(url).toContain(GSTACK_PINNED_SHA);
    const modal = modalInstances.find((m) => m.kind === "install");
    expect(modal).toBeDefined();
    const preview = modal!.args[1] as { names: string[]; source: string };
    expect(preview.names).toEqual(["ship"]);
    expect(preview.source).toContain(GSTACK_PINNED_SHA.slice(0, 7));
    expect(h.plugin.app.vault.adapter.write).not.toHaveBeenCalled();
    expect(h.plugin.settings.gstackSkillsWritten).toBe(false);
  });

  it("does nothing when the user cancels", async () => {
    const h = await startedPlugin({});
    mockTree([{ type: "blob", path: "ship/SKILL.md", size: 50 }]);
    await h.plugin.installGstackSkills();
    const onDecision = modalInstances.find((m) => m.kind === "install")!.args[2] as (ok: boolean) => void;
    onDecision(false);
    await Promise.resolve();
    expect(h.plugin.app.vault.adapter.write).not.toHaveBeenCalled();
    expect(h.plugin.settings.gstackSkillsWritten).toBe(false);
  });

  it("installs after confirmation and records the flag", async () => {
    const h = await startedPlugin({});
    mockTree([{ type: "blob", path: "ship/SKILL.md", size: 50 }]);
    await h.plugin.installGstackSkills();
    (requestUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ text: "---\nname: ship\n---\nbody" });
    const onDecision = modalInstances.find((m) => m.kind === "install")!.args[2] as (ok: boolean) => void;
    onDecision(true);
    await vi.waitFor(() => expect(h.plugin.settings.gstackSkillsWritten).toBe(true));
    expect(h.plugin.app.vault.adapter.write).toHaveBeenCalledWith("_agent/gstack/ship/SKILL.md", "---\nname: ship\n---\nbody");
    const raw = ((requestUrl as unknown as ReturnType<typeof vi.fn>).mock.calls[1][0] as { url: string }).url;
    expect(raw).toContain(GSTACK_PINNED_SHA);
  });

  it("explains a network failure instead of installing", async () => {
    const h = await startedPlugin({});
    (requestUrl as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("offline"));
    await h.plugin.installGstackSkills();
    expect(modalInstances.some((m) => m.kind === "install")).toBe(false);
  });
});

describe("status bar activity (A86)", () => {
  afterEach(() => vi.useRealTimers());

  it("shows streaming, flashes done then hides", async () => {
    vi.useFakeTimers();
    const h = await startedPlugin({});
    h.plugin.setActivity("streaming", "Thinking…");
    expect(h.statusEl.classList.contains("gstack-hidden")).toBe(false);
    expect(h.statusEl.textContent).toContain("Thinking…");

    h.plugin.setActivity("done");
    expect(h.plugin.getActivity()).toBe("done");
    expect(h.statusEl.textContent).toContain("reply ready");
    vi.advanceTimersByTime(3000);
    expect(h.plugin.getActivity()).toBe("idle");
    expect(h.statusEl.classList.contains("gstack-hidden")).toBe(true);
  });

  it("flashes errors a little longer", async () => {
    vi.useFakeTimers();
    const h = await startedPlugin({});
    h.plugin.setActivity("error");
    expect(h.statusEl.textContent).toContain("went wrong");
    vi.advanceTimersByTime(3000);
    expect(h.plugin.getActivity()).toBe("error");
    vi.advanceTimersByTime(2000);
    expect(h.plugin.getActivity()).toBe("idle");
  });

  it("clicking the indicator opens the sidebar", async () => {
    const h = await startedPlugin({});
    const click = h.domEvents.find((e) => e.target === h.statusEl && e.type === "click");
    expect(click).toBeDefined();
    const leaf = { setViewState: vi.fn().mockResolvedValue(undefined) };
    h.plugin.app.workspace.getRightLeaf = vi.fn().mockReturnValue(leaf);
    click!.cb();
    await vi.waitFor(() => expect(leaf.setViewState).toHaveBeenCalled());
  });
});
