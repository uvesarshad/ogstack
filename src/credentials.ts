import type { GStackSettings, ProviderId } from "./settings";
import type { CliKind } from "./providers/cli/types";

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

// The company that receives your notes when this provider runs: the API vendor
// for the cloud providers, and the CLI's own vendor for the CLI providers (the
// CLI sends the notes on, using the account it is signed in to). Null for Ollama,
// which stays on your network. Used by the cloud disclosure (A8).
export function cloudVendorFor(provider: string): string | null {
  switch (provider) {
    case "claude":
    case "claude-cli":
      return "Anthropic";
    case "openai":
    case "codex-cli":
      return "OpenAI";
    case "gemini":
    case "gemini-cli":
      return "Google";
    case "grok":
      return "xAI";
    default:
      return null;
  }
}

// Providers with a native tool-calling adapter in src/agent/run-agent.ts
// (kept in step with supportsNativeTools; a test asserts they agree).
const NATIVE_TOOL_PROVIDERS: readonly string[] = ["claude", "openai", "gemini", "grok", "ollama"];

// True when ogstack's own tool loop (runAgent) can drive this provider.
export function hasNativeToolAdapter(p: string): boolean {
  return NATIVE_TOOL_PROVIDERS.includes(p);
}

// Providers that can run agent skills: every API provider with a native tool
// adapter, plus the Claude and Gemini CLIs (which run their own agent path).
// codex-cli cannot.
export function isAgentCapableProvider(p: string): boolean {
  return hasNativeToolAdapter(p) || p === "claude-cli" || p === "gemini-cli";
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

// Saved binary path for one CLI ("" = look it up on PATH). Each CLI has its own
// entry; the legacy single `cliPath` is only a migration source (migrateSettings).
export function getCliPath(settings: GStackSettings, kind: CliKind): string {
  return settings.cliPaths?.[kind] ?? "";
}

const ENV_KEY_RX = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Parse the user's extra environment for a CLI: one KEY=VALUE per line. Blank
// lines and `#` comments are skipped, as are lines without `=` or with an
// invalid key. Key and value are trimmed; an empty value is kept. Later lines
// win over earlier ones.
export function parseCliEnv(text: string): Record<string, string> {
  // No prototype, so a `__proto__=` line is just a key.
  const out = Object.create(null) as Record<string, string>;
  if (typeof text !== "string") return out;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (!ENV_KEY_RX.test(key)) continue;
    out[key] = line.slice(eq + 1).trim();
  }
  return out;
}
