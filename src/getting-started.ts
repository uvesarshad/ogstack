// First-run welcome note. Written verbatim to `Welcome to ogstack.md` at the
// vault root the first time the plugin loads — gives the user a persistent,
// editable starting point instead of just a modal that closes.
//
// The text lives in the translation catalogues (src/i18n/note-en.ts and note-de.ts,
// key `gettingStarted.note`); this file only picks the language.

import { t } from "./i18n";
import { NOTE_EN } from "./i18n/note-en";

// The note in the user's Obsidian language (English when that language is not translated).
export function getGettingStartedNote(): string {
  return t("gettingStarted.note");
}

// The English note, kept for callers that need a fixed language.
export const GETTING_STARTED_NOTE: string = NOTE_EN;
