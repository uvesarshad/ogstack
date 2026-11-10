import { setIcon } from "obsidian";
import { ChatSession, ChatStore, SCRATCH_NOTE_PATH } from "../chat-store";

// Chat history list for the sidebar (A45): pinned chats on top, the rest
// grouped by note, each row with an editable title, a plain-text preview, a
// pin toggle and a delete that can be undone. Rendering is a plain function of
// the store plus a few callbacks, so the view only owns state and wiring.

export const PINNED_GROUP_KEY = "__pinned__";

export interface SessionGroup {
  key: string;
  label: string;
  sessions: ChatSession[];
}

export function groupLabel(session: ChatSession): string {
  if (session.notePath === SCRATCH_NOTE_PATH) return "No note";
  const base = session.noteTitle || session.notePath.split("/").pop()?.replace(/\.md$/, "") || "Untitled";
  return session.orphaned ? `${base} (note deleted)` : base;
}

// Pinned chats first (one group), then one group per note, newest activity first.
export function groupSessions(sessions: ChatSession[]): SessionGroup[] {
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const groups: SessionGroup[] = [];
  const pinned = sorted.filter((s) => s.pinned);
  if (pinned.length) groups.push({ key: PINNED_GROUP_KEY, label: "Pinned", sessions: pinned });
  const byNote = new Map<string, SessionGroup>();
  for (const s of sorted) {
    if (s.pinned) continue;
    let g = byNote.get(s.notePath);
    if (!g) {
      g = { key: `note:${s.notePath}`, label: groupLabel(s), sessions: [] };
      byNote.set(s.notePath, g);
      groups.push(g);
    }
    g.sessions.push(s);
  }
  return groups;
}

export interface SessionListHost {
  store: ChatStore;
  isLive(sessionId: string): boolean;
  isCollapsed(groupKey: string): boolean;
  toggleCollapsed(groupKey: string): void;
  open(sessionId: string): void;
  trash(sessionId: string): void;
  togglePin(sessionId: string): void;
  rename(sessionId: string, title: string): Promise<void>;
  /** Called when an inline rename starts (true) and ends (false) so the view can hold off re-rendering. */
  editing(active: boolean): void;
}

export function renderSessionList(
  container: HTMLElement,
  sessions: ChatSession[],
  host: SessionListHost,
  relativeTime: (ts: number) => string,
): void {
  for (const group of groupSessions(sessions)) {
    const collapsed = host.isCollapsed(group.key);
    const section = container.createDiv({ cls: "gstack-session-group" });
    section.setAttribute("role", "group");
    section.setAttribute("aria-label", group.label);

    const head = section.createEl("button", { cls: "gstack-session-group-head" });
    head.setAttribute("aria-expanded", String(!collapsed));
    head.createEl("span", { text: collapsed ? "▸" : "▾", cls: "gstack-session-group-chevron" });
    head.createEl("span", { text: group.label, cls: "gstack-session-group-label" });
    head.createEl("span", { text: String(group.sessions.length), cls: "gstack-session-group-count" });
    head.addEventListener("click", () => host.toggleCollapsed(group.key));

    if (collapsed) continue;
    const list = section.createDiv({ cls: "gstack-session-list" });
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", group.label);
    for (const s of group.sessions) renderRow(list, s, host, relativeTime);
  }
}

function renderRow(
  list: HTMLElement,
  session: ChatSession,
  host: SessionListHost,
  relativeTime: (ts: number) => string,
): void {
  const { store } = host;
  const title = store.getDisplayTitle(session);
  const live = host.isLive(session.id);

  const item = list.createDiv({ cls: "gstack-session-item" + (session.pinned ? " is-pinned" : "") });
  item.setAttribute("data-session-id", session.id);
  item.setAttribute("role", "listitem");
  item.setAttribute("tabindex", "0");
  item.setAttribute("aria-label", `Open chat: ${title}${live ? " (replying)" : ""}`);

  const info = item.createDiv({ cls: "gstack-session-info" });
  const titleRow = info.createDiv({ cls: "gstack-session-title-row" });
  const titleEl = titleRow.createEl("div", { text: title, cls: "gstack-session-title" });
  if (live) titleRow.createEl("span", { text: "replying…", cls: "gstack-session-live" });

  const last = session.messages[session.messages.length - 1];
  const preview = live
    ? "Writing a reply…"
    : last && last.status === "error"
      ? `✕ ${last.errorText || "The reply failed"}`
      : store.previewOf(session, 72) || "No messages yet";
  info.createEl("div", { text: preview, cls: "gstack-session-preview" });

  const meta = item.createDiv({ cls: "gstack-session-meta" });
  const timeEl = meta.createEl("span", { text: relativeTime(session.updatedAt), cls: "gstack-session-time" });
  timeEl.title = new Date(session.updatedAt).toLocaleString();
  const actions = meta.createDiv({ cls: "gstack-session-actions" });

  const pin = actions.createEl("button", { cls: "gstack-session-pin" + (session.pinned ? " is-active" : "") });
  setIcon(pin, "pin");
  pin.title = session.pinned ? "Unpin chat" : "Pin chat";
  pin.setAttribute("aria-label", `${session.pinned ? "Unpin" : "Pin"} chat: ${title}`);
  pin.setAttribute("aria-pressed", String(!!session.pinned));
  pin.addEventListener("click", (e) => {
    e.stopPropagation();
    host.togglePin(session.id);
  });

  const renameBtn = actions.createEl("button", { cls: "gstack-session-rename" });
  setIcon(renameBtn, "pencil");
  renameBtn.title = "Rename chat (F2)";
  renameBtn.setAttribute("aria-label", `Rename chat: ${title}`);

  const del = actions.createEl("button", { cls: "gstack-session-del" });
  setIcon(del, "trash-2");
  del.title = "Delete chat (Delete)";
  del.setAttribute("aria-label", `Delete chat: ${title}`);
  del.addEventListener("click", (e) => {
    e.stopPropagation();
    host.trash(session.id);
  });

  const startRename = () => {
    if (item.querySelector(".gstack-session-rename-input")) return;
    host.editing(true);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "gstack-session-rename-input";
    input.value = title;
    input.setAttribute("aria-label", "Chat title");
    titleEl.replaceWith(input);
    input.focus();
    input.select();
    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      host.editing(false);
      const next = input.value.trim();
      if (commit && next !== title) void host.rename(session.id, next);
      else {
        input.replaceWith(titleEl);
        item.focus();
      }
    };
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
  };
  renameBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    startRename();
  });
  titleEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startRename();
  });

  item.addEventListener("click", () => host.open(session.id));
  item.addEventListener("keydown", (e) => {
    if (e.target !== item) return; // keys inside the rename box or on a button are theirs
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      host.open(session.id);
    } else if (e.key === "Delete") {
      e.preventDefault();
      host.trash(session.id);
    } else if (e.key === "F2") {
      e.preventDefault();
      startRename();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = Array.from(item.closest(".gstack-chat")?.querySelectorAll(".gstack-session-item") ?? []) as HTMLElement[];
      const i = rows.indexOf(item) + (e.key === "ArrowDown" ? 1 : -1);
      rows[i]?.focus();
    }
  });
}
