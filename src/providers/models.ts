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

// CLI aliases/names a user may type for the CLI providers, which pick their own
// default model. They are not API model ids.
export const CLI_MODEL_HINTS: Record<"claude-cli" | "codex-cli" | "gemini-cli", string[]> = {
  "claude-cli": ["sonnet", "opus", "haiku"],
  "codex-cli": ["gpt-5"],
  "gemini-cli": ["gemini-2.5-pro", "gemini-2.5-flash"],
};

/**
 * Models offered in the settings picker for a provider: its default, its cheap
 * scout model, then CLI aliases. Always backed by DEFAULT_MODELS so a retired
 * default is fixed in one place (A68). Free text is still accepted everywhere;
 * for Ollama the picker adds the models actually installed (listOllamaModels).
 */
export function modelSuggestions(provider: ProviderId): string[] {
  const out: string[] = [];
  const add = (m: string | undefined) => {
    if (m && !out.includes(m)) out.push(m);
  };
  add(DEFAULT_MODELS[provider]);
  add(defaultScoutModel(provider));
  if (provider === "claude-cli" || provider === "codex-cli" || provider === "gemini-cli") {
    for (const m of CLI_MODEL_HINTS[provider]) add(m);
  }
  return out;
}

/**
 * Approximate context window (tokens) for a model, or null when unknown. A guide
 * for the settings health panel, not a limit ogstack enforces. Ollama reports no
 * window up front; ogstack never asks it for more than 32768.
 */
export function contextWindowTokens(provider: ProviderId, model: string): number | null {
  const m = (model || DEFAULT_MODELS[provider] || "").toLowerCase();
  switch (provider) {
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
      return 1_000_000;
    case "grok":
      return 131_072;
    case "ollama":
      return 32_768;
    default:
      return null;
  }
}
