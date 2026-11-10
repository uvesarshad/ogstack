import { describe, it, expect } from "vitest";
import {
  ProviderAbortError,
  ProviderHttpError,
  ProviderNetworkError,
  ProviderStreamError,
  ProviderTimeoutError,
  describeProviderError,
} from "../../providers/errors";

describe("typed errors keep the legacy shapes", () => {
  it("abort is named AbortError", () => {
    expect(new ProviderAbortError().name).toBe("AbortError");
  });
  it("timeout keeps message 'timeout' and reports kind", () => {
    const e = new ProviderTimeoutError("idle", 60_000);
    expect(e.message).toBe("timeout");
    expect(e.kind).toBe("idle");
    expect(e.name).not.toBe("AbortError");
  });
  it("http error exposes status and body", () => {
    const e = new ProviderHttpError(429, "slow down");
    expect(e).toMatchObject({ status: 429, body: "slow down" });
  });
  it("network error is status 0", () => {
    expect(new ProviderNetworkError("ECONNREFUSED").status).toBe(0);
  });
});

describe("describeProviderError", () => {
  it("maps HTTP statuses to plain language", () => {
    expect(describeProviderError(new ProviderHttpError(400, "prompt is too long: 250000 tokens > 200000 maximum"))).toMatch(/too long/i);
    expect(describeProviderError(new ProviderHttpError(400, "bad field"))).toMatch(/rejected the request/i);
    expect(describeProviderError(new ProviderHttpError(401, ""))).toMatch(/API key/);
    expect(describeProviderError(new ProviderHttpError(403, ""))).toMatch(/API key/);
    expect(describeProviderError(new ProviderHttpError(404, ""))).toMatch(/Model not found/);
    expect(describeProviderError(new ProviderHttpError(408, ""))).toMatch(/timed out/);
    expect(describeProviderError(new ProviderHttpError(429, ""))).toMatch(/Rate limit/);
    expect(describeProviderError(new ProviderHttpError(529, ""))).toMatch(/overloaded/);
    expect(describeProviderError(new ProviderHttpError(503, ""))).toMatch(/overloaded/);
    expect(describeProviderError(new ProviderHttpError(500, ""))).toMatch(/server error/);
    expect(describeProviderError(new ProviderNetworkError("x"))).toMatch(/Cannot reach/);
  });

  it("distinguishes idle timeout, total timeout and user abort", () => {
    expect(describeProviderError(new ProviderTimeoutError("idle", 60_000))).toMatch(/stopped responding/);
    expect(describeProviderError(new ProviderTimeoutError("total", 600_000))).toMatch(/cut off/);
    expect(describeProviderError(new ProviderAbortError())).toBe("Stopped.");
    const dom = new Error("x");
    dom.name = "AbortError";
    expect(describeProviderError(dom)).toBe("Stopped.");
  });

  it("explains in-stream errors", () => {
    expect(describeProviderError(new ProviderStreamError("Overloaded", "overloaded_error"))).toMatch(/overloaded/);
    expect(describeProviderError(new ProviderStreamError("boom"))).toMatch(/boom/);
  });

  it("handles legacy plain {status, body} objects and unknown values", () => {
    expect(describeProviderError({ status: 401, body: "no" })).toMatch(/API key/);
    expect(describeProviderError(new Error("something odd"))).toBe("something odd");
    expect(describeProviderError("plain")).toBe("plain");
    expect(describeProviderError(undefined)).toMatch(/Something went wrong/);
  });
});
