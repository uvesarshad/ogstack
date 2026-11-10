import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchWithRetry, parseRetryAfter, retryLoop } from "../../providers/retry";
import { ProviderAbortError, ProviderNetworkError } from "../../providers/errors";
import { resetTransportCache } from "../../providers/transport";
import { requestUrl } from "obsidian";

describe("fetchWithRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn());
    // A genuine outage: the requestUrl fallback fails too (transport tests cover the fallback).
    resetTransportCache();
    vi.mocked(requestUrl).mockReset().mockRejectedValue(new Error("offline"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("returns the response unchanged on 2xx", async () => {
    const ok = new Response("hi", { status: 200 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok));
    const r = await fetchWithRetry("https://x", {});
    expect(r.status).toBe(200);
  });

  it("returns the response unchanged on non-retryable 4xx", async () => {
    const f = vi.fn().mockResolvedValue(new Response("nope", { status: 401 }));
    vi.stubGlobal("fetch", f);
    const r = await fetchWithRetry("https://x", {});
    expect(r.status).toBe(401);
    expect(f).toHaveBeenCalledTimes(1); // no retry on 401
  });

  it.each([429, 500, 502, 503, 504, 529])("retries on %i then returns the next response", async (status) => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("busy", { status }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("https://x", {});
    await vi.advanceTimersByTimeAsync(1100);
    const r = await p;
    expect(r.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("honors Retry-After header (seconds form)", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("wait", { status: 429, headers: { "Retry-After": "3" } }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("https://x", {});
    await vi.advanceTimersByTimeAsync(1500);
    expect(f).toHaveBeenCalledTimes(1); // Retry-After says 3s
    await vi.advanceTimersByTimeAsync(1600);
    await p;
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("honors Retry-After given as an HTTP-date", async () => {
    const when = new Date(Date.now() + 4000).toUTCString();
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("wait", { status: 503, headers: { "Retry-After": when } }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("https://x", {});
    await vi.advanceTimersByTimeAsync(2000);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("caps Retry-After at maxRetryAfterMs (default 30s)", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("wait", { status: 429, headers: { "Retry-After": "999" } }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("https://x", {});
    await vi.advanceTimersByTimeAsync(29_000);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_500);
    await p;
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("uses exponential backoff with jitter between attempts", async () => {
    const f = vi.fn().mockResolvedValue(new Response("busy", { status: 503 }));
    vi.stubGlobal("fetch", f);
    // random()=0 -> half of each step: 500, 1000, 2000
    const p = fetchWithRetry("https://x", {}, { maxRetries: 3, random: () => 0 });
    await vi.advanceTimersByTimeAsync(499);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(f).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1001);
    expect(f).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(2001);
    expect(f).toHaveBeenCalledTimes(4);
    const r = await p;
    expect(r.status).toBe(503); // exhausted: final failing response is returned
  });

  it("gives up after maxRetries and returns the final failing response", async () => {
    const f = vi.fn().mockResolvedValue(new Response("nope", { status: 429 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("https://x", {}, { maxRetries: 1 });
    await vi.advanceTimersByTimeAsync(1500);
    const r = await p;
    expect(r.status).toBe(429);
    expect(f).toHaveBeenCalledTimes(2); // initial + 1 retry
  });

  it("retries a network reset and succeeds", async () => {
    const f = vi.fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("https://x", {});
    await vi.advanceTimersByTimeAsync(1100);
    expect((await p).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("throws ProviderNetworkError (status 0) when the network stays down", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const p = fetchWithRetry("https://x", {}, { maxRetries: 1 });
    const assertion = expect(p).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(1500);
    await assertion;
    await expect(p).rejects.toBeInstanceOf(ProviderNetworkError);
  });

  it("never retries after the caller aborted", async () => {
    const ctl = new AbortController();
    const f = vi.fn().mockImplementation(async () => {
      ctl.abort();
      throw new TypeError("fetch failed");
    });
    vi.stubGlobal("fetch", f);
    await expect(fetchWithRetry("https://x", {}, { signal: ctl.signal })).rejects.toBeInstanceOf(ProviderAbortError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("stops waiting between retries when the caller aborts", async () => {
    const ctl = new AbortController();
    const f = vi.fn().mockResolvedValue(new Response("busy", { status: 503 }));
    vi.stubGlobal("fetch", f);
    const p = fetchWithRetry("https://x", {}, { signal: ctl.signal });
    const assertion = expect(p).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    ctl.abort();
    await assertion;
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("parseRetryAfter", () => {
  it("parses seconds, fractional seconds and dates", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter("1.5")).toBe(1500);
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(parseRetryAfter("Thu, 01 Jan 2026 00:00:07 GMT", now)).toBe(7000);
    expect(parseRetryAfter("Wed, 31 Dec 2025 23:59:00 GMT", now)).toBe(0);
  });
  it("returns null for missing or junk values", () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
  });
});

describe("retryLoop", () => {
  it("passes the attempt number so callers can rebuild per-attempt state", async () => {
    const seen: number[] = [];
    const attempt = vi.fn().mockImplementation(async (n: number) => {
      seen.push(n);
      return new Response("x", { status: n < 2 ? 503 : 200 });
    });
    const r = await retryLoop(attempt, { baseDelayMs: 1, maxDelayMs: 1 });
    expect(r.status).toBe(200);
    expect(seen).toEqual([0, 1, 2]);
  });
});
