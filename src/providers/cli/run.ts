import type { LLMProvider, LLMRequest, StopInfo } from "../provider-interface";
import { buildArgs, claudeToolList, isValidSessionId } from "./args";
import {
  BINARY_NAMES,
  CLI_LABELS,
  GEMINI_PROBE_TIMEOUT_MS,
  MAX_CLI_PATH_LENGTH,
  binaryExistsOnPath,
  captureCliCommand,
  detectGeminiStructuredOutput,
  getChildProcess,
  isSafeCliPath,
  isSafeModelName,
  notFoundHint,
  resolveBinary,
  type ChildProcessModule,
  type SpawnedProc,
} from "./binary";
import { buildChildEnv } from "./env";
import { CliError, UNKNOWN_OPTION_RX, describeCliError, redactSecrets, stderrTail, type CliErrorContext } from "./errors";
import { createOutputParser, type OutputParser } from "./parsers";
import { buildPrompt, buildTranscript, lastUserMessage } from "./prompt";
import {
  buildClaudeSettings,
  createRunFiles,
  findGeminiVaultConfig,
  loadNodeFileDeps,
  type RunFiles,
  type RunFilesDeps,
} from "./run-files";
import {
  resolveCliRunOptions,
  type CliErrorCode,
  type CliKind,
  type CliRunInfo,
  type CliRunOptions,
  type CliSessionRequest,
} from "./types";
import { buildWindowsShimInvocation, isWindowsShim } from "./windows";

// CliProvider: runs one CLI turn as a child process and streams its reply.
// Trust boundary, flags and lifecycle rules: docs/api/cli-providers.md and
// docs/api/cli-permissions.md.

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export interface CliProviderOptions {
  /** Kill the CLI when it prints nothing (stdout or stderr) for this long. */
  idleTimeoutMs?: number;
  /** Hard cap on one run. */
  totalTimeoutMs?: number;
  /** Time from the first stop signal (SIGINT) to SIGKILL. */
  killGraceMs?: number;
  /** After the CLI exits, or Claude reports its result, how long to wait for stdout to close. */
  closeWaitMs?: number;
  // Injection points (tests; defaults use Node/Electron).
  childProcess?: ChildProcessModule;
  platform?: string;
  env?: Record<string, string | undefined>;
  resolveBinary?: (name: string) => string;
  binaryExists?: (resolved: string, requested: string) => boolean;
  processKill?: (pid: number, signal: string) => void;
  /** Node fs/os/path for the per-run temp files and the Gemini vault check. */
  fileDeps?: RunFilesDeps;
  /** New session ids (default: crypto.randomUUID). */
  randomUUID?: () => string;
  /**
   * Gemini CLI: skip the `--help` probe and use this answer for "supports
   * `--output-format stream-json`". Tests only; real runs probe once per binary.
   */
  geminiStructuredOutput?: boolean;
}

export const DEFAULT_IDLE_TIMEOUT_MS = 180_000;
export const DEFAULT_TOTAL_TIMEOUT_MS = 900_000;
export const DEFAULT_KILL_GRACE_MS = 3_000;
export const DEFAULT_CLOSE_WAIT_MS = 2_000;
/** SIGINT first (lets Claude Code end cleanly), SIGTERM this long after, SIGKILL at the kill grace. */
export const SIGTERM_AFTER_MS = 1_500;

const SESSION_MISSING_RX = /No conversation found/i;
const RESULT_LINE_HINT_RX = /"type"\s*:\s*"result"/;
const MAX_WATCHED_LINE = 4 * 1024 * 1024;

function abortError(): Error {
  const e = new Error("The operation was aborted.");
  e.name = "AbortError";
  return e;
}

function dirOf(file: string): string | undefined {
  const i = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return i > 0 ? file.slice(0, i) : undefined;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function defaultRandomUUID(): string {
  const c: { randomUUID?: () => string } | undefined = typeof window !== "undefined" ? window.crypto : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  throw new Error("crypto.randomUUID is not available");
}

/** True when a stdout line is Claude's top-level `result` event. */
function isClaudeResultLine(line: string): boolean {
  if (!RESULT_LINE_HINT_RX.test(line)) return false;
  try {
    const v: unknown = JSON.parse(line.trim());
    return typeof v === "object" && v !== null && (v as { type?: unknown }).type === "result";
  } catch {
    return false;
  }
}

/** Everything one process attempt needs from the surrounding stream() call. */
interface AttemptContext {
  request: LLMRequest;
  cp: ChildProcessModule;
  binary: string;
  requestedName: string;
  isBareName: boolean;
  platform: string;
  files: RunFiles | null;
  session: CliSessionRequest | null;
  /** True when a "session missing" failure may be retried once with a new session. */
  canRetrySession: boolean;
  fail: (code: CliErrorCode, raw: string, ctx?: CliErrorContext, tail?: string) => CliError;
  reportStop: (info: StopInfo) => void;
  emitRunInfo: (info: CliRunInfo) => void;
  procOpened: () => () => void;
}

type AttemptOutcome = { retryWithNewSession: boolean };

export class CliProvider implements LLMProvider {
  /** Run options merged over DEFAULT_CLI_RUN_OPTIONS (copied, never shared). */
  private readonly runOptions: CliRunOptions;

  /**
   * `run` says what the run is for and what it may touch (see CliRunOptions);
   * omitted fields take DEFAULT_CLI_RUN_OPTIONS (read-only chat turn).
   * `options` holds timeouts and test injection points.
   */
  constructor(
    private kind: CliKind,
    private model: string,
    private cliPath: string,
    private cwd?: string,
    run: Partial<CliRunOptions> = {},
    private options: CliProviderOptions = {}
  ) {
    this.runOptions = resolveCliRunOptions(run);
  }

  async *stream(request: LLMRequest): AsyncGenerator<string, void, unknown> {
    const label = CLI_LABELS[this.kind];
    const isClaude = this.kind === "claude-cli";
    const signal = request.signal;
    const platform = this.options.platform ?? (typeof process !== "undefined" ? process.platform : "");
    const requestedName = this.cliPath || BINARY_NAMES[this.kind];

    let stopReported = false;
    const reportStop = (info: StopInfo): void => {
      if (stopReported) return;
      stopReported = true;
      try { request.onStop?.(info); } catch { /* caller bug — never break the stream */ }
    };
    const fail = (code: CliErrorCode, raw: string, ctx: CliErrorContext = {}, tail = ""): CliError => {
      let body = describeCliError(code, this.kind, { ...ctx, rawMessage: raw, requestedName });
      // Keep the technical detail (exit code, CLI text) and the stderr tail
      // even when the plain-language text does not quote them.
      if (raw && !body.includes(raw)) body += `\n\n${raw}`;
      if (tail && !body.includes(tail)) body += `\n\n${tail}`;
      reportStop({ reason: "error", message: body });
      return new CliError(body, code);
    };
    const emitRunInfo = (info: CliRunInfo): void => {
      try { request.onRunInfo?.(info); } catch { /* caller bug — never break the stream */ }
    };

    if (signal?.aborted) {
      reportStop({ reason: "aborted" });
      throw abortError();
    }

    let cp: ChildProcessModule;
    try {
      cp = this.options.childProcess ?? getChildProcess();
    } catch (err: unknown) {
      throw fail("unknown", errorMessage(err));
    }

    if (!isSafeCliPath(this.cliPath)) {
      throw fail("unknown", `Invalid CLI path — it must be a single line under ${MAX_CLI_PATH_LENGTH} characters. Configure in Settings → ogstack.`);
    }
    if (!isSafeModelName(this.model)) {
      throw fail("unknown", `Unsafe model name "${this.model}" — allowed: letters, digits, ._:-/`);
    }

    const resolve = this.options.resolveBinary ?? resolveBinary;
    const exists = this.options.binaryExists ?? ((resolved: string) => binaryExistsOnPath(resolved));
    const binary = resolve(requestedName);
    const isBareName = !requestedName.includes("/") && !requestedName.includes("\\");
    const looksUnresolved = isBareName && binary === requestedName;
    if (looksUnresolved && !exists(binary, requestedName)) {
      throw fail("not_found", `Could not find "${requestedName}".${notFoundHint(this.kind, requestedName, platform)}`);
    }

    // Node file access: Claude's per-run settings/system-prompt files and the
    // Gemini vault-config check. Fail closed when it is missing.
    let deps: RunFilesDeps | null = null;
    if (isClaude || this.kind === "gemini-cli") {
      try {
        deps = this.options.fileDeps ?? loadNodeFileDeps();
      } catch (err: unknown) {
        throw fail("unknown", `Could not prepare ${label}: ${errorMessage(err)}`);
      }
    }

    if (this.kind === "gemini-cli" && deps && this.cwd) {
      const found = findGeminiVaultConfig(deps, this.cwd);
      if (found) {
        throw fail(
          "unknown",
          `ogstack did not start Gemini CLI because this vault contains "${found}". ` +
          `Gemini CLI loads that configuration from its working folder (your vault), and it can start programs (MCP servers, extensions). ` +
          `If you did not put it there, delete it. If you use it on purpose, move it out of the vault (for example into ~/.gemini), then try again.`
        );
      }
    }

    // Claude session: validated UUIDs only; a bad id becomes a fresh session.
    const newSessionId = (): string => (this.options.randomUUID ?? defaultRandomUUID)();
    let session: CliSessionRequest | null = null;
    if (isClaude && this.runOptions.purpose !== "side" && request.cliSession) {
      const wanted = request.cliSession;
      if (isValidSessionId(wanted.id)) {
        session = { id: wanted.id, resume: wanted.resume === true };
      } else {
        try {
          session = { id: newSessionId(), resume: false };
        } catch (err: unknown) {
          throw fail("unknown", `Could not start a ${label} session: ${errorMessage(err)}`);
        }
        emitRunInfo({ kind: this.kind, sessionId: session.id });
      }
    }

    let files: RunFiles | null = null;
    if (isClaude && deps) {
      try {
        files = createRunFiles(
          deps,
          buildClaudeSettings(this.runOptions.readDeny, this.runOptions.purpose === "agent" ? this.runOptions.writePolicy : null),
          request.systemPrompt
        );
      } catch (err: unknown) {
        throw fail("unknown", `Could not prepare ${label}'s permission settings: ${redactSecrets(errorMessage(err))}`);
      }
    }

    // Temp files are removed once the stream has ended and every process has
    // exited (the CLI reads them at start-up); a fallback timer covers a
    // process that never reports its exit.
    let openProcs = 0;
    let streamEnded = false;
    const cleanupFiles = (): void => {
      const f = files;
      files = null;
      f?.cleanup();
    };
    const maybeCleanup = (): void => { if (streamEnded && openProcs === 0) cleanupFiles(); };
    const procOpened = (): (() => void) => {
      openProcs++;
      let gone = false;
      return () => {
        if (gone) return;
        gone = true;
        openProcs--;
        maybeCleanup();
      };
    };

    try {
      let canRetrySession = !!session?.resume;
      let ctx: AttemptContext = {
        request, cp, binary, requestedName, isBareName, platform, files, session, canRetrySession,
        fail, reportStop, emitRunInfo, procOpened,
      };
      while (true) {
        const outcome: AttemptOutcome = yield* this.runAttempt(ctx);
        if (!outcome.retryWithNewSession) break;
        // The CLI no longer has that session: start a new one with the full
        // transcript (same restrictive flags), once.
        if (signal?.aborted) {
          reportStop({ reason: "aborted" });
          throw abortError();
        }
        let id: string;
        try {
          id = newSessionId();
        } catch (err: unknown) {
          throw fail("session_missing", `Could not start a new ${label} session: ${errorMessage(err)}`);
        }
        session = { id, resume: false };
        emitRunInfo({ kind: this.kind, sessionId: id });
        canRetrySession = false;
        ctx = { ...ctx, session, canRetrySession };
      }
    } finally {
      streamEnded = true;
      if (!stopReported) reportStop({ reason: "aborted" });
      maybeCleanup();
      if (files) {
        const grace = this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
        const wait = this.options.closeWaitMs ?? DEFAULT_CLOSE_WAIT_MS;
        window.setTimeout(cleanupFiles, grace + wait + 1_000);
      }
    }
  }

  /** One CLI process: spawn, stream, and turn the outcome into text, an error, or a session retry. */
  private async *runAttempt(c: AttemptContext): AsyncGenerator<string, AttemptOutcome, unknown> {
    const label = CLI_LABELS[this.kind];
    const isClaude = this.kind === "claude-cli";
    const request = c.request;
    const signal = request.signal;
    const run = this.runOptions;

    const isWin = c.platform === "win32";
    const srcEnv = this.options.env ?? (typeof process !== "undefined" ? process.env : {});
    const childEnv = buildChildEnv(this.kind, srcEnv, {
      platform: c.platform,
      binaryDir: c.binary === c.requestedName && c.isBareName ? undefined : dirOf(c.binary),
      maxOutputTokens: request.maxOutputTokens,
      purpose: run.purpose,
      loginOnly: run.loginOnly,
      extraEnv: run.extraEnv,
    });

    // Gemini: ask for JSON events only when this install lists the format in
    // `--help` (probed once per binary, same scrubbed env, 10 s cap).
    let geminiStructured = false;
    if (this.kind === "gemini-cli") {
      const override = this.options.geminiStructuredOutput;
      if (override !== undefined) {
        geminiStructured = override;
      } else {
        const comspecKey = Object.keys(srcEnv).find((k) => k.toUpperCase() === "COMSPEC");
        geminiStructured = await detectGeminiStructuredOutput(c.binary, () =>
          captureCliCommand(c.cp, c.binary, ["--help"], {
            env: childEnv,
            timeoutMs: GEMINI_PROBE_TIMEOUT_MS,
            platform: c.platform,
            comspec: comspecKey ? srcEnv[comspecKey] : undefined,
          })
        );
      }
      if (signal?.aborted) {
        c.reportStop({ reason: "aborted" });
        throw abortError();
      }
    }

    let cliArgs: string[];
    try {
      cliArgs = buildArgs(this.kind, this.model, {
        purpose: run.purpose,
        writePolicy: run.writePolicy,
        settingsFile: c.files?.settingsFile,
        systemPromptFile: c.files?.systemPromptFile,
        session: c.session,
        geminiStructured,
      });
    } catch (err: unknown) {
      throw c.fail("unknown", errorMessage(err));
    }

    // Claude: system prompt in its file; stdin = transcript, or only the new
    // message when resuming. Codex/Gemini: one flattened prompt on stdin.
    const prompt = isClaude
      ? (c.session?.resume ? lastUserMessage(request) : buildTranscript(request))
      : buildPrompt(request);

    let file = c.binary;
    let args = cliArgs;
    const spawnOpts: Record<string, unknown> = {
      // shell:false (explicit): argv goes straight to the OS, no shell parsing.
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      // POSIX: own process group, so a kill reaches tools the CLI started.
      detached: !isWin,
      env: childEnv,
    };
    // cwd is the vault root so the CLI sees the user's notes, not the
    // Obsidian app install directory it would inherit from our process.
    if (this.cwd) spawnOpts.cwd = this.cwd;

    if (isWin && isWindowsShim(c.binary)) {
      try {
        const comspecKey = Object.keys(srcEnv).find((k) => k.toUpperCase() === "COMSPEC");
        const comspec = comspecKey ? srcEnv[comspecKey] : undefined;
        const inv = buildWindowsShimInvocation(c.binary, cliArgs, comspec || "cmd.exe");
        file = inv.file;
        args = inv.args;
        spawnOpts.windowsVerbatimArguments = true;
      } catch (err: unknown) {
        throw c.fail("unknown", errorMessage(err));
      }
    }

    let proc: SpawnedProc;
    const procGone = c.procOpened();
    try {
      proc = c.cp.spawn(file, args, spawnOpts);
    } catch (err: unknown) {
      procGone();
      const msg = redactSecrets(errorMessage(err));
      const notFound = /ENOENT/.test(msg);
      throw c.fail(
        notFound ? "not_found" : "unknown",
        `Failed to start ${label}: ${msg}.` +
        (notFound ? notFoundHint(this.kind, c.requestedName, c.platform) : ` Run \`${c.requestedName} --version\` in your terminal to verify the CLI is installed.`)
      );
    }

    const parser: OutputParser = createOutputParser(this.kind, { geminiStructured });
    const queue: string[] = [];
    let done = false;
    let closed = false;
    let aborted = false;
    let timedOut: string | null = null;
    let spawnError: string | null = null;
    let spawnErrorCode = null as string | null;
    let exitCode: number | null = null;
    let exitSignal = null as string | null;
    let stderr = "";
    let runInfoSent = false;
    let resolver: (() => void) | null = null;
    const wake = (): void => { const r = resolver; resolver = null; r?.(); };

    const runInfoNow = (): CliRunInfo => {
      const info: CliRunInfo = { ...parser.runInfo(), kind: this.kind };
      // The id ogstack asked for is the one to resume next time.
      if (c.session) info.sessionId = c.session.id;
      return info;
    };
    const afterParse = (): void => {
      for (const a of parser.drainActivity()) {
        try { request.onActivity?.(a); } catch { /* caller bug — never break the stream */ }
      }
      if (!runInfoSent && Object.keys(parser.runInfo()).length > 0) {
        runInfoSent = true;
        c.emitRunInfo(runInfoNow());
      }
    };

    const processKill = this.options.processKill
      ?? ((pid: number, sig: string) => { (process as unknown as { kill(p: number, s: string): void }).kill(pid, sig); });

    const killTree = (sig: "SIGINT" | "SIGTERM" | "SIGKILL"): void => {
      const pid = proc.pid;
      if (isWin && typeof pid === "number") {
        // taskkill /T walks the tree (cmd.exe → node → tools); /F forces it.
        try {
          const k = c.cp.spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { shell: false, windowsHide: true, stdio: "ignore" });
          k.on("error", () => { try { proc.kill(); } catch { /* gone */ } });
        } catch {
          try { proc.kill(); } catch { /* gone */ }
        }
        return;
      }
      if (typeof pid === "number") {
        try { processKill(-pid, sig); return; } catch { /* no group: fall through */ }
      }
      try { proc.kill(sig); } catch { /* already gone */ }
    };

    const grace = this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    let termTimer: number | null = null;
    let graceTimer: number | null = null;
    let terminating = false;
    // POSIX: SIGINT to the group (Claude Code finishes cleanly), SIGTERM after
    // ~1.5 s, SIGKILL at the grace. Windows: taskkill /T /F, again at the grace.
    const terminate = (): void => {
      if (closed || terminating) return;
      terminating = true;
      if (isWin) {
        killTree("SIGTERM");
      } else {
        killTree("SIGINT");
        termTimer = window.setTimeout(() => { if (!closed) killTree("SIGTERM"); }, Math.min(SIGTERM_AFTER_MS, Math.floor(grace / 2)));
      }
      graceTimer = window.setTimeout(() => { if (!closed) killTree("SIGKILL"); }, grace);
    };

    // A child or hook holding stdout open must not delay the end: after the
    // process exits (or Claude reports its result), wait briefly for `close`,
    // then finish with what arrived and stop whatever is left.
    const closeWaitMs = this.options.closeWaitMs ?? DEFAULT_CLOSE_WAIT_MS;
    let closeWaitTimer: number | null = null;
    const startCloseWait = (): void => {
      if (closeWaitTimer !== null || closed || done) return;
      closeWaitTimer = window.setTimeout(() => {
        if (closed || done) return;
        for (const t of parser.flush()) queue.push(t);
        afterParse();
        done = true;
        terminate();
        wake();
      }, closeWaitMs);
    };

    const idleMs = this.options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    const totalMs = this.options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
    let idleTimer: number | null = null;
    const onTimeout = (msg: string): void => {
      if (done) return;
      timedOut = msg;
      terminate();
      done = true;
      wake();
    };
    const resetIdle = (): void => {
      if (idleTimer) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => onTimeout(`${label} produced no output for ${Math.round(idleMs / 1000)}s and was stopped.`), idleMs);
    };
    const totalTimer = window.setTimeout(() => onTimeout(`${label} ran longer than ${Math.round(totalMs / 1000)}s and was stopped.`), totalMs);
    resetIdle();

    const onAbort = (): void => {
      if (done && closed) return;
      aborted = true;
      terminate();
      done = true;
      wake();
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    let lineBuf = "";
    const watchForResult = (chunk: string): void => {
      lineBuf += chunk;
      let nl: number;
      while ((nl = lineBuf.indexOf("\n")) !== -1) {
        const line = lineBuf.slice(0, nl);
        lineBuf = lineBuf.slice(nl + 1);
        if (isClaudeResultLine(line)) startCloseWait();
      }
      // A runaway line without a newline: stop watching it (the exit event
      // still bounds the wait for close).
      if (lineBuf.length > MAX_WATCHED_LINE) lineBuf = "";
    };

    // Fail closed (A13): Claude's `system/init.tools` lists the tools the
    // session really has. A tool outside the allow-list ogstack passed means
    // the CLI ignored `--tools`: kill the process group at once (no graceful
    // SIGINT: nothing may run) and fail. Nothing from the run is shown.
    const allowedTools = isClaude ? new Set<string>(claudeToolList(run.purpose, run.writePolicy)) : null;
    let toolsChecked = false;
    let unexpectedTools = null as string[] | null;
    const checkInitTools = (): void => {
      if (!allowedTools || toolsChecked) return;
      const tools = parser.initTools();
      if (!tools) return;
      toolsChecked = true;
      const extra = tools.filter((t) => !allowedTools.has(t));
      if (extra.length === 0) return;
      unexpectedTools = extra;
      queue.length = 0;
      done = true;
      terminating = true;
      killTree("SIGKILL");
      wake();
    };

    proc.stdout?.on("data", (chunk: unknown) => {
      if (done) return;
      resetIdle();
      const text = String(chunk);
      for (const t of parser.push(text)) queue.push(t);
      afterParse();
      checkInitTools();
      if (unexpectedTools) return;
      if (isClaude) watchForResult(text);
      wake();
    });
    proc.stdout?.on("error", () => { /* surfaced via close/exit code */ });
    proc.stderr?.on("data", (chunk: unknown) => {
      resetIdle();
      stderr += String(chunk);
      if (stderr.length > 16_384) stderr = stderr.slice(stderr.length - 8_192);
    });
    proc.stderr?.on("error", () => { /* ignore */ });
    // EPIPE when the CLI exits before reading the prompt (e.g. not logged in).
    // Without a listener this would be an uncaught exception; the exit code and
    // stderr explain what happened.
    proc.stdin?.on("error", () => { /* ignore */ });

    proc.on("error", (err: unknown) => {
      spawnError = errorMessage(err);
      const code = (err as { code?: unknown } | null)?.code;
      spawnErrorCode = typeof code === "string" ? code : null;
      procGone();
      done = true;
      wake();
    });
    proc.on("exit", (code: unknown, sig: unknown) => {
      exitCode = typeof code === "number" ? code : null;
      exitSignal = typeof sig === "string" ? sig : null;
      procGone();
      startCloseWait();
    });
    // `close` fires after stdout/stderr are drained — `exit` can fire before.
    proc.on("close", (code: unknown, sig: unknown) => {
      closed = true;
      if (termTimer) window.clearTimeout(termTimer);
      if (graceTimer) window.clearTimeout(graceTimer);
      if (closeWaitTimer) window.clearTimeout(closeWaitTimer);
      procGone();
      if (done) { wake(); return; }
      exitCode = typeof code === "number" ? code : exitCode;
      exitSignal = typeof sig === "string" ? sig : exitSignal;
      for (const t of parser.flush()) queue.push(t);
      afterParse();
      done = true;
      wake();
    });

    try {
      proc.stdin?.write(prompt);
      proc.stdin?.end();
    } catch {
      // Synchronous write failure: the process is already gone; close reports it.
    }

    let yieldedAnything = false;
    try {
      while (true) {
        if (aborted || unexpectedTools) break;
        if (queue.length > 0) {
          const next = queue.shift() as string;
          if (next.length === 0) continue;
          yieldedAnything = true;
          yield next;
          continue;
        }
        if (done) break;
        await new Promise<void>((r) => { resolver = r; });
      }

      if (aborted) {
        c.reportStop({ reason: "aborted" });
        throw abortError();
      }
      if (unexpectedTools) throw c.fail("unknown", "", { unexpectedTools });

      const parsedCode = parser.errorCode();
      const inBand = parser.fatalError();
      const failedExit = !!exitSignal || (exitCode !== null && exitCode !== 0);

      // Resume of a session the CLI no longer has: retry once with a new one,
      // but only when nothing reached the caller yet.
      if (
        c.canRetrySession && !yieldedAnything && !timedOut && !spawnError &&
        (parsedCode === "session_missing" || SESSION_MISSING_RX.test(stderr))
      ) {
        return { retryWithNewSession: true };
      }

      c.emitRunInfo(runInfoNow());
      const info = parser.runInfo();
      const resetsAtMs = info.rateLimit?.resetsAt;
      const ctx: CliErrorContext = {
        ...(info.apiKeySource ? { apiKeySource: info.apiKeySource } : {}),
        ...(typeof resetsAtMs === "number" ? { resetsAt: Math.floor(resetsAtMs / 1000) } : {}),
      };
      const tail = stderrTail(stderr);

      if (timedOut) throw c.fail(parsedCode ?? "timeout", timedOut, ctx, tail);
      if (spawnError) {
        const notFound = spawnErrorCode === "ENOENT" || /ENOENT/.test(spawnError);
        throw c.fail(
          parsedCode ?? (notFound ? "not_found" : "unknown"),
          `Failed to start ${label}: ${redactSecrets(spawnError)}.` +
          (notFound ? notFoundHint(this.kind, c.requestedName, c.platform) : ` Run \`${c.requestedName} --version\` in your terminal to verify the CLI is installed.`),
          ctx
        );
      }
      if (failedExit) {
        const how = exitSignal ? `was stopped by ${exitSignal}` : `exited with code ${exitCode}`;
        let msg = `${label} ${how}${yieldedAnything ? " before finishing its reply" : ""}.`;
        if (inBand) msg += ` ${redactSecrets(inBand)}`;
        const unknownOption = UNKNOWN_OPTION_RX.test(stderr);
        if (unknownOption) msg += ` It may be too old for the safety flags ogstack passes — update it and try again.`;
        throw c.fail(parsedCode ?? (unknownOption ? "unknown_option" : "unknown"), msg, ctx, tail);
      }
      if (inBand) throw c.fail(parsedCode ?? "unknown", `${label} reported an error: ${redactSecrets(inBand)}`, ctx, tail);
      if (!yieldedAnything) {
        const diag = parser.diagnostics().slice(-3).map(redactSecrets).join("\n");
        throw c.fail(parsedCode ?? "unknown", `${label} finished without a reply.${diag ? `\n\n${diag}` : ""}`, ctx, tail);
      }

      const usage = parser.usage();
      if (usage) { try { request.onUsage?.(usage); } catch { /* ignore */ } }
      c.reportStop({ reason: parser.stopReason() ?? "complete" });
      return { retryWithNewSession: false };
    } finally {
      if (idleTimer) window.clearTimeout(idleTimer);
      window.clearTimeout(totalTimer);
      if (closeWaitTimer) window.clearTimeout(closeWaitTimer);
      signal?.removeEventListener("abort", onAbort);
      // Consumer stopped early, error, abort, timeout or a forced finish: make sure it dies.
      if (!closed) terminate();
    }
  }
}
