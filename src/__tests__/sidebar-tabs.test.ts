// Parallel chat tabs in the sidebar (A24): open/switch/close/restore/cap, the
// running and unread indicators, history and forks opening in tabs, and the
// tablist keyboard basics.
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
import { DRAFT_TAB, MAX_TABS, TabSet, parseTabsState, pickVictim } from "../sidebar/tabs";
import type { ChatSession, ChatStore } from "../chat-store";
import { turnRegistryFor } from "../chat/turn-registry";
import { held, installDom, makeSettings, makeStore, makeVault, reply, until, flush, FakeVault } from "./chat/harness";

installDom();

describe("TabSet (pure)", () => {
  it("opens without duplicates, closes to the right neighbour (else left) and swaps a draft in place", () => {
    const t = new TabSet();
    t.open("a");
    t.open("b");
    t.open("c");
    t.open("a");
    expect(t.list()).toEqual(["a", "b", "c"]);
    expect(t.close("b")).toBe("c");
    expect(t.close("c")).toBe("a");
    expect(t.close("a")).toBeNull();
    t.open("x");
    t.open(DRAFT_TAB);
    t.open("y");
    t.replace(DRAFT_TAB, "new");
    expect(t.list()).toEqual(["x", "new", "y"]);
  });

  it(`caps at ${MAX_TABS}: the least recently used idle tab closes, a running one only when all others run`, () => {
    const t = new TabSet(3);
    t.open("a");
    t.open("b");
    t.open("c");
    t.touch("a"); // b is now the least recently used
    expect(t.open("d")).toEqual(["b"]);
    expect(t.list()).toEqual(["a", "c", "d"]);
    expect(t.open("e", (id) => id === "c")).toEqual(["a"]); // c is running, so a (next oldest) goes
    expect(t.open("f", () => true)).toEqual(["c"]); // everyone runs: plain LRU
    expect(pickVictim([], new Map(), () => false)).toBeNull();
  });

  it("parseTabsState keeps valid, unique session ids (capped) and an active tab that is among them", () => {
    expect(parseTabsState(null)).toBeNull();
    expect(parseTabsState({})).toBeNull();
    expect(parseTabsState({ tabs: "a" })).toBeNull();
    expect(parseTabsState({ tabs: ["a", "a", 3, "", DRAFT_TAB, "b"], activeTab: "b" })).toEqual({ tabs: ["a", "b"], activeTab: "b" });
    expect(parseTabsState({ tabs: ["a"], activeTab: "zzz" })).toEqual({ tabs: ["a"], activeTab: null });
    const many = Array.from({ length: 12 }, (_, i) => `s${i}`);
    expect(parseTabsState({ tabs: many })!.tabs).toHaveLength(MAX_TABS);
  });
});

describe("sidebar tabs (A24)", () => {
  let vault: FakeVault;
  let store: ChatStore;
  let view: OgstackSidebarView;
  let root: HTMLElement;
  let saveLayout: ReturnType<typeof vi.fn>;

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

  const tabOf = (id: string) => root.querySelector(`.gstack-chat-tab[data-tab-id="${id}"]`) as HTMLElement;
  const tabBtn = (id: string) => tabOf(id).querySelector(".gstack-chat-tab-btn") as HTMLButtonElement;
  const tabButtons = () => Array.from(root.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
  const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

  function sendInSidebar(text: string): void {
    const input = root.querySelector(".gstack-bar2-input") as HTMLTextAreaElement;
    input.value = text;
    (root.querySelector(".gstack-bar2-send") as HTMLButtonElement).click();
  }

  async function chat(note: string, ...contents: string[]): Promise<ChatSession> {
    const s = await store.createSession(note, note.replace(/\.md$/, ""));
    for (let i = 0; i < contents.length; i++) await store.addMessage(s.id, i % 2 === 0 ? "user" : "assistant", contents[i]);
    return store.getSession(s.id)!;
  }

  async function open(id: string): Promise<void> {
    view.openSession(id);
    await flush();
  }

  beforeEach(async () => {
    document.body.replaceChildren();
    h.script = reply("ok");
    vault = makeVault({ "A.md": "Alpha", "B.md": "Bravo", "C.md": "Charlie" });
    saveLayout = vi.fn();
    (vault.app.workspace as unknown as { requestSaveLayout: () => void }).requestSaveLayout = saveLayout;
    store = makeStore(vault.app);
    mountView();
    await view.onOpen();
  });

  afterEach(async () => {
    await view?.onClose();
  });

  it("chats opened from the history open in tabs; opening one again focuses its tab; tabs switch the embedded chat", async () => {
    const a = await chat("A.md", "alpha question");
    const b = await chat("B.md", "bravo question");
    await view.render();
    (root.querySelector(`[data-session-id="${a.id}"]`) as HTMLElement).click();
    await flush();
    (root.querySelector(".gstack-bar2-toolbar-back") as HTMLButtonElement).click();
    await flush();
    (root.querySelector(`[data-session-id="${b.id}"]`) as HTMLElement).click();
    await flush();
    expect(view.getOpenTabs()).toEqual([a.id, b.id]);
    expect(tabBtn(b.id).getAttribute("aria-selected")).toBe("true");
    expect(tabBtn(a.id).getAttribute("aria-selected")).toBe("false");
    expect(tabBtn(a.id).textContent).toContain("alpha question");

    tabBtn(a.id).click();
    await flush();
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: a.id });
    expect(view.getEmbeddedBar()!.getCurrentSessionId()).toBe(a.id);
    const panel = root.querySelector('[role="tabpanel"]') as HTMLElement;
    expect(panel.getAttribute("aria-labelledby")).toBe(tabBtn(a.id).id);

    await open(b.id);
    expect(view.getOpenTabs()).toEqual([a.id, b.id]); // no duplicate
    expect(saveLayout).toHaveBeenCalled();
  });

  it("a reply keeps running in a background tab, which shows a running dot and then an unread dot", async () => {
    const a = await store.createSession("A.md", "A");
    const b = await chat("B.md", "bravo question");
    const gate = held("partial");
    h.script = gate.script;
    await open(a.id);
    sendInSidebar("long task");
    await until(() => turnRegistryFor(store).isBusy(a.id));
    await open(b.id);
    expect(view.getEmbeddedBar()!.getCurrentSessionId()).toBe(b.id);
    expect(tabOf(a.id).classList.contains("is-running")).toBe(true);
    expect(tabBtn(a.id).getAttribute("aria-label")).toContain("writing a reply");

    gate.release();
    await until(() => !turnRegistryFor(store).isBusy(a.id));
    await flush();
    expect(store.getSession(a.id)!.messages.map((m) => m.content)).toEqual(["long task", "partial done"]);
    expect(tabOf(a.id).classList.contains("is-running")).toBe(false);
    expect(tabOf(a.id).classList.contains("is-unread")).toBe(true);
    expect(tabBtn(a.id).getAttribute("aria-label")).toContain("new reply");

    tabBtn(a.id).click();
    await flush();
    expect(tabOf(a.id).classList.contains("is-unread")).toBe(false);
  });

  it("closing the tab on screen shows its neighbour, the last one shows the list, and a running reply is not stopped", async () => {
    const a = await chat("A.md", "one");
    const b = await chat("B.md", "two");
    await open(a.id);
    await open(b.id);
    const job = turnRegistryFor(store).begin(b.id, "x")!;
    (tabOf(b.id).querySelector(".gstack-chat-tab-close") as HTMLButtonElement).click();
    await flush();
    expect(view.getOpenTabs()).toEqual([a.id]);
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: a.id });
    expect(job.signal.aborted).toBe(false);
    turnRegistryFor(store).end(job);

    (tabOf(a.id).querySelector(".gstack-chat-tab-close") as HTMLButtonElement).click();
    await flush();
    expect(view.getOpenTabs()).toEqual([]);
    expect(view.getScreen()).toEqual({ name: "sessions" });
    expect(root.querySelector(".gstack-chat-tabs")!.classList.contains("gstack-hidden")).toBe(true);
  });

  it(`caps at ${MAX_TABS} tabs: the oldest idle tab closes`, async () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_TABS + 1; i++) ids.push((await chat("A.md", `q${i}`)).id);
    for (const id of ids.slice(0, MAX_TABS)) await open(id);
    const job = turnRegistryFor(store).begin(ids[0], "x")!; // the oldest is running: skip it
    await open(ids[MAX_TABS]);
    expect(view.getOpenTabs()).toHaveLength(MAX_TABS);
    expect(view.getOpenTabs()).toContain(ids[0]);
    expect(view.getOpenTabs()).not.toContain(ids[1]);
    turnRegistryFor(store).end(job);
  });

  it("restores open tabs and the active one from the view state, dropping chats that no longer exist", async () => {
    const a = await chat("A.md", "one");
    const b = await chat("B.md", "two");
    await view.setState({ tabs: [a.id, "gone", b.id, 5], activeTab: b.id });
    await flush();
    expect(view.getOpenTabs()).toEqual([a.id, b.id]);
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: b.id });
    expect(view.getState()).toEqual({ tabs: [a.id, b.id], activeTab: b.id });

    await view.setState({}); // no tab list: leave the tabs alone
    expect(view.getOpenTabs()).toEqual([a.id, b.id]);
  });

  it("restored tabs wait for the chat history to load", async () => {
    const a = await chat("A.md", "one");
    const spy = vi.spyOn(store, "getSessions").mockReturnValue([]);
    await view.setState({ tabs: [a.id], activeTab: a.id });
    expect(view.getScreen()).toEqual({ name: "sessions" });
    expect(view.getState()).toEqual({ tabs: [a.id], activeTab: a.id });
    spy.mockRestore();
    view.refreshFromStore();
    await flush();
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: a.id });
  });

  it("New chat opens one draft tab that becomes the chat's tab on the first message; drafts are never saved in the view state", async () => {
    const a = await chat("A.md", "one");
    await open(a.id);
    vault.setActive("B.md");
    const newBtn = Array.from(root.querySelectorAll(".gstack-bar2-toolbar-btn")).find((b) => b.getAttribute("aria-label") === "New chat") as HTMLButtonElement;
    newBtn.click();
    await flush();
    expect(view.getScreen()).toEqual({ name: "draft", notePath: "B.md", noteTitle: "B" });
    expect(view.getOpenTabs()).toEqual([a.id, DRAFT_TAB]);
    expect(view.getState()).toEqual({ tabs: [a.id], activeTab: null });
    (root.querySelector(".gstack-chat-tab-new") as HTMLButtonElement).click(); // a second "+" reuses the draft tab
    await flush();
    expect(view.getOpenTabs()).toEqual([a.id, DRAFT_TAB]);

    sendInSidebar("hello");
    await until(() => store.getSessions().length === 2 && turnRegistryFor(store).activeCount() === 0);
    await flush();
    const created = store.getSessions().find((s) => s.id !== a.id)!;
    expect(view.getOpenTabs()).toEqual([a.id, created.id]);
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: created.id });
  });

  it("Fork from here opens the fork in a new tab", async () => {
    const a = await chat("A.md", "q1", "a1", "q2", "a2");
    await open(a.id);
    const forks = Array.from(root.querySelectorAll(".gstack-bar2-fork-btn")) as HTMLButtonElement[];
    expect(forks).toHaveLength(4);
    forks[1].click();
    await until(() => store.getSessions().length === 2);
    await flush();
    const fork = store.getSessions().find((s) => s.id !== a.id)!;
    expect(fork.messages.map((m) => m.content)).toEqual(["q1", "a1"]);
    expect(fork.title).toBe("q1 (fork)");
    expect(view.getOpenTabs()).toEqual([a.id, fork.id]);
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: fork.id });
  });

  it("keyboard: a labelled tablist with roving focus; arrows, Home and End move; Delete closes the focused tab", async () => {
    const a = await chat("A.md", "one");
    const b = await chat("B.md", "two");
    const c = await chat("C.md", "three");
    await open(a.id);
    await open(b.id);
    await open(c.id);
    const list = root.querySelector('[role="tablist"]') as HTMLElement;
    expect(list.getAttribute("aria-label")).toBe("Open chats");
    let tabs = tabButtons();
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "false", "true"]);
    expect(tabs.map((t) => t.tabIndex)).toEqual([-1, -1, 0]);
    for (const close of Array.from(root.querySelectorAll(".gstack-chat-tab-close"))) {
      expect(close.getAttribute("aria-label")).toMatch(/^Close tab: /);
    }

    tabs[2].focus();
    key(tabs[2], "ArrowRight");
    expect(document.activeElement).toBe(tabs[0]);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    key(tabs[0], "End");
    expect(document.activeElement).toBe(tabs[2]);
    key(tabs[2], "Home");
    expect(document.activeElement).toBe(tabs[0]);
    key(tabs[0], "ArrowLeft");
    expect(document.activeElement).toBe(tabs[2]);

    tabs[0].focus();
    key(tabs[0], "Delete");
    await flush();
    expect(view.getOpenTabs()).toEqual([b.id, c.id]);
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: c.id });
    tabs = tabButtons();
    expect(document.activeElement).toBe(tabs[0]); // focus moved to the neighbour
  });

  it("deleting a chat from the history closes its tab", async () => {
    const a = await chat("A.md", "one");
    await open(a.id);
    (root.querySelector(".gstack-bar2-toolbar-back") as HTMLButtonElement).click();
    await flush();
    (root.querySelector(`[data-session-id="${a.id}"] .gstack-session-del`) as HTMLButtonElement).click();
    await flush();
    expect(view.getOpenTabs()).toEqual([]);
  });
});
