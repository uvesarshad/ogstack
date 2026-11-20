import type { LLMProvider, LLMRequest, StopInfo } from "../provider-interface";
import { buildArgs } from "./args";
import {
  BINARY_NAMES,
  CLI_LABELS,
  INSTALL_HINTS,
  MAX_CLI_PATH_LENGTH,
  binaryExistsOnPath,
  getChildProcess,
  isSafeCliPath,
  isSafeModelName,
  resolveBinary,
  type ChildProcessModule,
  type SpawnedProc,
} from "./binary";
import { buildChildEnv } from "./env";
import { CliError, UNKNOWN_OPTION_RX, redactSecrets, stderrTail } from "./errors";
import { createOutputParser } from "./parsers";
import { buildPrompt } from "./prompt";
import { resolveCliRunOptions, type CliKind, type CliRunOptions } from "./types";
import { buildWindowsShimInvocation, isWindowsShim } from "./windows";

// CliProvider: runs one CLI turn as a child process and streams its reply.
// Trust boundary, flags and lifecycle rules: docs/api/cli-providers.md.

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export interface CliProviderOptions {
  /** Kill the CLI when it prints nothing (stdout or stderr) for this long. */
  idleTimeoutMs?: number;
  /** Hard cap on one run. */
  totalTimeoutMs?: number;
  /** Time between SIGTERM and SIGKILL. */
  killGraceMs?: number;
  // Injection points (tests; defaults use Node/Electron).
  childProcess?: ChildProcessModule;
  platform?: string;
  env?: Record<string, string | undefined>;
  resolveBinary?: (name: string) => string;
  binaryExists?: (resolved: string, requested: string) => boolean;
  processKill?: (pid: number, signal: string) => void;
}

export const DEFAULT_IDLE_TIMEOUT_MS = 180_000;
export const DEFAULT_TOTAL_TIMEOUT_MS = 900_000;
export const DEFAULT_KILL_GRACE_MS = 3_000;

function abortError(): Error {
  const e = new Error("The operation was aborted.");
  e.name = "AbortError";
  return e;
}

function dirOf(file: string): string | undefined {
  const i = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return i > 0 ? file.slice(0, i) : undefined;
}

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
    const signal = request.signal;
    let stopReported = false;
    const reportStop = (info: StopInfo): void => {
      if (stopReported) return;
      stopReported = true;
      try { request.onStop?.(info); } catch { /* caller bug — never break the stream */ }
    };
    const fail = (body: string): CliError => {
      reportStop({ reason: "error", message: body });
      return new CliError(body);
    };

    if (signal?.aborted) {
      reportStop({ reason: "aborted" });
      throw abortError();
    }

    let cp: ChildProcessModule;
    try {
      cp = this.options.childProcess ?? getChildProcess();
    } catch (err: unknown) {
      throw fail((err as Error).message);
    }

    if (!isSafeCliPath(this.cliPath)) {
      throw fail(`Invalid CLI path — it must be a single line under ${MAX_CLI_PATH_LENGTH} characters. Configure in Settings → ogstack.`);
    }
    if (!isSafeModelName(this.model)) {
      throw fail(`Unsafe model name "${this.model}" — allowed: letters, digits, ._:-/`);
    }

    const platform = this.options.platform ?? (typeof process !== "undefined" ? process.platform : "");
    const resolve = this.options.resolveBinary ?? resolveBinary;
    const exists = this.options.binaryExists ?? ((resolved: string) => binaryExistsOnPath(resolved));

    const requestedName = this.cliPath || BINARY_NAMES[this.kind];
    const binary = resolve(requestedName);
    const isBareName = !requestedName.includes("/") && !requestedName.includes("\\");
    const looksUnresolved = isBareName && binary === requestedName;
    if (looksUnresolved && !exists(binary, requestedName)) {
      throw fail(
        `Could not find "${requestedName}" on PATH. ` +
        `\n\n• Install: run \`${INSTALL_HINTS[this.kind]}\` (or the CLI's own installer) in your terminal.` +
        `\n• Verify: \`${requestedName} --version\` should work in a fresh terminal.` +
        `\n• Already installed? Quit and reopen Obsidian — GUI apps cache PATH at launch on Windows/macOS, so a newly-installed CLI isn't visible until you restart.` +
        `\n• Custom location: set the absolute path in Settings → ogstack → CLI binary path.`
      );
    }

    // Wave-0 bridge: write flags only for an agent run with a write policy.
    // (Changing in this job: args are rebuilt from the full run options.)
    const allowWrites = this.runOptions.purpose === "agent" && this.runOptions.writePolicy !== null;
    const cliArgs = buildArgs(this.kind, this.model, allowWrites);
    const prompt = buildPrompt(request);

    const isWin = platform === "win32";
    let file = binary;
    let args = cliArgs;
    const spawnOpts: Record<string, unknown> = {
      // shell:false (explicit): argv goes straight to the OS, no shell parsing.
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      // POSIX: own process group, so a kill reaches tools the CLI started.
      detached: !isWin,
      env: buildChildEnv(this.kind, this.options.env ?? (typeof process !== "undefined" ? process.env : {}), {
        platform,
        binaryDir: binary === requestedName && isBareName ? undefined : dirOf(binary),
        maxOutputTokens: request.maxOutputTokens,
      }),
    };
    // cwd is the vault root so the CLI sees the user's notes, not the
    // Obsidian app install directory it would inherit from our process.
    if (this.cwd) spawnOpts.cwd = this.cwd;

    if (isWin && isWindowsShim(binary)) {
      try {
        const srcEnv = this.options.env ?? (typeof process !== "undefined" ? process.env : {});
        const comspecKey = Object.keys(srcEnv).find((k) => k.toUpperCase() === "COMSPEC");
        const comspec = comspecKey ? srcEnv[comspecKey] : undefined;
        const inv = buildWindowsShimInvocation(binary, cliArgs, comspec || "cmd.exe");
        file = inv.file;
        args = inv.args;
        spawnOpts.windowsVerbatimArguments = true;
      } catch (err: unknown) {
        throw fail((err as Error).message);
      }
    }

    let proc: SpawnedProc;
    try {
      proc = cp.spawn(file, args, spawnOpts);
    } catch (err: unknown) {
      throw fail(`Failed to start ${label}: ${(err as Error).message}. Run \`${requestedName} --version\` in your terminal to verify the CLI is installed.`);
    }

    const parser = createOutputParser(this.kind);
    const queue: string[] = [];
    let done = false;
    let closed = false;
    let aborted = false;
    let timedOut: string | null = null;
    let spawnError: string | null = null;
    let exitCode: number | null = null;
    let exitSignal = null as string | null;
    let stderr = "";
    let resolver: (() => void) | null = null;
    const wake = (): void => { const r = resolver; resolver = null; r?.(); };

    const processKill = this.options.processKill
      ?? ((pid: number, sig: string) => { (process as unknown as { kill(p: number, s: string): void }).kill(pid, sig); });

    const killTree = (sig: "SIGTERM" | "SIGKILL"): void => {
      const pid = proc.pid;
      if (isWin && typeof pid === "number") {
        // taskkill /T walks the tree (cmd.exe → node → tools); /F forces it.
        try {
          const k = cp.spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { shell: false, windowsHide: true, stdio: "ignore" });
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

    let graceTimer: number | null = null;
    let terminating = false;
    const terminate = (): void => {
      if (closed || terminating) return;
      terminating = true;
      killTree("SIGTERM");
      graceTimer = window.setTimeout(() => { if (!closed) killTree("SIGKILL"); }, this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS);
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

    proc.stdout?.on("data", (chunk: unknown) => {
      resetIdle();
      for (const t of parser.push(String(chunk))) queue.push(t);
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
      spawnError = (err as Error)?.message ?? String(err);
      done = true;
      wake();
    });
    // `close` fires after stdout/stderr are drained — `exit` can fire before.
    proc.on("close", (code: unknown, sig: unknown) => {
      closed = true;
      if (graceTimer) window.clearTimeout(graceTimer);
      exitCode = typeof code === "number" ? code : null;
      exitSignal = typeof sig === "string" ? sig : null;
      for (const t of parser.flush()) queue.push(t);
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
    let finishedNormally = false;
    try {
      while (true) {
        if (aborted) break;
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
        reportStop({ reason: "aborted" });
        throw abortError();
      }

      const tail = stderrTail(stderr);
      const withTail = (msg: string): string => (tail ? `${msg}\n\n${tail}` : msg);

      if (timedOut) throw fail(withTail(timedOut));
      if (spawnError) {
        throw fail(`Failed to start ${label}: ${redactSecrets(spawnError)}. Run \`${requestedName} --version\` in your terminal to verify the CLI is installed.`);
      }
      if (exitSignal || (exitCode !== null && exitCode !== 0)) {
        const how = exitSignal ? `was stopped by ${exitSignal}` : `exited with code ${exitCode}`;
        let msg = `${label} ${how}${yieldedAnything ? " before finishing its reply" : ""}.`;
        const inBand = parser.fatalError();
        if (inBand) msg += ` ${redactSecrets(inBand)}`;
        if (UNKNOWN_OPTION_RX.test(stderr)) {
          msg += ` It may be too old for the safety flags ogstack passes — update it and try again.`;
        }
        throw fail(withTail(msg));
      }
      const inBand = parser.fatalError();
      if (inBand) throw fail(withTail(`${label} reported an error: ${redactSecrets(inBand)}`));
      if (!yieldedAnything) {
        const diag = parser.diagnostics().slice(-3).map(redactSecrets).join("\n");
        throw fail(withTail(`${label} finished without a reply.${diag ? `\n\n${diag}` : ""}`));
      }

      const usage = parser.usage();
      if (usage) { try { request.onUsage?.(usage); } catch { /* ignore */ } }
      reportStop({ reason: parser.stopReason() ?? "complete" });
      finishedNormally = true;
    } finally {
      if (idleTimer) window.clearTimeout(idleTimer);
      window.clearTimeout(totalTimer);
      signal?.removeEventListener("abort", onAbort);
      // Consumer stopped early, error, abort or timeout: make sure it dies.
      if (!closed) terminate();
      if (!finishedNormally && !stopReported) reportStop({ reason: "aborted" });
    }
  }
}
