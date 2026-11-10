import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { App, TFile } from "obsidian";
import { runAgent, supportsNativeTools } from "../agent/run-agent";
import { OpenAIWireMachine, toOpenAIMessages } from "../agent/adapters/openai";
import { GeminiWireMachine, toGeminiContents } from "../agent/adapters/gemini";
import { OllamaWireMachine, toOllamaMessages } from "../agent/adapters/ollama";
import { toGeminiTools } from "../agent/adapters/schema";
import { VAULT_TOOLS } from "../tools/vault-tools";
import type { AgentEvent, AgentRunArgs } from "../agent/types";
import { bodyOf, drain, sse, streamResponse } from "./providers/helpers";

// Recorded-style stream fixtures for each provider's native tool calling. Every
// scenario drives the real shared loop through runAgent() with fetch mocked.

type Fetch = ReturnType<typeof vi.fn>;
let fetchMock: Fetch;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function vaultWith(files: Record<string, string>): App {
  const app = new App();
  app.vault.getAbstractFileByPath = vi.fn((p: string) => (p in files ? new TFile(p) : null)) as never;
  app.vault.read = vi.fn(async (f: TFile) => files[f.path]) as never;
  app.vault.cachedRead = vi.fn(async (f: TFile) => files[f.path]) as never;
  return app;
}

function base(over: Partial<AgentRunArgs> & { provider: AgentRunArgs["provider"] }): AgentRunArgs {
  return {
    app: vaultWith({ "x.md": "file body", "y.md": "other body" }),
    apiKey: "key",
    model: "m",
    systemPrompt: "sys",
    userMessage: "go",
    allowedTools: ["read_note", "write_note"],
    ...over,
  };
}

const ofType = <T extends AgentEvent["type"]>(events: AgentEvent[], t: T) =>
  events.filter((e) => e.type === t) as Array<Extract<AgentEvent, { type: T }>>;

// ---------------------------------------------------------------------------
// OpenAI / Grok
// ---------------------------------------------------------------------------

const oaiChunk = (delta: Record<string, unknown>, finish: string | null = null) => ({
  choices: [{ index: 0, delta, finish_reason: finish }],
});

describe("OpenAI native tools", () => {
  it("assembles a tool call split across chunks, runs it, and feeds the result back", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          sse(
            oaiChunk({ role: "assistant", content: "Reading. " }),
            oaiChunk({ tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "read_note", arguments: "" } }] }),
            oaiChunk({ tool_calls: [{ index: 0, function: { arguments: '{"pa' } }] }),
            oaiChunk({ tool_calls: [{ index: 0, function: { arguments: 'th":"x.md"}' } }] }),
            oaiChunk({}, "tool_calls"),
            { choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } },
            "data: [DONE]"
          ),
        ])
      )
      .mockResolvedValueOnce(
        streamResponse([
          sse(
            oaiChunk({ content: "It says file body." }),
            oaiChunk({}, "stop"),
            { choices: [], usage: { prompt_tokens: 150, completion_tokens: 10 } },
            "data: [DONE]"
          ),
        ])
      );

    const events = await drain(runAgent(base({ provider: "openai", model: "gpt-4o", maxOutputTokens: 500 })));

    expect(ofType(events, "tool_call")).toEqual([{ type: "tool_call", id: "call_a", name: "read_note", input: { path: "x.md" } }]);
    const result = ofType(events, "tool_result")[0];
    expect(result.output).toBe("file body");
    expect(result.isError).toBe(false);
    expect(ofType(events, "text_delta").map((e) => e.text).join("")).toBe("Reading. \n\nIt says file body.");

    const done = ofType(events, "done")[0];
    expect(done.stopReason).toBe("end_turn");
    expect(done.rounds).toBe(2);
    expect(done.usage).toMatchObject({ inputTokens: 250, outputTokens: 30 });
    expect(done.totalTokens).toBe(280);

    // Request shape: tools in function envelope, output cap, bearer key.
    const first = bodyOf(fetchMock, 0) as { tools: Array<{ type: string; function: { name: string; parameters: unknown } }>; max_completion_tokens: number; model: string; stream: boolean };
    expect(first.model).toBe("gpt-4o");
    // No output cap is sent to OpenAI (older models would reject the default).
    expect(first.max_completion_tokens).toBeUndefined();
    expect(JSON.stringify(first)).not.toContain("max_tokens");
    expect(first.tools.map((t) => t.function.name)).toEqual(["read_note", "write_note"]);
    expect(first.tools[0].function.parameters).toEqual(VAULT_TOOLS.read_note.input_schema);
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer key" });

    // Second request replays the assistant tool_calls and a `tool` message.
    const second = bodyOf(fetchMock, 1) as { messages: Array<Record<string, unknown>> };
    const roles = second.messages.map((m) => m.role);
    expect(roles).toEqual(["system", "user", "assistant", "tool"]);
    expect(second.messages[2].tool_calls).toEqual([
      { id: "call_a", type: "function", function: { name: "read_note", arguments: '{"path":"x.md"}' } },
    ]);
    expect(second.messages[3]).toEqual({ role: "tool", tool_call_id: "call_a", content: "file body" });
  });

  it("handles parallel tool calls with interleaved fragments", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          sse(
            oaiChunk({
              tool_calls: [
                { index: 0, id: "c0", function: { name: "read_note", arguments: '{"path":' } },
                { index: 1, id: "c1", function: { name: "read_note", arguments: '{"path":' } },
              ],
            }),
            oaiChunk({ tool_calls: [{ index: 1, function: { arguments: '"y.md"}' } }] }),
            oaiChunk({ tool_calls: [{ index: 0, function: { arguments: '"x.md"}' } }] }),
            oaiChunk({}, "tool_calls"),
            "data: [DONE]"
          ),
        ])
      )
      .mockResolvedValueOnce(streamResponse([sse(oaiChunk({ content: "ok" }), oaiChunk({}, "stop"), "data: [DONE]")]));

    const events = await drain(runAgent(base({ provider: "openai" })));
    expect(ofType(events, "tool_call").map((e) => [e.id, e.input.path])).toEqual([["c0", "x.md"], ["c1", "y.md"]]);
    expect(ofType(events, "tool_result").map((e) => e.output)).toEqual(["file body", "other body"]);
    const second = bodyOf(fetchMock, 1) as { messages: Array<Record<string, unknown>> };
    expect(second.messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id)).toEqual(["c0", "c1"]);
  });

  it("reports an in-stream error event instead of finishing cleanly", async () => {
    fetchMock.mockResolvedValueOnce(
      streamResponse([sse(oaiChunk({ content: "part" }), { error: { message: "The server is overloaded", type: "server_error" } })])
    );
    const events = await drain(runAgent(base({ provider: "openai" })));
    const err = ofType(events, "error")[0];
    expect(err.code).toBe("stream_error");
    expect(err.message).toContain("server_error: The server is overloaded");
    expect(err.message).toContain("OpenAI stopped with an error");
    expect(ofType(events, "done")).toHaveLength(0);
  });

  it("does not run a tool call whose arguments were cut off by the output cap", async () => {
    fetchMock.mockResolvedValueOnce(
      streamResponse([
        sse(
          oaiChunk({ tool_calls: [{ index: 0, id: "c0", function: { name: "write_note", arguments: '{"path":"a.md","content":"hal' } }] }),
          oaiChunk({}, "length"),
          "data: [DONE]"
        ),
      ])
    );
    const events = await drain(runAgent(base({ provider: "openai", allowWrites: true })));
    expect(ofType(events, "warning")[0].code).toBe("max_tokens");
    expect(ofType(events, "error")[0].code).toBe("truncated_tool_call");
    expect(ofType(events, "tool_result")).toHaveLength(0);
  });

  it("feeds malformed arguments back as a tool error and lets the model recover", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          sse(
            oaiChunk({ tool_calls: [{ index: 0, id: "c0", function: { name: "read_note", arguments: '{"path": ' } }] }),
            oaiChunk({}, "tool_calls"),
            "data: [DONE]"
          ),
        ])
      )
      .mockResolvedValueOnce(streamResponse([sse(oaiChunk({ content: "sorry" }), oaiChunk({}, "stop"), "data: [DONE]")]));
    const events = await drain(runAgent(base({ provider: "openai" })));
    const r = ofType(events, "tool_result")[0];
    expect(r.isError).toBe(true);
    expect(r.output).toMatch(/cut off or malformed/);
    expect(ofType(events, "done")).toHaveLength(1);
  });

  it("uses a local id when the server sends none, and treats empty arguments as {}", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          sse(oaiChunk({ tool_calls: [{ index: 0, function: { name: "get_active_note", arguments: "" } }] }), oaiChunk({}, "stop"), "data: [DONE]"),
        ])
      )
      .mockResolvedValueOnce(streamResponse([sse(oaiChunk({ content: "ok" }), oaiChunk({}, "stop"), "data: [DONE]")]));
    const events = await drain(runAgent(base({ provider: "openai", allowedTools: ["get_active_note"] })));
    expect(ofType(events, "tool_call")[0]).toMatchObject({ id: "call_1", name: "get_active_note", input: {} });
  });

  it("maps content_filter to a refusal warning and a body that just stops to an error", async () => {
    fetchMock.mockResolvedValueOnce(streamResponse([sse(oaiChunk({ content: "x" }), oaiChunk({}, "content_filter"), "data: [DONE]")]));
    let events = await drain(runAgent(base({ provider: "openai" })));
    expect(ofType(events, "warning")[0].code).toBe("refusal");
    expect(ofType(events, "warning")[0].message).toContain("OpenAI declined");

    fetchMock.mockResolvedValueOnce(streamResponse([sse(oaiChunk({ content: "x" }))]));
    events = await drain(runAgent(base({ provider: "openai" })));
    // A body that just stops: the machine reports it as an in-stream failure.
    expect(ofType(events, "error")[0].code).toBe("stream_error");
    expect(ofType(events, "error")[0].message).toContain("ended before the reply was complete");
  });

  it("surfaces an HTTP failure as api_error", async () => {
    fetchMock.mockResolvedValue(new Response('{"error":{"message":"bad key"}}', { status: 401 }));
    const events = await drain(runAgent(base({ provider: "openai" })));
    expect(ofType(events, "error")[0].code).toBe("api_error");
  });
});

describe("Grok native tools", () => {
  it("talks to x.ai and handles a complete tool call in one chunk", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          sse(
            oaiChunk({ tool_calls: [{ index: 0, id: "g1", function: { name: "read_note", arguments: '{"path":"x.md"}' } }] }, "tool_calls"),
            "data: [DONE]"
          ),
        ])
      )
      .mockResolvedValueOnce(streamResponse([sse(oaiChunk({ content: "done" }, "stop"), "data: [DONE]")]));
    const events = await drain(runAgent(base({ provider: "grok", model: "grok-3", maxOutputTokens: 300 })));
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.x.ai/v1/chat/completions");
    expect(bodyOf(fetchMock, 0)).toMatchObject({ model: "grok-3" });
    expect(bodyOf(fetchMock, 0)).not.toHaveProperty("max_tokens");
    expect(ofType(events, "tool_result")[0].output).toBe("file body");
    expect(ofType(events, "done")[0].stopReason).toBe("end_turn");
  });
});

describe("OpenAI wire machine and message conversion", () => {
  it("handles a stream split mid-JSON-object across feed calls (pure machine)", () => {
    const m = new OpenAIWireMachine();
    m.feed(oaiChunk({ tool_calls: [{ index: 0, id: "a", function: { name: "read_note", arguments: '{"path":"' } }] }));
    m.feed(oaiChunk({ tool_calls: [{ index: 0, function: { arguments: 'a.md"}' } }] }, "tool_calls"));
    const out = m.end(true);
    expect(out).toEqual([
      { type: "tool_use", id: "a", name: "read_note", input: { path: "a.md" } },
      { type: "stop", stopReason: "tool_use" },
    ]);
  });

  it("flags truncated arguments instead of substituting {}", () => {
    const m = new OpenAIWireMachine();
    m.feed(oaiChunk({ tool_calls: [{ index: 0, id: "a", function: { name: "read_note", arguments: '{"pa' } }] }, "tool_calls"));
    const use = m.end(true)[0] as { inputError?: string };
    expect(use.inputError).toMatch(/cut off/);
  });

  it("converts text-only follow-ups after tool results into a user turn", () => {
    const wire = toOpenAIMessages("S", [
      { role: "user", content: "q" },
      { role: "assistant", content: [{ type: "tool_use", id: "t", name: "read_note", input: { path: "a" } }] },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "t", content: "body", is_error: true },
          { type: "text", text: "budget used up" },
        ],
      },
    ]);
    expect(wire.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool", "user"]);
    expect(wire[2].content).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------------------

const gem = (parts: Array<Record<string, unknown>>, finishReason?: string, usage?: Record<string, number>) => ({
  candidates: [{ content: { role: "model", parts }, ...(finishReason ? { finishReason } : {}) }],
  ...(usage ? { usageMetadata: usage } : {}),
});

describe("Gemini native tools", () => {
  it("runs a functionCall, replays it with its thought signature, and sends a functionResponse", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          sse(
            gem([{ text: "Let me look. " }]),
            gem([{ functionCall: { name: "read_note", args: { path: "x.md" } }, thoughtSignature: "SIG1" }], "STOP", {
              promptTokenCount: 80,
              candidatesTokenCount: 5,
              thoughtsTokenCount: 15,
            })
          ),
        ])
      )
      .mockResolvedValueOnce(
        streamResponse([sse(gem([{ text: "Body is " }]), gem([{ text: "file body." }], "STOP", { promptTokenCount: 120, candidatesTokenCount: 8 }))])
      );

    const events = await drain(runAgent(base({ provider: "gemini", model: "gemini-2.5-flash", maxOutputTokens: 700 })));

    expect(ofType(events, "tool_call")).toEqual([{ type: "tool_call", id: "call_1", name: "read_note", input: { path: "x.md" } }]);
    expect(ofType(events, "tool_result")[0].output).toBe("file body");
    expect(ofType(events, "text_delta").map((e) => e.text).join("")).toBe("Let me look. \n\nBody is file body.");
    const done = ofType(events, "done")[0];
    expect(done.usage).toMatchObject({ inputTokens: 200, outputTokens: 28 }); // thoughts counted as output

    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("/models/gemini-2.5-flash:streamGenerateContent?alt=sse");
    expect(url).not.toContain("key=");
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ "x-goog-api-key": "key" });

    const first = bodyOf(fetchMock, 0) as { tools: Array<{ functionDeclarations: Array<{ name: string; parameters: Record<string, unknown> }> }>; generationConfig: unknown; system_instruction: unknown };
    expect(first.generationConfig).toEqual({ maxOutputTokens: 700 });
    expect(first.tools).toHaveLength(1);
    expect(first.tools[0].functionDeclarations.map((d) => d.name)).toEqual(["read_note", "write_note"]);

    const second = bodyOf(fetchMock, 1) as { contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> };
    expect(second.contents.map((c) => c.role)).toEqual(["user", "model", "user"]);
    const modelParts = second.contents[1].parts;
    expect(modelParts[0]).toEqual({ text: "Let me look. " });
    expect(modelParts[1]).toEqual({ functionCall: { name: "read_note", args: { path: "x.md" } }, thoughtSignature: "SIG1" });
    expect(second.contents[2].parts).toEqual([{ functionResponse: { name: "read_note", response: { output: "file body" } } }]);
  });

  it("handles parallel functionCalls in one chunk", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          sse(
            gem(
              [
                { functionCall: { name: "read_note", args: { path: "x.md" } } },
                { functionCall: { name: "read_note", args: { path: "y.md" } } },
              ],
              "STOP"
            )
          ),
        ])
      )
      .mockResolvedValueOnce(streamResponse([sse(gem([{ text: "ok" }], "STOP")) ]));
    const events = await drain(runAgent(base({ provider: "gemini" })));
    expect(ofType(events, "tool_call").map((e) => e.id)).toEqual(["call_1", "call_2"]);
    const second = bodyOf(fetchMock, 1) as { contents: Array<{ parts: unknown[] }> };
    expect(second.contents[2].parts).toHaveLength(2);
  });

  it("turns a safety stop and a blocked prompt into errors, not empty successes", async () => {
    fetchMock.mockResolvedValueOnce(streamResponse([sse(gem([{ text: "x" }], "SAFETY"))]));
    let events = await drain(runAgent(base({ provider: "gemini" })));
    expect(ofType(events, "error")[0].message).toContain("SAFETY");

    fetchMock.mockResolvedValueOnce(streamResponse([sse({ promptFeedback: { blockReason: "OTHER" } })]));
    events = await drain(runAgent(base({ provider: "gemini" })));
    expect(ofType(events, "error")[0].message).toContain("blocked the prompt (OTHER)");
  });

  it("reports an in-stream error event and a truncated tool run", async () => {
    fetchMock.mockResolvedValueOnce(streamResponse([sse({ error: { message: "quota exceeded", status: "RESOURCE_EXHAUSTED" } })]));
    let events = await drain(runAgent(base({ provider: "gemini" })));
    expect(ofType(events, "error")[0].message).toContain("quota exceeded");

    fetchMock.mockResolvedValueOnce(streamResponse([sse(gem([{ functionCall: { name: "write_note", args: { path: "a" } } }], "MAX_TOKENS"))]));
    events = await drain(runAgent(base({ provider: "gemini", allowWrites: true })));
    expect(ofType(events, "error")[0].code).toBe("truncated_tool_call");
    expect(ofType(events, "tool_result")).toHaveLength(0);
  });

  it("drops schema keywords Gemini rejects but keeps the property names", () => {
    const [decl] = toGeminiTools([
      {
        name: "t",
        description: "d",
        input_schema: {
          type: "object",
          properties: { minimum: { type: "integer", description: "n", minimum: 1, maximum: 5 }, path: { type: "string", description: "p", maxLength: 10 } },
          required: ["path"],
        },
      },
    ]).flatMap((t) => t.functionDeclarations);
    expect(decl.parameters).toEqual({
      type: "object",
      properties: { minimum: { type: "integer", description: "n" }, path: { type: "string", description: "p" } },
      required: ["path"],
    });
  });

  it("maps tool errors to functionResponse.error (pure conversion)", () => {
    const c = toGeminiContents([
      { role: "assistant", content: [{ type: "tool_use", id: "t", name: "read_note", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "ERROR: nope", is_error: true }] },
    ]);
    expect(c[1].parts[0]).toEqual({ functionResponse: { name: "read_note", response: { error: "ERROR: nope" } } });
  });

  it("machine: no finish reason means an incomplete stream", () => {
    const m = new GeminiWireMachine();
    m.feed(gem([{ text: "hi" }]));
    expect(m.end()).toEqual([{ type: "error", message: "The stream ended before the reply was complete." }]);
  });
});

// ---------------------------------------------------------------------------
// Ollama
// ---------------------------------------------------------------------------

const nd = (...lines: unknown[]) => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";

describe("Ollama native tools", () => {
  it("runs tool_calls from /api/chat and sends role:tool results back", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([
          nd({ message: { role: "assistant", content: "" }, done: false }),
          nd({ message: { role: "assistant", content: "", tool_calls: [{ function: { name: "read_note", arguments: { path: "x.md" } } }] }, done: false }),
          nd({ message: { role: "assistant", content: "" }, done: true, done_reason: "stop", prompt_eval_count: 60, eval_count: 9 }),
        ])
      )
      .mockResolvedValueOnce(
        streamResponse([
          nd({ message: { content: "file " }, done: false }),
          nd({ message: { content: "body" }, done: false }),
          nd({ message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 90, eval_count: 4 }),
        ])
      );
    const events = await drain(
      runAgent(base({ provider: "ollama", model: "llama3.1", ollamaHost: "http://box:11434/", maxOutputTokens: 256 }))
    );
    expect(fetchMock.mock.calls[0][0]).toBe("http://box:11434/api/chat");
    const first = bodyOf(fetchMock, 0) as { tools: unknown[]; options: { num_ctx: number; num_predict: number } };
    expect(first.tools).toHaveLength(2);
    expect(first.options.num_predict).toBe(256);
    expect(first.options.num_ctx).toBeGreaterThanOrEqual(4096);
    expect(ofType(events, "tool_call")[0]).toMatchObject({ id: "call_1", name: "read_note", input: { path: "x.md" } });
    expect(ofType(events, "tool_result")[0].output).toBe("file body");
    expect(ofType(events, "text_delta").map((e) => e.text).join("")).toBe("file body");
    expect(ofType(events, "done")[0].usage).toMatchObject({ inputTokens: 150, outputTokens: 13 });

    const second = bodyOf(fetchMock, 1) as { messages: Array<Record<string, unknown>> };
    expect(second.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(second.messages[2].tool_calls).toEqual([{ function: { name: "read_note", arguments: { path: "x.md" } } }]);
    expect(second.messages[3]).toEqual({ role: "tool", tool_name: "read_note", content: "file body" });
  });

  it("explains clearly when the model does not support tools", async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"registry.ollama.ai/library/gemma:2b does not support tools"}', { status: 400 }));
    const events = await drain(runAgent(base({ provider: "ollama", model: "gemma:2b" })));
    const err = ofType(events, "error")[0];
    expect(err.code).toBe("api_error");
    expect(err.message).toContain('"gemma:2b" does not support tool use');
    expect(err.message).toContain("tool-capable model");
  });

  it("reports an error line and a stream that ends without done", async () => {
    fetchMock.mockResolvedValueOnce(streamResponse([nd({ error: "model requires more system memory" })]));
    let events = await drain(runAgent(base({ provider: "ollama" })));
    expect(ofType(events, "error")[0].message).toContain("more system memory");

    fetchMock.mockResolvedValueOnce(streamResponse([nd({ message: { content: "partial" }, done: false })]));
    events = await drain(runAgent(base({ provider: "ollama" })));
    expect(ofType(events, "error")[0].code).toBe("stream_error");
  });

  it("flags string arguments that are not valid JSON and stops on a length cut-off", () => {
    const m = new OllamaWireMachine();
    const out = m.feed({
      message: { tool_calls: [{ function: { name: "read_note", arguments: '{"path":' } }] },
      done: true,
      done_reason: "length",
    });
    expect(out[0]).toMatchObject({ type: "tool_use", inputError: expect.any(String) });
    expect(out[out.length - 1]).toEqual({ type: "stop", stopReason: "max_tokens" });
  });

  it("converts history to Ollama messages", () => {
    const w = toOllamaMessages("S", [{ role: "assistant", content: [{ type: "text", text: "t" }, { type: "tool_use", id: "i", name: "n", input: { a: 1 } }] }]);
    expect(w[1]).toEqual({ role: "assistant", content: "t", tool_calls: [{ function: { name: "n", arguments: { a: 1 } } }] });
  });
});

// ---------------------------------------------------------------------------
// Shared guards apply to every adapter
// ---------------------------------------------------------------------------

describe("shared guards on non-Claude providers", () => {
  const writeCallStream = () =>
    streamResponse([
      sse(oaiChunk({ tool_calls: [{ index: 0, id: "w", function: { name: "write_note", arguments: '{"path":"a.md","content":"hi"}' } }] }, "tool_calls"), "data: [DONE]"),
    ]);
  const finalStream = () => streamResponse([sse(oaiChunk({ content: "ok" }, "stop"), "data: [DONE]")]);

  it("refuses writes unless allowWrites is on", async () => {
    fetchMock.mockResolvedValueOnce(writeCallStream()).mockResolvedValueOnce(finalStream());
    const app = vaultWith({});
    app.vault.create = vi.fn() as never;
    app.vault.modify = vi.fn() as never;
    const events = await drain(runAgent(base({ provider: "openai", app })));
    const r = ofType(events, "tool_result")[0];
    expect(r.isError).toBe(true);
    expect(r.output).toMatch(/writes are disabled/);
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("refuses a tool outside the allow-list even though the model named it", async () => {
    fetchMock.mockResolvedValueOnce(writeCallStream()).mockResolvedValueOnce(finalStream());
    const events = await drain(runAgent(base({ provider: "openai", allowedTools: ["read_note"], allowWrites: true })));
    expect(ofType(events, "tool_result")[0].output).toMatch(/not available to this skill/);
    // ...and the model was never even offered it.
    const sent = bodyOf(fetchMock, 0) as { tools: Array<{ function: { name: string } }> };
    expect(sent.tools.map((t) => t.function.name)).toEqual(["read_note"]);
  });

  it("refuses write paths outside allowedWriteFolders", async () => {
    fetchMock.mockResolvedValueOnce(writeCallStream()).mockResolvedValueOnce(finalStream());
    const events = await drain(
      runAgent(base({ provider: "openai", allowWrites: true, allowedWriteFolders: ["Agent"], confirmWrite: async () => true }))
    );
    expect(ofType(events, "tool_result")[0].isError).toBe(true);
  });

  it("applies privacy exclusions to tool reads", async () => {
    fetchMock
      .mockResolvedValueOnce(
        streamResponse([sse(oaiChunk({ tool_calls: [{ index: 0, id: "r", function: { name: "read_note", arguments: '{"path":"Private/s.md"}' } }] }, "tool_calls"), "data: [DONE]")])
      )
      .mockResolvedValueOnce(finalStream());
    const app = vaultWith({ "Private/s.md": "secret" });
    const events = await drain(runAgent(base({ provider: "openai", app, excludeFolders: ["Private"] })));
    expect(ofType(events, "tool_result")[0].output).not.toContain("secret");
  });

  it("stops at the round limit", async () => {
    fetchMock.mockImplementation(async () =>
      streamResponse([sse(oaiChunk({ tool_calls: [{ index: 0, id: "r", function: { name: "read_note", arguments: '{"path":"x.md"}' } }] }, "tool_calls"), "data: [DONE]")])
    );
    const events = await drain(runAgent(base({ provider: "openai", maxRounds: 2 })));
    expect(ofType(events, "error")[0].code).toBe("round_limit");
    expect(ofType(events, "tool_result")).toHaveLength(2);
  });

  it("stops the run when the token cap is exceeded, reporting what was spent", async () => {
    fetchMock.mockImplementation(async () =>
      streamResponse([
        sse(
          oaiChunk({ tool_calls: [{ index: 0, id: "r", function: { name: "read_note", arguments: '{"path":"x.md"}' } }] }, "tool_calls"),
          { choices: [], usage: { prompt_tokens: 400, completion_tokens: 100 } },
          "data: [DONE]"
        ),
      ])
    );
    const events = await drain(runAgent(base({ provider: "openai", maxRunTokens: 800 })));
    const err = ofType(events, "error")[0];
    expect(err.code).toBe("run_cap");
    expect(err.usage).toMatchObject({ inputTokens: 800, outputTokens: 200 });
    expect(err.message).toContain("1000");
    expect(err.message).toContain("800");
    expect(fetchMock).toHaveBeenCalledTimes(2); // round 1 ok (500 < 800), round 2 pushes past the cap
    expect(ofType(events, "done")).toHaveLength(0);
  });

  it("treats 0, negative and missing caps as unlimited", async () => {
    for (const maxRunTokens of [0, -5, undefined]) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(
        streamResponse([sse(oaiChunk({ content: "hi" }, "stop"), { choices: [], usage: { prompt_tokens: 9_000_000, completion_tokens: 1 } }, "data: [DONE]")])
      );
      const events = await drain(runAgent(base({ provider: "openai", maxRunTokens })));
      expect(ofType(events, "done")[0].totalTokens).toBe(9_000_001);
    }
  });

  it("aborts mid-run without further events", async () => {
    const ctl = new AbortController();
    fetchMock.mockImplementation(async () => {
      ctl.abort();
      return streamResponse([sse(oaiChunk({ content: "late" }, "stop"), "data: [DONE]")]);
    });
    const events = await drain(runAgent(base({ provider: "openai", signal: ctl.signal })));
    expect(ofType(events, "done")).toHaveLength(0);
  });
});

describe("runAgent dispatch", () => {
  it("knows which providers have native tools", () => {
    for (const p of ["claude", "openai", "gemini", "grok", "ollama"]) expect(supportsNativeTools(p)).toBe(true);
    for (const p of ["claude-cli", "codex-cli", "gemini-cli", "nope"]) expect(supportsNativeTools(p)).toBe(false);
  });

  it("returns a clear error for CLI providers instead of throwing", async () => {
    const events = await drain(runAgent(base({ provider: "codex-cli" })));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "error", code: "unsupported_provider" });
  });

  it("uses the provider default model when none is given", async () => {
    fetchMock.mockResolvedValueOnce(streamResponse([sse(oaiChunk({ content: "x" }, "stop"), "data: [DONE]")]));
    await drain(runAgent(base({ provider: "openai", model: "  " })));
    expect((bodyOf(fetchMock, 0) as { model: string }).model).toBe("gpt-4o");
  });
});
