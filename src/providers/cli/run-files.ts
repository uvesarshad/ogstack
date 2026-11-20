import type { CliWritePolicy } from "./types";
import { isDesktop } from "../platform";

// Per-run temp files for Claude Code (permission settings, system prompt) and
// the vault-config check for Gemini CLI. Security-sensitive: the settings file
// carries the deny/allow rules that keep the CLI out of protected folders.
// See docs/api/cli-permissions.md before changing anything here.

declare const require: ((m: string) => unknown) | undefined;

/** The slice of Node's `fs` this module uses (injectable for tests). */
export interface RunFilesFs {
  mkdtempSync(prefix: string): string;
  writeFileSync(file: string, data: string, options: { encoding: "utf8"; mode: number; flag: string }): void;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
  existsSync(path: string): boolean;
}

/** Node file access used by a CLI run. Defaults come from {@link loadNodeFileDeps}. */
export interface RunFilesDeps {
  fs: RunFilesFs;
  /** OS temp folder (`os.tmpdir()`). */
  tmpdir(): string;
  /** `path.join`. */
  join(...parts: string[]): string;
}

function nodeRequire(): ((m: string) => unknown) | null {
  if (typeof require !== "undefined") return require;
  const w = (typeof window !== "undefined" ? window : {}) as { require?: (m: string) => unknown };
  return w.require ?? null;
}

/**
 * Node's fs/os/path, loaded lazily (never at module load, so the plugin still
 * loads on mobile). Throws when they are not available.
 */
export function loadNodeFileDeps(): RunFilesDeps {
  const req = nodeRequire();
  if (!req || !isDesktop()) throw new Error("Node.js file access is not available in this Obsidian build");
  try {
    const fs = req("fs") as RunFilesFs;
    const os = req("os") as { tmpdir(): string };
    const path = req("path") as { join(...parts: string[]): string };
    return { fs, tmpdir: () => os.tmpdir(), join: (...parts: string[]) => path.join(...parts) };
  } catch {
    throw new Error("Node.js file access is not available in this Obsidian build");
  }
}

// ---------------------------------------------------------------------------
// Folder rules
// ---------------------------------------------------------------------------

/**
 * Vault-relative folder in the form a permission rule needs: trimmed,
 * backslashes turned into `/`, leading `./` and leading/trailing slashes
 * removed. Returns null for an empty folder, `.`, any `..` or `.` path segment,
 * or control characters (such an entry is dropped, never widened).
 */
export function normaliseVaultFolder(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  for (let i = 0; i < raw.length; i++) if (raw.charCodeAt(i) < 0x20) return null;
  let f = raw.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  while (f.startsWith("./")) f = f.slice(2);
  f = f.replace(/^\/+|\/+$/g, "");
  if (!f || f === ".") return null;
  if (f.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null;
  return f;
}

/** Backslash-escape the glob characters `* ? [ ]` in a folder name. */
export function escapeRuleGlob(folder: string): string {
  return folder.replace(/[*?[\]]/g, "\\$&");
}

/**
 * True when an allowed-folder entry means "the whole vault": `/` (as in the
 * write gate). An empty entry is dropped, never read as the whole vault.
 */
function isWholeVault(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  return /^\/+$/.test(raw.trim().replace(/\\/g, "/"));
}

/** Folder → `./<escaped folder>` (rule prefix relative to the CLI's working directory, the vault). */
function rulePrefix(folder: string): string {
  return `./${escapeRuleGlob(folder)}`;
}

export interface ClaudeSettings {
  disableAllHooks: true;
  permissions: { deny: string[]; allow: string[] };
}

/**
 * The flag-settings JSON for one Claude Code run (`--settings <file>`):
 * - every `readDeny` folder: `Read`, `Grep`, `Glob` denied;
 * - with a write policy: `Edit`, `Write` denied in every protected (and
 *   read-denied) folder, and allowed only for `.md` files inside the allowed
 *   folders (`/` = the whole vault). Anything not allowed needs an
 *   approval nobody can give in print mode, so it is refused.
 * - `disableAllHooks`: the user's own hooks do not run for ogstack's turns.
 */
export function buildClaudeSettings(readDeny: readonly string[], writePolicy: CliWritePolicy | null): ClaudeSettings {
  const deny: string[] = [];
  const allow: string[] = [];
  const add = (list: string[], rule: string): void => { if (!list.includes(rule)) list.push(rule); };

  const readFolders = readDeny.map(normaliseVaultFolder).filter((f): f is string => f !== null);
  for (const f of readFolders) {
    const p = rulePrefix(f);
    add(deny, `Read(${p}/**)`);
    add(deny, `Grep(${p}/**)`);
    add(deny, `Glob(${p}/**)`);
  }

  if (writePolicy) {
    const protectedFolders = [...writePolicy.protectedFolders, ...readDeny]
      .map(normaliseVaultFolder)
      .filter((f): f is string => f !== null);
    for (const f of protectedFolders) {
      const p = rulePrefix(f);
      add(deny, `Edit(${p}/**)`);
      add(deny, `Write(${p}/**)`);
    }
    for (const raw of writePolicy.allowedFolders) {
      if (isWholeVault(raw)) {
        add(allow, "Edit(./**/*.md)");
        add(allow, "Write(./**/*.md)");
        continue;
      }
      const f = normaliseVaultFolder(raw);
      if (f === null) continue;
      const p = rulePrefix(f);
      add(allow, `Edit(${p}/**/*.md)`);
      add(allow, `Write(${p}/**/*.md)`);
    }
  }

  return { disableAllHooks: true, permissions: { deny, allow } };
}

// ---------------------------------------------------------------------------
// Temp files
// ---------------------------------------------------------------------------

/** Files for one CLI run, in a fresh private temp folder. */
export interface RunFiles {
  dir: string;
  settingsFile: string;
  /** Present only when the request had a system prompt. */
  systemPromptFile?: string;
  /** Remove the folder. Safe to call more than once; never throws. */
  cleanup(): void;
}

const FILE_MODE = 0o600;

/**
 * Create a fresh temp folder (`mkdtemp`, owner-only) holding the settings JSON
 * and, when non-empty, the system prompt, both written owner-read/write only
 * (0600) with exclusive create. On any failure the folder is removed and the
 * error is rethrown.
 */
export function createRunFiles(deps: RunFilesDeps, settings: ClaudeSettings, systemPrompt: string): RunFiles {
  const dir = deps.fs.mkdtempSync(deps.join(deps.tmpdir(), "ogstack-cli-"));
  let removed = false;
  const cleanup = (): void => {
    if (removed) return;
    removed = true;
    try { deps.fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  };
  try {
    const settingsFile = deps.join(dir, "settings.json");
    deps.fs.writeFileSync(settingsFile, JSON.stringify(settings), { encoding: "utf8", mode: FILE_MODE, flag: "wx" });
    let systemPromptFile: string | undefined;
    if (systemPrompt) {
      systemPromptFile = deps.join(dir, "system-prompt.md");
      deps.fs.writeFileSync(systemPromptFile, systemPrompt, { encoding: "utf8", mode: FILE_MODE, flag: "wx" });
    }
    return { dir, settingsFile, ...(systemPromptFile ? { systemPromptFile } : {}), cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Gemini vault configuration
// ---------------------------------------------------------------------------

/**
 * Vault-level Gemini CLI configuration that could start commands (MCP servers,
 * extensions, hooks) when the CLI runs with the vault as working directory.
 * Returns the first offending vault-relative path, or null.
 */
export function findGeminiVaultConfig(deps: RunFilesDeps, vaultRoot: string): string | null {
  for (const rel of [[".gemini", "settings.json"], [".gemini", "extensions"]]) {
    try {
      if (deps.fs.existsSync(deps.join(vaultRoot, ...rel))) return rel.join("/");
    } catch { /* unreadable: treat as absent */ }
  }
  return null;
}
