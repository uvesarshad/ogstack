// Pure-logic tests for the release scripts. Nothing here reads or writes the
// real repo files except read-only checks that the workflow/script text keeps
// its guarantees.
// @ts-nocheck
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  applyBump,
  checkVersionSync,
  isValidVersion,
  nextVersion,
  prependChangelogHeading,
} from "../../../scripts/lib/release.mjs";

const root = path.resolve(__dirname, "../../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const CHANGELOG = `# Changelog

Intro text.

## [0.2.0] — 2026-05-20

First release.
`;

describe("isValidVersion", () => {
  it("accepts plain X.Y.Z only", () => {
    expect(isValidVersion("0.2.2")).toBe(true);
    expect(isValidVersion("10.0.1")).toBe(true);
    expect(isValidVersion("v0.2.2")).toBe(false);
    expect(isValidVersion("1.2")).toBe(false);
    expect(isValidVersion("1.2.3-beta.1")).toBe(false);
    expect(isValidVersion("01.2.3")).toBe(false);
    expect(isValidVersion(undefined)).toBe(false);
  });
});

describe("nextVersion", () => {
  it("bumps patch, minor and major", () => {
    expect(nextVersion("0.2.2", "patch")).toBe("0.2.3");
    expect(nextVersion("0.2.2", "minor")).toBe("0.3.0");
    expect(nextVersion("0.2.2", "major")).toBe("1.0.0");
  });
  it("accepts a larger explicit version", () => {
    expect(nextVersion("0.2.2", "0.4.0")).toBe("0.4.0");
  });
  it("rejects same, lower, v-prefixed and unknown specs", () => {
    expect(() => nextVersion("0.2.2", "0.2.2")).toThrow(/greater/);
    expect(() => nextVersion("0.2.2", "0.1.0")).toThrow(/greater/);
    expect(() => nextVersion("0.2.2", "v0.3.0")).toThrow(/Unknown bump/);
    expect(() => nextVersion("0.2.2", "huge")).toThrow(/Unknown bump/);
  });
});

describe("prependChangelogHeading", () => {
  it("inserts a heading above the newest release when there is no Unreleased", () => {
    const out = prependChangelogHeading(CHANGELOG, "0.3.0", "2026-12-01");
    expect(out.indexOf("## [0.3.0] — 2026-12-01")).toBeGreaterThan(out.indexOf("Intro text."));
    expect(out.indexOf("## [0.3.0]")).toBeLessThan(out.indexOf("## [0.2.0]"));
    expect(out).toContain("## [0.2.0] — 2026-05-20");
  });
  it("promotes Unreleased content and keeps an empty Unreleased on top", () => {
    const src = CHANGELOG.replace("## [0.2.0]", "## [Unreleased]\n\n- new thing\n\n## [0.2.0]");
    const out = prependChangelogHeading(src, "0.3.0", "2026-12-01");
    const u = out.indexOf("## [Unreleased]");
    const v = out.indexOf("## [0.3.0] — 2026-12-01");
    expect(u).toBeGreaterThan(-1);
    expect(v).toBeGreaterThan(u);
    expect(out.indexOf("- new thing")).toBeGreaterThan(v);
    expect(out.indexOf("- new thing")).toBeLessThan(out.indexOf("## [0.2.0]"));
  });
});

describe("applyBump", () => {
  const files = {
    manifest: { id: "ogstack", version: "0.2.2", minAppVersion: "1.4.4" },
    pkg: { name: "ogstack", version: "0.2.2" },
    versions: { "0.2.2": "1.0.0" },
    changelog: CHANGELOG,
  };
  it("updates every file without mutating the inputs", () => {
    const snapshot = JSON.stringify(files);
    const out = applyBump(files, "0.2.3", "2026-12-01");
    expect(out.manifest.version).toBe("0.2.3");
    expect(out.pkg.version).toBe("0.2.3");
    expect(out.versions).toEqual({ "0.2.2": "1.0.0", "0.2.3": "1.4.4" });
    expect(out.changelog).toContain("## [0.2.3] — 2026-12-01");
    expect(JSON.stringify(files)).toBe(snapshot);
  });
  it("rejects a bad version or a manifest without minAppVersion", () => {
    expect(() => applyBump(files, "v0.2.3", "2026-12-01")).toThrow();
    expect(() => applyBump({ ...files, manifest: { version: "0.2.2" } }, "0.2.3", "2026-12-01")).toThrow(/minAppVersion/);
  });
});

describe("checkVersionSync", () => {
  const ok = {
    manifest: { version: "0.3.0", minAppVersion: "1.4.4" },
    pkg: { version: "0.3.0" },
    versions: { "0.3.0": "1.4.4" },
    changelog: "## [0.3.0] — 2026-12-01\n",
    tag: "0.3.0",
  };
  it("passes when everything agrees", () => {
    expect(checkVersionSync(ok)).toEqual([]);
  });
  it("flags a v-prefixed or mismatched tag", () => {
    expect(checkVersionSync({ ...ok, tag: "v0.3.0" }).join("\n")).toMatch(/"v" prefix/);
    expect(checkVersionSync({ ...ok, tag: "0.3.1" }).join("\n")).toMatch(/tag "0.3.1"/);
  });
  it("flags package.json, versions.json and changelog drift", () => {
    expect(checkVersionSync({ ...ok, pkg: { version: "0.2.9" } }).join("\n")).toMatch(/package\.json/);
    expect(checkVersionSync({ ...ok, versions: {} }).join("\n")).toMatch(/versions\.json has no entry/);
    expect(checkVersionSync({ ...ok, versions: { "0.3.0": "1.0.0" } }).join("\n")).toMatch(/minAppVersion/);
    expect(checkVersionSync({ ...ok, changelog: "## [0.2.0]\n" }).join("\n")).toMatch(/CHANGELOG/);
  });
  it("tag is optional", () => {
    expect(checkVersionSync({ ...ok, tag: undefined })).toEqual([]);
  });
});

describe("repo release files", () => {
  it("manifest, package.json, versions.json and changelog are in sync today", () => {
    const errors = checkVersionSync({
      manifest: JSON.parse(read("manifest.json")),
      pkg: JSON.parse(read("package.json")),
      versions: JSON.parse(read("versions.json")),
      changelog: read("CHANGELOG.md"),
    });
    // versions.json records the floor each version shipped with; only the
    // minAppVersion mapping may lag until the next bump.
    expect(errors.filter((e) => !/versions\.json\["/.test(e))).toEqual([]);
  });
  it("release workflow triggers on un-prefixed tags and runs the sync check and typecheck", () => {
    const wf = read(".github/workflows/release.yml");
    expect(wf).toMatch(/\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+/);
    expect(wf).not.toMatch(/"v\*"/);
    expect(wf).toMatch(/check-version-sync\.mjs/);
    expect(wf).toMatch(/npm run typecheck/);
    expect(wf.indexOf("check-version-sync")).toBeLessThan(wf.indexOf("npm run build"));
  });
  it("build runs typecheck first and obsidian is pinned exactly", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.scripts.typecheck).toBe("tsc --noEmit");
    expect(pkg.scripts.build).toMatch(/^npm run typecheck && /);
    expect(pkg.devDependencies.obsidian).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
