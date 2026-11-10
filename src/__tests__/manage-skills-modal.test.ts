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

import { ManageSkillsModal } from "../manage-skills-modal";
import { FakeModal } from "./obsidian-fakes";
import { flush, makeFakeApp, notices, skillMd } from "./skill-test-utils";

function names(m: FakeModal): string[] {
  return Array.from(m.contentEl.querySelectorAll(".gstack-manage-skills-name > span:first-child")).map((e) => e.textContent ?? "");
}

type Host = { settings: { disabledSkills?: string[] }; saveSettings?: () => Promise<void> };

async function open(f: ReturnType<typeof makeFakeApp>, onChanged: () => void = vi.fn(), host?: Host) {
  const modal = new ManageSkillsModal(f.app, onChanged, host);
  await modal.onOpen();
  return { m: modal as unknown as FakeModal, modal, onChanged: onChanged as ReturnType<typeof vi.fn> };
}

async function click(m: FakeModal, text: string): Promise<void> {
  m.button(text).click();
  await flush();
}

beforeEach(() => {
  notices.length = 0;
  FakeModal.instances.length = 0;
});
afterEach(() => vi.restoreAllMocks());

describe("ManageSkillsModal listing (A46)", () => {
  it("lists flat, foldered and nested (auto-installed gstack) skills", async () => {
    const f = makeFakeApp({
      "_agent/flat.md": skillMd("flat"),
      "_agent/dir/SKILL.md": skillMd("dir"),
      "_agent/gstack/autoplan/SKILL.md": skillMd("autoplan"),
      "_agent/gstack/qa/SKILL.md": skillMd("qa"),
      "_agent/gstack/qa/README.md": "not a skill",
    });
    const { m } = await open(f);
    expect(names(m).sort()).toEqual(["autoplan", "dir", "flat", "qa"]);
  });

  it("groups skills by source folder, top-level first", async () => {
    const f = makeFakeApp({
      "_agent/zed.md": skillMd("zed"),
      "_agent/gstack/qa/SKILL.md": skillMd("qa"),
      "_agent/acme/pack/x/SKILL.md": skillMd("x"),
    });
    const { m } = await open(f);
    const headings = Array.from(m.contentEl.querySelectorAll("h4")).map((h) => h.textContent);
    expect(headings).toEqual(["_agent/", "_agent/acme/pack/", "_agent/gstack/"]);
  });

  it("shows an empty-state message with no skills", async () => {
    const { m } = await open(makeFakeApp());
    expect(m.contentEl.textContent).toContain("No custom skills installed");
  });

  it("shows version and source when the frontmatter gives them", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a", "version: 2.1.0\nsource: github.com/o/r\n") });
    const { m } = await open(f);
    expect(m.contentEl.textContent).toContain("v2.1.0");
    expect(m.contentEl.textContent).toContain("Source: github.com/o/r");
  });

  it("flags duplicate names and marks the loser as not loaded", async () => {
    const f = makeFakeApp({
      "_agent/dup.md": skillMd("dup"),
      "_agent/pack/dup/SKILL.md": skillMd("dup"),
    });
    const { m } = await open(f);
    const text = m.contentEl.textContent ?? "";
    expect(text).toContain("duplicate name");
    expect(text).toContain("not loaded");
    expect(text).toContain("Also declared by: _agent/pack/dup/SKILL.md");
  });

  it("flags a custom skill that shadows a built-in", async () => {
    const f = makeFakeApp({ "_agent/research.md": skillMd("research") });
    const { m } = await open(f);
    expect(m.contentEl.textContent).toContain("a built-in skill");
  });
});

describe("ManageSkillsModal delete (A46)", () => {
  it("uses an in-modal confirm step, never window.confirm", async () => {
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal("confirm", confirmSpy);
    const f = makeFakeApp({ "_agent/gstack/qa/SKILL.md": skillMd("qa") });
    const { m, onChanged } = await open(f);
    await click(m, "Delete");
    expect(f.adapter.rmdir).not.toHaveBeenCalled();
    expect(m.contentEl.textContent).toContain('Delete "qa"?');
    await click(m, "Cancel");
    expect(f.adapter.rmdir).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(m.contentEl.textContent).not.toContain("Confirm delete");
    expect(confirmSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("removes only the skill's own folder, not the shared parent or siblings", async () => {
    const f = makeFakeApp({
      "_agent/gstack/qa/SKILL.md": skillMd("qa"),
      "_agent/gstack/qa/helper.txt": "asset",
      "_agent/gstack/ship/SKILL.md": skillMd("ship"),
    });
    const { m, onChanged } = await open(f);
    // Delete the qa row: its confirm text names the folder.
    const row = Array.from(m.contentEl.querySelectorAll(".gstack-manage-skills-item")).find((r) => r.textContent?.includes("qa description"))!;
    (row.querySelector('button[aria-label="Delete qa"]') as HTMLButtonElement).click();
    await flush();
    await click(m, "Confirm delete");
    expect(f.adapter.rmdir).toHaveBeenCalledTimes(1);
    expect(f.adapter.rmdir).toHaveBeenCalledWith("_agent/gstack/qa", true);
    expect(f.files.has("_agent/gstack/ship/SKILL.md")).toBe(true);
    expect(f.files.has("_agent/gstack/qa/helper.txt")).toBe(false);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(names(m)).toEqual(["ship"]);
  });

  it("a flat skill is removed as a file", async () => {
    const f = makeFakeApp({ "_agent/flat.md": skillMd("flat"), "_agent/other.md": skillMd("other") });
    const { m } = await open(f);
    (m.contentEl.querySelector('button[aria-label="Delete flat"]') as HTMLButtonElement).click();
    await flush();
    await click(m, "Confirm delete");
    expect(f.adapter.remove).toHaveBeenCalledWith("_agent/flat.md");
    expect(f.adapter.rmdir).not.toHaveBeenCalled();
    expect(f.files.has("_agent/other.md")).toBe(true);
  });

  it("a SKILL.md sitting directly in _agent/ never removes _agent itself", async () => {
    const f = makeFakeApp({ "_agent/SKILL.md": skillMd("rootskill"), "_agent/other.md": skillMd("other") });
    const { m } = await open(f);
    (m.contentEl.querySelector('button[aria-label="Delete rootskill"]') as HTMLButtonElement).click();
    await flush();
    await click(m, "Confirm delete");
    expect(f.adapter.rmdir).not.toHaveBeenCalled();
    expect(f.adapter.remove).toHaveBeenCalledWith("_agent/SKILL.md");
    expect(f.files.has("_agent/other.md")).toBe(true);
  });

  it("a bundle folder that also holds other skills loses only its own SKILL.md", async () => {
    const f = makeFakeApp({
      "_agent/bundle/SKILL.md": skillMd("outer"),
      "_agent/bundle/inner/SKILL.md": skillMd("inner"),
    });
    const { m } = await open(f);
    (m.contentEl.querySelector('button[aria-label="Delete outer"]') as HTMLButtonElement).click();
    await flush();
    await click(m, "Confirm delete");
    expect(f.adapter.rmdir).not.toHaveBeenCalled();
    expect(f.adapter.remove).toHaveBeenCalledWith("_agent/bundle/SKILL.md");
    expect(f.files.has("_agent/bundle/inner/SKILL.md")).toBe(true);
  });

  it("re-renders through one render path: onOpen/onClose are not re-invoked", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a"), "_agent/b.md": skillMd("b") });
    const { m, modal } = await open(f);
    const openSpy = vi.spyOn(modal, "onOpen");
    const closeSpy = vi.spyOn(modal, "onClose");
    (m.contentEl.querySelector('button[aria-label="Delete a"]') as HTMLButtonElement).click();
    await flush();
    await click(m, "Confirm delete");
    expect(openSpy).not.toHaveBeenCalled();
    expect(closeSpy).not.toHaveBeenCalled();
    expect(names(m)).toEqual(["b"]);
  });

  it("surfaces a delete failure and keeps the row", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
    f.adapter.remove.mockRejectedValueOnce(new Error("locked"));
    const { m, onChanged } = await open(f);
    (m.contentEl.querySelector('button[aria-label="Delete a"]') as HTMLButtonElement).click();
    await flush();
    await click(m, "Confirm delete");
    expect(notices.join("\n")).toContain("could not delete a — locked");
    expect(onChanged).not.toHaveBeenCalled();
    expect(names(m)).toEqual(["a"]);
  });
});

describe("ManageSkillsModal enable/disable (A46)", () => {
  it("persists disabledSkills through the host, notifies, and flips the button", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a"), "_agent/b.md": skillMd("b") });
    const host = { settings: { disabledSkills: [] as string[] }, saveSettings: vi.fn().mockResolvedValue(undefined) };
    const onChanged = vi.fn();
    const { m } = await open(f, onChanged, host);
    (m.contentEl.querySelector('button[aria-label="Disable a"]') as HTMLButtonElement).click();
    await flush();
    expect(host.settings.disabledSkills).toEqual(["a"]);
    expect(host.saveSettings).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(m.contentEl.querySelector('button[aria-label="Enable a"]')).not.toBeNull();
    expect(m.contentEl.textContent).toContain("1 disabled");

    (m.contentEl.querySelector('button[aria-label="Enable a"]') as HTMLButtonElement).click();
    await flush();
    expect(host.settings.disabledSkills).toEqual([]);
    expect(host.saveSettings).toHaveBeenCalledTimes(2);
  });

  it("shows disabled state from existing settings", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
    const { m } = await open(f, vi.fn(), { settings: { disabledSkills: ["a"] } });
    expect(m.contentEl.querySelector('button[aria-label="Enable a"]')).not.toBeNull();
    expect(m.contentEl.textContent).toContain("disabled");
  });

  it("offers no toggle without a settings host (3-argument callers)", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
    const { m } = await open(f);
    expect(m.contentEl.querySelector('button[aria-label="Disable a"]')).toBeNull();
  });

  it("a failing save is reported, not thrown", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
    const host = { settings: { disabledSkills: [] as string[] }, saveSettings: vi.fn().mockRejectedValue(new Error("disk full")) };
    const { m } = await open(f, vi.fn(), host);
    (m.contentEl.querySelector('button[aria-label="Disable a"]') as HTMLButtonElement).click();
    await flush();
    expect(notices.join("\n")).toContain("disk full");
  });
});

describe("ManageSkillsModal open", () => {
  it("opens the skill file and closes the dialog", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
    const { m } = await open(f);
    (m.contentEl.querySelector('button[aria-label="Open a SKILL.md"]') as HTMLButtonElement).click();
    expect((f.app as unknown as { workspace: { openLinkText: ReturnType<typeof vi.fn> } }).workspace.openLinkText)
      .toHaveBeenCalledWith("_agent/a.md", "", true);
    expect(m.closed).toBe(true);
  });
});
