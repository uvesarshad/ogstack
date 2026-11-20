// Approximate cost readout: prefix table, unknown/local/CLI models, labels.
import { describe, it, expect } from "vitest";
import { costLabel, estimateCostUsd, formatUsd, priceFor, priceTooltip, PRICE_TABLE } from "../../chat/pricing";
import { DEFAULT_MODELS } from "../../providers/models";
import { runInfoLabel } from "../../chat/context-report";

describe("pricing table", () => {
  it("has a price for every default API model", () => {
    for (const p of ["claude", "openai", "gemini", "grok"] as const) {
      expect(priceFor(p, DEFAULT_MODELS[p])).not.toBeNull();
    }
  });

  it("picks the longest matching prefix", () => {
    expect(priceFor("openai", "gpt-4o-mini-2024-07-18")).toMatchObject({ input: 0.15, output: 0.6 });
    expect(priceFor("openai", "gpt-4o-2024-08-06")).toMatchObject({ input: 2.5, output: 10 });
    expect(priceFor("gemini", "gemini-2.0-flash-lite")).toMatchObject({ input: 0.075 });
    expect(priceFor("claude", "Claude-Sonnet-4-6")).toMatchObject({ input: 3, output: 15 }); // case-insensitive
  });

  it("every table prefix is lowercase and unique", () => {
    const prefixes = PRICE_TABLE.map(([p]) => p);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const p of prefixes) expect(p).toBe(p.toLowerCase());
  });

  it("unknown models, Ollama and CLI providers have no price", () => {
    expect(priceFor("openai", "some-future-model")).toBeNull();
    expect(priceFor("openai", "")).toBeNull();
    expect(priceFor("ollama", "llama3.2")).toBeNull();
    expect(priceFor("claude-cli", "sonnet")).toBeNull();
    expect(priceFor("gemini-cli", "gemini-2.0-flash")).toBeNull();
  });
});

describe("estimateCostUsd and labels", () => {
  it("computes input + output per million tokens", () => {
    expect(estimateCostUsd("openai", "gpt-4o", { inputTokens: 1_000_000, outputTokens: 100_000 })).toBeCloseTo(3.5, 6);
  });

  it("prices Claude cache reads and writes separately", () => {
    const usd = estimateCostUsd("claude", "claude-sonnet-4-6", { inputTokens: 1000, outputTokens: 0, cacheReadTokens: 10_000, cacheWriteTokens: 1000 });
    expect(usd).toBeCloseTo((1000 * 3 + 10_000 * 0.3 + 1000 * 3.75) / 1e6, 9);
  });

  it("returns null without usage or for unpriced models", () => {
    expect(estimateCostUsd("openai", "gpt-4o", null)).toBeNull();
    expect(estimateCostUsd("openai", "gpt-4o", {})).toBeNull();
    expect(estimateCostUsd("openai", "unknown", { inputTokens: 5, outputTokens: 5 })).toBeNull();
    expect(costLabel("ollama", "llama3.2", { inputTokens: 5, outputTokens: 5 })).toBeNull();
  });

  it("formats small and large amounts", () => {
    expect(formatUsd(0)).toBe("~$0");
    expect(formatUsd(0.0004)).toBe("<$0.001");
    expect(formatUsd(0.0123)).toBe("~$0.012");
    expect(formatUsd(1.234)).toBe("~$1.23");
  });

  it("always says 'estimate' next to a dollar figure", () => {
    expect(costLabel("openai", "gpt-4o", { inputTokens: 2000, outputTokens: 1000 })).toBe("~$0.015 (estimate)");
  });

  it("tooltips explain free, subscription and unknown cases", () => {
    expect(priceTooltip("ollama", "x")).toMatch(/free/i);
    expect(priceTooltip("codex-cli", "")).toMatch(/tokens only/);
    expect(priceTooltip("codex-cli", "")).toBe("Billed to whatever account your CLI uses: tokens only, no estimate.");
    expect(priceTooltip("claude-cli", "")).not.toMatch(/subscription/i);
    expect(priceTooltip("openai", "mystery")).toMatch(/tokens only/);
    expect(priceTooltip("openai", "gpt-4o")).toMatch(/Estimate only/);
  });
});

describe("runInfoLabel", () => {
  const usage = { inputTokens: 2000, outputTokens: 1000 };
  it("shows tokens, then the estimate, rounds and time", () => {
    expect(runInfoLabel({ provider: "openai", model: "gpt-4o", usage, rounds: 2, durationMs: 3100 })).toBe(
      "2.0k in · 1.0k out tokens · ~$0.015 (estimate) · 2 rounds · 3.1 s"
    );
  });
  it("is tokens only for local and CLI providers and unknown models", () => {
    expect(runInfoLabel({ provider: "ollama", model: "llama3.2", usage, durationMs: 1000 })).toBe("2.0k in · 1.0k out tokens · 1.0 s");
    expect(runInfoLabel({ provider: "openai", model: "mystery", usage, durationMs: 1000 })).not.toMatch(/\$/);
  });
  it("adds the run total against the cap for agent runs", () => {
    const label = runInfoLabel({ provider: "ollama", model: "m", usage, durationMs: 1000, totalTokens: 3000, runCap: 20000 });
    expect(label).toContain("run total 3.0k of 20k");
    expect(runInfoLabel({ provider: "ollama", model: "m", usage, durationMs: 1000, totalTokens: 21000, runCap: 20000, capHit: true })).toContain("hit the run cap: 21k of 20k");
  });
});
