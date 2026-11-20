import { App, MarkdownRenderer, Component, Notice, TFile } from "obsidian";
import type { Skill } from "./skill-loader";
import type { GStackSettings } from "./settings";
import type { ProgressReporter } from "./floating-input";
import { SCRATCH_NOTE_PATH } from "./chat-store";
import type { ChatStore, ChatSession, ChatMessage } from "./chat-store";
import { resolveMentionsDetailed } from "./mention-resolver";
import { hasCredentials } from "./credentials";
import { isExcluded } from "./privacy";
import type { SkillRuntime } from "./agent/runtime";
import { describeProviderError } from "./providers/errors";
import { ensureCloudDisclosure, CloudDisclosurePlugin } from "./welcome-modal";
import type { WriteConfirmInfo } from "./tools/vault-tools";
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
import { ActivityState, AGENT_NO_TEXT, executeTurn, previewTurnContext, sessionSkill, TurnDeps, TurnOutcome, turnRuntime } from "./chat/turn-runner";
import { priceTooltip } from "./chat/pricing";
import { defangMarkdown, neutralizeRendered } from "./chat/render-safety";
import { messageActivityFor, renderActivityRows, renderToolCallDetails, retryStatus } from "./chat/tool-details";
import { billingBadge } from "./chat/cli-session";
import { autosizeTextarea } from "./chat/autosize";
import { mountAttachControl, renderSentAttachments } from "./chat/attachments-ui";
import type { AttachControl } from "./chat/attachments-ui";
import { imageProblemFor, saveImageAttachments } from "./chat/attachments";
import {
  contextChipLabel,
  contextReportFor,
  ContextReport,
  mentionProblems,
  renderContextPanel,
  runInfoFor,
  runInfoLabel,
} from "./chat/context-report";
import { modalWriteConfirmer } from "./chat/write-approval";
import { writeReplyToNote, WriteMode } from "./chat/note-writer";
import { clampBox } from "./chat/geometry";
import { buildSessionMenuModel, renderSessionMenu } from "./chat/session-menu";
import { FORK_BUSY_NOTICE, findMessageIndex, forkSession } from "./chat/fork";

// Pure helpers live in src/chat/; re-exported for existing importers.
export { extractAsks, stripAsks, parseAskBody, isOtherLikeOption, stripAsksForStreaming } from "./chat/asks";
export type { AskSpec } from "./chat/asks";
export { isLocalOrCliProvider } from "./credentials";

// AGENT SEE: docs/modules/ui-system.md (window binding, turn lifecycle, ASK,
// rendering, context chip, safety), docs/ui/layout-system.md (geometry).
// AGENT NOTE: a window never holds prompt/skill state. Everything a turn needs
// is read from the stored session at send time (src/chat/turn-runner.ts).
// AGENT NOTE: assistant markdown is always rendered through renderSafeMarkdown
// (defang + neutralize, A49). Never call MarkdownRenderer.render on model
// output directly.

// ── Types ────────────────────────────────────────────────────────────

type BarState = "idle" | "streaming" | "waiting-ask" | "done" | "error";

/** What the chat needs from the plugin: disclosure memory (A32) and status-bar activity (A86). */
export interface ChatHostPlugin extends CloudDisclosurePlugin {
  setActivity?(state: ActivityState, label?: string): void;
  /** Debounced settings write (preferred over saveSettings for background updates). */
  scheduleSaveSettings?(): void;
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
  // When provided, BarChat mounts into this element instead of activeDocument.body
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
  /**
   * Floating bar: open the sidebar on this chat (undefined = a draft for the
   * note). The bar hides itself afterwards (A44). Without it the bar reuses an
   * existing sidebar leaf and calls its `openSession(id)` when present.
   */
  openSidebar?: (sessionId?: string) => void | Promise<void>;
  /** Asked before every agent write. Defaults to the diff-preview dialog (A50). */
  confirmWrite?: (info: WriteConfirmInfo, signal: AbortSignal) => Promise<boolean>;
  /**
   * Embedded host: "New chat" asks the host instead of re-binding this window
   * (the sidebar opens a new chat tab). Without it the window starts a draft itself.
   */
  onNewChat?: () => void;
  /**
   * Called with a new fork's session id ("Fork from here", A24). The sidebar
   * opens it in a tab; without it this window switches to the fork.
   */
  onFork?: (sessionId: string) => void | Promise<void>;
}

const COMPACT_LABEL = "compacting";
const SIDEBAR_VIEW_TYPE = "ogstack-sidebar"; // src/sidebar-view.ts (not imported: it imports this file)
const STICK_THRESHOLD_PX = 48;
const PREVIEW_DELAY_MS = 250;
// Markdown in the streaming bubble is re-rendered at most this often (A38).
export const LIVE_RENDER_MS = 250;

let barSeq = 0;

interface RenderedMessage {
  key: string;
  el: HTMLElement;
  comp: Component;
}

// The streaming bubble. `body` holds throttled markdown for `renderedText`;
// `tail` shows the plain text that arrived since, until the next render.
interface LiveBubble {
  text: HTMLElement;
  body: HTMLElement;
  tail: HTMLElement;
  warnings: HTMLElement;
  tools: HTMLElement;
  status: HTMLElement;
  shown: string;
  renderedText: string;
  toolSig: string;
  warnCount: number;
  lastRenderAt: number;
  timer: number | null;
  rendering: boolean;
  comp: Component | null;
  observer: MutationObserver | null;
}

interface PendingEdit {
  sessionId: string;
  index: number;
  original: string;
}

// ── BarChat: conversation surface (floating bar and sidebar) ─────────

export class BarChat extends Component implements ProgressReporter {
  private readonly uid = `gstack-bar-${++barSeq}`;
  // DOM
  private container: HTMLElement;
  private card: HTMLElement;
  private conversationWrap: HTMLElement;
  private conversationEl: HTMLElement;
  private jumpPill: HTMLButtonElement;
  private inputRow: HTMLElement;
  private inputEl!: HTMLTextAreaElement;
  private sendBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private attach!: AttachControl;
  private suggestPopup: HTMLElement;
  private toolbar: HTMLElement;
  private titleEl!: HTMLElement;
  private sessionBtn!: HTMLButtonElement;
  private sessionMenu: HTMLElement | null = null;
  private chipsEl: HTMLElement;
  private contextPanel: HTMLElement;
  private editBanner: HTMLElement;
  private streamingEl: HTMLElement | null = null;
  private live: LiveBubble | null = null;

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
  private mentionWarnings: { sessionId: string; lines: string[] } | null = null;
  private pendingEdit: PendingEdit | null = null;

  // Context chip (A31): window-local backlinks toggle and the last preview.
  private includeBacklinks = false;
  private includeTags = false;
  private includeFolderSiblings = false;
  private preview: { key: string; report: ContextReport } | null = null;
  private previewTimer: number | null = null;
  private previewSeq = 0;
  private contextOpen = false;
  private liveContext: ContextReport | null = null;

  // Incremental conversation rendering (A38)
  private rendered: { sessionId: string | null; msgs: RenderedMessage[] } = { sessionId: null, msgs: [] };
  private stick = true;

  // Suggestions
  private filteredEntries: SuggestEntry[] = [];
  private selectedSuggestIdx = -1;
  private triggerPos = -1;
  private suggestDebounceTimer: number | null = null;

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

    this.container = createDiv();
    this.container.className = "gstack-bar2-container" + (this.embedded ? " embedded" : "");

    this.suggestPopup = createDiv();
    this.suggestPopup.className = "gstack-bar2-popup";
    this.suggestPopup.id = `${this.uid}-suggest`;
    this.suggestPopup.classList.add("gstack-hidden");
    this.suggestPopup.setAttribute("role", "listbox");
    this.suggestPopup.setAttribute("aria-label", "Skill and note suggestions");

    this.card = createDiv();
    this.card.className = "gstack-bar2-card" + (this.embedded ? " embedded" : "");

    this.toolbar = createDiv();
    this.toolbar.className = "gstack-bar2-toolbar";
    this.buildToolbar();
    this.card.appendChild(this.toolbar);

    this.chipsEl = this.card.createDiv({ cls: "gstack-bar2-chips" });
    this.contextPanel = this.card.createDiv({ cls: "gstack-bar2-context-panel" });
    this.contextPanel.id = `${this.uid}-context`;
    this.contextPanel.classList.add("gstack-hidden");

    this.conversationWrap = this.card.createDiv({ cls: "gstack-bar2-conversation-wrap" });
    this.conversationEl = this.conversationWrap.createDiv({ cls: "gstack-bar2-conversation" });
    // A85: the conversation is a log; screen readers announce new messages,
    // and aria-busy holds announcements while a reply streams.
    this.conversationEl.setAttribute("role", "log");
    this.conversationEl.setAttribute("aria-live", "polite");
    this.conversationEl.setAttribute("aria-relevant", "additions");
    this.conversationEl.setAttribute("aria-label", "Conversation");
    this.conversationEl.addEventListener("scroll", () => this.onConversationScroll());
    this.jumpPill = this.conversationWrap.createEl("button", { cls: "gstack-bar2-jump-latest", text: "Jump to latest ↓" });
    this.jumpPill.classList.add("gstack-hidden");
    this.jumpPill.addEventListener("click", () => {
      this.stick = true;
      this.scrollToBottom(true);
    });

    this.editBanner = this.card.createDiv({ cls: "gstack-bar2-edit-banner" });
    this.editBanner.classList.add("gstack-hidden");

    this.inputRow = createDiv();
    this.inputRow.className = "gstack-bar2-input-row";
    this.buildInputRow();
    this.inputRow.appendChild(this.suggestPopup);
    this.card.appendChild(this.inputRow);

    this.container.appendChild(this.card);
    (config.host ?? activeDocument.body).appendChild(this.container);

    // A39: Escape works anywhere in the window, not only in the textarea.
    this.container.addEventListener("keydown", (e) => this.onContainerKeydown(e));

    if (this.embedded) this.container.classList.add("visible");
    else this.setHiddenState(true);

    // A77: the window is a loaded Component so per-message render children
    // and registered listeners are cleaned up on unload.
    this.load();

    if (!this.embedded) {
      this.installDragHandle();
      this.installResizePersistence();
      this.restoreGeometry();
      this.registerDomEvent(window, "resize", () => this.clampToViewport());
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

    this.renderChips();
    this.applyState();
  }

  onunload(): void {
    this.destroy();
  }

  // ── Public API ───────────────────────────────────────────────────

  show(): void {
    this.setHiddenState(false);
    if (!this.embedded) {
      if (!this.config.settings.barGeometry && this.hasCustomGeometry()) this.resetGeometry();
      this.clampToViewport();
    }
    // Re-sync on every show (A1): a bar hidden on note A and re-opened on
    // note B must show B's chat, not keep sending into A's.
    if (this.followLeaf) void this.syncToActiveNote();
    else void this.renderConversation();
    this.schedulePreview();
  }

  hide(): void {
    if (this.embedded) return;
    this.setHiddenState(true);
    this.hideSuggestPopup();
    this.closeSessionMenu(false);
  }

  focusInput(): void {
    this.show();
    window.setTimeout(() => this.inputEl.focus(), 50);
  }

  isVisible(): boolean {
    return this.container.classList.contains("visible");
  }

  /** Bind this window to a stored session (sidebar list, reload, chat picker). */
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
    // A79: "Reset bar position" clears settings.barGeometry; follow it live.
    if (!this.embedded && !settings.barGeometry && this.hasCustomGeometry()) this.resetGeometry();
    this.sendBtn.title = settings.sendKey === "mod-enter" ? "Send (Ctrl/Cmd+Enter)" : "Send (Enter)";
    this.renderChips();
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
    if (this.suggestDebounceTimer) window.clearTimeout(this.suggestDebounceTimer);
    if (this.previewTimer) window.clearTimeout(this.previewTimer);
    this.dropLive();
    this.resizeObserver?.disconnect();
    this.dragCleanup?.();
    this.closeSessionMenu(false);
    this.attach?.destroy();
    this.clearRendered();
    this.container.remove();
    // The floating bar is destroyed only on plugin unload: stop running turns
    // (each saves what it has, marked as interrupted). An embedded window that
    // closes (sidebar back arrow) leaves its turn running in the background (A17).
    if (!this.embedded) this.registry.stopAll("unload");
    this.unload();
  }

  // ── Visibility (A41) ─────────────────────────────────────────────

  private setHiddenState(hidden: boolean): void {
    this.container.classList.toggle("visible", !hidden);
    if (this.embedded) return;
    // Hidden = out of the tab order and the accessibility tree.
    if (hidden) {
      this.container.setAttribute("inert", "");
      this.container.setAttribute("aria-hidden", "true");
    } else {
      this.container.removeAttribute("inert");
      this.container.removeAttribute("aria-hidden");
    }
    (this.container as HTMLElement & { inert?: boolean }).inert = hidden;
  }

  // ── Drag-to-reposition + resize persistence (floating mode only, A79) ──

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
      this.pinPosition(rect.left, rect.top);
      this.toolbar.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragStart) return;
      const cardRect = this.card.getBoundingClientRect();
      const box = clampBox(
        { left: dragStart.left + e.clientX - dragStart.x, top: dragStart.top + e.clientY - dragStart.y, width: cardRect.width, height: cardRect.height },
        window.innerWidth,
        window.innerHeight
      );
      this.container.style.left = `${box.left}px`;
      this.container.style.top = `${box.top}px`;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragStart) return;
      dragStart = null;
      this.container.classList.remove("dragging");
      try { this.toolbar.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
      this.persistGeometry();
    };

    this.toolbar.addEventListener("pointerdown", onPointerDown);
    this.toolbar.addEventListener("pointermove", onPointerMove);
    this.toolbar.addEventListener("pointerup", onPointerUp);
    this.toolbar.addEventListener("pointercancel", onPointerUp);

    this.dragCleanup = () => {
      this.toolbar.removeEventListener("pointerdown", onPointerDown);
      this.toolbar.removeEventListener("pointermove", onPointerMove);
      this.toolbar.removeEventListener("pointerup", onPointerUp);
      this.toolbar.removeEventListener("pointercancel", onPointerUp);
    };
  }

  private installResizePersistence(): void {
    if (typeof ResizeObserver === "undefined") return;
    let persistTimer: number | null = null;
    this.resizeObserver = new ResizeObserver(() => {
      // Only a user resize (the CSS grip writes inline width/height) is saved;
      // layout changes and resets are not (A79).
      if (!this.card.style.width && !this.card.style.height) return;
      this.container.style.width = `${this.card.getBoundingClientRect().width}px`;
      if (persistTimer) window.clearTimeout(persistTimer);
      persistTimer = window.setTimeout(() => this.persistGeometry(), 200);
    });
    this.resizeObserver.observe(this.card);
    this.register(() => {
      if (persistTimer) window.clearTimeout(persistTimer);
    });
  }

  private pinPosition(left: number, top: number): void {
    this.container.style.left = `${left}px`;
    this.container.style.top = `${top}px`;
    this.container.classList.add("gstack-bar2-pinned");
  }

  private hasCustomGeometry(): boolean {
    return !!(this.container.style.left || this.card.style.width || this.card.style.height);
  }

  /** Back to the CSS default place and size (settings "Reset bar position"). */
  resetGeometry(): void {
    for (const p of ["left", "top", "bottom", "transform", "width"] as const) this.container.style[p] = "";
    this.card.style.width = "";
    this.card.style.height = "";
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
    const box = clampBox(geom, window.innerWidth, window.innerHeight);
    this.pinPosition(box.left, box.top);
    if (geom.width > 200 && geom.height > 120) {
      this.card.style.width = `${box.width}px`;
      this.card.style.height = `${box.height}px`;
      this.container.style.width = `${box.width}px`;
    }
  }

  /** Keep the floating bar fully on screen (window resize, show) (A79). */
  clampToViewport(): void {
    if (this.embedded || !this.hasCustomGeometry()) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardRect = this.card.getBoundingClientRect();
    const width = parseFloat(this.card.style.width) || cardRect.width;
    const height = parseFloat(this.card.style.height) || cardRect.height;
    if (this.card.style.width || this.card.style.height) {
      const sized = clampBox({ left: 0, top: 0, width, height }, vw, vh);
      if (this.card.style.width) {
        this.card.style.width = `${sized.width}px`;
        this.container.style.width = `${sized.width}px`;
      }
      if (this.card.style.height) this.card.style.height = `${sized.height}px`;
    }
    if (this.container.style.left) {
      const rect = this.container.getBoundingClientRect();
      const left = parseFloat(this.container.style.left);
      const top = parseFloat(this.container.style.top);
      const box = clampBox(
        { left: Number.isFinite(left) ? left : rect.left, top: Number.isFinite(top) ? top : rect.top, width: cardRect.width || width, height: cardRect.height || height },
        vw,
        vh
      );
      this.pinPosition(box.left, box.top);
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
    this.setHiddenState(false);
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
      skill,
      label: `/${skill.name}`,
      fromInput: typed !== undefined,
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
    const changed = sessionId !== this.currentSessionId || (!sessionId && draft?.notePath !== this.draft?.notePath);
    this.currentSessionId = sessionId;
    this.draft = sessionId ? null : draft;
    this.reporterState = null;
    if (this.turnNotes && this.turnNotes.sessionId !== sessionId) this.turnNotes = null;
    if (this.pendingEdit && this.pendingEdit.sessionId !== sessionId) this.cancelEdit();
    this.renderSig = "";
    this.attachJob();
    this.updateTitle();
    if (changed) {
      this.stick = true;
      this.renderChips();
      this.schedulePreview();
    }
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
    this.schedulePreview();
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
    this.renderChips();
    if (this.signature() === this.renderSig) {
      this.updateTitle();
      return;
    }
    void this.renderConversation();
  }

  private onRegistryChange(sessionId: string): void {
    if (this.destroyed || sessionId !== this.currentSessionId) return;
    this.attachJob();
    // A turn that ran across a note switch skipped the leaf change (syncToActiveNote is
    // a no-op while busy); once it ends, follow the note that is open now.
    if (this.followLeaf && !this.isBusy() && this.isVisible()) {
      void this.syncToActiveNote();
      return;
    }
    void this.renderConversation();
  }

  private jobSeen = new WeakMap<TurnJob, number>();

  private attachJob(): void {
    this.jobUnsubscribe?.();
    this.jobUnsubscribe = null;
    const job = this.registry.get(this.currentSessionId);
    if (!job) return;
    this.jobSeenAt(job);
    this.jobUnsubscribe = job.subscribe((s) => this.renderLiveTurn(s));
  }

  /** When this window first saw `job` (messages saved after it belong to it). */
  private jobSeenAt(job: TurnJob): number {
    let t = this.jobSeen.get(job);
    if (t === undefined) {
      t = Date.now();
      this.jobSeen.set(job, t);
    }
    return t;
  }

  private currentSession(): ChatSession | undefined {
    if (!this.currentSessionId) return undefined;
    return this.config.chatStore.getSession(this.currentSessionId);
  }

  private bindingNote(): { notePath: string; noteTitle: string } {
    const s = this.currentSession();
    if (s) return { notePath: s.notePath, noteTitle: s.noteTitle };
    if (this.draft) return this.draft;
    return this.draftForActiveNote();
  }

  // ── Send pipeline (one dispatcher for typed text, skills and ASK answers) ──

  private async handleSend(): Promise<void> {
    const raw = this.inputEl.value;
    const text = raw.trim();
    if ((!text && this.attach.count() === 0) || this.isBusy()) return;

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
    const ok = await this.submitUserText(text, { fromInput: true });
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
    const app = this.config.app;
    return {
      app,
      settings: this.config.settings,
      store: this.config.chatStore,
      getSkills: this.config.getSkills,
      setActivity: plugin?.setActivity ? (s, l) => plugin.setActivity?.(s, l) : undefined,
      confirmWrite: this.config.confirmWrite ?? ((info, signal) => modalWriteConfirmer(app, signal)(info)),
      // Settings changed by a turn (CLI billing memory) go through the plugin's writer.
      saveSettings: plugin
        ? () => {
            if (plugin.scheduleSaveSettings) plugin.scheduleSaveSettings();
            else void plugin.saveSettings();
          }
        : undefined,
    };
  }

  /**
   * Provider, model, key and caps the next turn uses: the skill's frontmatter
   * overrides (the skill being started, else the session's skill) over the
   * settings (A26). Null (with a Notice) when the skill names an unknown provider.
   */
  private runtimeFor(skill?: Skill | null): SkillRuntime | null {
    try {
      const s = this.currentSession();
      // undefined = the session's own skill; null = no skill (main provider).
      return turnRuntime(this.config.settings, skill !== undefined ? skill : s ? sessionSkill(s, this.config.getSkills()) : null);
    } catch (err) {
      new Notice(`ogstack: ${(err as Error).message}`);
      return null;
    }
  }

  /** Same as runtimeFor, but quiet: for chips and tooltips. */
  private chipRuntime(): { provider: string; model: string; overridden: boolean } {
    try {
      const s = this.currentSession();
      const rt = turnRuntime(this.config.settings, s ? sessionSkill(s, this.config.getSkills()) : null);
      return { provider: rt.provider, model: rt.model, overridden: rt.overridden };
    } catch {
      const p = this.config.settings.provider;
      return { provider: p, model: "", overridden: false };
    }
  }

  // The cloud notice names the provider this turn really uses (a skill may
  // switch provider); the "accepted" flag still lands on the real settings.
  private async ensureDisclosure(runtime: SkillRuntime): Promise<boolean> {
    const settings = this.config.settings;
    const plugin: CloudDisclosurePlugin = this.config.plugin ?? {
      app: this.config.app,
      settings,
      saveSettings: async () => undefined,
    };
    if (runtime.provider === settings.provider) return ensureCloudDisclosure(plugin);
    const host: CloudDisclosurePlugin = {
      app: plugin.app,
      saveSettings: () => plugin.saveSettings(),
      settings: new Proxy(plugin.settings, {
        get: (t, k, r) => (k === "provider" ? runtime.provider : Reflect.get(t, k, r) as unknown),
      }),
    };
    return ensureCloudDisclosure(host);
  }

  private checkReady(runtime: SkillRuntime): boolean {
    if (!hasCredentials(this.config.settings, runtime.provider)) {
      new Notice(`ogstack: add your ${runtime.provider} API key in Settings → ogstack`);
      return false;
    }
    return true;
  }

  private turnOptions(): { includeBacklinks: boolean; includeTags: boolean; includeFolderSiblings: boolean } {
    return { includeBacklinks: this.includeBacklinks, includeTags: this.includeTags, includeFolderSiblings: this.includeFolderSiblings };
  }

  /**
   * Save `text` as the user's turn in the bound chat and run the reply. The
   * session lock is taken synchronously before any await when the chat exists
   * (A9: double send). Returns true when the user message was saved.
   */
  private async submitUserText(
    text: string,
    opts: { label?: string; skill?: Skill; prepare?: (sessionId: string) => Promise<void>; fromInput?: boolean } = {}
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
    this.stick = true;
    this.applyState();
    let persisted = false;
    try {
      const runtime = this.runtimeFor(opts.skill);
      if (!runtime || !this.checkReady(runtime)) return false;
      if (!(await this.ensureDisclosure(runtime))) {
        new Notice("ogstack: not sent — notes are only sent to a cloud provider after you accept the notice.");
        return false;
      }
      // Images go only with typed messages, and only to providers that can take them.
      const images = opts.fromInput ? this.attach.images() : [];
      const imageProblem = imageProblemFor(runtime.provider, images);
      if (imageProblem) {
        new Notice(`ogstack: ${imageProblem}`);
        return false;
      }
      const session = existing ?? (await this.createBoundSession());
      if (!job) {
        job = this.registry.begin(session.id, label);
        if (!job) return false;
      }
      if (this.currentSessionId === session.id) this.attachJob();
      if (opts.prepare) await opts.prepare(session.id);
      if (opts.fromInput) await this.applyPendingEdit(session.id);
      await this.rememberMentionsIn(session.id, text);
      const attachments = images.length > 0 ? await saveImageAttachments(this.config.app.vault, session.id, images) : [];
      await this.config.chatStore.addMessage(session.id, "user", text, undefined, attachments.length > 0 ? { attachments } : undefined);
      if (images.length > 0) this.attach.clear();
      persisted = true;
      this.sending = false;
      const outcome = await executeTurn(this.turnDeps(), job, { sessionId: session.id, ...this.turnOptions() });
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
    this.stick = true;
    try {
      const runtime = this.runtimeFor();
      if (!runtime || !this.checkReady(runtime)) return;
      if (!(await this.ensureDisclosure(runtime))) return;
      await dropTrailingAssistant(this.config.chatStore, session.id);
      const outcome = await executeTurn(this.turnDeps(), job, { sessionId: session.id, ...this.turnOptions() });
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
    this.renderChips();
    // Auto-insert (settings.autoInsertReplies) runs after the render so its status line survives it.
    void this.renderConversation().then(() => this.maybeAutoInsert(sessionId, outcome));
    if (outcome.status === "ok" || outcome.status === "partial") this.maybePromptCompaction();
    if (sessionId === this.currentSessionId) this.refocusInput();
  }

  /**
   * settings.autoInsertReplies: append a finished, successful reply to the
   * chat's own note without opening it (A78 writer, with its undo). Never for
   * error / partial / stopped replies, ASK questions or tool-only placeholders,
   * scratch chats, skills that already auto-insert at the cursor, or a note
   * excluded by the privacy settings.
   */
  private async maybeAutoInsert(sessionId: string, outcome: TurnOutcome): Promise<void> {
    const settings = this.config.settings;
    if (!settings.autoInsertReplies || this.destroyed) return;
    if (outcome.status !== "ok" || !outcome.persisted) return;
    const session = this.config.chatStore.getSession(sessionId);
    if (!session) return;
    const last = session.messages[session.messages.length - 1];
    if (!last || last.role !== "assistant" || (last.status && last.status !== "ok")) return;
    if (extractAsks(last.content).length > 0) return;
    if (sessionSkill(session, this.config.getSkills())?.autoInsert) return;
    const target = session.boundNotePath ?? session.notePath;
    if (isScratchPath(target)) return;
    const file = this.config.app.vault.getAbstractFileByPath(target);
    if (!(file instanceof TFile) || isExcluded(this.config.app, file, settings)) return;
    const content = stripAsks(last.content).trim();
    if (!content || content === AGENT_NO_TEXT) return;
    await this.insertIntoNote(content, "end", "Auto-inserted: ");
  }

  // A39: give the keyboard back after a reply, unless the user moved on.
  private refocusInput(): void {
    if (!this.isVisible()) return;
    const active = activeDocument.activeElement;
    if (!active || active === activeDocument.body || this.container.contains(active)) {
      if (!(active?.instanceOf(HTMLElement) && active.closest(".gstack-bar2-ask"))) this.inputEl.focus();
    }
  }

  // A5/A24: remember every resolved [[mention]] on the session (re-injected
  // every turn), and show the ones that failed as warning chips.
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
    const lines = mentionProblems({ unresolvedMentions: r.unresolved, excludedMentions: r.excluded, skippedMentions: r.skipped });
    this.mentionWarnings = lines.length > 0 ? { sessionId, lines } : null;
    this.renderChips();
  }

  private stopStream(): void {
    // Only signals the turn; the UI stays busy until the turn actually exits (A9).
    this.registry.get(this.currentSessionId)?.stop("user");
  }

  // ── Edit last message ────────────────────────────────────────────

  private lastUserIndex(session: ChatSession | undefined): number {
    if (!session) return -1;
    for (let i = session.messages.length - 1; i >= 0; i--) if (session.messages[i].role === "user") return i;
    return -1;
  }

  private startEdit(): void {
    const session = this.currentSession();
    const idx = this.lastUserIndex(session);
    if (!session || idx < 0 || this.isBusy()) return;
    const original = session.messages[idx].content;
    this.pendingEdit = { sessionId: session.id, index: idx, original };
    this.inputEl.value = original;
    this.autoResize();
    this.editBanner.empty();
    this.editBanner.createSpan({ text: "Editing your last message. Sending replaces it and the reply after it." });
    const cancel = this.editBanner.createEl("button", { cls: "gstack-bar2-action-btn", text: "Cancel" });
    cancel.addEventListener("click", () => this.cancelEdit(true));
    this.editBanner.classList.remove("gstack-hidden");
    this.inputEl.focus();
  }

  private cancelEdit(clear = false): void {
    if (!this.pendingEdit) return;
    const original = this.pendingEdit.original;
    this.pendingEdit = null;
    this.editBanner.classList.add("gstack-hidden");
    this.editBanner.empty();
    if (clear && this.inputEl.value === original) this.clearInput();
  }

  // Edit-last-message: drop the edited user turn and what followed it (the
  // earlier turns, including partial/failed ones, are kept) right before the
  // new text is saved. Skipped when the chat changed since Edit was pressed.
  private async applyPendingEdit(sessionId: string): Promise<void> {
    const edit = this.pendingEdit;
    if (!edit) return;
    this.cancelEdit();
    if (edit.sessionId !== sessionId) return;
    const session = this.config.chatStore.getSession(sessionId);
    if (!session || this.lastUserIndex(session) !== edit.index || session.messages[edit.index].content !== edit.original) return;
    await this.config.chatStore.replaceSessionMessages(sessionId, session.messages.slice(0, edit.index));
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
      while (this.renderDirty && !this.destroyed) {
        this.renderDirty = false;
        await this.doRenderConversation();
      }
    } finally {
      this.renderInFlight = false;
    }
  }

  private clearRendered(): void {
    for (const r of this.rendered.msgs) this.removeChild(r.comp);
    this.rendered = { sessionId: null, msgs: [] };
  }

  // A38: reconcile instead of rebuilding. Unchanged leading messages are kept,
  // changed/removed ones are dropped, new ones are appended, and a reply that
  // just finished is rendered into its streaming bubble in place.
  private async doRenderConversation(): Promise<void> {
    if (this.destroyed) return;
    this.renderSig = this.signature();
    const session = this.currentSession();
    const sid = session?.id ?? null;
    const msgs = session?.messages ?? [];
    const keys = msgs.map(messageKey);
    this.updateTitle();

    let rebuilt = false;
    if (this.rendered.sessionId !== sid || !sid) {
      this.clearRendered();
      this.conversationEl.empty();
      this.streamingEl = null;
      this.dropLive();
      this.rendered.sessionId = sid;
      rebuilt = true;
    }
    let keep = 0;
    while (keep < keys.length && keep < this.rendered.msgs.length && this.rendered.msgs[keep].key === keys[keep]) keep++;
    for (const r of this.rendered.msgs.splice(keep)) {
      r.el.remove();
      this.removeChild(r.comp);
    }
    this.conversationEl.querySelectorAll(".gstack-bar2-transient, .gstack-bar2-msg-tail").forEach((el) => el.remove());

    const job = this.registry.get(this.currentSessionId);
    // The running turn's reply is already saved (the lock is released a moment
    // later): render it in the live bubble's place instead of next to it.
    const lastMsg = msgs[msgs.length - 1];
    const replySaved =
      !!job && job.snapshot.label !== COMPACT_LABEL && lastMsg?.role === "assistant" && lastMsg.timestamp > this.jobSeenAt(job);
    const liveActive = !!job && !replySaved;
    if (session) {
      for (let i = keep; i < msgs.length; i++) {
        const msg = msgs[i];
        const comp = this.addChild(new Component());
        let el: HTMLElement;
        const finishing = !liveActive && msg.role === "assistant" && i === msgs.length - 1 && this.streamingEl?.isConnected;
        if (finishing && this.streamingEl) {
          el = this.streamingEl;
          el.empty();
          el.className = "gstack-bar2-msg gstack-bar2-msg-assistant";
          this.streamingEl = null;
          this.dropLive();
        } else {
          el = createDiv();
          if (this.streamingEl?.isConnected) this.conversationEl.insertBefore(el, this.streamingEl);
          else this.conversationEl.appendChild(el);
        }
        this.rendered.msgs.push({ key: keys[i], el, comp });
        await this.renderMessageBody(session, msg, el, comp);
        if (this.destroyed || this.rendered.sessionId !== sid) return;
      }
      this.renderTails(session, this.isBusy());
    }
    if (job && liveActive) this.renderLiveTurn(job.snapshot, true);
    else if (this.streamingEl) {
      this.streamingEl.remove();
      this.streamingEl = null;
      this.dropLive();
    }
    if (this.turnNotes && this.turnNotes.sessionId === this.currentSessionId && !job) {
      for (const line of this.turnNotes.lines) {
        this.conversationEl.createDiv({ cls: "gstack-bar2-msg gstack-bar2-msg-status gstack-bar2-msg-warning gstack-bar2-transient", text: line });
      }
    }
    this.applyState();
    this.scrollToBottom(rebuilt);
  }

  private sourcePathFor(session: ChatSession): string {
    const p = session.boundNotePath ?? session.notePath;
    return isScratchPath(p) ? "" : p;
  }

  /** A49 + A77: defang, render with a loaded child Component and a real sourcePath, neutralize, add copy buttons. */
  private async renderSafeMarkdown(markdown: string, el: HTMLElement, sourcePath: string, comp: Component): Promise<void> {
    await MarkdownRenderer.render(this.config.app, defangMarkdown(markdown), el, sourcePath, comp);
    const pass = () => {
      neutralizeRendered(el);
      addCodeCopyButtons(el);
    };
    pass();
    // Embeds and post-processors can add nodes after render resolves.
    if (typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => pass());
      obs.observe(el, { childList: true, subtree: true });
      comp.register(() => obs.disconnect());
    }
  }

  private async renderMessageBody(session: ChatSession, msg: ChatMessage, el: HTMLElement, comp: Component): Promise<void> {
    if (msg.role === "user") {
      el.className = "gstack-bar2-msg gstack-bar2-msg-user";
      el.textContent = msg.content;
      renderSentAttachments(el, msg.attachments);
      return;
    }
    const tools = (msg.toolCalls ?? []).map((t) => ({ ...t, done: true }));
    // CLI activity of this reply (in memory only, this Obsidian session).
    const activity = messageActivityFor(session.id, msg.timestamp);
    if (msg.status === "error") {
      el.className = "gstack-bar2-msg gstack-bar2-msg-assistant gstack-bar2-msg-failed";
      if (tools.length > 0) renderToolCallDetails(el, tools);
      renderActivityRows(el, activity);
      el.createSpan({ cls: "gstack-bar2-msg-error", text: `✕ ${msg.errorText || "The reply failed."}` });
      return;
    }
    el.className = "gstack-bar2-msg gstack-bar2-msg-assistant";
    if (tools.length > 0) renderToolCallDetails(el, tools);
    renderActivityRows(el, activity);
    const visible = stripAsks(msg.content);
    const contentEl = el.createDiv({ cls: "gstack-bar2-msg-content" });
    if (visible) await this.renderSafeMarkdown(visible, contentEl, this.sourcePathFor(session), comp);
    if (msg.status === "partial" || msg.status === "stopped") {
      el.createDiv({
        cls: "gstack-bar2-msg-status gstack-bar2-msg-warning",
        text: msg.errorText || (msg.status === "stopped" ? "(stopped)" : "(incomplete)"),
      });
    }
  }

  // Per-turn controls live in a "tail" that is rebuilt on every render, so
  // only the newest turn carries them (A78): Retry/Edit on the last user turn,
  // Insert/Append/Copy/Regenerate on the latest reply, and the ASK form.
  private renderTails(session: ChatSession, busy: boolean): void {
    const msgs = session.messages;
    if (busy || msgs.length === 0) return;
    const lastIdx = msgs.length - 1;
    const last = msgs[lastIdx];
    const tails = new Map<number, HTMLElement>();
    const tailOf = (i: number): HTMLElement | null => {
      let t = tails.get(i);
      if (!t) {
        const r = this.rendered.msgs[i];
        if (!r) return null;
        t = r.el.createDiv({ cls: "gstack-bar2-msg-tail" });
        tails.set(i, t);
      }
      return t;
    };

    const lastUser = this.lastUserIndex(session);
    const userTail = lastUser >= 0 ? tailOf(lastUser) : null;
    if (userTail) {
      const actions = userTail.createDiv({ cls: "gstack-bar2-msg-actions" });
      // The reply never arrived (stopped before any text, or app closed): offer Retry.
      if (lastUser === lastIdx) this.retryButton(actions, "Retry");
      const edit = actions.createEl("button", { cls: "gstack-bar2-action-btn gstack-bar2-edit-btn", text: "Edit" });
      edit.setAttribute("aria-label", "Edit your last message and resend it");
      edit.addEventListener("click", () => this.startEdit());
    }

    if (last.role === "assistant") {
      const tail = tailOf(lastIdx);
      if (tail && last.status === "error") this.retryButton(tail.createDiv({ cls: "gstack-bar2-msg-actions" }), "Retry");
      else if (tail && !stripAsks(last.content)) this.retryButton(tail.createDiv({ cls: "gstack-bar2-msg-actions" }), "Regenerate");
    }

    for (let i = lastIdx; i >= 0; i--) {
      const m = msgs[i];
      if (m.role !== "assistant" || m.status === "error") continue;
      const visible = stripAsks(m.content);
      if (!visible) continue;
      const tail = tailOf(i);
      if (tail) this.renderActionButtons(tail, visible, i === lastIdx);
      break;
    }

    // ASK form: derived from the stored message, so it survives reloads and agent turns (A16).
    const asks = last.role === "assistant" ? pendingAsks(last) : [];
    const tail = asks.length > 0 ? tailOf(lastIdx) : null;
    if (tail) {
      renderAskForm(tail, asks, {
        app: this.config.app,
        component: this.rendered.msgs[lastIdx].comp,
        sourcePath: this.sourcePathFor(session),
        onSubmit: (answer) => this.submitUserText(answer),
      });
    }

    // "Fork from here" on every message (A24), last in its tail. Not shown while
    // a turn runs; forkFrom refuses then anyway.
    for (let i = 0; i <= lastIdx; i++) {
      const t = tailOf(i);
      if (t) this.forkButton(t, msgs[i]);
    }
  }

  private forkButton(tail: HTMLElement, msg: ChatMessage): void {
    const row = tail.createDiv({ cls: "gstack-bar2-msg-fork" });
    const btn = row.createEl("button", { cls: "gstack-bar2-fork-btn", text: "Fork" });
    btn.title = "Fork from here: a new chat with the conversation up to this message";
    btn.setAttribute("aria-label", "Fork from here");
    const key = messageKey(msg);
    btn.addEventListener("click", () => void this.forkFrom(key));
  }

  /** New chat holding this chat up to the message with `key` (src/chat/fork.ts), then open it. */
  private async forkFrom(key: string): Promise<void> {
    const session = this.currentSession();
    if (!session) return;
    if (this.sending) {
      new Notice(FORK_BUSY_NOTICE);
      return;
    }
    const index = findMessageIndex(session, (m) => messageKey(m) === key);
    const result = await forkSession(this.config.chatStore, session.id, index, this.registry);
    if (!result.ok) {
      new Notice(result.message);
      return;
    }
    if (this.config.onFork) {
      await this.config.onFork(result.session.id);
      return;
    }
    if (this.destroyed) return;
    await this.setSession(result.session.id);
    this.inputEl.focus();
  }

  // Live bubble for the bound session's running turn (also after re-mounting
  // a window while the turn kept running in the background). Updated in place:
  // text is appended, tools/warnings re-drawn only when they change (A38).
  private renderLiveTurn(s: TurnSnapshot, fromRender = false): void {
    if (this.destroyed || s.sessionId !== this.currentSessionId) return;
    // A full render is rebuilding the list: it draws the latest snapshot at the
    // end, so the bubble never lands between stored messages.
    if (this.renderInFlight && !fromRender) return;
    if (!this.streamingEl || !this.streamingEl.isConnected || !this.live) {
      this.streamingEl?.remove();
      this.dropLive();
      this.streamingEl = this.conversationEl.createDiv({
        cls: "gstack-bar2-msg gstack-bar2-msg-assistant gstack-bar2-msg-streaming",
      });
      const el = this.streamingEl;
      const text = el.createDiv({ cls: "gstack-bar2-msg-content gstack-bar2-live-text" });
      this.live = {
        warnings: el.createDiv({ cls: "gstack-bar2-live-warnings" }),
        tools: el.createDiv({ cls: "gstack-bar2-live-tools" }),
        status: el.createSpan({ cls: "gstack-bar2-msg-status" }),
        text,
        body: text.createDiv({ cls: "gstack-bar2-live-body" }),
        tail: text.createSpan({ cls: "gstack-bar2-live-tail" }),
        shown: "",
        renderedText: "",
        toolSig: "",
        warnCount: 0,
        lastRenderAt: 0,
        timer: null,
        rendering: false,
        comp: null,
        observer: null,
      };
    } else if (this.streamingEl.nextSibling) {
      this.conversationEl.appendChild(this.streamingEl); // keep it last
    }
    const live = this.live;
    if (s.warnings.length !== live.warnCount) {
      live.warnings.empty();
      for (const w of s.warnings) live.warnings.createDiv({ cls: "gstack-bar2-msg-status gstack-bar2-msg-warning", text: `⚠ ${w}` });
      live.warnCount = s.warnings.length;
    }
    // Tool calls and CLI activity rows (A14) redraw only when they change.
    const lastActivity = s.activity[s.activity.length - 1];
    const toolSig =
      s.toolCalls.map((t) => `${t.id}:${t.done ? 1 : 0}`).join(",") + `|${s.activity.length}:${lastActivity?.time ?? 0}`;
    if (toolSig !== live.toolSig) {
      live.tools.empty();
      if (s.toolCalls.length > 0) renderToolCallDetails(live.tools, s.toolCalls);
      renderActivityRows(live.tools, s.activity);
      live.toolSig = toolSig;
    }
    const visible = stripAsksForStreaming(s.text);
    live.text.classList.toggle("gstack-bar2-agent-text", s.agent);
    if (s.label === COMPACT_LABEL) live.status.textContent = "Compacting older messages…";
    // A10: an API retry shows until new reply text arrives.
    else if (s.retry && s.text.length === s.retry.textLength) live.status.textContent = retryStatus(s.retry.attempt);
    else if (s.phase === "preparing" && !visible) live.status.textContent = s.label.startsWith("/") ? `Preparing ${s.label}…` : "Gathering note context…";
    else live.status.textContent = "";
    live.status.classList.toggle("gstack-hidden", !live.status.textContent);
    if (visible !== live.shown) {
      live.shown = visible;
      this.syncLiveTail(live);
      this.scheduleLiveMarkdown(live);
    }
    if (s.context && s.context !== this.liveContext) {
      // The turn's real context supersedes any preview computed before it.
      this.liveContext = s.context;
      this.preview = null;
      this.renderChips();
    }
    this.scrollToBottom();
  }

  /** Release the streaming bubble's timer, observer and render component. */
  private dropLive(): void {
    const live = this.live;
    this.live = null;
    if (!live) return;
    if (live.timer) window.clearTimeout(live.timer);
    live.timer = null;
    live.observer?.disconnect();
    live.observer = null;
    if (live.comp) this.removeChild(live.comp);
    live.comp = null;
  }

  // Between markdown renders, text that arrived since the last render shows as
  // plain text in the tail, so streaming never stalls (A38).
  private syncLiveTail(live: LiveBubble): void {
    if (live.renderedText && !live.shown.startsWith(live.renderedText)) {
      // The visible text shrank or changed under us (e.g. an ASK tag started): start over.
      live.body.empty();
      live.renderedText = "";
    }
    live.tail.textContent = live.shown.slice(live.renderedText.length);
  }

  // Leading + trailing throttle: render now when the last render was at least
  // LIVE_RENDER_MS ago, else once at the end of the window. Only this bubble is
  // re-rendered; earlier messages are never touched.
  private scheduleLiveMarkdown(live: LiveBubble): void {
    if (live.timer || live.rendering || live.shown === live.renderedText) return;
    const wait = Math.max(0, live.lastRenderAt + LIVE_RENDER_MS - Date.now());
    if (wait === 0) {
      void this.renderLiveMarkdown(live);
      return;
    }
    live.timer = window.setTimeout(() => {
      live.timer = null;
      void this.renderLiveMarkdown(live);
    }, wait);
  }

  private async renderLiveMarkdown(live: LiveBubble): Promise<void> {
    if (this.destroyed || this.live !== live || live.rendering) return;
    const text = live.shown;
    if (!text.trim() || text === live.renderedText) return;
    const session = this.currentSession();
    live.rendering = true;
    live.lastRenderAt = Date.now();
    const comp = this.addChild(new Component());
    const scratch = createDiv();
    try {
      // Same safety rules as stored replies (A49): defang first, neutralize before it is shown.
      await MarkdownRenderer.render(this.config.app, defangMarkdown(text), scratch, session ? this.sourcePathFor(session) : "", comp);
      neutralizeRendered(scratch);
      addCodeCopyButtons(scratch);
    } catch {
      /* keep the plain text */
    }
    live.rendering = false;
    if (this.destroyed || this.live !== live) {
      this.removeChild(comp);
      return;
    }
    // A renderer that produced nothing keeps the plain-text tail on screen.
    if (scratch.childNodes.length > 0) {
      live.body.replaceChildren(...Array.from(scratch.childNodes));
      live.renderedText = text;
      if (live.comp) this.removeChild(live.comp);
      live.comp = comp;
      if (!live.observer && typeof MutationObserver !== "undefined") {
        // Embeds and post-processors can add nodes after render resolves.
        live.observer = new MutationObserver(() => {
          neutralizeRendered(live.body);
          addCodeCopyButtons(live.body);
        });
        live.observer.observe(live.body, { childList: true, subtree: true });
      }
      neutralizeRendered(live.body);
      this.syncLiveTail(live);
    } else {
      this.removeChild(comp);
    }
    if (live.shown !== live.renderedText) this.scheduleLiveMarkdown(live);
    this.scrollToBottom();
  }

  private retryButton(actions: HTMLElement, label: "Retry" | "Regenerate"): void {
    const btn = actions.createEl("button", { cls: "gstack-bar2-action-btn gstack-bar2-retry-btn", text: label });
    btn.addEventListener("click", () => void this.rerunLastTurn());
  }

  private renderActionButtons(parent: HTMLElement, content: string, withRegenerate: boolean): void {
    const actions = parent.createDiv({ cls: "gstack-bar2-msg-actions" });

    const insertBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Insert at cursor" });
    insertBtn.addEventListener("click", () => void this.insertIntoNote(content, "cursor"));

    const appendBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Append" });
    appendBtn.addEventListener("click", () => void this.insertIntoNote(content, "end"));

    const copyBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Copy" });
    copyBtn.addEventListener("click", () => void copyWithFeedback(copyBtn, content, "Copy"));

    if (withRegenerate) this.retryButton(actions, "Regenerate");
  }

  // ── Toolbar / chips / input ──────────────────────────────────────

  private toolbarButton(icon: string, label: string, title: string, onClick: () => void, extraCls = ""): HTMLButtonElement {
    const b = this.toolbar.createEl("button", { cls: `gstack-bar2-toolbar-btn ${extraCls}`.trim() });
    b.createSpan({ cls: "gstack-bar2-toolbar-icon", text: icon }).setAttribute("aria-hidden", "true");
    b.createSpan({ cls: "gstack-bar2-toolbar-label", text: label });
    b.title = title;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", onClick);
    return b;
  }

  private buildToolbar(): void {
    if (this.embedded && this.config.onClose) {
      const backBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn gstack-bar2-toolbar-back", text: "←" });
      backBtn.title = "Back to chats (a running reply keeps going)";
      backBtn.setAttribute("aria-label", "Back to chats");
      backBtn.addEventListener("click", () => this.config.onClose?.());
    }

    this.titleEl = this.toolbar.createDiv({ cls: "gstack-bar2-toolbar-title", text: "ogstack" });

    if (!this.embedded) {
      this.sessionBtn = this.toolbarButton("☰", "Chats", "Switch to another chat for this note, or a recent one", () => this.toggleSessionMenu(), "gstack-bar2-session-btn");
      this.sessionBtn.setAttribute("aria-haspopup", "menu");
      this.sessionBtn.setAttribute("aria-expanded", "false");
    }
    this.toolbarButton("＋", "New chat", "Start a new conversation for the active note", () => {
      if (this.config.onNewChat) this.config.onNewChat();
      else void this.startNewChat();
    });
    this.toolbarButton("⇡", "Compact", "Summarize older messages to save tokens (a backup is kept)", () => void this.compactConversation());
    this.toolbarButton("⤓", "Save to note", "Append the whole conversation as a markdown transcript to the chat's note", () => void this.exportTranscript());

    if (!this.embedded) {
      this.toolbarButton("⇥", "Open in sidebar", "Continue this chat in the right sidebar", () => void this.openInSidebar());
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
    if (this.titleEl.textContent === display) return;
    this.titleEl.empty();
    this.titleEl.createSpan({ text: display });
    this.titleEl.title = display;
  }

  /** The report the chip shows: the newer of the last sent one and the last preview for this binding. */
  private chipReport(): ContextReport | null {
    const sent = contextReportFor(this.currentSessionId);
    const prev = this.preview && this.preview.key === this.previewKey() ? this.preview.report : null;
    if (sent && prev) return prev.computedAt > sent.computedAt ? prev : sent;
    return sent ?? prev;
  }

  private previewKey(): string {
    return this.currentSessionId ?? `draft:${this.draft?.notePath ?? ""}`;
  }

  // A31/A32/A24: context, model, skill, mention warnings and last-run chips.
  private renderChips(): void {
    if (this.destroyed || !this.chipsEl) return;
    const el = this.chipsEl;
    el.empty();
    const report = this.chipReport();
    const binding = this.bindingNote();

    const ctx = el.createEl("button", { cls: "gstack-bar2-chip gstack-bar2-context-chip" });
    ctx.textContent = contextChipLabel(report, isScratchPath(binding.notePath) ? null : binding.notePath);
    ctx.title = report?.preview === false ? "What the last message sent — click for the list" : "What the next message sends — click for the list";
    ctx.setAttribute("aria-expanded", String(this.contextOpen));
    ctx.setAttribute("aria-controls", this.contextPanel.id);
    ctx.addEventListener("click", () => this.toggleContextPanel());
    const refresh = el.createEl("button", { cls: "gstack-bar2-chip gstack-bar2-chip-btn", text: "↻" });
    refresh.title = "Refresh: preview what the next message would send";
    refresh.setAttribute("aria-label", "Refresh context preview");
    refresh.addEventListener("click", () => void this.refreshPreview());

    const rt = this.chipRuntime();
    // A CLI reports the model it really used and how the run was billed (A2,
    // A22). Shown when the last run used the same provider and model setting.
    const lastRun = runInfoFor(this.currentSessionId);
    const cli = lastRun?.cli && lastRun.provider === rt.provider && lastRun.model === (rt.model || "default") ? lastRun.cli : undefined;
    const model = cli?.model || rt.model || "default model";
    const modelChip = el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-model-chip", text: `${rt.provider} · ${model}` });
    const badge = billingBadge(cli?.billing);
    if (badge) {
      modelChip.createSpan({ cls: "gstack-bar2-billing-badge", text: badge }).setAttribute("data-billing", cli?.billing ?? "");
    }
    modelChip.title =
      `Provider and model for the next message${rt.overridden ? " (set by the skill)" : ""}` +
      (cli?.model && cli.model !== rt.model ? `\nThe CLI reported using ${cli.model}.` : "") +
      (badge ? `\nThe last reply was billed to ${badge === "subscription" ? "your CLI login (subscription)" : "an API key"}.` : "") +
      `\n${priceTooltip(rt.provider, rt.model)}`;

    const session = this.currentSession();
    if (session?.agentSkillName) el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-skill-chip", text: `agent /${session.agentSkillName}` });
    else if (session?.skillName) el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-skill-chip", text: `/${session.skillName}` });

    const warnings = new Set<string>();
    if (this.mentionWarnings && this.mentionWarnings.sessionId === this.currentSessionId) this.mentionWarnings.lines.forEach((l) => warnings.add(l));
    if (report) mentionProblems(report).forEach((l) => warnings.add(l));
    for (const w of warnings) {
      const chip = el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-chip-warning", text: `⚠ ${w}` });
      chip.setAttribute("role", "status");
    }

    const run = runInfoFor(this.currentSessionId);
    if (run) {
      el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-run-chip", text: `Last run: ${runInfoLabel(run)}` }).title =
        `${run.provider} · ${run.model}\n${priceTooltip(run.provider, run.model)}`;
    }

    if (this.contextOpen) this.renderContextPanelBody(report);
  }

  private toggleContextPanel(): void {
    this.contextOpen = !this.contextOpen;
    this.contextPanel.classList.toggle("gstack-hidden", !this.contextOpen);
    if (this.contextOpen && !this.chipReport()) void this.refreshPreview();
    this.renderChips();
  }

  private renderContextPanelBody(report: ContextReport | null): void {
    const panel = this.contextPanel;
    panel.empty();
    const opts = panel.createDiv({ cls: "gstack-bar2-context-options" });
    const toggle = (cls: string, text: string, get: () => boolean, set: (v: boolean) => void) => {
      const label = opts.createEl("label", { cls: `gstack-bar2-backlinks-toggle ${cls}` });
      const box = label.createEl("input");
      box.type = "checkbox";
      box.checked = get();
      label.createSpan({ text: ` ${text}` });
      box.addEventListener("change", () => {
        set(box.checked);
        void this.refreshPreview();
      });
    };
    toggle("gstack-bar2-toggle-backlinks", "Include notes that link here (backlinks)", () => this.includeBacklinks, (v) => (this.includeBacklinks = v));
    toggle("gstack-bar2-toggle-tags", "Tag-related notes", () => this.includeTags, (v) => (this.includeTags = v));
    toggle("gstack-bar2-toggle-folder", "Same-folder notes", () => this.includeFolderSiblings, (v) => (this.includeFolderSiblings = v));
    const list = panel.createDiv({ cls: "gstack-bar2-context-body" });
    renderContextPanel(list, report, (path) => void this.openNote(path));
  }

  private async openNote(path: string): Promise<void> {
    const f = this.config.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof TFile)) return;
    await this.config.app.workspace.getLeaf("tab").openFile(f);
  }

  private schedulePreview(): void {
    if (this.destroyed) return;
    if (this.previewTimer) window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = null;
      if (this.isVisible() && !this.isBusy()) void this.refreshPreview();
    }, PREVIEW_DELAY_MS);
  }

  /** Dry-run the context the next message would send (no model call). */
  async refreshPreview(): Promise<void> {
    if (this.destroyed) return;
    const seq = ++this.previewSeq;
    const key = this.previewKey();
    const session = this.currentSession() ?? this.draftStandIn();
    try {
      const report = await previewTurnContext(
        { app: this.config.app, settings: this.config.settings, getSkills: this.config.getSkills },
        session,
        this.turnOptions()
      );
      if (this.destroyed || seq !== this.previewSeq || key !== this.previewKey()) return;
      this.preview = { key, report };
      this.renderChips();
    } catch {
      /* preview is best effort */
    }
  }

  private draftStandIn(): ChatSession {
    const d = this.draft ?? this.draftForActiveNote();
    return { id: `draft:${d.notePath}`, notePath: d.notePath, noteTitle: d.noteTitle, createdAt: 0, updatedAt: 0, messages: [] };
  }

  private async startNewChat(): Promise<void> {
    // A running turn keeps going in the background in its own chat.
    this.closeSessionMenu(false);
    this.bindTo(null, this.draftForActiveNote());
    await this.renderConversation();
    this.inputEl.focus();
  }

  // ── Session picker (floating bar) ────────────────────────────────

  private menuCleanup: (() => void) | null = null;

  private toggleSessionMenu(): void {
    if (this.sessionMenu) this.closeSessionMenu(true);
    else this.openSessionMenu();
  }

  private openSessionMenu(): void {
    if (this.embedded || this.sessionMenu) return;
    const menu = this.card.createDiv({ cls: "gstack-bar2-session-menu" });
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Chats");
    this.sessionMenu = menu;
    const binding = this.bindingNote();
    const model = buildSessionMenuModel(this.config.chatStore, { sessionId: this.currentSessionId, ...binding });
    const items = renderSessionMenu(menu, model, {
      onPick: (id) => void this.pickSession(id),
      onNew: () => void this.startNewChat(),
      onPromote: () => {
        this.closeSessionMenu(false);
        void this.openInSidebar();
      },
    });
    menu.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.closeSessionMenu(true);
      }
    });
    const onDocDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (t && (menu.contains(t) || this.sessionBtn.contains(t))) return;
      this.closeSessionMenu(false);
    };
    const doc = activeDocument;
    doc.addEventListener("mousedown", onDocDown, true);
    this.menuCleanup = () => doc.removeEventListener("mousedown", onDocDown, true);
    this.sessionBtn.setAttribute("aria-expanded", "true");
    (items.find((b) => b.classList.contains("is-current")) ?? items[0])?.focus();
  }

  private closeSessionMenu(returnFocus: boolean): void {
    if (!this.sessionMenu) return;
    this.sessionMenu.remove();
    this.sessionMenu = null;
    this.menuCleanup?.();
    this.menuCleanup = null;
    this.sessionBtn?.setAttribute("aria-expanded", "false");
    if (returnFocus) this.sessionBtn?.focus();
  }

  private async pickSession(id: string): Promise<void> {
    this.closeSessionMenu(false);
    if (this.sending) return;
    await this.setSession(id);
    this.inputEl.focus();
  }

  // A44: open THIS chat in the sidebar (reusing its leaf) and hide the bar.
  private async openInSidebar(): Promise<void> {
    const id = this.currentSessionId ?? undefined;
    if (this.config.openSidebar) {
      await this.config.openSidebar(id);
      this.hide();
      return;
    }
    const workspace = this.config.app.workspace;
    let leaf = workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0];
    if (!leaf) {
      const right = workspace.getRightLeaf(false);
      if (!right) return;
      await right.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
      leaf = right;
    }
    void workspace.revealLeaf(leaf);
    const view = (leaf as { view?: { openSession?: (sessionId: string) => unknown } }).view;
    if (id && typeof view?.openSession === "function") await view.openSession(id);
    this.hide();
  }

  private buildInputRow(): void {
    this.inputEl = this.inputRow.createEl("textarea", { cls: "gstack-bar2-input" });
    this.inputEl.placeholder = "Ask, /skill, or @[[note]]…";
    this.inputEl.rows = 1;
    // A85: combobox wiring for the suggestion list.
    this.inputEl.setAttribute("aria-label", "Chat message input");
    this.inputEl.setAttribute("role", "combobox");
    this.inputEl.setAttribute("aria-autocomplete", "list");
    this.inputEl.setAttribute("aria-controls", `${this.uid}-suggest`);
    this.inputEl.setAttribute("aria-expanded", "false");
    this.inputEl.addEventListener("input", () => {
      this.autoResize();
      if (this.suggestDebounceTimer) window.clearTimeout(this.suggestDebounceTimer);
      this.suggestDebounceTimer = window.setTimeout(() => this.handleInputForSuggest(), 70);
    });
    this.inputEl.addEventListener("keydown", (e) => this.handleKeydown(e));

    // Image attachments: button left of the input, chips above the input row
    // (buildInputRow runs before inputRow is appended to the card), paste into
    // the input, drop anywhere on the card.
    this.attach = mountAttachControl(this.inputRow, {
      pasteTarget: this.inputEl,
      dropTarget: this.card,
      chipsContainer: this.card,
    });
    this.inputRow.insertBefore(this.attach.el, this.inputEl);

    this.sendBtn = this.inputRow.createEl("button", { cls: "gstack-bar2-send", text: "↑" });
    this.sendBtn.title = this.config.settings.sendKey === "mod-enter" ? "Send (Ctrl/Cmd+Enter)" : "Send (Enter)";
    this.sendBtn.setAttribute("aria-label", "Send message");
    this.sendBtn.addEventListener("click", () => void this.handleSend());

    this.stopBtn = this.inputRow.createEl("button", { cls: "gstack-bar2-stop", text: "■" });
    this.stopBtn.title = "Stop (Esc)";
    this.stopBtn.setAttribute("aria-label", "Stop generation");
    this.stopBtn.classList.add("gstack-hidden");
    this.stopBtn.addEventListener("click", () => this.stopStream());
  }

  private autoResize(): void {
    autosizeTextarea(this.inputEl);
  }

  // ── Keyboard ─────────────────────────────────────────────────────

  private isSendChord(e: KeyboardEvent): boolean {
    if (this.config.settings.sendKey === "mod-enter") return (e.metaKey || e.ctrlKey) && !e.shiftKey;
    return !e.shiftKey;
  }

  private handleKeydown(e: KeyboardEvent): void {
    // A40: Enter that confirms an IME composition must not send.
    // keyCode 229 marks IME composition keydowns that Safari reports with isComposing=false (the property is deprecated, so read it untyped)
    if (e.key === "Enter" && (e.isComposing || (e as { keyCode?: number }).keyCode === 229)) return;

    // A27: the list only takes Enter after the user moved into it with the
    // arrows; Tab accepts the highlighted (or first) entry; plain Enter sends.
    if (this.filteredEntries.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.selectedSuggestIdx = this.selectedSuggestIdx < 0 ? 0 : Math.min(this.selectedSuggestIdx + 1, this.filteredEntries.length - 1);
        this.updateSuggestSelection();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.selectedSuggestIdx = this.selectedSuggestIdx < 0 ? this.filteredEntries.length - 1 : Math.max(this.selectedSuggestIdx - 1, 0);
        this.updateSuggestSelection();
        return;
      }
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        this.applySuggestEntry(this.filteredEntries[Math.max(0, this.selectedSuggestIdx)]);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && this.selectedSuggestIdx >= 0) {
        e.preventDefault();
        this.applySuggestEntry(this.filteredEntries[this.selectedSuggestIdx]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.hideSuggestPopup();
        return;
      }
    }

    if (e.key === "Enter" && this.isSendChord(e)) {
      e.preventDefault();
      void this.handleSend();
    }
  }

  // A39: Escape anywhere in the window: close the open menu/panel, stop a
  // running reply, cancel an edit, or hide the floating bar.
  private onContainerKeydown(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (this.sessionMenu) {
      e.preventDefault();
      this.closeSessionMenu(true);
      return;
    }
    if (this.isBusy()) {
      e.preventDefault();
      this.stopStream();
      return;
    }
    if (this.pendingEdit) {
      e.preventDefault();
      this.cancelEdit(true);
      return;
    }
    if (this.contextOpen) {
      e.preventDefault();
      this.toggleContextPanel();
      return;
    }
    if (!this.embedded) {
      e.preventDefault();
      this.hide();
    }
  }

  private handleInputForSuggest(): void {
    const cursor = this.inputEl.selectionStart ?? 0;
    const text = this.inputEl.value.slice(0, cursor);

    // A27: skills only at the start of a line ("see /path" never opens it).
    const slashMatch = text.match(/(?:^|\n)\/([^\s]*)$/);
    if (slashMatch) {
      this.triggerPos = cursor - 1 - slashMatch[1].length;
      const q = slashMatch[1].toLowerCase();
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
    this.selectedSuggestIdx = -1; // nothing highlighted until the user arrows in (A27)
    this.suggestPopup.empty();

    if (entries.length === 0) {
      this.hideSuggestPopup();
      return;
    }

    this.suggestPopup.classList.remove("gstack-hidden");
    this.inputEl.setAttribute("aria-expanded", "true");
    entries.forEach((entry, i) => {
      const item = this.suggestPopup.createDiv({ cls: "gstack-bar2-popup-item" });
      item.id = `${this.uid}-opt-${i}`;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", "false");
      if (entry.kind === "skill") {
        item.createSpan({ text: `/${entry.skill.name}`, cls: "gstack-bar2-popup-name" });
        item.createSpan({ text: entry.skill.description, cls: "gstack-bar2-popup-desc" });
      } else {
        item.createSpan({ text: `@${entry.file.basename}`, cls: "gstack-bar2-popup-name gstack-bar2-popup-note" });
        item.createSpan({ text: entry.file.path, cls: "gstack-bar2-popup-desc" });
      }
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.applySuggestEntry(entry);
      });
    });
    this.updateSuggestSelection();
  }

  private updateSuggestSelection(): void {
    this.suggestPopup.querySelectorAll(".gstack-bar2-popup-item").forEach((el, i) => {
      const isSel = i === this.selectedSuggestIdx;
      el.classList.toggle("selected", isSel);
      el.setAttribute("aria-selected", String(isSel));
      if (isSel) (el as HTMLElement).scrollIntoView?.({ block: "nearest" });
    });
    if (this.selectedSuggestIdx >= 0) this.inputEl.setAttribute("aria-activedescendant", `${this.uid}-opt-${this.selectedSuggestIdx}`);
    else this.inputEl.removeAttribute("aria-activedescendant");
  }

  private applySuggestEntry(entry: SuggestEntry | undefined): void {
    if (!entry) return;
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
    this.suggestPopup.classList.add("gstack-hidden");
    this.filteredEntries = [];
    this.selectedSuggestIdx = -1;
    this.inputEl?.setAttribute("aria-expanded", "false");
    this.inputEl?.removeAttribute("aria-activedescendant");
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
    this.stopBtn.classList.toggle("gstack-hidden", !busy);
    this.sendBtn.classList.toggle("gstack-hidden", busy);
    this.conversationEl.setAttribute("aria-busy", String(busy));

    const session = this.currentSession();
    const hasConvo = !!session && session.messages.length > 0;
    this.card.classList.toggle("has-conversation", hasConvo);

    if (busy !== this.lastBusy) {
      this.lastBusy = busy;
      this.config.onStreamingChange?.(busy, this.registry.get(this.currentSessionId)?.snapshot.label ?? this.sessionLabel());
    }
  }

  // ── Scrolling (A38) ──────────────────────────────────────────────

  private onConversationScroll(): void {
    const el = this.conversationEl;
    this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD_PX;
    if (this.stick) this.jumpPill.classList.add("gstack-hidden");
  }

  private scrollPending = false;

  /** Follow new content only while the user is at the bottom; otherwise offer "Jump to latest". */
  private scrollToBottom(force = false): void {
    if (force) this.stick = true;
    if (!this.stick) {
      this.jumpPill.classList.remove("gstack-hidden");
      return;
    }
    this.jumpPill.classList.add("gstack-hidden");
    if (this.scrollPending) return;
    this.scrollPending = true;
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: () => void) => window.setTimeout(cb, 0);
    raf(() => {
      this.scrollPending = false;
      if (this.stick) this.conversationEl.scrollTop = this.conversationEl.scrollHeight;
    });
  }

  private appendStatusMessage(text: string, isError = false): HTMLElement {
    const el = this.conversationEl.createDiv({
      cls: "gstack-bar2-msg gstack-bar2-msg-status gstack-bar2-transient" + (isError ? " gstack-bar2-msg-error" : ""),
      text,
    });
    el.setAttribute("role", isError ? "alert" : "status");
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

  // A78: write to the chat's note (boundNotePath ?? notePath) without opening
  // it or changing the active leaf; report inline with an Undo when possible.
  private async insertIntoNote(content: string, mode: WriteMode, prefix = ""): Promise<void> {
    const session = this.currentSession();
    const target = session ? session.boundNotePath ?? session.notePath : this.draft?.notePath;
    const result = await writeReplyToNote(this.config.app, isScratchPath(target) ? null : target ?? null, content, mode);
    if (this.destroyed) return;
    const line = this.appendStatusMessage(prefix + result.message, !result.ok);
    line.classList.add("gstack-bar2-undo");
    if (result.undo) {
      const undo = result.undo;
      const btn = line.createEl("button", { cls: "gstack-bar2-action-btn", text: "Undo" });
      btn.addEventListener("click", () => {
        void (async () => {
          btn.disabled = true;
          const ok = await undo();
          btn.remove();
          line.appendChild(activeDocument.createTextNode(ok ? " Undone." : " Couldn't undo: the note changed since."));
        })();
      });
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
    yes.addEventListener("click", () => {
      void (async () => {
        prompt.remove();
        await this.compactConversation();
      })();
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
      // Compaction always uses the main provider (not a skill's override).
      const main = this.runtimeFor(null);
      if (!main || !this.checkReady(main)) return;
      if (!(await this.ensureDisclosure(main))) return;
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

function hashString(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Identity of a stored message for incremental rendering. */
export function messageKey(m: ChatMessage): string {
  return [m.role, m.timestamp, m.status ?? "", m.errorText ?? "", m.content.length, hashString(m.content), m.toolCalls?.length ?? 0].join("|");
}

/** Copy `text`, showing the outcome on the button (A87: clipboard errors are handled). */
export async function copyWithFeedback(btn: HTMLElement, text: string, label: string): Promise<boolean> {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    ok = false;
  }
  btn.textContent = ok ? "Copied" : "Copy failed";
  btn.setAttribute("aria-live", "polite");
  window.setTimeout(() => {
    btn.textContent = label;
  }, 1500);
  return ok;
}

/** A "Copy" button on every code block of a rendered reply that doesn't already have one. */
export function addCodeCopyButtons(root: HTMLElement): void {
  root.querySelectorAll("pre").forEach((pre) => {
    if (pre.querySelector(".copy-code-button, .gstack-bar2-code-copy")) return;
    const code = pre.querySelector("code") ?? pre;
    const btn = createEl("button");
    btn.className = "gstack-bar2-code-copy";
    btn.type = "button";
    btn.textContent = "Copy";
    btn.setAttribute("aria-label", "Copy code");
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      void copyWithFeedback(btn, code.textContent ?? "", "Copy");
    });
    pre.appendChild(btn);
  });
}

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
