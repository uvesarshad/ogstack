import type { GStackSettings, ProviderId } from "./settings";

export const PROVIDER_IDS: readonly ProviderId[] = [
  "claude",
  "openai",
  "gemini",
  "grok",
  "ollama",
  "claude-cli",
  "codex-cli",
  "gemini-cli",
];

export function isCliProvider(p: string): boolean {
  return p === "claude-cli" || p === "codex-cli" || p === "gemini-cli";
}

// Providers that need no API key: the local Ollama server and the CLI wrappers.
export function isLocalOrCliProvider(p: string): boolean {
  return p === "ollama" || isCliProvider(p);
}

// Providers that send notes to a third-party cloud API with a user-held key.
export function isCloudProvider(p: string): boolean {
  return p === "claude" || p === "openai" || p === "gemini" || p === "grok";
}

// Providers that can run the agent tool loop (agent skills): the Claude API and
// the Claude / Gemini CLIs.
export function isAgentCapableProvider(p: string): boolean {
  return p === "claude" || p === "claude-cli" || p === "gemini-cli";
}

// Per-provider key. The legacy single `apiKey` only applies to the currently
// selected provider and only while apiKeys has no entry for it, so one
// provider's key is never handed to another.
export function getApiKey(settings: GStackSettings, provider: ProviderId = settings.provider): string {
  const own = settings.apiKeys?.[provider];
  if (own !== undefined) return own;
  return provider === settings.provider ? settings.apiKey ?? "" : "";
}

// Per-provider model override ("" means use the provider default). Same legacy rule as getApiKey.
export function getModel(settings: GStackSettings, provider: ProviderId = settings.provider): string {
  const own = settings.models?.[provider];
  if (own !== undefined) return own;
  return provider === settings.provider ? settings.model ?? "" : "";
}

export function hasCredentials(settings: GStackSettings, provider: ProviderId = settings.provider): boolean {
  if (isLocalOrCliProvider(provider)) return true;
  return getApiKey(settings, provider).trim() !== "";
}
