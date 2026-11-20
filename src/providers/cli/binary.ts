import type { CliKind } from "./types";
import { isDesktop } from "../platform";
import { geminiSupportsStreamJson } from "./parsers";
import { buildWindowsShimInvocation, isWindowsShim } from "./windows";

// Binary lookup and input validation for the CLI providers. Security-sensitive:
// see docs/api/cli-providers.md before changing anything here.

declare const require: ((m: string) => unknown) | undefined;

export const BINARY_NAMES: Record<CliKind, string> = {
  "claude-cli": "claude",
  "codex-cli": "codex",
  "gemini-cli": "gemini",
};

export const CLI_LABELS: Record<CliKind, string> = {
  "claude-cli": "Claude Code CLI",
  "codex-cli": "Codex CLI",
  "gemini-cli": "Gemini CLI",
};

export const INSTALL_HINTS: Record<CliKind, string> = {
  "claude-cli": "npm install -g @anthropic-ai/claude-code",
  "codex-cli": "npm install -g @openai/codex",
  "gemini-cli": "npm install -g @google/gemini-cli",
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

// We spawn with shell:false, so spaces, quotes, backslashes and `&` in a path
// are plain characters, not syntax. Only reject what can never be a real path
// or could smuggle a second line: NUL, CR, LF, and absurd lengths. (The Windows
// `.cmd` route through cmd.exe escapes everything; see buildWindowsShimInvocation.)
export const MAX_CLI_PATH_LENGTH = 1024;
const MODEL_NAME_RX = /^[a-zA-Z0-9._:\-/]{1,80}$/;

export function isSafeCliPath(path: string): boolean {
  if (typeof path !== "string") return false;
  if (path.length === 0) return true; // empty = use PATH default, OK
  if (path.length > MAX_CLI_PATH_LENGTH) return false;
  return !/[\0\r\n]/.test(path);
}

// Model names are passed as argv values and, on Windows, through cmd.exe. Keep
// the strict allowlist: it is what makes the cmd.exe route safe by construction.
export function isSafeModelName(model: string): boolean {
  if (typeof model !== "string") return false;
  if (model.length === 0) return true; // empty = use CLI's default
  return MODEL_NAME_RX.test(model);
}

// ---------------------------------------------------------------------------
// Node access (Obsidian desktop exposes require; mobile does not)
// ---------------------------------------------------------------------------

type Listener = (...args: unknown[]) => void;
interface EmitterLike {
  on(event: string, cb: Listener): unknown;
}
export interface SpawnedProc extends EmitterLike {
  pid?: number;
  stdout: EmitterLike | null;
  stderr: EmitterLike | null;
  stdin: (EmitterLike & { write(data: string): unknown; end(): unknown }) | null;
  kill(signal?: string): unknown;
}

export interface ChildProcessModule {
  spawn(cmd: string, args: string[], opts?: Record<string, unknown>): SpawnedProc;
}

function nodeRequire(): ((m: string) => unknown) | null {
  if (typeof require !== "undefined") return require;
  const w = (typeof window !== "undefined" ? window : {}) as { require?: (m: string) => unknown };
  return w.require ?? null;
}

// Loaded lazily, only when a CLI turn actually starts (never at module load), so
// the plugin still loads on mobile where Node built-ins do not exist. esbuild
// leaves `require("child_process")` alone (builtin modules are external).
export function getChildProcess(): ChildProcessModule {
  const req = nodeRequire();
  if (!req || !isDesktop()) throw new Error("Node.js child_process is not available in this Obsidian build");
  try {
    return req("child_process") as ChildProcessModule;
  } catch {
    throw new Error("Node.js child_process is not available in this Obsidian build");
  }
}


// ---------------------------------------------------------------------------
// Discovery: where is the CLI? (A5, A20)
// ---------------------------------------------------------------------------

/** How a CLI binary was located. */
export type CliBinarySource = "custom" | "path" | "known-folder" | "login-shell";

/** A located CLI binary and how it was found. */
export interface FoundCli {
  path: string;
  source: CliBinarySource;
}

/** Test seams for discovery; every field defaults to the real machine. */
export interface DiscoveryDeps {
  platform?: string;
  env?: Record<string, string | undefined>;
  home?: string;
  /** True for an existing regular file. */
  isFile?: (p: string) => boolean;
  /** File text, or null when unreadable. */
  readText?: (p: string) => string | null;
  /** Names inside a folder, or [] when unreadable. */
  listDir?: (p: string) => string[];
  /** Extra folders searched after PATH (default: the folders the last Detect found). */
  extraDirs?: readonly string[];
}

interface SysDeps {
  platform: string;
  env: Record<string, string | undefined>;
  home: string;
  isFile(p: string): boolean;
  readText(p: string): string | null;
  listDir(p: string): string[];
  extraDirs: readonly string[];
}

interface FsLike {
  statSync(p: string): { isFile(): boolean; isDirectory(): boolean };
  readFileSync(p: string, enc: string): string;
  readdirSync(p: string): string[];
}
interface OsLike {
  homedir(): string;
}

export const CLI_TROUBLESHOOTING_URL = "https://github.com/uvesarshad/ostack/blob/main/docs/user/cli-troubleshooting.md";

function envGet(env: Record<string, string | undefined>, name: string): string | undefined {
  const upper = name.toUpperCase();
  for (const k of Object.keys(env)) {
    if (k.toUpperCase() === upper) {
      const v = env[k];
      return typeof v === "string" && v !== "" ? v : undefined;
    }
  }
  return undefined;
}

// Folders found by the last Detect click (login-shell probe). Memory only, this session.
let sessionLoginShellDirs: string[] = [];

/** Folders the last login-shell probe found in this session (empty until Detect is used). */
export function getLoginShellDirs(): readonly string[] {
  return sessionLoginShellDirs;
}

/** Remember folders from a login-shell probe for this session. */
export function rememberLoginShellDirs(dirs: readonly string[]): void {
  sessionLoginShellDirs = dirs.filter((d) => typeof d === "string" && d !== "");
}

function nodeFs(): FsLike | null {
  const req = nodeRequire();
  if (!req) return null;
  try { return req("fs") as FsLike; } catch { return null; }
}

function systemDeps(over: DiscoveryDeps = {}): SysDeps {
  const env = over.env ?? (typeof process !== "undefined" ? process.env : {});
  const platform = over.platform ?? (typeof process !== "undefined" ? process.platform : "");
  const fs = nodeFs();
  let home = over.home;
  if (home === undefined) {
    const req = nodeRequire();
    try { home = req ? (req("os") as OsLike).homedir() : ""; } catch { home = ""; }
    if (!home) home = envGet(env, "HOME") ?? envGet(env, "USERPROFILE") ?? "";
  }
  return {
    platform,
    env,
    home,
    isFile: over.isFile ?? ((p) => { try { return fs ? fs.statSync(p).isFile() : false; } catch { return false; } }),
    readText: over.readText ?? ((p) => { try { return fs ? fs.readFileSync(p, "utf8") : null; } catch { return null; } }),
    listDir: over.listDir ?? ((p) => { try { return fs ? fs.readdirSync(p) : []; } catch { return []; } }),
    extraDirs: over.extraDirs ?? sessionLoginShellDirs,
  };
}

function joinPath(platform: string, ...parts: string[]): string {
  const sep = platform === "win32" ? "\\" : "/";
  return parts
    .filter((p) => p !== "")
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, "") || p : p.replace(/^[\\/]+|[\\/]+$/g, "")))
    .join(sep);
}

function isPathLike(p: string): boolean {
  return p.includes("/") || p.includes("\\");
}

// File names to try for `name` in one folder. Windows: native `.exe` first, then
// `.com`, then the batch shims (`.bat`, `.cmd`), so a native binary beats an npm shim (A20).
function fileNames(name: string, d: SysDeps): string[] {
  if (d.platform !== "win32") return [name];
  const pathext = (envGet(d.env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";").map((e) => e.trim()).filter(Boolean);
  const rest = pathext.filter((e) => ![".exe", ".com"].includes(e.toLowerCase()));
  return [".exe", ".com", ...rest].map((ext) => name + ext);
}

function searchDirs(name: string, dirs: readonly string[], d: SysDeps): string | null {
  // Names outer, folders inner: a native `.exe` anywhere beats a `.cmd` earlier in the list.
  for (const fileName of fileNames(name, d)) {
    for (const dir of dirs) {
      if (!dir) continue;
      const candidate = joinPath(d.platform, dir, fileName);
      if (d.isFile(candidate)) return candidate;
    }
  }
  return null;
}

function pathDirs(d: SysDeps): string[] {
  const sep = d.platform === "win32" ? ";" : ":";
  return (envGet(d.env, "PATH") ?? "").split(sep).filter(Boolean);
}

function resolveExplicit(p: string, d: SysDeps): string | null {
  if (d.isFile(p)) return p;
  if (d.platform === "win32") {
    for (const ext of (envGet(d.env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";")) {
      if (ext && d.isFile(p + ext)) return p + ext;
    }
  }
  return null;
}

function versionParts(v: string): number[] {
  return v.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
}

function compareVersions(a: string, b: string): number {
  const x = versionParts(a);
  const y = versionParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// `bin` folders of the nvm-installed Node versions worth trying: the one the
// default alias points at, then the highest installed version.
function nvmBinFolders(d: SysDeps): string[] {
  const root = envGet(d.env, "NVM_DIR") ?? joinPath(d.platform, d.home, ".nvm");
  const versionsDir = joinPath(d.platform, root, "versions", "node");
  const installed = d.listDir(versionsDir).filter((v) => /^v?\d+(\.\d+)*$/.test(v)).sort((a, b) => compareVersions(b, a));
  if (installed.length === 0) return [];
  const out: string[] = [];
  const add = (v: string | undefined): void => {
    if (!v) return;
    const dir = joinPath(d.platform, versionsDir, v, "bin");
    if (!out.includes(dir)) out.push(dir);
  };

  // Follow the default alias (a version, or another alias name) a few steps.
  let alias = "default";
  for (let hop = 0; hop < 4; hop++) {
    const text = d.readText(joinPath(d.platform, root, "alias", ...alias.split("/")));
    const value = text ? (text.trim().split(/\r?\n/)[0] ?? "").trim() : "";
    if (!value) break;
    if (/^v?\d+(\.\d+){0,2}$/.test(value)) {
      const want = value.replace(/^v/, "");
      add(installed.find((v) => {
        const have = v.replace(/^v/, "");
        return have === want || have.startsWith(`${want}.`);
      }));
      break;
    }
    alias = value;
  }
  add(installed[0]);
  return out;
}

/**
 * Well-known install folders for one CLI, in search order (A5, A20). Existence
 * is not checked here. macOS/Linux: the native-installer and package-manager
 * folders; Windows: the native installer and npm global folders.
 */
export function knownCliFolders(kind: CliKind, over: DiscoveryDeps = {}): string[] {
  const d = systemDeps(over);
  const j = (...parts: string[]): string => joinPath(d.platform, ...parts);
  const out: string[] = [];
  const add = (p: string): void => { if (p && !out.includes(p)) out.push(p); };

  if (d.platform === "win32") {
    const profile = envGet(d.env, "USERPROFILE") ?? d.home;
    const local = envGet(d.env, "LOCALAPPDATA");
    const roaming = envGet(d.env, "APPDATA");
    if (profile) add(j(profile, ".local", "bin"));
    if (kind === "claude-cli" && local) add(j(local, "Claude"));
    if (roaming) add(j(roaming, "npm"));
    return out;
  }

  if (d.home) {
    add(j(d.home, ".local", "bin"));
    if (kind === "claude-cli") add(j(d.home, ".claude", "local"));
  }
  add("/opt/homebrew/bin");
  add("/usr/local/bin");
  if (d.home) {
    add(j(d.home, ".npm-global", "bin"));
    add(j(d.home, ".bun", "bin"));
    add(j(d.home, ".volta", "bin"));
  }
  for (const dir of nvmBinFolders(d)) add(dir);
  return out;
}

/**
 * Locate a CLI binary without running anything. Order: the user's configured
 * path (`source: "custom"`), then PATH, then folders from this session's Detect
 * (login shell), then the well-known install folders. Null when nothing exists.
 * A configured path that does not exist is not replaced by a guess: it returns null.
 */
export function findCliBinary(kind: CliKind, configured = "", over: DiscoveryDeps = {}): FoundCli | null {
  const d = systemDeps(over);
  const name = BINARY_NAMES[kind];
  const custom = (configured ?? "").trim();
  if (custom) {
    const hit = isPathLike(custom) ? resolveExplicit(custom, d) : searchDirs(custom, pathDirs(d), d);
    return hit ? { path: hit, source: "custom" } : null;
  }
  const onPath = searchDirs(name, pathDirs(d), d);
  if (onPath) return { path: onPath, source: "path" };
  const viaShell = searchDirs(name, d.extraDirs, d);
  if (viaShell) return { path: viaShell, source: "login-shell" };
  const known = searchDirs(name, knownCliFolders(kind, over), d);
  return known ? { path: known, source: "known-folder" } : null;
}

const NAME_TO_KIND: Record<string, CliKind> = { claude: "claude-cli", codex: "codex-cli", gemini: "gemini-cli" };

/**
 * True when `path` is clearly another CLI's binary: its file name is `claude`,
 * `codex` or `gemini` (optionally `.exe`/`.cmd`/`.bat`, any case) but not the
 * name of `kind` (A4). Any other file name is accepted (wrappers, renamed copies).
 */
export function isPathForOtherCli(kind: CliKind, path: string): boolean {
  const base = (typeof path === "string" ? path : "").trim().split(/[\\/]/).pop() ?? "";
  const name = base.toLowerCase().replace(/\.(exe|cmd|bat)$/, "");
  const owner = NAME_TO_KIND[name];
  return owner !== undefined && owner !== kind;
}

// Helper for the pre-flight check: true iff `resolveBinary(name)` returned an
// actually-existing file. We call existsSync ourselves because resolveBinary
// returns the input unchanged when it can't find anything, which we can't
// distinguish from "found exactly the bare name in cwd".
export function binaryExistsOnPath(name: string): boolean {
  const req = nodeRequire();
  if (!req) return true; // can't verify: assume yes, let spawn try
  let fs: { existsSync(p: string): boolean };
  try { fs = req("fs") as { existsSync(p: string): boolean }; } catch { return true; }
  const resolved = resolveBinary(name);
  // Bare name resolved unchanged: not found.
  if (resolved === name && !name.includes("/") && !name.includes("\\")) return false;
  try { return fs.existsSync(resolved); } catch { return false; }
}

// Resolve an executable ourselves: PATH, then this session's Detect folders,
// then the well-known install folders. This replaces `shell: true`, which would
// otherwise re-interpret arguments via cmd.exe and open us up to command
// injection through cliPath / --model values. Returns the input unchanged when
// nothing is found, so spawn surfaces the ENOENT.
export function resolveBinary(binary: string): string {
  if (!nodeRequire()) return binary;
  const d = systemDeps();
  if (isPathLike(binary)) return resolveExplicit(binary, d) ?? binary;

  const onPath = searchDirs(binary, pathDirs(d), d);
  if (onPath) return onPath;
  const kind = NAME_TO_KIND[binary.toLowerCase()];
  if (!kind) return binary;
  const viaShell = searchDirs(binary, d.extraDirs, d);
  if (viaShell) return viaShell;
  return searchDirs(binary, knownCliFolders(kind), d) ?? binary;
}

// ---------------------------------------------------------------------------
// Short-lived child processes (status checks, login-shell probe)
// ---------------------------------------------------------------------------

export interface CaptureResult {
  /** Exit code, or null when the process was killed or never started. */
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Spawn failure message (for example ENOENT). */
  error?: string;
}

export interface CaptureOptions {
  env?: Record<string, string>;
  timeoutMs: number;
  windowsVerbatimArguments?: boolean;
  /** Stop collecting after this many characters per stream (default 64 Ki). */
  maxChars?: number;
}

/**
 * Run a program to completion with no shell and no stdin, collecting its
 * output, and kill it after `timeoutMs`. Never throws.
 */
export function captureProcess(cp: ChildProcessModule, file: string, args: string[], opts: CaptureOptions): Promise<CaptureResult> {
  return new Promise<CaptureResult>((resolve) => {
    const max = opts.maxChars ?? 65_536;
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let timer: number | null = null;
    const finish = (code: number | null, error?: string): void => {
      if (settled) return;
      settled = true;
      if (timer !== null) window.clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, ...(error ? { error } : {}) });
    };

    const spawnOpts: Record<string, unknown> = { shell: false, stdio: ["ignore", "pipe", "pipe"], windowsHide: true };
    if (opts.env) spawnOpts.env = opts.env;
    if (opts.windowsVerbatimArguments) spawnOpts.windowsVerbatimArguments = true;

    let proc: SpawnedProc;
    try {
      proc = cp.spawn(file, args, spawnOpts);
    } catch (err: unknown) {
      finish(null, (err as Error).message);
      return;
    }
    timer = window.setTimeout(() => {
      timedOut = true;
      try { proc.kill(); } catch { /* already gone */ }
      finish(null);
    }, opts.timeoutMs);
    proc.stdout?.on("data", (chunk) => { if (stdout.length < max) stdout += String(chunk); });
    proc.stderr?.on("data", (chunk) => { if (stderr.length < max) stderr += String(chunk); });
    proc.on("error", (err) => finish(null, err instanceof Error ? err.message : "spawn failed"));
    proc.on("close", (code) => finish(typeof code === "number" ? code : null));
  });
}

export interface CaptureCommandOptions {
  /** The scrubbed child environment (buildChildEnv). */
  env: Record<string, string>;
  timeoutMs: number;
  platform: string;
  /** The caller's ComSpec value, for the Windows shim route. */
  comspec?: string;
}

/**
 * `captureProcess` for one of the CLIs' own commands: a Windows .cmd/.bat
 * shim goes through cmd.exe with verbatim arguments (same route as a run),
 * everything else is spawned directly. No shell, no stdin. Never throws.
 */
export async function captureCliCommand(
  cp: ChildProcessModule,
  binary: string,
  args: string[],
  opts: CaptureCommandOptions
): Promise<CaptureResult> {
  if (opts.platform === "win32" && isWindowsShim(binary)) {
    try {
      const inv = buildWindowsShimInvocation(binary, args, opts.comspec || "cmd.exe");
      return await captureProcess(cp, inv.file, inv.args, { env: opts.env, timeoutMs: opts.timeoutMs, windowsVerbatimArguments: true });
    } catch (err: unknown) {
      return { code: null, stdout: "", stderr: "", timedOut: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return captureProcess(cp, binary, args, { env: opts.env, timeoutMs: opts.timeoutMs });
}

// ---------------------------------------------------------------------------
// Gemini CLI: structured-output support (A18)
// ---------------------------------------------------------------------------
// Gemini CLI is not installed on the development machine, so support for
// `--output-format stream-json` is read from `gemini --help` at run time: once
// per binary path, remembered in memory for the session. The run and the
// status card share this one probe.

/** Cap on the `--help` probe. */
export const GEMINI_PROBE_TIMEOUT_MS = 10_000;

const geminiProbeResults = new Map<string, boolean>();
const geminiProbeInflight = new Map<string, Promise<boolean>>();

/** The remembered probe result for this binary, or undefined when it has not been probed (or the probe was inconclusive). */
export function peekGeminiStructuredOutput(binary: string): boolean | undefined {
  return geminiProbeResults.get(binary);
}

/**
 * Does this Gemini binary list `--output-format stream-json`? `capture` runs
 * `<gemini> --help` (callers supply their own scrubbed environment and
 * timeout). A timeout or spawn failure counts as "not supported" for this run
 * but is not remembered, so the next run asks again.
 */
export function detectGeminiStructuredOutput(binary: string, capture: () => Promise<CaptureResult>): Promise<boolean> {
  const known = geminiProbeResults.get(binary);
  if (known !== undefined) return Promise.resolve(known);
  const running = geminiProbeInflight.get(binary);
  if (running) return running;
  const promise = capture()
    .then((r) => {
      const text = `${r.stdout}\n${r.stderr}`;
      if (r.timedOut || r.error || !text.trim()) return false;
      const supported = geminiSupportsStreamJson(text);
      geminiProbeResults.set(binary, supported);
      return supported;
    })
    .catch(() => false)
    .finally(() => { geminiProbeInflight.delete(binary); });
  geminiProbeInflight.set(binary, promise);
  return promise;
}

/** Forget remembered Gemini probes (tests). */
export function clearGeminiProbeCache(): void {
  geminiProbeResults.clear();
  geminiProbeInflight.clear();
}

export interface LoginShellProbeOptions {
  childProcess?: ChildProcessModule;
  env?: Record<string, string | undefined>;
  platform?: string;
  timeoutMs?: number;
  /** Test seam: true for an existing folder (default: a real directory check). */
  isDir?: (p: string) => boolean;
}

export const LOGIN_SHELL_TIMEOUT_MS = 5_000;
const MAX_LOGIN_SHELL_DIRS = 100;

/**
 * Ask the user's login shell for its PATH (`$SHELL -l -c 'printenv PATH'`:
 * non-interactive, so rc files meant for interactive use do not run), because
 * an Obsidian started from the Dock does not inherit it. Runs only when the
 * user clicks Detect. Returns the existing absolute folders in order and
 * remembers them for this session (searched by `resolveBinary`). macOS and
 * Linux only; returns [] elsewhere or on any failure.
 */
export async function probeLoginShellPath(opts: LoginShellProbeOptions = {}): Promise<string[]> {
  const platform = opts.platform ?? (typeof process !== "undefined" ? process.platform : "");
  if (platform === "win32") return [];
  const env = opts.env ?? (typeof process !== "undefined" ? process.env : {});
  let cp: ChildProcessModule;
  try { cp = opts.childProcess ?? getChildProcess(); } catch { return []; }

  const configured = envGet(env, "SHELL") ?? "";
  const shell = configured.startsWith("/") && isSafeCliPath(configured) ? configured : platform === "darwin" ? "/bin/zsh" : "/bin/sh";
  const childEnv: Record<string, string> = {};
  for (const key of ["HOME", "USER", "LOGNAME", "SHELL", "LANG", "TERM"]) {
    const v = envGet(env, key);
    if (v) childEnv[key] = v;
  }
  const result = await captureProcess(cp, shell, ["-l", "-c", "printenv PATH"], {
    env: childEnv,
    timeoutMs: opts.timeoutMs ?? LOGIN_SHELL_TIMEOUT_MS,
  });
  if (result.code !== 0) return [];

  // Profile scripts may print banners first; PATH is the last non-empty line.
  const line = result.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() ?? "";
  const fs = nodeFs();
  const isDir = opts.isDir ?? ((p: string) => { try { return fs ? fs.statSync(p).isDirectory() : false; } catch { return false; } });
  const dirs: string[] = [];
  for (const part of line.split(":")) {
    if (!part.startsWith("/") || /[\0\r\n]/.test(part) || dirs.includes(part)) continue;
    if (isDir(part)) dirs.push(part);
    if (dirs.length >= MAX_LOGIN_SHELL_DIRS) break;
  }
  rememberLoginShellDirs(dirs);
  return dirs;
}

/**
 * Bullet-list help shown when the CLI binary can't be found (A5): install,
 * verify, OS-specific PATH advice, where to set the path, and the
 * troubleshooting page. Used by run.ts for the not-found error.
 */
export function notFoundHint(kind: CliKind, requestedName: string, platform: string): string {
  const lines = [
    `Install: run \`${INSTALL_HINTS[kind]}\` (or the CLI's own installer) in your terminal.`,
    `Verify: \`${requestedName} --version\` should work in a fresh terminal.`,
  ];
  if (platform === "darwin") {
    lines.push(
      `Obsidian started from the Dock doesn't see your terminal's PATH: open Settings → ogstack and click Detect, or paste the full path (run \`which ${requestedName}\` in Terminal).`
    );
  } else if (platform === "win32") {
    lines.push(
      `Already installed? Quit and reopen Obsidian: apps keep the PATH they started with, so a newly installed CLI isn't visible until you restart. Or paste the full path (run \`where ${requestedName}\` in a terminal) in Settings → ogstack.`
    );
  } else {
    lines.push(
      `Already installed? Quit and reopen Obsidian so it picks up your current PATH, or paste the full path (run \`which ${requestedName}\` in a terminal) in Settings → ogstack.`
    );
  }
  lines.push(`More help: ${CLI_TROUBLESHOOTING_URL}`);
  return `\n${lines.map((l) => `\n• ${l}`).join("")}`;
}
