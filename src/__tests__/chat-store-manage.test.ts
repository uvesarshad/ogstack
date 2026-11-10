import { describe, it, expect, vi, afterEach } from "vitest";
import { App } from "obsidian";
import {
  ChatStore,
  SCRATCH_NOTE_PATH,
  TRASH_TTL_MS,
  deriveTitle,
  parseChatFile,
  previewOf,
  stripMarkup,
} from "../chat-store";

class Adapter {
  files = new Map<string, string>();
  folders = new Set<string>();
  exists = vi.fn(async (p: string) => this.files.has(p) || this.folders.has(p));
  mkdir = vi.fn(async (p: string) => { this.folders.add(p); });
  write = vi.fn(async (p: string, c: string) => { this.files.set(p, c); });
  read = vi.fn(async (p: string) => {
    if (!this.files.has(p)) throw new Error(`ENOENT: ${p}`);
    return this.files.get(p)!;
  });
  remove = vi.fn(async (p: string) => { this.files.delete(p); });
  list = vi.fn(async (folder: string) => {
    const prefix = folder + "/";
    return {
      files: [...this.files.keys()].filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes("/")),
      folders: [] as string[],
    };
  });
}

async function setup() {
  const adapter = new Adapter();
  const app = new App();
  app.vault.adapter = adapter as unknown as App["vault"]["adapter"];
  const plugin = { app, loadData: vi.fn(async () => ({})), saveData: vi.fn(async () => undefined) };
  const store = new ChatStore(plugin as never);
  await store.load();
  return { adapter, plugin, store };
}

const diskOf = (adapter: Adapter, id: string) =>
  parseChatFile([...adapter.files.entries()].find(([k]) => k.endsWith(`__${id}.md`))![1])!;

afterEach(() => { vi.useRealTimers(); });

describe("A18: note rename and delete", () => {
  it("handleNoteRename updates path, title and bound path, and persists", async () => {
    const { adapter, plugin, store } = await setup();
    const a = await store.createSession("Notes/Idea.md", "Idea");
    const b = await store.createSession("Other.md", "Other");
    b.boundNotePath = "Notes/Idea.md";
    await store.addMessage(a.id, "user", "hi");
    await store.addMessage(b.id, "user", "yo");
    const n = await store.handleNoteRename("Notes/Idea.md", "Notes/Product Idea.md", "Product Idea");
    expect(n).toBe(2);
    expect(store.getSession(a.id)!.notePath).toBe("Notes/Product Idea.md");
    expect(store.getSession(a.id)!.noteTitle).toBe("Product Idea");
    expect(store.getSession(b.id)!.boundNotePath).toBe("Notes/Product Idea.md");
    expect(store.getSession(b.id)!.notePath).toBe("Other.md");
    expect(store.getSessionsForNote("Notes/Product Idea.md")).toHaveLength(1);
    expect(store.getSessionsForNote("Notes/Idea.md")).toHaveLength(0);

    const fresh = new ChatStore(plugin as never);
    await fresh.load();
    expect(fresh.getSession(a.id)!.notePath).toBe("Notes/Product Idea.md");
    expect(diskOf(adapter, a.id).noteTitle).toBe("Product Idea");
  });

  it("keeps a custom title and ignores unrelated notes and scratch chats", async () => {
    const { store } = await setup();
    const a = await store.createSession("A.md", "A");
    await store.setTitle(a.id, "My name");
    const scratch = await store.createScratchSession();
    expect(await store.handleNoteRename("Zzz.md", "Yyy.md", "Yyy")).toBe(0);
    await store.handleNoteRename("A.md", "B.md", "B");
    expect(store.getSession(a.id)!.title).toBe("My name");
    expect(store.getSession(scratch.id)!.notePath).toBe(SCRATCH_NOTE_PATH);
  });

  it("a renamed folder moves the chats of notes inside it", async () => {
    const { store } = await setup();
    const a = await store.createSession("Old/Deep/n.md", "n");
    await store.handleNoteRename("Old", "New", "New");
    expect(store.getSession(a.id)!.notePath).toBe("New/Deep/n.md");
    expect(store.getSession(a.id)!.noteTitle).toBe("n");
  });

  it("handleNoteDelete marks orphans, persists the flag, and never deletes", async () => {
    const { adapter, plugin, store } = await setup();
    const a = await store.createSession("Gone.md", "Gone");
    const b = await store.createSession("Kept.md", "Kept");
    await store.addMessage(a.id, "user", "x");
    expect(await store.handleNoteDelete("Gone.md")).toBe(1);
    expect(store.getOrphanedSessions().map((s) => s.id)).toEqual([a.id]);
    expect(store.getSession(a.id)).toBeTruthy();
    expect(diskOf(adapter, a.id).orphaned).toBe(true);
    expect(store.getSession(b.id)!.orphaned).toBeUndefined();

    const fresh = new ChatStore(plugin as never);
    await fresh.load();
    expect(fresh.getOrphanedSessions()).toHaveLength(1);
  });

  it("deleteOrphans removes only orphans, from disk too", async () => {
    const { adapter, store } = await setup();
    const a = await store.createSession("Gone.md", "Gone");
    const b = await store.createSession("Kept.md", "Kept");
    await store.handleNoteDelete("Gone.md");
    expect(await store.deleteOrphans()).toBe(1);
    expect(store.getSession(a.id)).toBeUndefined();
    expect(store.getSession(b.id)).toBeTruthy();
    expect([...adapter.files.keys()].some((k) => k.includes(a.id))).toBe(false);
    expect(await store.deleteOrphans()).toBe(0);
  });

  it("a note coming back (restore from trash or rename) clears the orphan flag", async () => {
    const { store } = await setup();
    const a = await store.createSession("Back.md", "Back");
    await store.handleNoteDelete("Back.md");
    await store.handleNoteCreate("Back.md");
    expect(store.getOrphanedSessions()).toHaveLength(0);
    await store.handleNoteDelete("Back.md");
    await store.handleNoteRename("Back.md", "Back2.md", "Back2");
    expect(store.getSession(a.id)!.orphaned).toBeUndefined();
  });

  it("deleting a folder orphans chats of the notes inside it", async () => {
    const { store } = await setup();
    await store.createSession("Dir/n.md", "n");
    expect(await store.handleNoteDelete("Dir")).toBe(1);
  });
});

describe("A57: lazy and scratch sessions", () => {
  it("getOrCreateSessionForFirstMessage writes nothing until called, then reuses the session", async () => {
    const { adapter, store } = await setup();
    expect(adapter.files.size).toBe(0);
    const s = await store.getOrCreateSessionForFirstMessage("n.md", "n");
    expect(adapter.files.size).toBe(1);
    const again = await store.getOrCreateSessionForFirstMessage("n.md", "n", s.id);
    expect(again).toBe(s);
    expect(adapter.files.size).toBe(1);
    const fresh = await store.getOrCreateSessionForFirstMessage("n.md", "n", "stale-id");
    expect(fresh.id).not.toBe(s.id);
  });

  it("allows several scratch chats, all listed for the scratch path", async () => {
    const { adapter, store } = await setup();
    const a = await store.createScratchSession();
    const b = await store.createScratchSession("Another");
    expect(a.id).not.toBe(b.id);
    expect(store.getSessionsForNote(SCRATCH_NOTE_PATH).map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
    expect([...adapter.files.keys()].filter((k) => k.includes("_scratch__"))).toHaveLength(2);
  });

  it("deleteEmptySessions removes only empty chats other than the excepted one", async () => {
    const { store } = await setup();
    const empty1 = await store.createSession("a.md", "a");
    const empty2 = await store.createSession("b.md", "b");
    const full = await store.createSession("c.md", "c");
    await store.addMessage(full.id, "user", "hi");
    expect(await store.deleteEmptySessions(empty2.id)).toBe(1);
    expect(store.getSession(empty1.id)).toBeUndefined();
    expect(store.getSession(empty2.id)).toBeTruthy();
    expect(store.getSession(full.id)).toBeTruthy();
  });
});

describe("A45: titles, pins, search, previews", () => {
  it("setTitle persists, trims, and clears on blank", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    const before = s.updatedAt;
    await store.setTitle(s.id, "  Plan: Q4 \"launch\"  ");
    expect(store.getSession(s.id)!.title).toBe('Plan: Q4 "launch"');
    expect(diskOf(adapter, s.id).title).toBe('Plan: Q4 "launch"');
    expect(s.updatedAt).toBe(before);
    await store.setTitle(s.id, "   ");
    expect(store.getSession(s.id)!.title).toBeUndefined();
    await store.setTitle("missing", "x"); // no throw
  });

  it("derives a display title from the first user message, never persisted", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("Notes/n.md", "n");
    expect(store.getDisplayTitle(s)).toBe("n");
    await store.addMessage(s.id, "assistant", "greeting");
    await store.addMessage(s.id, "user", "## How do I **rename** my [[Project Plan|plan]]?");
    expect(store.getDisplayTitle(s)).toBe("How do I rename my plan?");
    expect(diskOf(adapter, s.id).title).toBeUndefined();
    await store.setTitle(s.id, "Mine");
    expect(store.getDisplayTitle(s)).toBe("Mine");
  });

  it("auto titles are cut to about 60 characters", () => {
    const t = deriveTitle({
      id: "1", notePath: "", noteTitle: "", createdAt: 0, updatedAt: 0,
      messages: [{ role: "user", content: "word ".repeat(40), timestamp: 1 }],
    });
    expect(t.length).toBeLessThanOrEqual(60);
    expect(t.endsWith("…")).toBe(true);
  });

  it("togglePin flips and persists, and returns the new state", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    expect(await store.togglePin(s.id)).toBe(true);
    expect(diskOf(adapter, s.id).pinned).toBe(true);
    expect(await store.togglePin(s.id)).toBe(false);
    expect(diskOf(adapter, s.id).pinned).toBeUndefined();
    expect(await store.togglePin("nope")).toBeUndefined();
  });

  it("searchSessions matches titles and message text, case-insensitively, all terms", async () => {
    const { store } = await setup();
    const a = await store.createSession("a.md", "Alpha");
    const b = await store.createSession("b.md", "Beta");
    await store.addMessage(a.id, "user", "Discuss the Quarterly Budget");
    await store.addMessage(b.id, "assistant", "nothing about money");
    await store.setTitle(b.id, "Roadmap ideas");
    expect(store.searchSessions("QUARTERLY").map((s) => s.id)).toEqual([a.id]);
    expect(store.searchSessions("roadmap").map((s) => s.id)).toEqual([b.id]);
    expect(store.searchSessions("budget quarterly").map((s) => s.id)).toEqual([a.id]);
    expect(store.searchSessions("budget roadmap")).toEqual([]);
    expect(store.searchSessions("  ")).toHaveLength(2);
  });

  it("previewOf strips <ASK> and markdown from the last message", async () => {
    const { store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "hi");
    await store.addMessage(s.id, "assistant", "<ASK>What is the **launch** date?</ASK>\n\n- [docs](http://x.y)");
    expect(store.previewOf(s)).toBe("What is the launch date? docs");
    expect(previewOf({ ...s, messages: [] })).toBe("");
    expect(stripMarkup("```js\ncode\n``` after <b>bold</b> `x`")).toBe("after bold x");
  });
});

describe("A45: trash and undo", () => {
  it("trashSession removes the chat and file; restoreSession brings both back", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "keep");
    const token = await store.trashSession(s.id);
    expect(token).toBeTruthy();
    expect(store.getSession(s.id)).toBeUndefined();
    expect(adapter.files.size).toBe(0);
    const cb = vi.fn();
    store.onChange(cb);
    const back = await store.restoreSession(token!);
    expect(back!.id).toBe(s.id);
    expect(store.getSession(s.id)!.messages[0].content).toBe("keep");
    expect(diskOf(adapter, s.id).messages[0].content).toBe("keep");
    expect(cb).toHaveBeenCalled();
    // token is single use
    expect(await store.restoreSession(token!)).toBeNull();
  });

  it("restore fails after the undo window", async () => {
    vi.useFakeTimers();
    const { store } = await setup();
    const s = await store.createSession("n.md", "n");
    const token = await store.trashSession(s.id);
    vi.advanceTimersByTime(TRASH_TTL_MS + 1);
    expect(await store.restoreSession(token!)).toBeNull();
    expect(store.getSession(s.id)).toBeUndefined();
  });

  it("unknown ids and tokens are harmless; deleteSession stays a hard delete", async () => {
    const { store } = await setup();
    expect(await store.trashSession("nope")).toBeNull();
    expect(await store.restoreSession("bogus")).toBeNull();
    const s = await store.createSession("n.md", "n");
    await store.deleteSession(s.id);
    expect(await store.restoreSession("trash-whatever")).toBeNull();
    expect(store.getSessions()).toHaveLength(0);
  });
});

describe("A45: exportAll", () => {
  it("returns one markdown document with every chat", async () => {
    const { store } = await setup();
    const a = await store.createSession("a.md", "Alpha");
    const b = await store.createScratchSession();
    await store.addMessage(a.id, "user", "question one");
    await store.addMessage(a.id, "assistant", "answer one", [{ name: "read_note", input: {}, output: "o", isError: false }]);
    await store.addMessage(b.id, "user", "scratch talk");
    const md = store.exportAll();
    expect(md.startsWith("# ogstack chat export")).toBe(true);
    expect(md).toContain("question one");
    expect(md).toContain("answer one");
    expect(md).toContain("scratch talk");
    expect(md).toContain("_tools: read_note_");
    expect(md).toContain("- note: (none)");
    expect((md.match(/^## /gm) ?? []).length).toBe(2);
  });
});
