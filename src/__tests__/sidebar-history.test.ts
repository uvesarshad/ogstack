import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../providers/provider-interface";

const h = vi.hoisted(() => ({
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
}));

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  class ItemView {
    containerEl: HTMLElement = document.createElement("div");
    app: unknown;
    constructor(public leaf: unknown) {}
    register(): void {}
    registerEvent(): void {}
  }
  return { ...actual, setIcon: vi.fn(), ItemView };
});

vi.mock("../providers/provider-interface", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getProvider: vi.fn(() => ({ stream: (req: LLMRequest) => h.script(req) })),
    getProviderFor: vi.fn(() => ({ stream: (req: LLMRequest) => h.script(req) })),
  };
});

import { WorkspaceLeaf } from "obsidian";
import { OgstackSidebarView } from "../sidebar-view";
import { groupSessions } from "../sidebar/session-list";
import { SCRATCH_NOTE_PATH, TRASH_TTL_MS } from "../chat-store";
import type { ChatStore } from "../chat-store";
import { turnRegistryFor } from "../chat/turn-registry";
import { held, installDom, makeSettings, makeStore, makeVault, reply, until, flush, FakeVault } from "./chat/harness";

installDom();

describe("sidebar chat history (A45, A18, A87)", () => {
  let vault: FakeVault;
  let store: ChatStore;
  let view: OgstackSidebarView;
  let root: HTMLElement;

  function mountView(): void {
    const plugin = {
      app: vault.app,
      settings: makeSettings(),
      chatStore: store,
      getSkills: () => new Map(),
      saveSettings: vi.fn(async () => undefined),
      setActivity: vi.fn(),
    };
    view = new OgstackSidebarView(new WorkspaceLeaf() as never, plugin as never);
    const container = document.createElement("div");
    container.append(document.createElement("div"), document.createElement("div"));
    document.body.appendChild(container);
    (view as unknown as { containerEl: HTMLElement }).containerEl = container;
    root = container.children[1] as HTMLElement;
  }

  const rows = () => Array.from(root.querySelectorAll(".gstack-session-item")) as HTMLElement[];
  const rowTitles = () => rows().map((r) => r.querySelector(".gstack-session-title, .gstack-session-rename-input")!.textContent || (r.querySelector(".gstack-session-rename-input") as HTMLInputElement)?.value);
  const rowOf = (id: string) => root.querySelector(`[data-session-id="${id}"]`) as HTMLElement;
  const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

  beforeEach(async () => {
    document.body.replaceChildren();
    h.script = reply("ok");
    vault = makeVault({ "A.md": "Alpha", "B.md": "Bravo" });
    store = makeStore(vault.app);
    mountView();
  });

  afterEach(async () => {
    await view?.onClose();
    vi.useRealTimers();
  });

  it("shows an auto title, a markup-free preview and a timestamp per row", async () => {
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "## Plan the **launch** of [[Alpha]]");
    await store.addMessage(s.id, "assistant", "Sure.\n<ASK>pick one</ASK>");
    await view.onOpen();
    const row = rowOf(s.id);
    expect(row.getAttribute("role")).toBe("listitem");
    expect(row.querySelector(".gstack-session-title")!.textContent).toBe("Plan the launch of Alpha");
    const preview = row.querySelector(".gstack-session-preview")!.textContent!;
    expect(preview).not.toMatch(/[<>*#\[\]]/);
    expect(preview).toContain("Sure.");
    expect(row.querySelector(".gstack-session-time")!.textContent).toBe("just now");
    expect(root.querySelector(".gstack-session-list")!.getAttribute("role")).toBe("list");
  });

  it("groups by note with pinned chats first, and groups collapse", async () => {
    const a1 = await store.createSession("A.md", "A");
    const b1 = await store.createSession("B.md", "B");
    const a2 = await store.createSession("A.md", "A");
    await store.togglePin(b1.id);
    const groups = groupSessions(store.getSessions());
    expect(groups.map((g) => g.label)).toEqual(["Pinned", "A"]);
    await view.onOpen();
    const heads = Array.from(root.querySelectorAll(".gstack-session-group-head")) as HTMLElement[];
    expect(heads.map((x) => x.querySelector(".gstack-session-group-label")!.textContent)).toEqual(["Pinned", "A"]);
    expect(rows().map((r) => r.getAttribute("data-session-id"))[0]).toBe(b1.id);
    heads[1].click();
    expect(rowOf(a1.id)).toBeNull();
    expect(rowOf(a2.id)).toBeNull();
    expect((root.querySelectorAll(".gstack-session-group-head")[1] as HTMLElement).getAttribute("aria-expanded")).toBe("false");
    (root.querySelectorAll(".gstack-session-group-head")[1] as HTMLElement).click();
    expect(rowOf(a1.id)).not.toBeNull();
  });

  it("the pin button toggles and persists", async () => {
    const s = await store.createSession("A.md", "A");
    await view.onOpen();
    (rowOf(s.id).querySelector(".gstack-session-pin") as HTMLElement).click();
    await flush();
    expect(store.getSession(s.id)!.pinned).toBe(true);
    const pin = rowOf(s.id).querySelector(".gstack-session-pin") as HTMLElement;
    expect(pin.getAttribute("aria-pressed")).toBe("true");
  });

  it("search filters after a debounce and Escape clears it", async () => {
    const a = await store.createSession("A.md", "A");
    await store.addMessage(a.id, "user", "about zebras");
    const b = await store.createSession("B.md", "B");
    await store.addMessage(b.id, "user", "about llamas");
    await view.onOpen();
    vi.useFakeTimers();
    const box = root.querySelector(".gstack-session-search-input") as HTMLInputElement;
    box.value = "zebra";
    box.dispatchEvent(new Event("input"));
    expect(rows()).toHaveLength(2); // not yet
    vi.advanceTimersByTime(200);
    expect(rows().map((r) => r.getAttribute("data-session-id"))).toEqual([a.id]);
    // the search box itself survives the re-render
    expect(root.querySelector(".gstack-session-search-input")).toBe(box);
    box.value = "nothing-matches";
    box.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(200);
    expect(root.querySelector(".gstack-session-nomatch")!.textContent).toContain("nothing-matches");
    key(box, "Escape");
    expect(box.value).toBe("");
    expect(rows()).toHaveLength(2);
  });

  it("inline rename: F2 opens it, Enter saves the title, Escape cancels", async () => {
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "first question");
    await view.onOpen();
    key(rowOf(s.id), "F2");
    let input = rowOf(s.id).querySelector(".gstack-session-rename-input") as HTMLInputElement;
    expect(input.value).toBe("first question");
    input.value = "  My plan  ";
    key(input, "Enter");
    await flush();
    expect(store.getSession(s.id)!.title).toBe("My plan");
    expect(rowTitles()).toEqual(["My plan"]);

    key(rowOf(s.id), "F2");
    input = rowOf(s.id).querySelector(".gstack-session-rename-input") as HTMLInputElement;
    input.value = "discarded";
    key(input, "Escape");
    await flush();
    expect(store.getSession(s.id)!.title).toBe("My plan");
    expect(rowTitles()).toEqual(["My plan"]);
  });

  it("a store change while renaming does not wipe the edit box, and applies afterwards", async () => {
    const s = await store.createSession("A.md", "A");
    const other = await store.createSession("B.md", "B");
    await view.onOpen();
    key(rowOf(s.id), "F2");
    const input = rowOf(s.id).querySelector(".gstack-session-rename-input") as HTMLInputElement;
    await store.togglePin(other.id); // notifies the list
    expect(rowOf(s.id).querySelector(".gstack-session-rename-input")).toBe(input);
    key(input, "Escape");
    await flush();
    expect(rowOf(other.id).classList.contains("is-pinned")).toBe(true);
  });

  it("Delete trashes without a native confirm, shows an Undo toast, and Undo restores the chat", async () => {
    const confirmSpy = vi.fn(() => true);
    (globalThis as unknown as { confirm: unknown }).confirm = confirmSpy;
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "keep me");
    await view.onOpen();
    key(rowOf(s.id), "Delete");
    await flush();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(store.getSession(s.id)).toBeUndefined();
    expect(rowOf(s.id)).toBeNull();
    const toast = root.querySelector(".gstack-toast")!;
    expect(toast.textContent).toContain("keep me");
    (toast.querySelector(".gstack-toast-btn") as HTMLElement).click();
    await flush();
    expect(store.getSession(s.id)!.messages[0].content).toBe("keep me");
    expect(rowOf(s.id)).not.toBeNull();
    expect(root.querySelector(".gstack-toast")).toBeNull();
  });

  it("the undo toast goes away by itself before the trash entry expires", async () => {
    const s = await store.createSession("A.md", "A");
    await view.onOpen();
    vi.useFakeTimers();
    (rowOf(s.id).querySelector(".gstack-session-del") as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(5);
    expect(root.querySelector(".gstack-toast")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(TRASH_TTL_MS);
    expect(root.querySelector(".gstack-toast")).toBeNull();
  });

  it("keyboard: Enter opens, arrows move focus", async () => {
    const a = await store.createSession("A.md", "A");
    const b = await store.createSession("B.md", "B");
    await view.onOpen();
    const [first, second] = rows();
    first.focus();
    key(first, "ArrowDown");
    expect(document.activeElement).toBe(second);
    key(second, "Enter");
    await flush();
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: second.getAttribute("data-session-id") });
    expect([a.id, b.id]).toContain((view.getScreen() as { sessionId: string }).sessionId);
  });

  it("buttons are labelled", async () => {
    const s = await store.createSession("A.md", "A");
    await view.onOpen();
    const row = rowOf(s.id);
    for (const cls of [".gstack-session-pin", ".gstack-session-rename", ".gstack-session-del"]) {
      expect(row.querySelector(cls)!.getAttribute("aria-label")).toBeTruthy();
    }
    expect(root.querySelector(".gstack-export-btn")!.getAttribute("aria-label")).toBe("Export all chats");
  });

  it("orphan banner: cleanup needs a confirm step and is never automatic", async () => {
    const a = await store.createSession("A.md", "A");
    const b = await store.createSession("B.md", "B");
    await store.handleNoteDelete("A.md");
    await view.onOpen();
    expect(store.getSessions()).toHaveLength(2);
    const banner = root.querySelector(".gstack-orphan-banner")!;
    expect(banner.textContent).toContain("1 chat belongs");
    expect(rowOf(a.id).closest(".gstack-session-group")!.getAttribute("aria-label")).toContain("note deleted");
    (banner.querySelector(".gstack-orphan-btn") as HTMLElement).click();
    // now the confirm step; nothing deleted yet
    expect(store.getSessions()).toHaveLength(2);
    expect(root.querySelector(".gstack-orphan-confirm")!.textContent).toContain("cannot be undone");
    // "Keep them" backs out
    (root.querySelectorAll(".gstack-orphan-btn")[1] as HTMLElement).click();
    expect(root.querySelector(".gstack-orphan-confirm")).toBeNull();
    expect(store.getSessions()).toHaveLength(2);
    (root.querySelector(".gstack-orphan-btn") as HTMLElement).click();
    (root.querySelector(".gstack-orphan-btn.mod-warning") as HTMLElement).click();
    await flush();
    expect(store.getSessions().map((s) => s.id)).toEqual([b.id]);
    expect(root.querySelector(".gstack-orphan-banner")).toBeNull();
  });

  it("no banner when no chat is orphaned", async () => {
    await store.createSession("A.md", "A");
    await view.onOpen();
    expect(root.querySelector(".gstack-orphan-banner")).toBeNull();
  });

  it("Export all chats writes a note under _agent/ (and picks a free name)", async () => {
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "export me");
    await view.onOpen();
    const create = vault.app.vault.create as unknown as ReturnType<typeof vi.fn>;
    (root.querySelector(".gstack-export-btn") as HTMLElement).click();
    await flush();
    expect(create).toHaveBeenCalledTimes(1);
    const [path, text] = create.mock.calls[0] as [string, string];
    expect(path).toMatch(/^_agent\/chats-export-\d{4}-\d{2}-\d{2}\.md$/);
    expect(text).toContain("export me");

    const exists = vault.app.vault.adapter.exists as unknown as ReturnType<typeof vi.fn>;
    exists.mockImplementation(async (p: string) => p === path || p === "_agent");
    const second = await view.exportAllChats();
    expect(second).toMatch(/-2\.md$/);
  });

  it("export falls back to the clipboard when the vault write fails", async () => {
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "clip me");
    await view.onOpen();
    (vault.app.vault.create as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("nope"));
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await view.exportAllChats()).toBeNull();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("clip me"));
  });

  it("marks a row 'replying…' while a turn is live, and leaving the chat does not abort it (A17)", async () => {
    const s = await store.createSession("A.md", "A");
    const gate = held("partial");
    h.script = gate.script;
    await view.onOpen();
    await view.openForNote("A.md", "A");
    const input = root.querySelector(".gstack-bar2-input") as HTMLTextAreaElement;
    input.value = "long";
    (root.querySelector(".gstack-bar2-send") as HTMLButtonElement).click();
    await until(() => turnRegistryFor(store).isBusy(s.id));
    (root.querySelector(".gstack-bar2-toolbar-back") as HTMLButtonElement).click();
    await flush();
    expect(rowOf(s.id).querySelector(".gstack-session-live")!.textContent).toBe("replying…");
    const job = turnRegistryFor(store).get(s.id)!;
    // closing the whole view (teardown) must not abort the turn either
    await view.onClose();
    expect(job.signal.aborted).toBe(false);
    gate.release();
    await until(() => turnRegistryFor(store).activeCount() === 0);
    await flush();
    expect(store.getSession(s.id)!.messages[1].content).toBe("partial done");
  });

  it("deleting a chat that is replying stops that reply first", async () => {
    const s = await store.createSession("A.md", "A");
    const job = turnRegistryFor(store).begin(s.id, "x")!;
    await view.onOpen();
    (rowOf(s.id).querySelector(".gstack-session-del") as HTMLElement).click();
    await flush();
    expect(job.signal.aborted).toBe(true);
    turnRegistryFor(store).end(job);
  });

  it("scratch chats are grouped under 'No note'", async () => {
    await store.createSession(SCRATCH_NOTE_PATH, "Scratch");
    await view.onOpen();
    expect(root.querySelector(".gstack-session-group-label")!.textContent).toBe("No note");
  });
});
