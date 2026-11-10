import { describe, it, expect, vi, afterEach } from "vitest";
import { resolveSkillRuntime } from "../agent/runtime";
import { getProvider, getProviderFor, getScoutProvider } from "../providers/provider-interface";
import { OpenAIProvider } from "../providers/openai";
import { OllamaProvider } from "../providers/ollama";
import { CliProvider } from "../providers/cli";
import { migrateSettings } from "../settings";

const settings = (over = {}) =>
  migrateSettings({ provider: "claude", apiKeys: { claude: "ck", openai: "ok", gemini: "gk" }, models: { claude: "claude-x", openai: "gpt-saved" }, ...over });

describe("resolveSkillRuntime", () => {
  it("falls back to the settings when the skill overrides nothing", () => {
    const r = resolveSkillRuntime(settings({ maxOutputTokens: 4096 }), { name: "s" });
    expect(r).toMatchObject({ provider: "claude", model: "claude-x", apiKey: "ck", maxOutputTokens: 4096, maxRunTokens: 0, overridden: false });
  });

  it("applies provider, model and max_output_tokens, resolving the key per provider", () => {
    const r = resolveSkillRuntime(settings(), { provider: "openai", model: "gpt-4.1", maxOutputTokens: 999 });
    expect(r).toMatchObject({ provider: "openai", model: "gpt-4.1", apiKey: "ok", maxOutputTokens: 999, overridden: true });
  });

  it("uses the overridden provider's saved model, then its default, when the skill gives no model", () => {
    expect(resolveSkillRuntime(settings(), { provider: "openai" }).model).toBe("gpt-saved");
    expect(resolveSkillRuntime(settings(), { provider: "gemini" }).model).toBe("gemini-2.0-flash");
  });

  it("applies a model override on the main provider", () => {
    expect(resolveSkillRuntime(settings(), { model: "claude-opus-x" })).toMatchObject({ provider: "claude", model: "claude-opus-x", overridden: true });
  });

  it("never lends the main provider's key to another provider", () => {
    expect(resolveSkillRuntime(settings({ apiKeys: { claude: "ck" } }), { provider: "grok" }).apiKey).toBe("");
  });

  it("rejects an unknown provider with the skill name and the valid ids", () => {
    expect(() => resolveSkillRuntime(settings(), { name: "weekly", provider: "bard" })).toThrow(
      /Skill "weekly" asks for provider "bard".*claude, openai, gemini, grok, ollama/
    );
  });

  it("ignores nonsense output caps and surfaces the run cap setting", () => {
    expect(resolveSkillRuntime(settings({ maxOutputTokens: 2048, agentMaxRunTokens: 50_000.9 }), { maxOutputTokens: -1 })).toMatchObject({
      maxOutputTokens: 2048,
      maxRunTokens: 50_000,
    });
  });
});

describe("getProviderFor", () => {
  it("builds the overridden provider with its own key and model", () => {
    const p = getProviderFor(settings(), { provider: "openai", model: "gpt-4.1" }) as unknown as { apiKey: string; model: string };
    expect(p).toBeInstanceOf(OpenAIProvider);
    expect(p).toMatchObject({ apiKey: "ok", model: "gpt-4.1" });
  });

  it("matches getProvider when there is no override", () => {
    expect(getProviderFor(settings())).toBeInstanceOf(getProvider(settings()).constructor);
  });

  it("throws a clear error for an unknown provider", () => {
    expect(() => getProviderFor(settings(), { provider: "mystery" })).toThrow(/Unknown provider "mystery"/);
  });

  it("passes the Ollama host through", () => {
    const p = getProviderFor(settings({ ollamaHost: "http://h:1" }), { provider: "ollama" }) as unknown as { host: string };
    expect(p).toBeInstanceOf(OllamaProvider);
    expect(p.host).toBe("http://h:1");
  });
});

describe("CLI providers on mobile", () => {
  afterEach(() => {
    vi.doUnmock("obsidian");
    vi.resetModules();
  });

  it("are allowed on desktop and when Platform is unknown", () => {
    expect(getProviderFor(settings(), { provider: "claude-cli" })).toBeInstanceOf(CliProvider);
  });

  it("are refused with a clear error on mobile (main and Scout)", async () => {
    vi.resetModules();
    vi.doMock("obsidian", async () => {
      const actual = await vi.importActual<Record<string, unknown>>("../__mocks__/obsidian");
      return { ...actual, Platform: { isDesktop: false, isMobile: true } };
    });
    const pi = await import("../providers/provider-interface");
    const st = settings({ provider: "claude-cli", scoutProvider: "codex-cli" });
    expect(() => pi.getProvider(st)).toThrow(/needs Obsidian Desktop.*cannot be used on mobile/);
    expect(() => pi.getScoutProvider(st)).toThrow(/needs Obsidian Desktop/);
    expect(pi.getProviderFor(settings(), { provider: "openai" })).toBeDefined(); // API providers unaffected
  });
});

describe("scout provider", () => {
  it("still resolves for an API provider", () => {
    expect(getScoutProvider(settings())).toBeDefined();
  });
});
