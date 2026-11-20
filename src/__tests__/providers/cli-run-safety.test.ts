import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { EventEmitter } from "events";
import { CliProvider, type CliProviderOptions } from "../../providers/cli/run";
import { CliError } from "../../providers/cli/errors";
import type { ChildProcessModule } from "../../providers/cli/binary";
import type { RunFilesDeps } from "../../providers/cli/run-files";
import type { CliActivity, CliErrorCode, CliKind, CliRunInfo, CliRunOptions } from "../../providers/cli/types";
import type { LLMRequest, StopInfo } from "../../providers/provider-interface";

// CliProvider launch and safety: per-run settings file and its cleanup, stdin
// per session mode, the one-time session fallback, run info / activity
// wiring, error codes, the SIGINT → SIGTERM → SIGKILL stop, and the cap on
// waiting for stdout to close. Child processes and files are faked.

// The real parsers, with run info / activity / error code controllable by the
// test (the wiring must work whatever the parsers report).
const hooks = vi.hoisted(() => ({
  info: null as null | Record<string, unknown>,
  activity: [] as unknown[],
  errorCode: undefined as string | undefined,
  describeCalls: [] as unknown[][],
}));

vi.mock("../../providers/cli/parsers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../providers/cli/parsers")>();
  return {
    ...actual,
    createOutputParser: (kind: CliKind) => {
      const p = actual.createOutputParser(kind);
      return {
        push: (c: string) => p.push(c),
        flush: () => p.flush(),
        fatalError: () => p.fatalError(),
        diagnostics: () => p.diagnostics(),
        usage: () => p.usage(),
        stopReason: () => p.stopReason(),
        runInfo: () => (hooks.info ? { ...hooks.info } : p.runInfo()),
        drainActivity: () => { const a = hooks.activity.splice(0) as CliActivity[]; return [...a, ...p.drainActivity()]; },
        errorCode: () => (hooks.errorCode as CliErrorCode | undefined) ?? p.errorCode(),
        initTools: () => p.initTools(),
      };
    },
  };
});

vi.mock("../../providers/cli/errors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../providers/cli/errors")>();
  return {
    ...actual,
    describeCliError: (...args: Parameters<typeof actual.describeCliError>) => {
      hooks.describeCalls.push(args);
      return actual.describeCliError(...args);
    },
  };
});

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

class FakeStdin extends EventEmitter {
  written = "";
  ended = false;
  write(d: string): boolean { this.written += d; return true; }
  end(): void { this.ended = true; }
}

class FakeProc extends EventEmitter {
  pid = 4242;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin = new FakeStdin();
  kills: (string | undefined)[] = [];
  kill(sig?: string): boolean { this.kills.push(sig); return true; }
  out(s: string): void { this.stdout.emit("data", Buffer.from(s, "utf8")); }
  err(s: string): void { this.stderr.emit("data", Buffer.from(s, "utf8")); }
  close(code: number | null = 0, sig: string | null = null): void { this.emit("exit", code, sig); this.emit("close", code, sig); }
}

interface FileRecord { data: string; mode: number; flag: string }

function memoryFs(existing: string[] = []) {
  const files = new Map<string, FileRecord>();
  const removed: string[] = [];
  const present = new Set(existing);
  let n = 0;
  const deps: RunFilesDeps = {
    tmpdir: () => "/tmp",
    join: (...parts: string[]) => parts.join("/").replace(/\/+/g, "/"),
    fs: {
      mkdtempSync: (prefix: string) => `${prefix}${++n}`,
      writeFileSync: (file, data, o) => { files.set(file, { data, mode: o.mode, flag: o.flag }); },
      rmSync: (dir) => { removed.push(dir); for (const k of [...files.keys()]) if (k.startsWith(dir + "/")) files.delete(k); },
      existsSync: (p: string) => present.has(p),
    },
  };
  return { deps, files, removed };
}

interface SpawnCall { cmd: string; args: string[]; opts: Record<string, unknown>; files: Map<string, FileRecord> }

const NEW_ID = "11111111-2222-4333-8444-555555555555";
const OLD_ID = "6f1c2a9e-3b7d-4e21-9a55-0c4d8e2f1a01";

function setup(kind: CliKind, extra: Partial<CliProviderOptions> & { run?: Partial<CliRunOptions>; existing?: string[]; spawnThrows?: boolean } = {}) {
  const procs: FakeProc[] = [];
  const calls: SpawnCall[] = [];
  const mem = memoryFs(extra.existing);
  const childProcess: ChildProcessModule = {
    spawn: (cmd, args, opts) => {
      if (extra.spawnThrows) throw new Error("spawn EACCES");
      calls.push({ cmd, args, opts: opts ?? {}, files: new Map(mem.files) });
      const p = new FakeProc();
      procs.push(p);
      return p;
    },
  };
  const processKill = vi.fn();
  const { run: runOpts, existing: _e, spawnThrows: _s, ...opts } = extra;
  void _e; void _s;
  const provider = new CliProvider(kind, "", "", "/vault", runOpts ?? {}, {
    childProcess,
    platform: "darwin",
    env: { PATH: "/usr/bin", HOME: "/Users/me", ANTHROPIC_API_KEY: "sk-ant-secret-value", CLAUDE_CODE_OAUTH_TOKEN: "sub" },
    resolveBinary: (n) => `/usr/local/bin/${n}`,
    binaryExists: () => true,
    processKill,
    fileDeps: mem.deps,
    randomUUID: () => NEW_ID,
    geminiStructuredOutput: false, // no `--help` probe here (cli-followups.test.ts covers it)
    ...opts,
  });
  return { provider, procs, calls, processKill, mem, proc: () => procs[0] };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function run(gen: AsyncGenerator<string, void, unknown>): Promise<{ chunks: string[]; error?: unknown }> {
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
  const activity: CliActivity[] = [];
  const r: LLMRequest = {
    systemPrompt: "SYSTEM RULES",
    messages: [
      { role: "user", content: "first" },
      { role: "assistant", content: "reply" },
      { role: "user", content: "second" },
    ],
    onStop: (s) => stops.push(s),
    onRunInfo: (i) => infos.push(i),
    onActivity: (a) => activity.push(a),
    ...extra,
  };
  return { r, stops, infos, activity };
}

const j = (o: unknown): string => JSON.stringify(o) + "\n";
const delta = (text: string): string => j({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const flag = (args: string[], name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

beforeEach(() => {
  hooks.info = null;
  hooks.activity = [];
  hooks.errorCode = undefined;
  hooks.describeCalls = [];
});
afterEach(() => { vi.useRealTimers(); });

// ---------------------------------------------------------------------------
// Settings file and system prompt file
// ---------------------------------------------------------------------------

describe("per-run settings and system prompt files (Claude)", () => {
  it("passes a 0600 settings file with the deny/allow rules and the system prompt in its own file", async () => {
    const policy = { allowedFolders: ["Projects"], protectedFolders: [".obsidian", "_agent", "Private"] };
    const { provider, calls, proc, mem } = setup("claude-cli", { run: { purpose: "agent", writePolicy: policy, readDeny: [".obsidian", "Private"] } });
    const { r } = req();
    const p = run(provider.stream(r));
    await flush();
    const args = calls[0].args;
    const settingsPath = flag(args, "--settings") as string;
    const promptPath = flag(args, "--append-system-prompt-file") as string;
    expect(settingsPath).toBe("/tmp/ogstack-cli-1/settings.json");
    const settings = calls[0].files.get(settingsPath) as FileRecord;
    expect(settings.mode).toBe(0o600);
    expect(settings.flag).toBe("wx");
    expect(JSON.parse(settings.data)).toEqual({
      disableAllHooks: true,
      permissions: {
        deny: [
          "Read(./.obsidian/**)", "Grep(./.obsidian/**)", "Glob(./.obsidian/**)",
          "Read(./Private/**)", "Grep(./Private/**)", "Glob(./Private/**)",
          "Edit(./.obsidian/**)", "Write(./.obsidian/**)", "Edit(./_agent/**)", "Write(./_agent/**)", "Edit(./Private/**)", "Write(./Private/**)",
        ],
        allow: ["Edit(./Projects/**/*.md)", "Write(./Projects/**/*.md)"],
      },
    });
    expect(calls[0].files.get(promptPath)).toEqual({ data: "SYSTEM RULES", mode: 0o600, flag: "wx" });
    // stdin: transcript only, no system block.
    expect(proc().stdin.written).toBe("Human: first\n\nAssistant: reply\n\nHuman: second\n\nAssistant:");
    expect(proc().stdin.written).not.toContain("SYSTEM RULES");
    proc().out(delta("ok"));
    proc().close(0);
    expect((await p).error).toBeUndefined();
    expect(mem.removed).toEqual(["/tmp/ogstack-cli-1"]);
    expect(mem.files.size).toBe(0);
  });

  it("chat runs get no write rules even when a write policy is passed", async () => {
    const { provider, calls, proc } = setup("claude-cli", { run: { purpose: "chat", writePolicy: { allowedFolders: ["/"], protectedFolders: [] } } });
    const p = run(provider.stream(req().r));
    await flush();
    const settings = JSON.parse((calls[0].files.get(flag(calls[0].args, "--settings") as string) as FileRecord).data) as { permissions: { allow: string[] } };
    expect(settings.permissions.allow).toEqual([]);
    proc().out(delta("ok"));
    proc().close(0);
    await p;
  });

  it("removes the temp folder after an error exit", async () => {
    const { provider, proc, mem } = setup("claude-cli");
    const p = run(provider.stream(req().r));
    await flush();
    proc().close(1);
    expect((await p).error).toBeInstanceOf(CliError);
    expect(mem.removed).toEqual(["/tmp/ogstack-cli-1"]);
  });

  it("on abort, removes the temp folder only once the process has exited", async () => {
    const { provider, proc, mem } = setup("claude-cli");
    const controller = new AbortController();
    const p = run(provider.stream(req({ signal: controller.signal }).r));
    await flush();
    controller.abort();
    expect(((await p).error as Error).name).toBe("AbortError");
    expect(mem.removed).toEqual([]);
    proc().close(null, "SIGINT");
    expect(mem.removed).toEqual(["/tmp/ogstack-cli-1"]);
  });

  it("removes the temp folder after a fallback delay when the process never reports its exit", async () => {
    vi.useFakeTimers();
    const { provider, mem } = setup("claude-cli", { killGraceMs: 1000, closeWaitMs: 500 });
    const controller = new AbortController();
    const p = run(provider.stream(req({ signal: controller.signal }).r));
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await p;
    await vi.advanceTimersByTimeAsync(2000);
    expect(mem.removed).toEqual([]);
    await vi.advanceTimersByTimeAsync(600);
    expect(mem.removed).toEqual(["/tmp/ogstack-cli-1"]);
  });

  it("removes the temp folder when spawning throws", async () => {
    const { provider, mem, calls } = setup("claude-cli", { spawnThrows: true });
    const err = (await run(provider.stream(req().r))).error as CliError;
    expect(err).toBeInstanceOf(CliError);
    expect(calls).toHaveLength(0);
    expect(mem.removed).toEqual(["/tmp/ogstack-cli-1"]);
  });

  it("fails closed when the settings file cannot be written", async () => {
    const { provider, calls, mem } = setup("claude-cli");
    mem.deps.fs.writeFileSync = () => { throw new Error("EACCES: permission denied"); };
    const { r, stops } = req();
    const err = (await run(provider.stream(r))).error as CliError;
    expect(err).toBeInstanceOf(CliError);
    expect(err.body).toContain("permission settings");
    expect(calls).toHaveLength(0);
    expect(stops).toHaveLength(1);
  });

  it("Codex and Gemini get no temp files and keep the flattened prompt with its system block", async () => {
    for (const kind of ["codex-cli", "gemini-cli"] as CliKind[]) {
      const { provider, calls, proc, mem } = setup(kind);
      const p = run(provider.stream(req().r));
      await flush();
      expect(calls[0].args).not.toContain("--settings");
      expect(mem.files.size).toBe(0);
      expect(proc().stdin.written.startsWith("<system>\nSYSTEM RULES\n</system>")).toBe(true);
      proc().out(kind === "codex-cli" ? j({ type: "item.completed", item: { id: "i", type: "agent_message", text: "ok" } }) : "ok");
      proc().close(0);
      expect((await p).error).toBeUndefined();
    }
  });
});

// ---------------------------------------------------------------------------
// Sessions (A7)
// ---------------------------------------------------------------------------

describe("Claude sessions", () => {
  it("starts a session with --session-id and the full transcript", async () => {
    const { provider, calls, proc } = setup("claude-cli");
    const p = run(provider.stream(req({ cliSession: { id: OLD_ID, resume: false } }).r));
    await flush();
    expect(flag(calls[0].args, "--session-id")).toBe(OLD_ID);
    expect(calls[0].args).not.toContain("--no-session-persistence");
    expect(proc().stdin.written).toContain("Human: first");
    proc().out(delta("ok"));
    proc().close(0);
    await p;
  });

  it("resumes with --resume and sends only the last user message of the full history, as plain text", async () => {
    const { provider, calls, proc } = setup("claude-cli");
    const last = "<context_update>\nNew note text\n</context_update>\n\nsecond";
    const p = run(provider.stream(req({
      cliSession: { id: OLD_ID, resume: true },
      messages: [
        { role: "user", content: "first" },
        { role: "assistant", content: "reply" },
        { role: "user", content: last },
      ],
    }).r));
    await flush();
    expect(flag(calls[0].args, "--resume")).toBe(OLD_ID);
    expect(flag(calls[0].args, "--append-system-prompt-file")).toBeDefined();
    expect(proc().stdin.written).toBe(last);
    proc().out(delta("ok"));
    proc().close(0);
    await p;
  });

  it("no session requested → --no-session-persistence", async () => {
    const { provider, calls, proc } = setup("claude-cli");
    const p = run(provider.stream(req().r));
    await flush();
    expect(calls[0].args).toContain("--no-session-persistence");
    proc().out(delta("ok"));
    proc().close(0);
    await p;
  });

  it("side runs ignore the session and never persist", async () => {
    const { provider, calls, proc } = setup("claude-cli", { run: { purpose: "side" } });
    const p = run(provider.stream(req({ cliSession: { id: OLD_ID, resume: true } }).r));
    await flush();
    expect(calls[0].args).toContain("--no-session-persistence");
    expect(calls[0].args).not.toContain(OLD_ID);
    expect(flag(calls[0].args, "--tools")).toBe("");
    expect(proc().stdin.written).toContain("Human: first");
    proc().out(delta("ok"));
    proc().close(0);
    await p;
  });

  it("an invalid session id becomes a new session (full transcript), reported through onRunInfo", async () => {
    const { provider, calls, proc } = setup("claude-cli");
    const { r, infos } = req({ cliSession: { id: "not-a-uuid --dangerously-skip-permissions", resume: true } });
    const p = run(provider.stream(r));
    await flush();
    expect(calls[0].args.join(" ")).not.toContain("dangerously");
    expect(flag(calls[0].args, "--session-id")).toBe(NEW_ID);
    expect(calls[0].args).not.toContain("--resume");
    expect(proc().stdin.written).toContain("Human: first");
    expect(infos[0]).toEqual({ kind: "claude-cli", sessionId: NEW_ID });
    proc().out(delta("ok"));
    proc().close(0);
    await p;
  });

  it("a missing session (stderr) retries once with a new id and the full transcript", async () => {
    const { provider, calls, procs, mem } = setup("claude-cli");
    const { r, infos, stops } = req({ cliSession: { id: OLD_ID, resume: true } });
    const p = run(provider.stream(r));
    await flush();
    procs[0].err(`No conversation found with session ID: ${OLD_ID}\n`);
    procs[0].close(1);
    await flush();
    expect(calls).toHaveLength(2);
    const retry = calls[1].args;
    expect(flag(retry, "--session-id")).toBe(NEW_ID);
    expect(retry).not.toContain("--resume");
    // Same restrictive flags and the same settings file.
    expect(flag(retry, "--tools")).toBe(flag(calls[0].args, "--tools"));
    expect(flag(retry, "--settings")).toBe(flag(calls[0].args, "--settings"));
    // The full history and the system prompt file travel with the fresh session.
    const promptFile = flag(retry, "--append-system-prompt-file") as string;
    expect(calls[1].files.get(promptFile)?.data).toBe("SYSTEM RULES");
    expect(procs[1].stdin.written).toBe("Human: first\n\nAssistant: reply\n\nHuman: second\n\nAssistant:");
    expect(infos.some((i) => i.sessionId === NEW_ID)).toBe(true);
    expect(mem.removed).toEqual([]);
    procs[1].out(delta("hello"));
    procs[1].close(0);
    const res = await p;
    expect(res.error).toBeUndefined();
    expect(res.chunks).toEqual(["hello"]);
    expect(stops).toEqual([{ reason: "complete" }]);
    expect(infos[infos.length - 1].sessionId).toBe(NEW_ID);
    expect(mem.removed).toEqual(["/tmp/ogstack-cli-1"]);
  });

  it("a missing session reported by the parser retries too, but only once", async () => {
    hooks.errorCode = "session_missing";
    const { provider, calls, procs } = setup("claude-cli");
    const { r, stops } = req({ cliSession: { id: OLD_ID, resume: true } });
    const p = run(provider.stream(r));
    await flush();
    procs[0].close(1);
    await flush();
    expect(calls).toHaveLength(2);
    procs[1].close(1);
    const err = (await p).error as CliError;
    expect(calls).toHaveLength(2);
    expect(err.code).toBe("session_missing");
    expect(stops).toHaveLength(1);
  });

  it("does not retry once text has reached the caller, or for a new session", async () => {
    const a = setup("claude-cli");
    const pa = run(a.provider.stream(req({ cliSession: { id: OLD_ID, resume: true } }).r));
    await flush();
    a.procs[0].out(delta("partial"));
    a.procs[0].err("No conversation found with session ID: x\n");
    a.procs[0].close(1);
    expect((await pa).error).toBeInstanceOf(CliError);
    expect(a.calls).toHaveLength(1);

    const b = setup("claude-cli");
    const pb = run(b.provider.stream(req({ cliSession: { id: OLD_ID, resume: false } }).r));
    await flush();
    b.procs[0].err("No conversation found with session ID: x\n");
    b.procs[0].close(1);
    expect((await pb).error).toBeInstanceOf(CliError);
    expect(b.calls).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Run info, activity, errors
// ---------------------------------------------------------------------------

describe("run info and activity", () => {
  it("reports run info once when the parser first has it, and once more at the end", async () => {
    const { provider, proc } = setup("claude-cli");
    const { r, infos } = req({ cliSession: { id: OLD_ID, resume: false } });
    const p = run(provider.stream(r));
    await flush();
    proc().out(delta("a"));
    expect(infos).toHaveLength(0);
    hooks.info = { model: "claude-haiku", apiKeySource: "none", billing: "subscription", sessionId: "cli-reported" };
    proc().out(delta("b"));
    proc().out(delta("c"));
    expect(infos).toEqual([{ kind: "claude-cli", model: "claude-haiku", apiKeySource: "none", billing: "subscription", sessionId: OLD_ID }]);
    proc().close(0);
    await p;
    expect(infos).toHaveLength(2);
  });

  it("forwards activity after each chunk; callback exceptions never break the stream", async () => {
    const { provider, proc } = setup("claude-cli");
    const seen: CliActivity[] = [];
    const { r, stops } = req({
      onActivity: (a) => { seen.push(a); throw new Error("ui bug"); },
      onRunInfo: () => { throw new Error("ui bug"); },
    });
    const p = run(provider.stream(r));
    await flush();
    hooks.activity.push({ type: "tool", label: "Read Projects/a.md", time: 1 });
    hooks.info = { model: "m" };
    proc().out(delta("x"));
    hooks.activity.push({ type: "denied", label: "Write .obsidian/x.js", time: 2 });
    proc().out(delta("y"));
    proc().close(0);
    const res = await p;
    expect(res.error).toBeUndefined();
    expect(res.chunks.join("")).toBe("xy");
    expect(seen.map((a) => a.type)).toEqual(["tool", "denied"]);
    expect(stops).toEqual([{ reason: "complete" }]);
  });
});

describe("error codes and text", () => {
  it("uses the parser's error code and passes the billing and reset context to the error text", async () => {
    hooks.errorCode = "usage_limit";
    hooks.info = { apiKeySource: "ANTHROPIC_API_KEY", rateLimit: { status: "rejected", resetsAt: 1_700_000_000_500 } };
    const { provider, proc } = setup("claude-cli");
    const p = run(provider.stream(req().r));
    await flush();
    proc().err("limit reached\n");
    proc().close(1);
    const err = (await p).error as CliError;
    expect(err.code).toBe("usage_limit");
    expect(err.body).toContain("exited with code 1");
    expect(err.body).toContain("limit reached");
    const call = hooks.describeCalls[hooks.describeCalls.length - 1];
    expect(call[0]).toBe("usage_limit");
    expect(call[1]).toBe("claude-cli");
    expect(call[2]).toMatchObject({ apiKeySource: "ANTHROPIC_API_KEY", resetsAt: 1_700_000_000, requestedName: "claude" });
  });

  it("classifies timeouts, unknown options and missing binaries", async () => {
    vi.useFakeTimers();
    const t = setup("claude-cli", { idleTimeoutMs: 1000 });
    const pt = run(t.provider.stream(req().r));
    await vi.advanceTimersByTimeAsync(1100);
    expect(((await pt).error as CliError).code).toBe("timeout");
    vi.useRealTimers();

    const u = setup("claude-cli");
    const pu = run(u.provider.stream(req().r));
    await flush();
    u.proc().err("error: unknown option '--permission-prompts'\n");
    u.proc().close(1);
    expect(((await pu).error as CliError).code).toBe("unknown_option");

    const n = setup("codex-cli", { resolveBinary: (x) => x, binaryExists: () => false });
    const errN = (await run(n.provider.stream(req().r))).error as CliError;
    expect(errN.code).toBe("not_found");
    expect(hooks.describeCalls.some((c) => c[0] === "not_found" && (c[2] as { requestedName?: string }).requestedName === "codex")).toBe(true);
  });

  it("never puts env values, argv or the prompt in the error", async () => {
    const { provider, proc } = setup("claude-cli");
    const p = run(provider.stream(req().r));
    await flush();
    proc().err("boom sk-ant-api03-abcdefghijklmnop\n");
    proc().close(2);
    const err = (await p).error as CliError;
    expect(err.body).not.toContain("sk-ant-secret-value");
    expect(err.body).not.toContain("abcdefghijklmnop");
    expect(err.body).not.toContain("SYSTEM RULES");
    expect(err.body).not.toContain("--settings");
  });
});

describe("environment through the provider", () => {
  it("login only (default) strips the API key; off keeps it; extra env is merged", async () => {
    const a = setup("claude-cli", { run: { extraEnv: { ANTHROPIC_BASE_URL: "https://proxy", NODE_OPTIONS: "--require x" } } });
    const pa = run(a.provider.stream(req().r));
    await flush();
    const envA = a.calls[0].opts.env as Record<string, string>;
    expect(envA.ANTHROPIC_API_KEY).toBeUndefined();
    expect(envA.CLAUDE_CODE_OAUTH_TOKEN).toBe("sub");
    expect(envA.ANTHROPIC_BASE_URL).toBe("https://proxy");
    expect(envA.NODE_OPTIONS).toBeUndefined();
    a.proc().out(delta("ok"));
    a.proc().close(0);
    await pa;

    const b = setup("claude-cli", { run: { loginOnly: false } });
    const pb = run(b.provider.stream(req({ maxOutputTokens: 16 }).r));
    await flush();
    const envB = b.calls[0].opts.env as Record<string, string>;
    expect(envB.ANTHROPIC_API_KEY).toBe("sk-ant-secret-value");
    expect(envB.CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBeUndefined();
    b.proc().out(delta("ok"));
    b.proc().close(0);
    await pb;
  });
});

// ---------------------------------------------------------------------------
// Gemini vault configuration (A9)
// ---------------------------------------------------------------------------

describe("Gemini vault configuration", () => {
  it("refuses to start when the vault has .gemini/settings.json or .gemini/extensions", async () => {
    for (const path of ["/vault/.gemini/settings.json", "/vault/.gemini/extensions"]) {
      const { provider, calls } = setup("gemini-cli", { existing: [path] });
      const { r, stops } = req();
      const err = (await run(provider.stream(r))).error as CliError;
      expect(err).toBeInstanceOf(CliError);
      expect(err.code).toBe("unknown");
      expect(err.body).toContain(path.slice("/vault/".length));
      expect(err.body).toContain("move it out of the vault");
      expect(calls).toHaveLength(0);
      expect(stops).toHaveLength(1);
    }
  });
});

// ---------------------------------------------------------------------------
// Stop sequence and close wait (A19)
// ---------------------------------------------------------------------------

describe("stopping and finishing", () => {
  it("SIGINT → SIGTERM after 1.5 s → SIGKILL at the grace (default 3 s)", async () => {
    vi.useFakeTimers();
    const { provider, processKill } = setup("claude-cli");
    const controller = new AbortController();
    const p = run(provider.stream(req({ signal: controller.signal }).r));
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await p;
    expect(processKill.mock.calls).toEqual([[-4242, "SIGINT"]]);
    await vi.advanceTimersByTimeAsync(1499);
    expect(processKill).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(processKill).toHaveBeenLastCalledWith(-4242, "SIGTERM");
    await vi.advanceTimersByTimeAsync(1499);
    expect(processKill).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(processKill).toHaveBeenLastCalledWith(-4242, "SIGKILL");
  });

  it("Windows keeps taskkill /T /F", async () => {
    const { provider, calls } = setup("codex-cli", { platform: "win32", env: {}, resolveBinary: () => "C:\\tools\\codex.exe" });
    const controller = new AbortController();
    const p = run(provider.stream(req({ signal: controller.signal }).r));
    await flush();
    controller.abort();
    await p;
    expect(calls[1].cmd).toBe("taskkill");
    expect(calls[1].args).toEqual(["/pid", "4242", "/T", "/F"]);
  });

  it("finishes at most 2 s after the process exits even when stdout stays open", async () => {
    vi.useFakeTimers();
    const { provider, proc, processKill } = setup("claude-cli");
    const { r, stops } = req();
    let settled = false;
    const p = run(provider.stream(r)).then((x) => { settled = true; return x; });
    await vi.advanceTimersByTimeAsync(0);
    proc().out(delta("done"));
    proc().emit("exit", 0, null); // a grandchild still holds stdout
    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const res = await p;
    expect(res.error).toBeUndefined();
    expect(res.chunks).toEqual(["done"]);
    expect(stops).toEqual([{ reason: "complete" }]);
    expect(processKill).toHaveBeenCalledWith(-4242, "SIGINT");
  });

  it("an error exit is still reported when the close wait expires", async () => {
    vi.useFakeTimers();
    const { provider, proc } = setup("claude-cli");
    const p = run(provider.stream(req().r));
    await vi.advanceTimersByTimeAsync(0);
    proc().emit("exit", 1, null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(((await p).error as CliError).body).toContain("exited with code 1");
  });

  it("finishes at most 2 s after Claude's result event when the process lingers (e.g. a hook)", async () => {
    vi.useFakeTimers();
    const { provider, proc } = setup("claude-cli");
    const { r, stops } = req();
    let settled = false;
    const p = run(provider.stream(r)).then((x) => { settled = true; return x; });
    await vi.advanceTimersByTimeAsync(0);
    proc().out(delta("answer"));
    proc().out(j({ type: "result", subtype: "success", is_error: false, result: "answer" }));
    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const res = await p;
    expect(res.chunks).toEqual(["answer"]);
    expect(stops).toEqual([{ reason: "complete" }]);
  });

  it("a nested \"type\":\"result\" inside a tool input does not start the close wait", async () => {
    vi.useFakeTimers();
    const { provider, proc } = setup("claude-cli");
    let settled = false;
    const p = run(provider.stream(req().r)).then((x) => { settled = true; return x; });
    await vi.advanceTimersByTimeAsync(0);
    proc().out(delta("working"));
    proc().out(j({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { type: "result" } }] } }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(settled).toBe(false);
    proc().close(0);
    expect((await p).error).toBeUndefined();
  });

  it("onStop fires exactly once when the consumer stops early", async () => {
    const { provider, proc, processKill } = setup("claude-cli");
    const { r, stops } = req();
    const gen = provider.stream(r);
    const first = gen.next();
    await flush();
    proc().out(delta("first"));
    expect((await first).value).toBe("first");
    await gen.return(undefined);
    expect(processKill).toHaveBeenCalledWith(-4242, "SIGINT");
    expect(stops).toEqual([{ reason: "aborted" }]);
  });
});
