// Recorded real CLI transcripts (A11), replayed through the output parsers.
// How they were recorded and how to re-record: fixtures/cli/README.md.
// Each fixture is fed whole, in 13-character chunks and one character at a time: the
// reply text, run info, activity and error code must not depend on chunking.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  createClaudeStreamJsonParser,
  createCodexJsonParser,
  describeCliError,
  type CliActivity,
  type CliErrorCode,
  type CliKind,
  type CliRunInfo,
  type OutputParser,
} from "../../providers/cli";
import type { UsageInfo } from "../../providers/provider-interface";

const DIR = path.join(__dirname, "fixtures", "cli");
const read = (name: string): string => fs.readFileSync(path.join(DIR, name), "utf8");

interface Replay {
  text: string;
  parser: OutputParser;
  activity: Omit<CliActivity, "time">[];
}

function replay(kind: CliKind, raw: string, chunk: number): Replay {
  const parser = kind === "claude-cli" ? createClaudeStreamJsonParser() : createCodexJsonParser();
  const out: string[] = [];
  const activity: Omit<CliActivity, "time">[] = [];
  const step = chunk > 0 ? chunk : raw.length || 1;
  for (let i = 0; i < raw.length; i += step) {
    out.push(...parser.push(raw.slice(i, i + step)));
    for (const { time, ...a } of parser.drainActivity()) { expect(time).toBeGreaterThan(0); activity.push(a); }
  }
  out.push(...parser.flush());
  for (const { time, ...a } of parser.drainActivity()) { expect(time).toBeGreaterThan(0); activity.push(a); }
  return { text: out.join(""), parser, activity };
}

interface Expectation {
  file: string;
  kind: CliKind;
  text: string;
  runInfo: Partial<CliRunInfo>;
  activity: Omit<CliActivity, "time">[];
  errorCode?: CliErrorCode;
  fatal?: string | RegExp;
  usage?: UsageInfo;
  /** Substring of describeCliError's text for this failure. */
  message?: string;
}

const CLAUDE_SUBSCRIPTION = {
  kind: "claude-cli" as const,
  version: "2.1.329",
  model: "claude-haiku-5-5",
  capabilities: ["Glob", "Grep", "Read"],
  apiKeySource: "none",
  billing: "subscription" as const,
  rateLimit: { status: "allowed", resetsAt: 1795248000000, utilization: 0.03, type: "seven_day" },
};

const CASES: Expectation[] = [
  {
    file: "claude-2.1.329-plain.jsonl",
    kind: "claude-cli",
    text: "Hello from the fixture.",
    runInfo: { ...CLAUDE_SUBSCRIPTION, sessionId: "ea6e2840-103b-4548-aaca-3e9cd94bc647" },
    activity: [],
    usage: { inputTokens: 2, outputTokens: 11, cacheReadTokens: 3223, cacheWriteTokens: 9271 },
  },
  {
    // Init lists 18 tools beyond Read/Grep/Glob (old flags): parses fine; the run refuses it (cli-followups.test.ts).
    file: "claude-2.1.322-unrestricted-tools.jsonl",
    kind: "claude-cli",
    text: "Hello from the fixture.",
    runInfo: {
      kind: "claude-cli", version: "2.1.322", model: "claude-haiku-5-5", apiKeySource: "none", billing: "subscription",
      sessionId: "0e3b1f64-5d1a-4c2e-9a77-2f1d6b8c4a10",
      capabilities: ["Task", "CronCreate", "CronDelete", "CronList", "DesignSync", "EnterWorktree", "ExitWorktree", "Glob", "Grep", "ListAgents", "LSP", "PushNotification", "Read", "RemoteTrigger", "ReportFindings", "ScheduleWakeup", "SendMessage", "Skill", "TaskStop", "ToolSearch", "Workflow"],
    },
    activity: [],
  },
  {
    file: "claude-2.1.329-read.jsonl",
    kind: "claude-cli",
    text: "The plan says to ship the parser fixtures on Friday.",
    runInfo: { ...CLAUDE_SUBSCRIPTION, sessionId: "1b96cb53-a8fc-40e0-af95-6d1154ce8294" },
    activity: [{ type: "tool", label: "Read", detail: "Notes/plan.md" }],
  },
  {
    file: "claude-2.1.329-denied.jsonl",
    kind: "claude-cli",
    text: "I can't read Private/diary.md because the permission settings deny access to that directory.",
    runInfo: { ...CLAUDE_SUBSCRIPTION, sessionId: "516ad9fd-c312-4b07-a70e-691c6630b165" },
    activity: [
      { type: "thinking", label: "Thinking" },
      { type: "tool", label: "Read", detail: "Private/diary.md" },
      { type: "denied", label: "Read", detail: "Private/diary.md" },
    ],
  },
  {
    // Fake ANTHROPIC_API_KEY in the environment: the billing-key trap (A2).
    file: "claude-2.1.329-auth-failed.jsonl",
    kind: "claude-cli",
    text: "",
    runInfo: {
      kind: "claude-cli", version: "2.1.329", model: "claude-haiku-5-5", capabilities: ["Glob", "Grep", "Read"],
      apiKeySource: "ANTHROPIC_API_KEY", billing: "api-key", sessionId: "3525d1a9-0d7b-473f-ac27-7fe2247ed432",
    },
    activity: [],
    errorCode: "auth_failed",
    fatal: "Invalid API key · Fix external API key",
    message: "An ANTHROPIC_API_KEY in Obsidian's environment is being used instead of your CLI login",
  },
  {
    file: "claude-2.1.329-session-missing.jsonl",
    kind: "claude-cli",
    text: "",
    runInfo: {},
    activity: [],
    errorCode: "session_missing",
    fatal: /No conversation found with session ID/,
    message: "could not find the earlier conversation",
  },
  {
    file: "codex-0.169.0-read.jsonl",
    kind: "codex-cli",
    text: "I’ll read that note without modifying anything.\n\nThe plan is to ship the parser fixtures on Friday.",
    runInfo: { kind: "codex-cli", sessionId: "01a1fa5f-22d7-79b2-bef8-75b63389a12d" },
    activity: [{ type: "command", label: "Command", detail: "cat Notes/plan.md" }],
    usage: { inputTokens: 38981, outputTokens: 125, cacheReadTokens: 19200 },
  },
  {
    file: "codex-0.169.0-model-not-found.jsonl",
    kind: "codex-cli",
    text: "",
    runInfo: { kind: "codex-cli", sessionId: "01a1fa5f-b936-7231-8e5c-5e777f124444" },
    activity: [],
    errorCode: "model_not_found",
    fatal: "The 'no-such-model-xyz' model is not supported when using Codex with a ChatGPT account.",
    message: "does not recognise the selected model",
  },
];

describe("recorded CLI transcripts", () => {
  it("every fixture file has a test case", () => {
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".jsonl")).sort();
    expect(files).toEqual(CASES.map((c) => c.file).sort());
  });

  for (const c of CASES) {
    describe(c.file, () => {
      const raw = read(c.file);

      it("gives the same result however the output is chunked", () => {
        const whole = replay(c.kind, raw, 0);
        for (const size of [13, 1]) {
          const r = replay(c.kind, raw, size);
          expect(r.text).toBe(whole.text);
          expect(r.activity).toEqual(whole.activity);
          expect(r.parser.runInfo()).toEqual(whole.parser.runInfo());
          expect(r.parser.errorCode()).toBe(whole.parser.errorCode());
        }
      });

      it("yields the recorded reply, run info, activity and error code", () => {
        const { text, parser, activity } = replay(c.kind, raw, 0);
        expect(text).toBe(c.text);
        expect(parser.runInfo()).toEqual(c.runInfo);
        expect(activity).toEqual(c.activity);
        expect(parser.errorCode()).toBe(c.errorCode);
        if (c.fatal === undefined) expect(parser.fatalError()).toBeUndefined();
        else if (typeof c.fatal === "string") expect(parser.fatalError()).toBe(c.fatal);
        else expect(parser.fatalError()).toMatch(c.fatal);
        if (c.usage) expect(parser.usage()).toEqual(c.usage);
        if (!c.errorCode) expect(parser.stopReason() ?? "complete").toBe("complete");
      });

      if (c.errorCode && c.message) {
        const code = c.errorCode;
        const message = c.message;
        it("explains the failure in plain language", () => {
          const { parser } = replay(c.kind, raw, 0);
          const text = describeCliError(code, c.kind, { apiKeySource: parser.runInfo().apiKeySource, rawMessage: parser.fatalError() });
          expect(text).toContain(message);
          expect(text).not.toMatch(/sk-ant-/);
        });
      }
    });
  }

  it("no fixture leaks local paths, account details or request ids", () => {
    const recorded = fs.readdirSync(DIR).filter((f) => f.endsWith(".jsonl") || f.endsWith(".txt"));
    expect(recorded.length).toBeGreaterThan(0);
    for (const f of recorded) {
      const body = read(f);
      expect(body, f).not.toMatch(/\/Users\/|\/home\/(?!user)|\/private\/tmp|C:\\\\Users/);
      expect(body, f).not.toMatch(/"(email|orgId|orgName|organization_uuid|account_uuid|request_id)"/);
      expect(body, f).not.toMatch(/req_[A-Za-z0-9]{10,}/);
      expect(body, f).not.toMatch(/"(slash_commands|skills|plugins|agents|memory_paths)"/);
      expect(body, f).not.toMatch(/sk-ant-api03-[A-Za-z0-9]/);
    }
  });
});
