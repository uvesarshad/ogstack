import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  newFrameStats,
  openStream,
  readFrames,
  runTextStream,
  ParsedChunk,
} from "../../providers/stream-core";
import { ProviderAbortError, ProviderHttpError, ProviderTimeoutError } from "../../providers/errors";
import type { StopInfo } from "../../providers/provider-interface";
import { drain, hangingFetch, streamResponse } from "./helpers";

const spec = (extra: Record<string, unknown> = {}) => ({
  url: "https://example.test/stream",
  headers: {},
  body: {},
  maxRetries: 0,
  ...extra,
});

async function frames(handleResponse: Response, format: "sse" | "ndjson") {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(handleResponse));
  const handle = await openStream(spec());
  const stats = newFrameStats();
  const out = await drain(readFrames(handle, format, stats));
  return { out, stats };
}

describe("readFrames framing", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("accepts `data:` with and without a space", async () => {
    const { out } = await frames(streamResponse(['data: {"a":1}\n', 'data:{"a":2}\n']), "sse");
    expect(out).toEqual([
      { kind: "json", json: { a: 1 } },
      { kind: "json", json: { a: 2 } },
    ]);
  });

  it("flushes a final line that has no trailing newline", async () => {
    const { out } = await frames(streamResponse(['data: {"a":1}\n\ndata: {"a":2}']), "sse");
    expect(out.map((f) => (f as { json: { a: number } }).json.a)).toEqual([1, 2]);
  });

  it("reassembles lines split across chunks, including multi-byte characters", async () => {
    const bytes = new TextEncoder().encode('data: {"t":"héllo"}\n');
    const cut = 15; // lands inside the two-byte "é"
    const { out } = await frames(streamResponse([bytes.slice(0, cut), bytes.slice(cut)]), "sse");
    expect(out).toEqual([{ kind: "json", json: { t: "héllo" } }]);
  });

  it("handles CRLF line endings and ignores event:/comment lines", async () => {
    const { out } = await frames(
      streamResponse([': ping\r\nevent: message\r\ndata: {"a":1}\r\n\r\n']),
      "sse"
    );
    expect(out).toEqual([{ kind: "json", json: { a: 1 } }]);
  });

  it("reads NDJSON and flushes the unterminated last line", async () => {
    const { out } = await frames(streamResponse(['{"a":1}\n{"a":2}']), "ndjson");
    expect(out).toHaveLength(2);
  });

  it("surfaces [DONE] as a done frame", async () => {
    const { out } = await frames(streamResponse(['data: {"a":1}\n', "data: [DONE]\n"]), "sse");
    expect(out[1]).toEqual({ kind: "done" });
  });

  it("counts malformed JSON instead of dropping it silently", async () => {
    const { out, stats } = await frames(streamResponse(['data: {"a":1}\n', "data: {oops\n", 'data: {"a":2}\n']), "sse");
    expect(out).toHaveLength(2);
    expect(stats.malformed).toBe(1);
    expect(stats.lastMalformed).toBe("{oops");
  });
});

describe("abort, cancel and timeouts", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("caller abort mid-body throws ProviderAbortError and cancels the body reader", async () => {
    const onCancel = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(['data: {"a":1}\n'], { hang: true, onCancel })));
    const ctl = new AbortController();
    const handle = await openStream(spec({ signal: ctl.signal }));
    const seen: unknown[] = [];
    const run = (async () => {
      for await (const f of readFrames(handle, "sse")) seen.push(f);
    })();
    const assertion = expect(run).rejects.toBeInstanceOf(ProviderAbortError);
    await vi.advanceTimersByTimeAsync(10);
    ctl.abort();
    await assertion;
    expect(seen).toHaveLength(1);
    expect(onCancel).toHaveBeenCalled();
  });

  it("idle timeout fires after silence and is a ProviderTimeoutError, not an abort", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(['data: {"a":1}\n'], { hang: true })));
    const handle = await openStream(spec({ timeouts: { idleMs: 1000, totalMs: 60_000 } }));
    const run = drain(readFrames(handle, "sse"));
    const assertion = expect(run).rejects.toMatchObject({ name: "TimeoutError", kind: "idle", message: "timeout" });
    await vi.advanceTimersByTimeAsync(1100);
    await assertion;
  });

  it("each chunk resets the idle timer, so a long healthy stream is not cut off", async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => { controller = c; } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
    const handle = await openStream(spec({ timeouts: { idleMs: 1000, totalMs: 60_000 } }));
    const got: unknown[] = [];
    const run = (async () => { for await (const f of readFrames(handle, "sse")) got.push(f); })();
    const enc = new TextEncoder();
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(800); // 4s in total, > idleMs
      controller.enqueue(enc.encode(`data: {"i":${i}}\n`));
    }
    controller.close();
    await run;
    expect(got).toHaveLength(5);
  });

  it("total cap fires even while chunks keep arriving", async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => { controller = c; } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
    const handle = await openStream(spec({ timeouts: { idleMs: 1000, totalMs: 3000 } }));
    const run = drain(readFrames(handle, "sse"));
    const assertion = expect(run).rejects.toMatchObject({ kind: "total" });
    const enc = new TextEncoder();
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(700);
      try { controller.enqueue(enc.encode(`data: {"i":${i}}\n`)); } catch { /* stream already cancelled */ }
    }
    await assertion;
  });

  it("a retry gets a fresh timeout budget instead of the exhausted one", async () => {
    const f = vi.fn()
      .mockImplementationOnce(hangingFetch())
      .mockResolvedValueOnce(streamResponse(['data: {"ok":true}\n']));
    vi.stubGlobal("fetch", f);
    const open = openStream(spec({ maxRetries: 2, timeouts: { idleMs: 1000, totalMs: 1500 }, retry: { baseDelayMs: 100, maxDelayMs: 100 } }));
    await vi.advanceTimersByTimeAsync(1100); // attempt 1 idles out
    await vi.advanceTimersByTimeAsync(200);  // backoff, attempt 2 starts
    const handle = await open;
    // Attempt 2 started ~1.1s in. On a shared 1.5s total budget only ~0.4s would be
    // left; each attempt has its own timers, so the guard is fresh.
    expect(handle.guard.reason).toBeNull();
    await vi.advanceTimersByTimeAsync(500); // still inside attempt 2's own 1s idle window
    const out = await drain(readFrames(handle, "sse"));
    expect(out).toEqual([{ kind: "json", json: { ok: true } }]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("gives up with ProviderTimeoutError when every attempt times out", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const open = openStream(spec({ maxRetries: 1, timeouts: { idleMs: 500, totalMs: 5000 }, retry: { baseDelayMs: 10, maxDelayMs: 10 } }));
    const assertion = expect(open).rejects.toBeInstanceOf(ProviderTimeoutError);
    await vi.advanceTimersByTimeAsync(2000);
    await assertion;
  });

  it("an already-aborted signal never starts a request", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const ctl = new AbortController();
    ctl.abort();
    await expect(openStream(spec({ signal: ctl.signal }))).rejects.toBeInstanceOf(ProviderAbortError);
    expect(f).not.toHaveBeenCalled();
  });

  it("non-2xx becomes ProviderHttpError with the body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bad key", { status: 401 })));
    await expect(openStream(spec())).rejects.toMatchObject({ status: 401, body: "bad key" });
    await expect(openStream(spec())).rejects.toBeInstanceOf(ProviderHttpError);
  });
});

describe("runTextStream stop handling", () => {
  afterEach(() => vi.unstubAllGlobals());

  const parse = (json: unknown): ParsedChunk | undefined => {
    const j = json as { t?: string; stop?: StopInfo["reason"]; err?: string; terminal?: boolean };
    if (j.err) return { error: { message: j.err, code: "overloaded_error" } };
    return { text: j.t, stop: j.stop ? { reason: j.stop } : undefined, terminal: j.terminal };
  };
  const run = (body: string, extra: Record<string, unknown> = {}) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse([body])));
    const stops: StopInfo[] = [];
    const gen = runTextStream({
      http: spec(),
      format: "sse",
      parse,
      request: { onStop: (i) => stops.push(i) },
      ...extra,
    });
    return { gen, stops };
  };

  it("reports complete exactly once", async () => {
    const { gen, stops } = run('data: {"t":"a"}\ndata: {"t":"b","stop":"complete"}\n');
    expect(await drain(gen)).toEqual(["a", "b"]);
    expect(stops).toEqual([{ reason: "complete" }]);
  });

  it("a stream that ends without a stop signal reports unknown, keeps the text, and does not throw", async () => {
    const { gen, stops } = run('data: {"t":"partial"}\n');
    expect(await drain(gen)).toEqual(["partial"]);
    expect(stops).toHaveLength(1);
    expect(stops[0].reason).toBe("unknown");
  });

  it("an empty stream with no stop signal is an error, not a clean finish", async () => {
    const { gen, stops } = run("");
    await expect(drain(gen)).rejects.toBeInstanceOf(Error);
    expect(stops[0].reason).toBe("unknown");
  });

  it("in-stream error events throw and report error", async () => {
    const { gen, stops } = run('data: {"t":"a"}\ndata: {"err":"Overloaded"}\n');
    await expect(drain(gen)).rejects.toMatchObject({ name: "ProviderStreamError", code: "overloaded_error" });
    expect(stops).toHaveLength(1);
    expect(stops[0].reason).toBe("error");
  });

  it("a response that is entirely unparseable throws instead of finishing empty", async () => {
    const { gen, stops } = run("data: <html>proxy login</html>\n");
    await expect(drain(gen)).rejects.toThrow(/could not read/);
    expect(stops[0].reason).toBe("error");
  });

  it("mentions skipped malformed lines in the stop message", async () => {
    const { gen, stops } = run('data: {"t":"a","stop":"complete"}\ndata: {bad\n');
    await drain(gen);
    expect(stops[0].message).toMatch(/1 unreadable/);
  });

  it("consumer breaking early reports aborted and cancels the body", async () => {
    const onCancel = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(['data: {"t":"a"}\ndata: {"t":"b"}\n'], { hang: true, onCancel })));
    const stops: StopInfo[] = [];
    const gen = runTextStream({ http: spec(), format: "sse", parse, request: { onStop: (i) => stops.push(i) } });
    for await (const t of gen) { void t; break; }
    expect(stops).toEqual([{ reason: "aborted", message: expect.any(String) }]);
    expect(onCancel).toHaveBeenCalled();
  });

  it("throwing onStop callbacks cannot break the stream", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(['data: {"t":"a","stop":"complete"}\n'])));
    const gen = runTextStream({ http: spec(), format: "sse", parse, request: { onStop: () => { throw new Error("cb"); } } });
    expect(await drain(gen)).toEqual(["a"]);
  });
});
