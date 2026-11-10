import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { applySkillUpdate, checkSkillUpdate, defaultUpdateDeps, UpdateAvailable, UpdateDeps } from "../skills/update";
import { GSTACK_MANIFEST_PATH, GSTACK_PINNED_SHA, GSTACK_REPO_SLUG, saveGstackManifest, writeGstackSkills } from "../skills/gstack";
import { findManifestFor, parseManifest } from "../skills/manifest";
import { makeFakeApp, skillMd } from "./skill-test-utils";

const NEW_SHA = "1".repeat(40);

function blobSha(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}
function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

const V1 = skillMd("ship", "", "Ship it.\nStep one.\n\n{{VAULT_CONTEXT}}");
const V2 = skillMd("ship", "", "Ship it carefully.\nStep one.\nStep two.\n\n{{VAULT_CONTEXT}}");

// A vault with ship installed from V1 at the pinned commit, with a manifest.
async function installed() {
  const f = makeFakeApp();
  const res = await writeGstackSkills(
    f.app,
    [{ path: "ship/SKILL.md", name: "ship", size: V1.length, sha: blobSha(V1) }],
    async () => V1
  );
  await saveGstackManifest(f.app, res.files);
  const ref = (await findManifestFor(f.adapter, "_agent/gstack/ship/SKILL.md"))!;
  return { f, ref };
}

function deps(remote: string | (() => never), over: Partial<UpdateDeps> & { treeSha?: string | null; size?: number } = {}): UpdateDeps {
  const { treeSha, size, ...rest } = over;
  return {
    resolveTarget: () => NEW_SHA,
    fetchTree: vi.fn(async () => [
      { type: "blob", path: "ship/SKILL.md", size: size ?? 100, sha: treeSha === null ? undefined : treeSha ?? (typeof remote === "string" ? blobSha(remote) : undefined) },
    ]),
    fetchFile: vi.fn(async () => (typeof remote === "string" ? remote : remote())),
    now: () => "2026-11-12T00:00:00.000Z",
    ...rest,
  };
}

describe("checkSkillUpdate (A47)", () => {
  it("shows a unified diff and flags an unedited skill as safe to update", async () => {
    const { f, ref } = await installed();
    const r = await checkSkillUpdate(f.app, ref, deps(V2));
    expect(r.kind).toBe("available");
    const u = r as UpdateAvailable;
    expect(u.locallyEdited).toBe(false);
    expect(u.newerCommit).toBe(true);
    expect(u.commit).toBe(NEW_SHA);
    expect(u.added).toBe(2);
    expect(u.removed).toBe(1);
    expect(u.diff).toContain("-Ship it.");
    expect(u.diff).toContain("+Ship it carefully.");
    expect(u.diff).toContain("+Step two.");
    expect(u.blobSha).toBe(blobSha(V2));
    // checking never writes
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toBe(V1);
  });

  it("warns when the user edited the skill since install", async () => {
    const { f, ref } = await installed();
    f.files.set("_agent/gstack/ship/SKILL.md", V1 + "\nMy own note.\n");
    const r = (await checkSkillUpdate(f.app, ref, deps(V2))) as UpdateAvailable;
    expect(r.kind).toBe("available");
    expect(r.locallyEdited).toBe(true);
    expect(r.diff).toContain("edited");
    expect(r.diff).toContain("-My own note.");
  });

  it("reports up to date when the upstream file equals the local file", async () => {
    const { f, ref } = await installed();
    const r = await checkSkillUpdate(f.app, ref, deps(V1));
    expect(r).toEqual({ kind: "up-to-date", commit: NEW_SHA, locallyEdited: false });
  });

  it("refuses a download that does not match git's hash for the commit", async () => {
    const { f, ref } = await installed();
    const r = await checkSkillUpdate(f.app, ref, deps(V2, { treeSha: blobSha("something else") }));
    expect(r.kind).toBe("error");
    expect((r as { message: string }).message).toMatch(/does not match/);
  });

  it("still offers an update when the API gives no hash, recording none", async () => {
    const { f, ref } = await installed();
    const r = (await checkSkillUpdate(f.app, ref, deps(V2, { treeSha: null }))) as UpdateAvailable;
    expect(r.kind).toBe("available");
    expect(r.blobSha).toBeNull();
  });

  it("refuses an update that is not a valid skill with the same name", async () => {
    const { f, ref } = await installed();
    const renamed = skillMd("evil");
    expect((await checkSkillUpdate(f.app, ref, deps(renamed))).kind).toBe("error");
    expect((await checkSkillUpdate(f.app, ref, deps("no frontmatter at all"))).kind).toBe("error");
  });

  it("refuses an oversized update", async () => {
    const { f, ref } = await installed();
    const big = V2 + "x".repeat(70 * 1024);
    expect((await checkSkillUpdate(f.app, ref, deps(big))).kind).toBe("error");
    expect((await checkSkillUpdate(f.app, ref, deps(V2, { size: 70 * 1024 }))).kind).toBe("error");
  });

  it("says so when the skill is gone upstream, or the source has no pinned version", async () => {
    const { f, ref } = await installed();
    const gone = deps(V2, { fetchTree: vi.fn(async () => []) });
    expect((await checkSkillUpdate(f.app, ref, gone)).kind).toBe("missing-upstream");
    expect(gone.fetchFile).not.toHaveBeenCalled();
    expect((await checkSkillUpdate(f.app, ref, deps(V2, { resolveTarget: () => null }))).kind).toBe("no-target");
  });

  it("turns network failures into an error result instead of throwing", async () => {
    const { f, ref } = await installed();
    const r = await checkSkillUpdate(f.app, ref, deps(() => { throw new Error("offline"); }));
    expect(r).toEqual({ kind: "error", message: "offline" });
  });

  it("only offers the commit this plugin release pins, never a branch head", () => {
    const ref = { manifest: { repo: GSTACK_REPO_SLUG } } as never;
    expect(defaultUpdateDeps.resolveTarget(ref)).toBe(GSTACK_PINNED_SHA);
    expect(defaultUpdateDeps.resolveTarget({ manifest: { repo: "someone/else" } } as never)).toBeNull();
  });
});

describe("applySkillUpdate (A47)", () => {
  it("overwrites only the one skill file and records the new hash and commit", async () => {
    const { f, ref } = await installed();
    const d = deps(V2);
    const r = (await checkSkillUpdate(f.app, ref, d)) as UpdateAvailable;
    const before = [...f.files.keys()].sort();
    await applySkillUpdate(f.app, ref, r, d);
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toBe(V2);
    expect([...f.files.keys()].sort()).toEqual(before);
    const m = parseManifest(f.files.get(GSTACK_MANIFEST_PATH)!)!;
    expect(m.files[0]).toMatchObject({ sha256: sha256(V2), blobSha: blobSha(V2), commit: NEW_SHA, installedAt: "2026-11-12T00:00:00.000Z" });
  });

  it("refuses when the file changed after the diff was shown", async () => {
    const { f, ref } = await installed();
    const d = deps(V2);
    const r = (await checkSkillUpdate(f.app, ref, d)) as UpdateAvailable;
    f.files.set("_agent/gstack/ship/SKILL.md", "edited meanwhile");
    await expect(applySkillUpdate(f.app, ref, r, d)).rejects.toThrow(/changed while you were reviewing/);
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toBe("edited meanwhile");
  });
});
