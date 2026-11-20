import { describe, it, expect, vi, afterEach } from "vitest";

// Obsidian's getLanguage() (1.8.7+) is not in the shared mock, so this file adds it.
const lang = vi.hoisted(() => ({ value: "en" as string | undefined, throws: false }));
vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getLanguage: () => {
      if (lang.throws) throw new Error("getLanguage unavailable");
      return lang.value;
    },
  };
});

import { currentLocale, detectLocale, normalizeLocale, resetLocale, setLocale, t, type MessageKey } from "../i18n";
import { de } from "../i18n/de";
import { en } from "../i18n/en";

afterEach(() => {
  lang.value = "en";
  lang.throws = false;
  window.localStorage.clear();
  resetLocale();
});

describe("t(): lookup and interpolation", () => {
  it("returns the English text by default", () => {
    setLocale("en");
    expect(t("common.cancel")).toBe("Cancel");
    expect(t("welcome.title")).toBe("Welcome to ogstack");
  });

  it("fills {name} placeholders, including numbers, and every occurrence", () => {
    setLocale("en");
    expect(t("onboarding.progress", { done: 2, total: 3 })).toBe("2 of 3 done");
    expect(t("settings.cli.path.otherCli", { label: "Codex CLI" })).toContain("not Codex CLI. Paste the path to the Codex CLI program");
  });

  it("leaves a placeholder alone when no value is given, and does not treat values as patterns", () => {
    setLocale("en");
    expect(t("onboarding.progress", { done: 1 })).toBe("1 of {total} done");
    expect(t("onboarding.progress")).toBe("{done} of {total} done");
    expect(t("onboarding.progress", { done: "$&", total: "$1" })).toBe("$& of $1 done");
  });

  it("does not touch literal braces in text that has no placeholders to fill", () => {
    setLocale("en");
    expect(t("gettingStarted.note")).toContain("{{VAULT_CONTEXT}}");
  });

  it("returns the key itself for a key that does not exist", () => {
    setLocale("en");
    expect(t("no.such.key" as MessageKey)).toBe("no.such.key");
  });
});

describe("t(): German and fallback", () => {
  it("uses the German catalogue after setLocale('de')", () => {
    setLocale("de");
    expect(currentLocale()).toBe("de");
    expect(t("common.cancel")).toBe("Abbrechen");
    expect(t("onboarding.progress", { done: 1, total: 3 })).toBe("1 von 3 erledigt");
  });

  it("falls back to English for a missing or empty German entry", () => {
    setLocale("de");
    const table = de as Record<string, string>;
    const saved = table["common.cancel"];
    try {
      table["common.cancel"] = "";
      expect(t("common.cancel")).toBe(en["common.cancel"]);
      delete table["common.cancel"];
      expect(t("common.cancel")).toBe(en["common.cancel"]);
    } finally {
      table["common.cancel"] = saved;
    }
    expect(t("common.cancel")).toBe("Abbrechen");
  });

  it("falls back to English for a language that is not translated", () => {
    setLocale("fr");
    expect(currentLocale()).toBe("en");
    expect(t("common.cancel")).toBe("Cancel");
  });
});

describe("normalizeLocale", () => {
  it("maps regional and oddly written codes to a supported locale", () => {
    expect(normalizeLocale("de")).toBe("de");
    expect(normalizeLocale("de-AT")).toBe("de");
    expect(normalizeLocale("de_CH")).toBe("de");
    expect(normalizeLocale("DE")).toBe("de");
    expect(normalizeLocale(" en-GB ")).toBe("en");
  });

  it("gives English for unsupported, empty or missing codes", () => {
    expect(normalizeLocale("zh-TW")).toBe("en");
    expect(normalizeLocale("")).toBe("en");
    expect(normalizeLocale(null)).toBe("en");
    expect(normalizeLocale(undefined)).toBe("en");
  });
});

describe("detectLocale", () => {
  it("reads Obsidian's language through getLanguage()", () => {
    lang.value = "de";
    expect(detectLocale()).toBe("de");
    lang.value = "ja";
    expect(detectLocale()).toBe("en");
  });

  it("falls back to the stored language when getLanguage() fails", () => {
    lang.throws = true;
    window.localStorage.setItem("language", "de");
    expect(detectLocale()).toBe("de");
  });

  it("is English when nothing is set", () => {
    lang.throws = true;
    expect(detectLocale()).toBe("en");
    lang.throws = false;
    lang.value = undefined;
    expect(detectLocale()).toBe("en");
  });
});

describe("lazy locale", () => {
  it("detects the language on first use and keeps it until reset", () => {
    resetLocale();
    lang.value = "de";
    expect(t("common.cancel")).toBe("Abbrechen");
    lang.value = "en";
    expect(t("common.cancel")).toBe("Abbrechen");
    resetLocale();
    expect(t("common.cancel")).toBe("Cancel");
  });

  it("an explicit setLocale wins over detection", () => {
    lang.value = "de";
    setLocale("en");
    expect(t("common.cancel")).toBe("Cancel");
  });
});
