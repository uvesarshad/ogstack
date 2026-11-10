import { GStackSettings, ProviderId } from "../settings";
import { getApiKey, getModel } from "../credentials";
import { ClaudeProvider } from "./claude";
import { CliProvider, CliKind } from "./cli";
import { GeminiProvider } from "./gemini";
import { GrokProvider } from "./grok";
import { OllamaProvider } from "./ollama";
import { OpenAIProvider } from "./openai";
import { DEFAULT_MODELS, defaultScoutModel } from "./models";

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
  return new Error(`Unknown provider "${String(p)}". Choose a provider in Settings → ogstack.`);
}

export function getProvider(settings: GStackSettings, cwd?: string): LLMProvider {
  const provider = settings.provider;
  const model = getModel(settings, provider);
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

// Before per-provider scout defaults existed this Gemini model was saved as
// everyone's scout model. Seen on a non-Gemini scout it is an untouched default,
// not a choice the user made, so it is ignored there.
const LEGACY_SCOUT_MODEL = "gemini-2.0-flash-lite";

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
  const explicit = (settings.scoutModel ?? "").trim();
  const untouchedLegacy = explicit === LEGACY_SCOUT_MODEL && scoutProviderId !== "gemini";
  const mainModel = getModel(settings, scoutProviderId) || DEFAULT_MODELS[scoutProviderId];
  const scoutModel =
    (explicit && !untouchedLegacy ? explicit : "") || defaultScoutModel(scoutProviderId) || mainModel;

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
      return new CliProvider(scoutProviderId as CliKind, scoutModel, scoutCliPath, cwd);
    default:
      throw unknownProvider(scoutProviderId);
  }
}
