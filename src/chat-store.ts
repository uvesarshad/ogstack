import { TFile, TFolder } from "obsidian";
import type { EventRef, TAbstractFile, Vault } from "obsidian";
import type GStackPlugin from "./main";
import { parseYamlFrontmatter } from "./yaml-mini";
import type { CliKind } from "./providers/cli/types";

export interface ToolCall {
  // Anthropic tool_use_id (e.g. "toolu_01ABC…"). Optional for back-compat with
  // sessions persisted before id-tracking landed.
  id?: string;
  name: string;
  input: Record<string, unknown>;
  output: string;
  isError: boolean;
}

/**
 * An image the user attached to a message. The bytes live in a vault file
 * (`_agent/attachments/<sessionId>/<time>-<n>.<ext>`); the chat file stores only
 * this reference, in the message's `ogstack:meta` comment.
 */
export interface ChatAttachment {
  path: string;
  mediaType: string;
  bytes: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  toolCalls?: ToolCall[];
  // Outcome of the turn. Absent on old files (treated as "ok").
  status?: MessageStatus;
  // Human-readable failure text for status "error" / "partial".
  errorText?: string;
  // Images attached to a user message. Absent on old files and text-only messages.
  attachments?: ChatAttachment[];
}

export type MessageStatus = "ok" | "error" | "partial" | "stopped";

/**
 * The Claude CLI session a chat continues (audit A7). `count` and `hash`
 * describe the replayed history (roles + content) the session already holds;
 * a turn resumes only when they still match, so any edit, regenerate, retry
 * or compaction starts a fresh session with a full replay. `ctxHash` is the
 * hash of the note context the session last saw.
 */
export interface CliSessionState {
  kind: CliKind;
  id: string;
  count: number;
  hash: string;
  ctxHash?: string;
}
const CLI_KINDS: readonly string[] = ["claude-cli", "codex-cli", "gemini-cli"];
const MESSAGE_STATUSES: readonly string[] = ["ok", "error", "partial", "stopped"];

export interface ChatSession {
  id: string;
  noteTitle: string;
  notePath: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  // When set, free-text follow-ups in this session re-enter the agent loop
  // using this skill (sticky until a new skill is run or the chat is reset).
  // Stored as a name so a later code refactor of skill IDs doesn't strand it.
  agentSkillName?: string;
  // Skill the session was started with (display/bookkeeping, not stickiness).
  skillName?: string;
  // Note the session is bound to for context when it differs from notePath.
  boundNotePath?: string;
  // Vault paths the user @-mentioned in this session.
  mentionedPaths?: string[];
  // User-visible title; falls back to noteTitle when unset.
  title?: string;
  pinned?: boolean;
  // When true the session context follows the active note.
  followNote?: boolean;
  // Set when the note this chat is attached to was deleted (never auto-removed;
  // the UI offers cleanup through ChatStore.getOrphanedSessions/deleteOrphans).
  orphaned?: boolean;
  // Agent CLI session this chat continues (claude-cli only today). Optional;
  // older files without it start a fresh CLI session on the next turn.
  cliSession?: CliSessionState;
}

const CHATS_FOLDER = "_agent/chats";
const BACKUPS_FOLDER = `${CHATS_FOLDER}/backups`;
// Tool outputs longer than this are cut when written to the chat file (A58).
export const MAX_STORED_TOOL_OUTPUT = 2000;
// How long a trashed chat can be restored (undo toast window).
export const TRASH_TTL_MS = 30_000;
export const SCRATCH_NOTE_PATH = "__ogstack_scratch__";
const MSG_DELIM_RX = /<!--\s*ogstack:msg\s+role=(user|assistant)\s+time=(\d+)\s*-->\r?\n?/g;
// Optional per-message metadata comment written right after the msg header:
//   <!-- ogstack:meta {"status":"error","errorText":"..."} -->
//   <!-- ogstack:meta {"attachments":[{"path":"_agent/attachments/…","mediaType":"image/png","bytes":1234}]} -->
// Older parsers see it as ordinary content comment; the msg delimiter regex is unchanged.
const META_BLOCK_RX = /^<!--\s*ogstack:meta\s+(\{[^\r\n]*\})\s*-->\r?\n?/;
const TOOLS_BLOCK_RX = /^<!--\s*ogstack:tools\r?\n([\s\S]*?)\r?\n-->\r?\n?/;
const FM_RX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

// Markdown-sidecar chat store. Each session is its own file at
// _agent/chats/<note-slug>__<sessionId>.md so:
//  - writes touch one small file, not a 10MB blob
//  - chats are visible/searchable inside Obsidian
//  - Obsidian Sync ships only the changed file
// The in-memory cache mirrors disk; the public API is unchanged.

export class ChatStore {
  private sessions: ChatSession[] = [];
  private sessionPaths: Map<string, string> = new Map(); // sessionId -> file path
  private listeners: Set<() => void> = new Set();
  // Per-session write queues (A19): writes to one session never overlap.
  private queues: Map<string, Promise<void>> = new Map();
  private pendingWrites: Map<string, number> = new Map();
  // What we last wrote or read for each file; used to spot outside changes.
  private known: Map<string, { content: string; mtime?: number }> = new Map();
  // Extra files carrying the same session id (sync conflict copies), per id.
  private duplicatePaths: Map<string, string[]> = new Map();
  private trash: Map<string, { session: ChatSession; path: string; expires: number }> = new Map();

  constructor(private plugin: GStackPlugin) {}

  async load(): Promise<void> {
    await this.migrateFromDataJsonIfNeeded();
    await this.ensureChatsFolder();
    await this.scanFolder();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private notify(): void {
    for (const l of this.listeners) {
      try { l(); } catch { /* swallow listener errors */ }
    }
  }

  getSessions(): ChatSession[] {
    return [...this.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getSessionsForNote(notePath: string): ChatSession[] {
    return this.sessions
      .filter((s) => s.notePath === notePath)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getSession(id: string): ChatSession | undefined {
    return this.sessions.find((s) => s.id === id);
  }

  async createSession(notePath: string, noteTitle: string): Promise<ChatSession> {
    const session: ChatSession = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notePath,
      noteTitle,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    this.sessions.push(session);
    const path = this.buildFilePath(session);
    this.sessionPaths.set(session.id, path);
    await this.writeSessionFile(session, { path });
    this.notify();
    return session;
  }

  // Lazy flow (A57): UIs show an empty state without a session and call this when
  // the first message is about to be sent. Returns the existing session when
  // `existingId` still resolves, otherwise creates one. Nothing is written until then.
  async getOrCreateSessionForFirstMessage(
    notePath: string,
    noteTitle: string,
    existingId?: string | null
  ): Promise<ChatSession> {
    if (existingId) {
      const found = this.getSession(existingId);
      if (found) return found;
    }
    return this.createSession(notePath, noteTitle);
  }

  // Scratch chats (no note) are unlimited; each call starts a fresh one.
  async createScratchSession(noteTitle = "Scratch"): Promise<ChatSession> {
    return this.createSession(SCRATCH_NOTE_PATH, noteTitle);
  }

  // Removes sessions with no messages (leftovers from the old eager flow).
  // Never called automatically. `exceptId` keeps the one currently on screen.
  async deleteEmptySessions(exceptId?: string): Promise<number> {
    const empties = this.sessions.filter((s) => s.messages.length === 0 && s.id !== exceptId);
    for (const s of empties) await this.deleteSession(s.id);
    return empties.length;
  }

  async addMessage(
    sessionId: string,
    role: "user" | "assistant",
    content: string,
    toolCalls?: ToolCall[],
    extra?: {
      status?: MessageStatus;
      errorText?: string;
      cliSession?: CliSessionState | null;
      timestamp?: number;
      /** Image files already saved in the vault (see src/chat/attachments.ts). */
      attachments?: ChatAttachment[];
    }
  ): Promise<ChatMessage> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);
    // The CLI session state rides on the same write (null clears it).
    if (extra?.cliSession) session.cliSession = { ...extra.cliSession };
    else if (extra?.cliSession === null) delete session.cliSession;
    const msg: ChatMessage = {
      role,
      content,
      timestamp: extra?.timestamp ?? Date.now(),
      ...(toolCalls && toolCalls.length > 0 ? { toolCalls } : {}),
      ...(extra?.status && extra.status !== "ok" ? { status: extra.status } : {}),
      ...(extra?.errorText ? { errorText: extra.errorText } : {}),
      ...(extra?.attachments && extra.attachments.length > 0
        ? { attachments: extra.attachments.map((a) => ({ ...a })) }
        : {}),
    };
    session.messages.push(msg);
    session.updatedAt = Date.now();
    await this.writeSessionFile(session);
    this.notify();
    return msg;
  }

  async updateLastAssistantMessage(sessionId: string, content: string): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) return;
    const last = session.messages[session.messages.length - 1];
    if (last?.role === "assistant") {
      last.content = content;
      session.updatedAt = Date.now();
      await this.writeSessionFile(session);
      this.notify();
    }
  }

  // Messages to send back to the provider on the next turn: drops failed turns
  // and empty assistant placeholders so they don't poison the history.
  getMessagesForReplay(session: ChatSession): ChatMessage[] {
    return getMessagesForReplay(session);
  }

  // Stick (or unstick) an agent skill on a session. Once stuck, free-text
  // follow-ups continue the agent loop with this skill until cleared or a new
  // skill is run.
  async setAgentSkill(sessionId: string, skillName: string | undefined): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) return;
    if (session.agentSkillName === skillName) return;
    if (skillName) session.agentSkillName = skillName;
    else delete session.agentSkillName;
    session.updatedAt = Date.now();
    await this.writeSessionFile(session);
    this.notify();
  }

  // Record (or clear, with undefined) the CLI session a chat continues. A normal
  // write: outside changes are merged, never replaced. updatedAt is not bumped
  // (bookkeeping, not a new message), so the chat list order stays put.
  async setCliSession(sessionId: string, value: CliSessionState | undefined): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) return;
    if (sameCliSession(session.cliSession, value)) return;
    if (value) session.cliSession = { ...value };
    else delete session.cliSession;
    await this.writeSessionFile(session);
    this.notify();
  }

  async replaceSessionMessages(sessionId: string, messages: ChatMessage[]): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) return;
    session.messages = messages;
    session.updatedAt = Date.now();
    // A deliberate rewrite (compaction): never merge old turns back in; if the
    // file changed on disk, keep that version as a conflict copy first.
    await this.writeSessionFile(session, { replace: true });
    this.notify();
  }

  // Copy a session's file to _agent/chats/backups/<file>.<timestamp>.bak.md before a
  // destructive rewrite (compaction). Returns the backup path, or null when the
  // backup could not be made — callers must then refuse to proceed.
  async backupSession(id: string): Promise<string | null> {
    const session = this.getSession(id);
    const path = this.sessionPaths.get(id);
    if (!session || !path) return null;
    try {
      await this.queues.get(id)?.catch(() => undefined); // let in-flight writes land
      const adapter = this.plugin.app.vault.adapter;
      let content: string;
      try {
        content = (await adapter.exists(path)) ? await adapter.read(path) : serializeChat(session);
      } catch {
        content = serializeChat(session);
      }
      return await this.writeBackupFile(path, content, "bak");
    } catch (err) {
      console.warn(`ogstack: could not back up chat ${id}`, err);
      return null;
    }
  }

  async deleteSession(id: string): Promise<void> {
    const path = this.sessionPaths.get(id);
    this.sessions = this.sessions.filter((s) => s.id !== id);
    this.sessionPaths.delete(id);
    if (path) {
      this.known.delete(path);
      try {
        const adapter = this.plugin.app.vault.adapter;
        if (await adapter.exists(path)) await adapter.remove(path);
      } catch (err) {
        console.warn(`ogstack: could not delete chat file ${path}`, err);
      }
    }
    this.notify();
  }

  // ── Chat management (A45) ───────────────────────────────────────

  // Rename a chat. An empty or blank title clears it (display falls back to the
  // auto title). Does not change updatedAt, so the list order stays put.
  async setTitle(id: string, title: string): Promise<void> {
    const session = this.getSession(id);
    if (!session) return;
    const t = title.trim();
    if (t) session.title = t;
    else delete session.title;
    await this.writeSessionFile(session);
    this.notify();
  }

  // Title to show in lists: explicit title, else derived from the first user
  // message, else the note title. Derived titles are never persisted.
  getDisplayTitle(session: ChatSession): string {
    return displayTitleOf(session);
  }

  // Flips the pin flag and returns the new state (undefined when no such chat).
  async togglePin(id: string): Promise<boolean | undefined> {
    const session = this.getSession(id);
    if (!session) return undefined;
    if (session.pinned) delete session.pinned;
    else session.pinned = true;
    await this.writeSessionFile(session);
    this.notify();
    return !!session.pinned;
  }

  // Case-insensitive search over titles and message text. Every whitespace
  // separated term must match somewhere. Empty query returns every chat.
  searchSessions(query: string): ChatSession[] {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const all = this.getSessions();
    if (terms.length === 0) return all;
    return all.filter((s) => {
      const hay = [s.title ?? "", displayTitleOf(s), s.noteTitle, ...s.messages.map((m) => m.content)]
        .join("\n")
        .toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }

  // Short plain-text preview of the latest message, tags and markdown stripped.
  previewOf(session: ChatSession, maxLen = 100): string {
    return previewOf(session, maxLen);
  }

  // Soft delete: removes the chat (file included) but keeps an in-memory snapshot
  // for TRASH_TTL_MS so a UI "undo" toast can bring it back. Returns the token.
  async trashSession(id: string): Promise<string | null> {
    const session = this.getSession(id);
    if (!session) return null;
    this.purgeTrash();
    const path = this.sessionPaths.get(id) ?? this.buildFilePath(session);
    await this.queues.get(id)?.catch(() => undefined);
    const token = `trash-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.trash.set(token, { session, path, expires: Date.now() + TRASH_TTL_MS });
    await this.deleteSession(id);
    return token;
  }

  async restoreSession(token: string): Promise<ChatSession | null> {
    this.purgeTrash();
    const entry = this.trash.get(token);
    if (!entry) return null;
    this.trash.delete(token);
    const { session, path } = entry;
    const existing = this.getSession(session.id);
    if (existing) return existing;
    this.sessions.push(session);
    this.sessionPaths.set(session.id, path);
    await this.writeSessionFile(session, { path, replace: true });
    this.notify();
    return session;
  }

  private purgeTrash(): void {
    const now = Date.now();
    for (const [t, e] of this.trash) if (e.expires <= now) this.trash.delete(t);
  }

  // One markdown document containing every chat, newest first.
  exportAll(): string {
    const out: string[] = ["# ogstack chat export", ""];
    for (const s of this.getSessions()) {
      out.push(`## ${displayTitleOf(s).replace(/\n+/g, " ")}`);
      out.push(
        `- note: ${s.notePath === SCRATCH_NOTE_PATH ? "(none)" : s.notePath}`,
        `- created: ${new Date(s.createdAt).toISOString()}`,
        `- updated: ${new Date(s.updatedAt).toISOString()}`,
        ""
      );
      for (const m of s.messages) {
        out.push(`**${m.role}** (${new Date(m.timestamp).toISOString()})`, "", m.content, "");
        if (m.attachments?.length) out.push(`_images: ${m.attachments.map((a) => a.path).join(", ")}_`, "");
        if (m.toolCalls?.length) out.push(`_tools: ${m.toolCalls.map((t) => t.name).join(", ")}_`, "");
      }
    }
    return out.join("\n");
  }

  // ── Note rename / delete (A18) ──────────────────────────────────

  // Follow a renamed note: sessions attached to oldPath (or bound to it, or
  // mentioning it) move to newPath; matching sessions also adopt newTitle.
  // Also handles a renamed folder (paths under oldPath/ get the new prefix).
  // Returns the number of sessions changed.
  async handleNoteRename(oldPath: string, newPath: string, newTitle: string): Promise<number> {
    const remap = (p: string | undefined): string | undefined => {
      if (!p) return p;
      if (p === oldPath) return newPath;
      if (p.startsWith(oldPath + "/")) return newPath + p.slice(oldPath.length);
      return p;
    };
    const changed: ChatSession[] = [];
    for (const s of this.sessions) {
      let dirty = false;
      if (s.notePath !== SCRATCH_NOTE_PATH) {
        const np = remap(s.notePath) as string;
        if (np !== s.notePath) {
          s.noteTitle = s.notePath === oldPath ? newTitle : basename(np);
          s.notePath = np;
          delete s.orphaned;
          dirty = true;
        }
      }
      const bp = remap(s.boundNotePath);
      if (bp !== s.boundNotePath) { s.boundNotePath = bp; dirty = true; }
      if (s.mentionedPaths?.some((p) => remap(p) !== p)) {
        s.mentionedPaths = s.mentionedPaths.map((p) => remap(p) as string);
        dirty = true;
      }
      if (dirty) changed.push(s);
    }
    for (const s of changed) await this.writeSessionFile(s);
    if (changed.length > 0) this.notify();
    return changed.length;
  }

  // A note (or folder) was deleted: flag its chats as orphaned. Never deletes.
  async handleNoteDelete(path: string): Promise<number> {
    const changed = this.sessions.filter(
      (s) =>
        s.notePath !== SCRATCH_NOTE_PATH &&
        !s.orphaned &&
        (s.notePath === path || s.notePath.startsWith(path + "/"))
    );
    for (const s of changed) {
      s.orphaned = true;
      await this.writeSessionFile(s);
    }
    if (changed.length > 0) this.notify();
    return changed.length;
  }

  // A note appeared at a path (e.g. restored from trash): its chats are no longer orphans.
  async handleNoteCreate(path: string): Promise<number> {
    const changed = this.sessions.filter((s) => s.orphaned && s.notePath === path);
    for (const s of changed) {
      delete s.orphaned;
      await this.writeSessionFile(s);
    }
    if (changed.length > 0) this.notify();
    return changed.length;
  }

  getOrphanedSessions(): ChatSession[] {
    return this.getSessions().filter((s) => s.orphaned);
  }

  // Explicit cleanup, only ever called from a user action. Returns how many were removed.
  async deleteOrphans(): Promise<number> {
    const orphans = this.getOrphanedSessions();
    for (const s of orphans) await this.deleteSession(s.id);
    return orphans.length;
  }

  // ── Outside changes (A19) ───────────────────────────────────────

  // True when a vault path is a chat file this store owns (backups excluded).
  isChatFilePath(path: string): boolean {
    return (
      path.startsWith(CHATS_FOLDER + "/") &&
      !path.startsWith(BACKUPS_FOLDER + "/") &&
      !path.slice(CHATS_FOLDER.length + 1).includes("/") &&
      path.endsWith(".md")
    );
  }

  // Vault event entry point. With a path: re-read that one file; without: rescan
  // the whole folder. Echoes of our own writes are recognised and ignored.
  async reloadFromDisk(path?: string): Promise<void> {
    try {
      if (path === undefined) {
        await this.scanFolder();
        this.notify();
        return;
      }
      if (!this.isChatFilePath(path)) return;
      const adapter = this.plugin.app.vault.adapter;
      if (!(await adapter.exists(path))) { await this.reloadFromDisk(); return; }
      const content = await adapter.read(path);
      if (this.known.get(path)?.content === content) return; // our own write
      const parsed = parseChatFile(content);
      if (!parsed) return;
      const existing = this.getSession(parsed.id);
      if (existing && this.sessionPaths.get(parsed.id) === path && !this.duplicatePaths.has(parsed.id)) {
        await this.rememberFile(path, content);
        if ((this.pendingWrites.get(parsed.id) ?? 0) > 0) {
          adoptSession(existing, mergeSessions(existing, parsed));
        } else {
          adoptSession(existing, parsed);
        }
        this.notify();
        return;
      }
      await this.scanFolder();
      this.notify();
    } catch (err) {
      console.warn(`ogstack: could not reload chat file ${path ?? "(folder)"}`, err);
    }
  }

  // ── File I/O ────────────────────────────────────────────────────

  private async ensureChatsFolder(): Promise<void> {
    const adapter = this.plugin.app.vault.adapter;
    if (!(await adapter.exists("_agent"))) {
      try { await adapter.mkdir("_agent"); } catch { /* concurrent create ok */ }
    }
    if (!(await adapter.exists(CHATS_FOLDER))) {
      try { await adapter.mkdir(CHATS_FOLDER); } catch { /* concurrent create ok */ }
    }
  }

  // Reads every chat file, resolves duplicate ids deterministically, and
  // reconciles the in-memory cache. Sessions with writes in flight are merged,
  // not replaced, so a rescan can never drop unsaved local turns.
  private async scanFolder(): Promise<void> {
    const adapter = this.plugin.app.vault.adapter;
    if (!(await adapter.exists(CHATS_FOLDER))) return;
    const listing = await adapter.list(CHATS_FOLDER);
    const mdFiles = listing.files.filter((f) => this.isChatFilePath(f)).sort();

    // Read all session files in parallel — sequential reads add up fast for
    // power users with hundreds of saved chats.
    const results = await Promise.allSettled(
      mdFiles.map(async (filePath) => ({ filePath, content: await adapter.read(filePath) }))
    );

    const byId = new Map<string, { filePath: string; content: string; session: ChatSession }[]>();
    for (const r of results) {
      if (r.status === "rejected") {
        console.warn("ogstack: could not read a chat file during scan", r.reason);
        continue;
      }
      const { filePath, content } = r.value;
      try {
        const session = parseChatFile(content);
        if (!session) continue;
        const list = byId.get(session.id) ?? [];
        list.push({ filePath, content, session });
        byId.set(session.id, list);
      } catch (err) {
        console.warn(`ogstack: could not parse chat file ${filePath}`, err);
      }
    }

    const loaded: ChatSession[] = [];
    this.duplicatePaths.clear();
    for (const [id, entries] of byId) {
      // Deterministic winner: newest updatedAt, then most messages, then path order.
      entries.sort(
        (a, b) =>
          b.session.updatedAt - a.session.updatedAt ||
          b.session.messages.length - a.session.messages.length ||
          (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0)
      );
      const winner = entries[0];
      let resolved = winner.session;
      for (const loser of entries.slice(1)) resolved = mergeSessions(resolved, loser.session);
      if (entries.length > 1) this.duplicatePaths.set(id, entries.slice(1).map((e) => e.filePath));

      const existing = this.getSession(id);
      const pending = (this.pendingWrites.get(id) ?? 0) > 0;
      if (existing) {
        adoptSession(existing, pending ? mergeSessions(existing, resolved) : resolved);
        loaded.push(existing);
      } else {
        loaded.push(resolved);
      }
      this.sessionPaths.set(id, winner.filePath);
      await this.rememberFile(winner.filePath, winner.content);
    }

    // Keep sessions that are mid-write (file may not exist yet).
    for (const s of this.sessions) {
      if (!byId.has(s.id) && (this.pendingWrites.get(s.id) ?? 0) > 0) loaded.push(s);
    }
    for (const id of [...this.sessionPaths.keys()]) {
      if (!loaded.some((s) => s.id === id)) {
        const p = this.sessionPaths.get(id);
        this.sessionPaths.delete(id);
        if (p) this.known.delete(p);
      }
    }
    this.sessions = loaded;
  }

  private buildFilePath(session: ChatSession): string {
    const slug = session.notePath === SCRATCH_NOTE_PATH || !session.notePath
      ? "_scratch"
      : slugify(session.noteTitle || basename(session.notePath));
    return `${CHATS_FOLDER}/${slug}__${session.id}.md`;
  }

  private async statMtime(path: string): Promise<number | null | undefined> {
    const adapter = this.plugin.app.vault.adapter as { stat?: (p: string) => Promise<{ mtime: number } | null> };
    if (typeof adapter.stat !== "function") return undefined; // unsupported
    try {
      const st = await adapter.stat(path);
      return st ? st.mtime : null;
    } catch {
      return undefined;
    }
  }

  private async rememberFile(path: string, content: string): Promise<void> {
    const mtime = await this.statMtime(path);
    this.known.set(path, { content, ...(typeof mtime === "number" ? { mtime } : {}) });
  }

  // Returns the on-disk content when it changed since we last wrote/read it
  // (mtime fast path, content comparison as the authority), else null.
  private async externalChange(path: string): Promise<string | null> {
    const adapter = this.plugin.app.vault.adapter;
    const known = this.known.get(path);
    const mtime = await this.statMtime(path);
    if (mtime === null) return null; // file is gone: nothing to clobber
    if (known && typeof mtime === "number" && known.mtime === mtime) return null;
    if (!(await adapter.exists(path))) return null;
    const disk = await adapter.read(path);
    if (known && disk === known.content) {
      if (typeof mtime === "number") this.known.set(path, { content: disk, mtime });
      return null;
    }
    return disk;
  }

  // Queue a write for this session. Serialization happens when the write runs,
  // so queued writes always persist the newest in-memory state.
  private writeSessionFile(
    session: ChatSession,
    opts: { path?: string; replace?: boolean } = {}
  ): Promise<void> {
    const id = session.id;
    const prev = this.queues.get(id) ?? Promise.resolve();
    this.pendingWrites.set(id, (this.pendingWrites.get(id) ?? 0) + 1);
    const run = prev.catch(() => undefined).then(() => this.doWrite(session, opts));
    this.queues.set(id, run);
    const done = () => {
      const n = (this.pendingWrites.get(id) ?? 1) - 1;
      if (n <= 0) this.pendingWrites.delete(id);
      else this.pendingWrites.set(id, n);
      if (this.queues.get(id) === run) this.queues.delete(id);
    };
    run.then(done, done);
    return run;
  }

  private async doWrite(session: ChatSession, opts: { path?: string; replace?: boolean }): Promise<void> {
    const adapter = this.plugin.app.vault.adapter;
    const path = opts.path ?? this.sessionPaths.get(session.id) ?? this.buildFilePath(session);
    this.sessionPaths.set(session.id, path);
    await this.ensureChatsFolder();

    let merged = false;
    const disk = await this.externalChange(path);
    if (disk !== null) {
      const remote = parseChatFile(disk);
      if (opts.replace || !remote || remote.id !== session.id) {
        // Deliberate rewrite, or the file is not a readable copy of this chat:
        // keep what was there as a conflict copy before overwriting.
        try { await this.writeBackupFile(path, disk, "conflict"); }
        catch (err) { console.warn(`ogstack: could not save conflict copy of ${path}`, err); }
      } else {
        adoptSession(session, mergeSessions(session, remote));
        merged = true;
      }
    }

    const content = serializeChat(session);
    await adapter.write(path, content);
    await this.rememberFile(path, content);
    if (merged) this.notify();
  }

  private async writeBackupFile(sourcePath: string, content: string, kind: "bak" | "conflict"): Promise<string> {
    const adapter = this.plugin.app.vault.adapter;
    await this.ensureChatsFolder();
    if (!(await adapter.exists(BACKUPS_FOLDER))) {
      try { await adapter.mkdir(BACKUPS_FOLDER); } catch { /* concurrent create ok */ }
    }
    const file = (sourcePath.split("/").pop() ?? sourcePath).replace(/\.md$/, "");
    const stamp = Date.now();
    let dest = `${BACKUPS_FOLDER}/${file}.${stamp}.${kind}.md`;
    for (let n = 1; await adapter.exists(dest); n++) {
      dest = `${BACKUPS_FOLDER}/${file}.${stamp}-${n}.${kind}.md`;
    }
    await adapter.write(dest, content);
    if (kind === "bak" && (await adapter.read(dest)) !== content) {
      throw new Error("backup verification failed");
    }
    return dest;
  }

  // ── Migration ──────────────────────────────────────────────────

  private async migrateFromDataJsonIfNeeded(): Promise<void> {
    const data = (await this.plugin.loadData()) as { chatSessions?: ChatSession[] } | null;
    const old = data?.chatSessions;
    if (!old || !Array.isArray(old) || old.length === 0) return;

    await this.ensureChatsFolder();
    const adapter = this.plugin.app.vault.adapter;
    let migrated = 0;

    for (const session of old) {
      if (!session?.id) continue;
      const path = `${CHATS_FOLDER}/${
        session.notePath === SCRATCH_NOTE_PATH || !session.notePath
          ? "_scratch"
          : slugify(session.noteTitle || basename(session.notePath))
      }__${session.id}.md`;
      try {
        if (await adapter.exists(path)) continue;
        await adapter.write(path, serializeChat(session));
        migrated++;
      } catch (err) {
        console.warn(`ogstack: failed migrating session ${session.id}`, err);
      }
    }

    // Clear chatSessions from data.json but preserve everything else (settings)
    const rest = { ...(data ?? {}) } as Record<string, unknown>;
    delete rest.chatSessions;
    await this.plugin.saveData(rest);

    if (migrated > 0) {
      console.debug(`ogstack: migrated ${migrated} chat session(s) to ${CHATS_FOLDER}/`);
    }
  }
}

// ── Vault event wiring ────────────────────────────────────────────

// Registers vault listeners that keep the store in step with the vault:
//  - changes inside _agent/chats (sync, hand edits) reload the affected chats
//  - renamed notes/folders update their chats; deleted ones flag them orphaned
// Call once from onload; the work happens when events fire.
export function registerChatStoreEvents(plugin: {
  app: { vault: Pick<Vault, "on"> };
  chatStore: ChatStore;
  registerEvent: (ref: EventRef) => void;
}): void {
  const vault = plugin.app.vault;
  const store = () => plugin.chatStore;
  const inBackups = (p: string) => p.startsWith(BACKUPS_FOLDER + "/");
  const isChatsArea = (p: string) => p.startsWith(CHATS_FOLDER + "/") || p === CHATS_FOLDER;
  const isNote = (f: unknown): f is TFile => f instanceof TFile && f.extension === "md";
  const guard = (p: Promise<unknown>) => { p.catch((e) => console.warn("ogstack: chat store event failed", e)); };

  plugin.registerEvent(vault.on("create", (file: TAbstractFile) => {
    if (isChatsArea(file.path)) {
      if (store().isChatFilePath(file.path)) guard(store().reloadFromDisk(file.path));
    } else if (isNote(file)) {
      guard(store().handleNoteCreate(file.path));
    }
  }));
  plugin.registerEvent(vault.on("modify", (file: TAbstractFile) => {
    if (store().isChatFilePath(file.path)) guard(store().reloadFromDisk(file.path));
  }));
  plugin.registerEvent(vault.on("delete", (file: TAbstractFile) => {
    if (isChatsArea(file.path)) {
      if (!inBackups(file.path)) guard(store().reloadFromDisk());
    } else if (isNote(file) || file instanceof TFolder) {
      guard(store().handleNoteDelete(file.path));
    }
  }));
  plugin.registerEvent(vault.on("rename", (file: TAbstractFile, oldPath: string) => {
    if (isChatsArea(file.path) || isChatsArea(oldPath)) {
      if (!(inBackups(file.path) && inBackups(oldPath))) guard(store().reloadFromDisk());
    } else if (isNote(file)) {
      guard(store().handleNoteRename(oldPath, file.path, file.basename));
    } else if (file instanceof TFolder) {
      guard(store().handleNoteRename(oldPath, file.path, file.name));
    }
  }));
}

// ── Merge helpers ─────────────────────────────────────────────────

function messageKeys(msgs: ChatMessage[]): string[] {
  const seen = new Map<string, number>();
  return msgs.map((m) => {
    const base = `${m.role}:${m.timestamp}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}#${n}`;
  });
}

// Union of two versions of one chat. Messages are matched by role + timestamp;
// when both sides have the same message, `local` wins. Metadata comes from the
// side with the newer updatedAt (local on a tie).
export function mergeSessions(local: ChatSession, remote: ChatSession): ChatSession {
  const have = new Set(messageKeys(local.messages));
  const extra: ChatMessage[] = [];
  messageKeys(remote.messages).forEach((k, i) => { if (!have.has(k)) extra.push(remote.messages[i]); });
  const messages = [...local.messages, ...extra]
    .map((m, i) => ({ m, i }))
    .sort((a, b) => a.m.timestamp - b.m.timestamp || a.i - b.i)
    .map((x) => x.m);
  const base = remote.updatedAt > local.updatedAt ? remote : local;
  const out: ChatSession = {
    ...base,
    messages,
    createdAt: Math.min(local.createdAt, remote.createdAt),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
  // A CLI session describes one exact history. When the merge brought in
  // messages the newer side did not have, it no longer does: drop it so the
  // next turn starts a fresh CLI session with a full replay.
  if (out.cliSession && messages.length !== base.messages.length) delete out.cliSession;
  return out;
}

export function sameCliSession(a: CliSessionState | undefined, b: CliSessionState | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.kind === b.kind && a.id === b.id && a.count === b.count && a.hash === b.hash && a.ctxHash === b.ctxHash;
}

// Frontmatter value of cliSession: validated, unknown keys dropped. Undefined when unusable.
function parseCliSession(raw: string | undefined): CliSessionState | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (!v || typeof v !== "object") return undefined;
    const { kind, id, count, hash, ctxHash } = v;
    if (typeof kind !== "string" || !CLI_KINDS.includes(kind)) return undefined;
    if (typeof id !== "string" || !id || typeof hash !== "string" || !hash) return undefined;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return undefined;
    return { kind: kind as CliKind, id, count, hash, ...(typeof ctxHash === "string" && ctxHash ? { ctxHash } : {}) };
  } catch {
    return undefined;
  }
}

// Overwrite `target` with `src` in place so UI references to the object stay valid.
function adoptSession(target: ChatSession, src: ChatSession): void {
  if (target === src) return;
  const t = target as unknown as Record<string, unknown>;
  for (const k of Object.keys(t)) {
    if (!(k in src)) delete t[k];
  }
  Object.assign(target, src);
}

// ── Display helpers ───────────────────────────────────────────────

// Plain text from chat markdown: drops <ASK> and other tags, code fences,
// link/wikilink syntax, heading/list/quote markers and emphasis.
export function stripMarkup(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?[A-Za-z][^>\n]*>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/(\*\*|__|~~|`|\*)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function clip(s: string, max: number): string {
  return s.length > max ? s.slice(0, Math.max(1, max - 1)).trimEnd() + "…" : s;
}

// Title derived from the first user message (~60 chars), or "" when there is none.
export function deriveTitle(session: ChatSession, maxLen = 60): string {
  const first = session.messages.find((m) => m.role === "user" && stripMarkup(m.content));
  return first ? clip(stripMarkup(first.content), maxLen) : "";
}

export function displayTitleOf(session: ChatSession): string {
  return session.title || deriveTitle(session) || session.noteTitle || "Chat";
}

export function previewOf(session: ChatSession, maxLen = 100): string {
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const t = stripMarkup(session.messages[i].content);
    if (t) return clip(t, maxLen);
  }
  return "";
}

// ── Serialization ─────────────────────────────────────────────────

export function getMessagesForReplay(session: ChatSession): ChatMessage[] {
  return session.messages.filter((m) => {
    const empty = !m.content || m.content.trim() === "";
    if (m.status === "error") return false;
    if (m.status === "partial" && empty) return false;
    if (m.role === "assistant" && empty) return false;
    return true;
  });
}

// Content escaping (A56): a line in message text that looks like one of our own
// comment markers would be read back as structure. A zero-width space after
// "<!--" breaks the match; extra ones are added to any already present so the
// transform is reversible.
const ZWSP = "\u200b";
function escapeContent(text: string): string {
  return text.replace(/<!--(\u200b*)(\s*)ogstack:/g, `<!--${ZWSP}$1$2ogstack:`);
}
function unescapeContent(text: string): string {
  return text.replace(/<!--\u200b(\u200b*)(\s*)ogstack:/g, "<!--$1$2ogstack:");
}

// Tool outputs are cut to MAX_STORED_TOOL_OUTPUT chars in the file (A58); the
// marker counts toward the limit so re-saving a cut output is stable.
function truncateToolOutput(output: unknown): string {
  const text = typeof output === "string" ? output : output === null || output === undefined ? "" : JSON.stringify(output);
  if (text.length <= MAX_STORED_TOOL_OUTPUT) return text;
  const marker = `\n…[truncated ${text.length} chars]`;
  return text.slice(0, MAX_STORED_TOOL_OUTPUT - marker.length) + marker;
}

// JSON for the tools comment. < and > become unicode escapes so output text
// can never contain a comment terminator ("-->").
function encodeTools(calls: ToolCall[]): string {
  const json = JSON.stringify(calls.map((c) => ({ ...c, output: truncateToolOutput(c.output) })))
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");
  return `<!-- ogstack:tools\n${json}\n-->\n`;
}

function encodeMeta(m: ChatMessage): string {
  const meta: Record<string, unknown> = {};
  if (m.status) meta.status = m.status;
  if (m.errorText) meta.errorText = m.errorText;
  if (m.attachments && m.attachments.length > 0) {
    meta.attachments = m.attachments.map((a) => ({ path: a.path, mediaType: a.mediaType, bytes: a.bytes }));
  }
  if (Object.keys(meta).length === 0) return "";
  // Escape < and > so the JSON can never contain a comment terminator.
  const json = JSON.stringify(meta).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return `<!-- ogstack:meta ${json} -->\n`;
}

export function serializeChat(session: ChatSession): string {
  const fmLines = [
    "---",
    "ogstack: chat",
    `id: ${session.id}`,
    `notePath: ${yamlScalar(session.notePath)}`,
    `noteTitle: ${yamlScalar(session.noteTitle)}`,
    `createdAt: ${session.createdAt}`,
    `updatedAt: ${session.updatedAt}`,
    ...(session.agentSkillName ? [`agentSkillName: ${yamlScalar(session.agentSkillName)}`] : []),
    ...(session.skillName ? [`skillName: ${yamlScalar(session.skillName)}`] : []),
    ...(session.boundNotePath ? [`boundNotePath: ${yamlScalar(session.boundNotePath)}`] : []),
    ...(session.mentionedPaths && session.mentionedPaths.length > 0
      ? [`mentionedPaths: ${yamlScalar(JSON.stringify(session.mentionedPaths))}`]
      : []),
    ...(session.title ? [`title: ${yamlScalar(session.title)}`] : []),
    ...(session.pinned ? ["pinned: true"] : []),
    ...(session.followNote !== undefined ? [`followNote: ${session.followNote ? "true" : "false"}`] : []),
    ...(session.orphaned ? ["orphaned: true"] : []),
    ...(session.cliSession ? [`cliSession: ${yamlScalar(JSON.stringify(session.cliSession))}`] : []),
    "---",
    "",
  ];
  const body = session.messages
    .map((m) => {
      const header = `<!-- ogstack:msg role=${m.role} time=${m.timestamp} -->\n`;
      const tools = m.toolCalls && m.toolCalls.length > 0 ? encodeTools(m.toolCalls) : "";
      return `${header}${encodeMeta(m)}${tools}${escapeContent(m.content)}\n`;
    })
    .join("\n");
  return fmLines.join("\n") + body;
}

export function parseChatFile(content: string): ChatSession | null {
  const fmMatch = content.match(FM_RX);
  if (!fmMatch) return null;
  const fmText = fmMatch[1];
  const body = fmMatch[2];

  // Quick reject if not our format
  if (!/^\s*ogstack:\s*chat\s*$/m.test(fmText)) return null;

  const fm = parseYamlFrontmatter(fmText);
  if (!fm || !fm.id) return null;

  // Split body into messages by delimiter. The regex has 2 capture groups so
  // String.split returns: [pre, role, time, msgBody, role, time, msgBody, ...]
  const parts = body.split(MSG_DELIM_RX);
  const messages: ChatMessage[] = [];
  for (let i = 1; i + 2 < parts.length || i + 1 < parts.length; i += 3) {
    const isLast = i + 3 >= parts.length;
    const role = parts[i] as "user" | "assistant";
    const time = parseInt(parts[i + 1], 10);
    // Strip only the structural newlines: the serializer adds one after the
    // content, plus one from `.join("\n")` between messages. Newlines that were
    // part of the content itself are kept.
    let msgBody = (parts[i + 2] ?? "").replace(isLast ? /(?:\r?\n)?$/ : /(?:\r?\n){0,2}$/, "");
    if (role !== "user" && role !== "assistant") continue;

    // Optional ogstack:meta comment (status / errorText / attachments) right after the header
    let status: MessageStatus | undefined;
    let errorText: string | undefined;
    let attachments: ChatAttachment[] | undefined;
    const metaMatch = msgBody.match(META_BLOCK_RX);
    if (metaMatch) {
      try {
        const parsed = JSON.parse(metaMatch[1]) as { status?: unknown; errorText?: unknown; attachments?: unknown };
        if (typeof parsed.status === "string" && MESSAGE_STATUSES.includes(parsed.status)) {
          status = parsed.status as MessageStatus;
        }
        if (typeof parsed.errorText === "string") errorText = parsed.errorText;
        attachments = parseAttachments(parsed.attachments);
      } catch {
        // ignore malformed meta block
      }
      msgBody = msgBody.slice(metaMatch[0].length);
    }

    // Optional ogstack:tools block immediately after the msg header / meta
    let toolCalls: ToolCall[] | undefined;
    const toolsMatch = msgBody.match(TOOLS_BLOCK_RX);
    if (toolsMatch) {
      try {
        const parsed: unknown = JSON.parse(toolsMatch[1]);
        if (Array.isArray(parsed)) toolCalls = parsed as ToolCall[];
      } catch {
        // ignore malformed tools block, keep content as-is
      }
      msgBody = msgBody.slice(toolsMatch[0].length);
    }

    messages.push({
      role,
      content: unescapeContent(msgBody),
      timestamp: isNaN(time) ? Date.now() : time,
      ...(toolCalls ? { toolCalls } : {}),
      ...(status ? { status } : {}),
      ...(errorText ? { errorText } : {}),
      ...(attachments ? { attachments } : {}),
    });
    if (i + 2 >= parts.length) break;
  }

  let mentionedPaths: string[] | undefined;
  if (fm.mentionedPaths) {
    try {
      const parsed: unknown = JSON.parse(fm.mentionedPaths);
      if (Array.isArray(parsed)) mentionedPaths = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      // ignore malformed list
    }
  }

  const cliSession = parseCliSession(fm.cliSession);

  return {
    id: fm.id,
    notePath: fm.notePath ?? "",
    noteTitle: fm.noteTitle ?? "",
    createdAt: parseInt(fm.createdAt, 10) || Date.now(),
    updatedAt: parseInt(fm.updatedAt, 10) || Date.now(),
    messages,
    ...(fm.agentSkillName ? { agentSkillName: fm.agentSkillName } : {}),
    ...(fm.skillName ? { skillName: fm.skillName } : {}),
    ...(fm.boundNotePath ? { boundNotePath: fm.boundNotePath } : {}),
    ...(mentionedPaths ? { mentionedPaths } : {}),
    ...(fm.title ? { title: fm.title } : {}),
    ...(fm.pinned === "true" ? { pinned: true } : {}),
    ...(fm.followNote === "true" || fm.followNote === "false" ? { followNote: fm.followNote === "true" } : {}),
    ...(fm.orphaned === "true" ? { orphaned: true } : {}),
    ...(cliSession ? { cliSession } : {}),
  };
}

// Attachment list from a meta comment: well-formed entries only, unknown keys
// dropped. Undefined when there are none. Whether a path may be read is decided
// at replay time (src/chat/attachments.ts), not here.
function parseAttachments(raw: unknown): ChatAttachment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ChatAttachment[] = [];
  for (const a of raw) {
    if (!a || typeof a !== "object") continue;
    const { path, mediaType, bytes } = a as Record<string, unknown>;
    if (typeof path !== "string" || !path || typeof mediaType !== "string" || !mediaType) continue;
    out.push({ path, mediaType, bytes: typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0 ? bytes : 0 });
  }
  return out.length > 0 ? out : undefined;
}

function yamlScalar(s: string): string {
  if (s === "") return '""';
  // Quote if it has YAML-special chars or leading/trailing whitespace
  if (/[:#"'\n\r]|^[\s\-?!&*|>%@`]|\s$/.test(s)) {
    return `"${s
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t")}"`;
  }
  return s;
}

function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/\.md$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s || "untitled";
}

function basename(path: string): string {
  const last = path.split("/").pop() ?? path;
  return last.replace(/\.md$/, "");
}
