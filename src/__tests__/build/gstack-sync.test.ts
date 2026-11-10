// Pure-logic tests for the skill sync script helpers and the vault-path guard.
// @ts-nocheck
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  gitBlobSha,
  isFullSha,
  parseArgs,
  selectSkillPaths,
  selectSkills,
} from "../../../scripts/lib/gstack.mjs";
import { resolveVaultPluginDir } from "../../../scripts/lib/vault-path.mjs";

const root = path.resolve(__dirname, "../../..");

describe("gitBlobSha", () => {
  it("matches git's blob ids", () => {
    // `git hash-object` of an empty file and of "hello\n".
    expect(gitBlobSha(Buffer.from(""))).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    expect(gitBlobSha(Buffer.from("hello\n"))).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
  });
  it("uses byte length, not character count", () => {
    expect(gitBlobSha("é")).toBe(gitBlobSha(Buffer.from([0xc3, 0xa9])));
  });
});

describe("isFullSha / parseArgs", () => {
  it("only accepts 40 lowercase hex chars", () => {
    expect(isFullSha("a".repeat(40))).toBe(true);
    expect(isFullSha("main")).toBe(false);
    expect(isFullSha("abc1234")).toBe(false);
    expect(isFullSha("A".repeat(40))).toBe(false);
  });
  it("reads --sha, --sha=, GSTACK_SHA and --curated-only", () => {
    const sha = "b".repeat(40);
    expect(parseArgs(["--sha", sha]).sha).toBe(sha);
    expect(parseArgs([`--sha=${sha}`]).sha).toBe(sha);
    expect(parseArgs([], { GSTACK_SHA: sha }).sha).toBe(sha);
    expect(parseArgs(["--curated-only"]).curatedOnly).toBe(true);
    expect(() => parseArgs(["--bogus"])).toThrow(/Unknown argument/);
  });
});

describe("skill selection", () => {
  it("keeps nested SKILL.md blobs and drops tests, root and non-blobs", () => {
    const tree = [
      { type: "blob", path: "SKILL.md" },
      { type: "blob", path: "ship/SKILL.md" },
      { type: "blob", path: "test/fixtures/SKILL.md" },
      { type: "tree", path: "qa/SKILL.md" },
      { type: "blob", path: "qa/README.md" },
    ];
    expect(selectSkillPaths(tree)).toEqual(["ship/SKILL.md"]);
  });
  it("dedupes by name and skips reserved and nameless skills", () => {
    const mk = (p, name) => ({
      path: p,
      content: name ? `---\nname: ${name}\n---\nbody` : "no frontmatter",
      blobSha: "x",
      sha256: "y",
    });
    const { skills, skipped } = selectSkills([
      mk("b/SKILL.md", "beta"),
      mk("a/SKILL.md", "alpha"),
      mk("c/SKILL.md", "alpha"),
      mk("d/SKILL.md", "review"),
      mk("e/SKILL.md", null),
    ]);
    expect(skills.map((s) => s.name)).toEqual(["alpha", "beta"]);
    expect(skipped).toEqual({ noName: 1, reserved: 1, duplicate: 1 });
  });
});

describe("sync script source", () => {
  const src = fs.readFileSync(path.join(root, "scripts/sync-gstack-skills.mjs"), "utf8");
  it("never disables TLS verification", () => {
    expect(src).not.toMatch(/rejectUnauthorized/);
    expect(src).not.toMatch(/NODE_TLS_REJECT_UNAUTHORIZED/);
  });
  it("does not write gstack data into src/", () => {
    expect(src).not.toMatch(/src\/gstack-skill-data/);
    expect(fs.existsSync(path.join(root, "src/gstack-skill-data.ts"))).toBe(false);
  });
});

describe("resolveVaultPluginDir", () => {
  const fakeFs = (dirs: string[]) => ({
    statSync(p: string) {
      if (!dirs.includes(p)) throw new Error("ENOENT");
      return { isDirectory: () => true };
    },
  });
  it("returns the plugin dir for a real vault", () => {
    const f = fakeFs(["/v", path.join("/v", ".obsidian")]);
    const r = resolveVaultPluginDir("/v", f);
    expect(r.warning).toBeNull();
    expect(r.dir).toBe(path.join("/v", ".obsidian", "plugins", "ogstack"));
  });
  it("strips quotes around the path", () => {
    const f = fakeFs(["/v", path.join("/v", ".obsidian")]);
    expect(resolveVaultPluginDir('"/v"', f).dir).not.toBeNull();
  });
  it("skips with a warning when the folder is missing (typo)", () => {
    const r = resolveVaultPluginDir("/vualt", fakeFs(["/v"]));
    expect(r.dir).toBeNull();
    expect(r.warning).toMatch(/not an existing folder/);
  });
  it("skips with a warning when the folder is not a vault", () => {
    const r = resolveVaultPluginDir("/v", fakeFs(["/v"]));
    expect(r.dir).toBeNull();
    expect(r.warning).toMatch(/no \.obsidian/);
  });
  it("skips an empty value", () => {
    expect(resolveVaultPluginDir("  ", fakeFs([])).dir).toBeNull();
  });
});
