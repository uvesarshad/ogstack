// Pure helpers for scripts/sync-gstack-skills.mjs (no network, no disk), so the
// integrity logic can be unit-tested (src/__tests__/build/gstack-sync.test.ts).

import crypto from "node:crypto";

// Our existing curated skills. gstack copies with these names are skipped so
// the ogstack defaults stay authoritative.
export const RESERVED_NAMES = new Set(["research", "plan", "campaign", "outline", "review"]);

// A full 40-character lowercase hex commit SHA. Branch names and short SHAs are
// refused: a moving ref cannot be pinned or verified.
export function isFullSha(s) {
  return typeof s === "string" && /^[0-9a-f]{40}$/.test(s);
}

// Git's blob object id: sha1("blob <byteLength>\0" + bytes). The GitHub trees
// API reports this for every file, so comparing it to what we downloaded proves
// the bytes match the pinned commit, independent of the transport.
export function gitBlobSha(buf) {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, "utf8");
  return crypto
    .createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
}

export function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function parseFrontmatterName(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const nm = m[1].match(/^name:\s*(.+?)\s*$/m);
  return nm ? nm[1].trim() : null;
}

// Candidate SKILL.md blobs from a git tree listing.
export function selectSkillPaths(tree) {
  return tree
    .filter(
      (e) =>
        e.type === "blob" &&
        e.path.endsWith("/SKILL.md") &&
        !e.path.startsWith("test/") &&
        e.path !== "SKILL.md"
    )
    .map((e) => e.path);
}

// Dedupe by frontmatter name, skip nameless and reserved. `files` is
// [{ path, content, blobSha, sha256 }]. Returns { skills, skipped }.
export function selectSkills(files) {
  const skills = [];
  const seen = new Set();
  const skipped = { noName: 0, reserved: 0, duplicate: 0 };
  for (const f of files) {
    const name = parseFrontmatterName(f.content);
    if (!name) { skipped.noName++; continue; }
    if (RESERVED_NAMES.has(name)) { skipped.reserved++; continue; }
    if (seen.has(name)) { skipped.duplicate++; continue; }
    seen.add(name);
    skills.push({ name, ...f });
  }
  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { skills, skipped };
}

// Tiny argv parser: `--sha <40hex>`, `--sha=<40hex>`, `--curated-only`.
// A SHA may also come from the GSTACK_SHA environment variable.
export function parseArgs(argv, env = {}) {
  const out = { sha: env.GSTACK_SHA || null, curatedOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--curated-only") out.curatedOnly = true;
    else if (a === "--sha") out.sha = argv[++i] ?? null;
    else if (a.startsWith("--sha=")) out.sha = a.slice("--sha=".length);
    else throw new Error(`Unknown argument: ${a}`);
  }
  return out;
}
