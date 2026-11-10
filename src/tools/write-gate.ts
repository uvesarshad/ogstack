import { App, TFile, TFolder } from "obsidian";
import { isExcluded, isExcludedPath } from "../privacy";
import {
  AGENT_FOLDER,
  DEFAULT_SNAPSHOT_FOLDER,
  isInsideFolder,
  normaliseAllowedFolders,
  normaliseVaultPath,
  PathCheck,
} from "./tool-paths";

// Write gate for write_note / append_note (audit A50). Order of checks:
//   1. writes enabled at all (caller: allowAgentWrites)
//   2. path normalises (no `..`, absolute, dot segments, odd characters)
//   3. `.md` only
//   4. not inside `_agent/` or the snapshot folder
//   5. not excluded by privacy rules (folder or frontmatter flag)
//   6. inside one of allowedWriteFolders (empty list refuses everything)
//   7. confirmWrite (when provided) resolves true
//   8. previous content snapshotted before any overwrite/append
// Any failure refuses the write. AGENT AVOID: adding "helpful" fallbacks here.

export interface WriteConfirmInfo {
  path: string;
  before: string | null;
  after: string;
  mode: "write" | "append";
}

export interface WriteGateOptions {
  excludeFolders?: string[];
  excludeFrontmatterKey?: string;
  allowedWriteFolders?: string[];
  confirmWrite?: (info: WriteConfirmInfo) => Promise<boolean>;
  snapshotFolder?: string;
  signal?: AbortSignal;
}

export const NO_WRITE_FOLDERS_MSG =
  "ERROR: agent writes are enabled but no folders are allowed. Add one or more folders under Settings → ogstack → Agent safety → \"Allowed write folders\" (use / for the whole vault).";

function err(msg: string): string {
  return `ERROR: ${msg}`;
}

/** Resolve the snapshot folder; refuses folders that would make snapshots loadable as skills. */
export function resolveSnapshotFolder(raw: string | undefined): PathCheck {
  if (raw === undefined || raw.trim() === "") return { ok: true, path: DEFAULT_SNAPSHOT_FOLDER };
  const r = normaliseVaultPath(raw);
  if (!r.ok) return { ok: false, reason: `invalid snapshot folder: ${r.reason}` };
  // Flat `_agent/*.md` files are loaded as skills, so snapshots may not sit
  // directly in `_agent/`.
  if (r.path.toLowerCase() === AGENT_FOLDER) {
    return { ok: false, reason: "snapshot folder may not be the _agent folder itself" };
  }
  return r;
}

/** Pure path check for a proposed write. Returns the normalised path or a refusal. */
export function checkWritePath(rawPath: unknown, opts: WriteGateOptions): PathCheck {
  const r = normaliseVaultPath(rawPath);
  if (!r.ok) return r;
  const path = r.path;
  if (!path.endsWith(".md")) return { ok: false, reason: "agent writes are limited to .md notes" };
  if (isInsideFolder(path, AGENT_FOLDER)) {
    return { ok: false, reason: "writes inside _agent/ (skills, chats, snapshots) are not allowed" };
  }
  const snap = resolveSnapshotFolder(opts.snapshotFolder);
  if (snap.ok && isInsideFolder(path, snap.path)) {
    return { ok: false, reason: "writes inside the snapshot folder are not allowed" };
  }
  if (isExcludedPath(path, opts.excludeFolders)) {
    return { ok: false, reason: "this note is not accessible to agent tools" };
  }
  const allowed = normaliseAllowedFolders(opts.allowedWriteFolders);
  if (allowed.length === 0) return { ok: false, reason: NO_WRITE_FOLDERS_MSG.replace(/^ERROR: /, "") };
  if (!allowed.some((f) => isInsideFolder(path, f))) {
    return {
      ok: false,
      reason: `writes are only allowed inside: ${allowed.map((f) => (f === "" ? "/" : f)).join(", ")}`,
    };
  }
  return { ok: true, path };
}

function snapshotName(path: string, now: Date, n: number): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const flat = path.replace(/\//g, "__").replace(/\.md$/, "");
  // Always ends in `.snapshot.md`, never `/SKILL.md`, so the skill loader
  // cannot pick a snapshot up as a skill.
  return `${stamp}__${flat}${n > 0 ? `-${n}` : ""}.snapshot.md`;
}

async function ensureFolder(app: App, folder: string): Promise<void> {
  if (!folder) return;
  const existing = app.vault.getAbstractFileByPath(folder);
  if (existing instanceof TFolder) return;
  if (await app.vault.adapter.exists(folder)) return;
  await app.vault.adapter.mkdir(folder);
}

/** Save `before` to the snapshot folder. Returns the snapshot path. Throws on failure. */
export async function takeSnapshot(app: App, path: string, before: string, folder: string): Promise<string> {
  await ensureFolder(app, folder);
  const now = new Date();
  for (let n = 0; n < 50; n++) {
    const snapPath = `${folder}/${snapshotName(path, now, n)}`;
    if (await app.vault.adapter.exists(snapPath)) continue;
    await app.vault.create(snapPath, before);
    return snapPath;
  }
  throw new Error("could not find a free snapshot file name");
}

/**
 * Perform a gated write. `allowWrites` must already have been checked by the
 * caller. Returns a human-readable result line, or an `ERROR:` line.
 */
export async function gatedWrite(
  app: App,
  mode: "write" | "append",
  rawPath: unknown,
  content: string,
  opts: WriteGateOptions
): Promise<string> {
  const check = checkWritePath(rawPath, opts);
  if (!check.ok) return err(check.reason);
  const path = check.path;
  const snap = resolveSnapshotFolder(opts.snapshotFolder);
  if (!snap.ok) return err(snap.reason);

  const existing = app.vault.getAbstractFileByPath(path);
  if (existing && !(existing instanceof TFile)) return err(`${path} is a folder, not a note`);
  if (existing instanceof TFile) {
    if (existing.extension !== "md") return err("agent writes are limited to .md notes");
    if (isExcluded(app, existing, opts)) return err("this note is not accessible to agent tools");
  }

  const before = existing instanceof TFile ? await app.vault.read(existing) : null;
  let after: string;
  if (mode === "append" && before !== null) {
    const sep = before === "" || before.endsWith("\n") ? "" : "\n";
    after = before + sep + content;
  } else {
    after = content;
  }

  if (opts.confirmWrite) {
    let approved = false;
    try {
      approved = (await opts.confirmWrite({ path, before, after, mode })) === true;
    } catch {
      approved = false;
    }
    if (!approved) return err(`the user declined the ${mode === "append" ? "append to" : "write to"} ${path}`);
  }
  if (opts.signal?.aborted) return err("cancelled");

  // The note may have changed while the confirmation was open; never write a
  // result computed from stale content.
  const current = app.vault.getAbstractFileByPath(path);
  if (before === null && current) return err(`${path} was created while waiting for confirmation; nothing written`);
  if (before !== null) {
    if (!(current instanceof TFile)) return err(`${path} was moved or deleted while waiting for confirmation; nothing written`);
    const now = await app.vault.read(current);
    if (now !== before) return err(`${path} changed while waiting for confirmation; nothing written`);
  }

  let snapshotPath: string | null = null;
  if (before !== null && current instanceof TFile) {
    try {
      snapshotPath = await takeSnapshot(app, path, before, snap.path);
    } catch (e: unknown) {
      return err(`could not save a snapshot of ${path} before writing (${(e as Error).message ?? "unknown error"}); nothing written`);
    }
    await app.vault.modify(current, after);
    return mode === "append"
      ? `appended to ${path} (+${content.length} chars; previous version saved to ${snapshotPath})`
      : `wrote ${path} (${after.length} chars, overwritten; previous version saved to ${snapshotPath})`;
  }

  const lastSlash = path.lastIndexOf("/");
  if (lastSlash > 0) await ensureFolder(app, path.slice(0, lastSlash));
  await app.vault.create(path, after);
  return `created ${path} (${after.length} chars)`;
}
