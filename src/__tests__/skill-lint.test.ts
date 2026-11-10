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

import { formatLintReport, lintSkills, LintIssue, runSkillLint, SkillLintModal } from "../skill-lint";
import { FakeModal } from "./obsidian-fakes";
import { makeFakeApp, notices, skillMd } from "./skill-test-utils";

const codes = (issues: LintIssue[], path?: string): string[] =>
  issues.filter((i) => !path || i.path === path).map((i) => i.code);

beforeEach(() => {
  notices.length = 0;
  FakeModal.instances.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("lintSkills", () => {
  it("reports nothing for a clean vault or a missing folder", async () => {
    expect(await lintSkills(makeFakeApp().app)).toEqual([]);
    const f = makeFakeApp({ "_agent/ok.md": skillMd("ok", "allowed-tools: [read_note]\n") });
    expect(await lintSkills(f.app)).toEqual([]);
  });

  it("accepts the plugin object as well as the app", async () => {
    const f = makeFakeApp({ "_agent/x.md": "no frontmatter" });
    const issues = await lintSkills({ app: f.app });
    expect(codes(issues)).toEqual(["no-frontmatter"]);
  });

  it("reports YAML problems", async () => {
    const f = makeFakeApp({
      "_agent/nofm.md": "just text",
      "_agent/badyaml.md": "---\nname: x\nname: y\ndescription: d\n---\nB",
      "_agent/openlist.md": "---\nname: x\ndescription: d\nallowed-tools: [a,\n---\nB",
      "_agent/noname.md": "---\ndescription: d\n---\nB",
      "_agent/nodesc.md": "---\nname: n\n---\nB",
    });
    const issues = await lintSkills(f.app);
    expect(codes(issues, "_agent/nofm.md")).toEqual(["no-frontmatter"]);
    expect(codes(issues, "_agent/badyaml.md")).toEqual(["invalid-yaml"]);
    expect(codes(issues, "_agent/openlist.md")).toEqual(["invalid-yaml"]);
    expect(codes(issues, "_agent/noname.md")).toEqual(["missing-name"]);
    expect(codes(issues, "_agent/nodesc.md")).toEqual(["missing-description"]);
    expect(issues.every((i) => i.severity === "error")).toBe(true);
  });

  it("notes a missing {{VAULT_CONTEXT}} placeholder as info", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a", "", "no placeholder here") });
    const issues = await lintSkills(f.app);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "missing-vault-context", severity: "info", skill: "a" });
  });

  it("flags unknown tools (warning) and an all-unknown list (error)", async () => {
    const f = makeFakeApp({
      "_agent/partial.md": skillMd("partial", "allowed-tools: [read_note, Bash]\n"),
      "_agent/empty.md": skillMd("empty", "allowed-tools:\n  - Bash\n  - Read\n"),
    });
    const issues = await lintSkills(f.app);
    const partial = issues.find((i) => i.path === "_agent/partial.md")!;
    expect(partial).toMatchObject({ code: "unknown-tools", severity: "warning" });
    expect(partial.message).toContain("Bash");
    expect(codes(issues, "_agent/empty.md")).toEqual(["empty-tool-set"]);
    expect(issues.find((i) => i.path === "_agent/empty.md")!.severity).toBe("error");
  });

  it("flags unsafe names", async () => {
    const f = makeFakeApp({ "_agent/x.md": '---\nname: "a b/c"\ndescription: d\n---\nB {{VAULT_CONTEXT}}' });
    expect(codes(await lintSkills(f.app))).toEqual(["unsafe-name"]);
  });

  it("reports name collisions on the losing files, and built-in conflicts", async () => {
    const f = makeFakeApp({
      "_agent/dup.md": skillMd("dup"),
      "_agent/pack/dup/SKILL.md": skillMd("dup"),
      "_agent/research.md": skillMd("research"),
    });
    const issues = await lintSkills(f.app);
    const dup = issues.filter((i) => i.code === "duplicate-name");
    expect(dup).toHaveLength(1);
    expect(dup[0].path).toBe("_agent/pack/dup/SKILL.md");
    expect(dup[0].message).toContain("_agent/dup.md");
    expect(issues.some((i) => i.code === "builtin-conflict" && i.skill === "research")).toBe(true);
  });

  it("reports an unreadable file and keeps going", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a"), "_agent/b.md": skillMd("b", "allowed-tools: [Bash]\n") });
    const real = f.adapter.read.getMockImplementation()!;
    f.adapter.read.mockImplementation(async (p: string) => {
      if (p === "_agent/a.md") throw new Error("EIO");
      return real(p);
    });
    const issues = await lintSkills(f.app);
    expect(codes(issues, "_agent/a.md")).toEqual(["unreadable"]);
    expect(codes(issues, "_agent/b.md")).toContain("empty-tool-set");
  });

  it("orders errors before warnings before info", async () => {
    const f = makeFakeApp({
      "_agent/a.md": skillMd("a", "", "no placeholder"),
      "_agent/b.md": skillMd("b", "allowed-tools: [read_note, Bash]\n"),
      "_agent/c.md": "broken",
    });
    const sev = (await lintSkills(f.app)).map((i) => i.severity);
    expect(sev).toEqual(["error", "warning", "info"]);
  });

  it("sees nested bundle skills", async () => {
    const f = makeFakeApp({ "_agent/gstack/qa/SKILL.md": skillMd("qa", "allowed-tools: [Bash]\n") });
    expect(codes(await lintSkills(f.app))).toEqual(["empty-tool-set"]);
  });
});

describe("report output", () => {
  const issues: LintIssue[] = [
    { path: "_agent/a.md", skill: "a", severity: "error", code: "empty-tool-set", message: "boom" },
    { path: "_agent/b.md", severity: "info", code: "missing-vault-context", message: "fyi" },
  ];

  it("formats a text report with counts", () => {
    const text = formatLintReport(issues);
    expect(text).toContain("1 error, 0 warnings, 1 note");
    expect(text).toContain("ERROR _agent/a.md: boom");
    expect(formatLintReport([])).toContain("no skill problems");
  });

  it("SkillLintModal renders one row per issue, or an all-clear", () => {
    const m = new SkillLintModal({} as never, issues) as unknown as FakeModal;
    m.open();
    expect(m.contentEl.querySelectorAll(".gstack-manage-skills-item")).toHaveLength(2);
    expect(m.contentEl.textContent).toContain("boom");

    const ok = new SkillLintModal({} as never, []) as unknown as FakeModal;
    ok.open();
    expect(ok.contentEl.textContent).toContain("No skill problems found");
  });

  it("runSkillLint opens the modal and returns the issues", async () => {
    const f = makeFakeApp({ "_agent/c.md": "broken" });
    const out = await runSkillLint(f.app);
    expect(out).toHaveLength(1);
    expect(FakeModal.instances).toHaveLength(1);
    expect(FakeModal.instances[0].opened).toBe(true);
  });
});
