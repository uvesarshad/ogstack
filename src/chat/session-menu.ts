import type { ChatSession } from "../chat-store";

// Chat picker for the floating bar ("Session picker in the floating bar"):
// this note's chats, then recent chats elsewhere, plus "New chat" and
// "Continue in sidebar". Titles come from ChatStore.getDisplayTitle.

export interface SessionMenuEntry {
  id: string;
  title: string;
  meta: string;
  current: boolean;
}

export interface SessionMenuModel {
  noteLabel: string;
  forNote: SessionMenuEntry[];
  recent: SessionMenuEntry[];
}

export interface SessionSource {
  getSessions(): ChatSession[];
  getSessionsForNote(notePath: string): ChatSession[];
  getDisplayTitle(session: ChatSession): string;
}

const MAX_FOR_NOTE = 10;
const MAX_RECENT = 8;

export function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(ts).toLocaleDateString();
}

function entry(store: SessionSource, s: ChatSession, currentId: string | null, now: number, withNote: boolean): SessionMenuEntry {
  const count = s.messages.length;
  const parts = [relativeTime(s.updatedAt ?? s.createdAt, now), `${count} message${count === 1 ? "" : "s"}`];
  if (withNote) parts.unshift(s.noteTitle || "Scratch");
  return { id: s.id, title: store.getDisplayTitle(s), meta: parts.join(" · "), current: s.id === currentId };
}

export function buildSessionMenuModel(
  store: SessionSource,
  binding: { sessionId: string | null; notePath: string; noteTitle: string },
  now = Date.now()
): SessionMenuModel {
  const byRecent = (a: ChatSession, b: ChatSession) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  const forNote = [...store.getSessionsForNote(binding.notePath)].sort(byRecent).slice(0, MAX_FOR_NOTE);
  const seen = new Set(forNote.map((s) => s.id));
  const recent = [...store.getSessions()]
    .filter((s) => !seen.has(s.id) && s.messages.length > 0)
    .sort(byRecent)
    .slice(0, MAX_RECENT);
  return {
    noteLabel: binding.noteTitle || "this note",
    forNote: forNote.map((s) => entry(store, s, binding.sessionId, now, false)),
    recent: recent.map((s) => entry(store, s, binding.sessionId, now, true)),
  };
}

export interface SessionMenuHandlers {
  onPick: (sessionId: string) => void;
  onNew: () => void;
  onPromote?: () => void;
}

/** Fills `menu` (role=menu). Arrow keys move between items; the caller handles Escape/close. */
export function renderSessionMenu(menu: HTMLElement, model: SessionMenuModel, h: SessionMenuHandlers): HTMLButtonElement[] {
  menu.empty();
  const items: HTMLButtonElement[] = [];
  const add = (parent: HTMLElement, text: string, cls: string, onClick: () => void, meta?: string, current = false) => {
    const b = parent.createEl("button", { cls: `gstack-bar2-session-item ${cls}` }) as HTMLButtonElement;
    b.setAttribute("role", "menuitem");
    b.tabIndex = -1;
    b.createSpan({ cls: "gstack-bar2-session-title", text });
    if (meta) b.createSpan({ cls: "gstack-bar2-session-meta", text: meta });
    if (current) {
      b.classList.add("is-current");
      b.setAttribute("aria-current", "true");
    }
    b.addEventListener("click", onClick);
    items.push(b);
    return b;
  };
  const section = (label: string) => {
    const g = menu.createDiv({ cls: "gstack-bar2-session-group" });
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", label);
    g.createDiv({ cls: "gstack-bar2-session-heading", text: label });
    return g;
  };

  add(menu, "＋ New chat", "gstack-bar2-session-new", h.onNew);
  if (h.onPromote) add(menu, "Continue this chat in the sidebar", "gstack-bar2-session-promote", h.onPromote);
  const noteGroup = section(`Chats for ${model.noteLabel}`);
  if (model.forNote.length === 0) noteGroup.createDiv({ cls: "gstack-bar2-session-empty", text: "No saved chats for this note yet." });
  for (const e of model.forNote) add(noteGroup, e.title, "", () => h.onPick(e.id), e.meta, e.current);
  if (model.recent.length > 0) {
    const g = section("Recent chats");
    for (const e of model.recent) add(g, e.title, "", () => h.onPick(e.id), e.meta, e.current);
  }

  menu.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const i = items.indexOf(activeDocument.activeElement as HTMLButtonElement);
    let next = 0;
    if (e.key === "ArrowDown") next = i < 0 ? 0 : (i + 1) % items.length;
    else if (e.key === "ArrowUp") next = i <= 0 ? items.length - 1 : i - 1;
    else if (e.key === "End") next = items.length - 1;
    items[next]?.focus();
  });
  return items;
}
