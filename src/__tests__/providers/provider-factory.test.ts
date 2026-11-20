import { describe, it, expect } from "vitest";
import {
  DEFAULT_MODELS,
  cliRunOptionsFor,
  defaultScoutModel,
  getProvider,
  getProviderFor,
  getScoutProvider,
} from "../../providers/provider-interface";
import {
  CLI_PROMPT_OVERHEAD_TOKENS,
  FALLBACK_WINDOW_TOKENS,
  budgetWindowTokens,
  contextWindowTokens,
} from "../../providers/models";
import { modelWindowFor } from "../../chat/history";
import type { CliRunOptions } from "../../providers/cli";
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

// Private constructor fields of CliProvider are plain properties at runtime.
const cli = (p: unknown) => p as { cliPath: string; model: string; runOptions: CliRunOptions };

describe("CLI run options from settings (wave 0 contract, A1)", () => {
  const writable = { allowAgentWrites: true, cliDirectEdits: true, allowedWriteFolders: ["Projects"], excludeFolders: ["Private"] };

  it("a chat turn is read-only even with every write setting on", () => {
    const r = cli(getProviderFor(settings({ provider: "claude-cli", allowAgentWrites: true, ...writable }))).runOptions;
    expect(r.purpose).toBe("chat");
    expect(r.writePolicy).toBeNull();
  });

  it("allowAgentWrites alone no longer grants CLI write flags, even for an agent run", () => {
    const r = cli(getProviderFor(settings({ provider: "claude-cli", allowAgentWrites: true, allowedWriteFolders: ["Projects"] }), { purpose: "agent" })).runOptions;
    expect(r.writePolicy).toBeNull();
  });

  it("an agent run needs direct edits on and an allowed folder", () => {
    expect(cli(getProviderFor(settings({ provider: "codex-cli", cliDirectEdits: true, allowedWriteFolders: [] }), { purpose: "agent" })).runOptions.writePolicy).toBeNull();
    const r = cli(getProviderFor(settings({ provider: "codex-cli", ...writable }), { purpose: "agent" }, "/vault", ".config")).runOptions;
    expect(r.writePolicy).toEqual({ allowedFolders: ["Projects"], protectedFolders: [".config", "_agent", "Private"] });
  });

  it("denies reads of the config dir, chat files, snapshots and excluded folders", () => {
    const r = cliRunOptionsFor(settings({ excludeFolders: ["Private", "Journal"] }), "claude-cli", "chat", ".obsidian");
    expect(r.readDeny).toEqual([".obsidian", "_agent/snapshots", "_agent/chats", "Private", "Journal"]);
  });

  it("carries login-only and the CLI's own extra environment", () => {
    const s = settings({ cliLoginOnly: false, cliEnv: { "codex-cli": "CODEX_HOME=/x\n# note\nBAD LINE" } });
    expect(cliRunOptionsFor(s, "codex-cli")).toMatchObject({ loginOnly: false, extraEnv: { CODEX_HOME: "/x" } });
    expect(cliRunOptionsFor(s, "claude-cli").extraEnv).toEqual({});
    expect(cliRunOptionsFor(settings(), "claude-cli").loginOnly).toBe(true);
  });

  it("uses each CLI's own saved path and the requested model", () => {
    const s = settings({ provider: "gemini-cli", cliPaths: { "gemini-cli": "/opt/gemini", "claude-cli": "/opt/claude" } });
    expect(cli(getProvider(s)).cliPath).toBe("/opt/gemini");
    expect(cli(getProviderFor(s, { provider: "claude-cli", model: "opus" })).cliPath).toBe("/opt/claude");
    expect(cli(getProviderFor(s, { provider: "claude-cli", model: "opus" })).model).toBe("opus");
    expect(cli(getProviderFor(s, { provider: "codex-cli" })).cliPath).toBe("");
  });

  it("the scout is a side run, never writable, on the right path", () => {
    const base = { ...writable, cliPaths: { "claude-cli": "/opt/claude", "codex-cli": "/opt/codex" } };
    const inherit = cli(getScoutProvider(settings({ provider: "claude-cli", scoutProvider: "inherit", scoutCliPath: "/ignored", ...base })));
    expect(inherit.runOptions.purpose).toBe("side");
    expect(inherit.runOptions.writePolicy).toBeNull();
    expect(inherit.cliPath).toBe("/opt/claude");
    const explicit = cli(getScoutProvider(settings({ provider: "claude", scoutProvider: "codex-cli", scoutCliPath: "/scout/codex", ...base })));
    expect(explicit.cliPath).toBe("/scout/codex");
    const explicitBlank = cli(getScoutProvider(settings({ provider: "claude", scoutProvider: "codex-cli", scoutCliPath: "  ", ...base })));
    expect(explicitBlank.cliPath).toBe("/opt/codex");
  });
});

describe("one context-window table (A17)", () => {
  it("the history budget reads the same number the health panel shows", () => {
    const cases: Array<[Parameters<typeof contextWindowTokens>[0], string]> = [
      ["claude", ""], ["openai", "gpt-4o"], ["openai", "gpt-4.1-mini"], ["openai", "gpt-5"],
      ["gemini", ""], ["gemini", "gemini-2.5-pro"], ["grok", ""], ["ollama", "llama3.2"],
    ];
    for (const [provider, model] of cases) {
      expect(budgetWindowTokens(provider, model)).toBe(contextWindowTokens(provider, model));
      expect(modelWindowFor(provider, model)).toBe(contextWindowTokens(provider, model));
    }
  });

  it("Gemini is planned at the conservative 128k in both places", () => {
    expect(contextWindowTokens("gemini", "")).toBe(128_000);
    expect(contextWindowTokens("gemini-cli", "")).toBe(128_000);
    expect(budgetWindowTokens("gemini", "gemini-2.5-pro")).toBe(128_000);
  });

  it("unknown models get a conservative provider default; unknown providers the fallback", () => {
    expect(contextWindowTokens("openai", "mystery")).toBeNull();
    expect(budgetWindowTokens("openai", "mystery")).toBe(128_000);
    expect(budgetWindowTokens("mystery")).toBe(FALLBACK_WINDOW_TOKENS);
  });

  it("CLI budgets leave room for the CLI's own system prompt and tools", () => {
    expect(CLI_PROMPT_OVERHEAD_TOKENS).toBe(25_000);
    for (const p of ["claude-cli", "codex-cli", "gemini-cli"] as const) {
      expect(modelWindowFor(p, "")).toBe(budgetWindowTokens(p, "") - CLI_PROMPT_OVERHEAD_TOKENS);
    }
    expect(modelWindowFor("claude-cli")).toBe(175_000);
    expect(modelWindowFor("claude")).toBe(200_000);
  });
});
