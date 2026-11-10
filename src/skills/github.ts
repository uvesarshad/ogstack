// GitHub download helpers shared by the gstack install and the skill updater. Both use
// Obsidian's requestUrl and only ever address a full commit SHA, never a branch.

import { requestUrl } from "obsidian";
import { gitBlobSha, isFullSha } from "./hash";
import { isRepoSlug, isSafeRepoPath } from "./manifest";

export interface TreeEntry {
  type: string;
  path: string;
  size?: number;
  /** Git blob SHA, reported by the trees API for blobs. */
  sha?: string;
}

function assertRepo(repo: string, sha: string): void {
  if (!isRepoSlug(repo)) throw new Error("invalid repository name");
  if (!isFullSha(sha)) throw new Error("a full 40-character commit SHA is required");
}

export async function fetchRepoTree(repo: string, sha: string): Promise<TreeEntry[]> {
  assertRepo(repo, sha);
  const res = await requestUrl({
    url: `https://api.github.com/repos/${repo}/git/trees/${sha}?recursive=1`,
    headers: { "User-Agent": "ogstack-plugin", Accept: "application/vnd.github.v3+json" },
  });
  const body = res.json as { tree?: TreeEntry[] };
  if (!body || !Array.isArray(body.tree)) throw new Error("unexpected GitHub response");
  return body.tree;
}

// Raw file text at a commit. Decodes the response bytes ourselves when they are
// available (keeping a BOM) so the text re-encodes to exactly the downloaded bytes and
// git's blob hash can be checked against it.
export async function fetchRepoFile(repo: string, sha: string, path: string): Promise<string> {
  assertRepo(repo, sha);
  if (!isSafeRepoPath(path)) throw new Error("unsafe file path");
  const res = await requestUrl({ url: `https://raw.githubusercontent.com/${repo}/${sha}/${path}` });
  const buf = (res as { arrayBuffer?: ArrayBuffer }).arrayBuffer;
  if (buf && typeof buf.byteLength === "number") {
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf);
  }
  return res.text;
}

export type BlobCheck = "ok" | "mismatch" | "unverified";

// Compare downloaded text with the blob SHA from the commit's tree. "unverified" means
// the API gave no hash for the file, so nothing could be checked.
export async function checkBlob(content: string, expected: string | undefined | null): Promise<BlobCheck> {
  if (!expected) return "unverified";
  return (await gitBlobSha(content)) === expected ? "ok" : "mismatch";
}
