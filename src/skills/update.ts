// Reviewed skill updates (audit A47 enhancement). For a skill installed with a
// manifest, fetch the version at the plugin's pinned commit, show a diff, and overwrite
// only after the user confirms. Nothing here updates on its own.

import type { App } from "obsidian";
import { parseSKILL } from "../skill-loader";
import { diffLines, diffStats, unifiedDiff } from "./diff";
import { fetchRepoFile, fetchRepoTree, checkBlob } from "./github";
import { sha256Hex } from "./hash";
import { GSTACK_MAX_SKILL_BYTES, GSTACK_PINNED_SHA, GSTACK_REPO_SLUG } from "./gstack";
import { isSafeRepoPath, ManifestRef, writeManifest } from "./manifest";

export interface UpdateDeps {
  /** The commit to compare against, or null when this source has no pinned version. */
  resolveTarget(ref: ManifestRef): string | null;
  fetchTree: typeof fetchRepoTree;
  fetchFile: typeof fetchRepoFile;
  now(): string;
}

export const defaultUpdateDeps: UpdateDeps = {
  // Only the commit this plugin release pins is ever offered. A branch head is a moving
  // target nobody reviewed, so it is not used.
  resolveTarget: (ref) => (ref.manifest.repo === GSTACK_REPO_SLUG ? GSTACK_PINNED_SHA : null),
  fetchTree: fetchRepoTree,
  fetchFile: fetchRepoFile,
  now: () => new Date().toISOString(),
};

export interface UpdateAvailable {
  kind: "available";
  commit: string;
  remote: string;
  remoteHash: string;
  blobSha: string | null;
  localHash: string;
  /** True when the file on disk no longer matches the hash recorded at install. */
  locallyEdited: boolean;
  /** True when the update comes from a different commit than the one installed. */
  newerCommit: boolean;
  diff: string;
  added: number;
  removed: number;
}

export type UpdateCheck =
  | UpdateAvailable
  | { kind: "up-to-date"; commit: string; locallyEdited: boolean }
  | { kind: "no-target" }
  | { kind: "missing-upstream"; commit: string }
  | { kind: "error"; message: string };

export async function checkSkillUpdate(
  app: App,
  ref: ManifestRef,
  deps: UpdateDeps = defaultUpdateDeps
): Promise<UpdateCheck> {
  const { manifest, entry } = ref;
  const adapter = app.vault.adapter;
  try {
    const commit = deps.resolveTarget(ref);
    if (!commit) return { kind: "no-target" };
    if (!isSafeRepoPath(entry.path)) return { kind: "error", message: "the manifest lists an unsafe path" };

    let local: string;
    try {
      local = await adapter.read(entry.installedPath);
    } catch {
      return { kind: "error", message: `could not read ${entry.installedPath}` };
    }
    const localHash = await sha256Hex(local);
    const locallyEdited = localHash !== entry.sha256;

    const tree = await deps.fetchTree(manifest.repo, commit);
    const node = tree.find((t) => t.type === "blob" && t.path === entry.path);
    if (!node) return { kind: "missing-upstream", commit };
    if (typeof node.size === "number" && node.size > GSTACK_MAX_SKILL_BYTES) {
      return { kind: "error", message: "the updated file is larger than the 64 KB limit" };
    }

    const remote = await deps.fetchFile(manifest.repo, commit, entry.path);
    if (remote.length > GSTACK_MAX_SKILL_BYTES) {
      return { kind: "error", message: "the updated file is larger than the 64 KB limit" };
    }
    const check = await checkBlob(remote, node.sha);
    if (check === "mismatch") {
      return { kind: "error", message: "the downloaded file does not match GitHub's hash for that commit, so it was refused" };
    }
    const parsed = parseSKILL(remote, entry.path);
    if (!parsed || parsed.name !== entry.name) {
      return { kind: "error", message: "the updated file is not a valid skill with the same name, so it was refused" };
    }

    const remoteHash = await sha256Hex(remote);
    if (remoteHash === localHash) return { kind: "up-to-date", commit, locallyEdited };

    const ops = diffLines(local, remote);
    const { added, removed } = diffStats(ops);
    return {
      kind: "available",
      commit,
      remote,
      remoteHash,
      blobSha: check === "ok" ? (node.sha as string) : null,
      localHash,
      locallyEdited,
      newerCommit: commit !== entry.commit,
      diff: unifiedDiff(local, remote, {
        oldLabel: `installed (${entry.commit.slice(0, 7)})${locallyEdited ? ", edited" : ""}`,
        newLabel: `update (${commit.slice(0, 7)})`,
      }),
      added,
      removed,
    };
  } catch (e) {
    return { kind: "error", message: (e as Error).message || "request failed" };
  }
}

// Overwrite the skill with the reviewed update and record it in the manifest. Refuses
// when the file changed after the check, so the user never overwrites a diff they did
// not see.
export async function applySkillUpdate(
  app: App,
  ref: ManifestRef,
  update: UpdateAvailable,
  deps: UpdateDeps = defaultUpdateDeps
): Promise<void> {
  const adapter = app.vault.adapter;
  const current = await adapter.read(ref.entry.installedPath);
  if ((await sha256Hex(current)) !== update.localHash) {
    throw new Error("the skill changed while you were reviewing. Check for updates again.");
  }
  await adapter.write(ref.entry.installedPath, update.remote);
  const now = deps.now();
  const next = {
    ...ref.manifest,
    files: ref.manifest.files.map((f) =>
      f.installedPath === ref.entry.installedPath
        ? {
            ...f,
            sha256: update.remoteHash,
            blobSha: update.blobSha,
            size: new TextEncoder().encode(update.remote).length,
            commit: update.commit,
            installedAt: now,
          }
        : f
    ),
  };
  await writeManifest(adapter, ref.manifestPath, next);
}
