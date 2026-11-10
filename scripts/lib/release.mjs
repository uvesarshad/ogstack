// Pure release helpers shared by scripts/bump-version.mjs and
// scripts/check-version-sync.mjs. Nothing in here touches the disk or network,
// so it can be unit-tested directly (src/__tests__/build/release.test.ts).
//
// Tag style: Obsidian and BRAT require the release tag to equal the manifest
// version exactly, with NO leading "v" (e.g. `0.3.0`, never `v0.3.0`).

export const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function isValidVersion(v) {
  return typeof v === "string" && VERSION_RE.test(v);
}

export function compareVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

// Resolve "patch" | "minor" | "major" | an explicit X.Y.Z against `current`.
export function nextVersion(current, spec) {
  if (!isValidVersion(current)) throw new Error(`Current version "${current}" is not X.Y.Z`);
  if (isValidVersion(spec)) {
    if (compareVersions(spec, current) <= 0) {
      throw new Error(`New version ${spec} must be greater than current ${current}`);
    }
    return spec;
  }
  const [maj, min, pat] = current.split(".").map(Number);
  if (spec === "major") return `${maj + 1}.0.0`;
  if (spec === "minor") return `${maj}.${min + 1}.0`;
  if (spec === "patch") return `${maj}.${min}.${pat + 1}`;
  throw new Error(`Unknown bump "${spec}": use patch, minor, major or an explicit X.Y.Z (no "v" prefix)`);
}

// Insert (or promote) a changelog heading for `version`.
//  - If an "## [Unreleased]" section exists, its body becomes the new version's
//    body and a fresh empty Unreleased heading is kept above it.
//  - Otherwise a new heading with a placeholder body is inserted above the
//    newest existing release.
export function prependChangelogHeading(changelog, version, date) {
  const heading = `## [${version}] — ${date}`;
  const unreleased = /^## \[Unreleased\][^\n]*$/m.exec(changelog);
  if (unreleased) {
    return (
      changelog.slice(0, unreleased.index) +
      "## [Unreleased]\n\n" +
      heading +
      changelog.slice(unreleased.index + unreleased[0].length)
    );
  }
  const first = /^## \[/m.exec(changelog);
  const block = `${heading}\n\n- TODO: describe user-visible changes\n\n`;
  if (!first) return changelog.replace(/\s*$/, "\n\n") + block.replace(/\n+$/, "\n");
  return changelog.slice(0, first.index) + block + changelog.slice(first.index);
}

// Compute every file's new contents. `files` = { manifest, pkg, versions } as
// parsed JSON plus `changelog` as text. Returns new values; never writes.
export function applyBump(files, newVersion, date) {
  if (!isValidVersion(newVersion)) throw new Error(`"${newVersion}" is not X.Y.Z`);
  const manifest = { ...files.manifest, version: newVersion };
  const pkg = { ...files.pkg, version: newVersion };
  const minApp = manifest.minAppVersion;
  if (typeof minApp !== "string" || minApp === "") throw new Error("manifest.json has no minAppVersion");
  const versions = { ...files.versions, [newVersion]: minApp };
  const changelog = prependChangelogHeading(files.changelog, newVersion, date);
  return { manifest, pkg, versions, changelog };
}

// Return a list of human-readable problems; empty list means in sync.
// `tag` is optional (CI passes the pushed tag name).
export function checkVersionSync({ manifest, pkg, versions, changelog, tag }) {
  const errors = [];
  const mv = manifest && manifest.version;
  if (!isValidVersion(mv)) errors.push(`manifest.json version "${mv}" is not X.Y.Z`);
  if (!pkg || pkg.version !== mv) {
    errors.push(`package.json version "${pkg && pkg.version}" != manifest.json version "${mv}"`);
  }
  if (tag !== undefined) {
    if (/^v/.test(tag)) {
      errors.push(`tag "${tag}" has a "v" prefix; Obsidian/BRAT need the tag to equal the version exactly ("${mv}")`);
    } else if (tag !== mv) {
      errors.push(`tag "${tag}" != manifest.json version "${mv}"`);
    }
  }
  if (!versions || typeof versions[mv] !== "string") {
    errors.push(`versions.json has no entry for ${mv}`);
  } else if (manifest && versions[mv] !== manifest.minAppVersion) {
    errors.push(`versions.json["${mv}"] is "${versions[mv]}" but manifest.json minAppVersion is "${manifest.minAppVersion}"`);
  }
  if (typeof changelog === "string" && !changelog.includes(`## [${mv}]`)) {
    errors.push(`CHANGELOG.md has no "## [${mv}]" section`);
  }
  return errors;
}
