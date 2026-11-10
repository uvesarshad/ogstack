import { getApiKey, getModel } from "../credentials";
import { DEFAULT_MODELS } from "../providers/models";
import type { GStackSettings, ProviderId } from "../settings";

// Per-skill runtime resolution: which provider, model, key and caps a run uses
// once a skill's frontmatter (`provider`, `model`, `max_output_tokens`) is applied
// over the user's settings. Shared by skill-runner and the chat agent path.
// Kept free of provider classes so it is cheap to import anywhere.

export interface SkillRuntimeInput {
  name?: string;
  provider?: string;
  model?: string;
  maxOutputTokens?: number;
}

export interface SkillRuntime {
  provider: ProviderId;
  /** Effective model: skill override, else the provider's saved model, else its default. */
  model: string;
  /** Key for `provider` (never borrowed from another provider). */
  apiKey: string;
  ollamaHost: string;
  maxOutputTokens: number;
  /** Per-run token cap (0 = unlimited), from settings.agentMaxRunTokens. */
  maxRunTokens: number;
  /** True when the skill switched provider or model. */
  overridden: boolean;
}

export function resolveSkillRuntime(settings: GStackSettings, skill: SkillRuntimeInput = {}): SkillRuntime {
  const wanted = skill.provider?.trim() || settings.provider;
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, wanted)) {
    const who = skill.name ? `Skill "${skill.name}"` : "This skill";
    throw new Error(
      `${who} asks for provider "${wanted}", which ogstack does not know. Use one of: ${Object.keys(DEFAULT_MODELS).join(", ")}.`
    );
  }
  const provider = wanted as ProviderId;
  const modelOverride = skill.model?.trim() ?? "";
  const model = modelOverride || getModel(settings, provider).trim() || DEFAULT_MODELS[provider];
  const out = skill.maxOutputTokens;
  const maxOutputTokens = typeof out === "number" && Number.isFinite(out) && out > 0 ? Math.floor(out) : settings.maxOutputTokens;
  const cap = settings.agentMaxRunTokens;
  return {
    provider,
    model,
    apiKey: getApiKey(settings, provider),
    ollamaHost: settings.ollamaHost,
    maxOutputTokens,
    maxRunTokens: typeof cap === "number" && Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 0,
    overridden: provider !== settings.provider || modelOverride !== "",
  };
}
