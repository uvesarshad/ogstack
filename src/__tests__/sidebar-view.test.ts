import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../providers/provider-interface";

const h = vi.hoisted(() => ({
  calls: [] as LLMRequest[],
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
}));

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  // The shared mock's ItemView builds its containerEl with a recursive helper; use a plain one.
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
    getProvider: vi.fn(() => ({
      stream: (req: LLMRequest) => {
        h.calls.push(req);
        return h.script(req);
      },
    })),
    getProviderFor: vi.fn(() => ({
      stream: (req: LLMRequest) => {
        h.calls.push(req);
        return h.script(req);
      },
    })),
  };
});

import { WorkspaceLeaf } from "obsidian";
import { relativeTime, OgstackSidebarView } from "../sidebar-view";
import { SCRATCH_NOTE_PATH } from "../chat-store";
import type { ChatStore } from "../chat-store";
import { turnRegistryFor } from "../chat/turn-registry";
import { held, installDom, makeSettings, makeStore, makeVault, reply, until, flush, FakeVault } from "./chat/harness";

installDom();

describe("relativeTime", () => {
  const NOW = new Date("2026-05-15T12:00:00Z").getTime();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("returns 'just now' for ts within the last 60 seconds", () => {
    expect(relativeTime(NOW)).toBe("just now");
    expect(relativeTime(NOW - 30_000)).toBe("just now");
    expect(relativeTime(NOW - 59_999)).toBe("just now");
  });

  it("returns minute count for 1m..59m ago", () => {
    expect(relativeTime(NOW - 60_000)).toBe("1m ago");
    expect(relativeTime(NOW - 5 * 60_000)).toBe("5m ago");
    expect(relativeTime(NOW - 59 * 60_000)).toBe("59m ago");
  });

  it("returns hour count for 1h..23h ago", () => {
    expect(relativeTime(NOW - 60 * 60_000)).toBe("1h ago");
    expect(relativeTime(NOW - 5 * 60 * 60_000)).toBe("5h ago");
    expect(relativeTime(NOW - 23 * 60 * 60_000)).toBe("23h ago");
  });

  it("returns day count for 1d..6d ago", () => {
    expect(relativeTime(NOW - 24 * 60 * 60_000)).toBe("1d ago");
    expect(relativeTime(NOW - 3 * 24 * 60 * 60_000)).toBe("3d ago");
    expect(relativeTime(NOW - 6 * 24 * 60 * 60_000)).toBe("6d ago");
  });

  it("returns a locale date string for ts >= 7 days ago", () => {
    const week = NOW - 8 * 24 * 60 * 60_000;
    const out = relativeTime(week);
    // Locale formatting varies — assert it's not one of the relative forms
    expect(out).not.toMatch(/^just now$|^\d+m ago$|^\d+h ago$|^\d+d ago$/);
    // Sanity: contains some digit (date number)
    expect(out).toMatch(/\d/);
  });
});

describe("OgstackSidebarView chat binding (A1, A17, A57)", () => {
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

  function sendInSidebar(text: string): void {
    const input = root.querySelector(".gstack-bar2-input") as HTMLTextAreaElement;
    input.value = text;
    (root.querySelector(".gstack-bar2-send") as HTMLButtonElement).click();
  }

  async function idle(): Promise<void> {
    await until(() => turnRegistryFor(store).activeCount() === 0);
    await flush();
  }

  beforeEach(async () => {
    document.body.replaceChildren();
    h.calls.length = 0;
    h.script = reply("sidebar reply");
    vault = makeVault({ "A.md": "Alpha", "B.md": "Bravo" });
    store = makeStore(vault.app);
    mountView();
    await view.onOpen();
  });

  afterEach(async () => {
    await view?.onClose();
  });

  it("+ opens an unsaved chat; the first message creates it with the scratch constant", async () => {
    vault.setActive(null);
    await view.startNewChat();
    expect(store.getSessions()).toHaveLength(0);
    sendInSidebar("hello");
    await idle();
    const sessions = store.getSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].notePath).toBe(SCRATCH_NOTE_PATH);
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: sessions[0].id });
  });

  it("a session picked from the list receives the send, not the open note's newest chat", async () => {
    const s1 = await store.createSession("A.md", "A");
    await store.addMessage(s1.id, "user", "old");
    await store.addMessage(s1.id, "assistant", "older answer");
    await store.createSession("A.md", "A"); // newer
    vault.setActive("B.md");
    await view.render();
    const item = root.querySelector(`[data-session-id="${s1.id}"]`) as HTMLElement;
    item.click();
    await flush();
    sendInSidebar("follow-up");
    await idle();
    expect(store.getSession(s1.id)!.messages.map((m) => m.content)).toEqual(["old", "older answer", "follow-up", "sidebar reply"]);
  });

  it("going back mid-reply keeps the reply running and saves it", async () => {
    const s = await store.createSession("A.md", "A");
    const gate = held("partial");
    h.script = gate.script;
    await view.openForNote("A.md", "A");
    sendInSidebar("long");
    await until(() => h.calls.length === 1);
    (root.querySelector(".gstack-bar2-toolbar-back") as HTMLButtonElement).click();
    await flush();
    expect(view.getScreen()).toEqual({ name: "sessions" });
    expect(root.textContent).toContain("Writing a reply");
    gate.release();
    await idle();
    expect(store.getSession(s.id)!.messages[1].content).toBe("partial done");
    expect(root.textContent).toContain("partial done");
  });

  it("openSession(id) opens that chat in the view and focuses the input (A44)", async () => {
    const s1 = await store.createSession("A.md", "A");
    await store.addMessage(s1.id, "user", "hi");
    await store.createSession("A.md", "A"); // newer, must not win
    view.openSession(s1.id);
    await flush();
    expect(view.getScreen()).toEqual({ name: "chat", sessionId: s1.id });
    expect(view.getEmbeddedBar()!.getCurrentSessionId()).toBe(s1.id);
    const input = root.querySelector(".gstack-bar2-input") as HTMLTextAreaElement;
    const focus = vi.spyOn(input, "focus");
    await new Promise((r) => setTimeout(r, 80));
    expect(focus).toHaveBeenCalled();
  });

  it("openSession with an unknown id falls back to the list", async () => {
    view.openSession("nope");
    await flush();
    expect(view.getScreen()).toEqual({ name: "sessions" });
  });

  it("embedded chat host gets gstack-embedded and toggles gstack-narrow by width (A42)", async () => {
    let trigger: ((w: number) => void) | null = null;
    class FakeRO {
      constructor(cb: (entries: unknown[]) => void) {
        trigger = (w) => cb([{ contentRect: { width: w } }]);
      }
      observe(): void {}
      disconnect(): void {}
    }
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeRO;
    try {
      await view.openForNote("A.md", "A");
      const host = root.querySelector(".gstack-sidebar-bar-host") as HTMLElement;
      expect(host.classList.contains("gstack-embedded")).toBe(true);
      trigger!(300);
      expect(host.classList.contains("gstack-narrow")).toBe(true);
      trigger!(600);
      expect(host.classList.contains("gstack-narrow")).toBe(false);
    } finally {
      delete (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver;
    }
  });

  it("openForNote with no chat yet opens a draft (no empty file is written)", async () => {
    await view.openForNote("B.md", "B");
    expect(view.getScreen()).toEqual({ name: "draft", notePath: "B.md", noteTitle: "B" });
    expect(store.getSessions()).toHaveLength(0);
  });
});
