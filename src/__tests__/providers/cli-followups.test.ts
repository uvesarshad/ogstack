// CLI follow-ups found during live testing (audit A18, A2, A13, A14):
// Gemini structured-output detection, the tool-list safety check, and
// `system/permission_denied` activity. Codex billing-key detection lives in
// cli-status.test.ts. Child processes and files are faked.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "events";
import fs from "node:fs";
import path from "node:path";
import {
  CliError,
  CliProvider,
  buildArgs,
  createClaudeStreamJsonParser,
  createOutputParser,
  describeCliError,
  type ChildProcessModule,
  type CliActivity,
  type CliKind,
  type CliProviderOptions,
  type CliRunInfo,
  type CliRunOptions,
  type OutputParser,
} from "../../providers/cli";
import { clearGeminiProbeCache } from "../../providers/cli/binary";
import type { RunFilesDeps } from "../../providers/cli/run-files";
import type { LLMRequest, StopInfo, UsageInfo } from "../../providers/provider-interface";

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

function memoryFileDeps(): RunFilesDeps {
  const files = new Map<string, string>();
  let n = 0;
  return {
    tmpdir: () => "/tmp",
    join: (...parts: string[]) => parts.join("/").replace(/\/+/g, "/"),
    fs: {
      mkdtempSync: (prefix: string) => `${prefix}${++n}`,
      writeFileSync: (file: string, data: string) => { files.set(file, data); },
      rmSync: (dir: string) => { for (const k of [...files.keys()]) if (k.startsWith(dir + "/")) files.delete(k); },
      existsSync: (p: string) => files.has(p),
    },
  };
}

class FakeStdin extends EventEmitter {
  written = "";
  write(d: string): boolean { this.written += d; return true; }
  end(): void { /* nothing */ }
}

class FakeProc extends EventEmitter {
  pid = 4242;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin = new FakeStdin();
  kill(): boolean { return true; }
  out(s: string): void { this.stdout.emit("data", Buffer.from(s, "utf8")); }
  close(code: number | null = 0): void { this.emit("exit", code, null); this.emit("close", code, null); }
}

interface Call { cmd: string; args: string[]; opts: Record<string, unknown> }
type HelpReply = { stdout?: string; stderr?: string; code?: number } | "error";

interface Harness {
  provider: CliProvider;
  calls: Call[];
  /** Calls that are the `--help` probe. */
  helpCalls: Call[];
  /** The real run's processes (the probe's are not listed). */
  mains: FakeProc[];
  mainCalls: Call[];
  processKill: ReturnType<typeof vi.fn>;
}

function setup(
  kind: CliKind,
  over: Partial<CliProviderOptions> & { help?: HelpReply; run?: Partial<CliRunOptions>; binary?: string } = {}
): Harness {
  const calls: Call[] = [];
  const helpCalls: Call[] = [];
  const mainCalls: Call[] = [];
  const mains: FakeProc[] = [];
  const childProcess: ChildProcessModule = {
    spawn: (cmd, args, opts) => {
      const call = { cmd, args, opts: opts ?? {} };
      calls.push(call);
      const p = new FakeProc();
      if (args.join(" ").includes("--help")) {
        helpCalls.push(call);
        const reply = over.help ?? { stdout: "Options:\n  --model\n" };
        setTimeout(() => {
          if (reply === "error") { p.emit("error", new Error("spawn failed")); return; }
          if (reply.stdout) p.stdout.emit("data", Buffer.from(reply.stdout));
          if (reply.stderr) p.stderr.emit("data", Buffer.from(reply.stderr));
          p.emit("close", reply.code ?? 0, null);
        }, 0);
        return p;
      }
      mainCalls.push(call);
      mains.push(p);
      return p;
    },
  };
  const processKill = vi.fn();
  const { help: _h, run: runOpts, binary, ...opts } = over;
  void _h;
  const bin = binary ?? `/usr/local/bin/${kind}-test`;
  const provider = new CliProvider(kind, "", "", "/vault", runOpts ?? {}, {
    childProcess,
    platform: "darwin",
    env: { PATH: "/usr/bin", HOME: "/Users/me", GEMINI_API_KEY: "g-secret", ANTHROPIC_API_KEY: "sk-ant-secret", GITHUB_TOKEN: "ghp_x" },
    resolveBinary: () => bin,
    binaryExists: () => true,
    processKill,
    fileDeps: memoryFileDeps(),
    randomUUID: () => "11111111-2222-4333-8444-555555555555",
    ...opts,
  });
  return { provider, calls, helpCalls, mains, mainCalls, processKill };
}

async function drain(gen: AsyncGenerator<string, void, unknown>): Promise<{ chunks: string[]; error?: unknown }> {
  const chunks: string[] = [];
  try {
    for await (const c of gen) chunks.push(c);
    return { chunks };
  } catch (error) {
    return { chunks, error };
  }
}

function req(extra: Partial<LLMRequest> = {}) {
  const stops: StopInfo[] = [];
  const infos: CliRunInfo[] = [];
  const usages: UsageInfo[] = [];
  const activity: CliActivity[] = [];
  const r: LLMRequest = {
    systemPrompt: "sys",
    userMessage: "hi",
    onStop: (s) => stops.push(s),
    onRunInfo: (i) => infos.push(i),
    onUsage: (u) => usages.push(u),
    onActivity: (a) => activity.push(a),
    ...extra,
  };
  return Object.assign(r, { stops, infos, usages, activity });
}

const j = (o: unknown): string => JSON.stringify(o) + "\n";
const until = (cond: () => boolean): Promise<void> => vi.waitFor(() => { if (!cond()) throw new Error("not yet"); });

const STREAM_JSON_HELP = "Options:\n  --output-format  The format of the CLI output  [choices: \"text\", \"json\", \"stream-json\"]\n  --approval-mode\n";

beforeEach(() => clearGeminiProbeCache());

// ---------------------------------------------------------------------------
// Gemini structured output (A18)
// ---------------------------------------------------------------------------

describe("Gemini CLI: structured output detected at run time", () => {
  it("adds --output-format stream-json and parses JSON events when --help lists it", async () => {
    const h = setup("gemini-cli", { help: { stdout: STREAM_JSON_HELP }, binary: "/opt/gemini-a" });
    const r = req();
    const p = drain(h.provider.stream(r));
    await until(() => h.mains.length === 1);

    expect(h.helpCalls).toHaveLength(1);
    expect(h.helpCalls[0].cmd).toBe("/opt/gemini-a");
    expect(h.helpCalls[0].args).toEqual(["--help"]);
    const args = h.mainCalls[0].args;
    expect(args[args.indexOf("--output-format") + 1]).toBe("stream-json");
    expect(args[args.indexOf("--approval-mode") + 1]).toBe("default");

    const m = h.mains[0];
    m.out(j({ type: "init", session_id: "g-1", model: "gemini-2.5-pro" }));
    m.out(j({ type: "message", role: "assistant", content: "Hel", delta: true }));
    m.out(j({ type: "tool_use", tool_name: "read_file", tool_id: "t1", parameters: { absolute_path: "/vault/Notes/a.md" } }));
    m.out(j({ type: "message", role: "assistant", content: "lo", delta: true }));
    m.out(j({ type: "result", status: "success", stats: { input_tokens: 9, output_tokens: 2, cached: 0 } }));
    m.close(0);
    const res = await p;

    expect(res.error).toBeUndefined();
    expect(res.chunks.join("")).toBe("Hel\n\nlo");
    expect(r.infos.some((i) => i.sessionId === "g-1" && i.model === "gemini-2.5-pro")).toBe(true);
    expect(r.activity.map((a) => a.type)).toEqual(["tool"]);
    expect(r.usages[0]).toMatchObject({ inputTokens: 9, outputTokens: 2 });
    expect(r.stops[0].reason).toBe("complete");
  });

  it("stays plain text when --help does not list it", async () => {
    const h = setup("gemini-cli", { help: { stdout: "Options:\n  --model\n  --approval-mode\n" }, binary: "/opt/gemini-b" });
    const r = req();
    const p = drain(h.provider.stream(r));
    await until(() => h.mains.length === 1);

    expect(h.mainCalls[0].args).not.toContain("--output-format");
    h.mains[0].out("plain ");
    h.mains[0].out("reply");
    h.mains[0].close(0);
    const res = await p;
    expect(res.chunks.join("")).toBe("plain reply");
    expect(r.activity).toEqual([]);
  });

  it("probes once per binary path and remembers the answer for the session", async () => {
    const h = setup("gemini-cli", { help: { stdout: STREAM_JSON_HELP }, binary: "/opt/gemini-c" });
    for (let i = 0; i < 2; i++) {
      const p = drain(h.provider.stream(req()));
      await until(() => h.mains.length === i + 1);
      h.mains[i].out(j({ type: "result", status: "success" }));
      h.mains[i].out(j({ type: "message", role: "assistant", content: "x", delta: true }));
      h.mains[i].close(0);
      await p;
    }
    expect(h.helpCalls).toHaveLength(1);
    expect(h.mainCalls).toHaveLength(2);
    for (const c of h.mainCalls) expect(c.args).toContain("stream-json");
  });

  it("probes a different binary path separately", async () => {
    const a = setup("gemini-cli", { help: { stdout: STREAM_JSON_HELP }, binary: "/opt/gemini-d1" });
    const b = setup("gemini-cli", { help: { stdout: "no format flag here\n" }, binary: "/opt/gemini-d2" });
    for (const h of [a, b]) {
      const p = drain(h.provider.stream(req()));
      await until(() => h.mains.length === 1);
      h.mains[0].out("ok");
      h.mains[0].close(0);
      await p;
    }
    expect(a.mainCalls[0].args).toContain("stream-json");
    expect(b.mainCalls[0].args).not.toContain("stream-json");
  });

  it("runs --help shell-less with the scrubbed environment", async () => {
    const h = setup("gemini-cli", { help: { stdout: STREAM_JSON_HELP }, binary: "/opt/gemini-e" });
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    h.mains[0].out("ok");
    h.mains[0].close(0);
    await p;
    const o = h.helpCalls[0].opts;
    expect(o.shell).toBe(false);
    const env = o.env as Record<string, string>;
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.GEMINI_API_KEY).toBeUndefined(); // login-only is the default
    expect(env.PATH).toContain("/usr/bin");
  });

  it("uses the Windows .cmd shim route for the probe", async () => {
    const shim = "C:\\Users\\me\\AppData\\Roaming\\npm\\gemini.cmd";
    const h = setup("gemini-cli", {
      help: { stdout: STREAM_JSON_HELP },
      binary: shim,
      platform: "win32",
      env: { ComSpec: "C:\\Windows\\System32\\cmd.exe", Path: "C:\\Windows" },
    });
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    expect(h.helpCalls[0].cmd).toBe("C:\\Windows\\System32\\cmd.exe");
    expect(h.helpCalls[0].args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(h.helpCalls[0].opts.windowsVerbatimArguments).toBe(true);
    expect(h.helpCalls[0].opts.shell).toBe(false);
    h.mains[0].out("ok");
    h.mains[0].close(0);
    await p;
  });

  it("falls back to plain text when the probe fails, and asks again on the next run", async () => {
    const h = setup("gemini-cli", { help: "error", binary: "/opt/gemini-f" });
    for (let i = 0; i < 2; i++) {
      const p = drain(h.provider.stream(req()));
      await until(() => h.mains.length === i + 1);
      h.mains[i].out("plain");
      h.mains[i].close(0);
      expect((await p).chunks.join("")).toBe("plain");
    }
    expect(h.helpCalls).toHaveLength(2);
    for (const c of h.mainCalls) expect(c.args).not.toContain("--output-format");
  });

  it("an explicit option skips the probe", async () => {
    const h = setup("gemini-cli", { geminiStructuredOutput: true, binary: "/opt/gemini-g" });
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    expect(h.helpCalls).toHaveLength(0);
    expect(h.mainCalls[0].args).toContain("stream-json");
    h.mains[0].out(j({ type: "message", role: "assistant", content: "x", delta: true }));
    h.mains[0].close(0);
    await p;
  });

  it("does not probe Claude Code or Codex", async () => {
    const h = setup("codex-cli", { binary: "/opt/codex-h" });
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    h.mains[0].out(j({ type: "item.completed", item: { id: "i", type: "agent_message", text: "x" } }));
    h.mains[0].close(0);
    await p;
    expect(h.helpCalls).toHaveLength(0);
  });
});

describe("Gemini args and parser selection", () => {
  it("buildArgs adds the output format only when asked", () => {
    expect(buildArgs("gemini-cli", "")).toEqual(["-p", "--approval-mode", "default"]);
    expect(buildArgs("gemini-cli", "m", { geminiStructured: true })).toEqual([
      "-p", "--approval-mode", "default", "--output-format", "stream-json", "--model", "m",
    ]);
  });

  it("createOutputParser picks the stream-json parser only when told the CLI emits it", () => {
    const plain = createOutputParser("gemini-cli");
    expect(plain.push("{\"type\":\"message\"}\n")).toEqual(["{\"type\":\"message\"}\n"]);
    const structured = createOutputParser("gemini-cli", { geminiStructured: true });
    expect(structured.push(j({ type: "message", role: "assistant", content: "hi", delta: true }))).toEqual(["hi"]);
    expect(structured.runInfo()).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Tool-list safety check (A13, fail closed)
// ---------------------------------------------------------------------------

const fixture = (name: string): string => fs.readFileSync(path.join(__dirname, "fixtures", "cli", name), "utf8");
const claudeInit = (tools?: string[]) => j({
  type: "system", subtype: "init", cwd: "/vault", session_id: "s-1", model: "claude-haiku-5-5", apiKeySource: "none",
  claude_code_version: "2.1.329", ...(tools ? { tools } : {}),
});
const claudeText = (text: string): string => j({ type: "assistant", message: { id: "m", model: "claude-haiku-5-5", content: [{ type: "text", text }], stop_reason: "end_turn" } });
const WRITE_POLICY = { allowedFolders: ["Projects"], protectedFolders: [".obsidian"] };

describe("Claude Code: init tool list is checked against the allow-list", () => {
  it("stops the run at once when init lists tools ogstack did not allow (recorded init)", async () => {
    const h = setup("claude-cli");
    const r = req();
    const p = drain(h.provider.stream(r));
    await until(() => h.mains.length === 1);
    h.mains[0].out(fixture("claude-2.1.322-unrestricted-tools.jsonl"));
    const res = await p;

    expect(res.chunks).toEqual([]); // the reply in the same output is never shown
    expect(res.error).toBeInstanceOf(CliError);
    const err = res.error as CliError;
    expect(err.code).toBe("unknown");
    expect(err.body).toContain("ignored ogstack's tool restrictions");
    expect(err.body).toContain("Task");
    expect(err.body).toMatch(/and 13 more/);
    expect(err.body).toMatch(/[Uu]pdate/);
    expect(err.body).toMatch(/report/i);
    expect(r.stops).toHaveLength(1);
    expect(r.stops[0].reason).toBe("error");
    // Killed outright: SIGKILL to the process group, no gentle SIGINT first.
    expect(h.processKill).toHaveBeenCalledWith(-4242, "SIGKILL");
    expect(h.processKill).not.toHaveBeenCalledWith(-4242, "SIGINT");
  });

  it("fails even when a single unexpected tool shows up, and names it", async () => {
    const h = setup("claude-cli");
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    h.mains[0].out(claudeInit(["Read", "Grep", "Glob", "Bash"]) + claudeText("hello"));
    const res = await p;
    expect(res.chunks).toEqual([]);
    expect((res.error as CliError).body).toContain("(Bash)");
    expect(h.processKill).toHaveBeenCalledWith(-4242, "SIGKILL");
  });

  it("catches the init event even when it arrives split across chunks", async () => {
    const h = setup("claude-cli");
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    const line = claudeInit(["Read", "Grep", "Glob", "WebFetch"]);
    h.mains[0].out(line.slice(0, 40));
    h.mains[0].out(line.slice(40));
    const res = await p;
    expect((res.error as CliError).body).toContain("WebFetch");
  });

  it("allows exactly Read, Grep, Glob for a chat run", async () => {
    const h = setup("claude-cli");
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    h.mains[0].out(claudeInit(["Glob", "Grep", "Read"]) + claudeText("fine"));
    h.mains[0].close(0);
    const res = await p;
    expect(res.error).toBeUndefined();
    expect(res.chunks.join("")).toBe("fine");
    expect(h.processKill).not.toHaveBeenCalled();
  });

  it("allows Edit and Write only for an agent run with a write policy", async () => {
    const withPolicy = setup("claude-cli", { run: { purpose: "agent", writePolicy: WRITE_POLICY } });
    const p1 = drain(withPolicy.provider.stream(req()));
    await until(() => withPolicy.mains.length === 1);
    withPolicy.mains[0].out(claudeInit(["Read", "Grep", "Glob", "Edit", "Write"]) + claudeText("done"));
    withPolicy.mains[0].close(0);
    expect((await p1).error).toBeUndefined();

    for (const run of [{ purpose: "agent" as const, writePolicy: null }, { purpose: "chat" as const, writePolicy: WRITE_POLICY }]) {
      const h = setup("claude-cli", { run });
      const p = drain(h.provider.stream(req()));
      await until(() => h.mains.length === 1);
      h.mains[0].out(claudeInit(["Read", "Grep", "Glob", "Edit", "Write"]) + claudeText("done"));
      const res = await p;
      expect((res.error as CliError).body).toContain("Edit, Write");
    }
  });

  it("a side run allows no tools at all", async () => {
    const ok = setup("claude-cli", { run: { purpose: "side" } });
    const p1 = drain(ok.provider.stream(req()));
    await until(() => ok.mains.length === 1);
    ok.mains[0].out(claudeInit([]) + claudeText("pong"));
    ok.mains[0].close(0);
    expect((await p1).error).toBeUndefined();

    const bad = setup("claude-cli", { run: { purpose: "side" } });
    const p2 = drain(bad.provider.stream(req()));
    await until(() => bad.mains.length === 1);
    bad.mains[0].out(claudeInit(["Read"]) + claudeText("pong"));
    expect(((await p2).error as CliError).body).toContain("(Read)");
  });

  it("does not guess when init has no tool list", async () => {
    const h = setup("claude-cli");
    const p = drain(h.provider.stream(req()));
    await until(() => h.mains.length === 1);
    h.mains[0].out(claudeInit() + claudeText("fine"));
    h.mains[0].close(0);
    const res = await p;
    expect(res.error).toBeUndefined();
    expect(res.chunks.join("")).toBe("fine");
  });

  it("describeCliError lists at most five tool names and counts the rest", () => {
    const text = describeCliError("unknown", "claude-cli", { unexpectedTools: ["A", "B", "C", "D", "E", "F", "G"] });
    expect(text).toContain("(A, B, C, D, E and 2 more)");
    expect(text).toContain("ignored ogstack's tool restrictions");
    // Other `unknown` errors are unchanged.
    expect(describeCliError("unknown", "claude-cli", { rawMessage: "boom" })).toContain("The CLI said: \"boom\"");
  });

  it("the parser reports init tools only once seen, as a copy", () => {
    const p = createClaudeStreamJsonParser();
    expect(p.initTools()).toBeUndefined();
    p.push(claudeInit(["Read", "Bash"]));
    const tools = p.initTools();
    expect(tools).toEqual(["Read", "Bash"]);
    tools?.push("X");
    expect(p.initTools()).toEqual(["Read", "Bash"]);
    expect(createClaudeStreamJsonParser().push(claudeInit())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// system/permission_denied events (A14)
// ---------------------------------------------------------------------------

const acts = (parser: OutputParser) => parser.drainActivity().map(({ time, ...rest }) => { expect(typeof time).toBe("number"); return rest; });
const feed = (parser: OutputParser, lines: unknown[]): void => {
  for (const l of lines) parser.push(j(l));
  parser.flush();
};
const initEvt = { type: "system", subtype: "init", cwd: "/vault", session_id: "s-1", tools: ["Glob", "Grep", "Read"], apiKeySource: "none" };
const resultWith = (denials: unknown[]) => ({ type: "result", subtype: "success", is_error: false, result: "ok", permission_denials: denials });

describe("Claude Code: permission_denied events", () => {
  it("shows the denied tool and its path, relative to the vault", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      initEvt,
      { type: "system", subtype: "permission_denied", tool_name: "Write", tool_use_id: "t1", tool_input: { file_path: "/vault/Other/x.md", content: "SECRET NOTE BODY" } },
    ]);
    const rows = acts(p);
    expect(rows).toEqual([{ type: "denied", label: "Write", detail: "Other/x.md" }]);
    expect(JSON.stringify(rows)).not.toContain("SECRET NOTE BODY");
  });

  it("is deduplicated against result.permission_denials by tool_use_id", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      initEvt,
      { type: "system", subtype: "permission_denied", tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/vault/Private/diary.md" } },
      { type: "system", subtype: "permission_denied", tool_name: "Write", tool_use_id: "t2", tool_input: { file_path: "/vault/Projects/evil.js" } },
      resultWith([
        { tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/vault/Private/diary.md" } },
        { tool_name: "Write", tool_use_id: "t2", tool_input: { file_path: "/vault/Projects/evil.js" } },
        { tool_name: "Edit", tool_use_id: "t3", tool_input: { file_path: "/vault/.obsidian/app.json" } },
      ]),
    ]);
    expect(acts(p)).toEqual([
      { type: "denied", label: "Read", detail: "Private/diary.md" },
      { type: "denied", label: "Write", detail: "Projects/evil.js" },
      { type: "denied", label: "Edit", detail: ".obsidian/app.json" },
    ]);
  });

  it("deduplicates by tool and path when an event carries no id", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      initEvt,
      { type: "system", subtype: "permission_denied", tool_name: "Read", tool_input: { file_path: "/vault/Private/diary.md" } },
      resultWith([{ tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/vault/Private/diary.md" } }]),
    ]);
    expect(acts(p)).toEqual([{ type: "denied", label: "Read", detail: "Private/diary.md" }]);
  });

  it("keeps two different denials that share a tool name", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      initEvt,
      { type: "system", subtype: "permission_denied", tool_name: "Read", tool_use_id: "a", tool_input: { file_path: "/vault/Private/a.md" } },
      { type: "system", subtype: "permission_denied", tool_name: "Read", tool_use_id: "b", tool_input: { file_path: "/vault/Private/b.md" } },
    ]);
    expect(acts(p).map((r) => r.detail)).toEqual(["Private/a.md", "Private/b.md"]);
  });

  it("accepts a nested denial or a list of denials, and a bare event", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [
      initEvt,
      { type: "system", subtype: "permission_denied", denial: { tool_name: "Write", tool_use_id: "n1", tool_input: { file_path: "/vault/a.md" } } },
      { type: "system", subtype: "permission_denied", denials: [
        { tool_name: "Edit", tool_use_id: "n2", tool_input: { file_path: "/vault/b.md" } },
        { tool_name: "Edit", tool_use_id: "n3", tool_input: { file_path: "/vault/c.md" } },
      ] },
      { type: "system", subtype: "permission_denied" },
    ]);
    expect(acts(p)).toEqual([
      { type: "denied", label: "Write", detail: "a.md" },
      { type: "denied", label: "Edit", detail: "b.md" },
      { type: "denied", label: "Edit", detail: "c.md" },
      { type: "denied", label: "Tool" },
    ]);
  });

  it("an unrelated system event is still ignored", () => {
    const p = createClaudeStreamJsonParser();
    feed(p, [initEvt, { type: "system", subtype: "status", status: "requesting" }, { type: "system", subtype: "hook_started" }]);
    expect(acts(p)).toEqual([]);
  });

  it("reaches the caller as activity during a real run", async () => {
    const h = setup("claude-cli");
    const r = req();
    const p = drain(h.provider.stream(r));
    await until(() => h.mains.length === 1);
    h.mains[0].out(claudeInit(["Read", "Grep", "Glob"]));
    h.mains[0].out(j({ type: "system", subtype: "permission_denied", tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/vault/Private/diary.md" } }));
    h.mains[0].out(claudeText("I can't."));
    h.mains[0].out(j(resultWith([{ tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/vault/Private/diary.md" } }])));
    h.mains[0].close(0);
    await p;
    expect(r.activity.filter((a) => a.type === "denied").map((a) => ({ label: a.label, detail: a.detail }))).toEqual([
      { label: "Read", detail: "Private/diary.md" },
    ]);
  });
});
