// Recorded-style stream fixtures for every HTTP provider, pushed through the real stream core
// (openStream + readFrames + runTextStream) with only fetch faked.
// Property: however the bytes are chopped into network chunks (every split offset, one byte at a
// time, mid-JSON, mid-UTF-8), the reply text, stop reason and usage are identical.
import { describe, it, expect, vi, afterEach } from "vitest";
import { ClaudeProvider } from "../../providers/claude";
import { OpenAIProvider } from "../../providers/openai";
import { GrokProvider } from "../../providers/grok";
import { GeminiProvider } from "../../providers/gemini";
import { OllamaProvider } from "../../providers/ollama";
import type { LLMProvider, StopInfo, UsageInfo } from "../../providers/provider-interface";
import { streamResponse } from "./helpers";

const TEXT_PARTS = ["Héllo ", "wörld — ", "你好 ", "🙂 done"];
const FULL = TEXT_PARTS.join("");

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;

interface Fixture {
  name: string;
  make: () => LLMProvider;
  /** A complete, successful recording. */
  ok: string;
  okUsage: UsageInfo;
  /** Same text, but the model hit the output cap. */
  capped: string;
  /** Text then an in-stream error. */
  failing: string;
}

const claudeEvents = (stop: string) =>
  line({ type: "message_start", message: { usage: { input_tokens: 10 } } }) +
  line({ type: "content_block_start", index: 0, content_block: { type: "text" } }) +
  TEXT_PARTS.map((t) => line({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } })).join("") +
  line({ type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: 7 } }) +
  line({ type: "message_stop" });

const chatEvents = (finish: string) =>
  TEXT_PARTS.map((t) => line({ choices: [{ delta: { content: t }, finish_reason: null }] })).join("") +
  line({ choices: [{ delta: {}, finish_reason: finish }] }) +
  line({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 7 } }) +
  "data: [DONE]\n\n";

const geminiEvents = (finish: string) =>
  TEXT_PARTS.map((t, i) =>
    line({
      candidates: [{ content: { parts: [{ text: t }] }, ...(i === TEXT_PARTS.length - 1 ? { finishReason: finish } : {}) }],
      ...(i === TEXT_PARTS.length - 1 ? { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 7 } } : {}),
    })
  ).join("");

const ndjson = (done_reason: string) =>
  TEXT_PARTS.map((t) => JSON.stringify({ message: { role: "assistant", content: t }, done: false }) + "\n").join("") +
  JSON.stringify({ message: { content: "" }, done: true, done_reason, prompt_eval_count: 10, eval_count: 7 }) +
  "\n";

const FIXTURES: Fixture[] = [
  {
    name: "claude",
    make: () => new ClaudeProvider("k", "m"),
    ok: claudeEvents("end_turn"),
    okUsage: { inputTokens: 10, outputTokens: 7 },
    capped: claudeEvents("max_tokens"),
    failing:
      line({ type: "message_start", message: { usage: { input_tokens: 10 } } }) +
      line({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "partial" } }) +
      line({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }),
  },
  {
    name: "openai",
    make: () => new OpenAIProvider("k", "m"),
    ok: chatEvents("stop"),
    okUsage: { inputTokens: 10, outputTokens: 7 },
    capped: chatEvents("length"),
    failing: line({ choices: [{ delta: { content: "partial" } }] }) + line({ error: { message: "boom", type: "server_error" } }),
  },
  {
    name: "grok",
    make: () => new GrokProvider("k", "m"),
    ok: chatEvents("stop"),
    okUsage: { inputTokens: 10, outputTokens: 7 },
    capped: chatEvents("length"),
    failing: line({ choices: [{ delta: { content: "partial" } }] }) + line({ error: { message: "boom", type: "server_error" } }),
  },
  {
    name: "gemini",
    make: () => new GeminiProvider("k", "m"),
    ok: geminiEvents("STOP"),
    okUsage: { inputTokens: 10, outputTokens: 7 },
    capped: geminiEvents("MAX_TOKENS"),
    failing:
      line({ candidates: [{ content: { parts: [{ text: "partial" }] } }] }) +
      line({ candidates: [{ finishReason: "SAFETY" }] }),
  },
  {
    name: "ollama",
    make: () => new OllamaProvider("http://localhost:11434", "m"),
    ok: ndjson("stop"),
    okUsage: { inputTokens: 10, outputTokens: 7 },
    capped: ndjson("length"),
    failing:
      JSON.stringify({ message: { content: "partial" }, done: false }) + "\n" + JSON.stringify({ error: "model crashed" }) + "\n",
  },
];

const enc = new TextEncoder();

function mockFetch(chunks: Array<string | Uint8Array>, opts: Parameters<typeof streamResponse>[1] = {}) {
  const f = vi.fn().mockResolvedValue(streamResponse(chunks, opts));
  vi.stubGlobal("fetch", f);
  return f;
}

async function run(p: LLMProvider, signal?: AbortSignal) {
  const stops: StopInfo[] = [];
  const usages: UsageInfo[] = [];
  let error: unknown = null;
  const out: string[] = [];
  try {
    for await (const t of p.stream({
      systemPrompt: "s",
      userMessage: "u",
      signal,
      onStop: (i) => stops.push(i),
      onUsage: (u) => usages.push(u),
    })) {
      out.push(t);
    }
  } catch (e) {
    error = e;
  }
  return { text: out.join(""), stops, usages, error };
}

/** Cuts bytes into two chunks at `at`. */
const splitAt = (bytes: Uint8Array, at: number): Uint8Array[] => [bytes.slice(0, at), bytes.slice(at)];

describe.each(FIXTURES)("recorded stream: $name", (fx) => {
  afterEach(() => vi.unstubAllGlobals());

  it("a whole-body delivery gives the full text, one clean stop and the usage", async () => {
    mockFetch([fx.ok]);
    const r = await run(fx.make());
    expect(r.error).toBeNull();
    expect(r.text).toBe(FULL);
    expect(r.stops).toEqual([{ reason: "complete" }]);
    expect(r.usages.at(-1)).toMatchObject(fx.okUsage);
  });

  it("is identical at EVERY two-chunk split offset (mid-JSON, mid-UTF-8, mid-delimiter)", async () => {
    const bytes = enc.encode(fx.ok);
    const bad: number[] = [];
    for (let at = 1; at < bytes.length; at++) {
      mockFetch(splitAt(bytes, at));
      const r = await run(fx.make());
      if (r.error || r.text !== FULL || r.stops.length !== 1 || r.stops[0].reason !== "complete") bad.push(at);
      vi.unstubAllGlobals();
    }
    expect(bad).toEqual([]);
  });

  it("is identical when delivered one byte at a time", async () => {
    const bytes = enc.encode(fx.ok);
    mockFetch(Array.from(bytes, (_b, i) => bytes.slice(i, i + 1)));
    const r = await run(fx.make());
    expect(r.error).toBeNull();
    expect(r.text).toBe(FULL);
    expect(r.stops).toEqual([{ reason: "complete" }]);
  });

  it("still completes when the final line has no trailing newline", async () => {
    mockFetch([fx.ok.replace(/\s+$/, "")]);
    const r = await run(fx.make());
    expect(r.error).toBeNull();
    expect(r.text).toBe(FULL);
    expect(r.stops[0].reason).toBe("complete");
  });

  it("a reply cut off by the output cap reports max_tokens and keeps its text", async () => {
    mockFetch([fx.capped]);
    const r = await run(fx.make());
    expect(r.text).toBe(FULL);
    expect(r.stops).toHaveLength(1);
    expect(r.stops[0].reason).toBe("max_tokens");
  });

  it("an in-stream error (or safety block) after some text throws and reports error, never complete", async () => {
    mockFetch([fx.failing]);
    const r = await run(fx.make());
    expect(r.text).toBe("partial");
    expect(r.error).toBeInstanceOf(Error);
    expect(r.stops.map((s) => s.reason)).toEqual(["error"]);
  });

  it("a connection that dies mid-JSON is never reported as a clean finish", async () => {
    const cut = fx.ok.slice(0, fx.ok.indexOf(TEXT_PARTS[1]) + 4); // ends inside an event
    mockFetch([cut]);
    const r = await run(fx.make());
    expect(r.stops.map((s) => s.reason)).not.toContain("complete");
  });

  it("abort mid-stream cancels the body reader and throws AbortError", async () => {
    const onCancel = vi.fn();
    mockFetch([fx.ok.slice(0, fx.ok.indexOf(TEXT_PARTS[1]))], { hang: true, onCancel });
    const ctl = new AbortController();
    const got: string[] = [];
    const stops: StopInfo[] = [];
    const task = (async () => {
      for await (const t of fx.make().stream({ systemPrompt: "s", userMessage: "u", signal: ctl.signal, onStop: (i) => stops.push(i) })) {
        got.push(t);
        ctl.abort();
      }
    })();
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
    expect(onCancel).toHaveBeenCalled();
    expect(stops.map((s) => s.reason)).not.toContain("complete");
  });

  it("a non-2xx answer surfaces the status and never starts a stream", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":"nope"}', { status: 401 })));
    const r = await run(fx.make());
    expect(r.error).toMatchObject({ status: 401 });
    expect(r.text).toBe("");
  });
});

describe("recorded stream: provider-specific edge cases", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("Gemini safety block before any text carries the reason", async () => {
    mockFetch([line({ candidates: [{ finishReason: "SAFETY" }] })]);
    const r = await run(new GeminiProvider("k", "m"));
    expect(String((r.error as Error).message)).toMatch(/SAFETY/);
    expect(r.text).toBe("");
  });

  it("OpenAI-style streams tolerate keep-alive comments and CRLF framing", async () => {
    mockFetch([": keep-alive\r\n\r\n" + chatEvents("stop").replace(/\n/g, "\r\n")]);
    const r = await run(new OpenAIProvider("k", "m"));
    expect(r.error).toBeNull();
    expect(r.text).toBe(FULL);
  });

  it("Claude ignores ping and unknown event types between deltas", async () => {
    mockFetch([
      line({ type: "message_start", message: { usage: { input_tokens: 1 } } }) +
        line({ type: "ping" }) +
        line({ type: "future_event", data: 1 }) +
        line({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } }) +
        line({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }) +
        line({ type: "message_stop" }),
    ]);
    const r = await run(new ClaudeProvider("k", "m"));
    expect(r.error).toBeNull();
    expect(r.text).toBe("ok");
    expect(r.stops[0].reason).toBe("complete");
  });
});
