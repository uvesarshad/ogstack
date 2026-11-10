import { ItemView, Notice, WorkspaceLeaf, setIcon } from "obsidian";
import { BarChat } from "./bar-chat";
import { SCRATCH_NOTE_PATH } from "./chat-store";
import { turnRegistryFor } from "./chat/turn-registry";
import { testConnection } from "./settings";
import { openPluginSettings } from "./welcome-modal";
import { ConnectionState, onboardingSignature, renderOnboarding } from "./sidebar/onboarding";
import { SessionListHost, renderSessionList } from "./sidebar/session-list";
import type GStackPlugin from "./main";

export const SIDEBAR_VIEW_TYPE = "ogstack-sidebar";

// A chat screen is bound to a stored session, or to a draft (no session yet:
// it is created on the first message, A57).
export type Screen =
  | { name: "sessions" }
  | { name: "chat"; sessionId: string }
  | { name: "draft"; notePath: string; noteTitle: string };

// Embedded chat gets the compact toolbar below this width (A42).
export const NARROW_WIDTH_PX = 420;
const SEARCH_DEBOUNCE_MS = 150;
const TOAST_MS = 10_000;

interface Toast {
  id: number;
  message: string;
  token: string;
  timer: ReturnType<typeof setTimeout>;
}

// The sidebar is a thin shell: it owns the sessions list (history) and, when
// the user picks a session or starts a new one, mounts a BarChat instance into
// its own container. That gives both surfaces the exact same conversation code
// (streaming, agents, ASK, compaction, Insert/Append/Copy) — only the chrome
// around it differs.
export class OgstackSidebarView extends ItemView {
  private screen: Screen = { name: "sessions" };
  private storeUnsubscribe: (() => void) | null = null;
  private registryUnsubscribe: (() => void) | null = null;
  // Tick once per minute to refresh "5m ago"-style timestamps. Without this,
  // a long-open sidebar shows stale relative times.
  private relativeTimeInterval: ReturnType<typeof setInterval> | null = null;
  // Settings are changed in another window; notice when the checklist changes.
  private onboardingInterval: ReturnType<typeof setInterval> | null = null;
  private embeddedBar: BarChat | null = null;
  private hostObserver: ResizeObserver | null = null;

  // Sessions-screen state (kept across re-renders of the list).
  private query = "";
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private collapsed = new Set<string>();
  private editingTitle = false;
  private pendingRefresh = false;
  private orphanConfirm = false;
  private connection: ConnectionState = { state: "idle" };
  private onboardingSig = "";
  private toasts: Toast[] = [];
  private toastSeq = 0;
  private shell: { dyn: HTMLElement; toastEl: HTMLElement; hadSessions: boolean } | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: GStackPlugin) {
    super(leaf);
  }

  getViewType(): string { return SIDEBAR_VIEW_TYPE; }
  getDisplayText(): string { return "ogstack"; }
  getIcon(): string { return "wand-2"; }

  async onOpen(): Promise<void> {
    this.storeUnsubscribe = this.plugin.chatStore.onChange(() => {
      // Only re-render the sessions list — the embedded BarChat manages its
      // own re-render via the same store subscription.
      if (this.screen.name === "sessions") this.refreshSessions();
    });
    // A reply finishing in the background (A17) changes the list's "replying…"
    // marker and preview without a store change.
    this.registryUnsubscribe = turnRegistryFor(this.plugin.chatStore).onChange(() => {
      if (this.screen.name === "sessions") this.refreshSessions();
    });

    this.relativeTimeInterval = setInterval(() => {
      if (this.screen.name !== "sessions") return;
      const root = this.containerEl.children[1] as HTMLElement | undefined;
      if (!root) return;
      const sessions = this.plugin.chatStore.getSessions();
      const sessionsById = new Map(sessions.map((s) => [s.id, s]));
      root.querySelectorAll(".gstack-session-item").forEach((item) => {
        const sessionId = item.getAttribute("data-session-id");
        const s = sessionId ? sessionsById.get(sessionId) : null;
        const timeEl = item.querySelector(".gstack-session-time");
        if (s && timeEl) timeEl.textContent = relativeTime(s.updatedAt);
      });
    }, 60_000);

    this.onboardingInterval = setInterval(() => {
      if (this.screen.name !== "sessions") return;
      if (onboardingSignature(this.onboardingInput()) !== this.onboardingSig) this.refreshSessions();
    }, 3_000);

    await this.render();
  }

  async render(): Promise<void> {
    const root = this.containerEl.children[1] as HTMLElement;
    this.teardownEmbeddedBar();
    this.shell = null;
    this.editingTitle = false;
    root.empty();
    root.className = "gstack-chat";

    if (this.screen.name === "sessions") {
      this.renderSessionsScreen(root);
    } else {
      this.renderChatScreen(root, this.screen);
    }
  }

  // Leaving the chat screen only detaches the window: a reply that is still
  // being written keeps running and is saved to its chat (A17). An embedded
  // BarChat never stops the turn registry on destroy.
  private teardownEmbeddedBar(): void {
    this.hostObserver?.disconnect();
    this.hostObserver = null;
    if (this.embeddedBar) {
      this.embeddedBar.destroy();
      this.embeddedBar = null;
    }
  }

  // ── Sessions screen ──────────────────────────────────────────

  private renderSessionsScreen(root: HTMLElement): void {
    const header = root.createDiv({ cls: "gstack-chat-header" });
    header.createEl("span", { text: "ogstack", cls: "gstack-chat-title" });
    const exportBtn = header.createEl("button", { cls: "gstack-chat-icon-btn gstack-export-btn" });
    setIcon(exportBtn, "download");
    exportBtn.title = "Export all chats to a note";
    exportBtn.setAttribute("aria-label", "Export all chats");
    exportBtn.addEventListener("click", () => void this.exportAllChats());
    const newBtn = header.createEl("button", { cls: "gstack-chat-icon-btn", text: "+" });
    newBtn.title = "New chat for active note";
    newBtn.setAttribute("aria-label", "Start new chat for active note");
    newBtn.addEventListener("click", () => this.startNewChat());

    const store = this.plugin.chatStore;
    const hadSessions = store.getSessions().length > 0;
    const body = root.createDiv({ cls: "gstack-chat-body" });

    if (hadSessions) {
      const searchWrap = body.createDiv({ cls: "gstack-session-search" });
      const search = searchWrap.createEl("input", { cls: "gstack-session-search-input" });
      search.type = "search";
      search.placeholder = "Search chats";
      search.setAttribute("aria-label", "Search chats");
      search.value = this.query;
      search.addEventListener("input", () => {
        if (this.searchTimer) clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => {
          this.searchTimer = null;
          this.query = search.value;
          this.refreshSessions();
        }, SEARCH_DEBOUNCE_MS);
      });
      search.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && search.value) {
          e.preventDefault();
          search.value = "";
          this.query = "";
          this.refreshSessions();
        }
      });
    }

    const dyn = body.createDiv({ cls: "gstack-session-dynamic" });
    const toastEl = root.createDiv({ cls: "gstack-toasts" });
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    this.shell = { dyn, toastEl, hadSessions };
    this.fillDynamic(dyn);
    this.renderToasts();
  }

  // Rebuilds the list area only, keeping the search box (and its focus) alive.
  private refreshSessions(): void {
    if (this.screen.name !== "sessions") return;
    if (this.editingTitle) {
      this.pendingRefresh = true; // an inline rename is open; apply when it closes
      return;
    }
    const shell = this.shell;
    if (!shell) {
      void this.render();
      return;
    }
    if (this.plugin.chatStore.getSessions().length > 0 !== shell.hadSessions) {
      void this.render(); // the search box appears/disappears
      return;
    }
    const focus = this.captureFocus(shell.dyn);
    shell.dyn.empty();
    this.fillDynamic(shell.dyn);
    this.restoreFocus(shell.dyn, focus);
  }

  private captureFocus(scope: HTMLElement): { id: string; cls: string } | null {
    const active = document.activeElement as HTMLElement | null;
    if (!active || !scope.contains(active)) return null;
    const row = active.closest(".gstack-session-item");
    const id = row?.getAttribute("data-session-id");
    if (!row || !id) return null;
    const cls = active === row ? "" : Array.from(active.classList).find((c) => c.startsWith("gstack-session-")) ?? "";
    return { id, cls };
  }

  private restoreFocus(scope: HTMLElement, f: { id: string; cls: string } | null): void {
    if (!f) return;
    const row = Array.from(scope.querySelectorAll(".gstack-session-item")).find(
      (el) => el.getAttribute("data-session-id") === f.id,
    ) as HTMLElement | undefined;
    if (!row) return;
    ((f.cls && (row.querySelector(`.${f.cls}`) as HTMLElement | null)) || row).focus();
  }

  private onboardingInput() {
    return {
      settings: this.plugin.settings,
      connection: this.connection,
      hasChats: this.plugin.chatStore.getSessions().length > 0,
    };
  }

  private fillDynamic(dyn: HTMLElement): void {
    const store = this.plugin.chatStore;
    const all = store.getSessions();

    this.onboardingSig = onboardingSignature(this.onboardingInput());
    renderOnboarding(dyn, this.onboardingInput(), {
      openSettings: () => this.openSettings(),
      testConnection: () => void this.runConnectionTest(),
      startChat: () => void this.startNewChat(),
    });

    this.renderOrphanBanner(dyn);

    if (all.length === 0) {
      this.renderSessionsEmpty(dyn);
      return;
    }

    const query = this.query.trim();
    const shown = query ? store.searchSessions(query) : all;
    if (shown.length === 0) {
      dyn.createEl("p", { text: `No chats match "${query}".`, cls: "gstack-session-nomatch" });
      return;
    }
    renderSessionList(dyn, shown, this.listHost(), relativeTime);
  }

  private renderSessionsEmpty(container: HTMLElement): void {
    const empty = container.createDiv({ cls: "gstack-chat-empty" });
    empty.createEl("div", { text: "✦", cls: "gstack-chat-empty-icon" });
    empty.createEl("p", { text: "No conversations yet.", cls: "gstack-chat-empty-title" });
    empty.createEl("p", { text: "Open a note with linked notes, then click + to start a chat about it.", cls: "gstack-chat-empty-sub" });

    const tips = empty.createDiv({ cls: "gstack-chat-empty-tips" });
    const rows = [
      ["/ commands", "Run built-in skills like /research or /plan"],
      ["@ mentions", "Tag any vault note to pull it into context"],
      ["Chat history", "Conversations are saved per note"],
    ];
    for (const [label, desc] of rows) {
      const row = tips.createDiv({ cls: "gstack-chat-tip-row" });
      row.createEl("span", { text: label, cls: "gstack-chat-tip-label" });
      row.createEl("span", { text: desc, cls: "gstack-chat-tip-desc" });
    }
  }

  // Chats whose note was deleted are never removed automatically (A18): the
  // user is offered a clean-up and has to confirm it.
  private renderOrphanBanner(container: HTMLElement): void {
    const orphans = this.plugin.chatStore.getOrphanedSessions();
    if (orphans.length === 0) {
      this.orphanConfirm = false;
      return;
    }
    const n = orphans.length;
    const noun = n === 1 ? "chat belongs" : "chats belong";
    const banner = container.createDiv({ cls: "gstack-orphan-banner" });
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Chats for deleted notes");
    banner.createEl("div", { text: `${n} ${noun} to notes that no longer exist.`, cls: "gstack-orphan-text" });
    const actions = banner.createDiv({ cls: "gstack-orphan-actions" });
    if (!this.orphanConfirm) {
      const btn = actions.createEl("button", { text: "Clean up chats for deleted notes", cls: "gstack-orphan-btn" });
      btn.addEventListener("click", () => {
        this.orphanConfirm = true;
        this.refreshSessions();
      });
      return;
    }
    banner.createEl("div", {
      text: `Permanently delete ${n} ${n === 1 ? "chat" : "chats"}? This cannot be undone.`,
      cls: "gstack-orphan-confirm",
    });
    const yes = actions.createEl("button", { text: `Delete ${n} ${n === 1 ? "chat" : "chats"}`, cls: "gstack-orphan-btn mod-warning" });
    yes.addEventListener("click", () => void this.cleanUpOrphans());
    const no = actions.createEl("button", { text: "Keep them", cls: "gstack-orphan-btn" });
    no.addEventListener("click", () => {
      this.orphanConfirm = false;
      this.refreshSessions();
    });
  }

  private async cleanUpOrphans(): Promise<void> {
    this.orphanConfirm = false;
    const removed = await this.plugin.chatStore.deleteOrphans();
    new Notice(removed === 1 ? "Deleted 1 chat." : `Deleted ${removed} chats.`);
    this.refreshSessions();
  }

  private listHost(): SessionListHost {
    const store = this.plugin.chatStore;
    return {
      store,
      isLive: (id) => turnRegistryFor(store).isBusy(id),
      isCollapsed: (key) => this.collapsed.has(key),
      toggleCollapsed: (key) => {
        if (this.collapsed.has(key)) this.collapsed.delete(key);
        else this.collapsed.add(key);
        this.refreshSessions();
      },
      open: (id) => this.openSession(id),
      trash: (id) => void this.trashChat(id),
      togglePin: (id) => void store.togglePin(id),
      rename: (id, title) => store.setTitle(id, title),
      editing: (active) => {
        this.editingTitle = active;
        if (!active && this.pendingRefresh) {
          this.pendingRefresh = false;
          this.refreshSessions();
        }
      },
    };
  }

  // Delete with an undo toast instead of a blocking confirm (A45/A87).
  private async trashChat(id: string): Promise<void> {
    const store = this.plugin.chatStore;
    const session = store.getSession(id);
    if (!session) return;
    const title = store.getDisplayTitle(session);
    turnRegistryFor(store).get(id)?.stop("user");
    const token = await store.trashSession(id);
    if (!token) return;
    const toastId = ++this.toastSeq;
    const timer = setTimeout(() => this.dismissToast(toastId), TOAST_MS);
    this.toasts.push({ id: toastId, message: `Deleted "${title}"`, token, timer });
    this.renderToasts();
  }

  private dismissToast(id: number): void {
    const t = this.toasts.find((x) => x.id === id);
    if (t) clearTimeout(t.timer);
    this.toasts = this.toasts.filter((x) => x.id !== id);
    this.renderToasts();
  }

  private renderToasts(): void {
    const el = this.shell?.toastEl;
    if (!el) return;
    el.empty();
    for (const t of this.toasts) {
      const row = el.createDiv({ cls: "gstack-toast" });
      row.createEl("span", { text: t.message, cls: "gstack-toast-text" });
      const undo = row.createEl("button", { text: "Undo", cls: "gstack-toast-btn" });
      undo.setAttribute("aria-label", `Undo: ${t.message}`);
      undo.addEventListener("click", () => void this.undoDelete(t.id));
      const close = row.createEl("button", { text: "✕", cls: "gstack-toast-close" });
      close.setAttribute("aria-label", "Dismiss");
      close.addEventListener("click", () => this.dismissToast(t.id));
    }
  }

  private async undoDelete(toastId: number): Promise<void> {
    const t = this.toasts.find((x) => x.id === toastId);
    if (!t) return;
    this.dismissToast(toastId);
    const restored = await this.plugin.chatStore.restoreSession(t.token);
    if (!restored) new Notice("Too late to undo: that chat is gone.");
  }

  // Writes every chat to one note in _agent/ (clipboard if the vault write fails).
  async exportAllChats(): Promise<string | null> {
    const store = this.plugin.chatStore;
    if (store.getSessions().length === 0) {
      new Notice("No chats to export.");
      return null;
    }
    const text = store.exportAll();
    const vault = this.plugin.app.vault;
    try {
      const folder = "_agent";
      if (!(await vault.adapter.exists(folder))) await vault.adapter.mkdir(folder);
      const stamp = localDate(new Date());
      let path = `${folder}/chats-export-${stamp}.md`;
      for (let n = 2; await vault.adapter.exists(path); n++) path = `${folder}/chats-export-${stamp}-${n}.md`;
      await vault.create(path, text);
      new Notice(`Exported chats to ${path}`);
      return path;
    } catch (err) {
      console.warn("ogstack: could not export chats to the vault", err);
      try {
        await navigator.clipboard.writeText(text);
        new Notice("Could not write the export note. Copied all chats to the clipboard instead.");
      } catch {
        new Notice("Could not export chats.");
      }
      return null;
    }
  }

  // ── First-run checklist ──────────────────────────────────────

  private openSettings(): void {
    const id = (this.plugin as { manifest?: { id?: string } }).manifest?.id ?? "ogstack";
    if (!openPluginSettings(this.plugin.app, id)) {
      new Notice("Open Settings, then Community plugins, then ogstack.");
    }
  }

  private async runConnectionTest(): Promise<void> {
    if (this.connection.state === "testing") return;
    this.connection = { state: "testing" };
    this.refreshSessions();
    let next: ConnectionState;
    try {
      const adapter = this.plugin.app.vault.adapter as { getBasePath?: () => string; basePath?: string };
      const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
      const results = await testConnection(this.plugin.settings, cwd);
      const failed = results.some((r) => r.level === "err" || r.level === "warn");
      const message = results.map((r) => `${r.level === "ok" ? "✓" : r.level === "warn" ? "⚠" : "✕"} ${r.message}`).join("  ");
      next = failed ? { state: "failed", message } : { state: "ok", message };
    } catch (err) {
      next = { state: "failed", message: `✕ ${err instanceof Error ? err.message : String(err)}` };
    }
    this.connection = next;
    this.refreshSessions();
  }

  // ── Chat screen (BarChat host) ───────────────────────────────

  private renderChatScreen(root: HTMLElement, screen: Exclude<Screen, { name: "sessions" }>): void {
    if (screen.name === "chat" && !this.plugin.chatStore.getSession(screen.sessionId)) {
      this.screen = { name: "sessions" };
      this.renderSessionsScreen(root);
      return;
    }

    // Mount a BarChat in embedded mode. The host (this view) picks the session
    // explicitly; BarChat never re-binds it from the active note (A1).
    const hostEl = root.createDiv({ cls: "gstack-sidebar-bar-host gstack-embedded" });
    this.observeWidth(hostEl);

    this.embeddedBar = new BarChat({
      app: this.plugin.app,
      settings: this.plugin.settings,
      getSkills: () => this.plugin.getSkills(),
      chatStore: this.plugin.chatStore,
      plugin: this.plugin,
      host: hostEl,
      followActiveLeaf: false,
      onSessionBound: (id) => {
        this.screen = { name: "chat", sessionId: id };
      },
      onClose: () => {
        this.screen = { name: "sessions" };
        void this.render();
      },
    });

    if (screen.name === "chat") void this.embeddedBar.setSession(screen.sessionId);
    else void this.embeddedBar.startDraft(screen.notePath, screen.noteTitle);
  }

  // A narrow sidebar gets `gstack-narrow` so CSS can collapse toolbar labels (A42).
  private observeWidth(hostEl: HTMLElement): void {
    const apply = (width: number) => {
      if (width > 0) hostEl.classList.toggle("gstack-narrow", width < NARROW_WIDTH_PX);
    };
    apply(hostEl.getBoundingClientRect?.().width ?? 0);
    if (typeof ResizeObserver === "undefined") return;
    this.hostObserver = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width ?? hostEl.getBoundingClientRect().width;
      apply(w);
    });
    this.hostObserver.observe(hostEl);
  }

  // ── Public API ───────────────────────────────────────────────

  // "+": an unsaved chat for the active note (or a new scratch chat). The
  // session is created on the first message, with the same no-note constant
  // the floating bar uses (A1/A57).
  async startNewChat(): Promise<void> {
    const active = this.plugin.app.workspace.getActiveFile();
    this.screen = active
      ? { name: "draft", notePath: active.path, noteTitle: active.basename }
      : { name: "draft", notePath: SCRATCH_NOTE_PATH, noteTitle: "Scratch" };
    await this.render();
  }

  // Latest chat for the note, or a draft for it.
  async openForNote(notePath: string, noteTitle: string): Promise<void> {
    const path = notePath || SCRATCH_NOTE_PATH;
    const session = this.plugin.chatStore.getSessionsForNote(path)[0];
    this.screen = session
      ? { name: "chat", sessionId: session.id }
      : { name: "draft", notePath: path, noteTitle: notePath ? noteTitle : "Scratch" };
    await this.render();
  }

  // Open one specific chat in this view (list click, "promote to sidebar" from
  // the floating bar, deep links). Selects it and focuses the input (A44).
  // An unknown id falls back to the list.
  openSession(sessionId: string): void {
    this.screen = this.plugin.chatStore.getSession(sessionId)
      ? { name: "chat", sessionId }
      : { name: "sessions" };
    void this.render().then(() => this.embeddedBar?.focusInput());
  }

  getScreen(): Screen {
    return this.screen;
  }

  getEmbeddedBar(): BarChat | null {
    return this.embeddedBar;
  }

  async onClose(): Promise<void> {
    this.teardownEmbeddedBar();
    this.storeUnsubscribe?.();
    this.storeUnsubscribe = null;
    this.registryUnsubscribe?.();
    this.registryUnsubscribe = null;
    if (this.relativeTimeInterval) {
      clearInterval(this.relativeTimeInterval);
      this.relativeTimeInterval = null;
    }
    if (this.onboardingInterval) {
      clearInterval(this.onboardingInterval);
      this.onboardingInterval = null;
    }
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    for (const t of this.toasts) clearTimeout(t.timer);
    this.toasts = [];
    this.shell = null;
  }
}

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60_000);
  const h = Math.floor(diff / 3_600_000);
  const d = Math.floor(diff / 86_400_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (h < 24) return `${h}h ago`;
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}
