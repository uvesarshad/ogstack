import { describe, it, expect } from "vitest";
import { createClaudeStreamJsonParser, createCodexJsonParser } from "../../providers/cli";

const j = (o: unknown): string => JSON.stringify(o) + "\n";

// ---------------------------------------------------------------------------
// Claude stream-json fallbacks
// ---------------------------------------------------------------------------

describe("Claude stream-json parser", () => {
  it("falls back to whole assistant messages, then to the result text, then to plain text lines", async () => {
    const a = createClaudeStreamJsonParser();
    const out1 = [
      ...a.push(j({ type: "assistant", message: { content: [{ type: "text", text: "one" }, { type: "tool_use", name: "Read" }] } })),
      ...a.push(j({ type: "assistant", message: { content: [{ type: "text", text: "two" }] } })),
      ...a.flush(),
    ];
    expect(out1.join("")).toBe("one\n\ntwo");

    const b = createClaudeStreamJsonParser();
    expect([...b.push(j({ type: "result", subtype: "success", result: "final" })), ...b.flush()].join("")).toBe("final");

    const c = createClaudeStreamJsonParser();
    expect([...c.push("plain text reply\nsecond line"), ...c.flush()].join("")).toBe("plain text reply\nsecond line\n");
  });
});

// ---------------------------------------------------------------------------
// Codex JSONL (A59)
// ---------------------------------------------------------------------------

describe("Codex JSON events", () => {
  const parse = (lines: string[]): { text: string; parser: ReturnType<typeof createCodexJsonParser> } => {
    const parser = createCodexJsonParser();
    const out: string[] = [];
    for (const l of lines) out.push(...parser.push(l));
    out.push(...parser.flush());
    return { text: out.join(""), parser };
  };

  it("keeps every agent_message when no deltas arrive, skipping reasoning and tool items", () => {
    const { text } = parse([
      "Reading prompt from stdin...\n",
      j({ type: "thread.started", thread_id: "t" }),
      j({ type: "turn.started" }),
      j({ type: "item.completed", item: { id: "item_0", type: "reasoning", text: "thinking hard" } }),
      j({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: "First part." } }),
      j({ type: "item.started", item: { id: "item_2", type: "command_execution", command: "cat note.md" } }),
      j({ type: "item.completed", item: { id: "item_2", type: "command_execution", aggregated_output: "secret" } }),
      j({ type: "item.completed", item: { id: "item_3", type: "agent_message", text: "Second part." } }),
      j({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20 } }),
    ]);
    expect(text).toBe("First part.\n\nSecond part.");
  });

  it("streams deltas without duplicating the completed item", () => {
    const { text } = parse([
      j({ type: "item.delta", item: { id: "item_1", type: "agent_message", delta: "Hel" } }),
      j({ type: "item.delta", item: { id: "item_1", type: "agent_message", delta: "lo" } }),
      j({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: "Hello" } }),
      j({ type: "item.completed", item: { id: "item_2", type: "agent_message", text: "Bye" } }),
    ]);
    expect(text).toBe("Hello\n\nBye");
  });

  it("tolerates unknown event types and falls back to the final message instead of empty output", () => {
    const { text } = parse([
      j({ type: "session.configured", model: "gpt-9" }),
      j({ type: "item.finalized", item: { id: "x", type: "assistant_reply_message", text: "From a future schema" } }),
      j({ type: "turn.done" }),
    ]);
    expect(text).toBe("From a future schema");
  });

  it("never emits unknown event payloads when a real message exists", () => {
    const { text } = parse([
      j({ type: "item.finalized", item: { id: "x", type: "weird_message", text: "ignored" } }),
      j({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: "Real" } }),
      "not json at all\n",
      "{broken json\n",
    ]);
    expect(text).toBe("Real");
  });

  it("supports the legacy msg schema (deltas + full message, task_complete fallback)", () => {
    expect(parse([
      j({ id: "0", msg: { type: "agent_message_delta", delta: "Hi " } }),
      j({ id: "0", msg: { type: "agent_message_delta", delta: "there" } }),
      j({ id: "0", msg: { type: "agent_message", message: "Hi there" } }),
    ]).text).toBe("Hi there");
    expect(parse([j({ id: "0", msg: { type: "task_complete", last_agent_message: "Done." } })]).text).toBe("Done.");
  });

  it("records usage, fatal turn failures and non-fatal errors", () => {
    const ok = parse([
      j({ type: "item.completed", item: { id: "i", type: "agent_message", text: "x" } }),
      j({ type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20 } }),
    ]).parser;
    expect(ok.usage()).toEqual({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 40 });
    const bad = parse([
      j({ type: "error", message: "Reconnecting... 1/5" }),
      j({ type: "turn.failed", error: { message: "stream disconnected" } }),
    ]).parser;
    expect(bad.fatalError()).toBe("stream disconnected");
    expect(bad.diagnostics()).toEqual(["Reconnecting... 1/5"]);
  });

});
