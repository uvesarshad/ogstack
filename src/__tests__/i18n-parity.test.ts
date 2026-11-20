import { describe, it, expect } from "vitest";
import { de } from "../i18n/de";
import { en } from "../i18n/en";

// Every language must carry exactly the keys English has, with the same {placeholders},
// and keep product names as they are. The type of de.ts catches a missing key at compile
// time; this test also covers extra keys, empty text and placeholder drift at run time.

const PLACEHOLDER = /\{(\w+)\}/g;
const PRODUCT_NAMES = ["ogstack", "Obsidian", "Claude Code", "Codex CLI", "Gemini CLI", "Ollama", "OpenAI", "Anthropic"];

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))].sort();
}

const languages: Array<[string, Record<string, string>]> = [["de", de]];
const enTable: Record<string, string> = en;

describe("translation catalogues", () => {
  it("English has no empty strings", () => {
    for (const [key, text] of Object.entries(enTable)) {
      expect(text.trim(), `en: ${key}`).not.toBe("");
    }
  });

  for (const [code, table] of languages) {
    describe(code, () => {
      it("has every English key and no extra ones", () => {
        const missing = Object.keys(enTable).filter((k) => !(k in table));
        const extra = Object.keys(table).filter((k) => !(k in enTable));
        expect(missing, `missing in ${code}`).toEqual([]);
        expect(extra, `extra in ${code}`).toEqual([]);
      });

      it("has no empty strings", () => {
        for (const [key, text] of Object.entries(table)) {
          expect(typeof text, `${code}: ${key}`).toBe("string");
          expect(text.trim(), `${code}: ${key}`).not.toBe("");
        }
      });

      it("uses the same {placeholders} as English", () => {
        for (const key of Object.keys(enTable)) {
          expect(placeholders(table[key] ?? ""), `${code}: ${key}`).toEqual(placeholders(enTable[key]));
        }
      });

      it("keeps product names untranslated", () => {
        for (const key of Object.keys(enTable)) {
          for (const name of PRODUCT_NAMES) {
            if (enTable[key].includes(name)) expect(table[key] ?? "", `${code}: ${key} should mention ${name}`).toContain(name);
          }
        }
      });
    });
  }
});
