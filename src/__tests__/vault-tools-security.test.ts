import { describe, it, expect, vi } from "vitest";
import { App, TFile, TFolder } from "obsidian";
import { executeVaultTool, validateToolInput, resolveTools, VAULT_TOOLS } from "../tools/vault-tools";
import { normaliseVaultPath, normaliseAllowedFolders } from "../tools/tool-paths";
import { checkWritePath, resolveSnapshotFolder } from "../tools/write-gate";

interface Spec {
  content?: string;
  mtime?: number;
  frontmatter?: Record<string, unknown>;
  tags?: string[];
}

// In-memory vault over the obsidian mock: path → note spec, plus folders.
function makeVault(files: Record<string, Spec>, opts: { folders?: string[]; links?: Record<string, Record<string, number>>; unresolved?: Record<string, Record<string, number>> } = {}) {
  const app = new App();
  const store = new Map<string, string>();
  const tfiles = new Map<string, TFile>();
  for (const [p, s] of Object.entries(files)) {
    const f = new TFile(p);
    f.stat.mtime = s.mtime ?? 0;
    tfiles.set(p, f);
    store.set(p, s.content ?? "");
  }
  const folders = new Set(opts.folders ?? []);
  app.vault.getAbstractFileByPath = vi.fn((p: string) => tfiles.get(p) ?? (folders.has(p) ? new TFolder(p) : null));
  app.vault.getMarkdownFiles = vi.fn(() => [...tfiles.values()].filter((f) => f.extension === "md"));
  app.vault.read = vi.fn(async (f: TFile) => store.get(f.path) ?? "");
  app.vault.cachedRead = vi.fn(async (f: TFile) => store.get(f.path) ?? "");
  app.vault.modify = vi.fn(async (f: TFile, c: string) => { store.set(f.path, c); });
  app.vault.create = vi.fn(async (p: string, c: string) => {
    const f = new TFile(p);
    tfiles.set(p, f);
    store.set(p, c);
    return f;
  });
  app.metadataCache.getFileCache = vi.fn((f: TFile) => {
    const s = files[f.path];
    if (!s) return null;
    return {
      frontmatter: s.frontmatter,
      tags: (s.tags ?? []).map((tag) => ({ tag })),
    };
  });
  app.metadataCache.resolvedLinks = opts.links ?? {};
  (app.metadataCache as unknown as { unresolvedLinks: unknown }).unresolvedLinks = opts.unresolved ?? {};
  return { app, store, tfiles };
}

const W = { allowWrites: true, allowedWriteFolders: ["Notes"] };

describe("normaliseVaultPath", () => {
  it.each([
    ["../secret.md"],
    ["Notes/../../etc/passwd.md"],
    ["/etc/passwd.md"],
    ["~/x.md"],
    ["C:\\Users\\x.md"],
    ["\\\\server\\share\\x.md"],
    [".obsidian/plugins/ogstack/data.json"],
    ["Notes/.git/config.md"],
    ["Notes/./x.md"],
    ["_agent./x/SKILL.md"],
    ["Notes /x.md"],
    ["Notes/a:b.md"],
    ["Notes/x\u0000.md"],
  ])("refuses %s", (p) => {
    expect(normaliseVaultPath(p).ok).toBe(false);
  });

  it("normalises backslashes and repeated slashes", () => {
    expect(normaliseVaultPath("Notes\\\\sub//x.md")).toEqual({ ok: true, path: "Notes/sub/x.md" });
  });

  it("refuses non-strings", () => {
    expect(normaliseVaultPath(42).ok).toBe(false);
    expect(normaliseVaultPath(undefined).ok).toBe(false);
  });

  it("allowed-folder list drops invalid entries and maps / to the whole vault", () => {
    expect(normaliseAllowedFolders(["/", "Notes/", "../x", ".obsidian", ""])).toEqual(["", "Notes"]);
  });
});

describe("write gate (A50)", () => {
  it("refuses every write when allowedWriteFolders is empty", async () => {
    const { app } = makeVault({});
    const r = await executeVaultTool(app, "write_note", { path: "a.md", content: "x" }, { allowWrites: true });
    expect(r).toMatch(/^ERROR: .*no folders are allowed/);
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("still refuses everything when allowAgentWrites is off, even with folders", async () => {
    const { app } = makeVault({});
    const r = await executeVaultTool(app, "write_note", { path: "Notes/a.md", content: "x" }, { allowedWriteFolders: ["/"] });
    expect(r).toMatch(/^ERROR: agent file writes are disabled/);
  });

  it("refuses paths outside the allowed folders (case-insensitive match inside)", async () => {
    const { app } = makeVault({});
    expect(await executeVaultTool(app, "write_note", { path: "Other/a.md", content: "x" }, W)).toMatch(/only allowed inside: Notes/);
    expect(await executeVaultTool(app, "write_note", { path: "NotesEvil/a.md", content: "x" }, W)).toMatch(/^ERROR/);
    expect(await executeVaultTool(app, "write_note", { path: "notes/a.md", content: "x" }, W)).toMatch(/^created/);
  });

  it.each([
    ["../outside.md"],
    ["Notes/../../outside.md"],
    ["/Notes/abs.md"],
    [".obsidian/app.md"],
    ["Notes/.hidden/x.md"],
    ["Notes/data.json"],
    ["Notes/x"],
  ])("refuses %s", async (p) => {
    const { app } = makeVault({});
    const r = await executeVaultTool(app, "write_note", { path: p, content: "x" }, { allowWrites: true, allowedWriteFolders: ["/"] });
    expect(r).toMatch(/^ERROR/);
    expect(app.vault.create).not.toHaveBeenCalled();
    expect(app.vault.modify).not.toHaveBeenCalled();
  });

  it("refuses _agent/ (skills, chats, snapshots) even when the whole vault is allowed", async () => {
    const { app } = makeVault({});
    for (const p of ["_agent/evil/SKILL.md", "_AGENT/x.md", "_agent/chats/x.md", "_agent/snapshots/x.md"]) {
      const r = await executeVaultTool(app, "write_note", { path: p, content: "x" }, { allowWrites: true, allowedWriteFolders: ["/"] });
      expect(r).toMatch(/^ERROR/);
    }
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("refuses writes to excluded folders and private notes", async () => {
    const { app } = makeVault({ "Notes/diary.md": { content: "secret", frontmatter: { private: true } } });
    const o = { ...W, excludeFolders: ["Notes/Private"] };
    expect(await executeVaultTool(app, "write_note", { path: "Notes/Private/x.md", content: "x" }, o)).toMatch(/not accessible/);
    expect(await executeVaultTool(app, "append_note", { path: "Notes/diary.md", content: "x" }, o)).toMatch(/not accessible/);
    expect(app.vault.modify).not.toHaveBeenCalled();
  });

  it("missing or non-string content never writes an empty file", async () => {
    const { app } = makeVault({});
    expect(await executeVaultTool(app, "write_note", { path: "Notes/a.md" }, W)).toMatch(/missing required field "content"/);
    expect(await executeVaultTool(app, "write_note", { path: "Notes/a.md", content: 5 }, W)).toMatch(/must be a string/);
    expect(await executeVaultTool(app, "write_note", { path: "Notes/a.md", content: "" }, W)).toMatch(/must not be empty/);
    expect(await executeVaultTool(app, "append_note", { path: "Notes/a.md", content: "" }, W)).toMatch(/must not be empty/);
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("snapshots the previous content before overwrite and append", async () => {
    const { app, store } = makeVault({ "Notes/a.md": { content: "old" } });
    const r1 = await executeVaultTool(app, "write_note", { path: "Notes/a.md", content: "new" }, W);
    expect(r1).toMatch(/^wrote Notes\/a.md .*previous version saved to _agent\/snapshots\//);
    const snaps = [...store.entries()].filter(([p]) => p.startsWith("_agent/snapshots/"));
    expect(snaps).toHaveLength(1);
    expect(snaps[0][1]).toBe("old");
    expect(snaps[0][0]).toMatch(/\.snapshot\.md$/);
    expect(snaps[0][0]).not.toMatch(/\/SKILL\.md$/i);
    expect(store.get("Notes/a.md")).toBe("new");

    await executeVaultTool(app, "append_note", { path: "Notes/a.md", content: "more" }, { ...W, snapshotFolder: "Backups" });
    expect([...store.keys()].some((p) => p.startsWith("Backups/"))).toBe(true);
    expect(store.get("Notes/a.md")).toBe("new\nmore");
  });

  it("refuses the write when the snapshot cannot be saved", async () => {
    const { app } = makeVault({ "Notes/a.md": { content: "old" } });
    app.vault.create = vi.fn().mockRejectedValue(new Error("disk full"));
    const r = await executeVaultTool(app, "write_note", { path: "Notes/a.md", content: "new" }, W);
    expect(r).toMatch(/could not save a snapshot.*nothing written/);
    expect(app.vault.modify).not.toHaveBeenCalled();
  });

  it("refuses a snapshot folder directly in _agent/ (would load as skills)", () => {
    expect(resolveSnapshotFolder("_agent").ok).toBe(false);
    expect(resolveSnapshotFolder("../x").ok).toBe(false);
    expect(resolveSnapshotFolder(undefined)).toEqual({ ok: true, path: "_agent/snapshots" });
  });

  it("refuses writes into the configured snapshot folder", () => {
    expect(checkWritePath("Backups/x.md", { allowedWriteFolders: ["/"], snapshotFolder: "Backups" }).ok).toBe(false);
  });

  it("asks confirmWrite with before/after and refuses when declined", async () => {
    const { app, store } = makeVault({ "Notes/a.md": { content: "old" } });
    const confirmWrite = vi.fn().mockResolvedValue(false);
    const r = await executeVaultTool(app, "append_note", { path: "Notes/a.md", content: "x" }, { ...W, confirmWrite });
    expect(confirmWrite).toHaveBeenCalledWith({ path: "Notes/a.md", before: "old", after: "old\nx", mode: "append" });
    expect(r).toMatch(/declined/);
    expect(store.get("Notes/a.md")).toBe("old");
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("treats a throwing confirmWrite as declined, and passes before=null for new notes", async () => {
    const { app } = makeVault({});
    const confirmWrite = vi.fn().mockRejectedValue(new Error("modal closed"));
    const r = await executeVaultTool(app, "write_note", { path: "Notes/n.md", content: "hi" }, { ...W, confirmWrite });
    expect(confirmWrite.mock.calls[0][0]).toEqual({ path: "Notes/n.md", before: null, after: "hi", mode: "write" });
    expect(r).toMatch(/declined/);
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("writes when confirmWrite approves; refuses if the note changed meanwhile", async () => {
    const { app, store } = makeVault({ "Notes/a.md": { content: "old" } });
    const ok = await executeVaultTool(app, "write_note", { path: "Notes/a.md", content: "v2" }, { ...W, confirmWrite: async () => true });
    expect(ok).toMatch(/^wrote/);
    const sneaky = async () => { store.set("Notes/a.md", "edited by user"); return true; };
    const r = await executeVaultTool(app, "write_note", { path: "Notes/a.md", content: "v3" }, { ...W, confirmWrite: sneaky });
    expect(r).toMatch(/changed while waiting/);
    expect(store.get("Notes/a.md")).toBe("edited by user");
  });

  it("refuses a path that is an existing folder", async () => {
    const { app } = makeVault({}, { folders: ["Notes/x.md"] });
    expect(await executeVaultTool(app, "write_note", { path: "Notes/x.md", content: "x" }, W)).toMatch(/is a folder/);
  });
});

describe("privacy for read tools (A32/A49)", () => {
  const files: Record<string, Spec> = {
    "Notes/a.md": { content: "public needle", mtime: 3 },
    "Private/journal.md": { content: "secret needle", mtime: 5 },
    "Notes/diary.md": { content: "flagged needle", mtime: 4, frontmatter: { private: true } },
    "Notes/hidden.md": { content: "custom needle", mtime: 2, frontmatter: { secret: "true" } },
  };
  const P = { excludeFolders: ["private"], excludeFrontmatterKey: "private" };

  it("read_note refuses excluded notes with the same neutral error as missing ones", async () => {
    const { app } = makeVault(files);
    const excluded = await executeVaultTool(app, "read_note", { path: "Private/journal.md" }, P);
    const flagged = await executeVaultTool(app, "read_note", { path: "Notes/diary.md" }, P);
    const missing = await executeVaultTool(app, "read_note", { path: "Nope.md" }, P);
    expect(excluded).toBe("ERROR: note not found or not accessible: Private/journal.md");
    expect(flagged).toBe("ERROR: note not found or not accessible: Notes/diary.md");
    expect(missing).toBe("ERROR: note not found or not accessible: Nope.md");
    expect(app.vault.read).not.toHaveBeenCalled();
  });

  it("frontmatter `private: true` is honoured even without options (default key)", async () => {
    const { app } = makeVault(files);
    expect(await executeVaultTool(app, "read_note", { path: "Notes/diary.md" })).toMatch(/^ERROR/);
  });

  it("custom frontmatter key", async () => {
    const { app } = makeVault(files);
    expect(await executeVaultTool(app, "read_note", { path: "Notes/hidden.md" }, { excludeFrontmatterKey: "secret" })).toMatch(/^ERROR/);
  });

  it("read_note refuses dot-folder paths", async () => {
    const { app } = makeVault({ ".obsidian/plugins/ogstack/data.md": { content: "keys" } });
    expect(await executeVaultTool(app, "read_note", { path: ".obsidian/plugins/ogstack/data.md" })).toMatch(/^ERROR/);
  });

  it("list_notes and search_vault never show excluded notes", async () => {
    const { app } = makeVault(files);
    const list = await executeVaultTool(app, "list_notes", {}, P);
    expect(list).toContain("Notes/a.md");
    expect(list).not.toMatch(/journal|diary/);
    const search = await executeVaultTool(app, "search_vault", { query: "needle" }, P);
    expect(search).toContain("Notes/a.md");
    expect(search).not.toMatch(/journal|diary|secret|flagged/);
    const readPaths = (app.vault.cachedRead as ReturnType<typeof vi.fn>).mock.calls.map((c) => (c[0] as TFile).path);
    expect(readPaths).not.toContain("Private/journal.md");
  });

  it("get_active_note hides an excluded active note", async () => {
    const { app, tfiles } = makeVault(files);
    app.workspace.getActiveFile = vi.fn().mockReturnValue(tfiles.get("Private/journal.md"));
    const r = await executeVaultTool(app, "get_active_note", {}, P);
    expect(r).not.toContain("secret");
    expect(app.vault.read).not.toHaveBeenCalled();
  });
});

describe("input validation and allow-list (A66)", () => {
  it("rejects wrong types and out-of-range numbers", () => {
    expect(validateToolInput("read_note", { path: 1 })).toMatch(/must be a string/);
    expect(validateToolInput("read_note", {})).toMatch(/missing required/);
    expect(validateToolInput("read_note", null)).toMatch(/JSON object/);
    expect(validateToolInput("read_note", ["x"])).toMatch(/JSON object/);
    expect(validateToolInput("list_notes", { limit: 0 })).toMatch(/at least 1/);
    expect(validateToolInput("list_notes", { limit: 10_000 })).toMatch(/at most 500/);
    expect(validateToolInput("list_notes", { offset: 1.5 })).toMatch(/integer/);
    expect(validateToolInput("search_vault", { query: "x".repeat(201) })).toMatch(/too long/);
    expect(validateToolInput("search_vault", { query: "ok", limit: 5 })).toBeNull();
  });

  it("executeVaultTool refuses names outside allowedToolNames", async () => {
    const { app } = makeVault({ "a.md": { content: "x" } });
    const r = await executeVaultTool(app, "read_note", { path: "a.md" }, { allowedToolNames: ["list_notes"] });
    expect(r).toMatch(/not available to this skill/);
    expect(app.vault.read).not.toHaveBeenCalled();
  });

  it("does not treat Object prototype keys as tools", async () => {
    const { app } = makeVault({});
    expect(await executeVaultTool(app, "constructor", {})).toMatch(/^ERROR: unknown tool/);
    expect(await executeVaultTool(app, "__proto__", {})).toMatch(/^ERROR: unknown tool/);
  });

  it("resolveTools registers the new read-only tools and dedupes", () => {
    const names = resolveTools(null).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_backlinks", "get_outgoing_links", "get_tags"]));
    expect(resolveTools(["read_note", "read_note"]).length).toBe(1);
    for (const t of Object.values(VAULT_TOOLS)) {
      for (const r of t.input_schema.required) expect(t.input_schema.properties[r]).toBeDefined();
    }
  });
});

describe("list_notes / search_vault scale (A72)", () => {
  function many(n: number): Record<string, Spec> {
    const out: Record<string, Spec> = {};
    for (let i = 0; i < n; i++) out[`Inbox/n${i}.md`] = { content: i % 2 === 0 ? `even needle ${i}` : "odd", mtime: i };
    out["Archive/old.md"] = { content: "needle archive", mtime: -1 };
    return out;
  }

  it("lists newest first, folder match is case-insensitive, paginates", async () => {
    const { app } = makeVault(many(10));
    const r = await executeVaultTool(app, "list_notes", { folder: "inbox", limit: 3 });
    expect(r.split("\n").slice(0, 3)).toEqual(["Inbox/n9.md", "Inbox/n8.md", "Inbox/n7.md"]);
    expect(r).toMatch(/7 more truncated; call list_notes again with offset=3/);
    const p2 = await executeVaultTool(app, "list_notes", { folder: "INBOX/", offset: 3, limit: 3 });
    expect(p2.split("\n")[0]).toBe("Inbox/n6.md");
    expect(r).not.toContain("Archive");
  });

  it("search reads lazily newest-first and stops early once a page is full", async () => {
    const { app } = makeVault(many(1000));
    const r = await executeVaultTool(app, "search_vault", { query: "needle", limit: 2 });
    expect(r.split("\n")[0]).toMatch(/^Inbox\/n998\.md/);
    expect(r).toMatch(/more matches: call search_vault again with offset=2/);
    expect((app.vault.cachedRead as ReturnType<typeof vi.fn>).mock.calls.length).toBeLessThanOrEqual(50);
  });

  it("search paginates with offset and filters by folder", async () => {
    const { app } = makeVault(many(10));
    const p2 = await executeVaultTool(app, "search_vault", { query: "needle", offset: 2, limit: 2 });
    expect(p2.split("\n")[0]).toMatch(/^Inbox\/n4\.md/);
    const arch = await executeVaultTool(app, "search_vault", { query: "needle", folder: "archive" });
    expect(arch).toMatch(/^Archive\/old\.md/);
    expect(arch).not.toContain("Inbox");
  });

  it("matches note paths too", async () => {
    const { app } = makeVault({ "Projects/Roadmap.md": { content: "nothing" } });
    expect(await executeVaultTool(app, "search_vault", { query: "roadmap" })).toMatch(/Projects\/Roadmap\.md: \[matched in path\]/);
  });

  it("rejects a dot-folder or traversal folder argument", async () => {
    const { app } = makeVault({});
    expect(await executeVaultTool(app, "list_notes", { folder: ".obsidian" })).toMatch(/^ERROR: invalid folder/);
    expect(await executeVaultTool(app, "search_vault", { query: "x", folder: "../" })).toMatch(/^ERROR: invalid folder/);
  });
});

describe("link and tag tools", () => {
  const files: Record<string, Spec> = {
    "a.md": { content: "", tags: ["#alpha"], frontmatter: { tags: ["beta", "#alpha"] } },
    "b.md": { content: "", tags: ["#alpha"] },
    "Private/p.md": { content: "", tags: ["#secret"] },
    "c.md": { content: "", frontmatter: { tags: "gamma delta" } },
  };
  const links = {
    "b.md": { "a.md": 2 },
    "Private/p.md": { "a.md": 1 },
    "a.md": { "b.md": 1, "Private/p.md": 3 },
  };
  const P = { excludeFolders: ["Private"] };

  it("get_backlinks lists visible sources only", async () => {
    const { app } = makeVault(files, { links });
    const r = await executeVaultTool(app, "get_backlinks", { path: "a.md" }, P);
    expect(r).toBe("b.md (2)");
  });

  it("get_outgoing_links drops excluded targets and lists unresolved names", async () => {
    const { app } = makeVault(files, { links, unresolved: { "a.md": { "Some idea": 1 } } });
    const r = await executeVaultTool(app, "get_outgoing_links", { path: "a.md" }, P);
    expect(r).toContain("b.md (1)");
    expect(r).toContain("Some idea (unresolved)");
    expect(r).not.toContain("Private");
  });

  it("link tools refuse an excluded subject note neutrally", async () => {
    const { app } = makeVault(files, { links });
    expect(await executeVaultTool(app, "get_backlinks", { path: "Private/p.md" }, P)).toMatch(/not found or not accessible/);
    expect(await executeVaultTool(app, "get_outgoing_links", { path: "Private/p.md" }, P)).toMatch(/not found or not accessible/);
  });

  it("get_tags for one note merges inline and frontmatter tags", async () => {
    const { app } = makeVault(files);
    const r = await executeVaultTool(app, "get_tags", { path: "a.md" });
    expect(r.split("\n").sort()).toEqual(["#alpha", "#beta"]);
  });

  it("get_tags vault-wide counts tags, skipping excluded notes", async () => {
    const { app } = makeVault(files);
    const r = await executeVaultTool(app, "get_tags", {}, P);
    expect(r.split("\n")[0]).toBe("#alpha (2)");
    expect(r).toContain("#gamma (1)");
    expect(r).not.toContain("#secret");
  });
});
