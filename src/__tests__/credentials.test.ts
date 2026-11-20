import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS, GStackSettings } from "../settings";
import {
  PROVIDER_IDS,
  isCliProvider,
  isLocalOrCliProvider,
  isCloudProvider,
  isAgentCapableProvider,
  hasNativeToolAdapter,
  getApiKey,
  getModel,
  hasCredentials,
  getCliPath,
  parseCliEnv,
  cloudVendorFor,
} from "../credentials";
import { isLocalOrCliProvider as barIsLocalOrCli } from "../bar-chat";
import { supportsNativeTools } from "../agent/run-agent";

function s(over: Partial<GStackSettings> = {}): GStackSettings {
  return { ...DEFAULT_SETTINGS, ...over };
}

describe("provider classification", () => {
  it("lists all eight providers", () => {
    expect([...PROVIDER_IDS].sort()).toEqual(
      ["claude", "claude-cli", "codex-cli", "gemini", "gemini-cli", "grok", "ollama", "openai"]
    );
  });

  it("classifies cli, local, cloud and agent providers", () => {
    expect(PROVIDER_IDS.filter(isCliProvider)).toEqual(["claude-cli", "codex-cli", "gemini-cli"]);
    expect(PROVIDER_IDS.filter(isCloudProvider)).toEqual(["claude", "openai", "gemini", "grok"]);
    expect(PROVIDER_IDS.filter(isLocalOrCliProvider)).toEqual(["ollama", "claude-cli", "codex-cli", "gemini-cli"]);
    expect(PROVIDER_IDS.filter(isAgentCapableProvider)).toEqual(["claude", "openai", "gemini", "grok", "ollama", "claude-cli", "gemini-cli"]);
  });

  it("agent capability: native adapters + claude/gemini CLIs, never codex-cli or unknown ids", () => {
    expect(isAgentCapableProvider("codex-cli")).toBe(false);
    expect(isAgentCapableProvider("nope")).toBe(false);
    for (const p of PROVIDER_IDS) expect(hasNativeToolAdapter(p)).toBe(supportsNativeTools(p));
    expect(hasNativeToolAdapter("claude-cli")).toBe(false);
  });

  it("every provider is exactly one of cloud or local/cli", () => {
    for (const p of PROVIDER_IDS) expect(isCloudProvider(p)).toBe(!isLocalOrCliProvider(p));
  });

  it("matches the bar-chat definition of isLocalOrCliProvider", () => {
    for (const p of [...PROVIDER_IDS, "nope"]) expect(isLocalOrCliProvider(p)).toBe(barIsLocalOrCli(p));
  });
});

describe("getApiKey / getModel", () => {
  it("prefers the per-provider entry", () => {
    const st = s({ provider: "claude", apiKey: "legacy", apiKeys: { claude: "new" } });
    expect(getApiKey(st)).toBe("new");
  });

  it("falls back to the legacy key only for the selected provider", () => {
    const st = s({ provider: "claude", apiKey: "legacy" });
    expect(getApiKey(st)).toBe("legacy");
    expect(getApiKey(st, "claude")).toBe("legacy");
    expect(getApiKey(st, "openai")).toBe("");
    expect(getApiKey(st, "gemini")).toBe("");
  });

  it("an explicit empty entry suppresses the legacy fallback", () => {
    const st = s({ provider: "claude", apiKey: "legacy", apiKeys: { claude: "" } });
    expect(getApiKey(st)).toBe("");
  });

  it("never leaks one provider's key to another", () => {
    const st = s({ provider: "openai", apiKey: "legacy", apiKeys: { claude: "ck" } });
    expect(getApiKey(st, "claude")).toBe("ck");
    expect(getApiKey(st, "openai")).toBe("legacy");
    expect(getApiKey(st, "grok")).toBe("");
  });

  it("getModel follows the same rule and returns empty when unset", () => {
    const st = s({ provider: "claude", model: "legacy-m", models: { openai: "gpt-x" } });
    expect(getModel(st)).toBe("legacy-m");
    expect(getModel(st, "openai")).toBe("gpt-x");
    expect(getModel(st, "gemini")).toBe("");
    expect(getModel(s())).toBe("");
  });

  it("tolerates settings missing the maps (old runtime data)", () => {
    const st = { ...DEFAULT_SETTINGS, apiKeys: undefined, models: undefined } as unknown as GStackSettings;
    expect(getApiKey(st)).toBe("");
    expect(getModel(st)).toBe("");
  });
});

describe("hasCredentials", () => {
  it("is true for local and cli providers without a key", () => {
    for (const p of ["ollama", "claude-cli", "codex-cli", "gemini-cli"] as const) {
      expect(hasCredentials(s({ provider: p }))).toBe(true);
    }
  });

  it("requires a non-empty key for cloud providers", () => {
    expect(hasCredentials(s({ provider: "claude" }))).toBe(false);
    expect(hasCredentials(s({ provider: "claude", apiKeys: { claude: "  " } }))).toBe(false);
    expect(hasCredentials(s({ provider: "claude", apiKeys: { claude: "k" } }))).toBe(true);
    expect(hasCredentials(s({ provider: "claude", apiKey: "legacy" }))).toBe(true);
  });

  it("checks the named provider, not the selected one", () => {
    const st = s({ provider: "claude", apiKeys: { claude: "k" } });
    expect(hasCredentials(st, "openai")).toBe(false);
    expect(hasCredentials(st, "ollama")).toBe(true);
  });
});

describe("cloudVendorFor (A8)", () => {
  it("names the company that receives notes for cloud and CLI providers, and nobody for Ollama", () => {
    expect(cloudVendorFor("claude")).toBe("Anthropic");
    expect(cloudVendorFor("claude-cli")).toBe("Anthropic");
    expect(cloudVendorFor("openai")).toBe("OpenAI");
    expect(cloudVendorFor("codex-cli")).toBe("OpenAI");
    expect(cloudVendorFor("gemini")).toBe("Google");
    expect(cloudVendorFor("gemini-cli")).toBe("Google");
    expect(cloudVendorFor("grok")).toBe("xAI");
    expect(cloudVendorFor("ollama")).toBeNull();
    expect(cloudVendorFor("nope")).toBeNull();
  });
});

describe("getCliPath", () => {
  it("returns the CLI's own saved path, or empty for PATH lookup", () => {
    const st = s({ cliPaths: { "claude-cli": "/opt/claude" }, cliPath: "/legacy" });
    expect(getCliPath(st, "claude-cli")).toBe("/opt/claude");
    expect(getCliPath(st, "codex-cli")).toBe("");
  });
  it("copes with settings that have no cliPaths map", () => {
    expect(getCliPath({ ...s(), cliPaths: undefined as unknown as GStackSettings["cliPaths"] }, "gemini-cli")).toBe("");
  });
});

describe("parseCliEnv", () => {
  it("reads KEY=VALUE lines, trimming, skipping blanks and comments", () => {
    expect(parseCliEnv("A=1\n\n  # comment\n B = two words \r\nC=")).toEqual({ A: "1", B: "two words", C: "" });
  });
  it("keeps everything after the first = in the value", () => {
    expect(parseCliEnv("URL=https://x?a=b")).toEqual({ URL: "https://x?a=b" });
  });
  it("ignores lines without = and invalid keys", () => {
    expect(parseCliEnv("JUSTTEXT\n1BAD=x\nBAD-KEY=y\n=novalue\nOK_2=z")).toEqual({ OK_2: "z" });
  });
  it("later lines win, and __proto__ is just a key", () => {
    const env = parseCliEnv("A=1\nA=2\n__proto__=p");
    expect(env.A).toBe("2");
    expect(Object.keys(env)).toEqual(["A", "__proto__"]);
    expect(({} as Record<string, unknown>).p).toBeUndefined();
  });
  it("returns an empty map for empty or non-string input", () => {
    expect(parseCliEnv("")).toEqual({});
    expect(parseCliEnv(undefined as unknown as string)).toEqual({});
  });
});
