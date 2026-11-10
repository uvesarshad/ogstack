import { estimateTokens } from "../context-builder";
import { getModel } from "../credentials";
import type { GStackSettings, ProviderId } from "../settings";
import { VAULT_TOOLS } from "../tools/vault-tools";
import { DEFAULT_MODELS, contextWindowTokens } from "./models";
import { resolveScoutTarget } from "./scout-target";

// Pure helpers behind the settings "Provider health" panel: what model runs,
// which model the note-ranking step will use, and how big a request is likely
// to be next to the model's context window. Estimates only (the same rough
// tokenizer the context builder uses).

export interface ModelChoice {
  provider: ProviderId;
  /** What is sent to the provider; empty for CLI providers that pick their own. */
  model: string;
  /** True when the user's field is blank and the built-in default applies. */
  isDefault: boolean;
}

export function mainModelChoice(settings: GStackSettings): ModelChoice {
  const provider = settings.provider;
  const own = getModel(settings, provider).trim();
  return { provider, model: own || DEFAULT_MODELS[provider], isDefault: own === "" };
}

/** One line telling the user which model the note-ranking step will use. */
export function describeScoutChoice(settings: GStackSettings): string {
  if (!settings.scoutEnabled) return "Note ranking is off, so no ranking model is used.";
  const t = resolveScoutTarget(settings);
  if (!t) return "The ranking provider is not recognised. Pick one in Settings → ogstack.";
  const model = t.model ? `“${t.model}”` : "the provider's own default model";
  return `Note ranking will use ${model} on ${t.provider}${t.inherited ? " (same provider as your main one)" : ""}.`;
}

// Fixed overhead of the agent tool definitions, counted once.
const TOOL_DEFS_TOKENS = estimateTokens(JSON.stringify(Object.values(VAULT_TOOLS)));

export interface PromptEstimate {
  /** Rough tokens in one request: context budget + active note + (agent) tool definitions. */
  promptTokens: number;
  /** Reply headroom asked for (settings.maxOutputTokens). */
  outputTokens: number;
  windowTokens: number | null;
  /** (prompt + output) / window, or null when the window is unknown. */
  percent: number | null;
  level: "ok" | "warn" | "err";
  text: string;
}

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * Estimated request size against the main model's context window. The active
 * note is always sent in full on top of the linked-note budget, so it is counted
 * separately from `settings.maxTokens`.
 */
export function estimatePrompt(settings: GStackSettings, activeNoteText = ""): PromptEstimate {
  const { provider, model } = mainModelChoice(settings);
  const active = activeNoteText ? estimateTokens(activeNoteText) : 0;
  const promptTokens = Math.max(0, settings.maxTokens) + active + TOOL_DEFS_TOKENS;
  const outputTokens = Math.max(0, settings.maxOutputTokens);
  const windowTokens = contextWindowTokens(provider, model);
  const parts = `about ${fmt(promptTokens)} tokens (note budget ${fmt(settings.maxTokens)}${active ? `, open note ${fmt(active)}` : ""}, tool definitions ${fmt(TOOL_DEFS_TOKENS)}) plus up to ${fmt(outputTokens)} for the reply`;
  if (windowTokens === null) {
    return { promptTokens, outputTokens, windowTokens, percent: null, level: "ok", text: `A request is ${parts}. The context window for “${model}” is unknown.` };
  }
  const percent = Math.round(((promptTokens + outputTokens) / windowTokens) * 100);
  const level = percent > 100 ? "err" : percent > 80 ? "warn" : "ok";
  const verdict =
    level === "err"
      ? "That is more than the model can take. Lower the token budget or pick a larger-window model."
      : level === "warn"
        ? "That is close to the limit; long notes may be cut off."
        : "That fits comfortably.";
  return {
    promptTokens,
    outputTokens,
    windowTokens,
    percent,
    level,
    text: `A request is ${parts}: ${percent}% of the ~${fmt(windowTokens)}-token window for “${model}”. ${verdict}`,
  };
}

/**
 * The network origin a provider's calls go to, for the transport-mode line in
 * the health panel. Null for the CLI providers (they run a local program).
 */
export function providerOrigin(settings: GStackSettings, provider: ProviderId): string | null {
  switch (provider) {
    case "claude": return "https://api.anthropic.com";
    case "openai": return "https://api.openai.com";
    case "gemini": return "https://generativelanguage.googleapis.com";
    case "grok": return "https://api.x.ai";
    case "ollama": return settings.ollamaHost;
    default: return null;
  }
}
