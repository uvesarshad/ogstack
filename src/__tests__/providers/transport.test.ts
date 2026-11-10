import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { requestUrl } from "obsidian";
import { ClaudeProvider } from "../../providers/claude";
import { OpenAIProvider } from "../../providers/openai";
import { GeminiProvider } from "../../providers/gemini";
import { GrokProvider } from "../../providers/grok";
import { OllamaProvider, listOllamaModels } from "../../providers/ollama";
import { fetchWithRetry } from "../../providers/retry";
import { openStream } from "../../providers/stream-core";
import { getTransportMode, resetTransportCache, transportFetch } from "../../providers/transport";
import { ProviderAbortError, ProviderHttpError } from "../../providers/errors";
import { drain, sse, streamResponse } from "./helpers";

const ru = vi.mocked(requestUrl);
const blocked = () => new TypeError("Failed to fetch");
function ruText(text: string, status = 200, headers: Record<string, string> = {}) {
  ru.mockReset().mockResolvedValue({ status, text, headers, json: {}, arrayBuffer: new ArrayBuffer(0) } as never);
}

beforeEach(() => {
  resetTransportCache();
  ru.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("compatibility transport: providers parse requestUrl replies", () => {
  it("Claude (SSE)", async () => {
    const f = vi.fn().mockRejectedValue(blocked());
    vi.stubGlobal("fetch", f);
    ruText(sse(
      { type: "message_start", message: { usage: { input_tokens: 3 } } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hello" } },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
      { type: "message_stop" }
    ));
    const out = await drain(new ClaudeProvider("K", "m").stream({ systemPrompt: "s", userMessage: "u" }));
    expect(out).toEqual(["hello"]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(ru).toHaveBeenCalledTimes(1);
    const req = ru.mock.calls[0][0] as unknown as Record<string, unknown>;
    expect(req.throw).toBe(false);
    expect(req.method).toBe("POST");
    expect((req.headers as Record<string, string>)["x-api-key"]).toBe("K");
    expect(typeof req.body).toBe("string");
  });

  it.each([
    ["OpenAI", (k: string) => new OpenAIProvider(k, "m")],
    ["Grok", (k: string) => new GrokProvider(k, "m")],
  ])("%s (SSE)", async (_n, make) => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText(sse({ choices: [{ delta: { content: "a" } }] }, { choices: [{ delta: { content: "b" }, finish_reason: "stop" }] }, "data: [DONE]"));
    expect(await drain(make("k").stream({ systemPrompt: "s", userMessage: "u" }))).toEqual(["a", "b"]);
    expect(ru).toHaveBeenCalledTimes(1);
  });

  it("Gemini (SSE)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText(sse({ candidates: [{ content: { parts: [{ text: "hi" }] }, finishReason: "STOP" }] }));
    expect(await drain(new GeminiProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" }))).toEqual(["hi"]);
  });

  it("Ollama (NDJSON)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText(
      JSON.stringify({ message: { content: "o" } }) + "\n" +
      JSON.stringify({ message: { content: "k" }, done: true, done_reason: "stop" }) + "\n"
    );
    expect(await drain(new OllamaProvider("http://localhost:11434", "m").stream({ systemPrompt: "s", userMessage: "u" }))).toEqual(["o", "k"]);
  });

  it("non-streaming calls (listOllamaModels, Claude.complete) use the fallback too", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText(JSON.stringify({ models: [{ name: "llama3" }] }));
    expect(await listOllamaModels("http://localhost:11434")).toEqual([{ name: "llama3", size: undefined, modifiedAt: undefined }]);
    expect((ru.mock.calls[0][0] as unknown as { method: string }).method).toBe("GET");

    ruText(JSON.stringify({ stop_reason: "end_turn", content: [] }));
    const done = await new ClaudeProvider("k", "m").complete("s", [{ role: "user", content: "u" }]);
    expect(done.stopReason).toBe("end_turn");
  });
});

describe("compatibility transport: errors keep their types", () => {
  it("HTTP 401 through requestUrl is a ProviderHttpError from a provider stream", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText("bad key", 401);
    const err = await drain(new OpenAIProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" })).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderHttpError);
    expect(err.status).toBe(401);
    expect(err.body).toBe("bad key");
  });

  it("a final retryable status via requestUrl matches what fetch produces", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText("busy", 503);
    const spec = { url: "https://api.example.com/x", headers: {}, body: {}, maxRetries: 0 };
    const err = await openStream(spec).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderHttpError);
    expect(err.status).toBe(503);
    expect(err.body).toBe("busy");

    resetTransportCache();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("busy", { status: 503 })));
    const viaFetch = await openStream(spec).catch((e) => e);
    expect(viaFetch.constructor).toBe(err.constructor);
    expect(viaFetch.status).toBe(err.status);
    expect(viaFetch.body).toBe(err.body);
  });

  it("keeps Retry-After and ok=false on an error response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText("slow", 429, { "retry-after": "7" });
    const r = await transportFetch("https://api.example.com/x", { method: "POST", body: "{}" });
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("7");
    expect(r.ok).toBe(false);
  });

  it("a null-body status (204) still builds a Response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText("", 204);
    const r = await transportFetch("https://api.example.com/x", { method: "POST" });
    expect(r.status).toBe(204);
  });

  it("an out-of-range status from requestUrl is reported as the original network error", async () => {
    const original = blocked();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(original));
    ruText("", 0);
    await expect(transportFetch("https://api.example.com/x", {})).rejects.toBe(original);
  });
});

describe("abort handling", () => {
  it("rejects with AbortError without calling anything when the signal is already aborted", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const ctl = new AbortController();
    ctl.abort();
    await expect(transportFetch("https://api.example.com/x", { signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(f).not.toHaveBeenCalled();
    expect(ru).not.toHaveBeenCalled();
  });

  it("an abort while requestUrl is pending ends as ProviderAbortError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ru.mockReset().mockReturnValue(new Promise(() => { /* never answers */ }) as never);
    const ctl = new AbortController();
    const p = openStream({ url: "https://api.example.com/x", headers: {}, body: {}, signal: ctl.signal });
    const assertion = expect(p).rejects.toBeInstanceOf(ProviderAbortError);
    await new Promise((r) => setTimeout(r, 10));
    ctl.abort();
    await assertion;
    expect(ru).toHaveBeenCalledTimes(1);
    expect(getTransportMode("https://api.example.com")).toBe("streaming"); // nothing was learned
  });

  it("an AbortError from fetch does not fall back", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Object.assign(new Error("aborted"), { name: "AbortError" })));
    await expect(transportFetch("https://api.example.com/x", {})).rejects.toMatchObject({ name: "AbortError" });
    expect(ru).not.toHaveBeenCalled();
  });

  it("a TypeError that arrives after the caller aborted is not retried through requestUrl", async () => {
    const ctl = new AbortController();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => { ctl.abort(); throw blocked(); }));
    await expect(transportFetch("https://api.example.com/x", { signal: ctl.signal })).rejects.toBeInstanceOf(TypeError);
    expect(ru).not.toHaveBeenCalled();
  });
});

describe("no fallback when it would be wrong", () => {
  it("HTTP 4xx/5xx responses from fetch are returned as is", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad", { status: 400 })));
    const r = await transportFetch("https://api.example.com/x", {});
    expect(r.status).toBe(400);
    expect(ru).not.toHaveBeenCalled();
    expect(getTransportMode("https://api.example.com/x")).toBe("streaming");
  });

  it("non-TypeError rejections are not treated as CORS", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    await expect(transportFetch("https://api.example.com/x", {})).rejects.toThrow("boom");
    expect(ru).not.toHaveBeenCalled();
  });

  it("with requestUrl missing, the original TypeError is thrown", async () => {
    vi.resetModules();
    vi.doMock("obsidian", () => ({}));
    const mod = await import("../../providers/transport");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    await expect(mod.transportFetch("https://api.example.com/x", {})).rejects.toBeInstanceOf(TypeError);
    expect(mod.getTransportMode("https://api.example.com")).toBe("streaming");
    vi.doUnmock("obsidian");
    vi.resetModules();
  });

  it("when requestUrl fails too, the original network error surfaces and nothing is cached", async () => {
    const original = blocked();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(original));
    ru.mockReset().mockRejectedValue(new Error("offline"));
    await expect(transportFetch("https://api.example.com/x", {})).rejects.toBe(original);
    expect(ru).toHaveBeenCalledTimes(1);
    expect(getTransportMode("https://api.example.com")).toBe("streaming");
  });

  it("a persistent outage ends as a network error after bounded retries (no transport ping-pong)", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn().mockRejectedValue(blocked());
      vi.stubGlobal("fetch", f);
      ru.mockReset().mockRejectedValue(new Error("offline"));
      const p = fetchWithRetry("https://api.example.com/x", { method: "GET" }, { maxRetries: 1 });
      const assertion = expect(p).rejects.toMatchObject({ status: 0 });
      await vi.advanceTimersByTimeAsync(2000);
      await assertion;
      expect(f).toHaveBeenCalledTimes(2);
      expect(ru).toHaveBeenCalledTimes(2); // one fallback per attempt, never more
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("transport cache", () => {
  it("remembers the origin so later calls skip fetch", async () => {
    const f = vi.fn().mockRejectedValue(blocked());
    vi.stubGlobal("fetch", f);
    ruText("ok");
    expect(getTransportMode("https://api.example.com")).toBe("streaming");
    await transportFetch("https://api.example.com/v1/a", {});
    expect(getTransportMode("https://api.example.com")).toBe("compatibility (non-streaming)");
    expect(getTransportMode("https://api.example.com/v1/other")).toBe("compatibility (non-streaming)");
    await transportFetch("https://api.example.com/v1/b", {});
    await transportFetch("https://api.example.com/v1/c", {});
    expect(f).toHaveBeenCalledTimes(1);
    expect(ru).toHaveBeenCalledTimes(3);
  });

  it("is per origin", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(blocked()).mockResolvedValue(new Response("ok")));
    ruText("ok");
    await transportFetch("https://a.example.com/x", {});
    await transportFetch("https://b.example.com/x", {});
    expect(getTransportMode("https://a.example.com")).toBe("compatibility (non-streaming)");
    expect(getTransportMode("https://b.example.com")).toBe("streaming");
  });

  it("resetTransportCache returns to streaming", async () => {
    const f = vi.fn().mockRejectedValueOnce(blocked()).mockResolvedValue(streamResponse(["x"]));
    vi.stubGlobal("fetch", f);
    ruText("ok");
    await transportFetch("https://api.example.com/x", {});
    resetTransportCache();
    expect(getTransportMode("https://api.example.com")).toBe("streaming");
    await transportFetch("https://api.example.com/x", {});
    expect(f).toHaveBeenCalledTimes(2); // fetch is tried again
  });

  it("never logs keys or headers", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(blocked()));
    ruText("ok");
    await transportFetch("https://api.example.com/x", { method: "POST", headers: { "x-api-key": "SECRET" }, body: "{}" });
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
});
