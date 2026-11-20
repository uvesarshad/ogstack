// Small translation layer: t(key, vars?) looks a string up in the active catalogue,
// falls back to English for a missing or empty entry, and fills {name} placeholders.
// The locale is read from Obsidian's language the first time t() runs; call
// setLocale(detectLocale()) at plugin load to fix it early. See docs/ui/i18n.md.

import { getLanguage } from "obsidian";
import { de } from "./de";
import { en, type MessageKey } from "./en";

export type { MessageKey } from "./en";
export type Locale = "en" | "de";
export type MessageVars = Record<string, string | number>;

export const SUPPORTED_LOCALES: readonly Locale[] = ["en", "de"];
const DEFAULT_LOCALE: Locale = "en";

const catalogues: Record<Locale, Record<MessageKey, string>> = { en, de };

let active: Locale | null = null;

// "de", "de-AT", "de_CH" and "DE" all mean German; anything unsupported or empty means English.
export function normalizeLocale(code: string | null | undefined): Locale {
  if (typeof code !== "string") return DEFAULT_LOCALE;
  const base = code.trim().toLowerCase().split(/[-_]/)[0];
  return (SUPPORTED_LOCALES as readonly string[]).includes(base) ? (base as Locale) : DEFAULT_LOCALE;
}

// Obsidian's configured language. Prefers the API (getLanguage, Obsidian 1.8.7+); on older
// versions reads the same value Obsidian itself stores in localStorage. English when unset.
export function detectLocale(): Locale {
  try {
    if (typeof getLanguage === "function") return normalizeLocale(getLanguage());
  } catch {
    // fall through to the stored value
  }
  try {
    if (typeof window !== "undefined") return normalizeLocale(window.localStorage.getItem("language"));
  } catch {
    // storage can be blocked
  }
  return DEFAULT_LOCALE;
}

export function setLocale(code: string): void {
  active = normalizeLocale(code);
}

export function currentLocale(): Locale {
  if (active === null) active = detectLocale();
  return active;
}

// Forget the chosen locale so the next t() detects it again (tests, language change).
export function resetLocale(): void {
  active = null;
}

export function t(key: MessageKey, vars?: MessageVars): string {
  const template = catalogues[currentLocale()][key] || en[key] || key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name];
    return value === undefined ? match : String(value);
  });
}
