import { describe, it, expect, vi, afterEach } from "vitest";
import { requestUrl } from "obsidian";
import { resetTransportCache } from "../../providers/transport";
import { OpenAIProvider } from "../../providers/openai";
import { GrokProvider } from "../../providers/grok";
import { GeminiProvider } from "../../providers/gemini";
import { OllamaProvider, computeNumCtx, estimatePromptTokens, listOllamaModels } from "../../providers/ollama";
import type { LLMProvider, StopInfo, UsageInfo } from "../../providers/provider-interface";
import { bodyOf, drain, sse, streamResponse } from "./helpers";

function mockOnce(response: Response) {
  const f = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", f);
  return f;
}

const chat = (content: string, finish: string | null = null) => ({ choices: [{ delta: { content }, finish_reason: finish }] });

describe.each([
  ["OpenAI", (k: string, m: string) => new OpenAIProvider(k, m), "api.openai.com"],
  ["Grok", (k: string, m: string) => new GrokProvider(k, m), "api.x.ai"],
] as Array<[string, (k: string, m: string) => LLMProvider, string]>)("%s chat-completions stream", (_name, make, host) => {
  afterEach(() => vi.unstubAllGlobals());

  it("targets the right host with a bearer key and asks for usage", async () => {
    const f = mockOnce(streamResponse([sse(chat("hi", "stop"), "data: [DONE]")]));
    await drain(make("KEY", "m").stream({ systemPrompt: "s", userMessage: "u" }));
    expect(f.mock.calls[0][0]).toContain(host);
    expect(((f.mock.calls[0][1] as RequestInit).headers as Record<string, string>).Authorization).toBe("Bearer KEY");
    expect(bodyOf(f).stream_options).toEqual({ include_usage: true });
  });

  it("maps finish_reason and reports usage", async () => {
    mockOnce(
      streamResponse([
        sse(chat("a"), chat("b", "length"), { choices: [], usage: { prompt_tokens: 11, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 3 } } }, "data: [DONE]"),
      ])
    );
    const stops: StopInfo[] = [];
    const usages: UsageInfo[] = [];
    const out = await drain(make("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i), onUsage: (u) => usages.push(u) }));
    expect(out).toEqual(["a", "b"]);
    expect(stops[0].reason).toBe("max_tokens");
    expect(usages).toEqual([{ inputTokens: 11, outputTokens: 4, cacheReadTokens: 3 }]);
  });

  it("content_filter is an error", async () => {
    mockOnce(streamResponse([sse(chat("a"), chat("", "content_filter"), "data: [DONE]")]));
    const stops: StopInfo[] = [];
    await expect(drain(make("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i) }))).rejects.toThrow();
    expect(stops[0].reason).toBe("error");
  });

  it("[DONE] without finish_reason still counts as complete", async () => {
    mockOnce(streamResponse([sse(chat("a"), "data: [DONE]")]));
    const stops: StopInfo[] = [];
    await drain(make("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i) }));
    expect(stops).toEqual([{ reason: "complete" }]);
  });

  it("accepts `data:` without a space and flushes an unterminated final line", async () => {
    mockOnce(streamResponse([`data:${JSON.stringify(chat("x"))}\n\ndata:${JSON.stringify(chat("y", "stop"))}`]));
    expect(await drain(make("k", "m").stream({ systemPrompt: "s", userMessage: "u" }))).toEqual(["x", "y"]);
  });

  it("in-stream error object throws", async () => {
    mockOnce(streamResponse([sse(chat("a"), { error: { message: "server_error", type: "server_error" } })]));
    await expect(drain(make("k", "m").stream({ systemPrompt: "s", userMessage: "u" }))).rejects.toMatchObject({ code: "server_error" });
  });

  it("abort cancels the body and throws AbortError", async () => {
    const onCancel = vi.fn();
    mockOnce(streamResponse([sse(chat("a"))], { hang: true, onCancel }));
    const ctl = new AbortController();
    const run = (async () => {
      for await (const _ of make("k", "m").stream({ systemPrompt: "s", userMessage: "u", signal: ctl.signal })) { void _; ctl.abort(); }
    })();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(onCancel).toHaveBeenCalled();
  });

  it("retries a 502 then succeeds", async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn()
        .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
        .mockResolvedValueOnce(streamResponse([sse(chat("ok", "stop"), "data: [DONE]")]));
      vi.stubGlobal("fetch", f);
      const run = drain(make("k", "m").stream({ systemPrompt: "s", userMessage: "u" }));
      await vi.advanceTimersByTimeAsync(1500);
      expect(await run).toEqual(["ok"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GeminiProvider", () => {
  afterEach(() => vi.unstubAllGlobals());
  const cand = (parts: Array<Record<string, unknown>>, finishReason?: string, extra: Record<string, unknown> = {}) => ({
    candidates: [{ content: { parts }, ...(finishReason ? { finishReason } : {}) }],
    ...extra,
  });

  it("sends the key in x-goog-api-key, never in the URL, and encodes the model name", async () => {
    const f = mockOnce(streamResponse([sse(cand([{ text: "hi" }], "STOP"))]));
    await drain(new GeminiProvider("SECRET", "models/odd name?x=1").stream({ systemPrompt: "s", userMessage: "u" }));
    const url = f.mock.calls[0][0] as string;
    expect(url).not.toContain("SECRET");
    expect(url).not.toContain("key=");
    expect(url).toContain(encodeURIComponent("models/odd name?x=1"));
    expect(((f.mock.calls[0][1] as RequestInit).headers as Record<string, string>)["x-goog-api-key"]).toBe("SECRET");
  });

  it("concatenates every part of a candidate, not only parts[0]", async () => {
    mockOnce(streamResponse([sse(cand([{ text: "one " }, { text: "two " }, { thought: true, text: "(hidden)" }, { text: "three" }], "STOP"))]));
    expect(await drain(new GeminiProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" }))).toEqual(["one two three"]);
  });

  it("a safety-blocked candidate is an error, not an empty reply", async () => {
    mockOnce(streamResponse([sse({ candidates: [{ finishReason: "SAFETY" }] })]));
    const stops: StopInfo[] = [];
    await expect(
      drain(new GeminiProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i) }))
    ).rejects.toThrow(/SAFETY/);
    expect(stops[0].reason).toBe("error");
  });

  it("a blocked prompt (promptFeedback) is an error", async () => {
    mockOnce(streamResponse([sse({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } })]));
    await expect(drain(new GeminiProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" }))).rejects.toThrow(/blocked/);
  });

  it("an empty candidate list with a clean stop is an error", async () => {
    mockOnce(streamResponse([sse({ candidates: [], usageMetadata: { promptTokenCount: 5 } })]));
    await expect(drain(new GeminiProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u" }))).rejects.toBeInstanceOf(Error);
  });

  it("maps MAX_TOKENS and reports usage", async () => {
    mockOnce(streamResponse([sse(cand([{ text: "cut" }], "MAX_TOKENS", { usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3, cachedContentTokenCount: 2 } }))]));
    const stops: StopInfo[] = [];
    const usages: UsageInfo[] = [];
    await drain(new GeminiProvider("k", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i), onUsage: (u) => usages.push(u) }));
    expect(stops[0].reason).toBe("max_tokens");
    expect(usages).toEqual([{ inputTokens: 9, outputTokens: 3, cacheReadTokens: 2 }]);
  });
});

describe("OllamaProvider", () => {
  afterEach(() => vi.unstubAllGlobals());
  const line = (o: unknown) => JSON.stringify(o) + "\n";

  it("sends num_ctx sized from the prompt (rounded up, within bounds)", () => {
    const small = { systemPrompt: "hi", userMessage: "yo" };
    expect(computeNumCtx(small)).toBe(4096); // floor
    const big = { systemPrompt: "x".repeat(30_000), userMessage: "y".repeat(30_000) };
    // 60000 chars / 3 = 20000 tokens + 2048 reserve = 22048 -> 22528 (multiple of 1024)
    expect(computeNumCtx(big)).toBe(22528);
    expect(computeNumCtx(big) % 1024).toBe(0);
    expect(computeNumCtx({ systemPrompt: "x".repeat(900_000), userMessage: "" })).toBe(32768); // ceiling
    expect(computeNumCtx(big, 4096, 16384)).toBe(16384);
    expect(estimatePromptTokens(big)).toBe(20000);
  });

  it("puts num_ctx (and num_predict when requested) in options", async () => {
    const f = mockOnce(streamResponse([line({ message: { content: "ok" }, done: true, done_reason: "stop" })]));
    await drain(new OllamaProvider("http://h:1/", "m").stream({ systemPrompt: "s".repeat(21_000), userMessage: "u", maxOutputTokens: 500 }));
    expect(f.mock.calls[0][0]).toBe("http://h:1/api/chat");
    const opts = bodyOf(f).options as Record<string, number>;
    expect(opts.num_ctx).toBeGreaterThan(4096);
    expect(opts.num_predict).toBe(500);
  });

  it("an {error} line (e.g. model not pulled) is thrown, not an empty reply", async () => {
    mockOnce(streamResponse([line({ error: "model 'nope' not found, try pulling it first" })]));
    const stops: StopInfo[] = [];
    await expect(
      drain(new OllamaProvider("http://h", "nope").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i) }))
    ).rejects.toThrow(/not found/);
    expect(stops[0].reason).toBe("error");
  });

  it("maps done_reason, usage, and flushes a final line without newline", async () => {
    mockOnce(
      streamResponse([
        line({ message: { content: "a" }, done: false }) +
          JSON.stringify({ message: { content: "" }, done: true, done_reason: "length", prompt_eval_count: 12, eval_count: 6 }),
      ])
    );
    const stops: StopInfo[] = [];
    const usages: UsageInfo[] = [];
    const out = await drain(new OllamaProvider("http://h", "m").stream({ systemPrompt: "s", userMessage: "u", onStop: (i) => stops.push(i), onUsage: (u) => usages.push(u) }));
    expect(out).toEqual(["a"]);
    expect(stops[0].reason).toBe("max_tokens");
    expect(usages).toEqual([{ inputTokens: 12, outputTokens: 6 }]);
  });

  it("abort cancels the body", async () => {
    const onCancel = vi.fn();
    mockOnce(streamResponse([line({ message: { content: "a" }, done: false })], { hang: true, onCancel }));
    const ctl = new AbortController();
    const run = (async () => {
      for await (const _ of new OllamaProvider("http://h", "m").stream({ systemPrompt: "s", userMessage: "u", signal: ctl.signal })) { void _; ctl.abort(); }
    })();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(onCancel).toHaveBeenCalled();
  });

  it("listOllamaModels reads /api/tags", async () => {
    const f = mockOnce(new Response(JSON.stringify({ models: [{ name: "llama3.2:latest", size: 123, modified_at: "2026-01-01" }, { nope: 1 }] }), { status: 200 }));
    const models = await listOllamaModels("http://h:11434/");
    expect(f.mock.calls[0][0]).toBe("http://h:11434/api/tags");
    expect(models).toEqual([{ name: "llama3.2:latest", size: 123, modifiedAt: "2026-01-01" }]);
  });

  it("listOllamaModels reports an unreachable server as status 0 and HTTP errors by status", async () => {
    resetTransportCache();
    vi.mocked(requestUrl).mockReset().mockRejectedValue(new Error("offline")); // fallback fails too
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(listOllamaModels("http://h")).rejects.toMatchObject({ status: 0 });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("boom", { status: 500 })));
    await expect(listOllamaModels("http://h")).rejects.toMatchObject({ status: 500 });
  });
});
