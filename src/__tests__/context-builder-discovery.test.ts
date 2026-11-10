import { describe, it, expect, vi, beforeEach } from "vitest";
import { App, TFile } from "obsidian";
import { buildVaultContext, formatVaultContext, scoreCandidate } from "../context-builder";
import { DEFAULT_SETTINGS, GStackSettings } from "../settings";

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, Notice: vi.fn() };
});

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

interface NoteSpec {
  content?: string;
  tags?: string[]; // inline tags (with or without #)
  fmTags?: string[] | string;
  fm?: Record<string, unknown>;
  mtime?: number;
  size?: number;
}

function settings(o: Partial<GStackSettings> = {}): GStackSettings {
  return { ...DEFAULT_SETTINGS, contextDecayDays: 14, ...o };
}

function setup(notes: Record<string, NoteSpec>, links: Record<string, Record<string, number>> = {}) {
  const app = new App();
  const files: Record<string, TFile> = {};
  for (const [path, spec] of Object.entries(notes)) {
    const f = new TFile(path);
    f.stat.mtime = spec.mtime ?? NOW;
    f.stat.size = spec.size ?? (spec.content ?? path).length;
    files[path] = f;
  }
  app.metadataCache.resolvedLinks = links;
  app.vault.getAbstractFileByPath = vi.fn((p: string) => files[p] ?? null);
  app.vault.getMarkdownFiles = vi.fn(() => Object.values(files).filter((f) => f.extension === "md"));
  app.vault.cachedRead = vi.fn(async (f: TFile) => notes[f.path]?.content ?? `body of ${f.path}`);
  app.metadataCache.getFileCache = vi.fn((f: TFile) => {
    const n = notes[f.path];
    if (!n) return null;
    const frontmatter: Record<string, unknown> = { ...(n.fm ?? {}) };
    if (n.fmTags !== undefined) frontmatter.tags = n.fmTags;
    return {
      tags: (n.tags ?? []).map((t) => ({ tag: t })),
      frontmatter: Object.keys(frontmatter).length ? frontmatter : undefined,
    };
  });
  return { app, files };
}

const build = (app: App, f: TFile, opts: Record<string, unknown>, s = settings(), depth = 2, budget = 20_000) =>
  buildVaultContext(app, f, s, depth, budget, { now: NOW, ...opts });

const readPaths = (app: App) =>
  (app.vault.cachedRead as ReturnType<typeof vi.fn>).mock.calls.map((c) => (c[0] as TFile).path);

describe("includeTags", () => {
  let env: ReturnType<typeof setup>;
  beforeEach(() => {
    env = setup({
      "a.md": { tags: ["#alpha", "#beta"] },
      "t1.md": { tags: ["#alpha"] }, // 1 shared
      "t2.md": { fmTags: ["alpha", "#beta"] }, // 2 shared via frontmatter list
      "t3.md": { fmTags: "beta, gamma" }, // 1 shared via frontmatter string
      "none.md": { tags: ["#gamma"] },
      "ALPHA.md": { tags: ["#Alpha"] }, // case-insensitive
    });
  });

  it("is off by default", async () => {
    const ctx = await build(env.app, env.files["a.md"], {});
    expect(ctx!.linkedNotes).toHaveLength(0);
  });

  it("adds notes sharing at least one tag (inline + frontmatter), tagged via=tag", async () => {
    const ctx = await build(env.app, env.files["a.md"], { includeTags: true });
    const paths = ctx!.linkedNotes.map((n) => n.path).sort();
    expect(paths).toEqual(["ALPHA.md", "t1.md", "t2.md", "t3.md"]);
    expect(ctx!.linkedNotes.every((n) => n.via === "tag" && n.depth === 1)).toBe(true);
    expect(ctx!.included!.every((r) => r.via === "tag")).toBe(true);
    expect(ctx!.candidates.find((c) => c.file.path === "t2.md")!.sharedTags).toBe(2);
    expect(formatVaultContext(ctx!)).toContain('via="tag"');
  });

  it("scores by number of shared tags", async () => {
    const ctx = await build(env.app, env.files["a.md"], { includeTags: true });
    const score = (p: string) => ctx!.linkedNotes.find((n) => n.path === p)!.score;
    expect(score("t2.md")).toBeGreaterThan(score("t1.md"));
    expect(ctx!.linkedNotes[0].path).toBe("t2.md");
  });

  it("does nothing when the open note has no tags", async () => {
    const e = setup({ "a.md": {}, "t.md": { tags: ["#x"] } });
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true });
    expect(ctx!.linkedNotes).toHaveLength(0);
  });

  it("never duplicates a note already found by link or backlink", async () => {
    const e = setup(
      { "a.md": { tags: ["#x"] }, "l.md": { tags: ["#x"] }, "b.md": { tags: ["#x"] }, "t.md": { tags: ["#x"] } },
      { "a.md": { "l.md": 1 }, "b.md": { "a.md": 1 } }
    );
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true, includeBacklinks: true });
    const byPath = Object.fromEntries(ctx!.linkedNotes.map((n) => [n.path, n]));
    expect(ctx!.linkedNotes).toHaveLength(3);
    expect(byPath["l.md"].via).toBe("link");
    expect(byPath["b.md"].via).toBe("backlink");
    expect(byPath["b.md"].backlink).toBe(true);
    expect(byPath["t.md"].via).toBe("tag");
  });

  it("withholds privacy-excluded notes (folder and frontmatter) and counts them", async () => {
    const e = setup({
      "a.md": { tags: ["#x"] },
      "ok.md": { tags: ["#x"] },
      "secret/s.md": { tags: ["#x"] },
      "p.md": { tags: ["#x"], fm: { private: true } },
    });
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true }, settings({ excludeFolders: ["secret"] }));
    expect(ctx!.linkedNotes.map((n) => n.path)).toEqual(["ok.md"]);
    expect(ctx!.excludedCount).toBe(2);
    const text = formatVaultContext(ctx!);
    expect(text).not.toContain("secret/s.md");
    expect(text).not.toContain("p.md");
    expect(readPaths(e.app)).not.toContain("secret/s.md");
    expect(readPaths(e.app)).not.toContain("p.md");
  });

  it("does not count an excluded note twice when it is linked and tagged", async () => {
    const e = setup(
      { "a.md": { tags: ["#x"] }, "secret/s.md": { tags: ["#x"] } },
      { "a.md": { "secret/s.md": 1 } }
    );
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true }, settings({ excludeFolders: ["secret"] }));
    expect(ctx!.excludedCount).toBe(1);
  });

  it("respects the 1 MB size rule (listed as omitted, never read)", async () => {
    const e = setup({
      "a.md": { tags: ["#x"] },
      "big.md": { tags: ["#x"], size: 2_000_000 },
      "fine.md": { tags: ["#x"] },
    });
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true });
    expect(ctx!.linkedNotes.map((n) => n.path)).toEqual(["fine.md"]);
    expect(ctx!.omitted!.map((o) => o.path)).toEqual(["big.md"]);
    expect(ctx!.omitted![0].reason).toContain("via tag");
    expect(ctx!.omitted![0].via).toBe("tag");
    expect(readPaths(e.app)).not.toContain("big.md");
  });

  it("only considers markdown notes (a .txt file sharing a tag is ignored)", async () => {
    const e = setup({ "a.md": { tags: ["#x"] }, "n.txt": { tags: ["#x"] }, "m.md": { tags: ["#x"] } });
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true });
    expect(ctx!.linkedNotes.map((n) => n.path)).toEqual(["m.md"]);
  });

  it("records budget-dropped tag notes lazily with reason and via", async () => {
    const notes: Record<string, NoteSpec> = { "a.md": { tags: ["#x"], content: "active" } };
    for (let i = 0; i < 6; i++) notes[`t${i}.md`] = { tags: ["#x"], content: "word ".repeat(400) }; // ~500 tokens each
    const e = setup(notes);
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true }, settings(), 2, 1200);
    expect(ctx!.dropped!.length).toBeGreaterThan(0);
    expect(ctx!.dropped!.every((d) => d.via === "tag" && d.reason.includes("via tag"))).toBe(true);
    expect(readPaths(e.app).length).toBeLessThan(7); // dropped ones are never read
    expect(formatVaultContext(ctx!)).toContain("via tag");
  });

  it("honours the 200-candidate cap and flags capped", async () => {
    const notes: Record<string, NoteSpec> = { "a.md": { tags: ["#x"] } };
    for (let i = 0; i < 250; i++) notes[`t${String(i).padStart(3, "0")}.md`] = { tags: ["#x"] };
    const e = setup(notes);
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true }, settings(), 2, 4000);
    expect(ctx!.candidates).toHaveLength(200);
    expect(ctx!.capped).toBe(true);
  });

  it("does not flag capped at exactly 200 candidates", async () => {
    const notes: Record<string, NoteSpec> = { "a.md": { tags: ["#x"] } };
    for (let i = 0; i < 200; i++) notes[`t${String(i).padStart(3, "0")}.md`] = { tags: ["#x"] };
    const e = setup(notes);
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true }, settings(), 2, 4000);
    expect(ctx!.candidates).toHaveLength(200);
    expect(ctx!.capped).toBeUndefined();
  });

  it("keeps the notes sharing the most tags when the cap bites", async () => {
    const notes: Record<string, NoteSpec> = { "a.md": { tags: ["#x", "#y"] } };
    for (let i = 0; i < 205; i++) notes[`t${String(i).padStart(3, "0")}.md`] = { tags: ["#x"] };
    notes["best.md"] = { tags: ["#x", "#y"] };
    const e = setup(notes);
    const ctx = await build(e.app, e.files["a.md"], { includeTags: true }, settings(), 2, 4000);
    expect(ctx!.capped).toBe(true);
    expect(ctx!.candidates.some((c) => c.file.path === "best.md")).toBe(true);
  });

  it("is skipped at depth 0 (no linked context at all)", async () => {
    const ctx = await build(env.app, env.files["a.md"], { includeTags: true }, settings(), 0);
    expect(ctx!.linkedNotes).toHaveLength(0);
  });
});

describe("includeFolderSiblings", () => {
  it("adds markdown notes from the same folder only, tagged via=folder", async () => {
    const e = setup({
      "proj/a.md": {},
      "proj/b.md": {},
      "proj/c.md": {},
      "proj/sub/d.md": {}, // subfolder: not a sibling
      "other/e.md": {},
      "root.md": {},
      "proj/data.txt": {}, // not markdown
    });
    const ctx = await build(e.app, e.files["proj/a.md"], { includeFolderSiblings: true });
    expect(ctx!.linkedNotes.map((n) => n.path).sort()).toEqual(["proj/b.md", "proj/c.md"]);
    expect(ctx!.linkedNotes.every((n) => n.via === "folder" && n.depth === 1)).toBe(true);
    expect(formatVaultContext(ctx!)).toContain('via="folder"');
  });

  it("works for notes in the vault root", async () => {
    const e = setup({ "a.md": {}, "b.md": {}, "dir/c.md": {} });
    const ctx = await build(e.app, e.files["a.md"], { includeFolderSiblings: true });
    expect(ctx!.linkedNotes.map((n) => n.path)).toEqual(["b.md"]);
  });

  it("scores siblings below a linked note with the same freshness", async () => {
    const e = setup({ "d/a.md": {}, "d/sib.md": {}, "d/linked.md": {} }, { "d/a.md": { "d/linked.md": 1 } });
    const ctx = await build(e.app, e.files["d/a.md"], { includeFolderSiblings: true });
    const score = (p: string) => ctx!.linkedNotes.find((n) => n.path === p)!.score;
    expect(score("d/linked.md")).toBeGreaterThan(score("d/sib.md"));
    expect(score("d/sib.md")).toBeCloseTo(
      scoreCandidate({ depth: 2, linkCount: 1, mtime: NOW, decayDays: 14, now: NOW }),
      10
    );
    expect(ctx!.linkedNotes[0].path).toBe("d/linked.md");
  });

  it("scores a tag note above a folder sibling", async () => {
    const e = setup({ "d/a.md": { tags: ["#x"] }, "d/sib.md": {}, "z/tagged.md": { tags: ["#x"] } });
    const ctx = await build(e.app, e.files["d/a.md"], { includeTags: true, includeFolderSiblings: true });
    expect(ctx!.linkedNotes.map((n) => [n.path, n.via])).toEqual([
      ["z/tagged.md", "tag"],
      ["d/sib.md", "folder"],
    ]);
  });

  it("dedupes against link, backlink and tag candidates (tag wins over folder)", async () => {
    const e = setup(
      {
        "d/a.md": { tags: ["#x"] },
        "d/l.md": {},
        "d/b.md": {},
        "d/t.md": { tags: ["#x"] },
        "d/s.md": {},
      },
      { "d/a.md": { "d/l.md": 1 }, "d/b.md": { "d/a.md": 1 } }
    );
    const ctx = await build(e.app, e.files["d/a.md"], {
      includeBacklinks: true,
      includeTags: true,
      includeFolderSiblings: true,
    });
    const via = Object.fromEntries(ctx!.linkedNotes.map((n) => [n.path, n.via]));
    expect(ctx!.linkedNotes).toHaveLength(4);
    expect(via).toEqual({ "d/l.md": "link", "d/b.md": "backlink", "d/t.md": "tag", "d/s.md": "folder" });
  });

  it("withholds excluded siblings (folder and frontmatter) and never reads them", async () => {
    const e = setup({ "d/a.md": {}, "d/b.md": {}, "d/priv.md": { fm: { private: true } } });
    const ctx = await build(e.app, e.files["d/a.md"], { includeFolderSiblings: true });
    expect(ctx!.linkedNotes.map((n) => n.path)).toEqual(["d/b.md"]);
    expect(ctx!.excludedCount).toBe(1);
    expect(readPaths(e.app)).not.toContain("d/priv.md");

    const e2 = setup({ "secret/a.md": {}, "secret/b.md": {} });
    const ctx2 = await build(e2.app, e2.files["secret/a.md"], { includeFolderSiblings: true });
    // the open note itself is excluded, so nothing is shared at all
    const ctx3 = await build(
      e2.app,
      e2.files["secret/a.md"],
      { includeFolderSiblings: true },
      settings({ excludeFolders: ["secret"] })
    );
    expect(ctx2!.linkedNotes).toHaveLength(1);
    expect(ctx3!.activeNote.excluded).toBe(true);
    expect(ctx3!.linkedNotes).toHaveLength(0);
  });

  it("caps at 200 candidates and flags capped; links take precedence over siblings", async () => {
    const notes: Record<string, NoteSpec> = { "d/a.md": {}, "d/linked.md": {} };
    for (let i = 0; i < 250; i++) notes[`d/s${String(i).padStart(3, "0")}.md`] = {};
    const e = setup(notes, { "d/a.md": { "d/linked.md": 1 } });
    const ctx = await build(e.app, e.files["d/a.md"], { includeFolderSiblings: true }, settings(), 2, 4000);
    expect(ctx!.candidates).toHaveLength(200);
    expect(ctx!.capped).toBe(true);
    expect(ctx!.candidates.some((c) => c.file.path === "d/linked.md" && c.via === "link")).toBe(true);
  });

  it("lists budget-dropped siblings with reason via folder", async () => {
    const notes: Record<string, NoteSpec> = { "d/a.md": { content: "active" } };
    for (let i = 0; i < 6; i++) notes[`d/s${i}.md`] = { content: "word ".repeat(400) };
    const e = setup(notes);
    const ctx = await build(e.app, e.files["d/a.md"], { includeFolderSiblings: true }, settings(), 2, 1200);
    expect(ctx!.dropped!.length).toBeGreaterThan(0);
    expect(ctx!.dropped!.every((d) => d.via === "folder" && d.reason.includes("via folder"))).toBe(true);
  });

  it("recency still orders siblings (newer first at equal weight)", async () => {
    const e = setup({
      "d/a.md": {},
      "d/old.md": { mtime: NOW - 60 * DAY },
      "d/new.md": { mtime: NOW },
    });
    const ctx = await build(e.app, e.files["d/a.md"], { includeFolderSiblings: true });
    expect(ctx!.linkedNotes.map((n) => n.path)).toEqual(["d/new.md", "d/old.md"]);
  });

  it("is off by default and skipped at depth 0", async () => {
    const e = setup({ "d/a.md": {}, "d/b.md": {} });
    expect((await build(e.app, e.files["d/a.md"], {}))!.linkedNotes).toHaveLength(0);
    expect((await build(e.app, e.files["d/a.md"], { includeFolderSiblings: true }, settings(), 0))!.linkedNotes).toHaveLength(0);
  });
});
