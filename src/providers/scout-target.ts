import { getModel } from "../credentials";
import type { GStackSettings, ProviderId } from "../settings";
import { DEFAULT_MODELS, defaultScoutModel } from "./models";

// Before per-provider scout defaults existed this Gemini model was saved as
// everyone's scout model. Seen on a non-Gemini scout it is an untouched default,
// not a choice the user made, so it is ignored there.
const LEGACY_SCOUT_MODEL = "gemini-2.0-flash-lite";

export interface ScoutTarget {
  /** Provider that ranks notes ("inherit" already resolved to the main one). */
  provider: ProviderId;
  /** Model it will use: the user's choice, else the cheap default, else the main model. */
  model: string;
  inherited: boolean;
}

/** Which provider and model the note-ranking step will use. Single source of truth for getScoutProvider and the settings health panel. */
export function resolveScoutTarget(settings: GStackSettings): ScoutTarget | null {
  const inherited = settings.scoutProvider === "inherit" || !settings.scoutProvider;
  const provider = (inherited ? settings.provider : settings.scoutProvider) as ProviderId;
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, provider)) return null;
  const explicit = (settings.scoutModel ?? "").trim();
  const untouchedLegacy = explicit === LEGACY_SCOUT_MODEL && provider !== "gemini";
  const mainModel = getModel(settings, provider) || DEFAULT_MODELS[provider];
  const model = (explicit && !untouchedLegacy ? explicit : "") || defaultScoutModel(provider) || mainModel;
  return { provider, model, inherited };
}
