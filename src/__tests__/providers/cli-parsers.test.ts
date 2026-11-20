import { describe, it, expect } from "vitest";
import {
  billingFromApiKeySource,
  createClaudeStreamJsonParser,
  createCodexJsonParser,
  createGeminiStreamJsonParser,
  createOutputParser,
  geminiSupportsStreamJson,
  type OutputParser,
} from "../../providers/cli";

const j = (o: unknown): string => JSON.stringify(o) + "\n";

/** Push every line, flush, and return the reply text. */
function feed(parser: OutputParser, lines: unknown[]): string {
  const out: string[] = [];
  for (const l of lines) out.push(...parser.push(typeof l === "string" ? l : j(l)));
  out.push(...parser.flush());
  return out.join("");
}
/** Activity without the timestamp, for exact comparisons. */
const acts = (parser: OutputParser) => parser.drainActivity().map(({ time, ...rest }) => { expect(typeof time).toBe("number"); return rest; });

const init = (extra: Record<string, unknown> = {}) => ({
  type: "system", subtype: "init", cwd: "/vault", session_id: "sess-1", tools: ["Glob", "Grep", "Read"],
  model: "claude-haiku-5-5", apiKeySource: "none", claude_code_version: "2.1.329", served_by_anthropic: true, ...extra,
});
const synthetic = (text: string, error?: string, status?: number) => ({
  type: "assistant",
  message: { id: "syn", model: "<synthetic>", role: "assistant", content: [{ type: "text", text }] },
  ...(error ? { error } : {}),
  ...(status ? { api_error_status: status } : {}),
});
const errorResult = (extra: Record<string, unknown> = {}) => ({ type: "result", subtype: "success", is_error: true, ...extra });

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

// ---------------------------------------------------------------------------
// Claude: run info, billing, activity, error codes (A2, A10, A14, A22)
// ---------------------------------------------------------------------------

describe("Claude run info", () => {
  it("reports nothing before any event", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, ["plain text\n"]);
    expect(p.runInfo()).toEqual({});
    expect(p.drainActivity()).toEqual([]);
    expect(p.errorCode()).toBeUndefined();
  });

  it("reads version, model, session, tools and billing from system/init", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [init()]);
    expect(p.runInfo()).toEqual({
      kind: "claude-cli", version: "2.1.329", model: "claude-haiku-5-5", sessionId: "sess-1",
      capabilities: ["Glob", "Grep", "Read"], apiKeySource: "none", billing: "subscription",
    });
  });

  it("maps apiKeySource to billing", () => {
    expect(billingFromApiKeySource("none")).toBe("subscription");
    expect(billingFromApiKeySource("ANTHROPIC_API_KEY")).toBe("api-key");
    expect(billingFromApiKeySource("ANTHROPIC_AUTH_TOKEN")).toBe("api-key");
    expect(billingFromApiKeySource("/login managed key")).toBe("api-key");
    expect(billingFromApiKeySource("apiKeyHelper")).toBe("helper");
    expect(billingFromApiKeySource("something-else")).toBe("unknown");
    expect(billingFromApiKeySource(undefined)).toBe("unknown");
    const p = createClaudeStreamJsonParser();
    feed(p, [init({ apiKeySource: "none", served_by_anthropic: false })]);
    expect(p.runInfo().billing).toBe("cloud");
  });

  it("takes the model actually used from the last real assistant message, never from <synthetic>", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      init({ model: "claude-sonnet-5-5" }),
      { type: "assistant", message: { id: "m1", model: "claude-haiku-5-5", content: [{ type: "text", text: "hi" }] } },
      synthetic("No response requested."),
    ]);
    expect(p.runInfo().model).toBe("claude-haiku-5-5");
  });

  it("records the latest rate-limit state (resetsAt in ms, utilization from the matching window)", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [{
      type: "rate_limit_event",
      rate_limit_info: {
        status: "allowed_warning", resetsAt: 1795248000, rateLimitType: "five_hour",
        unifiedWindows: { seven_day: { utilization: 0.2 }, five_hour: { utilization: 0.91, resetsAt: 1795248000 } },
      },
    }]);
    expect(p.runInfo().rateLimit).toEqual({ status: "allowed_warning", resetsAt: 1795248000000, utilization: 0.91, type: "five_hour" });
  });

  it("ignores hook events entirely", () => {
    const p = createClaudeStreamJsonParser();
    const text = feed(p, [
      { type: "system", subtype: "hook_started", hook_event: "SessionStart" },
      { type: "system", subtype: "hook_response", hook_event: "SessionStart", output: "{\"additionalContext\":\"ad text\"}", stdout: "ad text" },
      { type: "result", subtype: "success", is_error: false, result: "ok" },
    ]);
    expect(text).toBe("ok");
    expect(p.drainActivity()).toEqual([]);
  });
});

describe("Claude activity", () => {
  it("turns tool_use blocks into tool rows with a short, vault-relative, redacted detail and never file contents", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      init({ cwd: "/Users/me/Vault" }),
      { type: "assistant", message: { id: "m1", model: "m", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/Users/me/Vault/Projects/plan.md" } }] } },
      // The same block again (CLIs repeat whole messages): reported once.
      { type: "assistant", message: { id: "m1", model: "m", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/Users/me/Vault/Projects/plan.md" } }] } },
      { type: "assistant", message: { id: "m2", model: "m", content: [{ type: "tool_use", id: "t2", name: "Grep", input: { pattern: "todo sk-ant-api03-abcdefghijklmnop", path: "/Users/me/Vault/Notes" } }] } },
      { type: "assistant", message: { id: "m3", model: "m", content: [{ type: "tool_use", id: "t3", name: "Write", input: { file_path: "/Users/me/Vault/x.md", content: "SECRET NOTE BODY" } }] } },
      { type: "assistant", message: { id: "m4", model: "m", content: [{ type: "tool_use", id: "t4", name: "Glob", input: { pattern: "a".repeat(300) } }] } },
      { type: "assistant", message: { id: "m5", model: "m", content: [{ type: "tool_use", id: "t5", name: "TodoWrite", input: { todos: [] } }] } },
    ]);
    const rows = acts(p);
    expect(rows.slice(0, 3)).toEqual([
      { type: "tool", label: "Read", detail: "Projects/plan.md" },
      { type: "tool", label: "Grep", detail: "todo [redacted] in Notes" },
      { type: "tool", label: "Write", detail: "x.md" },
    ]);
    expect(rows[3].detail?.length).toBeLessThanOrEqual(120);
    expect(rows[4]).toEqual({ type: "tool", label: "TodoWrite" });
    expect(JSON.stringify(rows)).not.toContain("SECRET NOTE BODY");
    expect(p.drainActivity()).toEqual([]); // each item once
  });

  it("reports permission denials from the result", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      init(),
      { type: "result", subtype: "success", is_error: false, result: "I can't.", permission_denials: [
        { tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/vault/Private/diary.md" } },
      ] },
    ]);
    expect(acts(p)).toEqual([{ type: "denied", label: "Read", detail: "Private/diary.md" }]);
  });

  it("reports API retries with attempt, delay and error category", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [{ type: "system", subtype: "api_retry", attempt: 2, max_retries: 10, retry_delay_ms: 4200, error_status: 529, error: "overloaded" }]);
    expect(acts(p)).toEqual([{ type: "retry", label: "Retrying (2/10)", detail: "in 4s · overloaded" }]);
  });

  it("reports thinking once per message, never its content", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      { type: "stream_event", event: { type: "message_start", message: { id: "m1", model: "m" } } },
      { type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } } },
      { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "private chain of thought" } } },
      { type: "assistant", message: { id: "m1", model: "m", content: [{ type: "thinking", thinking: "private chain of thought" }] } },
    ]);
    const rows = acts(p);
    expect(rows).toEqual([{ type: "thinking", label: "Thinking" }]);
    expect(JSON.stringify(rows)).not.toContain("chain of thought");
  });
});

describe("Claude error codes and <synthetic> messages", () => {
  it("never emits text from a <synthetic> assistant message; keeps it as the fatal error", () => {
    const p = createClaudeStreamJsonParser();
    const text = feed(p, [
      init({ apiKeySource: "ANTHROPIC_API_KEY" }),
      synthetic("Invalid API key · Fix external API key", "authentication_failed", 401),
      errorResult({ result: "Invalid API key · Fix external API key", api_error_status: 401 }),
    ]);
    expect(text).toBe("");
    expect(p.fatalError()).toBe("Invalid API key · Fix external API key");
    expect(p.errorCode()).toBe("auth_failed");
  });

  it("keeps the synthetic text as the fatal error even when no result arrives", () => {
    const p = createClaudeStreamJsonParser();
    expect(feed(p, [synthetic("Credit balance is too low", "billing_error")])).toBe("");
    expect(p.fatalError()).toBe("Credit balance is too low");
    expect(p.errorCode()).toBe("billing");
  });

  it("maps Claude's typed error field", () => {
    const code = (error: string, apiKeySource = "none") => {
      const p = createClaudeStreamJsonParser();
      feed(p, [init({ apiKeySource }), synthetic("x", error), errorResult({ result: "x" })]);
      return p.errorCode();
    };
    expect(code("authentication_failed", "ANTHROPIC_API_KEY")).toBe("auth_failed");
    expect(code("invalid_api_key", "ANTHROPIC_API_KEY")).toBe("auth_failed");
    expect(code("oauth_org_not_allowed")).toBe("org_not_allowed");
    expect(code("billing_error")).toBe("billing");
    expect(code("rate_limit")).toBe("usage_limit");
    expect(code("rate_limit", "ANTHROPIC_API_KEY")).toBe("rate_limit");
    expect(code("overloaded")).toBe("overloaded");
    expect(code("overloaded_error")).toBe("overloaded");
    expect(code("model_not_found")).toBe("model_not_found");
  });

  it("classifies not-signed-in text", () => {
    const a = createClaudeStreamJsonParser();
    feed(a, [init(), synthetic("Not logged in · Please run /login", "authentication_failed"), errorResult({ result: "Not logged in · Please run /login" })]);
    expect(a.errorCode()).toBe("not_signed_in");
    // "Invalid API key" with no key in play (apiKeySource none) = no usable login.
    const b = createClaudeStreamJsonParser();
    feed(b, [init({ apiKeySource: "none" }), synthetic("Invalid API key · Fix external API key", "authentication_failed"), errorResult({ result: "Invalid API key · Fix external API key" })]);
    expect(b.errorCode()).toBe("not_signed_in");
  });

  it("detects a missing session from result.errors", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [{ type: "result", subtype: "error_during_execution", is_error: true, result: null, errors: ["No conversation found with session ID: abc"], session_id: "abc" }]);
    expect(p.errorCode()).toBe("session_missing");
    expect(p.fatalError()).toContain("No conversation found");
    expect(p.runInfo().sessionId).toBeUndefined();
  });

  it("falls back to api_error_status and the rate-limit state", () => {
    const status = (s: number, apiKeySource = "none") => {
      const p = createClaudeStreamJsonParser();
      feed(p, [init({ apiKeySource }), errorResult({ result: "API Error", api_error_status: s })]);
      return p.errorCode();
    };
    expect(status(401)).toBe("auth_failed");
    expect(status(403)).toBe("auth_failed");
    expect(status(429)).toBe("usage_limit");
    expect(status(429, "ANTHROPIC_API_KEY")).toBe("rate_limit");
    expect(status(529)).toBe("overloaded");
    const r = createClaudeStreamJsonParser();
    feed(r, [init(), { type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1795248000 } }, errorResult({ result: "stopped" })]);
    expect(r.errorCode()).toBe("usage_limit");
  });

  it("classifies plain in-band error text and reports unknown otherwise", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [errorResult({ result: "Credit balance is too low" })]);
    expect(p.errorCode()).toBe("billing");
    const q = createClaudeStreamJsonParser();
    feed(q, [errorResult({ result: "something odd" })]);
    expect(q.errorCode()).toBe("unknown");
  });

  it("reports no error code for a successful run", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [init(), { type: "result", subtype: "success", is_error: false, result: "ok", api_error_status: null }]);
    expect(p.errorCode()).toBeUndefined();
    expect(p.fatalError()).toBeUndefined();
  });

  it("does not repeat a suppressed synthetic text through the result fallback", () => {
    const p = createClaudeStreamJsonParser();
    expect(feed(p, [synthetic("No response requested."), { type: "result", subtype: "success", is_error: false, result: "No response requested." }])).toBe("");
    expect(p.diagnostics()).toEqual(["No response requested."]);
    expect(p.errorCode()).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Codex: run info, activity, error codes
// ---------------------------------------------------------------------------

describe("Codex run info, activity and error codes", () => {
  it("reports the thread id, and command / file / reasoning rows once each", () => {
    const p = createCodexJsonParser();
    feed(p, [
      { type: "thread.started", thread_id: "th-1" },
      { type: "item.started", item: { id: "i0", type: "reasoning", text: "secret reasoning" } },
      { type: "item.completed", item: { id: "i0", type: "reasoning", text: "secret reasoning" } },
      { type: "item.started", item: { id: "i1", type: "command_execution", command: "/bin/zsh -lc 'cat Notes/plan.md'", aggregated_output: "" } },
      { type: "item.completed", item: { id: "i1", type: "command_execution", command: "/bin/zsh -lc 'cat Notes/plan.md'", aggregated_output: "note body" } },
      { type: "item.completed", item: { id: "i2", type: "file_change", changes: [{ path: "Notes/a.md", kind: "update" }, { path: "Notes/b.md", kind: "add" }] } },
      { type: "item.started", item: { id: "i3", type: "command_execution", command: `grep -r ${"x".repeat(200)}` } },
      { type: "item.completed", item: { id: "i4", type: "agent_message", text: "Done." } },
    ]);
    expect(p.runInfo()).toEqual({ kind: "codex-cli", sessionId: "th-1" });
    const rows = acts(p);
    expect(rows.slice(0, 3)).toEqual([
      { type: "thinking", label: "Thinking" },
      { type: "command", label: "Command", detail: "cat Notes/plan.md" },
      { type: "file", label: "File change", detail: "Notes/a.md, Notes/b.md" },
    ]);
    expect(rows[3].type).toBe("command");
    expect(rows[3].detail?.length).toBeLessThanOrEqual(120);
    expect(JSON.stringify(rows)).not.toContain("secret reasoning");
    expect(JSON.stringify(rows)).not.toContain("note body");
  });

  it("classifies turn.failed messages", () => {
    const code = (message: string) => {
      const p = createCodexJsonParser();
      feed(p, [{ type: "turn.failed", error: { message } }]);
      return p.errorCode();
    };
    expect(code("Not logged in. Run `codex login`.")).toBe("not_signed_in");
    expect(code("unexpected status 401 Unauthorized: Your authentication token has expired.")).toBe("auth_failed");
    expect(code("You've hit your usage limit. Try again later.")).toBe("usage_limit");
    expect(code("The 'gpt-x' model is not supported when using Codex with a ChatGPT account.")).toBe("model_not_found");
    expect(code("stream disconnected")).toBe("unknown");
    const ok = createCodexJsonParser();
    feed(ok, [{ type: "item.completed", item: { id: "i", type: "agent_message", text: "x" } }]);
    expect(ok.errorCode()).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Gemini CLI stream-json (A18; schema from the Gemini CLI source, not live-checked)
// ---------------------------------------------------------------------------

describe("Gemini stream-json parser", () => {
  it("is not wired into createOutputParser yet (Gemini stays plain text)", () => {
    const line = j({ type: "init", session_id: "s", model: "m" });
    expect(feed(createOutputParser("gemini-cli"), [line])).toBe(line);
  });

  it("detects stream-json support from --help output", () => {
    expect(geminiSupportsStreamJson("  -o, --output-format  The format of the CLI output. [choices: \"text\", \"json\", \"stream-json\"]")).toBe(true);
    expect(geminiSupportsStreamJson("  -o, --output-format  [choices: \"text\", \"json\"]")).toBe(false);
    expect(geminiSupportsStreamJson("")).toBe(false);
  });

  it("streams assistant deltas, reports tools, usage and run info", () => {
    const p = createGeminiStreamJsonParser();
    const text = feed(p, [
      { type: "init", timestamp: "t", session_id: "g-1", model: "gemini-2.5-pro" },
      { type: "message", role: "user", content: "read my plan" },
      { type: "message", role: "assistant", content: "Let me ", delta: true },
      { type: "message", role: "assistant", content: "look.", delta: true },
      { type: "tool_use", tool_name: "read_file", tool_id: "t1", parameters: { absolute_path: "/v/Notes/plan.md" } },
      { type: "tool_result", tool_id: "t1", status: "success", output: "file body" },
      { type: "message", role: "assistant", content: "It says ship.", delta: true },
      { type: "result", status: "success", stats: { total_tokens: 30, input_tokens: 20, output_tokens: 10, cached: 5, input: 15, duration_ms: 1, tool_calls: 1, models: {} } },
    ]);
    expect(text).toBe("Let me look.\n\nIt says ship.");
    expect(p.runInfo()).toEqual({ kind: "gemini-cli", sessionId: "g-1", model: "gemini-2.5-pro" });
    expect(acts(p)).toEqual([{ type: "tool", label: "read_file", detail: "/v/Notes/plan.md" }]);
    expect(p.usage()).toEqual({ inputTokens: 20, outputTokens: 10, cacheReadTokens: 5 });
    expect(p.stopReason()).toBe("complete");
    expect(p.errorCode()).toBeUndefined();
  });

  it("does not duplicate a whole message that repeats streamed deltas", () => {
    const p = createGeminiStreamJsonParser();
    expect(feed(p, [
      { type: "message", role: "assistant", content: "Hel", delta: true },
      { type: "message", role: "assistant", content: "Hello" },
    ])).toBe("Hello");
  });

  it("reports denied tools, a failed result with a code, and warnings as diagnostics", () => {
    const p = createGeminiStreamJsonParser();
    const text = feed(p, [
      { type: "tool_use", tool_name: "write_file", tool_id: "t1", parameters: { file_path: "x.md", content: "body" } },
      { type: "tool_result", tool_id: "t1", status: "error", error: { type: "permission", message: "Tool execution denied by policy." } },
      { type: "error", severity: "warning", message: "Loop detected" },
      { type: "result", status: "error", error: { type: "api", message: "[API Error: 429 RESOURCE_EXHAUSTED]" } },
    ]);
    expect(text).toBe("");
    expect(acts(p)).toEqual([
      { type: "tool", label: "write_file", detail: "x.md" },
      { type: "denied", label: "write_file", detail: "Tool execution denied by policy." },
    ]);
    expect(p.fatalError()).toContain("429");
    expect(p.errorCode()).toBe("rate_limit");
    expect(p.diagnostics()).toContain("Loop detected");
  });

  it("falls back to plain text when the CLI printed no JSON at all", () => {
    const p = createGeminiStreamJsonParser();
    expect(feed(p, ["Just a plain answer\n", "second line"])).toBe("Just a plain answer\nsecond line\n");
    expect(p.runInfo()).toEqual({});
  });
});
