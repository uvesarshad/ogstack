// Fail unless manifest.json, package.json, versions.json, CHANGELOG.md (and the
// optional release tag) agree on the version.
//
//   node scripts/check-version-sync.mjs [tag]
//
// CI passes the pushed tag name (no "v" prefix) as the argument.

import fs from "node:fs";
import { checkVersionSync } from "./lib/release.mjs";

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const tag = process.argv[2];
const errors = checkVersionSync({
  manifest: readJson("manifest.json"),
  pkg: readJson("package.json"),
  versions: readJson("versions.json"),
  changelog: fs.readFileSync("CHANGELOG.md", "utf8"),
  tag,
});
if (errors.length) {
  console.error("Version sync check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("Version sync OK");
