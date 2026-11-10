import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ClaudeProvider, ClaudeStreamEvent } from "../../providers/claude";
import type { StopInfo, UsageInfo } from "../../providers/provider-interface";
import { bodyOf, drain, hangingFetch, sse, streamResponse } from "./helpers";

const text = (t: string) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } });
const start = (usage: Record<string, number> = { input_tokens: 10 }) => ({ type: "message_start", message: { usage } });
const blockStart = { type: "content_block_start", index: 0, content_block: { type: "text" } };
const msgDelta = (stop: string, out = 5) => ({ type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: out } });
const stopEvt = { type: "message_stop" };

function mockOnce(response: Response) {
  const f = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", f);
  return f;
}

describe("ClaudeProvider request shape", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the browser-access header and version on stream()", async () => {
    const f = mockOnce(streamResponse([sse(blockStart, text("hi"), msgDelta("end_turn"), stopEvt)]));
    await drain(new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" }));
    const headers = (f.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    expect(headers["x-api-key"]).toBe("k");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
  });

  it("sends the header on streamWithTools() and complete() too", async () => {
    const f = mockOnce(streamResponse([sse(start(), msgDelta("end_turn"), stopEvt)]));
    await drain(new ClaudeProvider("k", "m").streamWithTools("s", [{ role: "user", content: "u" }], []));
    expect(((f.mock.calls[0][1] as RequestInit).headers as Record<string, string>)["anthropic-dangerous-direct-browser-access"]).toBe("true");

    const g = vi.fn().mockResolvedValue(new Response(JSON.stringify({ stop_reason: "end_turn", content: [] }), { status: 200 }));
    vi.stubGlobal("fetch", g);
    await new ClaudeProvider("k", "m").complete("s", [{ role: "user", content: "u" }]);
    expect(((g.mock.calls[0][1] as RequestInit).headers as Record<string, string>)["anthropic-dangerous-direct-browser-access"]).toBe("true");
  });

  it("max_tokens: request > constructor option > 8192, on every path", async () => {
    const run = async (opts: { maxOutputTokens?: number } | undefined, req?: number) => {
      const f = mockOnce(streamResponse([sse(msgDelta("end_turn"), stopEvt)]));
      await drain(new ClaudeProvider("k", "m", opts).stream({ systemPrompt: "s", userMessage: "u", maxOutputTokens: req }));
      return bodyOf(f).max_tokens;
    };
    expect(await run(undefined)).toBe(8192);
    expect(await run({ maxOutputTokens: 12000 })).toBe(12000);
    expect(await run({ maxOutputTokens: 12000 }, 3000)).toBe(3000);

    const f = mockOnce(streamResponse([sse(stopEvt)]));
    await drain(new ClaudeProvider("k", "m", { maxOutputTokens: 9000 }).streamWithTools("s", [{ role: "user", content: "u" }], []));
    expect(bodyOf(f).max_tokens).toBe(9000);

    const g = vi.fn().mockResolvedValue(new Response(JSON.stringify({ stop_reason: "end_turn", content: [] }), { status: 200 }));
    vi.stubGlobal("fetch", g);
    await new ClaudeProvider("k", "m").complete("s", [{ role: "user", content: "u" }]);
    expect(bodyOf(g).max_tokens).toBe(8192);
  });

  it("marks the system prompt and the last tool definition cacheable", async () => {
    const f = mockOnce(streamResponse([sse(stopEvt)]));
    const tools = [
      { name: "a", description: "A", input_schema: {} },
      { name: "b", description: "B", input_schema: {} },
    ];
    await drain(new ClaudeProvider("k", "m").streamWithTools("SYSTEM", [{ role: "user", content: "u" }], tools));
    const body = bodyOf(f) as { system: Array<Record<string, unknown>>; tools: Array<Record<string, unknown>> };
    expect(body.system).toEqual([{ type: "text", text: "SYSTEM", cache_control: { type: "ephemeral" } }]);
    expect(body.tools[0].cache_control).toBeUndefined();
    expect(body.tools[1].cache_control).toEqual({ type: "ephemeral" });
    expect(tools[1]).not.toHaveProperty("cache_control"); // caller's objects untouched
  });

  it("omits tools and an empty system prompt instead of sending invalid blocks", async () => {
    const f = mockOnce(streamResponse([sse(stopEvt)]));
    await drain(new ClaudeProvider("k", "m").streamWithTools("", [{ role: "user", content: "u" }], []));
    const body = bodyOf(f);
    expect(body.tools).toBeUndefined();
    expect(body.system).toBeUndefined();
  });
});

describe("ClaudeProvider.stream stop, usage and errors", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports complete + usage (input, output, cache read/write)", async () => {
    mockOnce(
      streamResponse([
        sse(
          start({ input_tokens: 100, cache_read_input_tokens: 80, cache_creation_input_tokens: 20 }),
          blockStart,
          text("ok"),
          msgDelta("end_turn", 7),
          stopEvt
        ),
      ])
    );
    const stops: StopInfo[] = [];
    const usages: UsageInfo[] = [];
    const out = await drain(
      new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i), onUsage: (u) => usages.push(u) })
    );
    expect(out).toEqual(["ok"]);
    expect(stops).toEqual([{ reason: "complete" }]);
    expect(usages).toEqual([{ inputTokens: 100, outputTokens: 7, cacheReadTokens: 80, cacheWriteTokens: 20 }]);
  });

  it("reports max_tokens so a cut-off reply is not mistaken for a complete one", async () => {
    mockOnce(streamResponse([sse(start(), text("cut"), msgDelta("max_tokens"), stopEvt)]));
    const stops: StopInfo[] = [];
    await drain(new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i) }));
    expect(stops[0].reason).toBe("max_tokens");
  });

  it("overloaded_error inside the stream throws and reports error (not a clean finish)", async () => {
    mockOnce(streamResponse([sse(start(), text("partial"), { type: "error", error: { type: "overloaded_error", message: "Overloaded" } })]));
    const stops: StopInfo[] = [];
    const got: string[] = [];
    await expect(
      (async () => {
        for await (const t of new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i) })) got.push(t);
      })()
    ).rejects.toMatchObject({ code: "overloaded_error" });
    expect(got).toEqual(["partial"]);
    expect(stops).toHaveLength(1);
    expect(stops[0].reason).toBe("error");
  });

  it("a stream that dies without message_stop reports unknown", async () => {
    mockOnce(streamResponse([sse(start(), text("half a sentence"))]));
    const stops: StopInfo[] = [];
    const out = await drain(new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i) }));
    expect(out).toEqual(["half a sentence"]);
    expect(stops[0].reason).toBe("unknown");
  });

  it("request.signal aborts mid-stream: ProviderAbortError, body cancelled, onStop aborted", async () => {
    const onCancel = vi.fn();
    mockOnce(streamResponse([sse(text("a"))], { hang: true, onCancel }));
    const ctl = new AbortController();
    const stops: StopInfo[] = [];
    const gen = new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", signal: ctl.signal, onStop: (i) => stops.push(i) });
    const got: string[] = [];
    const run = (async () => { for await (const t of gen) { got.push(t); ctl.abort(); } })();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(got).toEqual(["a"]);
    expect(onCancel).toHaveBeenCalled();
    expect(stops[0].reason).toBe("aborted");
  });

  it("does not retry after the caller aborted", async () => {
    const ctl = new AbortController();
    const f = vi.fn().mockImplementation(async () => {
      ctl.abort();
      return new Response("busy", { status: 529 });
    });
    vi.stubGlobal("fetch", f);
    await expect(
      drain(new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", signal: ctl.signal }))
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("retries 529 overloaded responses", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn()
        .mockResolvedValueOnce(new Response("overloaded", { status: 529 }))
        .mockResolvedValueOnce(streamResponse([sse(text("ok"), msgDelta("end_turn"), stopEvt)]));
      vi.stubGlobal("fetch", f);
      const run = drain(new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" }));
      await vi.advanceTimersByTimeAsync(1500);
      expect(await run).toEqual(["ok"]);
      expect(f).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a long reply that keeps streaming is not cut at the old 120s wall clock", async () => {
    vi.useFakeTimers();
    try {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (c) => { controller = c; } });
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
      const enc = new TextEncoder();
      const run = drain(new ClaudeProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" }));
      for (let i = 0; i < 16; i++) {
        await vi.advanceTimersByTimeAsync(10_000); // 160s total, but never 60s of silence
        controller.enqueue(enc.encode(sse(text("x"))));
      }
      controller.enqueue(enc.encode(sse(msgDelta("end_turn"), stopEvt)));
      controller.close();
      expect((await run).length).toBe(16);
    } finally {
      vi.useRealTimers();
    }
  });

  it("idle timeout during a quiet stream is a ProviderTimeoutError (kind idle), distinct from abort", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse([sse(text("a"))], { hang: true })));
      const run = drain(new ClaudeProvider("k", "m", { timeouts: { idleMs: 2000 } }).stream({ systemPrompt: "s", userMessage: "u" }));
      const assertion = expect(run).rejects.toMatchObject({ name: "TimeoutError", kind: "idle" });
      await vi.advanceTimersByTimeAsync(2500);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ClaudeProvider.streamWithTools events", () => {
  afterEach(() => vi.unstubAllGlobals());

  const tool = (json: string) => [
    { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "read_note" } },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: json } },
    { type: "content_block_stop", index: 1 },
  ];
  const run = (events: unknown[]) => {
    mockOnce(streamResponse([sse(...events)]));
    return drain(new ClaudeProvider("k", "m").streamWithTools("s", [{ role: "user", content: "u" }], []));
  };

  it("emits text, tool_use, usage then stop", async () => {
    const evts = await run([start({ input_tokens: 5 }), blockStart, text("hi"), ...tool('{"path":"a.md"}'), msgDelta("tool_use", 9), stopEvt]);
    expect(evts.map((e) => e.type)).toEqual(["text", "tool_use", "usage", "stop"]);
    expect(evts.find((e) => e.type === "tool_use")).toMatchObject({ input: { path: "a.md" } });
    expect(evts.find((e) => e.type === "usage")).toMatchObject({ usage: { inputTokens: 5, outputTokens: 9 } });
    expect(evts[3]).toEqual({ type: "stop", stopReason: "tool_use" });
  });

  it("in-stream error becomes an error event, with no stop event after it", async () => {
    const evts = await run([start(), blockStart, text("hi"), { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }]);
    const last = evts[evts.length - 1] as Extract<ClaudeStreamEvent, { type: "error" }>;
    expect(last.type).toBe("error");
    expect(last.message).toMatch(/overloaded/i);
    expect(evts.some((e) => e.type === "stop")).toBe(false);
  });

  it("a stream that ends without message_stop yields an error event, not a silent finish", async () => {
    const evts = await run([start(), blockStart, text("hi")]);
    expect(evts[evts.length - 1].type).toBe("error");
    expect(evts.some((e) => e.type === "stop")).toBe(false);
  });

  it("a tool call cut off mid-JSON becomes an error event instead of running with empty input", async () => {
    const evts = await run([start(), ...tool('{"path":"a.m'), msgDelta("max_tokens"), stopEvt]);
    expect(evts.some((e) => e.type === "tool_use")).toBe(false);
    expect(evts[evts.length - 1]).toMatchObject({ type: "error" });
  });

  it("max_tokens stop reason is passed through on the stop event", async () => {
    const evts = await run([start(), blockStart, text("x"), msgDelta("max_tokens"), stopEvt]);
    expect(evts[evts.length - 1]).toEqual({ type: "stop", stopReason: "max_tokens" });
  });

  it("caller abort throws AbortError even while the fetch is pending", async () => {
    vi.stubGlobal("fetch", hangingFetch());
    const ctl = new AbortController();
    const consume = drain(new ClaudeProvider("k", "m").streamWithTools("s", [{ role: "user", content: "u" }], [], ctl.signal));
    ctl.abort();
    await expect(consume).rejects.toMatchObject({ name: "AbortError" });
  });
});
