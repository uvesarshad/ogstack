import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS, LEGACY_SCOUT_MODEL, cliKindFromPath, migrateSettings, normalizeLegacyScout } from "../settings";

describe("migrateSettings", () => {
  it("returns defaults for null / undefined / empty", () => {
    for (const raw of [null, undefined, {}]) {
      expect(migrateSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("has the documented defaults for new fields", () => {
    const m = migrateSettings(undefined);
    expect(m).toMatchObject({
      apiKeys: {},
      models: {},
      excludeFolders: [],
      excludeFrontmatterKey: "private",
      allowedWriteFolders: [],
      maxOutputTokens: 8192,
      hasSeenWelcome: false,
      gstackSkillsWritten: false,
      cloudDisclosureAccepted: false,
      sendKey: "enter",
      disabledSkills: [],
    });
  });

  it("does not share mutable defaults between calls", () => {
    const a = migrateSettings(undefined);
    a.excludeFolders.push("x");
    a.apiKeys.claude = "k";
    const b = migrateSettings(undefined);
    expect(b.excludeFolders).toEqual([]);
    expect(b.apiKeys).toEqual({});
    expect(DEFAULT_SETTINGS.excludeFolders).toEqual([]);
  });

  it("seeds the saved provider from legacy apiKey and model only", () => {
    const m = migrateSettings({ provider: "openai", apiKey: "sk-1", model: "gpt-4o-mini" });
    expect(m.apiKeys).toEqual({ openai: "sk-1" });
    expect(m.models).toEqual({ openai: "gpt-4o-mini" });
    expect(m.apiKey).toBe("sk-1"); // legacy kept as read-only source
  });

  it("does not overwrite existing per-provider entries or copy to others", () => {
    const m = migrateSettings({
      provider: "claude",
      apiKey: "legacy",
      model: "legacy-m",
      apiKeys: { claude: "own", openai: "o" },
      models: { claude: "own-m" },
    });
    expect(m.apiKeys).toEqual({ claude: "own", openai: "o" });
    expect(m.models).toEqual({ claude: "own-m" });
  });

  it("keeps an explicit empty entry (user cleared the key)", () => {
    const m = migrateSettings({ provider: "claude", apiKey: "legacy", apiKeys: { claude: "" } });
    expect(m.apiKeys.claude).toBe("");
  });

  it("does not seed empty legacy values", () => {
    const m = migrateSettings({ provider: "claude", apiKey: "", model: "" });
    expect(m.apiKeys).toEqual({});
    expect(m.models).toEqual({});
  });

  it("is idempotent", () => {
    const once = migrateSettings({ provider: "gemini", apiKey: "g", model: "m", excludeFolders: ["Priv"] });
    const twice = migrateSettings(once);
    expect(twice).toEqual(once);
  });

  it("preserves saved values and ignores malformed maps", () => {
    const m = migrateSettings({
      maxTokens: 123,
      sendKey: "mod-enter",
      apiKeys: "oops" as unknown as Record<string, string>,
      excludeFolders: "nope" as unknown as string[],
    });
    expect(m.maxTokens).toBe(123);
    expect(m.sendKey).toBe("mod-enter");
    expect(m.apiKeys).toEqual({});
    expect(m.excludeFolders).toEqual([]);
  });
});

describe("scout model default (A20)", () => {
  it("defaults to an empty model so each provider picks its own", () => {
    expect(DEFAULT_SETTINGS.scoutModel).toBe("");
    expect(migrateSettings(undefined).scoutModel).toBe("");
  });

  it("clears the old Gemini default when the effective provider is not Gemini", () => {
    for (const provider of ["claude", "openai", "grok", "ollama", "claude-cli"] as const) {
      const s = normalizeLegacyScout(migrateSettings({ provider, scoutModel: LEGACY_SCOUT_MODEL }));
      expect(s.scoutModel).toBe("");
    }
  });

  it("keeps the Gemini model when Gemini is the main or the ranking provider", () => {
    expect(normalizeLegacyScout(migrateSettings({ provider: "gemini", scoutModel: LEGACY_SCOUT_MODEL })).scoutModel).toBe(
      LEGACY_SCOUT_MODEL
    );
    expect(
      normalizeLegacyScout(
        migrateSettings({ provider: "claude-cli", scoutProvider: "gemini", scoutModel: LEGACY_SCOUT_MODEL })
      ).scoutModel
    ).toBe(LEGACY_SCOUT_MODEL);
  });

  it("clears it for a non-Gemini explicit ranking provider even if main is Gemini", () => {
    const s = normalizeLegacyScout(
      migrateSettings({ provider: "gemini", scoutProvider: "claude", scoutModel: LEGACY_SCOUT_MODEL })
    );
    expect(s.scoutModel).toBe("");
  });

  it("leaves user-chosen models alone", () => {
    expect(normalizeLegacyScout(migrateSettings({ provider: "claude", scoutModel: "claude-haiku-4-5" })).scoutModel).toBe(
      "claude-haiku-4-5"
    );
  });
});

describe("CLI settings keys (wave 0)", () => {
  it("defaults: no paths, direct edits off, login-only on, no env, no billing seen", () => {
    expect(migrateSettings(undefined)).toMatchObject({
      cliPaths: {},
      cliDirectEdits: false,
      cliLoginOnly: true,
      cliEnv: {},
      cliLastBilling: {},
      cliLastModel: {},
    });
  });

  it("an absent or junk cliLoginOnly migrates to true; only a real true turns direct edits on", () => {
    expect(migrateSettings({ cliLoginOnly: undefined }).cliLoginOnly).toBe(true);
    expect(migrateSettings({ cliLoginOnly: "no" as unknown as boolean }).cliLoginOnly).toBe(true);
    expect(migrateSettings({ cliLoginOnly: false }).cliLoginOnly).toBe(false);
    expect(migrateSettings({ cliDirectEdits: "yes" as unknown as boolean }).cliDirectEdits).toBe(false);
    expect(migrateSettings({ cliDirectEdits: true }).cliDirectEdits).toBe(true);
  });

  it("seeds the saved CLI provider from the legacy cliPath", () => {
    const m = migrateSettings({ provider: "codex-cli", cliPath: "/opt/bin/claude" });
    expect(m.cliPaths).toEqual({ "codex-cli": "/opt/bin/claude" });
    expect(m.cliPath).toBe("/opt/bin/claude"); // legacy kept as read-only source
  });

  it("otherwise picks the CLI from the file name, else Claude Code", () => {
    expect(migrateSettings({ provider: "claude", cliPath: "/usr/local/bin/codex" }).cliPaths).toEqual({ "codex-cli": "/usr/local/bin/codex" });
    expect(migrateSettings({ provider: "openai", cliPath: "C:\\npm\\Gemini.CMD" }).cliPaths).toEqual({ "gemini-cli": "C:\\npm\\Gemini.CMD" });
    expect(migrateSettings({ provider: "ollama", cliPath: "/opt/my-wrapper" }).cliPaths).toEqual({ "claude-cli": "/opt/my-wrapper" });
  });

  it("does not seed from an empty legacy path or when cliPaths was already saved", () => {
    expect(migrateSettings({ provider: "claude-cli", cliPath: "  " }).cliPaths).toEqual({});
    expect(migrateSettings({ provider: "claude-cli", cliPath: "/old", cliPaths: {} }).cliPaths).toEqual({});
    expect(migrateSettings({ provider: "claude-cli", cliPath: "/old", cliPaths: { "codex-cli": "/c" } }).cliPaths).toEqual({ "codex-cli": "/c" });
  });

  it("keeps only CLI kinds and valid values in the per-CLI maps", () => {
    const m = migrateSettings({
      cliPaths: { "claude-cli": "/a", claude: "/nope", "codex-cli": 5 } as unknown as Record<string, string>,
      cliEnv: { "gemini-cli": "A=1", openai: "B=2" } as unknown as Record<string, string>,
      cliLastBilling: { "claude-cli": "subscription", "codex-cli": "free-money" } as unknown as Record<string, "subscription">,
    });
    expect(m.cliPaths).toEqual({ "claude-cli": "/a" });
    expect(m.cliEnv).toEqual({ "gemini-cli": "A=1" });
    expect(m.cliLastBilling).toEqual({ "claude-cli": "subscription" });
  });

  it("is idempotent and does not share the default maps", () => {
    const once = migrateSettings({ provider: "gemini-cli", cliPath: "/g", cliEnv: { "gemini-cli": "X=1" } });
    expect(migrateSettings(once)).toEqual(once);
    const a = migrateSettings(undefined);
    a.cliPaths["claude-cli"] = "/x";
    expect(DEFAULT_SETTINGS.cliPaths).toEqual({});
    expect(migrateSettings(undefined).cliPaths).toEqual({});
  });

  it("cliKindFromPath reads the binary name", () => {
    expect(cliKindFromPath("claude")).toBe("claude-cli");
    expect(cliKindFromPath("/x/y/codex.exe")).toBe("codex-cli");
    expect(cliKindFromPath("C:\\a\\gemini.bat")).toBe("gemini-cli");
    expect(cliKindFromPath("/x/claude-wrapper")).toBeNull();
  });
});

describe("cliLastModel (wave 2 contract)", () => {
  it("defaults to empty and keeps only safe model names per known CLI", () => {
    expect(migrateSettings({}).cliLastModel).toEqual({});
    const m = migrateSettings({ cliLastModel: { "claude-cli": "claude-haiku-5-5", "codex-cli": "bad name; rm", nope: "x" } as unknown as Record<string, string> });
    expect(m.cliLastModel).toEqual({ "claude-cli": "claude-haiku-5-5" });
  });
});
