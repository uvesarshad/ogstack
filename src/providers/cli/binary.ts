import type { CliKind } from "./types";
import { isDesktop } from "../platform";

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

interface FsModule {
  existsSync(p: string): boolean;
}
interface PathModule {
  join(...parts: string[]): string;
  isAbsolute(p: string): boolean;
}

// Helper for the pre-flight check: true iff `resolveBinary(name)` returned an
// actually-existing file. We call existsSync ourselves because resolveBinary
// returns the input unchanged when it can't find anything, which we can't
// distinguish from "found exactly the bare name in cwd".
export function binaryExistsOnPath(name: string): boolean {
  const req = nodeRequire();
  if (!req) return true; // can't verify — assume yes, let spawn try
  let fs: FsModule;
  try { fs = req("fs") as FsModule; } catch { return true; }
  const resolved = resolveBinary(name);
  // Bare name resolved unchanged → not found.
  if (resolved === name && !name.includes("/") && !name.includes("\\")) return false;
  try { return fs.existsSync(resolved); } catch { return false; }
}

// Resolve an executable by walking PATH × PATHEXT (Windows) ourselves. This
// replaces `shell: true`, which would otherwise re-interpret arguments via
// cmd.exe and open us up to command injection through cliPath / --model values.
export function resolveBinary(binary: string): string {
  const req = nodeRequire();
  if (!req) return binary;

  let fs: FsModule;
  let path: PathModule;
  try {
    fs = req("fs") as FsModule;
    path = req("path") as PathModule;
  } catch {
    return binary;
  }

  if (path.isAbsolute(binary) || binary.includes("/") || binary.includes("\\")) {
    if (fs.existsSync(binary)) return binary;
    if (typeof process !== "undefined" && process.platform === "win32") {
      const exts = (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";");
      for (const ext of exts) {
        const candidate = binary + ext;
        if (fs.existsSync(candidate)) return candidate;
      }
    }
    return binary;
  }

  if (typeof process === "undefined") return binary;
  const pathSep = process.platform === "win32" ? ";" : ":";
  const dirs = (process.env.PATH ?? process.env.Path ?? "").split(pathSep).filter(Boolean);
  const exts = process.platform === "win32"
    ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")
    : [""];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, binary + ext);
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // permission errors on individual dirs — keep walking
      }
    }
  }
  return binary; // not found — let spawn surface the ENOENT
}

/**
 * Bullet-list help shown when the CLI binary can't be found (A5): install,
 * verify, OS-specific PATH advice, and where to set the path. Contract (wave 0):
 * run.ts uses it for the not-found error. Implemented in wave 1 by the
 * discovery task; this stub keeps today's text minus the macOS restart advice.
 */
export function notFoundHint(kind: CliKind, requestedName: string, platform: string): string {
  void platform;
  return (
    `\n\n• Install: run \`${INSTALL_HINTS[kind]}\` (or the CLI's own installer) in your terminal.` +
    `\n• Verify: \`${requestedName} --version\` should work in a fresh terminal.` +
    `\n• Custom location: set the full path in Settings → ogstack.`
  );
}
