import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS, LEGACY_SCOUT_MODEL, migrateSettings, normalizeLegacyScout } from "../settings";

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
