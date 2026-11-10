import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const fakes = await import("./obsidian-fakes");
  const utils = await import("./skill-test-utils");
  class Notice {
    constructor(public message: string) { utils.notices.push(message); }
  }
  return { ...actual, Modal: fakes.FakeModal, Notice };
});

import { createHash } from "node:crypto";
import { ManageSkillsModal } from "../manage-skills-modal";
import { saveGstackManifest, writeGstackSkills } from "../skills/gstack";
import { FakeModal } from "./obsidian-fakes";
import { flush, makeFakeApp, notices, skillMd } from "./skill-test-utils";

const NEW_SHA = "2".repeat(40);
const V1 = skillMd("ship", "", "Ship it.\nStep one.\n\n{{VAULT_CONTEXT}}");
const V2 = skillMd("ship", "", "Ship it carefully.\nStep one.\n\n{{VAULT_CONTEXT}}");

function blob(t: string): string {
  const b = Buffer.from(t, "utf8");
  return createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
}

async function click(m: FakeModal, text: string): Promise<void> {
  m.button(text).click();
  await flush();
  // Hashing and the fake network are real async work; wait until the panel settles.
  await vi.waitFor(() => expect(m.contentEl.textContent).not.toMatch(/Checking GitHub|Updating…/));
}

beforeEach(() => {
  notices.length = 0;
  FakeModal.instances.length = 0;
});
afterEach(() => vi.restoreAllMocks());

async function setup() {
  const f = makeFakeApp({ "_agent/own.md": skillMd("own") });
  const res = await writeGstackSkills(f.app, [{ path: "ship/SKILL.md", name: "ship", size: 10, sha: blob(V1) }], async () => V1);
  await saveGstackManifest(f.app, res.files);
  const deps = (remote: string) => ({
    resolveTarget: () => NEW_SHA,
    fetchTree: vi.fn(async () => [{ type: "blob", path: "ship/SKILL.md", size: 50, sha: blob(remote) }]),
    fetchFile: vi.fn(async () => remote),
    now: () => "2026-11-12T00:00:00.000Z",
  });
  return { f, deps };
}

async function openWith(f: ReturnType<typeof makeFakeApp>, d: unknown, onChanged: () => void = vi.fn()) {
  const modal = new ManageSkillsModal(f.app, onChanged, undefined, d as never);
  await modal.onOpen();
  return { m: modal as unknown as FakeModal, onChanged: onChanged as ReturnType<typeof vi.fn> };
}

describe("ManageSkillsModal check for updates (A47)", () => {
  it("offers the check only for skills installed with a manifest", async () => {
    const { f, deps } = await setup();
    const { m } = await openWith(f, deps(V2));
    expect(m.contentEl.querySelector('button[aria-label="Check for updates to ship"]')).not.toBeNull();
    expect(m.contentEl.querySelector('button[aria-label="Check for updates to own"]')).toBeNull();
  });

  it("shows a diff and writes nothing until the user confirms", async () => {
    const { f, deps } = await setup();
    const { m, onChanged } = await openWith(f, deps(V2));
    await click(m, "Check for updates");
    const lines = Array.from(m.contentEl.querySelectorAll(".gstack-diff-line")).map((e) => e.textContent);
    expect(lines).toContain("-Ship it.");
    expect(lines).toContain("+Ship it carefully.");
    expect(m.contentEl.querySelector(".gstack-diff-add")).not.toBeNull();
    expect(m.contentEl.querySelector(".gstack-diff-del")).not.toBeNull();
    expect(m.contentEl.textContent).toContain("nothing is written until you confirm");
    expect(m.contentEl.textContent).not.toContain("you have edited this skill");
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toBe(V1);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("cancel leaves the skill untouched", async () => {
    const { f, deps } = await setup();
    const { m, onChanged } = await openWith(f, deps(V2));
    await click(m, "Check for updates");
    await click(m, "Cancel");
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toBe(V1);
    expect(m.contentEl.querySelector(".gstack-diff-line")).toBeNull();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("applies after confirmation, reloads skills and updates the manifest", async () => {
    const { f, deps } = await setup();
    const { m, onChanged } = await openWith(f, deps(V2));
    await click(m, "Check for updates");
    await click(m, "Apply update");
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toBe(V2);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(m.contentEl.textContent).toContain("Updated to commit 2222222");
    expect(f.files.get("_agent/gstack/.ogstack-manifest.json")).toContain(NEW_SHA);
  });

  it("gives an extra warning and a different button when the user edited the skill", async () => {
    const { f, deps } = await setup();
    f.files.set("_agent/gstack/ship/SKILL.md", V1 + "\nMy edit.\n");
    const { m } = await openWith(f, deps(V2));
    await click(m, "Check for updates");
    expect(m.contentEl.textContent).toContain("you have edited this skill");
    expect(m.contentEl.querySelector('button[aria-label="Apply update to ship"]')?.textContent).toBe("Overwrite my edits and update");
    await click(m, "Cancel");
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toContain("My edit.");
  });

  it("says when the skill is up to date and offers no apply button", async () => {
    const { f, deps } = await setup();
    const { m } = await openWith(f, deps(V1));
    await click(m, "Check for updates");
    expect(m.contentEl.textContent).toContain("Up to date");
    expect(m.contentEl.querySelector('button[aria-label="Apply update to ship"]')).toBeNull();
  });

  it("shows a refused download as an error without a way to apply it", async () => {
    const { f, deps } = await setup();
    const d = deps(V2);
    d.fetchTree = vi.fn(async () => [{ type: "blob", path: "ship/SKILL.md", size: 50, sha: "0".repeat(40) }]);
    const { m } = await openWith(f, d);
    await click(m, "Check for updates");
    expect(m.contentEl.textContent).toContain("Could not check");
    expect(m.contentEl.textContent).toContain("refused");
    expect(m.contentEl.querySelector('button[aria-label="Apply update to ship"]')).toBeNull();
    expect(f.files.get("_agent/gstack/ship/SKILL.md")).toBe(V1);
  });

  it("never checks on its own: opening the dialog makes no network call", async () => {
    const { f, deps } = await setup();
    const d = deps(V2);
    await openWith(f, d);
    expect(d.fetchTree).not.toHaveBeenCalled();
    expect(d.fetchFile).not.toHaveBeenCalled();
  });

  it("keeps the existing delete confirmation for a manifest skill", async () => {
    const { f, deps } = await setup();
    const { m } = await openWith(f, deps(V2));
    (m.contentEl.querySelector('button[aria-label="Delete ship"]') as HTMLButtonElement).click();
    await flush();
    expect(m.contentEl.textContent).toContain('Delete "ship"?');
  });
});
