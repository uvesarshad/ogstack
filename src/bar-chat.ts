import { App, MarkdownRenderer, MarkdownView, Component, Notice, TFile } from "obsidian";
import type { Skill } from "./skill-loader";
import type { GStackSettings } from "./settings";
import type { ProgressReporter } from "./floating-input";
import { SCRATCH_NOTE_PATH } from "./chat-store";
import type { ChatStore, ChatSession, ChatMessage, ToolCall } from "./chat-store";
import { resolveMentionsDetailed } from "./mention-resolver";
import { hasCredentials } from "./credentials";
import { describeProviderError } from "./providers/errors";
import { ensureCloudDisclosure, CloudDisclosurePlugin } from "./welcome-modal";
import { extractAsks, isAwaitingAnswer, pendingAsks, stripAsks, stripAsksForStreaming } from "./chat/asks";
import { renderAskForm } from "./chat/ask-ui";
import { compactSession, splitForCompaction } from "./chat/compaction";
import { sessionTokens } from "./chat/history";
import {
  contextPathFor,
  dropTrailingAssistant,
  isScratchPath,
  rememberMentions,
  setSessionSkill,
} from "./chat/session-ops";
import { turnRegistryFor, TurnJob, TurnRegistry, TurnSnapshot } from "./chat/turn-registry";
import { ActivityState, executeTurn, TurnDeps, TurnOutcome } from "./chat/turn-runner";

// Pure helpers live in src/chat/; re-exported for existing importers.
export { extractAsks, stripAsks, parseAskBody, isOtherLikeOption, stripAsksForStreaming } from "./chat/asks";
export type { AskSpec } from "./chat/asks";
export { isLocalOrCliProvider } from "./credentials";

// AGENT SEE: docs/modules/ui-system.md (window binding, turn lifecycle, ASK, retry).
// AGENT NOTE: a window never holds prompt/skill state. Everything a turn needs
// is read from the stored session at send time (src/chat/turn-runner.ts).

// ── Types ────────────────────────────────────────────────────────────

type BarState = "idle" | "streaming" | "waiting-ask" | "done" | "error";

/** What the chat needs from the plugin: disclosure memory (A32) and status-bar activity (A86). */
export interface ChatHostPlugin extends CloudDisclosurePlugin {
  setActivity?(state: ActivityState, label?: string): void;
}

interface Draft {
  notePath: string;
  noteTitle: string;
}

export interface BarChatConfig {
  app: App;
  settings: GStackSettings;
  getSkills: () => Map<string, Skill>;
  chatStore: ChatStore;
  /** The plugin (cloud disclosure + status bar). Optional for back-compat. */
  plugin?: ChatHostPlugin;
  onStreamingChange?: (streaming: boolean, label: string) => void;
  // When provided, BarChat mounts into this element instead of document.body
  // and runs in "embedded" mode: always visible, no close button, no floating
  // overlay styling. Used by the sidebar to host the same conversation surface.
  host?: HTMLElement;
  // In embedded mode, the host provides a back/close handler instead of the
  // bar's own × button. E.g. sidebar uses this to return to the sessions list.
  onClose?: () => void;
  // If false, the window is bound only by setSession()/startDraft() (sidebar).
  // Defaults to true for the floating bar, which follows the active note.
  followActiveLeaf?: boolean;
  /** Called when a draft becomes a real session on its first message. */
  onSessionBound?: (sessionId: string) => void;
  // Geometry persistence — uses Obsidian plugin data instead of localStorage.
  initialGeometry?: GStackSettings["barGeometry"];
  onSaveGeometry?: (geometry: NonNullable<GStackSettings["barGeometry"]>) => void;
}

const COMPACT_LABEL = "compacting";

// ── BarChat: conversation surface (floating bar and sidebar) ─────────

export class BarChat extends Component implements ProgressReporter {
  // DOM
  private container: HTMLElement;
  private card: HTMLElement;
  private conversationEl: HTMLElement;
  private inputRow: HTMLElement;
  private inputEl!: HTMLTextAreaElement;
  private sendBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private suggestPopup: HTMLElement;
  private toolbar: HTMLElement;
  private titleEl!: HTMLElement;
  private streamingEl: HTMLElement | null = null;

  // Binding (A1/A57): an explicit session id, or a draft that becomes a session
  // on its first message.
  private currentSessionId: string | null = null;
  private draft: Draft | null = null;

  // Window-local busy flag for the awaits before a turn holds the session lock.
  private sending = false;
  private destroyed = false;
  private lastBusy = false;
  private reporterState: BarState | null = null;
  private turnNotes: { sessionId: string; lines: string[] } | null = null;
  private lastOutcome: TurnOutcome | null = null;

  // Suggestions
  private filteredEntries: SuggestEntry[] = [];
  private selectedSuggestIdx = -1;
  private triggerPos = -1;
  private suggestDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  private config: BarChatConfig;
  private registry: TurnRegistry;
  private storeUnsubscribe: (() => void) | null = null;
  private registryUnsubscribe: (() => void) | null = null;
  private jobUnsubscribe: (() => void) | null = null;
  private activeLeafUnregister: (() => void) | null = null;
  private embedded: boolean;
  private followLeaf: boolean;
  private renderSig = "";

  constructor(config: BarChatConfig) {
    super();
    this.config = config;
    this.embedded = !!config.host;
    this.followLeaf = config.followActiveLeaf !== false;
    this.registry = turnRegistryFor(config.chatStore);

    this.container = document.createElement("div");
    this.container.className = "gstack-bar2-container" + (this.embedded ? " embedded" : "");

    this.suggestPopup = document.createElement("div");
    this.suggestPopup.className = "gstack-bar2-popup";
    this.suggestPopup.style.display = "none";
    this.suggestPopup.setAttribute("role", "listbox");
    this.suggestPopup.setAttribute("aria-label", "Skill and note suggestions");

    this.card = document.createElement("div");
    this.card.className = "gstack-bar2-card" + (this.embedded ? " embedded" : "");

    this.toolbar = document.createElement("div");
    this.toolbar.className = "gstack-bar2-toolbar";
    this.buildToolbar();
    this.card.appendChild(this.toolbar);

    this.conversationEl = document.createElement("div");
    this.conversationEl.className = "gstack-bar2-conversation";
    this.card.appendChild(this.conversationEl);

    this.inputRow = document.createElement("div");
    this.inputRow.className = "gstack-bar2-input-row";
    this.buildInputRow();
    this.inputRow.appendChild(this.suggestPopup);
    this.card.appendChild(this.inputRow);

    this.container.appendChild(this.card);
    (config.host ?? document.body).appendChild(this.container);

    if (this.embedded) this.container.classList.add("visible");

    if (!this.embedded) {
      this.installDragHandle();
      this.installResizePersistence();
      this.restoreGeometry();
    }

    this.storeUnsubscribe = this.config.chatStore.onChange(() => this.onStoreChange());
    this.registryUnsubscribe = this.registry.onChange((sessionId) => this.onRegistryChange(sessionId));

    if (this.followLeaf) {
      const ref = this.config.app.workspace.on("active-leaf-change", () => this.onActiveLeafChange());
      this.activeLeafUnregister = () => {
        // @ts-ignore — Obsidian's offref uses a hidden interface
        this.config.app.workspace.offref?.(ref);
      };
    }

    this.applyState();
  }

  // ── Public API ───────────────────────────────────────────────────

  show(): void {
    this.container.classList.add("visible");
    // Re-sync on every show (A1): a bar hidden on note A and re-opened on
    // note B must show B's chat, not keep sending into A's.
    if (this.followLeaf) void this.syncToActiveNote();
    else void this.renderConversation();
  }

  hide(): void {
    if (this.embedded) return;
    this.container.classList.remove("visible");
    this.hideSuggestPopup();
  }

  focusInput(): void {
    this.show();
    setTimeout(() => this.inputEl.focus(), 50);
  }

  isVisible(): boolean {
    return this.container.classList.contains("visible");
  }

  /** Bind this window to a stored session (sidebar list, reload). */
  async setSession(sessionId: string): Promise<void> {
    if (!this.config.chatStore.getSession(sessionId)) return;
    this.bindTo(sessionId, null);
    await this.renderConversation();
  }

  /** Bind this window to an unsaved chat; the session is created on the first message (A57). */
  async startDraft(notePath?: string, noteTitle?: string): Promise<void> {
    const draft =
      notePath !== undefined && !isScratchPath(notePath)
        ? { notePath, noteTitle: noteTitle || notePath.split("/").pop()?.replace(/\.md$/, "") || "Chat" }
        : notePath !== undefined
          ? { notePath: SCRATCH_NOTE_PATH, noteTitle: "Scratch" }
          : this.draftForActiveNote();
    this.bindTo(null, draft);
    await this.renderConversation();
  }

  getCurrentSessionId(): string | null {
    return this.currentSessionId;
  }

  updateSettings(settings: GStackSettings): void {
    this.config.settings = settings;
  }

  /** True while a reply (or compaction) runs for the bound session, or a send is being prepared. */
  isBusy(): boolean {
    return this.sending || this.registry.isBusy(this.currentSessionId);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.jobUnsubscribe?.();
    this.storeUnsubscribe?.();
    this.registryUnsubscribe?.();
    this.activeLeafUnregister?.();
    if (this.suggestDebounceTimer) clearTimeout(this.suggestDebounceTimer);
    this.resizeObserver?.disconnect();
    this.dragCleanup?.();
    this.container.remove();
    // The floating bar is destroyed only on plugin unload: stop running turns
    // (each saves what it has, marked as interrupted). An embedded window that
    // closes (sidebar back arrow) leaves its turn running in the background (A17).
    if (!this.embedded) this.registry.stopAll("unload");
  }

  // ── Drag-to-reposition + resize persistence (floating mode only) ────

  private resizeObserver: ResizeObserver | null = null;
  private dragCleanup: (() => void) | null = null;
  private installDragHandle(): void {
    let dragStart: { x: number; y: number; left: number; top: number } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("button, input, textarea, .gstack-bar2-toolbar-btn")) return;
      if (e.button !== 0) return;
      const rect = this.container.getBoundingClientRect();
      dragStart = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
      this.container.classList.add("dragging");
      this.container.style.left = `${rect.left}px`;
      this.container.style.top = `${rect.top}px`;
      this.container.style.bottom = "auto";
      this.container.style.transform = "none";
      this.toolbar.setPointerCapture(e.pointerId);
      e.preventDefault();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragStart) return;
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      const cw = this.container.offsetWidth;
      const minX = 60 - cw;
      const minY = 0;
      const maxX = window.innerWidth - 60;
      const maxY = window.innerHeight - 40;
      const left = Math.min(Math.max(dragStart.left + dx, minX), maxX);
      const top = Math.min(Math.max(dragStart.top + dy, minY), maxY);
      this.container.style.left = `${left}px`;
      this.container.style.top = `${top}px`;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragStart) return;
      dragStart = null;
      this.container.classList.remove("dragging");
      try { this.toolbar.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      this.persistGeometry();
    };

    this.toolbar.addEventListener("pointerdown", onPointerDown);
    this.toolbar.addEventListener("pointermove", onPointerMove);
    this.toolbar.addEventListener("pointerup", onPointerUp);
    this.toolbar.addEventListener("pointercancel", onPointerUp);
    this.toolbar.style.cursor = "grab";

    this.dragCleanup = () => {
      this.toolbar.removeEventListener("pointerdown", onPointerDown);
      this.toolbar.removeEventListener("pointermove", onPointerMove);
      this.toolbar.removeEventListener("pointerup", onPointerUp);
      this.toolbar.removeEventListener("pointercancel", onPointerUp);
    };
  }

  private installResizePersistence(): void {
    if (typeof ResizeObserver === "undefined") return;
    let persistTimer: ReturnType<typeof setTimeout> | null = null;
    this.resizeObserver = new ResizeObserver(() => {
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = setTimeout(() => this.persistGeometry(), 200);
    });
    this.resizeObserver.observe(this.card);
  }

  private persistGeometry(): void {
    const rect = this.container.getBoundingClientRect();
    const cardRect = this.card.getBoundingClientRect();
    this.config.onSaveGeometry?.({
      left: rect.left,
      top: rect.top,
      width: cardRect.width,
      height: cardRect.height,
      vw: window.innerWidth,
      vh: window.innerHeight,
    });
  }

  private restoreGeometry(): void {
    const geom = this.config.initialGeometry;
    if (!geom) return;
    const offTop = geom.top < 0 || geom.top > window.innerHeight - 40;
    const offLeft = geom.left + 60 > window.innerWidth || geom.left + geom.width < 60;
    if (!offTop && !offLeft) {
      this.container.style.left = `${geom.left}px`;
      this.container.style.top = `${geom.top}px`;
      this.container.style.bottom = "auto";
      this.container.style.transform = "none";
    }
    if (geom.width > 200 && geom.height > 120) {
      this.card.style.width = `${geom.width}px`;
      this.card.style.height = `${geom.height}px`;
    }
  }

  // ── ProgressReporter (legacy auto-insert skill runner) ───────────
  // Status lines only: these never lock the input (A28).

  setRunning(message: string): void {
    this.show();
    this.reporterState = "streaming";
    this.appendStatusMessage(message);
    this.applyState();
  }

  setDone(message?: string): void {
    this.show();
    this.reporterState = "done";
    if (message) this.appendStatusMessage(message);
    this.applyState();
  }

  setError(message: string): void {
    this.show();
    this.reporterState = "error";
    this.appendStatusMessage(`✕ ${message}`, true);
    this.applyState();
  }

  // ── Skill execution ──────────────────────────────────────────────

  /**
   * Run a skill in the bound chat. The skill (and its agent stickiness and
   * context note) is stored on the session before the turn (A2). Returns true
   * when the run's user message was saved.
   */
  async runSkill(skill: Skill, typed?: string): Promise<boolean> {
    this.container.classList.add("visible");
    if (this.followLeaf) await this.syncToActiveNote();
    if (this.isBusy()) {
      new Notice("ogstack: a reply is still being written in this chat — wait for it or press Stop.");
      return false;
    }
    const activePath = this.config.app.workspace.getActiveFile()?.path ?? null;
    const session = this.currentSession();
    const boundPath = session
      ? contextPathFor(session, activePath)
      : this.draft && !isScratchPath(this.draft.notePath)
        ? this.draft.notePath
        : null;
    const contextPath = boundPath ?? activePath;
    if (!contextPath) {
      this.appendStatusMessage("Open a note first.", true);
      return false;
    }
    const store = this.config.chatStore;
    const ok = await this.submitUserText(typed?.trim() || `/${skill.name}`, {
      label: `/${skill.name}`,
      prepare: (id) => setSessionSkill(store, id, skill, boundPath ? undefined : contextPath),
    });
    if (ok && skill.autoInsert && this.lastOutcome?.status === "ok" && !this.destroyed) {
      const lastMsg = this.currentSession()?.messages.slice(-1)[0];
      if (lastMsg?.role === "assistant" && extractAsks(lastMsg.content).length === 0) {
        await this.insertIntoNote(stripAsks(lastMsg.content), "cursor");
      }
    }
    return ok;
  }

  // ── Binding ──────────────────────────────────────────────────────

  private bindTo(sessionId: string | null, draft: Draft | null): void {
    this.currentSessionId = sessionId;
    this.draft = sessionId ? null : draft;
    this.reporterState = null;
    if (this.turnNotes && this.turnNotes.sessionId !== sessionId) this.turnNotes = null;
    this.renderSig = "";
    this.attachJob();
    this.updateTitle();
  }

  private draftForActiveNote(): Draft {
    const f = this.config.app.workspace.getActiveFile();
    return f ? { notePath: f.path, noteTitle: f.basename } : { notePath: SCRATCH_NOTE_PATH, noteTitle: "Scratch" };
  }

  // Follow-the-note mode (floating bar): show the active note's latest chat,
  // or a draft for it. Never switches while a turn is being prepared or runs.
  private async syncToActiveNote(): Promise<void> {
    if (this.isBusy()) {
      await this.renderConversation();
      return;
    }
    const f = this.config.app.workspace.getActiveFile();
    const notePath = f?.path ?? SCRATCH_NOTE_PATH;
    const current = this.currentSession();
    const same = current ? current.notePath === notePath : !!this.draft && this.draft.notePath === notePath;
    if (!same) {
      const existing = this.config.chatStore.getSessionsForNote(notePath)[0];
      if (existing) this.bindTo(existing.id, null);
      else this.bindTo(null, { notePath, noteTitle: f?.basename ?? "Scratch" });
    }
    await this.renderConversation();
  }

  private onActiveLeafChange(): void {
    if (!this.isVisible()) return;
    void this.syncToActiveNote();
  }

  private async createBoundSession(): Promise<ChatSession> {
    const d = this.draft ?? this.draftForActiveNote();
    const s = await this.config.chatStore.createSession(d.notePath, d.noteTitle);
    this.bindTo(s.id, null);
    this.config.onSessionBound?.(s.id);
    return s;
  }

  private onStoreChange(): void {
    if (this.destroyed) return;
    if (this.currentSessionId && !this.config.chatStore.getSession(this.currentSessionId) && !this.isBusy()) {
      // Bound chat was deleted elsewhere: fall back to a draft for the same note.
      this.bindTo(null, this.followLeaf ? this.draftForActiveNote() : this.draft ?? this.draftForActiveNote());
    }
    if (this.signature() === this.renderSig) {
      this.updateTitle();
      return;
    }
    void this.renderConversation();
  }

  private onRegistryChange(sessionId: string): void {
    if (this.destroyed || sessionId !== this.currentSessionId) return;
    this.attachJob();
    void this.renderConversation();
  }

  private attachJob(): void {
    this.jobUnsubscribe?.();
    this.jobUnsubscribe = null;
    const job = this.registry.get(this.currentSessionId);
    if (job) this.jobUnsubscribe = job.subscribe((s) => this.renderLiveTurn(s));
  }

  private currentSession(): ChatSession | undefined {
    if (!this.currentSessionId) return undefined;
    return this.config.chatStore.getSession(this.currentSessionId);
  }

  // ── Send pipeline (one dispatcher for typed text, skills and ASK answers) ──

  private async handleSend(): Promise<void> {
    const raw = this.inputEl.value;
    const text = raw.trim();
    if (!text || this.isBusy()) return;

    if (text.startsWith("/")) {
      const skillName = text.slice(1).split(/\s/)[0];
      const skill = this.config.getSkills().get(skillName);
      if (skill) {
        this.clearInput();
        const ok = await this.runSkill(skill, text);
        if (!ok) this.restoreInput(raw);
        return;
      }
    }

    this.clearInput();
    const ok = await this.submitUserText(text);
    if (!ok) this.restoreInput(raw);
  }

  private clearInput(): void {
    this.inputEl.value = "";
    this.autoResize();
    this.hideSuggestPopup();
  }

  // A29: a message that was not saved comes back into the input.
  private restoreInput(raw: string): void {
    if (this.destroyed || this.inputEl.value.trim()) return;
    this.inputEl.value = raw;
    this.autoResize();
  }

  private sessionLabel(): string {
    const s = this.currentSession();
    const name = s?.agentSkillName ?? s?.skillName;
    return name ? `/${name}` : "thinking";
  }

  private turnDeps(): TurnDeps {
    const plugin = this.config.plugin;
    return {
      app: this.config.app,
      settings: this.config.settings,
      store: this.config.chatStore,
      getSkills: this.config.getSkills,
      setActivity: plugin?.setActivity ? (s, l) => plugin.setActivity?.(s, l) : undefined,
    };
  }

  private async ensureDisclosure(): Promise<boolean> {
    const plugin: CloudDisclosurePlugin = this.config.plugin ?? {
      app: this.config.app,
      settings: this.config.settings,
      saveSettings: async () => undefined,
    };
    return ensureCloudDisclosure(plugin);
  }

  private checkReady(): boolean {
    if (!hasCredentials(this.config.settings)) {
      new Notice(`ogstack: add your ${this.config.settings.provider} API key in Settings → ogstack`);
      return false;
    }
    return true;
  }

  /**
   * Save `text` as the user's turn in the bound chat and run the reply. The
   * session lock is taken synchronously before any await when the chat exists
   * (A9: double send). Returns true when the user message was saved.
   */
  private async submitUserText(
    text: string,
    opts: { label?: string; prepare?: (sessionId: string) => Promise<void> } = {}
  ): Promise<boolean> {
    if (this.destroyed || this.sending) return false;
    const label = opts.label ?? this.sessionLabel();
    const existing = this.currentSession();
    let job: TurnJob | null = null;
    if (existing) {
      job = this.registry.begin(existing.id, label);
      if (!job) {
        new Notice("ogstack: a reply is still being written in this chat — wait for it or press Stop.");
        return false;
      }
    }
    this.sending = true;
    this.turnNotes = null;
    this.reporterState = null;
    this.applyState();
    let persisted = false;
    try {
      if (!this.checkReady()) return false;
      if (!(await this.ensureDisclosure())) {
        new Notice("ogstack: not sent — notes are only sent to a cloud provider after you accept the notice.");
        return false;
      }
      const session = existing ?? (await this.createBoundSession());
      if (!job) {
        job = this.registry.begin(session.id, label);
        if (!job) return false;
      }
      if (this.currentSessionId === session.id) this.attachJob();
      if (opts.prepare) await opts.prepare(session.id);
      await this.rememberMentionsIn(session.id, text);
      await this.config.chatStore.addMessage(session.id, "user", text);
      persisted = true;
      this.sending = false;
      const outcome = await executeTurn(this.turnDeps(), job, { sessionId: session.id });
      this.afterTurn(session.id, outcome);
      return true;
    } catch (err) {
      new Notice(
        persisted
          ? `ogstack: the reply failed — ${describeProviderError(err)}`
          : `ogstack: your message wasn't sent — ${describeProviderError(err)}`
      );
      return persisted;
    } finally {
      this.sending = false;
      if (job) this.registry.end(job);
      if (!this.destroyed) this.applyState();
    }
  }

  // Retry (failed / unanswered last turn) and Regenerate (last reply): drop the
  // trailing assistant message and run the turn again from the stored user turn.
  private async rerunLastTurn(): Promise<void> {
    const session = this.currentSession();
    if (!session || this.isBusy()) return;
    const job = this.registry.begin(session.id, this.sessionLabel());
    if (!job) return;
    this.turnNotes = null;
    try {
      if (!this.checkReady()) return;
      if (!(await this.ensureDisclosure())) return;
      await dropTrailingAssistant(this.config.chatStore, session.id);
      const outcome = await executeTurn(this.turnDeps(), job, { sessionId: session.id });
      this.afterTurn(session.id, outcome);
    } catch (err) {
      new Notice(`ogstack: retry failed — ${describeProviderError(err)}`);
    } finally {
      this.registry.end(job);
      if (!this.destroyed) this.applyState();
    }
  }

  private afterTurn(sessionId: string, outcome: TurnOutcome): void {
    this.lastOutcome = outcome;
    if (this.destroyed) return;
    const lines = outcome.warnings.filter((w) => w !== outcome.errorText);
    if (outcome.status === "error" && !outcome.persisted && outcome.errorText) lines.push(`✕ ${outcome.errorText}`);
    if (outcome.status === "stopped" && !outcome.persisted) lines.push("Stopped before any reply arrived.");
    this.turnNotes = lines.length > 0 ? { sessionId, lines } : null;
    this.renderSig = "";
    void this.renderConversation();
    if (outcome.status === "ok" || outcome.status === "partial") this.maybePromptCompaction();
  }

  // A5: remember every resolved [[mention]] on the session (re-injected every
  // turn by the prompt builder), and tell the user about the ones that failed.
  private async rememberMentionsIn(sessionId: string, text: string): Promise<void> {
    if (!text.includes("[[")) return;
    const session = this.config.chatStore.getSession(sessionId);
    if (!session) return;
    const activePath = this.config.app.workspace.getActiveFile()?.path ?? null;
    const settings = this.config.settings;
    const r = await resolveMentionsDetailed(text, this.config.app, {
      excludeFolders: settings.excludeFolders,
      excludeFrontmatterKey: settings.excludeFrontmatterKey,
      sourcePath: contextPathFor(session, activePath) ?? "",
      tokenBudget: 1_000_000,
    });
    await rememberMentions(this.config.chatStore, sessionId, r.resolved.map((m) => m.path));
    const problems = [
      ...r.unresolved.map((u) => `[[${u}]] wasn't found`),
      ...r.excluded.map((u) => `[[${u}]] is excluded by your privacy settings`),
      ...r.skipped.map((u) => `[[${u}]] is too large to include`),
    ];
    if (problems.length > 0) new Notice(`ogstack: ${problems.join("; ")}`);
  }

  private stopStream(): void {
    // Only signals the turn; the UI stays busy until the turn actually exits (A9).
    this.registry.get(this.currentSessionId)?.stop("user");
  }

  // ── Render ───────────────────────────────────────────────────────

  // Render coalescing: at most one render in flight; later requests mark the
  // render dirty and it runs once more when the in-flight one finishes.
  private renderInFlight = false;
  private renderDirty = false;

  private signature(): string {
    const s = this.currentSession();
    return [
      this.currentSessionId ?? `draft:${this.draft?.notePath ?? ""}`,
      s?.messages.length ?? 0,
      s?.updatedAt ?? 0,
      this.registry.isBusy(this.currentSessionId) ? 1 : 0,
      this.sending ? 1 : 0,
    ].join("|");
  }

  private async renderConversation(): Promise<void> {
    if (this.destroyed) return;
    if (this.renderInFlight) {
      this.renderDirty = true;
      return;
    }
    this.renderInFlight = true;
    try {
      await this.doRenderConversation();
      while (this.renderDirty) {
        this.renderDirty = false;
        await this.doRenderConversation();
      }
    } finally {
      this.renderInFlight = false;
    }
  }

  private async doRenderConversation(): Promise<void> {
    this.renderSig = this.signature();
    const session = this.currentSession();
    this.conversationEl.empty();
    this.streamingEl = null;
    this.updateTitle();

    if (session) {
      const busy = this.isBusy();
      for (let i = 0; i < session.messages.length; i++) {
        const isLast = i === session.messages.length - 1;
        await this.renderStoredMessage(session, session.messages[i], isLast, busy);
      }
    }
    const job = this.registry.get(this.currentSessionId);
    if (job) this.renderLiveTurn(job.snapshot, true);
    if (this.turnNotes && this.turnNotes.sessionId === this.currentSessionId && !job) {
      for (const line of this.turnNotes.lines) {
        this.conversationEl.createDiv({ cls: "gstack-bar2-msg gstack-bar2-msg-status gstack-bar2-msg-warning", text: line });
      }
    }
    this.applyState();
    this.scrollToBottom();
  }

  private sourcePathFor(session: ChatSession): string {
    const p = session.boundNotePath ?? session.notePath;
    return isScratchPath(p) ? "" : p;
  }

  private async renderStoredMessage(session: ChatSession, msg: ChatMessage, isLast: boolean, busy: boolean): Promise<void> {
    if (msg.role === "user") {
      const el = this.conversationEl.createDiv({ cls: "gstack-bar2-msg gstack-bar2-msg-user" });
      el.textContent = msg.content;
      // The reply never arrived (stopped before any text, or app closed): offer Retry.
      if (isLast && !busy) this.renderRetryAction(el, "Retry");
      return;
    }

    if (msg.status === "error") {
      const el = this.conversationEl.createDiv({ cls: "gstack-bar2-msg gstack-bar2-msg-assistant gstack-bar2-msg-failed" });
      if (msg.toolCalls && msg.toolCalls.length > 0) this.renderToolCalls(el, msg.toolCalls.map((t) => ({ ...t, done: true })));
      el.createSpan({ cls: "gstack-bar2-msg-error", text: `✕ ${msg.errorText || "The reply failed."}` });
      if (isLast && !busy) this.renderRetryAction(el, "Retry");
      return;
    }

    const el = this.conversationEl.createDiv({ cls: "gstack-bar2-msg gstack-bar2-msg-assistant" });
    const asks = pendingAsks(msg);
    const visible = stripAsks(msg.content);
    if (msg.toolCalls && msg.toolCalls.length > 0) this.renderToolCalls(el, msg.toolCalls.map((t) => ({ ...t, done: true })));

    const contentEl = el.createDiv({ cls: "gstack-bar2-msg-content" });
    if (visible) await MarkdownRenderer.render(this.config.app, visible, contentEl, this.sourcePathFor(session), this);

    if (msg.status === "partial" || msg.status === "stopped") {
      el.createDiv({
        cls: "gstack-bar2-msg-status gstack-bar2-msg-warning",
        text: msg.errorText || (msg.status === "stopped" ? "(stopped)" : "(incomplete)"),
      });
    }
    if (visible) this.renderActionButtons(el, visible, isLast && !busy);
    else if (isLast && !busy) this.renderRetryAction(el, "Regenerate");

    // ASK form: derived from the stored message, so it survives reloads and agent turns (A16).
    if (isLast && asks.length > 0 && !busy) {
      renderAskForm(el, asks, {
        app: this.config.app,
        component: this,
        sourcePath: this.sourcePathFor(session),
        onSubmit: (answer) => this.submitUserText(answer),
      });
    }
  }

  // Live bubble for the bound session's running turn (also after re-mounting
  // a window while the turn kept running in the background).
  private renderLiveTurn(s: TurnSnapshot, fromRender = false): void {
    if (this.destroyed || s.sessionId !== this.currentSessionId) return;
    // A full render is rebuilding the list: it draws the latest snapshot at the
    // end, so the bubble never lands between stored messages.
    if (this.renderInFlight && !fromRender) return;
    if (!this.streamingEl || !this.streamingEl.isConnected) {
      this.streamingEl = this.conversationEl.createDiv({
        cls: "gstack-bar2-msg gstack-bar2-msg-assistant gstack-bar2-msg-streaming",
      });
    }
    const el = this.streamingEl;
    el.empty();
    for (const w of s.warnings) el.createDiv({ cls: "gstack-bar2-msg-status gstack-bar2-msg-warning", text: `⚠ ${w}` });
    if (s.toolCalls.length > 0) this.renderToolCalls(el, s.toolCalls);
    const visible = stripAsksForStreaming(s.text);
    if (s.label === COMPACT_LABEL) {
      el.createSpan({ cls: "gstack-bar2-msg-status", text: "Compacting older messages…" });
    } else if (s.phase === "preparing" && !visible) {
      el.createSpan({ cls: "gstack-bar2-msg-status", text: s.label.startsWith("/") ? `Preparing ${s.label}…` : "Gathering note context…" });
    } else {
      el.createDiv({ cls: s.agent ? "gstack-bar2-agent-text" : "gstack-bar2-msg-content", text: visible });
    }
    this.scrollToBottom();
  }

  private renderToolCalls(parent: HTMLElement, calls: Array<ToolCall & { done: boolean }>): void {
    const toolsEl = parent.createDiv({ cls: "gstack-bar2-agent-tools" });
    for (const t of calls) {
      const mark = t.done ? (t.isError ? " ✕" : " ✓") : "";
      const line = toolsEl.createDiv({
        cls: "gstack-bar2-agent-tool-call" + (t.isError ? " gstack-bar2-agent-tool-error" : ""),
        text: `🔧 ${t.name}(${formatToolInput(t.input)})${mark}`,
      });
      if (t.done) line.title = t.output.length > 200 ? t.output.slice(0, 200) + "…" : t.output;
    }
  }

  private renderRetryAction(parent: HTMLElement, label: "Retry" | "Regenerate"): void {
    const actions = parent.createDiv({ cls: "gstack-bar2-msg-actions" });
    const btn = actions.createEl("button", { cls: "gstack-bar2-action-btn gstack-bar2-retry-btn", text: label });
    btn.addEventListener("click", () => void this.rerunLastTurn());
  }

  private renderActionButtons(parent: HTMLElement, content: string, withRegenerate: boolean): void {
    const actions = parent.createDiv({ cls: "gstack-bar2-msg-actions" });

    const insertBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Insert at cursor" });
    insertBtn.addEventListener("click", () => this.insertIntoNote(content, "cursor"));

    const appendBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Append" });
    appendBtn.addEventListener("click", () => this.insertIntoNote(content, "end"));

    const copyBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Copy" });
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(content);
        copyBtn.textContent = "Copied!";
      } catch {
        copyBtn.textContent = "Copy failed";
      }
      setTimeout(() => { copyBtn.textContent = "Copy"; }, 1500);
    });

    if (withRegenerate) {
      const regen = actions.createEl("button", { cls: "gstack-bar2-action-btn gstack-bar2-retry-btn", text: "Regenerate" });
      regen.addEventListener("click", () => void this.rerunLastTurn());
    }
  }

  // ── Toolbar / input ──────────────────────────────────────────────

  private buildToolbar(): void {
    if (this.embedded && this.config.onClose) {
      const backBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn gstack-bar2-toolbar-back", text: "←" });
      backBtn.title = "Back to chats (a running reply keeps going)";
      backBtn.setAttribute("aria-label", "Back to chats");
      backBtn.addEventListener("click", () => this.config.onClose?.());
    }

    this.titleEl = this.toolbar.createDiv({ cls: "gstack-bar2-toolbar-title", text: "ogstack" });

    const newBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn", text: "+ New chat" });
    newBtn.title = "Start a new conversation for the active note";
    newBtn.setAttribute("aria-label", "Start new chat");
    newBtn.addEventListener("click", () => void this.startNewChat());

    const compactBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn", text: "Compact ↑" });
    compactBtn.title = "Summarize older messages to save tokens (a backup is kept)";
    compactBtn.setAttribute("aria-label", "Compact conversation");
    compactBtn.addEventListener("click", () => void this.compactConversation());

    const saveBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn", text: "Save to note" });
    saveBtn.title = "Append the whole conversation as a markdown transcript to the bound note";
    saveBtn.setAttribute("aria-label", "Save chat to note");
    saveBtn.addEventListener("click", () => this.exportTranscript());

    if (!this.embedded) {
      const openSidebarBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn", text: "Open in sidebar" });
      openSidebarBtn.title = "Continue this chat in the right sidebar";
      openSidebarBtn.setAttribute("aria-label", "Open chat in sidebar");
      openSidebarBtn.addEventListener("click", () => this.openInSidebar());

      const closeBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn gstack-bar2-toolbar-close", text: "×" });
      closeBtn.title = "Hide";
      closeBtn.setAttribute("aria-label", "Close chat");
      closeBtn.addEventListener("click", () => this.hide());
    }
  }

  private updateTitle(): void {
    if (!this.titleEl) return;
    const session = this.currentSession();
    const baseTitle = session ? session.title || session.noteTitle : this.draft?.noteTitle ?? "ogstack";
    const scratch = session ? isScratchPath(session.notePath) : !!this.draft && isScratchPath(this.draft.notePath);
    const display = scratch && (baseTitle === "Scratch" || !baseTitle) ? "Scratch chat" : baseTitle || "ogstack";
    this.titleEl.empty();
    this.titleEl.createSpan({ text: display });
    if (session?.agentSkillName) {
      this.titleEl.createSpan({ text: ` · agent: /${session.agentSkillName}`, cls: "gstack-bar2-toolbar-agent-tag" });
    } else if (session?.skillName) {
      this.titleEl.createSpan({ text: ` · /${session.skillName}`, cls: "gstack-bar2-toolbar-agent-tag" });
    }
  }

  private async startNewChat(): Promise<void> {
    // A running turn keeps going in the background in its own chat.
    this.bindTo(null, this.draftForActiveNote());
    await this.renderConversation();
    this.inputEl.focus();
  }

  private async openInSidebar(): Promise<void> {
    const session = this.currentSession();
    if (!session) return;
    const workspace = this.config.app.workspace;
    const leaf = workspace.getRightLeaf(false);
    if (!leaf) return;
    await leaf.setViewState({ type: "ogstack-sidebar", active: true });
    workspace.revealLeaf(leaf);
  }

  private buildInputRow(): void {
    this.inputEl = this.inputRow.createEl("textarea", { cls: "gstack-bar2-input" }) as HTMLTextAreaElement;
    this.inputEl.placeholder = "Ask, /skill, or @[[note]]…";
    this.inputEl.rows = 1;
    this.inputEl.addEventListener("input", () => {
      this.autoResize();
      if (this.suggestDebounceTimer) clearTimeout(this.suggestDebounceTimer);
      this.suggestDebounceTimer = setTimeout(() => this.handleInputForSuggest(), 70);
    });
    this.inputEl.addEventListener("keydown", (e) => this.handleKeydown(e));

    this.sendBtn = this.inputRow.createEl("button", { cls: "gstack-bar2-send", text: "↑" }) as HTMLButtonElement;
    this.sendBtn.title = this.config.settings.sendKey === "mod-enter" ? "Send (Ctrl/Cmd+Enter)" : "Send (Enter)";
    this.sendBtn.setAttribute("aria-label", "Send message");
    this.sendBtn.addEventListener("click", () => void this.handleSend());

    this.stopBtn = this.inputRow.createEl("button", { cls: "gstack-bar2-stop", text: "■" }) as HTMLButtonElement;
    this.stopBtn.title = "Stop";
    this.stopBtn.setAttribute("aria-label", "Stop generation");
    this.stopBtn.style.display = "none";
    this.stopBtn.addEventListener("click", () => this.stopStream());

    this.inputEl.setAttribute("aria-label", "Chat message input");
  }

  private autoResize(): void {
    this.inputEl.style.height = "auto";
    this.inputEl.style.height = Math.min(this.inputEl.scrollHeight, 120) + "px";
  }

  // ── Keyboard ─────────────────────────────────────────────────────

  private isSendChord(e: KeyboardEvent): boolean {
    if (this.config.settings.sendKey === "mod-enter") return (e.metaKey || e.ctrlKey) && !e.shiftKey;
    return !e.shiftKey;
  }

  private handleKeydown(e: KeyboardEvent): void {
    // A40: Enter that confirms an IME composition must not send.
    if (e.key === "Enter" && (e.isComposing || e.keyCode === 229)) return;

    if (this.filteredEntries.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.selectedSuggestIdx = Math.min(this.selectedSuggestIdx + 1, this.filteredEntries.length - 1);
        this.updateSuggestSelection();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.selectedSuggestIdx = Math.max(this.selectedSuggestIdx - 1, 0);
        this.updateSuggestSelection();
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && this.selectedSuggestIdx >= 0) {
        e.preventDefault();
        this.applySuggestEntry(this.filteredEntries[this.selectedSuggestIdx]);
        return;
      }
      if (e.key === "Escape") { e.preventDefault(); this.hideSuggestPopup(); return; }
    }

    if (e.key === "Enter" && this.isSendChord(e)) {
      e.preventDefault();
      void this.handleSend();
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      if (this.isBusy()) this.stopStream();
      else this.hide();
    }
  }

  private handleInputForSuggest(): void {
    const cursor = this.inputEl.selectionStart ?? 0;
    const text = this.inputEl.value.slice(0, cursor);

    const slashMatch = text.match(/(?:^|[\s\n])(\/)([^\s]*)$/);
    if (slashMatch) {
      this.triggerPos = cursor - slashMatch[1].length - slashMatch[2].length;
      const q = slashMatch[2].toLowerCase();
      const entries: SuggestEntry[] = [...this.config.getSkills().values()]
        .filter((s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
        .slice(0, 8)
        .map((s) => ({ kind: "skill", skill: s }));
      this.renderSuggestPopup(entries);
      return;
    }

    const atMatch = text.match(/(?:^|[\s\n])@([^\s\n@]*)$/);
    if (atMatch) {
      this.triggerPos = cursor - 1 - atMatch[1].length;
      const q = atMatch[1].toLowerCase();
      const entries: SuggestEntry[] = this.config.app.vault.getFiles()
        .filter((f) => f.extension === "md" && f.basename.toLowerCase().includes(q))
        .slice(0, 8)
        .map((f) => ({ kind: "note", file: f }));
      this.renderSuggestPopup(entries);
      return;
    }

    this.hideSuggestPopup();
  }

  private renderSuggestPopup(entries: SuggestEntry[]): void {
    this.filteredEntries = entries;
    this.selectedSuggestIdx = entries.length > 0 ? 0 : -1;
    this.suggestPopup.empty();

    if (entries.length === 0) { this.suggestPopup.style.display = "none"; return; }

    this.suggestPopup.style.display = "";
    entries.forEach((entry, i) => {
      const item = this.suggestPopup.createDiv({ cls: "gstack-bar2-popup-item" + (i === this.selectedSuggestIdx ? " selected" : "") });
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(i === this.selectedSuggestIdx));
      if (entry.kind === "skill") {
        item.createEl("span", { text: `/${entry.skill.name}`, cls: "gstack-bar2-popup-name" });
        item.createEl("span", { text: entry.skill.description, cls: "gstack-bar2-popup-desc" });
      } else {
        item.createEl("span", { text: `@${entry.file.basename}`, cls: "gstack-bar2-popup-name gstack-bar2-popup-note" });
        item.createEl("span", { text: entry.file.path, cls: "gstack-bar2-popup-desc" });
      }
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.applySuggestEntry(entry);
      });
    });
  }

  private updateSuggestSelection(): void {
    this.suggestPopup.querySelectorAll(".gstack-bar2-popup-item").forEach((el, i) => {
      const isSel = i === this.selectedSuggestIdx;
      el.classList.toggle("selected", isSel);
      el.setAttribute("aria-selected", String(isSel));
    });
  }

  private applySuggestEntry(entry: SuggestEntry): void {
    const before = this.inputEl.value.slice(0, this.triggerPos);
    const after = this.inputEl.value.slice(this.inputEl.selectionStart ?? this.inputEl.value.length);
    if (entry.kind === "skill") {
      this.inputEl.value = before + `/${entry.skill.name} ` + after;
    } else {
      this.inputEl.value = before + `[[${entry.file.basename}]]` + after;
    }
    this.hideSuggestPopup();
    this.inputEl.focus();
    this.autoResize();
  }

  private hideSuggestPopup(): void {
    this.suggestPopup.style.display = "none";
    this.filteredEntries = [];
    this.selectedSuggestIdx = -1;
  }

  // ── State (derived, A28) ─────────────────────────────────────────

  private computeState(): BarState {
    if (this.isBusy()) return "streaming";
    const session = this.currentSession();
    if (isAwaitingAnswer(session)) return "waiting-ask";
    const last = session?.messages[session.messages.length - 1];
    if (last?.role === "assistant" && last.status === "error") return "error";
    if (this.reporterState) return this.reporterState;
    return last ? "done" : "idle";
  }

  private applyState(): void {
    if (this.destroyed) return;
    const state = this.computeState();
    const busy = this.isBusy();
    this.card.dataset.state = state;
    this.stopBtn.style.display = busy ? "" : "none";
    this.sendBtn.style.display = busy ? "none" : "";

    const session = this.currentSession();
    const hasConvo = !!session && session.messages.length > 0;
    this.toolbar.style.display = "";
    this.conversationEl.style.display = "";
    if (hasConvo) this.card.classList.add("has-conversation");
    else this.card.classList.remove("has-conversation");

    if (busy !== this.lastBusy) {
      this.lastBusy = busy;
      this.config.onStreamingChange?.(busy, this.registry.get(this.currentSessionId)?.snapshot.label ?? this.sessionLabel());
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────

  private scrollToBottom(): void {
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 0);
    raf(() => {
      this.conversationEl.scrollTop = this.conversationEl.scrollHeight;
    });
  }

  private appendStatusMessage(text: string, isError = false): HTMLElement {
    const el = this.conversationEl.createDiv({
      cls: "gstack-bar2-msg gstack-bar2-msg-status" + (isError ? " gstack-bar2-msg-error" : ""),
      text,
    });
    this.scrollToBottom();
    return el;
  }

  private async exportTranscript(): Promise<void> {
    const session = this.currentSession();
    if (!session || session.messages.length === 0) {
      new Notice("ogstack: nothing to save — this chat is empty");
      return;
    }

    const title = session.title || session.noteTitle || "Chat";
    const stamp = new Date(session.updatedAt ?? Date.now()).toLocaleString();
    const lines: string[] = [`## ogstack chat — ${title}`, `*${stamp}*`, ""];

    for (const msg of session.messages) {
      if (msg.role === "user") {
        lines.push("**You:**", "", msg.content.trim(), "");
        continue;
      }
      if (msg.status === "error") continue;
      lines.push("**Assistant:**", "");
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        lines.push("```text");
        for (const t of msg.toolCalls) {
          lines.push(`${t.isError ? "✕" : "✓"} ${t.name}(${formatToolInputForLog(t.input)})`);
        }
        lines.push("```", "");
      }
      const visible = stripAsks(msg.content).trim();
      if (visible) lines.push(visible, "");
      if (msg.status === "partial" || msg.status === "stopped") lines.push(`*(${msg.errorText || msg.status})*`, "");
    }

    await this.insertIntoNote(lines.join("\n").trimEnd() + "\n", "end");
  }

  // Route insert/append to the note the chat session is bound to, NOT whatever
  // note happens to be focused right now.
  private async insertIntoNote(content: string, mode: "cursor" | "end"): Promise<void> {
    const session = this.currentSession();
    const targetPath = session ? session.boundNotePath ?? session.notePath : undefined;
    const isScratch = isScratchPath(targetPath);

    let editor: import("obsidian").Editor | null = null;
    let openedTargetNote = false;

    if (!isScratch && targetPath) {
      const targetFile = this.config.app.vault.getAbstractFileByPath(targetPath);
      if (targetFile instanceof TFile) {
        const activeView = this.config.app.workspace.getActiveViewOfType(MarkdownView);
        if (activeView && activeView.file?.path === targetPath) {
          editor = activeView.editor;
        } else {
          const leaf = this.config.app.workspace.getLeaf(false);
          try {
            await leaf.openFile(targetFile);
            openedTargetNote = true;
            const reopenedView = this.config.app.workspace.getActiveViewOfType(MarkdownView);
            editor = reopenedView?.editor ?? null;
          } catch {
            editor = null;
          }
        }
      }
    }

    if (!editor) {
      editor = this.config.app.workspace.getActiveViewOfType(MarkdownView)?.editor ?? null;
    }

    if (!editor) {
      try {
        await navigator.clipboard.writeText(content);
        new Notice("ogstack: no editor open — content copied to clipboard");
      } catch {
        new Notice("ogstack: no editor open and the clipboard is unavailable");
      }
      return;
    }

    if (mode === "cursor") {
      editor.replaceRange(content, editor.getCursor());
    } else {
      const lastLine = editor.lastLine();
      const lastLineLen = editor.getLine(lastLine).length;
      const insert = (lastLineLen > 0 ? "\n\n" : "") + content;
      editor.replaceRange(insert, { line: lastLine, ch: lastLineLen });
    }

    if (openedTargetNote && !isScratch && targetPath) {
      const name = targetPath.split("/").pop()?.replace(/\.md$/, "") ?? targetPath;
      new Notice(`ogstack: inserted into ${name}`);
    }
  }

  // ── Compaction (A7/A15) ──────────────────────────────────────────

  private maybePromptCompaction(): void {
    const tokens = sessionTokens(this.currentSession());
    if (tokens < this.config.settings.compactionThreshold) return;
    if (this.toolbar.querySelector(".gstack-bar2-compact-prompt")) return;

    const prompt = this.toolbar.createDiv({ cls: "gstack-bar2-compact-prompt" });
    prompt.createSpan({ text: `Chat is getting long (~${tokens} tokens).` });
    const yes = prompt.createEl("button", { cls: "gstack-bar2-toolbar-btn mod-cta", text: "Compact" });
    yes.addEventListener("click", async () => {
      prompt.remove();
      await this.compactConversation();
    });
    const dismiss = prompt.createEl("button", { cls: "gstack-bar2-toolbar-btn", text: "Dismiss" });
    dismiss.addEventListener("click", () => prompt.remove());
  }

  async compactConversation(): Promise<void> {
    const session = this.currentSession();
    if (!session || !splitForCompaction(session.messages)) {
      new Notice("ogstack: nothing to compact yet — a chat needs at least 4 messages.");
      return;
    }
    if (this.isBusy()) {
      new Notice("ogstack: wait for the current reply to finish before compacting.");
      return;
    }
    const job = this.registry.begin(session.id, COMPACT_LABEL);
    if (!job) return;
    try {
      if (!this.checkReady()) return;
      if (!(await this.ensureDisclosure())) return;
      const result = await compactSession(
        { app: this.config.app, settings: this.config.settings, store: this.config.chatStore },
        job,
        session.id
      );
      new Notice(
        result.ok
          ? `ogstack: compacted ${result.removed} older messages (backup: ${result.backupPath})`
          : `ogstack: chat not compacted — ${result.reason}`
      );
    } catch (err) {
      new Notice(`ogstack: chat not compacted — ${describeProviderError(err)}`);
    } finally {
      this.registry.end(job);
      if (!this.destroyed) {
        this.renderSig = "";
        void this.renderConversation();
      }
    }
  }
}

// ── Helpers ──────────────────────────────────────────────────────────

type SuggestEntry =
  | { kind: "skill"; skill: Skill }
  | { kind: "note"; file: TFile };

export function formatToolInputForLog(input: Record<string, unknown>): string {
  const keys = Object.keys(input);
  if (keys.length === 0) return "";
  return keys
    .map((k) => {
      const v = input[k];
      const s = typeof v === "string" ? truncateForLog(v, 40) : JSON.stringify(v);
      return `${k}=${s}`;
    })
    .join(", ");
}

export function truncateForLog(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n - 1) + "…";
}

export function formatToolInput(input: Record<string, unknown>): string {
  const keys = Object.keys(input);
  if (keys.length === 0) return "";
  return keys
    .map((k) => {
      const v = input[k];
      const display = typeof v === "string" ? truncate(v, 60) : JSON.stringify(v);
      return `${k}=${display}`;
    })
    .join(", ");
}

export function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
