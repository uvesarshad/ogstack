import { GStackSettings, ProviderId } from "../settings";
import { getApiKey, getCliPath, getModel, isCliProvider, parseCliEnv } from "../credentials";
import { cliUnavailableOnMobile, isDesktop } from "./platform";
import { ClaudeProvider } from "./claude";
import { CliProvider } from "./cli";
import { GeminiProvider } from "./gemini";
import { GrokProvider } from "./grok";
import { OllamaProvider } from "./ollama";
import { OpenAIProvider } from "./openai";
import { DEFAULT_MODELS, defaultScoutModel } from "./models";
import { resolveScoutTarget } from "./scout-target";
import { DEFAULT_VAULT_CONFIG_DIR } from "./cli/types";
import type { CliActivity, CliKind, CliPurpose, CliRunInfo, CliRunOptions, CliSessionRequest } from "./cli/types";

export { DEFAULT_MODELS, defaultScoutModel };

/** Image types the vision-capable API providers accept. */
export type LLMImageMediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** One image sent with a message: base64 bytes, without any `data:` prefix. */
export interface LLMImage {
  mediaType: LLMImageMediaType;
  data: string;
}

export interface LLMMessage {
  role: "user" | "assistant";
  content: string;
  /**
   * Images attached to a user message (API providers with vision only; CLI
   * providers never receive them). Absent or empty = a plain text message,
   * serialised exactly as before. Providers ignore images on assistant turns.
   */
  images?: LLMImage[];
}

export interface LLMRequest {
  systemPrompt: string;
  userMessage?: string; // single-turn; ignored when messages is provided
  messages?: LLMMessage[]; // multi-turn conversation history
  model?: string;
  // Contract fields (providers implement them in later work; all optional):
  signal?: AbortSignal; // abort the in-flight request
  maxOutputTokens?: number; // output cap; provider default when unset
  onStop?: (info: StopInfo) => void; // called once when the stream ends
  onUsage?: (u: UsageInfo) => void; // token usage when the provider reports it
  // CLI-only fields (claude-cli, codex-cli, gemini-cli). Other providers ignore them.
  /** Start (`resume: false`) or continue (`resume: true`) the CLI's own session with this id. */
  cliSession?: CliSessionRequest;
  /** Called when the CLI reports facts about the run (model, session id, billing, rate limit). May be called more than once. */
  onRunInfo?: (info: CliRunInfo) => void;
  /** Called for each visible step the CLI takes (tool call, denial, retry…). */
  onActivity?: (a: CliActivity) => void;
}

export interface StopInfo {
  reason: "complete" | "max_tokens" | "error" | "aborted" | "unknown";
  message?: string;
}

export interface UsageInfo {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

export interface LLMProvider {
  stream(request: LLMRequest): AsyncGenerator<string, void, unknown>;
}

function unknownProvider(p: unknown): Error {
  return new Error(
    `Unknown provider "${String(p)}". Choose a provider in Settings → ogstack. Known providers: ${Object.keys(DEFAULT_MODELS).join(", ")}.`
  );
}

export interface ProviderOverride {
  /** Provider id to use instead of settings.provider (e.g. from a skill's frontmatter). */
  provider?: string;
  /** Model to use instead of that provider's saved model. */
  model?: string;
  /**
   * What the run is for (CLI providers only; default "chat"). Only "agent" can
   * get CLI write tools, and only with the user's direct-edits setting on and
   * an allowed folder set. "side" = test ping, compaction, scout.
   */
  purpose?: CliPurpose;
}

/** True when `p` is one of the provider ids ogstack knows. */
export function isKnownProvider(p: unknown): p is ProviderId {
  return typeof p === "string" && Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, p);
}

/**
 * Run options for a CLI provider, from settings. CLI write tools need purpose
 * "agent", the user's direct-edits setting and at least one allowed folder;
 * the config dir, `_agent` and excluded folders are always protected. Reads of
 * the config dir, ogstack's chat files and snapshots, and excluded folders are
 * denied. `configDir` is the vault's config folder (Vault.configDir).
 */
export function cliRunOptionsFor(
  settings: GStackSettings,
  kind: CliKind,
  purpose: CliPurpose = "chat",
  configDir = DEFAULT_VAULT_CONFIG_DIR
): CliRunOptions {
  const exclude = Array.isArray(settings.excludeFolders) ? settings.excludeFolders : [];
  const allowed = Array.isArray(settings.allowedWriteFolders) ? settings.allowedWriteFolders : [];
  const writePolicy =
    purpose === "agent" && settings.allowAgentWrites === true && settings.cliDirectEdits === true && allowed.length > 0
      ? { allowedFolders: [...allowed], protectedFolders: [configDir, "_agent", ...exclude] }
      : null;
  return {
    purpose,
    writePolicy,
    readDeny: [configDir, "_agent/snapshots", "_agent/chats", ...exclude],
    loginOnly: settings.cliLoginOnly !== false,
    extraEnv: parseCliEnv(settings.cliEnv?.[kind] ?? ""),
  };
}

/**
 * Provider for one run, optionally overridden per skill. The key and the saved
 * model are always looked up for the provider actually used (never borrowed from
 * the main provider). An unknown provider id is a clear error. `configDir` is
 * the vault's config folder (Vault.configDir), protected from CLI reads/writes.
 */
export function getProviderFor(
  settings: GStackSettings,
  override: ProviderOverride = {},
  cwd?: string,
  configDir = DEFAULT_VAULT_CONFIG_DIR
): LLMProvider {
  const wanted = override.provider?.trim() || settings.provider;
  if (!isKnownProvider(wanted)) throw unknownProvider(wanted);
  const provider: ProviderId = wanted;
  if (isCliProvider(provider) && !isDesktop()) throw cliUnavailableOnMobile(provider);
  const model = override.model?.trim() || getModel(settings, provider);
  const key = getApiKey(settings, provider);
  switch (provider) {
    case "claude":
      return new ClaudeProvider(key, model || DEFAULT_MODELS.claude, {
        maxOutputTokens: settings.maxOutputTokens,
      });
    case "openai":
      return new OpenAIProvider(key, model || DEFAULT_MODELS.openai);
    case "gemini":
      return new GeminiProvider(key, model || DEFAULT_MODELS.gemini);
    case "grok":
      return new GrokProvider(key, model || DEFAULT_MODELS.grok);
    case "ollama":
      return new OllamaProvider(settings.ollamaHost, model || DEFAULT_MODELS.ollama);
    case "claude-cli":
    case "codex-cli":
    case "gemini-cli":
      return new CliProvider(
        provider,
        model,
        getCliPath(settings, provider),
        cwd,
        cliRunOptionsFor(settings, provider, override.purpose ?? "chat", configDir)
      );
    default:
      throw unknownProvider(provider);
  }
}

export function getProvider(settings: GStackSettings, cwd?: string): LLMProvider {
  return getProviderFor(settings, {}, cwd);
}

export function getScoutProvider(settings: GStackSettings, cwd?: string, configDir = DEFAULT_VAULT_CONFIG_DIR): LLMProvider {
  // "inherit" means reuse the main provider's credentials (just with the scout model).
  const useInherit = settings.scoutProvider === "inherit" || !settings.scoutProvider;
  const scoutProviderId = (useInherit ? settings.provider : settings.scoutProvider) as ProviderId;
  const scoutApiKey = useInherit ? getApiKey(settings, settings.provider) : settings.scoutApiKey;
  const scoutOllamaHost = useInherit ? settings.ollamaHost : (settings.scoutOllamaHost || settings.ollamaHost);

  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, scoutProviderId)) {
    throw unknownProvider(scoutProviderId);
  }

  // scoutModel if set, else the provider's cheap scout model, else the main model.
  const scoutModel = resolveScoutTarget(settings)?.model ?? DEFAULT_MODELS[scoutProviderId];

  switch (scoutProviderId) {
    case "claude":
      return new ClaudeProvider(scoutApiKey, scoutModel, { maxOutputTokens: settings.maxOutputTokens, maxRetries: 0 });
    case "openai":
      return new OpenAIProvider(scoutApiKey, scoutModel, { maxRetries: 0 });
    case "gemini":
      return new GeminiProvider(scoutApiKey, scoutModel, { maxRetries: 0 });
    case "grok":
      return new GrokProvider(scoutApiKey, scoutModel, { maxRetries: 0 });
    case "ollama":
      return new OllamaProvider(scoutOllamaHost, scoutModel, { maxRetries: 0 });
    case "claude-cli":
    case "codex-cli":
    case "gemini-cli":
    {
      if (!isDesktop()) throw cliUnavailableOnMobile(scoutProviderId);
      // An explicit scout CLI may have its own path; otherwise that CLI's saved path.
      const explicitPath = useInherit ? "" : (settings.scoutCliPath ?? "").trim();
      const scoutCliPath = explicitPath || getCliPath(settings, scoutProviderId);
      // The scout only ranks notes: no tools, no writes, no session.
      return new CliProvider(
        scoutProviderId,
        scoutModel,
        scoutCliPath,
        cwd,
        cliRunOptionsFor(settings, scoutProviderId, "side", configDir)
      );
    }
    default:
      throw unknownProvider(scoutProviderId);
  }
}
