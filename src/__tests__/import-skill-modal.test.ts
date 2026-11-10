import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const fakes = await import("./obsidian-fakes");
  return { ...actual, Modal: fakes.FakeModal };
});

import { requestUrl } from "obsidian";
import { encodePath, ImportSkillModal, isSafeSkillName, SCAN_CAP } from "../import-skill-modal";
import { FakeModal } from "./obsidian-fakes";
import { flush, makeFakeApp, skillMd } from "./skill-test-utils";

describe("isSafeSkillName", () => {
  it("accepts plain names", () => {
    expect(isSafeSkillName("research")).toBe(true);
    expect(isSafeSkillName("vault-agent")).toBe(true);
    expect(isSafeSkillName("Plan_2")).toBe(true);
    expect(isSafeSkillName("a")).toBe(true);
  });

  it("rejects path traversal", () => {
    expect(isSafeSkillName("..")).toBe(false);
    expect(isSafeSkillName(".")).toBe(false);
    expect(isSafeSkillName("../../etc/passwd")).toBe(false);
    expect(isSafeSkillName("../skill")).toBe(false);
  });

  it("rejects path separators", () => {
    expect(isSafeSkillName("foo/bar")).toBe(false);
    expect(isSafeSkillName("foo\\bar")).toBe(false);
    expect(isSafeSkillName("a/b/c")).toBe(false);
  });

  it("rejects shell metacharacters and spaces", () => {
    expect(isSafeSkillName("foo bar")).toBe(false);
    expect(isSafeSkillName("foo;rm -rf")).toBe(false);
    expect(isSafeSkillName("foo&bar")).toBe(false);
    expect(isSafeSkillName("foo|bar")).toBe(false);
    expect(isSafeSkillName("foo$bar")).toBe(false);
  });

  it("rejects names that start with non-alphanumeric", () => {
    expect(isSafeSkillName("-foo")).toBe(false);
    expect(isSafeSkillName("_foo")).toBe(false);
  });

  it("rejects empty and overlong names", () => {
    expect(isSafeSkillName("")).toBe(false);
    expect(isSafeSkillName("a".repeat(41))).toBe(false);
    expect(isSafeSkillName("a".repeat(40))).toBe(true);
  });

  it("rejects non-string input", () => {
    expect(isSafeSkillName(null as unknown as string)).toBe(false);
    expect(isSafeSkillName(undefined as unknown as string)).toBe(false);
    expect(isSafeSkillName(42 as unknown as string)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Modal behaviour (A47)
// ---------------------------------------------------------------------------

const ru = requestUrl as unknown as ReturnType<typeof vi.fn>;
const res = (text = "", json: unknown = {}) => ({ status: 200, text, json, headers: {} });

interface Opened {
  m: FakeModal;
  modal: ImportSkillModal;
  f: ReturnType<typeof makeFakeApp>;
  onImported: ReturnType<typeof vi.fn>;
  status: () => string;
  type: (url: string) => void;
}

function openModal(initial: Record<string, string> = {}): Opened {
  const f = makeFakeApp(initial);
  const onImported = vi.fn();
  const modal = new ImportSkillModal(f.app, onImported);
  const m = modal as unknown as FakeModal;
  m.open();
  const input = m.contentEl.querySelector("input.gstack-import-url") as HTMLInputElement;
  return {
    m, modal, f, onImported,
    status: () => m.contentEl.querySelector(".gstack-import-status")!.textContent ?? "",
    type: (url) => { input.value = url; input.dispatchEvent(new Event("input")); },
  };
}

// Route requestUrl by URL: repo metadata, tree, raw files.
function routeRepo(tree: string[], files: Record<string, string>, onRaw?: (url: string) => void): void {
  ru.mockImplementation(async ({ url }: { url: string }) => {
    if (/api\.github\.com\/repos\/[^/]+\/[^/]+$/.test(url)) return res("", { default_branch: "main" });
    if (url.includes("/git/trees/")) return res("", { tree: tree.map((path) => ({ path, type: "blob" })) });
    onRaw?.(url);
    const key = Object.keys(files).find((k) => url.endsWith(encodePath(k)));
    return key ? res(files[key]) : { status: 404, text: "", json: {}, headers: {} };
  });
}

beforeEach(() => {
  ru.mockReset();
  FakeModal.instances.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("encodePath", () => {
  it("encodes each segment and keeps separators", () => {
    expect(encodePath("a b/c#d/e?.md")).toBe("a%20b/c%23d/e%3F.md");
    expect(encodePath("plain/SKILL.md")).toBe("plain/SKILL.md");
  });
});

describe("single-file import (A47)", () => {
  const url = "https://github.com/o/r/blob/main/skills/a.md";

  it("previews agent flag and tools first and writes nothing until confirmed", async () => {
    ru.mockResolvedValue(res(skillMd("pv", "agent: true\nallowed_tools: [read_note, write_note]\n")));
    const o = openModal();
    o.type(url);
    await o.m.button("Import this file").click();
    await flush();
    const text = o.m.contentEl.textContent ?? "";
    expect(text).toContain("pv");
    expect(text).toContain("Runs as an agent");
    expect(text).toContain("Declared tools: read_note, write_note");
    expect(text).toContain("create or edit notes");
    expect(o.f.adapter.write).not.toHaveBeenCalled();

    o.m.button("Import").click();
    await flush();
    expect(o.f.adapter.write).toHaveBeenCalledWith("_agent/pv.md", expect.stringContaining("name: pv"));
    expect(o.onImported).toHaveBeenCalledTimes(1);
    expect(o.status()).toContain('Imported "pv"');
    o.modal.onClose();
  });

  it("warns when declared tools match nothing", async () => {
    ru.mockResolvedValue(res(skillMd("pv", "agent: true\nallowed-tools: [Bash, Read]\n")));
    const o = openModal();
    o.type(url);
    await o.m.button("Import this file").click();
    await flush();
    expect(o.m.contentEl.textContent).toContain("would run with no tools");
  });

  it("asks before overwriting an existing skill, and Cancel leaves it untouched", async () => {
    ru.mockResolvedValue(res(skillMd("pv")));
    const o = openModal({ "_agent/pv.md": "my customised version" });
    o.type(url);
    await o.m.button("Import this file").click();
    await flush();
    expect(o.m.contentEl.textContent).toContain('already exists and will be replaced');
    expect(() => o.m.button("Import")).toThrow();
    o.m.button("Cancel").click();
    await flush();
    expect(o.f.adapter.write).not.toHaveBeenCalled();
    expect(o.f.files.get("_agent/pv.md")).toBe("my customised version");
  });

  it("overwrites after explicit confirmation", async () => {
    ru.mockResolvedValue(res(skillMd("pv")));
    const o = openModal({ "_agent/pv.md": "old" });
    o.type(url);
    await o.m.button("Import this file").click();
    await flush();
    o.m.button("Overwrite and import").click();
    await flush();
    expect(o.f.files.get("_agent/pv.md")).toContain("name: pv");
    o.modal.onClose();
  });

  it("surfaces a write failure and does not report success", async () => {
    ru.mockResolvedValue(res(skillMd("pv")));
    const o = openModal();
    o.f.adapter.write.mockRejectedValue(new Error("disk full"));
    o.type(url);
    await o.m.button("Import this file").click();
    await flush();
    o.m.button("Import").click();
    await flush();
    expect(o.status()).toContain("disk full");
    expect(o.onImported).not.toHaveBeenCalled();
  });
});

describe("repo scan (A47)", () => {
  const repo = "https://github.com/o/r";

  it("URL-encodes file paths in raw requests", async () => {
    const seen: string[] = [];
    routeRepo(["my skills/a#b.md"], { "my skills/a#b.md": skillMd("enc") }, (u) => seen.push(u));
    const o = openModal();
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush();
    expect(seen).toEqual(["https://raw.githubusercontent.com/o/r/main/my%20skills/a%23b.md"]);
    expect(o.m.contentEl.textContent).toContain("enc");
  });

  it("caps the number of files fetched and says so", async () => {
    const tree = Array.from({ length: SCAN_CAP + 25 }, (_, i) => `docs/n${i}.md`);
    const seen: string[] = [];
    routeRepo(tree, {}, (u) => seen.push(u));
    const o = openModal();
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush(10);
    expect(seen.length).toBe(SCAN_CAP);
    expect(o.status()).toContain(`first ${SCAN_CAP} of ${SCAN_CAP + 25}`);
  });

  it("scans SKILL.md files before other markdown when capped", async () => {
    const tree = [...Array.from({ length: SCAN_CAP }, (_, i) => `docs/n${i}.md`), "deep/real/SKILL.md"];
    const seen: string[] = [];
    routeRepo(tree, {}, (u) => seen.push(u));
    const o = openModal();
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush(10);
    expect(seen[0]).toContain("deep/real/SKILL.md");
  });

  it("shows a live count and a Cancel button that stops the scan", async () => {
    const tree = Array.from({ length: 10 }, (_, i) => `s${i}/SKILL.md`);
    const files: Record<string, string> = {};
    tree.forEach((p, i) => { files[p] = skillMd(`sk${i}`); });
    const statuses: string[] = [];
    let o!: Opened;
    routeRepo(tree, files, () => {
      statuses.push(o.status());
      if (statuses.length === 3) o.m.button("Cancel scan").click();
    });
    o = openModal();
    const cancel = o.m.button("Cancel scan");
    expect(cancel.classList.contains("gstack-hidden")).toBe(true);
    o.type(repo);
    const run = o.m.button("Scan repo for skills").click();
    await run;
    await flush(10);
    expect(statuses[0]).toMatch(/^Scanning 1\/10 · 0 skills found/);
    expect(statuses[2]).toMatch(/^Scanning 3\/10 · 2 skills found/);
    expect(statuses.length).toBe(3);
    expect(o.status()).toContain("Scan cancelled — Found 3 skills");
    expect(cancel.classList.contains("gstack-hidden")).toBe(true);
  });

  it("closing the dialog stops the scan", async () => {
    const tree = Array.from({ length: 10 }, (_, i) => `s${i}/SKILL.md`);
    let calls = 0;
    let o!: Opened;
    routeRepo(tree, {}, () => { calls++; if (calls === 2) o.modal.onClose(); });
    o = openModal();
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush(10);
    expect(calls).toBe(2);
  });

  it("keeps the selected-count label current and disables Import at zero", async () => {
    routeRepo(["a/SKILL.md", "b/SKILL.md", "c/SKILL.md"], {
      "a/SKILL.md": skillMd("aa"), "b/SKILL.md": skillMd("bb"), "c/SKILL.md": skillMd("cc"),
    });
    const o = openModal();
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush();
    expect(o.m.button("Import selected (3)").disabled).toBe(false);
    const boxes = Array.from(o.m.contentEl.querySelectorAll("input.gstack-import-check")) as HTMLInputElement[];
    boxes[0].checked = false; boxes[0].dispatchEvent(new Event("change"));
    expect(o.m.button("Import selected (2)")).toBeTruthy();
    boxes[1].checked = false; boxes[1].dispatchEvent(new Event("change"));
    boxes[2].checked = false; boxes[2].dispatchEvent(new Event("change"));
    expect(o.m.button("Import selected (0)").disabled).toBe(true);
    boxes[2].checked = true; boxes[2].dispatchEvent(new Event("change"));
    expect(o.m.button("Import selected (1)").disabled).toBe(false);
  });

  it("asks before overwriting installed skills; declining writes nothing", async () => {
    routeRepo(["a/SKILL.md", "b/SKILL.md"], { "a/SKILL.md": skillMd("aa"), "b/SKILL.md": skillMd("bb") });
    const o = openModal({ "_agent/aa.md": "mine" });
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush();
    expect(o.m.contentEl.textContent).toContain("Already installed");
    o.m.button("Import selected (2)").click();
    await flush();
    expect(o.m.contentEl.textContent).toContain("1 existing skill will be overwritten: aa");
    o.m.button("Cancel").click();
    await flush();
    expect(o.f.adapter.write).not.toHaveBeenCalled();
    expect(o.f.files.get("_agent/aa.md")).toBe("mine");
    expect(o.m.button("Import selected (2)").disabled).toBe(false);
  });

  it("writes everything after the overwrite is confirmed", async () => {
    routeRepo(["a/SKILL.md", "b/SKILL.md"], { "a/SKILL.md": skillMd("aa"), "b/SKILL.md": skillMd("bb") });
    const o = openModal({ "_agent/aa.md": "mine" });
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush();
    o.m.button("Import selected (2)").click();
    await flush();
    o.m.button("Overwrite and import").click();
    await flush();
    expect(o.f.files.get("_agent/aa.md")).toContain("name: aa");
    expect(o.f.files.has("_agent/bb.md")).toBe(true);
    expect(o.onImported).toHaveBeenCalledTimes(1);
    o.modal.onClose();
  });

  it("reports write failures in the status line and skips onImported when nothing landed", async () => {
    routeRepo(["a/SKILL.md", "b/SKILL.md"], { "a/SKILL.md": skillMd("aa"), "b/SKILL.md": skillMd("bb") });
    const o = openModal();
    o.f.adapter.write.mockRejectedValue(new Error("read-only vault"));
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush();
    o.m.button("Import selected (2)").click();
    await flush();
    expect(o.status()).toContain("Imported 0 skills");
    expect(o.status()).toContain("2 failed");
    expect(o.status()).toContain("read-only vault");
    expect(o.onImported).not.toHaveBeenCalled();
  });

  it("partial failure still reloads skills and keeps the dialog open", async () => {
    routeRepo(["a/SKILL.md", "b/SKILL.md"], { "a/SKILL.md": skillMd("aa"), "b/SKILL.md": skillMd("bb") });
    const o = openModal();
    o.f.adapter.write.mockImplementation(async (p: string) => {
      if (p.endsWith("bb.md")) throw new Error("nope");
      o.f.files.set(p, "x");
    });
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush();
    o.m.button("Import selected (2)").click();
    await flush();
    expect(o.status()).toContain("Imported 1 skill");
    expect(o.status()).toContain("1 failed: bb");
    expect(o.onImported).toHaveBeenCalledTimes(1);
    expect(o.m.closed).toBe(false);
  });

  it("two files declaring one name import only the first and report the other", async () => {
    routeRepo(["a/SKILL.md", "b/SKILL.md"], { "a/SKILL.md": skillMd("same"), "b/SKILL.md": skillMd("same") });
    const o = openModal();
    o.type(repo);
    await o.m.button("Scan repo for skills").click();
    await flush();
    o.m.button("Import selected (2)").click();
    await flush();
    expect(o.f.adapter.write).toHaveBeenCalledTimes(1);
    expect(o.status()).toContain("already uses this name");
  });
});

describe("local file import (A47)", () => {
  function pick(o: Opened, files: Array<{ name: string; text: string }>): void {
    const input = o.m.contentEl.querySelector('input[type="file"]') as HTMLInputElement;
    const list = files.map((f) => ({ name: f.name, text: async () => f.text }));
    Object.defineProperty(input, "files", { value: list, configurable: true });
    input.dispatchEvent(new Event("change"));
  }

  it("confirms before replacing an existing skill", async () => {
    const o = openModal({ "_agent/loc.md": "mine" });
    pick(o, [{ name: "loc.md", text: skillMd("loc") }]);
    await flush();
    expect(o.m.contentEl.textContent).toContain("1 existing skill will be overwritten: loc");
    expect(o.f.files.get("_agent/loc.md")).toBe("mine");
    o.m.button("Cancel").click();
    await flush();
    expect(o.status()).toContain("nothing was imported");
    expect(o.f.files.get("_agent/loc.md")).toBe("mine");
    expect(o.onImported).not.toHaveBeenCalled();
  });

  it("imports new skills without asking", async () => {
    const o = openModal();
    pick(o, [{ name: "n.md", text: skillMd("newone") }]);
    await flush();
    expect(o.f.files.has("_agent/newone.md")).toBe(true);
    expect(o.onImported).toHaveBeenCalledTimes(1);
    o.modal.onClose();
  });

  it("reports write failures per file", async () => {
    const o = openModal();
    o.f.adapter.write.mockRejectedValue(new Error("EACCES"));
    pick(o, [{ name: "n.md", text: skillMd("newone") }]);
    await flush();
    expect(o.m.contentEl.textContent).toContain("could not write: EACCES");
    expect(o.onImported).not.toHaveBeenCalled();
  });
});
