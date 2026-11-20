// Parallel chat tabs in the sidebar (audit A24, docs/architecture/decisions.md
// D5). The tab set is plain bookkeeping: an ordered list of session ids (plus
// at most one unsaved draft), which one was used last, and the cap. Tabs hold
// no prompt or skill state: a tab is only a session id, and the embedded chat
// window reads everything else from the stored session.
// AGENT SEE: docs/ui/layout-system.md (tabs), docs/state/app-state.md (view state).

/** Most tabs open at once; opening one more closes the least recently used idle tab. */
export const MAX_TABS = 8;
/** Id of the one unsaved "New chat" tab (a draft becomes a session on its first message). */
export const DRAFT_TAB = "__ogstack_draft__";

/** What the sidebar saves in Obsidian's view state (workspace layout). Session ids only. */
export interface TabsState {
  tabs: string[];
  activeTab: string | null;
}

export class TabSet {
  private ids: string[] = [];
  private used = new Map<string, number>();
  private seq = 0;

  constructor(readonly max = MAX_TABS) {}

  list(): string[] {
    return [...this.ids];
  }

  has(id: string): boolean {
    return this.ids.includes(id);
  }

  get size(): number {
    return this.ids.length;
  }

  /** Mark a tab as just used (it becomes the last one the cap closes). */
  touch(id: string): void {
    if (this.has(id)) this.used.set(id, ++this.seq);
  }

  /**
   * Open `id` (or focus it when already open) and mark it used. When that goes
   * over the cap, the least recently used idle tab other than `id` closes (a
   * running one only when every other tab is running). Returns the closed ids.
   */
  open(id: string, isBusy: (id: string) => boolean = () => false): string[] {
    if (!this.has(id)) this.ids.push(id);
    this.touch(id);
    const closed: string[] = [];
    while (this.ids.length > this.max) {
      const victim = pickVictim(this.ids.filter((x) => x !== id), this.used, isBusy);
      if (!victim) break;
      this.remove(victim);
      closed.push(victim);
    }
    return closed;
  }

  /** Close a tab. Returns the tab that should take its place (right neighbour, else left), or null. */
  close(id: string): string | null {
    const i = this.ids.indexOf(id);
    if (i < 0) return null;
    this.remove(id);
    return this.ids[i] ?? this.ids[i - 1] ?? null;
  }

  /** A draft became a session: swap the id in place, keeping its position. */
  replace(oldId: string, newId: string): void {
    const i = this.ids.indexOf(oldId);
    if (i < 0) {
      this.open(newId);
      return;
    }
    if (this.has(newId)) {
      this.remove(oldId);
      this.touch(newId);
      return;
    }
    this.ids[i] = newId;
    this.used.set(newId, this.used.get(oldId) ?? ++this.seq);
    this.used.delete(oldId);
  }

  /** Drop every tab `keep` rejects. Returns the dropped ids. */
  retain(keep: (id: string) => boolean): string[] {
    const dropped = this.ids.filter((id) => !keep(id));
    for (const id of dropped) this.remove(id);
    return dropped;
  }

  /** Replace the whole set (view state restore). The last id counts as most recently used. */
  restore(ids: string[]): void {
    this.ids = [];
    this.used.clear();
    for (const id of ids) {
      if (this.has(id) || this.ids.length >= this.max) continue;
      this.ids.push(id);
      this.used.set(id, ++this.seq);
    }
  }

  private remove(id: string): void {
    this.ids = this.ids.filter((x) => x !== id);
    this.used.delete(id);
  }
}

/** The tab the cap closes: least recently used among idle candidates, else among all of them. */
export function pickVictim(candidates: string[], used: Map<string, number>, isBusy: (id: string) => boolean): string | null {
  const idle = candidates.filter((id) => !isBusy(id));
  const pool = idle.length > 0 ? idle : candidates;
  let best: string | null = null;
  for (const id of pool) {
    if (best === null || (used.get(id) ?? 0) < (used.get(best) ?? 0)) best = id;
  }
  return best;
}

/** Validate saved view state. Returns null when it holds no tab list (leave the current tabs alone). */
export function parseTabsState(raw: unknown, max = MAX_TABS): TabsState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.tabs)) return null;
  const tabs: string[] = [];
  for (const v of r.tabs as unknown[]) {
    if (typeof v !== "string" || !v || v === DRAFT_TAB || tabs.includes(v)) continue;
    if (tabs.length < max) tabs.push(v);
  }
  const active = typeof r.activeTab === "string" && tabs.includes(r.activeTab) ? r.activeTab : null;
  return { tabs, activeTab: active };
}

// ── Tab strip ─────────────────────────────────────────────────────

export interface TabItem {
  id: string;
  title: string;
  /** Longer text for the tooltip (note name, status). */
  tooltip: string;
  selected: boolean;
  running: boolean;
  unread: boolean;
}

export interface TabStripHandlers {
  activate(id: string): void;
  close(id: string): void;
  newChat(): void;
}

/** Id of the element a tab controls when selected (the embedded chat host). */
export const TAB_PANEL_ID = "gstack-chat-tabpanel";

export function tabDomId(id: string): string {
  return `gstack-chat-tab-${id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

/**
 * Fill `container` with the tab strip: a tablist of tab buttons (roving
 * tabindex; Left/Right/Home/End move focus, Enter/Space open, Delete closes),
 * one labelled close button per tab, and "+" for a new chat.
 */
export function renderTabStrip(container: HTMLElement, items: TabItem[], h: TabStripHandlers): void {
  container.empty();
  const list = container.createDiv({ cls: "gstack-chat-tablist" });
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Open chats");

  const tabs: HTMLButtonElement[] = [];
  const focusable = items.find((i) => i.selected)?.id ?? items[0]?.id;
  for (const item of items) {
    const wrap = list.createDiv({ cls: "gstack-chat-tab" });
    wrap.setAttribute("data-tab-id", item.id);
    wrap.classList.toggle("is-active", item.selected);
    wrap.classList.toggle("is-running", item.running);
    wrap.classList.toggle("is-unread", item.unread && !item.running);

    const tab = wrap.createEl("button", { cls: "gstack-chat-tab-btn" });
    tab.id = tabDomId(item.id);
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(item.selected));
    if (item.selected) tab.setAttribute("aria-controls", TAB_PANEL_ID);
    tab.setAttribute("aria-keyshortcuts", "Delete");
    tab.tabIndex = item.id === focusable ? 0 : -1;
    tab.title = item.tooltip;
    const status = item.running ? ", writing a reply" : item.unread ? ", new reply" : "";
    tab.setAttribute("aria-label", `${item.title}${status}`);
    const dot = tab.createSpan({ cls: "gstack-chat-tab-dot" });
    dot.setAttribute("aria-hidden", "true");
    tab.createSpan({ cls: "gstack-chat-tab-title", text: item.title });
    tab.addEventListener("click", () => h.activate(item.id));
    tabs.push(tab);

    const close = wrap.createEl("button", { cls: "gstack-chat-tab-close", text: "×" });
    // Keyboard users close a tab with Delete on the tab itself; the button is for the pointer.
    close.tabIndex = -1;
    close.title = "Close tab (a running reply keeps going)";
    close.setAttribute("aria-label", `Close tab: ${item.title}`);
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      h.close(item.id);
    });
  }

  list.addEventListener("keydown", (e) => {
    const i = tabs.indexOf(e.target as HTMLButtonElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      h.close(items[i].id);
      return;
    }
    if (next < 0) return;
    e.preventDefault();
    tabs.forEach((t, j) => {
      t.tabIndex = j === next ? 0 : -1;
    });
    tabs[next].focus();
  });

  const add = container.createEl("button", { cls: "gstack-chat-tab-new", text: "+" });
  add.title = "New chat for the active note";
  add.setAttribute("aria-label", "New chat tab");
  add.addEventListener("click", () => h.newChat());
}
