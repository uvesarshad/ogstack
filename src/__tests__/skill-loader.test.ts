import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const utils = await import("./skill-test-utils");
  class Notice {
    constructor(public message: string) { utils.notices.push(message); }
  }
  return { ...actual, Notice };
});

import {
  createSkillLoader,
  diagnoseFrontmatter,
  hasEmptyToolSet,
  isSkillRelatedPath,
  parseSKILL,
  resolveDuplicates,
  Skill,
  unknownToolNames,
} from "../skill-loader";
import { BUILTIN_SKILL_FILES } from "../builtin-skills";
import { makeFakeApp, notices, skillMd } from "./skill-test-utils";

const VALID_SKILL_MD = `---
name: my-skill
description: Does something useful
output: inline
max_depth: 2
max_tokens: 4000
---

You are an expert. Here is context:

{{VAULT_CONTEXT}}

Do the thing.`;

describe("parseSKILL", () => {
  it("parses a valid SKILL.md correctly", () => {
    const skill = parseSKILL(VALID_SKILL_MD, "test/SKILL.md");
    expect(skill).not.toBeNull();
    expect(skill!.name).toBe("my-skill");
    expect(skill!.description).toBe("Does something useful");
    expect(skill!.output).toBe("inline");
    expect(skill!.maxDepth).toBe(2);
    expect(skill!.maxTokens).toBe(4000);
    expect(skill!.systemPrompt).toContain("{{VAULT_CONTEXT}}");
  });

  it("defaults output to undefined when not specified (global setting is fallback)", () => {
    const content = `---\nname: test\ndescription: test desc\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.output).toBeUndefined();
  });

  it("defaults maxDepth to 3 when not specified", () => {
    const content = `---\nname: test\ndescription: test desc\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.maxDepth).toBe(3);
  });

  it("returns null for malformed frontmatter and logs warning", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const skill = parseSKILL("no frontmatter here", "test/SKILL.md");
    expect(skill).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("malformed SKILL.md frontmatter"));
    warnSpy.mockRestore();
  });

  it("returns null when name is missing", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const content = `---\ndescription: no name\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("missing required fields"));
    warnSpy.mockRestore();
  });

  it("returns null when description is missing", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const content = `---\nname: test\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("missing required fields"));
    warnSpy.mockRestore();
  });

  it("sets maxTokens to null when not specified", () => {
    const content = `---\nname: test\ndescription: desc\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.maxTokens).toBeNull();
  });

  it("sets output to new-note when specified", () => {
    const content = `---\nname: test\ndescription: desc\noutput: new-note\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.output).toBe("new-note");
  });

  it("preserves the system prompt body", () => {
    const skill = parseSKILL(VALID_SKILL_MD, "test/SKILL.md");
    expect(skill!.systemPrompt).toContain("You are an expert.");
    expect(skill!.systemPrompt).toContain("Do the thing.");
  });

  it("defaults maxRounds to null (loop default applies)", () => {
    const content = `---\nname: t\ndescription: d\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.maxRounds).toBeNull();
  });

  it("parses maxRounds from frontmatter", () => {
    const content = `---\nname: t\ndescription: d\nagent: true\nmax_rounds: 20\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.maxRounds).toBe(20);
  });

  it("clamps maxRounds to the hard ceiling (40)", () => {
    const content = `---\nname: t\ndescription: d\nagent: true\nmax_rounds: 999\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.maxRounds).toBe(40);
  });

  it("ignores invalid maxRounds values", () => {
    const content = `---\nname: t\ndescription: d\nmax_rounds: not-a-number\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.maxRounds).toBeNull();
  });

  it("ignores zero or negative maxRounds", () => {
    const content = `---\nname: t\ndescription: d\nmax_rounds: 0\n---\nBody`;
    const skill = parseSKILL(content, "test/SKILL.md");
    expect(skill!.maxRounds).toBeNull();
  });
});

describe("parseSKILL edge cases (A75)", () => {
  it("accepts a leading BOM", () => {
    const skill = parseSKILL("﻿---\nname: bom\ndescription: d\n---\nBody", "x.md");
    expect(skill!.name).toBe("bom");
  });

  it("accepts CRLF line endings", () => {
    const skill = parseSKILL("---\r\nname: crlf\r\ndescription: d\r\n---\r\nBody", "x.md");
    expect(skill!.name).toBe("crlf");
    expect(skill!.systemPrompt).toBe("Body");
  });

  it("an empty frontmatter block is 'missing fields', not a regex miss, and does not swallow the body", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseSKILL("---\n---\nBody\n---\nmore", "x.md")).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("missing required fields"));
    expect(diagnoseFrontmatter("---\n---\nBody")).toEqual(["missing-name", "missing-description"]);
    warn.mockRestore();
  });

  it("clamps negative and oversized max_depth", () => {
    expect(parseSKILL("---\nname: a\ndescription: d\nmax_depth: -3\n---\nB", "x")!.maxDepth).toBe(0);
    expect(parseSKILL("---\nname: a\ndescription: d\nmax_depth: 99\n---\nB", "x")!.maxDepth).toBe(5);
    expect(parseSKILL("---\nname: a\ndescription: d\nmax_depth: nope\n---\nB", "x")!.maxDepth).toBe(3);
  });

  it("negative or zero max_tokens falls back to the default; huge ones are capped", () => {
    expect(parseSKILL("---\nname: a\ndescription: d\nmax_tokens: -5\n---\nB", "x")!.maxTokens).toBeNull();
    expect(parseSKILL("---\nname: a\ndescription: d\nmax_tokens: 0\n---\nB", "x")!.maxTokens).toBeNull();
    expect(parseSKILL("---\nname: a\ndescription: d\nmax_tokens: 99999999\n---\nB", "x")!.maxTokens).toBe(200000);
  });

  it("reads a `>-` description and a multi-line allowed-tools list end to end", () => {
    const skill = parseSKILL(
      "---\nname: a\ndescription: >-\n  one\n  two\nallowed-tools: [read_note,\n  list_notes]\n---\nB",
      "x"
    );
    expect(skill!.description).toBe("one two");
    expect(skill!.allowedTools).toEqual(["read_note", "list_notes"]);
  });
});

describe("parseSKILL optional frontmatter (enhancements)", () => {
  it("parses provider, model, max_output_tokens, version and source", () => {
    const skill = parseSKILL(
      "---\nname: a\ndescription: d\nprovider: claude\nmodel: some-model\nmax_output_tokens: 2048\nversion: 1.2.0\nsource: github.com/x/y\n---\nB",
      "_agent/a.md"
    );
    expect(skill).toMatchObject({
      provider: "claude", model: "some-model", maxOutputTokens: 2048, version: "1.2.0", source: "github.com/x/y",
      sourcePath: "_agent/a.md",
    });
  });

  it("accepts the hyphenated max-output-tokens alias and clamps it", () => {
    expect(parseSKILL("---\nname: a\ndescription: d\nmax-output-tokens: 999999\n---\nB", "x")!.maxOutputTokens).toBe(64000);
    expect(parseSKILL("---\nname: a\ndescription: d\nmax_output_tokens: -1\n---\nB", "x")!.maxOutputTokens).toBeUndefined();
  });

  it("leaves the optional fields undefined when absent", () => {
    const skill = parseSKILL("---\nname: a\ndescription: d\n---\nB", "x")!;
    expect(skill.provider).toBeUndefined();
    expect(skill.model).toBeUndefined();
    expect(skill.maxOutputTokens).toBeUndefined();
  });
});

describe("tool-name helpers (A54)", () => {
  it("flags gstack-style tool names as an empty tool set", () => {
    expect(hasEmptyToolSet({ allowedTools: ["Bash", "Read"] })).toBe(true);
    expect(hasEmptyToolSet({ allowedTools: ["Bash", "read_note"] })).toBe(false);
    expect(hasEmptyToolSet({ allowedTools: null })).toBe(false);
    expect(unknownToolNames({ allowedTools: ["Bash", "read_note"] })).toEqual(["Bash"]);
  });
});

describe("resolveDuplicates (A73)", () => {
  it("picks the shallowest path, then alphabetical, regardless of input order", () => {
    const a = { name: "x", path: "_agent/z/SKILL.md" };
    const b = { name: "x", path: "_agent/a/b/SKILL.md" };
    const c = { name: "x", path: "_agent/a/SKILL.md" };
    const d = { name: "y", path: "_agent/y.md" };
    const r1 = resolveDuplicates([a, b, c, d]);
    const r2 = resolveDuplicates([d, c, b, a]);
    expect(r1.winners.find((w) => w.name === "x")!.path).toBe("_agent/a/SKILL.md");
    expect(r2.winners.find((w) => w.name === "x")!.path).toBe("_agent/a/SKILL.md");
    expect(r1.collisions.get("x")).toEqual(["_agent/a/SKILL.md", "_agent/z/SKILL.md", "_agent/a/b/SKILL.md"]);
    expect(r1.collisions.has("y")).toBe(false);
  });
});

describe("isSkillRelatedPath (A73)", () => {
  it("matches the skills folder, its contents and any SKILL.md", () => {
    expect(isSkillRelatedPath("_agent")).toBe(true);
    expect(isSkillRelatedPath("_agent/gstack/qa/SKILL.md")).toBe(true);
    expect(isSkillRelatedPath("notes/SKILL.md")).toBe(true);
  });
  it("ignores everything else, and non-markdown modifies", () => {
    expect(isSkillRelatedPath("Daily/2026-01-01.md")).toBe(false);
    expect(isSkillRelatedPath("_agentic/x.md")).toBe(false);
    expect(isSkillRelatedPath("_agent/asset.png", true)).toBe(false);
    expect(isSkillRelatedPath("_agent/asset.png", false)).toBe(true);
  });
});

describe("createSkillLoader", () => {
  const BUILTIN_COUNT = BUILTIN_SKILL_FILES.length;
  let registrar: ReturnType<typeof vi.fn>;
  let unregisters: Map<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    vi.useFakeTimers();
    notices.length = 0;
    unregisters = new Map();
    registrar = vi.fn((skill: Skill) => {
      const un = vi.fn();
      unregisters.set(skill.name, un);
      return un;
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("registers built-ins and custom skills, nested bundles included", async () => {
    const f = makeFakeApp({
      "_agent/flat.md": skillMd("flat"),
      "_agent/dir/SKILL.md": skillMd("dir"),
      "_agent/gstack/qa/SKILL.md": skillMd("qa"),
    });
    const loader = createSkillLoader(f.app, ".obsidian/plugins/ogstack", registrar);
    await loader.loadAll();
    const names = [...loader.getRegisteredSkills().keys()];
    expect(names).toEqual(expect.arrayContaining(["flat", "dir", "qa"]));
    expect(names.length).toBe(BUILTIN_COUNT + 3);
  });

  it("loading twice does not re-register unchanged skills (A73 startup double load)", async () => {
    const f = makeFakeApp({ "_agent/flat.md": skillMd("flat") });
    const loader = createSkillLoader(f.app, "p", registrar);
    await loader.loadAll();
    const after1 = registrar.mock.calls.length;
    await loader.loadAll();
    expect(registrar.mock.calls.length).toBe(after1);
    expect([...unregisters.values()].every((u) => u.mock.calls.length === 0)).toBe(true);
  });

  it("concurrent loadAll calls are serialised and still register each skill once", async () => {
    const f = makeFakeApp({ "_agent/flat.md": skillMd("flat") });
    const loader = createSkillLoader(f.app, "p", registrar);
    await Promise.all([loader.loadAll(), loader.loadAll(), loader.loadAll()]);
    expect(registrar.mock.calls.filter(([s]) => (s as Skill).name === "flat").length).toBe(1);
  });

  it("loadAll unregisters skills whose file was removed (A73)", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a"), "_agent/b.md": skillMd("b") });
    const loader = createSkillLoader(f.app, "p", registrar);
    await loader.loadAll();
    f.files.delete("_agent/b.md");
    await loader.loadAll();
    expect(loader.getRegisteredSkills().has("b")).toBe(false);
    expect(unregisters.get("b")!).toHaveBeenCalledTimes(1);
    expect(loader.getRegisteredSkills().has("a")).toBe(true);
    expect(unregisters.get("a")!).not.toHaveBeenCalled();
  });

  it("re-registers only the skill whose content changed", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a"), "_agent/b.md": skillMd("b") });
    const loader = createSkillLoader(f.app, "p", registrar);
    await loader.loadAll();
    const firstA = unregisters.get("a")!;
    f.files.set("_agent/a.md", skillMd("a", "", "A new prompt"));
    await loader.loadAll();
    expect(firstA).toHaveBeenCalledTimes(1);
    expect(loader.getRegisteredSkills().get("a")!.systemPrompt).toBe("A new prompt");
    expect(registrar.mock.calls.filter(([s]) => (s as Skill).name === "b").length).toBe(1);
  });

  it("a throwing removeCommand does not abort the reload (A73)", async () => {
    const f = makeFakeApp({ "_agent/a.md": skillMd("a"), "_agent/b.md": skillMd("b") });
    registrar.mockImplementation((skill: Skill) => () => {
      if (skill.name === "a") throw new Error("removeCommand is gone");
    });
    const loader = createSkillLoader(f.app, "p", registrar);
    await loader.loadAll();
    f.files.delete("_agent/a.md");
    f.files.set("_agent/c.md", skillMd("c"));
    await expect(loader.loadAll()).resolves.toBeUndefined();
    expect(loader.getRegisteredSkills().has("a")).toBe(false);
    expect(loader.getRegisteredSkills().has("c")).toBe(true);
  });

  describe("vault events", () => {
    async function started() {
      const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      f.adapter.list.mockClear();
      return { f, loader };
    }

    it("a rename outside the skills folder does not reload anything (A73)", async () => {
      const { f } = await started();
      f.fire("rename", { path: "Notes/new.md" }, "Notes/old.md");
      await vi.advanceTimersByTimeAsync(1000);
      expect(f.adapter.list).not.toHaveBeenCalled();
    });

    it("create/modify/delete outside the folder are ignored too", async () => {
      const { f } = await started();
      f.fire("create", { path: "Notes/n.md" });
      f.fire("modify", { path: "Notes/n.md" });
      f.fire("delete", { path: "Notes/n.md" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(f.adapter.list).not.toHaveBeenCalled();
    });

    it("a rename into or out of _agent reloads once (debounced)", async () => {
      const { f, loader } = await started();
      f.files.set("_agent/moved.md", skillMd("moved"));
      f.fire("rename", { path: "_agent/moved.md" }, "Notes/moved.md");
      f.fire("rename", { path: "_agent/moved.md" }, "Notes/moved.md");
      await vi.advanceTimersByTimeAsync(1000);
      expect(loader.getRegisteredSkills().has("moved")).toBe(true);
      expect(f.adapter.list.mock.calls.filter(([p]) => p === "_agent").length).toBe(1);
    });

    it("moving a skill out of _agent unregisters it", async () => {
      const { f, loader } = await started();
      f.files.delete("_agent/a.md");
      f.fire("rename", { path: "Elsewhere/a.md" }, "_agent/a.md");
      await vi.advanceTimersByTimeAsync(1000);
      expect(loader.getRegisteredSkills().has("a")).toBe(false);
    });

    it("deleting a skill folder (a non-.md path) reloads", async () => {
      const f = makeFakeApp({ "_agent/dir/SKILL.md": skillMd("dir") });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      f.files.delete("_agent/dir/SKILL.md");
      f.fire("delete", { path: "_agent/dir" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(loader.getRegisteredSkills().has("dir")).toBe(false);
    });

    it("events before the first loadAll are ignored (no second startup load)", async () => {
      const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
      createSkillLoader(f.app, "p", registrar);
      f.fire("create", { path: "_agent/a.md" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(f.adapter.list).not.toHaveBeenCalled();
      expect(registrar).not.toHaveBeenCalled();
    });
  });

  describe("duplicate names (A73)", () => {
    const files = () => ({
      "_agent/zeta/SKILL.md": skillMd("dup", "", "from zeta"),
      "_agent/alpha/SKILL.md": skillMd("dup", "", "from alpha"),
      "_agent/dup.md": skillMd("dup", "", "from flat"),
    });

    it("registers a deterministic winner (shallowest, then alphabetical) and reports the rest", async () => {
      const f = makeFakeApp(files());
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      expect(loader.getRegisteredSkills().get("dup")!.systemPrompt).toBe("from flat");
      expect(loader.getCollisions().get("dup")).toEqual([
        "_agent/dup.md", "_agent/alpha/SKILL.md", "_agent/zeta/SKILL.md",
      ]);
      expect(notices.join("\n")).toContain('duplicate skill name "dup"');
      expect(registrar.mock.calls.filter(([s]) => (s as Skill).name === "dup").length).toBe(1);
    });

    it("the winner does not depend on directory listing order", async () => {
      const f = makeFakeApp(files());
      const real = f.adapter.list.getMockImplementation()!;
      f.adapter.list.mockImplementation(async (p: string) => {
        const r = await real(p);
        return { files: [...r.files].reverse(), folders: [...r.folders].reverse() };
      });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      expect(loader.getRegisteredSkills().get("dup")!.systemPrompt).toBe("from flat");
    });

    it("a custom skill named like a built-in is skipped and reported", async () => {
      const builtin = BUILTIN_SKILL_FILES[0].name;
      const f = makeFakeApp({ "_agent/x.md": skillMd(builtin, "", "imposter") });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      expect(loader.getRegisteredSkills().get(builtin)!.systemPrompt).not.toBe("imposter");
      expect(notices.join("\n")).toContain("conflicts with a built-in skill");
      expect(loader.getCollisions().get(builtin)![0]).toBe("built-in");
    });
  });

  describe("skill names (A75)", () => {
    it("skips names that are not safe command ids and says so", async () => {
      const f = makeFakeApp({
        "_agent/bad.md": '---\nname: "../../evil"\ndescription: d\n---\nB',
        "_agent/spaced.md": '---\nname: "has space"\ndescription: d\n---\nB',
        "_agent/ok.md": skillMd("ok-skill_1"),
      });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      const names = [...loader.getRegisteredSkills().keys()];
      expect(names).toContain("ok-skill_1");
      expect(names).not.toContain("../../evil");
      expect(names).not.toContain("has space");
      expect(notices.join("\n")).toContain("unsafe name");
    });

    it("loads skills from files with a BOM", async () => {
      const f = makeFakeApp({ "_agent/b.md": "﻿" + skillMd("bom-skill") });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      expect(loader.getRegisteredSkills().has("bom-skill")).toBe(true);
    });
  });

  describe("disabled skills (A46)", () => {
    it("skips skills listed in settings.disabledSkills and picks up changes on the next load", async () => {
      const f = makeFakeApp({ "_agent/a.md": skillMd("a"), "_agent/b.md": skillMd("b") });
      const host = { settings: { disabledSkills: ["a"] } };
      const loader = createSkillLoader(f.app, "p", registrar, host);
      await loader.loadAll();
      expect(loader.getRegisteredSkills().has("a")).toBe(false);
      expect(loader.getRegisteredSkills().has("b")).toBe(true);

      host.settings.disabledSkills = [];
      await loader.loadAll();
      expect(loader.getRegisteredSkills().has("a")).toBe(true);

      host.settings.disabledSkills = ["b"];
      await loader.loadAll();
      expect(loader.getRegisteredSkills().has("b")).toBe(false);
      expect(unregisters.get("b")!).toHaveBeenCalled();
    });

    it("can disable a built-in skill", async () => {
      const builtin = BUILTIN_SKILL_FILES[0].name;
      const f = makeFakeApp();
      const loader = createSkillLoader(f.app, "p", registrar, { settings: { disabledSkills: [builtin] } });
      await loader.loadAll();
      expect(loader.getRegisteredSkills().has(builtin)).toBe(false);
    });

    it("works without a host (existing 3-argument callers)", async () => {
      const f = makeFakeApp({ "_agent/a.md": skillMd("a") });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      expect(loader.getRegisteredSkills().has("a")).toBe(true);
    });
  });

  describe("empty allowed-tools (A54)", () => {
    const gstackStyle = skillMd("browsey", "allowed-tools:\n  - Bash\n  - Read\n  - WebSearch\n");

    it("warns once per load (Notice + console) when no listed tool exists", async () => {
      const f = makeFakeApp({
        "_agent/browsey.md": gstackStyle,
        "_agent/other.md": skillMd("other", "allowed-tools: [Bash]\n"),
        "_agent/fine.md": skillMd("fine", "allowed-tools: [read_note, Bash]\n"),
      });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      const toolNotices = notices.filter((n) => n.includes("allowed-tools"));
      expect(toolNotices.length).toBe(1);
      expect(toolNotices[0]).toContain("browsey");
      expect(toolNotices[0]).toContain("other");
      expect(toolNotices[0]).not.toContain('"fine"');
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("browsey"));
    });

    it("does not warn for skills with real tools or no list", async () => {
      const f = makeFakeApp({
        "_agent/a.md": skillMd("a", "allowed-tools: [read_note]\n"),
        "_agent/b.md": skillMd("b"),
      });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      expect(notices.filter((n) => n.includes("allowed-tools"))).toEqual([]);
    });

    it("a watcher reload does not repeat a warning already shown", async () => {
      const f = makeFakeApp({ "_agent/browsey.md": gstackStyle });
      const loader = createSkillLoader(f.app, "p", registrar);
      await loader.loadAll();
      notices.length = 0;
      f.fire("modify", { path: "_agent/browsey.md" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(notices).toEqual([]);
    });
  });
});
