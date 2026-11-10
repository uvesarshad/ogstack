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
