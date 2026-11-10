import { describe, it, expect } from "vitest";
import type { ChatMessage, ChatSession } from "../../chat-store";
import { SCRATCH_NOTE_PATH } from "../../chat-store";
import { isAwaitingAnswer, pendingAsks, stripAsksForStreaming } from "../../chat/asks";
import { formatAnswers } from "../../chat/ask-ui";
import {
  buildCompactionInput,
  compactedMessages,
  splitForCompaction,
  validateSummary,
} from "../../chat/compaction";
import {
  fitHistoryToBudget,
  modelWindowFor,
  normaliseTurnOrder,
  outputReserveFor,
  replayMessages,
  toAgentInput,
  toLLMMessages,
  FALLBACK_WINDOW_TOKENS,
} from "../../chat/history";
import { basePromptFor, mentionText, noteBudgetFor, FREE_CHAT_BASE } from "../../chat/prompt-builder";
import { contextPathFor, mergeMentionedPaths } from "../../chat/session-ops";
import { TurnRegistry } from "../../chat/turn-registry";
import { classifyStream, kickoffFor, resolveTurnMode } from "../../chat/turn-runner";
import { DEFAULT_SETTINGS } from "../../settings";
import { makeSkill } from "./harness";

const msg = (role: "user" | "assistant", content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  role,
  content,
  timestamp: 1,
  ...extra,
});

function session(messages: ChatMessage[], extra: Partial<ChatSession> = {}): ChatSession {
  return { id: "s", noteTitle: "A", notePath: "A.md", createdAt: 1, updatedAt: 1, messages, ...extra };
}

describe("history", () => {
  it("replay drops failed and empty assistant turns and merges the user turns around them", () => {
    const s = session([
      msg("user", "q1"),
      msg("assistant", "", { status: "error", errorText: "boom" }),
      msg("user", "q2"),
      msg("assistant", ""),
      msg("user", "q3"),
    ]);
    const out = replayMessages(s);
    expect(out.map((m) => [m.role, m.content])).toEqual([["user", "q1\n\nq2\n\nq3"]]);
  });

  it("drops a leading assistant turn so history starts with the user", () => {
    expect(normaliseTurnOrder([msg("assistant", "summary"), msg("user", "q")]).map((m) => m.role)).toEqual(["user"]);
  });

  it("fits history to the budget, keeps the last user turn, and marks the cut", () => {
    const big = "x".repeat(4000); // ~1000 tokens
    const list = [msg("user", big), msg("assistant", big), msg("user", big), msg("assistant", big), msg("user", "latest")];
    const fit = fitHistoryToBudget(list, 2100);
    expect(fit.dropped).toBe(2);
    expect(fit.messages[0].role).toBe("user");
    expect(fit.messages[0].content).toMatch(/^\[2 earlier messages were left out/);
    expect(fit.messages[fit.messages.length - 1].content).toBe("latest");
  });

  it("always keeps the final user turn even when it alone is over budget", () => {
    const fit = fitHistoryToBudget([msg("user", "a"), msg("assistant", "b"), msg("user", "y".repeat(10_000))], 10);
    expect(fit.messages).toHaveLength(1);
    expect(fit.dropped).toBe(2);
  });

  it("agent input: last user turn is the kickoff, earlier turns keep their tool calls", () => {
    const calls = [{ id: "t1", name: "read_note", input: { path: "a.md" }, output: "x", isError: false }];
    const { prior, userMessage } = toAgentInput([msg("user", "go"), msg("assistant", "done", { toolCalls: calls }), msg("user", "next")]);
    expect(userMessage).toBe("next");
    expect(prior[1].toolCalls).toEqual(calls);
  });

  it("LLM messages always end with a user turn", () => {
    expect(toLLMMessages([]).map((m) => m.role)).toEqual(["user"]);
    expect(toLLMMessages([msg("user", "q"), msg("assistant", "a")]).slice(-1)[0].role).toBe("user");
  });

  it("model windows have provider defaults and a conservative fallback", () => {
    expect(modelWindowFor("claude")).toBe(200_000);
    expect(modelWindowFor("ollama")).toBe(32_768);
    expect(modelWindowFor("mystery")).toBe(FALLBACK_WINDOW_TOKENS);
    expect(outputReserveFor(32_768, 100_000)).toBe(8192);
    expect(outputReserveFor(200_000, 8192)).toBe(8192);
  });
});

describe("asks", () => {
  it("hides complete and half-written ASK tags while streaming (A16)", () => {
    expect(stripAsksForStreaming("Hi <ASK>q?</ASK> there")).toBe("Hi  there");
    expect(stripAsksForStreaming('Plan: <ASK>{"question": "Wh')).toBe("Plan:");
    expect(stripAsksForStreaming("Plan <AS")).toBe("Plan");
    expect(stripAsksForStreaming("a < b")).toBe("a < b");
  });

  it("waiting-for-answer is derived from the last stored message", () => {
    expect(isAwaitingAnswer(session([msg("user", "q"), msg("assistant", "<ASK>Year?</ASK>")]))).toBe(true);
    expect(isAwaitingAnswer(session([msg("assistant", "<ASK>Year?</ASK>"), msg("user", "2027")]))).toBe(false);
    expect(pendingAsks(msg("assistant", "<ASK>x</ASK>", { status: "error" }))).toEqual([]);
  });

  it("formats answers with a placeholder for blanks", () => {
    expect(formatAnswers([{ question: "Q", type: "text", options: [], allowOther: false }], [""])).toBe("**Q: Q**\nA: (no answer)");
  });
});

describe("compaction helpers (A7)", () => {
  it("needs four messages, and prefers a split that keeps the stored order alternating", () => {
    expect(splitForCompaction([msg("user", "a"), msg("assistant", "b"), msg("user", "c")])).toBeNull();
    const six = [msg("user", "1"), msg("assistant", "2"), msg("user", "3"), msg("assistant", "4"), msg("user", "5"), msg("assistant", "6")];
    const split = splitForCompaction(six)!;
    expect(split.recent.map((m) => m.content)).toEqual(["4", "5", "6"]);
    const out = compactedMessages("summary text", split.recent);
    expect(out.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("refuses empty or too-short summaries", () => {
    expect(validateSummary("   ")).toMatch(/empty/);
    expect(validateSummary("ok")).toMatch(/short/);
    expect(validateSummary("- " + "fact ".repeat(20))).toBeNull();
  });

  it("caps the transcript sent for summarizing", () => {
    const many = Array.from({ length: 40 }, (_, i) => msg(i % 2 ? "assistant" : "user", "z".repeat(5000)));
    const input = buildCompactionInput(many);
    expect(input.length).toBeLessThan(60_000);
    expect(input).toMatch(/earliest turn\(s\) left out/);
  });
});

describe("session helpers", () => {
  it("merges mentions newest first, deduped", () => {
    expect(mergeMentionedPaths(["a.md", "b.md"], ["c.md", "a.md"])).toEqual(["a.md", "c.md", "b.md"]);
  });

  it("context note: bound note, else note path; scratch has none; follow mode uses the active note", () => {
    expect(contextPathFor(session([], { boundNotePath: "X.md" }), "Y.md")).toBe("X.md");
    expect(contextPathFor(session([]), "Y.md")).toBe("A.md");
    expect(contextPathFor(session([], { notePath: SCRATCH_NOTE_PATH }), "Y.md")).toBeNull();
    expect(contextPathFor(session([], { followNote: true }), "Y.md")).toBe("Y.md");
  });

  it("mention text skips paths that break link syntax", () => {
    expect(mentionText(["a.md", "b#c.md", "d.md"])).toBe("[[a.md]] [[d.md]]");
  });
});

describe("prompt pieces", () => {
  it("never uses an empty base prompt", () => {
    expect(basePromptFor(makeSkill({ systemPrompt: "   " }))).toBe(FREE_CHAT_BASE);
    expect(basePromptFor(null)).toBe(FREE_CHAT_BASE);
  });

  it("note budget is the slider (or skill) value, limited only by the model window", () => {
    const st = { ...DEFAULT_SETTINGS, maxTokens: 12_000 };
    expect(noteBudgetFor(null, st, 100_000)).toBe(12_000);
    expect(noteBudgetFor(makeSkill({ maxTokens: 9000 }), st, 100_000)).toBe(9000);
    expect(noteBudgetFor(null, st, 5000)).toBe(5000);
  });
});

describe("turn classification", () => {
  it("maps stop reasons to stored outcomes (A6/A30)", () => {
    expect(classifyStream("hi", { reason: "complete" }).kind).toBe("ok");
    expect(classifyStream("hi", null).kind).toBe("ok");
    expect(classifyStream("", { reason: "complete" }).kind).toBe("failed");
    expect(classifyStream("hi", { reason: "max_tokens" }).kind).toBe("partial");
    expect(classifyStream("hi", { reason: "unknown" }).kind).toBe("partial");
    expect(classifyStream("", { reason: "error", message: "overloaded" }).errorText).toMatch(/overloaded/);
  });

  it("resolves the turn mode from the stored session (A2/A26)", () => {
    const skills = new Map([["dig", makeSkill({ name: "dig", agent: true })], ["plain", makeSkill({ name: "plain" })]]);
    const agent = session([], { agentSkillName: "dig" });
    expect(resolveTurnMode(agent, skills, "claude").mode).toBe("agent-loop");
    expect(resolveTurnMode(agent, skills, "gemini-cli").mode).toBe("cli-agent");
    expect(resolveTurnMode(agent, skills, "claude-cli").mode).toBe("cli-agent");
    for (const p of ["openai", "gemini", "grok", "ollama"]) expect(resolveTurnMode(agent, skills, p).mode).toBe("agent-loop");
    const fb = resolveTurnMode(agent, skills, "codex-cli");
    expect(fb.mode).toBe("agent-fallback");
    expect(fb.warnings[0]).toMatch(/can't run its tools/);
    expect(resolveTurnMode(session([], { skillName: "plain" }), skills, "openai").skill?.name).toBe("plain");
    const gone = resolveTurnMode(session([], { skillName: "gone" }), skills, "openai");
    expect(gone.skill).toBeNull();
    expect(gone.warnings[0]).toMatch(/no longer installed/);
  });

  it("turns a stored /skill message into the agent kickoff", () => {
    const sk = makeSkill({ name: "dig" });
    expect(kickoffFor(sk, "/dig")).toBe("Run skill: /dig");
    expect(kickoffFor(sk, "/dig on pricing")).toBe("Run skill: /dig\n\non pricing");
    expect(kickoffFor(sk, "/digger")).toBe("/digger");
    expect(kickoffFor(sk, "plain follow-up")).toBe("plain follow-up");
  });
});

describe("turn registry (A9 lock)", () => {
  it("one job per session; begin is synchronous; end releases", () => {
    const r = new TurnRegistry();
    const j = r.begin("s", "x")!;
    expect(r.begin("s", "y")).toBeNull();
    expect(r.begin("t", "y")).not.toBeNull();
    r.end(j);
    r.end(j);
    expect(r.isBusy("s")).toBe(false);
  });

  it("stop aborts the job's signal and records the reason", () => {
    const r = new TurnRegistry();
    const j = r.begin("s", "x")!;
    r.stopAll("unload");
    expect(j.signal.aborted).toBe(true);
    expect(j.stopReason).toBe("unload");
  });
});
