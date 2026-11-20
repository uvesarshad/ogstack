import type { UsageInfo } from "../providers/provider-interface";
import { isCliProvider } from "../credentials";

// Approximate USD cost of a run (enhancement, audit A31 follow-up). The table is
// a hand-kept ESTIMATE of public list prices in USD per million tokens, matched
// by model-id prefix (longest prefix wins). It only covers the default models in
// src/providers/models.ts DEFAULT_MODELS (plus their obvious siblings) and goes
// stale; the UI always labels the figure "estimate". Unknown model => no dollar
// figure (tokens only). Ollama and the CLI providers are never priced (a CLI bills whatever account it is signed in to).
// AGENT NOTE: update this table when DEFAULT_MODELS changes.

export interface ModelPrice {
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M output tokens. */
  output: number;
  /** USD per 1M cache-read tokens (when the provider reports them separately). */
  cacheRead?: number;
  /** USD per 1M cache-write tokens. */
  cacheWrite?: number;
}

export const PRICE_TABLE: ReadonlyArray<readonly [prefix: string, price: ModelPrice]> = [
  ["claude-sonnet-4", { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }],
  ["claude-haiku-4", { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }],
  ["gpt-4o-mini", { input: 0.15, output: 0.6 }],
  ["gpt-4o", { input: 2.5, output: 10 }],
  ["gemini-2.0-flash-lite", { input: 0.075, output: 0.3 }],
  ["gemini-2.0-flash", { input: 0.1, output: 0.4 }],
  ["grok-3-mini", { input: 0.3, output: 0.5 }],
  ["grok-2", { input: 2, output: 10 }],
];

/** The price entry for a model id (longest matching prefix), or null when unknown. */
export function priceFor(provider: string, model: string): ModelPrice | null {
  if (provider === "ollama" || isCliProvider(provider)) return null;
  const id = (model ?? "").trim().toLowerCase();
  if (!id) return null;
  let best: { len: number; price: ModelPrice } | null = null;
  for (const [prefix, price] of PRICE_TABLE) {
    if (id.startsWith(prefix) && (!best || prefix.length > best.len)) best = { len: prefix.length, price };
  }
  return best ? best.price : null;
}

/** Estimated USD for `usage`, or null when the model is unknown or no usage was reported. */
export function estimateCostUsd(provider: string, model: string, usage: UsageInfo | null | undefined): number | null {
  const price = priceFor(provider, model);
  if (!price || !usage) return null;
  if (usage.inputTokens === undefined && usage.outputTokens === undefined) return null;
  const cacheRead = usage.cacheReadTokens ?? 0;
  const cacheWrite = usage.cacheWriteTokens ?? 0;
  const usd =
    ((usage.inputTokens ?? 0) * price.input +
      (usage.outputTokens ?? 0) * price.output +
      cacheRead * (price.cacheRead ?? price.input) +
      cacheWrite * (price.cacheWrite ?? price.input)) /
    1_000_000;
  return Number.isFinite(usd) ? usd : null;
}

/** "~$0.012", "~$1.20" or "<$0.001". */
export function formatUsd(usd: number): string {
  if (usd <= 0) return "~$0";
  if (usd < 0.001) return "<$0.001";
  if (usd < 0.1) return `~$${usd.toFixed(3)}`;
  return `~$${usd.toFixed(2)}`;
}

/** "~$0.012 (estimate)" or null when the run cannot be priced. */
export function costLabel(provider: string, model: string, usage: UsageInfo | null | undefined): string | null {
  const usd = estimateCostUsd(provider, model, usage);
  return usd === null ? null : `${formatUsd(usd)} (estimate)`;
}

/** Tooltip text: the per-million prices behind the estimate, or why there is none. */
export function priceTooltip(provider: string, model: string): string {
  if (provider === "ollama") return "Runs locally: free, tokens only.";
  if (isCliProvider(provider)) return "Billed to whatever account your CLI uses: tokens only, no estimate.";
  const p = priceFor(provider, model);
  if (!p) return "No price on file for this model: tokens only.";
  return `Estimate only: ~$${p.input}/M input, ~$${p.output}/M output tokens (list prices, may be out of date).`;
}
