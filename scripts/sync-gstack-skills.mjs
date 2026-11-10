// Two jobs:
//
//  1. Always: regenerate src/builtin-skills.ts from the curated skills/ folder
//     (local, offline, deterministic).
//  2. Unless --curated-only: download the top-level SKILL.md files of
//     garrytan/gstack at an EXACT commit and write them, plus a hash manifest,
//     to temp/ (git-ignored). Nothing from gstack is written into src/, so
//     nothing downloaded here can end up in a shipped bundle by accident.
//
// Run with:
//   node scripts/sync-gstack-skills.mjs --curated-only
//   node scripts/sync-gstack-skills.mjs --sha <40-hex-commit-sha>
//   GSTACK_SHA=<sha> node scripts/sync-gstack-skills.mjs
//
// Integrity: TLS verification is left at Node's defaults (never disabled). The
// run is pinned to a full commit SHA (branch names are refused), the commit is
// confirmed to exist under that SHA, and every downloaded file's git blob SHA
// is compared with the one the trees API reports for that commit. Any
// mismatch aborts the run before anything is written. The manifest records
// the commit, blob SHA and sha256 of every file for later review.

import fs from "node:fs/promises";
import path from "node:path";
import https from "node:https";
import { pathToFileURL } from "node:url";
import {
  gitBlobSha,
  isFullSha,
  parseArgs,
  parseFrontmatterName,
  selectSkillPaths,
  selectSkills,
  sha256,
} from "./lib/gstack.mjs";

const OWNER = "garrytan";
const REPO = "gstack";
const OUT_DIR = "temp"; // git-ignored
const MAX_REDIRECTS = 5;

// Fetch a URL over HTTPS with default (verifying) TLS. Resolves to a Buffer.
// Only https redirects are followed.
const httpsGet = (url, headers = {}, redirects = 0) =>
  new Promise((resolve, reject) => {
    https
      .get(
        url,
        {
          headers: {
            "User-Agent": "ogstack-sync-script",
            Accept: "application/vnd.github+json",
            ...headers,
          },
        },
        (res) => {
          if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
            res.resume();
            if (redirects >= MAX_REDIRECTS) return reject(new Error(`Too many redirects for ${url}`));
            const next = new URL(res.headers.location, url);
            if (next.protocol !== "https:") return reject(new Error(`Refusing non-https redirect to ${next}`));
            httpsGet(next.toString(), headers, redirects + 1).then(resolve, reject);
            return;
          }
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const body = Buffer.concat(chunks);
            if (res.statusCode !== 200) {
              reject(new Error(`HTTP ${res.statusCode} for ${url}\n${body.toString("utf8").slice(0, 200)}`));
              return;
            }
            resolve(body);
          });
        }
      )
      .on("error", reject);
  });

async function fetchGstack(sha) {
  console.log(`Fetching ${OWNER}/${REPO} at commit ${sha}…`);

  // Confirm the commit exists under exactly this SHA.
  const commit = JSON.parse(
    (await httpsGet(`https://api.github.com/repos/${OWNER}/${REPO}/git/commits/${sha}`)).toString("utf8")
  );
  if (commit.sha !== sha) throw new Error(`Commit lookup returned ${commit.sha}, expected ${sha}`);

  const tree = JSON.parse(
    (await httpsGet(`https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${sha}?recursive=1`)).toString("utf8")
  );
  if (!Array.isArray(tree.tree)) throw new Error(`Bad tree response: ${JSON.stringify(tree).slice(0, 200)}`);
  if (tree.truncated) throw new Error("Tree listing was truncated by GitHub; refusing a partial sync");

  const byPath = new Map(tree.tree.map((e) => [e.path, e]));
  const skillPaths = selectSkillPaths(tree.tree);
  console.log(`Found ${skillPaths.length} candidate SKILL.md files.`);

  const BATCH = 8;
  const files = [];
  for (let i = 0; i < skillPaths.length; i += BATCH) {
    const slice = skillPaths.slice(i, i + BATCH);
    const fetched = await Promise.all(
      slice.map(async (p) => {
        const buf = await httpsGet(
          `https://raw.githubusercontent.com/${OWNER}/${REPO}/${sha}/${p}`,
          { Accept: "text/plain" }
        );
        const blobSha = gitBlobSha(buf);
        const expected = byPath.get(p).sha;
        if (blobSha !== expected) {
          throw new Error(`Integrity check failed for ${p}: got blob ${blobSha}, tree says ${expected}`);
        }
        return { path: p, content: buf.toString("utf8"), blobSha, sha256: sha256(buf) };
      })
    );
    files.push(...fetched);
    process.stdout.write(`  …${files.length}/${skillPaths.length}\r`);
  }
  console.log(`\nFetched and verified ${files.length} skill files.`);
  return files;
}

async function writeGstackOutputs(sha, files) {
  const { skills, skipped } = selectSkills(files);
  console.log(
    `Selected ${skills.length} skills. ` +
      `Skipped — noName: ${skipped.noName}, reserved: ${skipped.reserved}, duplicate: ${skipped.duplicate}.`
  );

  await fs.mkdir(OUT_DIR, { recursive: true });
  const dataFile = path.join(OUT_DIR, "gstack-skills.json");
  const manifestFile = path.join(OUT_DIR, "gstack-skills.manifest.json");

  const generated = new Date().toISOString();
  await fs.writeFile(
    dataFile,
    JSON.stringify(
      {
        source: `${OWNER}/${REPO}`,
        commit: sha,
        generated,
        skills: skills.map((s) => ({ name: s.name, sourcePath: s.path, content: s.content })),
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  await fs.writeFile(
    manifestFile,
    JSON.stringify(
      {
        source: `${OWNER}/${REPO}`,
        commit: sha,
        generated,
        files: skills.map((s) => ({ name: s.name, path: s.path, gitBlobSha: s.blobSha, sha256: s.sha256 })),
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  console.log(`Wrote ${dataFile} and ${manifestFile} (git-ignored; nothing written to src/).`);
}

async function loadLocalCuratedSkills(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const skillFile = path.join(dir, ent.name, "SKILL.md");
    try {
      const content = await fs.readFile(skillFile, "utf8");
      const name = parseFrontmatterName(content) ?? ent.name;
      out.push({ name, content, sourcePath: skillFile });
    } catch {
      // skip folders without SKILL.md
    }
  }
  return out;
}

function renderSkillsModule(skills, exportName, comment) {
  const header = `// ${comment}

export const ${exportName}: Array<{ name: string; content: string }> = [
`;

  const body = skills
    .map(
      (s) =>
        `  {\n    name: ${JSON.stringify(s.name)},\n` +
        `    content: ${JSON.stringify(s.content)},\n  },`
    )
    .join("\n");

  return header + body + "\n];\n";
}

async function writeCurated() {
  const localDir = "skills";
  const local = await loadLocalCuratedSkills(localDir);
  console.log(`Loaded ${local.length} local curated skills from ${localDir}/.`);

  const curatedTs = renderSkillsModule(
    local,
    "BUILTIN_SKILL_FILES",
    "Auto-generated by scripts/sync-gstack-skills.mjs — do not edit by hand.\n// Source: skills/ directory in this repo.\n// To refresh: run `node scripts/sync-gstack-skills.mjs --curated-only`."
  );
  await fs.writeFile("src/builtin-skills.ts", curatedTs, "utf8");
  console.log(`Wrote src/builtin-skills.ts (${curatedTs.length.toLocaleString()} bytes, ${local.length} curated skills).`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2), process.env);
  if (!args.curatedOnly) {
    if (!isFullSha(args.sha)) {
      throw new Error(
        "A full 40-character commit SHA is required to fetch gstack (branch names and short SHAs are refused).\n" +
          "  node scripts/sync-gstack-skills.mjs --sha <sha>     (or GSTACK_SHA=<sha>)\n" +
          "  node scripts/sync-gstack-skills.mjs --curated-only  (offline, curated skills only)"
      );
    }
    // Fetch and verify everything before touching the disk.
    const files = await fetchGstack(args.sha);
    await writeGstackOutputs(args.sha, files);
  }
  await writeCurated();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error("sync-gstack-skills failed:", e.message ?? e);
    process.exit(1);
  });
}
