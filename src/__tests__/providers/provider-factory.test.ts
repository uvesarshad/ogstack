import { describe, it, expect } from "vitest";
import { DEFAULT_MODELS, defaultScoutModel, getProvider, getScoutProvider } from "../../providers/provider-interface";
import { DEFAULT_SETTINGS, GStackSettings } from "../../settings";
import { PROVIDER_IDS } from "../../credentials";

function settings(overrides: Partial<GStackSettings> = {}): GStackSettings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}
// Private constructor fields are plain properties at runtime.
const peek = (p: unknown) => p as { apiKey?: string; model?: string; host?: string; opts?: { maxOutputTokens?: number } };

describe("DEFAULT_MODELS / defaultScoutModel", () => {
  it("has an entry for every provider; CLI providers have none", () => {
    for (const id of PROVIDER_IDS) expect(DEFAULT_MODELS).toHaveProperty(id);
    expect(DEFAULT_MODELS.claude).toBeTruthy();
    expect(DEFAULT_MODELS["claude-cli"]).toBe("");
  });
  it("gives cloud providers a scout model and CLI providers none", () => {
    expect(defaultScoutModel("claude")).toMatch(/haiku/);
    expect(defaultScoutModel("openai")).toBeTruthy();
    expect(defaultScoutModel("gemini")).toBeTruthy();
    expect(defaultScoutModel("claude-cli")).toBe("");
    expect(defaultScoutModel("codex-cli")).toBe("");
    expect(defaultScoutModel("gemini-cli")).toBe("");
  });
});

describe("getProvider credentials and models", () => {
  it("uses the per-provider key and model, not the legacy fields of another provider", () => {
    const s = settings({
      provider: "openai",
      apiKey: "legacy",
      apiKeys: { openai: "sk-openai", claude: "sk-claude" },
      models: { openai: "gpt-4.1" },
    });
    const p = peek(getProvider(s));
    expect(p.apiKey).toBe("sk-openai");
    expect(p.model).toBe("gpt-4.1");
  });

  it("never hands another provider's key to the selected provider", () => {
    const p = peek(getProvider(settings({ provider: "gemini", apiKey: "", apiKeys: { claude: "sk-claude" } })));
    expect(p.apiKey).toBe("");
  });

  it("falls back to DEFAULT_MODELS when the model is blank", () => {
    expect(peek(getProvider(settings({ provider: "claude", model: "", models: {} }))).model).toBe(DEFAULT_MODELS.claude);
    expect(peek(getProvider(settings({ provider: "ollama", model: "", models: {} }))).model).toBe(DEFAULT_MODELS.ollama);
  });

  it("passes the configured output cap to Claude", () => {
    expect(peek(getProvider(settings({ provider: "claude", maxOutputTokens: 5000 }))).opts?.maxOutputTokens).toBe(5000);
  });
});

describe("unknown provider (A76)", () => {
  it("getProvider throws a clear error, not a TypeError", () => {
    const bad = settings({ provider: "mystery" as GStackSettings["provider"] });
    expect(() => getProvider(bad)).toThrow('Unknown provider "mystery". Choose a provider in Settings → ogstack.');
  });
  it("getScoutProvider throws the same for an unknown scout provider", () => {
    const bad = settings({ scoutProvider: "mystery" as GStackSettings["scoutProvider"] });
    expect(() => getScoutProvider(bad)).toThrow('Unknown provider "mystery". Choose a provider in Settings → ogstack.');
  });
  it("getScoutProvider throws when inheriting an unknown main provider", () => {
    const bad = settings({ provider: "" as GStackSettings["provider"], scoutProvider: "inherit" });
    expect(() => getScoutProvider(bad)).toThrow(/Unknown provider/);
  });
});

describe("getScoutProvider model resolution (A68) and keys (A34)", () => {
  it("explicit scoutModel wins", () => {
    const p = peek(getScoutProvider(settings({ provider: "claude", apiKeys: { claude: "k" }, scoutModel: "claude-opus-x" })));
    expect(p.model).toBe("claude-opus-x");
  });

  it("empty scoutModel -> the provider's cheap scout model", () => {
    const p = peek(getScoutProvider(settings({ provider: "claude", apiKeys: { claude: "k" }, scoutModel: "" })));
    expect(p.model).toBe(defaultScoutModel("claude"));
  });

  it("empty scoutModel on Ollama (no scout default) -> the main model", () => {
    const p = peek(getScoutProvider(settings({ provider: "ollama", models: { ollama: "qwen3:8b" }, scoutModel: "" })));
    expect(p.model).toBe("qwen3:8b");
  });

  it("empty scoutModel on Ollama with no model set -> the Ollama default", () => {
    const p = peek(getScoutProvider(settings({ provider: "ollama", models: {}, model: "", scoutModel: "" })));
    expect(p.model).toBe(DEFAULT_MODELS.ollama);
  });

  it("the untouched legacy Gemini default is ignored when the scout is not Gemini", () => {
    const claude = peek(getScoutProvider(settings({ provider: "claude", apiKeys: { claude: "k" }, scoutModel: "gemini-2.0-flash-lite" })));
    expect(claude.model).toBe(defaultScoutModel("claude"));
    const gemini = peek(getScoutProvider(settings({ provider: "gemini", apiKeys: { gemini: "k" }, scoutModel: "gemini-2.0-flash-lite" })));
    expect(gemini.model).toBe("gemini-2.0-flash-lite");
  });

  it("inherit uses the main provider's own key", () => {
    const p = peek(getScoutProvider(settings({ provider: "openai", apiKey: "legacy", apiKeys: { openai: "sk-o" }, scoutProvider: "inherit" })));
    expect(p.apiKey).toBe("sk-o");
  });

  it("an explicit scout provider uses scoutApiKey, not the main key", () => {
    const p = peek(getScoutProvider(settings({ provider: "claude", apiKeys: { claude: "main" }, scoutProvider: "gemini", scoutApiKey: "scout-key", scoutModel: "" })));
    expect(p.apiKey).toBe("scout-key");
    expect(p.model).toBe(defaultScoutModel("gemini"));
  });

  it("CLI scout without an explicit model gets an empty model (the CLI decides)", () => {
    const p = getScoutProvider(settings({ provider: "claude", apiKeys: { claude: "k" }, scoutProvider: "codex-cli", scoutModel: "" }));
    expect((p as unknown as { model?: string }).model ?? "").toBe("");
  });
});
