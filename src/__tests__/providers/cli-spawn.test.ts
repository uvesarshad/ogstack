// Real-process tests for the CLI provider (audit A11): the real CliProvider spawns
// a real child process, the fake `claude` in scripts/fake-cli/. Nothing is mocked:
// no fake child_process, no stubbed kill. CI runs this file on macOS and Windows
// (see .github/workflows/ci.yml, job `cli-spawn`); on Windows the fake is reached
// through fake-claude.cmd so the cmd.exe escaping route runs for real.
//
// The fake picks its behaviour from `--model fake-<mode>` (normal, hang, stubborn,
// error, grandchild) and records argv, stdin and environment variable names in
// fake-claude-record.json inside the working directory.
//
// These tests do not depend on the exact flag list the provider builds.
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import {
  CliProvider,
  buildWindowsShimInvocation,
  type ChildProcessModule,
  type CliProviderOptions,
  type CliRunInfo,
  type CliRunOptions,
} from "../../providers/cli";
import type { LLMRequest, StopInfo, UsageInfo } from "../../providers/provider-interface";

// Node-only parts load lazily and fail soft: where child_process does not exist
// (mobile, a browser-like runner) the whole suite is skipped, not failed.
async function loadNode() {
  try {
    if (typeof process === "undefined" || !process.versions?.node) return null;
    const [cp, fs, os, path, url] = await Promise.all([
      import("node:child_process"),
      import("node:fs"),
      import("node:os"),
      import("node:path"),
      import("node:url"),
    ]);
    return { cp, fs, os, path, url };
  } catch {
    return null;
  }
}

const node = await loadNode();
const suite = node ? describe : describe.skip;
const isWin = typeof process !== "undefined" && process.platform === "win32";

interface FakeRecord {
  mode: string;
  pid: number;
  cwd: string;
  argv: string[];
  stdin: string;
  envNames: string[];
  env: { [name: string]: string };
  flagFiles: { [flag: string]: { path: string; content?: string; error?: string } };
}

suite("CliProvider against a real child process (fake claude)", () => {
  const N = node!;
  const here = N.path.dirname(N.url.fileURLToPath(import.meta.url));
  const fakeDir = N.path.resolve(here, "../../../scripts/fake-cli");

  let root = "";
  let binDir = "";
  let vault = "";

  const pidFile = (name: string): string => N.path.join(vault, name);
  const readPid = (name: string): number | null => {
    try {
      const n = Number(N.fs.readFileSync(pidFile(name), "utf8").trim());
      return Number.isInteger(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  };
  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "EPERM";
    }
  };
  const waitFor = async (fn: () => boolean, ms: number, label: string): Promise<void> => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (fn()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`timed out after ${ms} ms waiting for: ${label}`);
  };
  const readRecord = (): FakeRecord => JSON.parse(N.fs.readFileSync(N.path.join(vault, "fake-claude-record.json"), "utf8")) as FakeRecord;

  beforeEach(() => {
    root = N.fs.mkdtempSync(N.path.join(N.os.tmpdir(), "ogstack-spawn-"));
    // Spaces, `&` and parentheses in the program's folder: the path must survive
    // both a plain spawn and the Windows cmd.exe route.
    binDir = N.path.join(root, "bin dir & (test)");
    vault = N.path.join(root, "vault");
    N.fs.mkdirSync(binDir, { recursive: true });
    N.fs.mkdirSync(vault, { recursive: true });
    for (const f of ["fake-claude.mjs", "fake-claude.cmd"]) {
      N.fs.copyFileSync(N.path.join(fakeDir, f), N.path.join(binDir, f));
    }
    if (!isWin) N.fs.chmodSync(N.path.join(binDir, "fake-claude.mjs"), 0o755);
  });

  afterEach(() => {
    // Never leave the fake or its sleeping child behind, even when a test failed.
    for (const f of ["fake-claude.pid", "fake-claude-child.pid"]) {
      const pid = readPid(f);
      if (pid && alive(pid)) {
        try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
      }
    }
    try { N.fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* temp dir; the OS cleans up */ }
  });

  const cliPath = (): string => N.path.join(binDir, isWin ? "fake-claude.cmd" : "fake-claude.mjs");

  function make(mode: string, opts: { run?: Partial<CliRunOptions>; env?: { [k: string]: string | undefined }; options?: CliProviderOptions } = {}): CliProvider {
    const options: CliProviderOptions = {
      // Real Node child_process, injected (the provider's own lookup needs Obsidian's `require`).
      childProcess: N.cp as unknown as ChildProcessModule,
      env: {
        ...process.env,
        GITHUB_TOKEN: "ghp_FAKE_TOKEN_FOR_TEST",
        OPENAI_API_KEY: "sk-fake-for-test",
        ...opts.env,
      },
      resolveBinary: (name) => name,
      binaryExists: () => true,
      idleTimeoutMs: 30_000,
      totalTimeoutMs: 90_000,
      killGraceMs: 500,
      ...opts.options,
    };
    return new CliProvider("claude-cli", `fake-${mode}`, cliPath(), vault, opts.run ?? {}, options);
  }

  interface Seen {
    stops: StopInfo[];
    usage: UsageInfo[];
    infos: CliRunInfo[];
  }
  function request(userMessage: string, seen: Seen, signal?: AbortSignal): LLMRequest {
    return {
      systemPrompt: "You are a test assistant.",
      userMessage,
      maxOutputTokens: 321,
      signal,
      onStop: (s) => seen.stops.push(s),
      onUsage: (u) => seen.usage.push(u),
      onRunInfo: (i) => seen.infos.push(i),
    };
  }
  const newSeen = (): Seen => ({ stops: [], usage: [], infos: [] });

  async function collect(p: CliProvider, req: LLMRequest): Promise<string[]> {
    const chunks: string[] = [];
    for await (const c of p.stream(req)) chunks.push(c);
    return chunks;
  }

  it("streams the reply text as it arrives and reports usage", async () => {
    const seen = newSeen();
    const chunks = await collect(make("normal"), request("hello", seen));
    expect(chunks.join("")).toBe("Hello from fake claude");
    expect(chunks.length).toBeGreaterThanOrEqual(2); // token by token, not one blob
    expect(seen.stops.at(-1)?.reason).toBe("complete");
    expect(seen.usage.at(-1)?.outputTokens).toBe(7);
  }, 30_000);

  it("sends the prompt on stdin, never on the command line", async () => {
    const marker = 'MARKER-7f3a line1\nsay "hi" & more | > < ^ %PATH% $(x) `y` ünïcode ✓';
    await collect(make("normal"), request(marker, newSeen()));
    const rec = readRecord();
    expect(rec.stdin).toContain(marker);
    // The system prompt travels in a private temp file (A16), never on stdin or argv.
    expect(rec.stdin).not.toContain("You are a test assistant.");
    expect(rec.flagFiles["--append-system-prompt-file"]?.content).toContain("You are a test assistant.");
    const argvText = JSON.stringify(rec.argv);
    expect(argvText).not.toContain("MARKER-7f3a");
    expect(argvText).not.toContain("You are a test assistant.");
  }, 30_000);

  it("runs the program in the given working directory", async () => {
    await collect(make("normal"), request("hello", newSeen()));
    expect(N.fs.realpathSync(readRecord().cwd)).toBe(N.fs.realpathSync(vault));
  }, 30_000);

  it("starts a program whose folder has spaces, & and parentheses (cmd.exe route on Windows)", async () => {
    expect(cliPath()).toContain(" & (");
    const chunks = await collect(make("normal"), request("hello", newSeen()));
    expect(chunks.join("")).toContain("fake claude");
  }, 30_000);

  it("drops unrelated secrets from the child's environment", async () => {
    await collect(make("normal"), request("hello", newSeen()));
    const rec = readRecord();
    const names = rec.envNames.map((n) => n.toUpperCase());
    expect(names).not.toContain("GITHUB_TOKEN");
    expect(names).not.toContain("OPENAI_API_KEY");
    expect(names).toContain("PATH"); // basics the CLI needs are kept
    expect(rec.env.NO_COLOR).toBe("1");
  }, 30_000);

  it("login-only mode drops API-key variables; switching it off keeps them", async () => {
    const env = { ANTHROPIC_API_KEY: "sk-ant-fake-for-test", ANTHROPIC_AUTH_TOKEN: "tok-fake-for-test" };
    await collect(make("normal", { env, run: { loginOnly: true } }), request("hello", newSeen()));
    let names = readRecord().envNames.map((n) => n.toUpperCase());
    expect(names).not.toContain("ANTHROPIC_API_KEY");
    expect(names).not.toContain("ANTHROPIC_AUTH_TOKEN");

    await collect(make("normal", { env, run: { loginOnly: false } }), request("hello", newSeen()));
    names = readRecord().envNames.map((n) => n.toUpperCase());
    expect(names).toContain("ANTHROPIC_API_KEY");
  }, 40_000);

  it("reports the CLI's version, model and billing from the init event", async () => {
    const seen = newSeen();
    await collect(make("normal"), request("hello", seen));
    const merged: Partial<CliRunInfo> = Object.assign({}, ...seen.infos);
    expect(merged.billing).toBe("subscription"); // init says apiKeySource "none"
    expect(merged.version).toBeTruthy();
  }, 30_000);

  it("turns a failing exit into a clear error and an error stop", async () => {
    const seen = newSeen();
    await expect(collect(make("error"), request("hello", seen))).rejects.toThrow(/code 1|simulated failure/);
    expect(seen.stops.at(-1)?.reason).toBe("error");
  }, 30_000);

  it("abort kills the whole process tree, not just the first process", async () => {
    const ac = new AbortController();
    const iter = make("hang").stream(request("hello", newSeen(), ac.signal))[Symbol.asyncIterator]();
    const first = await iter.next();
    expect(String(first.value)).toContain("Hanging");
    await waitFor(() => readPid("fake-claude.pid") !== null && readPid("fake-claude-child.pid") !== null, 10_000, "pid files");
    const parent = readPid("fake-claude.pid")!;
    const child = readPid("fake-claude-child.pid")!;
    expect(alive(parent)).toBe(true);
    expect(alive(child)).toBe(true);

    ac.abort();
    await expect(iter.next()).rejects.toMatchObject({ name: "AbortError" });
    await waitFor(() => !alive(parent) && !alive(child), 20_000, "both processes gone after abort");
  }, 45_000);

  it("a process that ignores polite stop signals is still killed", async () => {
    const ac = new AbortController();
    const iter = make("stubborn").stream(request("hello", newSeen(), ac.signal))[Symbol.asyncIterator]();
    await iter.next();
    await waitFor(() => readPid("fake-claude.pid") !== null, 10_000, "pid file");
    const parent = readPid("fake-claude.pid")!;
    ac.abort();
    await expect(iter.next()).rejects.toMatchObject({ name: "AbortError" });
    await waitFor(() => !alive(parent), 25_000, "stubborn process gone");
  }, 60_000);

  it("a grandchild holding stdout open does not delay the end of the reply", async () => {
    const seen = newSeen();
    const started = Date.now();
    // Idle timeout is 30 s here: waiting for the pipe to close would take far longer than the limit below.
    const chunks = await collect(make("grandchild"), request("hello", seen));
    const elapsed = Date.now() - started;
    expect(chunks.join("")).toBe("Hello from fake claude");
    expect(elapsed).toBeLessThan(10_000);
    expect(seen.stops.at(-1)?.reason).toBe("complete");
  }, 45_000);

  // Windows only: the cmd.exe escaping route, with arguments that carry spaces,
  // quotes, `&`, parentheses and carets. (`%` is refused by design.) Every quote
  // pair is balanced so no `&` falls outside quotes in the shim's second parse.
  it.skipIf(!isWin)("arguments with special characters survive the .cmd shim route", () => {
    const hostile = ["two words", 'say "hi" now', 'say "hi" & bye', "a&b", "(paren)", "caret^x", "trailing\\"];
    const args = ["--model", "fake-normal", "--probe", ...hostile];
    const inv = buildWindowsShimInvocation(cliPath(), args, process.env.COMSPEC || "cmd.exe");
    const r = N.cp.spawnSync(inv.file, inv.args, { cwd: vault, input: "", encoding: "utf8", timeout: 30_000, windowsVerbatimArguments: true });
    expect(r.error).toBeUndefined();
    const rec = readRecord();
    expect(rec.argv.slice(rec.argv.indexOf("--probe") + 1)).toEqual(hostile);
  }, 45_000);
});
