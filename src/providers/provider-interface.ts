import { GStackSettings, ProviderId } from "../settings";
import { getApiKey, getModel, isCliProvider } from "../credentials";
import { cliUnavailableOnMobile, isDesktop } from "./platform";
import { ClaudeProvider } from "./claude";
import { CliProvider, CliKind } from "./cli";
import { GeminiProvider } from "./gemini";
import { GrokProvider } from "./grok";
import { OllamaProvider } from "./ollama";
import { OpenAIProvider } from "./openai";
import { DEFAULT_MODELS, defaultScoutModel } from "./models";
import { resolveScoutTarget } from "./scout-target";

export { DEFAULT_MODELS, defaultScoutModel };

export interface LLMMessage {
  role: "user" | "assistant";
  content: string;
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
}

/** True when `p` is one of the provider ids ogstack knows. */
export function isKnownProvider(p: unknown): p is ProviderId {
  return typeof p === "string" && Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, p);
}

/**
 * Provider for one run, optionally overridden per skill. The key and the saved
 * model are always looked up for the provider actually used (never borrowed from
 * the main provider). An unknown provider id is a clear error.
 */
export function getProviderFor(
  settings: GStackSettings,
  override: ProviderOverride = {},
  cwd?: string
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
      return new CliProvider(provider as CliKind, model, settings.cliPath, cwd, settings.allowAgentWrites === true);
    default:
      throw unknownProvider(provider);
  }
}

export function getProvider(settings: GStackSettings, cwd?: string): LLMProvider {
  return getProviderFor(settings, {}, cwd);
}

export function getScoutProvider(settings: GStackSettings, cwd?: string): LLMProvider {
  // "inherit" means reuse the main provider's credentials (just with the scout model).
  const useInherit = settings.scoutProvider === "inherit" || !settings.scoutProvider;
  const scoutProviderId = (useInherit ? settings.provider : settings.scoutProvider) as ProviderId;
  const scoutApiKey = useInherit ? getApiKey(settings, settings.provider) : settings.scoutApiKey;
  const scoutCliPath = useInherit ? settings.cliPath : settings.scoutCliPath;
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
      if (!isDesktop()) throw cliUnavailableOnMobile(scoutProviderId);
      return new CliProvider(scoutProviderId as CliKind, scoutModel, scoutCliPath, cwd);
    default:
      throw unknownProvider(scoutProviderId);
  }
}
