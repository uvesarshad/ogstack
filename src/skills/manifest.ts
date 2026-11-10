// Install manifest written beside skills that were downloaded from a pinned GitHub
// commit (audit A48 enhancement). It records where each file came from and its hash,
// so the skill manager can tell whether a file was edited and offer a reviewed update.
// Nothing here is trusted blindly: parseManifest validates every field, because the
// file lives in the vault and a sync or another plugin could have changed it.

import { isFullSha } from "./hash";

export const MANIFEST_FILE = ".ogstack-manifest.json";
export const MANIFEST_VERSION = 1;
const AGENT_ROOT = "_agent";

const REPO_RX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const REPO_PATH_RX = /^[A-Za-z0-9._/-]+$/;
const HEX64_RX = /^[0-9a-f]{64}$/;

export interface ManifestFile {
  /** Skill name from the frontmatter. */
  name: string;
  /** Path inside the source repo, e.g. "ship/SKILL.md". */
  path: string;
  /** Vault path the file was written to, e.g. "_agent/gstack/ship/SKILL.md". */
  installedPath: string;
  /** SHA-256 of the bytes written. */
  sha256: string;
  /** Git blob SHA the tree API reported for the file, or null when it did not. */
  blobSha: string | null;
  size: number;
  /** Commit this file was taken from. */
  commit: string;
  installedAt: string;
}

export interface SkillManifest {
  version: number;
  /** "owner/repo". */
  repo: string;
  /** Commit of the most recent install into this folder. */
  commit: string;
  installedAt: string;
  files: ManifestFile[];
}

export interface ManifestRef {
  manifestPath: string;
  manifest: SkillManifest;
  entry: ManifestFile;
}

// "owner/repo". Dot-only segments ("..") are refused so the slug can never walk a URL path.
export function isRepoSlug(s: unknown): s is string {
  return typeof s === "string" && REPO_RX.test(s) && s.split("/").every((p) => p !== "." && p !== "..");
}

export function isSafeRepoPath(p: unknown): p is string {
  return typeof p === "string" && p.length > 0 && p.length <= 300 && REPO_PATH_RX.test(p) && !p.includes("..") && !p.startsWith("/");
}

function isSafeVaultPath(p: unknown): p is string {
  return typeof p === "string" && p.startsWith(`${AGENT_ROOT}/`) && p.length <= 400 && REPO_PATH_RX.test(p) && !p.includes("..");
}

function parseFile(raw: unknown): ManifestFile | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  if (typeof f.name !== "string" || !isSafeRepoPath(f.path) || !isSafeVaultPath(f.installedPath)) return null;
  if (typeof f.sha256 !== "string" || !HEX64_RX.test(f.sha256)) return null;
  const blob = f.blobSha === null || f.blobSha === undefined ? null : f.blobSha;
  if (blob !== null && !isFullSha(blob)) return null;
  if (!isFullSha(f.commit) || typeof f.installedAt !== "string") return null;
  return {
    name: f.name,
    path: f.path,
    installedPath: f.installedPath,
    sha256: f.sha256,
    blobSha: blob,
    size: typeof f.size === "number" && f.size >= 0 ? f.size : 0,
    commit: f.commit,
    installedAt: f.installedAt,
  };
}

// Returns null for anything that is not a valid manifest. Invalid file entries are
// dropped; a manifest with a bad repo or commit is rejected as a whole.
export function parseManifest(text: string): SkillManifest | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (m.version !== MANIFEST_VERSION) return null;
  if (!isRepoSlug(m.repo)) return null;
  if (!isFullSha(m.commit)) return null;
  if (!Array.isArray(m.files)) return null;
  const files: ManifestFile[] = [];
  for (const f of m.files) {
    const parsed = parseFile(f);
    if (parsed) files.push(parsed);
  }
  return {
    version: MANIFEST_VERSION,
    repo: m.repo,
    commit: m.commit,
    installedAt: typeof m.installedAt === "string" ? m.installedAt : "",
    files,
  };
}

// Combine an earlier manifest (same repo) with files written by a new install. A file
// that was written again replaces its old entry; untouched files keep theirs.
export function mergeManifest(
  prev: SkillManifest | null,
  repo: string,
  commit: string,
  written: ManifestFile[],
  now: string
): SkillManifest {
  const keep = prev && prev.repo === repo ? prev.files : [];
  const byPath = new Map<string, ManifestFile>();
  for (const f of keep) byPath.set(f.installedPath, f);
  for (const f of written) byPath.set(f.installedPath, f);
  const files = [...byPath.values()].sort((a, b) => a.installedPath.localeCompare(b.installedPath));
  return { version: MANIFEST_VERSION, repo, commit, installedAt: now, files };
}

export function serializeManifest(m: SkillManifest): string {
  return JSON.stringify(m, null, 2) + "\n";
}

type AdapterLike = {
  exists(p: string): Promise<boolean>;
  read(p: string): Promise<string>;
  write(p: string, c: string): Promise<void>;
};

export async function readManifest(adapter: AdapterLike, manifestPath: string): Promise<SkillManifest | null> {
  try {
    if (!(await adapter.exists(manifestPath))) return null;
    return parseManifest(await adapter.read(manifestPath));
  } catch {
    return null;
  }
}

export async function writeManifest(adapter: AdapterLike, manifestPath: string, m: SkillManifest): Promise<void> {
  await adapter.write(manifestPath, serializeManifest(m));
}

function dirname(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}

// Find the manifest entry that describes `filePath`: walk up from the file's folder to
// `_agent/` looking for a manifest that lists exactly this path.
export async function findManifestFor(
  adapter: AdapterLike,
  filePath: string,
  cache?: Map<string, SkillManifest | null>
): Promise<ManifestRef | null> {
  let dir = dirname(filePath);
  while (dir && (dir === AGENT_ROOT || dir.startsWith(`${AGENT_ROOT}/`))) {
    const manifestPath = `${dir}/${MANIFEST_FILE}`;
    let manifest: SkillManifest | null | undefined = cache?.get(manifestPath);
    if (manifest === undefined) {
      manifest = await readManifest(adapter, manifestPath);
      cache?.set(manifestPath, manifest);
    }
    if (manifest) {
      const entry = manifest.files.find((f) => f.installedPath === filePath);
      if (entry) return { manifestPath, manifest, entry };
    }
    if (dir === AGENT_ROOT) break;
    dir = dirname(dir);
  }
  return null;
}

// Short human lines for the install confirmation and the update view.
export function describeManifestPlan(opts: {
  repo: string;
  commit: string;
  folder: string;
  fileCount: number;
  verifiableCount: number;
}): string[] {
  const { repo, commit, folder, fileCount, verifiableCount } = opts;
  const lines = [
    `Pinned commit: ${commit} (${repo}). Not a branch, so the files cannot change under you.`,
    verifiableCount === fileCount
      ? `All ${fileCount} files are checked against git's own hash after download; any file that differs is refused.`
      : `${verifiableCount} of ${fileCount} files can be checked against git's own hash after download; a file that differs is refused.`,
    `A manifest (${folder}/${MANIFEST_FILE}) will list each file with its SHA-256 and the install time, so later updates can show a diff.`,
  ];
  return lines;
}
