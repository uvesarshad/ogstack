import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { App, TFile } from "obsidian";
import { runClaudeAgent, AgentEvent, buildPriorMessages, PRIOR_TOOL_OUTPUT_CAP } from "../agent-loop";
import { ClaudeProvider, ClaudeStreamEvent } from "../providers/claude";

// vitest 4 reuses an existing spy on the same method, so restore between tests.
afterEach(() => { vi.restoreAllMocks(); });

// Build an async generator that emits a scripted sequence of stream events,
// then add a return value to satisfy AsyncGenerator typing.
function scripted(events: ClaudeStreamEvent[]): AsyncGenerator<ClaudeStreamEvent> {
  return (async function* () {
    for (const e of events) yield e;
  })();
}

async function drain(gen: AsyncGenerator<AgentEvent>): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

describe("runClaudeAgent — basic flow", () => {
  let app: App;
  beforeEach(() => { app = new App(); });

  it("yields text deltas and finishes when stop_reason is end_turn", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([
        { type: "text", text: "Hello " },
        { type: "text", text: "world." },
        { type: "stop", stopReason: "end_turn" },
      ])
    );

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "claude-sonnet-4-6",
      systemPrompt: "sys",
      userMessage: "hi",
      allowedTools: null,
    }));

    const texts = events.filter((e) => e.type === "text_delta").map((e) => (e as { text: string }).text);
    expect(texts.join("")).toBe("Hello world.");
    expect(events.some((e) => e.type === "tool_call")).toBe(false);
  });

  it("executes a tool when the model returns tool_use, then continues to final text", async () => {
    const file = new TFile("x.md");
    app.vault.getAbstractFileByPath = vi.fn().mockReturnValue(file);
    app.vault.read = vi.fn().mockResolvedValue("file body");

    // Two rounds: first asks for read_note, second returns final text
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "tool_use", id: "tu_1", name: "read_note", input: { path: "x.md" } },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "text", text: "I read x.md: file body" },
        { type: "stop", stopReason: "end_turn" },
      ])
    );

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "claude-sonnet-4-6",
      systemPrompt: "sys",
      userMessage: "read x.md",
      allowedTools: ["read_note"],
    }));

    const calls = events.filter((e) => e.type === "tool_call");
    expect(calls.length).toBe(1);
    expect((calls[0] as { name: string }).name).toBe("read_note");

    const results = events.filter((e) => e.type === "tool_result");
    expect(results.length).toBe(1);
    expect((results[0] as { output: string; isError: boolean }).output).toBe("file body");
    expect((results[0] as { output: string; isError: boolean }).isError).toBe(false);

    const texts = events.filter((e) => e.type === "text_delta");
    expect(texts.map((e) => (e as { text: string }).text).join("")).toBe("I read x.md: file body");

    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("marks tool results as errors when the tool returns ERROR:", async () => {
    app.vault.getAbstractFileByPath = vi.fn().mockReturnValue(null);

    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "tool_use", id: "tu_1", name: "read_note", input: { path: "missing.md" } },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "text", text: "I couldn't find it." },
        { type: "stop", stopReason: "end_turn" },
      ])
    );

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
    }));

    const result = events.find((e) => e.type === "tool_result") as { isError: boolean; output: string };
    expect(result.isError).toBe(true);
    expect(result.output).toMatch(/^ERROR:/);
  });

  it("respects the loop guard and emits an error after too many rounds", async () => {
    // Provider always asks for another tool call, never finishing
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([
        { type: "tool_use", id: "tu_x", name: "get_active_note", input: {} },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    app.workspace.getActiveFile = vi.fn().mockReturnValue(null);

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
    }));

    const lastEvt = events[events.length - 1];
    expect(lastEvt.type).toBe("error");
    expect((lastEvt as { message: string }).message).toMatch(/gave up after \d+ tool rounds/);
  });

  it("respects per-skill maxRounds override", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([
        { type: "tool_use", id: "tu_x", name: "get_active_note", input: {} },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    app.workspace.getActiveFile = vi.fn().mockReturnValue(null);

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
      maxRounds: 3,
    }));

    const toolCalls = events.filter((e) => e.type === "tool_call");
    expect(toolCalls.length).toBe(3);
    const last = events[events.length - 1];
    expect(last.type).toBe("error");
    expect((last as { message: string }).message).toMatch(/after 3 tool rounds/);
  });

  it("caps maxRounds to the hard ceiling even if frontmatter requests more", async () => {
    let callCount = 0;
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() => {
      callCount++;
      return scripted([
        { type: "tool_use", id: `tu_${callCount}`, name: "get_active_note", input: {} },
        { type: "stop", stopReason: "tool_use" },
      ]);
    });
    app.workspace.getActiveFile = vi.fn().mockReturnValue(null);

    await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
      maxRounds: 9999,
    }));

    // HARD_MAX_TOOL_ROUNDS is 40
    expect(callCount).toBe(40);
  });

  it("emits an error event when the provider throws", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() => {
      throw { status: 401, body: "unauthorized" };
    });

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
    }));

    expect(events.length).toBe(1);
    expect(events[0].type).toBe("error");
    expect((events[0] as { message: string }).message).toContain("unauthorized");
  });

  it("refuses write_note when allowWrites is omitted (default off)", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "tool_use", id: "tu_w", name: "write_note", input: { path: "out.md", content: "hi" } },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "text", text: "Writes are off — here's the proposed content instead." },
        { type: "stop", stopReason: "end_turn" },
      ])
    );

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
      // allowWrites intentionally omitted
    }));

    const result = events.find((e) => e.type === "tool_result") as { isError: boolean; output: string };
    expect(result.isError).toBe(true);
    expect(result.output).toMatch(/agent file writes are disabled/);
    expect(app.vault.create).not.toHaveBeenCalled();
    expect(app.vault.modify).not.toHaveBeenCalled();
  });

  it("permits write_note when allowWrites is true", async () => {
    app.vault.getAbstractFileByPath = vi.fn().mockReturnValue(null);

    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "tool_use", id: "tu_w", name: "write_note", input: { path: "out.md", content: "hi" } },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "text", text: "Wrote out.md." },
        { type: "stop", stopReason: "end_turn" },
      ])
    );

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
      allowWrites: true,
      allowedWriteFolders: ["/"],
    }));

    const result = events.find((e) => e.type === "tool_result") as { isError: boolean; output: string };
    expect(result.isError).toBe(false);
    expect(app.vault.create).toHaveBeenCalledWith("out.md", "hi");
  });

  it("stops early when the abort signal is triggered before the first round", async () => {
    const controller = new AbortController();
    controller.abort();

    const events = await drain(runClaudeAgent({
      app,
      apiKey: "sk",
      model: "m",
      systemPrompt: "sys",
      userMessage: "go",
      allowedTools: null,
      signal: controller.signal,
    }));

    expect(events.length).toBe(0);
  });
});

function baseArgs(app: App) {
  return { app, apiKey: "sk", model: "m", systemPrompt: "sys", userMessage: "go", allowedTools: null };
}

describe("runClaudeAgent — stream integrity (A30)", () => {
  let app: App;
  beforeEach(() => { app = new App(); vi.restoreAllMocks(); });

  it("a stream that ends without a stop event is an error, not a clean finish", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([{ type: "text", text: "partial ans" }])
    );
    const events = await drain(runClaudeAgent(baseArgs(app)));
    const last = events[events.length - 1] as { type: string; code?: string };
    expect(last.type).toBe("error");
    expect(last.code).toBe("stream_incomplete");
    expect(events.some((e) => e.type === "done")).toBe(false);
  });

  it("an in-stream error event becomes an AgentEvent error", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([{ type: "text", text: "hi" }, { type: "error", message: "overloaded_error" }, { type: "stop", stopReason: "end_turn" }])
    );
    const events = await drain(runClaudeAgent(baseArgs(app)));
    const err = events.find((e) => e.type === "error") as { message: string; code?: string };
    expect(err.code).toBe("stream_error");
    expect(err.message).toContain("overloaded_error");
    expect(events.some((e) => e.type === "done")).toBe(false);
  });

  it("max_tokens with plain text yields a visible warning, then done", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([{ type: "text", text: "long..." }, { type: "stop", stopReason: "max_tokens" }])
    );
    const events = await drain(runClaudeAgent(baseArgs(app)));
    expect(events.find((e) => e.type === "warning")).toMatchObject({ code: "max_tokens" });
    expect(events[events.length - 1]).toMatchObject({ type: "done", stopReason: "max_tokens" });
  });

  it("max_tokens while a tool call was being written never executes it", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([
        { type: "tool_use", id: "tu_1", name: "write_note", input: {} },
        { type: "stop", stopReason: "max_tokens" },
      ])
    );
    const events = await drain(runClaudeAgent({ ...baseArgs(app), allowWrites: true, allowedWriteFolders: ["/"] }));
    expect(events.some((e) => e.type === "tool_call")).toBe(false);
    expect(events[events.length - 1]).toMatchObject({ type: "error", code: "truncated_tool_call" });
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("a tool_use flagged as malformed by the provider is not run with {}", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "tool_use", id: "tu_1", name: "get_active_note", input: {}, inputError: "Unexpected end of JSON" } as ClaudeStreamEvent,
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() => scripted([{ type: "text", text: "ok" }, { type: "stop", stopReason: "end_turn" }]));
    const getActive = vi.fn();
    app.workspace.getActiveFile = getActive;
    const events = await drain(runClaudeAgent(baseArgs(app)));
    const res = events.find((e) => e.type === "tool_result") as { isError: boolean; output: string };
    expect(res.isError).toBe(true);
    expect(res.output).toMatch(/cut off or malformed/);
    expect(getActive).not.toHaveBeenCalled();
  });

  it("a write tool_use whose JSON became {} is rejected by validation, never written", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([{ type: "tool_use", id: "tu_1", name: "write_note", input: {} }, { type: "stop", stopReason: "tool_use" }])
    );
    spy.mockImplementationOnce(() => scripted([{ type: "stop", stopReason: "end_turn" }]));
    const events = await drain(runClaudeAgent({ ...baseArgs(app), allowWrites: true, allowedWriteFolders: ["/"] }));
    const res = events.find((e) => e.type === "tool_result") as { isError: boolean; output: string };
    expect(res.output).toMatch(/missing required field "path"/);
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("stop_reason tool_use with no tool call is an error", async () => {
    vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([{ type: "stop", stopReason: "tool_use" }])
    );
    const events = await drain(runClaudeAgent(baseArgs(app)));
    expect(events[events.length - 1]).toMatchObject({ type: "error", code: "no_tool_call" });
  });

  it("passes usage through and totals it on done", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    app.workspace.getActiveFile = vi.fn().mockReturnValue(null);
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "usage", usage: { inputTokens: 100 } },
        { type: "tool_use", id: "tu_1", name: "get_active_note", input: {} },
        { type: "usage", usage: { inputTokens: 100, outputTokens: 20 } },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() =>
      scripted([{ type: "usage", usage: { inputTokens: 150, outputTokens: 5 } }, { type: "stop", stopReason: "end_turn" }])
    );
    const events = await drain(runClaudeAgent(baseArgs(app)));
    expect(events.filter((e) => e.type === "usage")).toHaveLength(3);
    expect(events[events.length - 1]).toMatchObject({ type: "done", rounds: 2, usage: { inputTokens: 250, outputTokens: 25 } });
  });

  it("separates text from different rounds with a blank line", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    app.workspace.getActiveFile = vi.fn().mockReturnValue(null);
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "text", text: "Let me look." },
        { type: "tool_use", id: "tu_1", name: "get_active_note", input: {} },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() => scripted([{ type: "text", text: "Done." }, { type: "stop", stopReason: "end_turn" }]));
    const events = await drain(runClaudeAgent(baseArgs(app)));
    const text = events.filter((e) => e.type === "text_delta").map((e) => (e as { text: string }).text).join("");
    expect(text).toBe("Let me look.\n\nDone.");
  });
});

describe("runClaudeAgent — allow-list, details, budget (A66/A65)", () => {
  let app: App;
  beforeEach(() => { app = new App(); vi.restoreAllMocks(); });

  it("rejects a tool name outside the skill's allow-list without executing it", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([
        { type: "tool_use", id: "tu_1", name: "write_note", input: { path: "a.md", content: "x" } },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    spy.mockImplementationOnce(() => scripted([{ type: "stop", stopReason: "end_turn" }]));
    const events = await drain(runClaudeAgent({
      ...baseArgs(app), allowedTools: ["read_note"], allowWrites: true, allowedWriteFolders: ["/"],
    }));
    const res = events.find((e) => e.type === "tool_result") as { isError: boolean; output: string };
    expect(res.isError).toBe(true);
    expect(res.output).toMatch(/not available to this skill/);
    expect(app.vault.create).not.toHaveBeenCalled();
    // the next request carries an is_error tool_result for that id
    const secondMessages = spy.mock.calls[1][1];
    const lastMsg = secondMessages[secondMessages.length - 1];
    expect(lastMsg.content).toEqual([expect.objectContaining({ type: "tool_result", tool_use_id: "tu_1", is_error: true })]);
  });

  it("tool_result events carry input, round and duration for the UI", async () => {
    const file = new TFile("x.md");
    app.vault.getAbstractFileByPath = vi.fn().mockReturnValue(file);
    app.vault.read = vi.fn().mockResolvedValue("body");
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([{ type: "tool_use", id: "tu_1", name: "read_note", input: { path: "x.md" } }, { type: "stop", stopReason: "tool_use" }])
    );
    spy.mockImplementationOnce(() => scripted([{ type: "stop", stopReason: "end_turn" }]));
    const events = await drain(runClaudeAgent(baseArgs(app)));
    expect(events.find((e) => e.type === "tool_result")).toMatchObject({
      input: { path: "x.md" }, output: "body", round: 0, durationMs: expect.any(Number),
    });
  });

  it("passes privacy options through to the tools", async () => {
    const file = new TFile("Private/x.md");
    app.vault.getAbstractFileByPath = vi.fn().mockReturnValue(file);
    app.vault.read = vi.fn().mockResolvedValue("secret");
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementationOnce(() =>
      scripted([{ type: "tool_use", id: "tu_1", name: "read_note", input: { path: "Private/x.md" } }, { type: "stop", stopReason: "tool_use" }])
    );
    spy.mockImplementationOnce(() => scripted([{ type: "stop", stopReason: "end_turn" }]));
    const events = await drain(runClaudeAgent({ ...baseArgs(app), excludeFolders: ["Private"] }));
    const res = events.find((e) => e.type === "tool_result") as { output: string };
    expect(res.output).toMatch(/not found or not accessible/);
    expect(app.vault.read).not.toHaveBeenCalled();
  });

  it("caps cumulative tool output, asks the model to answer, and stops if it keeps calling tools", async () => {
    const file = new TFile("big.md");
    app.vault.getAbstractFileByPath = vi.fn().mockReturnValue(file);
    app.vault.read = vi.fn().mockResolvedValue("y".repeat(900));
    let n = 0;
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([
        { type: "tool_use", id: `tu_${++n}`, name: "read_note", input: { path: "big.md" } },
        { type: "stop", stopReason: "tool_use" },
      ])
    );
    const events = await drain(runClaudeAgent({ ...baseArgs(app), maxCumulativeToolChars: 1_000 }));
    expect(events.find((e) => e.type === "warning")).toMatchObject({ code: "tool_budget" });
    const results = events.filter((e) => e.type === "tool_result") as Array<{ output: string }>;
    expect(results).toHaveLength(2);
    expect(results[1].output).toMatch(/tool output budget exhausted/);
    expect(events[events.length - 1]).toMatchObject({ type: "error", code: "tool_budget" });
    expect(spy).toHaveBeenCalledTimes(3);
    // the model was told to stop calling tools
    const third = spy.mock.calls[2][1];
    const blocks = third[third.length - 1].content as Array<{ type: string; text?: string }>;
    expect(blocks.some((b) => b.type === "text" && /Do not call any more tools/.test(b.text ?? ""))).toBe(true);
  });

  it("passes maxOutputTokens to the provider", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(function (this: unknown) {
      expect((this as { opts: { maxOutputTokens?: number } }).opts.maxOutputTokens).toBe(1234);
      return scripted([{ type: "stop", stopReason: "end_turn" }]);
    });
    await drain(runClaudeAgent({ ...baseArgs(app), maxOutputTokens: 1234 }));
    expect(spy).toHaveBeenCalled();
  });
});

describe("buildPriorMessages (A10)", () => {
  it("rebuilds tool_use / tool_result pairs from stored tool calls with ids", () => {
    const msgs = buildPriorMessages([
      { role: "user", content: "read x" },
      {
        role: "assistant",
        content: "x says hi",
        toolCalls: [{ id: "toolu_1", name: "read_note", input: { path: "x.md" }, output: "hi".repeat(5000), isError: false }],
      },
      { role: "user", content: "and then?" },
    ]);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    expect(msgs[1].content).toEqual([{ type: "tool_use", id: "toolu_1", name: "read_note", input: { path: "x.md" } }]);
    const tr = (msgs[2].content as Array<{ type: string; tool_use_id: string; content: string }>)[0];
    expect(tr).toMatchObject({ type: "tool_result", tool_use_id: "toolu_1" });
    expect(tr.content.length).toBeLessThan(PRIOR_TOOL_OUTPUT_CAP + 100);
    expect(tr.content).toMatch(/\[truncated:/);
    expect(msgs[3].content).toBe("x says hi");
  });

  it("falls back to a 'Notes already read' line when ids are missing", () => {
    const msgs = buildPriorMessages([
      { role: "user", content: "q" },
      {
        role: "assistant",
        content: "answer",
        toolCalls: [
          { name: "read_note", input: { path: "a.md" }, output: "A", isError: false },
          { name: "search_vault", input: { query: "z" }, output: "", isError: false },
        ],
      },
    ]);
    expect(msgs).toHaveLength(2);
    expect(msgs[1].content).toBe("[Notes already read: a.md. Other tools used: search_vault]\n\nanswer");
  });

  it("falls back for duplicate ids, unknown tools and over-budget history", () => {
    const tc = (id: string, name = "read_note") => ({ id, name, input: { path: "a.md" }, output: "x".repeat(100), isError: false });
    const dup = buildPriorMessages([{ role: "assistant", content: "", toolCalls: [tc("t1"), tc("t1")] }]);
    expect(typeof dup[0].content).toBe("string");
    const unknown = buildPriorMessages([{ role: "assistant", content: "", toolCalls: [tc("t2", "rm_rf")] }]);
    expect(typeof unknown[0].content).toBe("string");
    const over = buildPriorMessages(
      [{ role: "assistant", content: "a", toolCalls: [tc("t3")] }, { role: "user", content: "u" }, { role: "assistant", content: "b", toolCalls: [tc("t4")] }],
      { totalCap: 150 }
    );
    expect(Array.isArray(over[0].content)).toBe(true);
    expect(over[over.length - 1].content).toMatch(/^\[Notes already read: a.md\]/);
  });

  it("only rebuilds tools available to the current skill", () => {
    const msgs = buildPriorMessages(
      [{ role: "assistant", content: "a", toolCalls: [{ id: "t1", name: "write_note", input: { path: "a.md" }, output: "ok", isError: false }] }],
      { toolNames: ["read_note"] }
    );
    expect(msgs[0].content).toMatch(/^\[Other tools used: write_note\]/);
  });

  it("drops empty messages and merges repeated roles", () => {
    const msgs = buildPriorMessages([
      { role: "user", content: "one" },
      { role: "user", content: "two" },
      { role: "assistant", content: "  " },
    ]);
    expect(msgs).toEqual([{ role: "user", content: [{ type: "text", text: "one" }, { type: "text", text: "two" }] }]);
  });

  it("runClaudeAgent replays stored tool calls and merges the new user turn", async () => {
    const app = new App();
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools").mockImplementation(() =>
      scripted([{ type: "stop", stopReason: "end_turn" }])
    );
    await drain(runClaudeAgent({
      ...baseArgs(app),
      userMessage: "what did x say?",
      priorMessages: [
        { role: "user", content: "read x" },
        { role: "assistant", content: "", toolCalls: [{ id: "t1", name: "read_note", input: { path: "x.md" }, output: "X!", isError: false }] },
      ],
    }));
    const sent = spy.mock.calls[0][1];
    expect(sent.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(sent[2].content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: "X!" },
      { type: "text", text: "what did x say?" },
    ]);
  });
});

describe("runClaudeAgent — per-run token cap and totals", () => {
  const toolRound = (usage: { inputTokens: number; outputTokens: number }): ClaudeStreamEvent[] => [
    { type: "tool_use", id: "t", name: "get_active_note", input: {} },
    { type: "usage", usage },
    { type: "stop", stopReason: "tool_use" },
  ];

  it("stops with a run_cap error once input + output tokens pass maxRunTokens", async () => {
    const app = new App();
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementation(() => scripted(toolRound({ inputTokens: 300, outputTokens: 50 })));
    const events = await drain(runClaudeAgent({
      app, apiKey: "k", model: "m", systemPrompt: "s", userMessage: "u", allowedTools: ["get_active_note"], maxRunTokens: 600,
    }));
    const err = events.find((e) => e.type === "error") as Extract<AgentEvent, { type: "error" }>;
    expect(err.code).toBe("run_cap");
    expect(err.usage).toEqual({ inputTokens: 600, outputTokens: 100 });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(events.some((e) => e.type === "done")).toBe(false);
    spy.mockRestore();
  });

  it("is unlimited by default and reports totalTokens in the done event", async () => {
    const spy = vi.spyOn(ClaudeProvider.prototype, "streamWithTools");
    spy.mockImplementation(() =>
      scripted([
        { type: "text", text: "hi" },
        { type: "usage", usage: { inputTokens: 5_000_000, outputTokens: 7 } },
        { type: "stop", stopReason: "end_turn" },
      ])
    );
    const events = await drain(runClaudeAgent({ app: new App(), apiKey: "k", model: "m", systemPrompt: "s", userMessage: "u", allowedTools: null }));
    expect(events[events.length - 1]).toMatchObject({ type: "done", totalTokens: 5_000_007 });
    spy.mockRestore();
  });
});
