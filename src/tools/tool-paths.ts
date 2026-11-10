// Path handling for agent tools (audit A50/A49). Every path the model supplies
// goes through normaliseVaultPath before it touches the vault. The rules are
// deliberately strict: anything ambiguous is refused rather than "fixed".
//
// AGENT NOTE: keep these checks pure (no App access) so they stay unit-testable
// and so the write gate cannot be bypassed by a mocked or missing vault API.

export type PathCheck = { ok: true; path: string } | { ok: false; reason: string };

export const MAX_PATH_LENGTH = 512;

// Folder that holds skills, chat sidecars and write snapshots. Agent writes
// inside it are refused: a planted `_agent/x/SKILL.md` would be auto-registered
// as a command (a persistent prompt-injection foothold).
export const AGENT_FOLDER = "_agent";
export const DEFAULT_SNAPSHOT_FOLDER = "_agent/snapshots";

// Characters that are invalid or dangerous in file names on at least one
// platform Obsidian runs on (Windows drive/stream separator, wildcards, pipes).
const FORBIDDEN_CHARS = /[:*?"<>|]/;
// eslint-disable-next-line no-control-regex -- deliberately matches control characters, which are invalid in file names
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Normalise a model-supplied vault-relative path, or explain why it is refused.
 * Refuses: non-strings, empty, over-long, control chars, absolute paths
 * (`/x`, `~/x`, `C:\x`, `\\server`), `.`/`..` segments, any dot-prefixed
 * segment (`.obsidian`, `.git`, dotfiles), segments ending in a space or dot
 * (Windows strips those, which could alias `_agent.` to `_agent`), and
 * characters in FORBIDDEN_CHARS. Backslashes become slashes; repeated slashes
 * collapse; a trailing slash is dropped.
 */
export function normaliseVaultPath(raw: unknown, opts: { allowEmpty?: boolean } = {}): PathCheck {
  if (typeof raw !== "string") return { ok: false, reason: "path must be a string" };
  let p = raw.trim();
  if (p === "") {
    return opts.allowEmpty ? { ok: true, path: "" } : { ok: false, reason: "path is required" };
  }
  if (p.length > MAX_PATH_LENGTH) return { ok: false, reason: `path is longer than ${MAX_PATH_LENGTH} characters` };
  if (CONTROL_CHARS.test(p)) return { ok: false, reason: "path contains control characters" };
  p = p.normalize("NFC").replace(/[\u00a0\u202f]/g, " ").replace(/\\/g, "/");
  if (p.startsWith("/") || p.startsWith("~") || /^[a-zA-Z]:/.test(p)) {
    return { ok: false, reason: "absolute paths are not allowed; use a path relative to the vault root" };
  }
  p = p.replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  if (p === "") return opts.allowEmpty ? { ok: true, path: "" } : { ok: false, reason: "path is required" };
  const segments = p.split("/");
  for (const seg of segments) {
    if (seg === "." || seg === "..") return { ok: false, reason: "'.' and '..' path segments are not allowed" };
    if (seg.startsWith(".")) return { ok: false, reason: "hidden (dot) files and folders are not accessible" };
    if (seg !== seg.trim() || seg.endsWith(".")) {
      return { ok: false, reason: "path segments may not start or end with a space or end with a dot" };
    }
    if (FORBIDDEN_CHARS.test(seg)) return { ok: false, reason: "path contains a character that is not allowed (: * ? \" < > |)" };
  }
  return { ok: true, path: segments.join("/") };
}

/** True when `path` equals `folder` or sits below it. Case-insensitive. */
export function isInsideFolder(path: string, folder: string): boolean {
  const p = path.toLowerCase();
  const f = folder.toLowerCase();
  if (f === "") return true;
  return p === f || p.startsWith(f + "/");
}

/** True when any segment of an already-indexed vault path is dot-prefixed. */
export function hasHiddenSegment(path: string): boolean {
  return path.split("/").some((s) => s.startsWith("."));
}

/**
 * Normalise the user's allowed-write-folder list. Entries that fail
 * normaliseVaultPath are dropped (fail closed). `/` (or `.`) means
 * "the whole vault" and is returned as "".
 */
export function normaliseAllowedFolders(folders: string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of folders ?? []) {
    if (typeof raw !== "string") continue;
    const t = raw.trim();
    if (t === "/" || t === ".") {
      out.push("");
      continue;
    }
    const r = normaliseVaultPath(t);
    if (r.ok && r.path) out.push(r.path);
  }
  return out;
}
