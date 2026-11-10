import { describe, it, expect, vi, beforeEach } from "vitest";
import { App, TFile, TFolder } from "obsidian";
import {
  ChatStore,
  ChatSession,
  parseChatFile,
  registerChatStoreEvents,
  serializeChat,
} from "../chat-store";

// In-memory adapter with a mutable mtime clock so mtime checks are exercised.
class Adapter {
  files = new Map<string, string>();
  mtimes = new Map<string, number>();
  folders = new Set<string>();
  clock = 1000;
  failWrites = false;
  private tick(p: string) { this.mtimes.set(p, ++this.clock); }
  exists = vi.fn(async (p: string) => this.files.has(p) || this.folders.has(p));
  mkdir = vi.fn(async (p: string) => { this.folders.add(p); });
  write = vi.fn(async (p: string, c: string) => {
    if (this.failWrites) throw new Error("disk full");
    this.files.set(p, c);
    this.tick(p);
  });
  read = vi.fn(async (p: string) => {
    if (!this.files.has(p)) throw new Error(`ENOENT: ${p}`);
    return this.files.get(p)!;
  });
  remove = vi.fn(async (p: string) => { this.files.delete(p); this.mtimes.delete(p); });
  stat = vi.fn(async (p: string) => (this.files.has(p) ? { mtime: this.mtimes.get(p) ?? 0 } : null));
  list = vi.fn(async (folder: string) => {
    const prefix = folder + "/";
    const files = [...this.files.keys()].filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes("/"));
    const folders = [...this.folders].filter((d) => d.startsWith(prefix) && !d.slice(prefix.length).includes("/"));
    return { files, folders };
  });
  // Simulate another device / sync writing a file.
  external(p: string, c: string) { this.files.set(p, c); this.tick(p); }
}

function makePlugin(adapter: Adapter) {
  const app = new App();
  app.vault.adapter = adapter as unknown as App["vault"]["adapter"];
  return {
    app,
    loadData: vi.fn(async () => ({})),
    saveData: vi.fn(async () => undefined),
    registerEvent: vi.fn(),
  };
}

async function setup() {
  const adapter = new Adapter();
  const plugin = makePlugin(adapter);
  const store = new ChatStore(plugin as never);
  await store.load();
  return { adapter, plugin, store };
}

function fileFor(adapter: Adapter, id: string): string {
  return [...adapter.files.keys()].find((k) => k.endsWith(`__${id}.md`))!;
}

beforeEach(() => { vi.restoreAllMocks(); });

describe("A19: never clobber a newer on-disk version", () => {
  it("merges turns that arrived on disk (sync) instead of deleting them on the next write", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "local one");
    const path = fileFor(adapter, s.id);

    // Another device appends a turn to the file.
    const onDisk = parseChatFile(adapter.files.get(path)!)!;
    onDisk.messages.push({ role: "assistant", content: "remote turn", timestamp: Date.now() + 5000 });
    onDisk.updatedAt = Date.now() + 5000;
    adapter.external(path, serializeChat(onDisk));

    await store.addMessage(s.id, "user", "local two");
    const back = parseChatFile(adapter.files.get(path)!)!;
    expect(back.messages.map((m) => m.content)).toEqual(expect.arrayContaining(["local one", "local two", "remote turn"]));
    expect(back.messages).toHaveLength(3);
    // In-memory session now includes the remote turn too.
    expect(store.getSession(s.id)!.messages).toHaveLength(3);
  });

  it("does not read the file or merge when nothing changed (mtime fast path)", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "a");
    adapter.read.mockClear();
    await store.addMessage(s.id, "user", "b");
    expect(adapter.read).not.toHaveBeenCalled();
  });

  it("works with adapters that have no stat() by comparing content", async () => {
    const { adapter, store } = await setup();
    (adapter as unknown as { stat?: unknown }).stat = undefined;
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "a");
    const path = fileFor(adapter, s.id);
    const onDisk = parseChatFile(adapter.files.get(path)!)!;
    onDisk.messages.push({ role: "assistant", content: "remote", timestamp: Date.now() + 9000 });
    adapter.external(path, serializeChat(onDisk));
    await store.addMessage(s.id, "user", "b");
    expect(parseChatFile(adapter.files.get(path)!)!.messages.map((m) => m.content)).toContain("remote");
  });

  it("saves a conflict copy when the file on disk is unreadable as this chat", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "a");
    const path = fileFor(adapter, s.id);
    adapter.external(path, "half-synced garbage");
    await store.addMessage(s.id, "user", "b");
    const conflicts = [...adapter.files.keys()].filter((k) => k.includes("/backups/") && k.endsWith(".conflict.md"));
    expect(conflicts).toHaveLength(1);
    expect(adapter.files.get(conflicts[0])).toBe("half-synced garbage");
    expect(parseChatFile(adapter.files.get(path)!)!.messages).toHaveLength(2);
  });

  it("replaceSessionMessages (compaction) does not merge old turns back, but keeps a conflict copy", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "old 1");
    await store.addMessage(s.id, "assistant", "old 2");
    const path = fileFor(adapter, s.id);
    const onDisk = parseChatFile(adapter.files.get(path)!)!;
    onDisk.messages.push({ role: "user", content: "remote", timestamp: Date.now() + 100 });
    adapter.external(path, serializeChat(onDisk));

    await store.replaceSessionMessages(s.id, [{ role: "assistant", content: "summary", timestamp: 1 }]);
    expect(parseChatFile(adapter.files.get(path)!)!.messages.map((m) => m.content)).toEqual(["summary"]);
    const copy = [...adapter.files.entries()].find(([k]) => k.endsWith(".conflict.md"));
    expect(copy).toBeTruthy();
    expect(copy![1]).toContain("remote");
  });
});

describe("A19: per-session write queue", () => {
  it("runs writes for one session strictly one after another, newest state last", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    let active = 0;
    let maxActive = 0;
    const orig = adapter.write.getMockImplementation()!;
    adapter.write.mockImplementation(async (p: string, c: string) => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      await orig(p, c);
      active--;
    });
    await Promise.all([
      store.addMessage(s.id, "user", "1"),
      store.addMessage(s.id, "assistant", "2"),
      store.addMessage(s.id, "user", "3"),
    ]);
    expect(maxActive).toBe(1);
    const back = parseChatFile(adapter.files.get(fileFor(adapter, s.id))!)!;
    expect(back.messages.map((m) => m.content)).toEqual(["1", "2", "3"]);
  });

  it("a failed write rejects its caller but does not block later writes", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    adapter.failWrites = true;
    await expect(store.addMessage(s.id, "user", "x")).rejects.toThrow("disk full");
    adapter.failWrites = false;
    await store.addMessage(s.id, "user", "y");
    const back = parseChatFile(adapter.files.get(fileFor(adapter, s.id))!)!;
    expect(back.messages.map((m) => m.content)).toEqual(["x", "y"]);
  });
});

describe("A19: reloading outside changes", () => {
  it("reloads a modified file and notifies listeners", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "hi");
    const path = fileFor(adapter, s.id);
    const ref = store.getSession(s.id)!;
    const onDisk = parseChatFile(adapter.files.get(path)!)!;
    onDisk.title = "Edited elsewhere";
    onDisk.messages.push({ role: "assistant", content: "from phone", timestamp: Date.now() + 10 });
    adapter.external(path, serializeChat(onDisk));
    const cb = vi.fn();
    store.onChange(cb);
    await store.reloadFromDisk(path);
    expect(cb).toHaveBeenCalled();
    expect(store.getSession(s.id)).toBe(ref); // same object, so views stay valid
    expect(ref.title).toBe("Edited elsewhere");
    expect(ref.messages.map((m) => m.content)).toEqual(["hi", "from phone"]);
  });

  it("ignores the echo of its own write", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "hi");
    const cb = vi.fn();
    store.onChange(cb);
    await store.reloadFromDisk(fileFor(adapter, s.id));
    expect(cb).not.toHaveBeenCalled();
  });

  it("picks up a brand new chat file and drops a deleted one", async () => {
    const { adapter, store } = await setup();
    const incoming: ChatSession = {
      id: "remote-1", notePath: "r.md", noteTitle: "r", createdAt: 1, updatedAt: 2,
      messages: [{ role: "user", content: "yo", timestamp: 1 }],
    };
    adapter.external("_agent/chats/r__remote-1.md", serializeChat(incoming));
    await store.reloadFromDisk("_agent/chats/r__remote-1.md");
    expect(store.getSession("remote-1")!.messages).toHaveLength(1);

    adapter.files.delete("_agent/chats/r__remote-1.md");
    await store.reloadFromDisk();
    expect(store.getSession("remote-1")).toBeUndefined();
  });

  it("a rescan keeps a session whose first write is still in flight", async () => {
    const { adapter, store } = await setup();
    const orig = adapter.write.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    adapter.write.mockImplementation(async (p: string, c: string) => { await gate; await orig(p, c); });
    const creating = store.createSession("n.md", "n");
    await new Promise((r) => setTimeout(r, 5));
    await store.reloadFromDisk();
    expect(store.getSessions()).toHaveLength(1);
    release();
    await creating;
    expect(store.getSessions()).toHaveLength(1);
  });

  it("never treats the backups folder as sessions", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.addMessage(s.id, "user", "hi");
    const bak = await store.backupSession(s.id);
    expect(bak).toBeTruthy();
    adapter.folders.add("_agent/chats/backups");
    await store.reloadFromDisk();
    await store.reloadFromDisk(bak!);
    expect(store.getSessions()).toHaveLength(1);
    expect(store.isChatFilePath(bak!)).toBe(false);
  });
});

describe("A19: duplicate-id files (sync conflict copies)", () => {
  function copy(id: string, updatedAt: number, texts: string[]): ChatSession {
    return {
      id, notePath: "n.md", noteTitle: "n", createdAt: 1, updatedAt,
      messages: texts.map((t, i) => ({ role: i % 2 ? "assistant" : "user", content: t, timestamp: 10 + i })),
    };
  }

  it("resolves deterministically and merges both copies, whatever the listing order", async () => {
    const results: string[] = [];
    for (const order of [0, 1]) {
      const adapter = new Adapter();
      const a = "_agent/chats/n__dup.md";
      const b = "_agent/chats/n__dup (conflict 2).md";
      const files: [string, string][] = [
        [a, serializeChat(copy("dup", 100, ["one", "two"]))],
        [b, serializeChat(copy("dup", 200, ["one", "two", "three"]))],
      ];
      if (order) files.reverse();
      for (const [p, c] of files) adapter.external(p, c);
      adapter.folders.add("_agent");
      adapter.folders.add("_agent/chats");
      const store = new ChatStore(makePlugin(adapter) as never);
      await store.load();
      expect(store.getSessions()).toHaveLength(1);
      const s = store.getSession("dup")!;
      expect(s.messages.map((m) => m.content)).toEqual(["one", "two", "three"]);
      expect(s.updatedAt).toBe(200);
      // winner (newest) file is where writes go
      await store.addMessage("dup", "user", "four");
      results.push(
        [...adapter.files.entries()].filter(([, c]) => c.includes("four")).map(([k]) => k).join(",")
      );
    }
    expect(results[0]).toBe("_agent/chats/n__dup (conflict 2).md");
    expect(results[1]).toBe(results[0]);
  });
});

describe("A19: registerChatStoreEvents", () => {
  function wire() {
    const handlers: Record<string, (...a: unknown[]) => unknown> = {};
    const store = {
      isChatFilePath: ChatStore.prototype.isChatFilePath,
      reloadFromDisk: vi.fn(async () => undefined),
      handleNoteRename: vi.fn(async () => 0),
      handleNoteDelete: vi.fn(async () => 0),
      handleNoteCreate: vi.fn(async () => 0),
    };
    const plugin = {
      app: { vault: { on: vi.fn((name: string, cb: (...a: unknown[]) => unknown) => { handlers[name] = cb; return { name }; }) } },
      chatStore: store,
      registerEvent: vi.fn(),
    };
    registerChatStoreEvents(plugin as never);
    return { handlers, store, plugin };
  }

  it("registers create, modify, delete and rename through plugin.registerEvent", () => {
    const { plugin } = wire();
    expect(plugin.app.vault.on.mock.calls.map((c) => c[0]).sort()).toEqual(["create", "delete", "modify", "rename"]);
    expect(plugin.registerEvent).toHaveBeenCalledTimes(4);
  });

  it("reloads on chat-file changes and ignores the backups folder", () => {
    const { handlers, store } = wire();
    handlers.modify(new TFile("_agent/chats/x__1.md"));
    expect(store.reloadFromDisk).toHaveBeenCalledWith("_agent/chats/x__1.md");
    store.reloadFromDisk.mockClear();
    handlers.modify(new TFile("_agent/chats/backups/x__1.1.bak.md"));
    handlers.create(new TFile("_agent/chats/backups/x__1.1.bak.md"));
    handlers.delete(new TFile("_agent/chats/backups/x__1.1.bak.md"));
    expect(store.reloadFromDisk).not.toHaveBeenCalled();
    handlers.delete(new TFile("_agent/chats/x__1.md"));
    expect(store.reloadFromDisk).toHaveBeenCalledWith();
  });

  it("routes note renames and deletes to the store", () => {
    const { handlers, store } = wire();
    handlers.rename(new TFile("Notes/Product Idea.md"), "Notes/Idea.md");
    expect(store.handleNoteRename).toHaveBeenCalledWith("Notes/Idea.md", "Notes/Product Idea.md", "Product Idea");
    handlers.rename(new TFolder("New"), "Old");
    expect(store.handleNoteRename).toHaveBeenCalledWith("Old", "New", "New");
    handlers.delete(new TFile("Notes/Gone.md"));
    expect(store.handleNoteDelete).toHaveBeenCalledWith("Notes/Gone.md");
    handlers.create(new TFile("Notes/Back.md"));
    expect(store.handleNoteCreate).toHaveBeenCalledWith("Notes/Back.md");
    handlers.delete(new TFile("image.png"));
    expect(store.handleNoteDelete).toHaveBeenCalledTimes(1);
  });
});

describe("A7: backupSession", () => {
  it("copies the session file to backups/<file>.<timestamp>.bak.md and returns the path", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("Notes/idea.md", "idea");
    await store.addMessage(s.id, "user", "keep me");
    const path = fileFor(adapter, s.id);
    const bak = await store.backupSession(s.id);
    expect(bak).toMatch(/^_agent\/chats\/backups\/idea__.+\.\d+\.bak\.md$/);
    expect(adapter.folders.has("_agent/chats/backups")).toBe(true);
    expect(adapter.files.get(bak!)).toBe(adapter.files.get(path));
  });

  it("two backups in the same millisecond do not overwrite each other", async () => {
    const { adapter, store } = await setup();
    const s = await store.createSession("n.md", "n");
    vi.spyOn(Date, "now").mockReturnValue(5000);
    const a = await store.backupSession(s.id);
    const b = await store.backupSession(s.id);
    expect(a).not.toBe(b);
    expect(adapter.files.has(a!) && adapter.files.has(b!)).toBe(true);
  });

  it("returns null for an unknown session and when the write fails", async () => {
    const { adapter, store } = await setup();
    expect(await store.backupSession("nope")).toBeNull();
    const s = await store.createSession("n.md", "n");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    adapter.failWrites = true;
    expect(await store.backupSession(s.id)).toBeNull();
  });

  it("a backup is not picked up as a session by a fresh load", async () => {
    const { adapter, plugin, store } = await setup();
    const s = await store.createSession("n.md", "n");
    await store.backupSession(s.id);
    const again = new ChatStore(plugin as never);
    await again.load();
    expect(again.getSessions()).toHaveLength(1);
    expect(adapter.files.size).toBe(2);
  });
});
