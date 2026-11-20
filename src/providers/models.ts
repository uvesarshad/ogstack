import type { ProviderId } from "../settings";

// Default model per provider, used when the user left the model field blank (A68).
// CLI providers have no default: the CLI picks its own model.
export const DEFAULT_MODELS: Record<ProviderId, string> = {
  claude: "claude-sonnet-4-6",
  openai: "gpt-4o",
  gemini: "gemini-2.0-flash",
  grok: "grok-2-latest",
  ollama: "llama3.2",
  "claude-cli": "",
  "codex-cli": "",
  "gemini-cli": "",
};

// Cheap, fast model for the context scout. Empty string means "no dedicated scout
// model": CLI providers have none, and for Ollama the user's own pulled model is
// the only one we can safely assume exists.
const SCOUT_MODELS: Record<ProviderId, string> = {
  claude: "claude-haiku-4-5",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.0-flash-lite",
  grok: "grok-3-mini",
  ollama: "",
  "claude-cli": "",
  "codex-cli": "",
  "gemini-cli": "",
};

export function defaultScoutModel(provider: ProviderId): string {
  return SCOUT_MODELS[provider] ?? "";
}

// Aliases a user may type for the CLI providers, which pick their own default
// model. They are not API model ids. Only Claude Code documents stable aliases;
// Codex and Gemini CLI model names go stale within months, so they are left to
// the CLI's own default and free text (A22).
export const CLI_MODEL_HINTS: Record<"claude-cli" | "codex-cli" | "gemini-cli", string[]> = {
  "claude-cli": ["sonnet", "opus", "haiku"],
  "codex-cli": [],
  "gemini-cli": [],
};

/**
 * Models offered in the settings picker for a provider: its default, its cheap
 * scout model, then CLI aliases. Always backed by DEFAULT_MODELS so a retired
 * default is fixed in one place (A68). Free text is still accepted everywhere;
 * for Ollama the picker adds the models actually installed (listOllamaModels).
 */
/** Model names to offer for a provider. For a CLI, the model it last reported using (settings.cliLastModel) comes first. */
export function modelSuggestions(provider: ProviderId, settings?: { cliLastModel?: Partial<Record<string, string>> }): string[] {
  const out: string[] = [];
  const add = (m: string | undefined) => {
    if (m && !out.includes(m)) out.push(m);
  };
  add(settings?.cliLastModel?.[provider]);
  add(DEFAULT_MODELS[provider]);
  add(defaultScoutModel(provider));
  if (provider === "claude-cli" || provider === "codex-cli" || provider === "gemini-cli") {
    for (const m of CLI_MODEL_HINTS[provider]) add(m);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Context windows: one table (A17). The settings health panel and the chat
// history budget both read it, so the number the panel shows is the number the
// budget uses. Values are conservative where the real window depends on plan
// or tier: Gemini models accept up to 1M tokens, but free-tier token-per-minute
// limits and cost make a 1M history a bad default, so it is planned at 128k.
// AGENT SEE: src/chat/history.ts (modelWindowFor), src/providers/health.ts.
// ---------------------------------------------------------------------------

/** Window used for budgeting when neither the provider nor the model is known. */
export const FALLBACK_WINDOW_TOKENS = 32_768;

/**
 * Tokens the CLI agents add on their own (Claude Code's system prompt and tool
 * definitions, and the same kind of overhead for Codex and Gemini CLI). The
 * history budget subtracts it for the three CLI providers.
 */
export const CLI_PROMPT_OVERHEAD_TOKENS = 25_000;

// Budget used when the provider is known but the model is not in the table.
const PROVIDER_FALLBACK_WINDOWS: Record<ProviderId, number> = {
  claude: 200_000,
  "claude-cli": 200_000,
  openai: 128_000,
  "codex-cli": 128_000,
  gemini: 128_000,
  "gemini-cli": 128_000,
  grok: 131_072,
  // Matches the Ollama provider's num_ctx ceiling.
  ollama: 32_768,
};

// The table itself: the window for a known provider/model, or null.
function knownWindow(provider: string, model: string | undefined): number | null {
  const id = provider as ProviderId;
  const m = (model || DEFAULT_MODELS[id] || "").toLowerCase();
  switch (id) {
    case "claude":
    case "claude-cli":
      return 200_000;
    case "openai":
    case "codex-cli":
      if (/^gpt-4\.1/.test(m)) return 1_000_000;
      if (/^(o[1-9]|gpt-5)/.test(m)) return 200_000;
      if (/^gpt-4o|^gpt-4-turbo/.test(m)) return 128_000;
      return m ? null : 128_000;
    case "gemini":
    case "gemini-cli":
      return 128_000;
    case "grok":
      return 131_072;
    case "ollama":
      return 32_768;
    default:
      return null;
  }
}

/**
 * Context window (tokens) ogstack plans against for a model, or null when the
 * model is unknown. Shown in the settings health panel; the same table drives
 * the history budget (budgetWindowTokens). Ollama reports no window up front;
 * ogstack never asks it for more than 32768.
 */
export function contextWindowTokens(provider: ProviderId, model: string): number | null {
  return knownWindow(provider, model);
}

/**
 * Window the chat budget uses: the table value (what the health panel shows),
 * or a conservative per-provider default when the model is unknown, or
 * FALLBACK_WINDOW_TOKENS for an unknown provider. Does not subtract CLI
 * overhead; see CLI_PROMPT_OVERHEAD_TOKENS.
 */
export function budgetWindowTokens(provider: string, model?: string): number {
  return knownWindow(provider, model) ?? PROVIDER_FALLBACK_WINDOWS[provider as ProviderId] ?? FALLBACK_WINDOW_TOKENS;
}
