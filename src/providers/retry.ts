// Bounded retry for the streaming providers (audit A67).
//
// Retried: HTTP 429/500/502/503/504/529 and network failures (connection reset,
// DNS blips, connect timeouts). Everything else is a configuration error
// (400/401/403/404) and is returned to the caller untouched.
//
// Waiting: a server-sent Retry-After (seconds or HTTP-date) wins, capped at
// maxRetryAfterMs. Otherwise exponential backoff with jitter. Never retried once
// the caller's signal has aborted. A timed-out attempt is retried at most once.

import { ProviderAbortError, ProviderNetworkError, ProviderTimeoutError, isAbortError } from "./errors";
import { transportFetch } from "./transport";

export const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([429, 500, 502, 503, 504, 529]);

export interface RetryOptions {
  /** Retries after the first attempt. Default 3. */
  maxRetries?: number;
  /** The caller's abort signal. An abort is never retried. */
  signal?: AbortSignal;
  /** First backoff step. Default 1000 ms. */
  baseDelayMs?: number;
  /** Backoff ceiling. Default 10 000 ms. */
  maxDelayMs?: number;
  /** Ceiling for a server-sent Retry-After. Default 30 000 ms. */
  maxRetryAfterMs?: number;
  /** Jitter source, injectable for tests. Default Math.random. */
  random?: () => number;
}

/**
 * Run `attempt` until it yields a non-retryable response. Each call of `attempt`
 * must build its own timers/controllers so a retry never inherits an exhausted
 * timeout budget. Thrown network-level failures are retried too.
 */
export async function retryLoop(
  attempt: (n: number) => Promise<Response>,
  options: RetryOptions = {}
): Promise<Response> {
  const maxRetries = options.maxRetries ?? 3;
  const base = options.baseDelayMs ?? 1000;
  const maxDelay = options.maxDelayMs ?? 10_000;
  const maxRetryAfter = options.maxRetryAfterMs ?? 30_000;
  const random = options.random ?? Math.random;
  const signal = options.signal;
  let timeouts = 0;

  for (let n = 0; n <= maxRetries; n++) {
    if (signal?.aborted) throw new ProviderAbortError();

    let response: Response;
    try {
      response = await attempt(n);
    } catch (err) {
      if (signal?.aborted || (isAbortError(err) && !(err instanceof ProviderTimeoutError))) {
        throw err instanceof ProviderAbortError ? err : new ProviderAbortError();
      }
      if (err instanceof ProviderTimeoutError) {
        // A hung connection is retried once, not three times: each try may burn a full idle window.
        if (n === maxRetries || ++timeouts > 1) throw err;
      } else if (err && typeof err === "object" && typeof (err as { status?: unknown }).status === "number") {
        throw err; // already a typed HTTP error from the attempt; do not mask it
      } else {
        const detail = err instanceof Error ? err.message : String(err);
        if (n === maxRetries) throw new ProviderNetworkError(detail);
      }
      await sleep(backoff(n, base, maxDelay, random), signal);
      continue;
    }

    if (response.ok || !RETRYABLE_STATUSES.has(response.status) || n === maxRetries) {
      return response;
    }

    const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
    // Drain the body so the connection can be reused.
    try { await response.text(); } catch { /* ignore */ }
    const wait = retryAfter !== null ? Math.min(retryAfter, maxRetryAfter) : backoff(n, base, maxDelay, random);
    await sleep(wait, signal);
  }
  // Unreachable: the final iteration either returns or throws.
  throw new ProviderNetworkError("retry loop exhausted");
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: RetryOptions = {}
): Promise<Response> {
  return retryLoop(
    () =>
      transportFetch(url, {
        method: init.method,
        headers: init.headers as Record<string, string> | undefined,
        body: typeof init.body === "string" ? init.body : undefined,
        signal: options.signal ?? init.signal ?? undefined,
      }),
    options
  );
}

function backoff(n: number, base: number, max: number, random: () => number): number {
  const ceiling = Math.min(max, base * 2 ** n);
  // "Equal jitter": between half and the full step, so retries spread out
  // without collapsing to zero.
  return Math.round(ceiling * (0.5 + random() * 0.5));
}

/**
 * Retry-After is either delta-seconds ("3") or an HTTP-date. Returns
 * milliseconds, or null when absent/unparseable. A date in the past gives 0.
 */
export function parseRetryAfter(header: string | null, now: number = Date.now()): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(parseFloat(trimmed) * 1000);
  const date = Date.parse(trimmed);
  if (!isNaN(date)) return Math.max(0, date - now);
  return null;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ProviderAbortError());
      return;
    }
    const t = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(t);
      reject(new ProviderAbortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
