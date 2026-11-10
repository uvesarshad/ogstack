// Bump the plugin version in one go: manifest.json, package.json, versions.json
// (minAppVersion taken from manifest.json) and a new CHANGELOG.md heading.
//
//   node scripts/bump-version.mjs patch|minor|major|X.Y.Z [--dry-run]
//
// Does NOT commit or tag. See RELEASING.md. Release tags have no "v" prefix.

import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { applyBump, nextVersion } from "./lib/release.mjs";

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n");

function main(argv) {
  const dry = argv.includes("--dry-run");
  const spec = argv.find((a) => !a.startsWith("--"));
  if (!spec) {
    console.error("usage: node scripts/bump-version.mjs patch|minor|major|X.Y.Z [--dry-run]");
    process.exit(2);
  }
  const files = {
    manifest: readJson("manifest.json"),
    pkg: readJson("package.json"),
    versions: readJson("versions.json"),
    changelog: fs.readFileSync("CHANGELOG.md", "utf8"),
  };
  const target = nextVersion(files.manifest.version, spec);
  const now = new Date(); // local date, not UTC
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, "0")))
    .join("-");
  const out = applyBump(files, target, date);
  console.log(`${files.manifest.version} -> ${target}`);
  if (dry) {
    console.log("--dry-run: no files written");
    return;
  }
  writeJson("manifest.json", out.manifest);
  writeJson("package.json", out.pkg);
  writeJson("versions.json", out.versions);
  fs.writeFileSync("CHANGELOG.md", out.changelog);
  console.log("Updated manifest.json, package.json, versions.json, CHANGELOG.md.");
  console.log(`Now review the CHANGELOG section, commit, then tag exactly: ${target}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`bump-version: ${e.message}`);
    process.exit(1);
  }
}
