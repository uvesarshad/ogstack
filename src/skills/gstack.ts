// Optional gstack skill install (audit A48): plan, download, verify, write, manifest.
// Nothing here runs on startup. src/main.ts starts it only from the command, the
// welcome-modal button or the settings button, and always shows the file list first.

import type { App } from "obsidian";
import { CUSTOM_SKILLS_FOLDER } from "../skill-loader";
import { fetchRepoFile, fetchRepoTree, checkBlob, TreeEntry } from "./github";
import { sha256Hex } from "./hash";
import {
  describeManifestPlan,
  ManifestFile,
  MANIFEST_FILE,
  mergeManifest,
  readManifest,
  writeManifest,
} from "./manifest";

export type { TreeEntry } from "./github";

export const GSTACK_REPO = { owner: "garrytan", repo: "gstack" } as const;
export const GSTACK_REPO_SLUG = `${GSTACK_REPO.owner}/${GSTACK_REPO.repo}`;
// Exact commit the install is pinned to (garrytan/gstack main HEAD resolved on
// 2026-11-11 with `gh api repos/garrytan/gstack/commits/main --jq .sha`). Bump it
// deliberately, after reading the diff upstream; never point it at a branch.
export const GSTACK_PINNED_SHA = "f0cd9f8c4b453c1eadd714e4149174ee01179eae";
export const GSTACK_MAX_SKILLS = 80;
export const GSTACK_MAX_SKILL_BYTES = 64 * 1024;
export const GSTACK_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
export const GSTACK_FOLDER = `${CUSTOM_SKILLS_FOLDER}/gstack`;
export const GSTACK_MANIFEST_PATH = `${GSTACK_FOLDER}/${MANIFEST_FILE}`;
const GSTACK_RESERVED = new Set(["research", "plan", "campaign", "outline", "review"]);
const SKILL_NAME_RX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;
const SAFE_PATH_RX = /^[A-Za-z0-9._/-]+$/;

export interface GstackPlanEntry {
  path: string;
  name: string;
  size: number;
  /** Git blob SHA from the commit's tree, when the API gave one. */
  sha?: string;
}

export interface GstackPlan {
  entries: GstackPlanEntry[];
  skipped: number;
}

// Pure: pick installable SKILL.md files out of a git tree listing.
export function planGstackInstall(tree: TreeEntry[]): GstackPlan {
  const entries: GstackPlanEntry[] = [];
  let skipped = 0;
  let total = 0;
  for (const e of tree) {
    if (e.type !== "blob" || !e.path.endsWith("/SKILL.md") || e.path === "SKILL.md") continue;
    if (e.path.startsWith("test/")) continue;
    const parts = e.path.split("/");
    const name = parts[parts.length - 2] ?? "";
    if (GSTACK_RESERVED.has(name)) continue;
    const size = typeof e.size === "number" ? e.size : 0;
    if (
      !SKILL_NAME_RX.test(name) ||
      !SAFE_PATH_RX.test(e.path) ||
      e.path.includes("..") ||
      size > GSTACK_MAX_SKILL_BYTES ||
      entries.length >= GSTACK_MAX_SKILLS ||
      total + size > GSTACK_MAX_TOTAL_BYTES
    ) {
      skipped++;
      continue;
    }
    total += size;
    const entry: GstackPlanEntry = { path: e.path, name, size };
    if (typeof e.sha === "string" && /^[0-9a-f]{40}$/.test(e.sha)) entry.sha = e.sha;
    entries.push(entry);
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return { entries, skipped };
}

export function parseSkillName(content: string): string | null {
  const m = content.match(/^---\r?\n[\s\S]*?^name:\s*(.+?)\s*$/m);
  if (!m) return null;
  const name = m[1].trim().replace(/^["']|["']$/g, "");
  if (GSTACK_RESERVED.has(name) || !SKILL_NAME_RX.test(name)) return null;
  return name;
}

export async function fetchGstackPlan(sha: string = GSTACK_PINNED_SHA): Promise<GstackPlan> {
  return planGstackInstall(await fetchRepoTree(GSTACK_REPO_SLUG, sha));
}

export async function fetchGstackFile(path: string, sha: string = GSTACK_PINNED_SHA): Promise<string> {
  return fetchRepoFile(GSTACK_REPO_SLUG, sha, path);
}

// What the confirmation dialog shows about the manifest and verification.
export function describeGstackInstall(plan: GstackPlan, commit: string = GSTACK_PINNED_SHA): string[] {
  return describeManifestPlan({
    repo: GSTACK_REPO_SLUG,
    commit,
    folder: GSTACK_FOLDER,
    fileCount: plan.entries.length,
    verifiableCount: plan.entries.filter((e) => !!e.sha).length,
  });
}

export interface GstackWriteResult {
  written: number;
  skipped: number;
  /** Repo paths whose downloaded bytes did not match git's blob hash. Never written. */
  mismatched: string[];
  /** Manifest entries for the files that were written. */
  files: ManifestFile[];
}

export async function writeGstackSkills(
  app: App,
  entries: GstackPlanEntry[],
  fetchText: (path: string) => Promise<string> = fetchGstackFile,
  opts: { commit?: string; now?: () => string } = {}
): Promise<GstackWriteResult> {
  const commit = opts.commit ?? GSTACK_PINNED_SHA;
  const now = opts.now ?? (() => new Date().toISOString());
  const adapter = app.vault.adapter;
  if (!(await adapter.exists(GSTACK_FOLDER))) {
    try { await adapter.mkdir(GSTACK_FOLDER); } catch { /* created concurrently */ }
  }
  let written = 0;
  let skipped = 0;
  const mismatched: string[] = [];
  const files: ManifestFile[] = [];
  for (const entry of entries) {
    try {
      const content = await fetchText(entry.path);
      if (content.length > GSTACK_MAX_SKILL_BYTES) { skipped++; continue; }
      const name = parseSkillName(content);
      if (!name) { skipped++; continue; }
      // Integrity: when the tree gave a git hash, the download must match it.
      const check = await checkBlob(content, entry.sha);
      if (check === "mismatch") { mismatched.push(entry.path); continue; }
      const dir = `${GSTACK_FOLDER}/${name}`;
      const file = `${dir}/SKILL.md`;
      if (await adapter.exists(file)) { skipped++; continue; }
      if (!(await adapter.exists(dir))) {
        try { await adapter.mkdir(dir); } catch { /* created concurrently */ }
      }
      await adapter.write(file, content);
      written++;
      files.push({
        name,
        path: entry.path,
        installedPath: file,
        sha256: await sha256Hex(content),
        blobSha: check === "ok" ? (entry.sha as string) : null,
        size: new TextEncoder().encode(content).length,
        commit,
        installedAt: now(),
      });
    } catch {
      skipped++;
    }
  }
  return { written, skipped, mismatched, files };
}

// Write (or merge into) the manifest beside the installed skills.
export async function saveGstackManifest(
  app: App,
  files: ManifestFile[],
  commit: string = GSTACK_PINNED_SHA,
  now: string = new Date().toISOString()
): Promise<void> {
  if (files.length === 0) return;
  const adapter = app.vault.adapter;
  const prev = await readManifest(adapter, GSTACK_MANIFEST_PATH);
  await writeManifest(adapter, GSTACK_MANIFEST_PATH, mergeManifest(prev, GSTACK_REPO_SLUG, commit, files, now));
}
