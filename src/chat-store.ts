import type GStackPlugin from "./main";
import { parseYamlFrontmatter } from "./yaml-mini";

export interface ToolCall {
  // Anthropic tool_use_id (e.g. "toolu_01ABC…"). Optional for back-compat with
  // sessions persisted before id-tracking landed.
  id?: string;
  name: string;
  input: Record<string, unknown>;
  output: string;
  isError: boolean;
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
}

export type MessageStatus = "ok" | "error" | "partial" | "stopped";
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
}

const CHATS_FOLDER = "_agent/chats";
export const SCRATCH_NOTE_PATH = "__ogstack_scratch__";
const MSG_DELIM_RX = /<!--\s*ogstack:msg\s+role=(user|assistant)\s+time=(\d+)\s*-->\r?\n?/g;
// Optional per-message metadata comment written right after the msg header:
//   <!-- ogstack:meta {"status":"error","errorText":"..."} -->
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
    await this.writeSessionFile(session, path);
    this.notify();
    return session;
  }

  async addMessage(
    sessionId: string,
    role: "user" | "assistant",
    content: string,
    toolCalls?: ToolCall[]
  ): Promise<ChatMessage> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);
    const msg: ChatMessage = {
      role,
      content,
      timestamp: Date.now(),
      ...(toolCalls && toolCalls.length > 0 ? { toolCalls } : {}),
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

  async replaceSessionMessages(sessionId: string, messages: ChatMessage[]): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) return;
    session.messages = messages;
    session.updatedAt = Date.now();
    await this.writeSessionFile(session);
    this.notify();
  }

  // Wave-2 contract (audit A7): copy a session's file to a backup location before
  // a destructive rewrite (compaction). Returns the backup path, or null when the
  // backup could not be made — callers must then refuse to proceed.
  async backupSession(_id: string): Promise<string | null> {
    return null;
  }

  async deleteSession(id: string): Promise<void> {
    const path = this.sessionPaths.get(id);
    this.sessions = this.sessions.filter((s) => s.id !== id);
    this.sessionPaths.delete(id);
    if (path) {
      try {
        const adapter = this.plugin.app.vault.adapter;
        if (await adapter.exists(path)) await adapter.remove(path);
      } catch (err) {
        console.warn(`ogstack: could not delete chat file ${path}`, err);
      }
    }
    this.notify();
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

  private async scanFolder(): Promise<void> {
    const adapter = this.plugin.app.vault.adapter;
    if (!(await adapter.exists(CHATS_FOLDER))) return;
    const listing = await adapter.list(CHATS_FOLDER);
    const mdFiles = listing.files.filter((f) => f.endsWith(".md"));

    // Read all session files in parallel — sequential reads add up fast for
    // power users with hundreds of saved chats.
    const results = await Promise.allSettled(
      mdFiles.map(async (filePath) => ({ filePath, content: await adapter.read(filePath) }))
    );

    const loaded: ChatSession[] = [];
    for (const r of results) {
      if (r.status === "rejected") {
        console.warn("ogstack: could not read a chat file during scan", r.reason);
        continue;
      }
      const { filePath, content } = r.value;
      try {
        const session = parseChatFile(content);
        if (!session) continue;
        loaded.push(session);
        this.sessionPaths.set(session.id, filePath);
      } catch (err) {
        console.warn(`ogstack: could not parse chat file ${filePath}`, err);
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

  private async writeSessionFile(session: ChatSession, explicitPath?: string): Promise<void> {
    const path = explicitPath ?? this.sessionPaths.get(session.id) ?? this.buildFilePath(session);
    this.sessionPaths.set(session.id, path);
    await this.ensureChatsFolder();
    await this.plugin.app.vault.adapter.write(path, serializeChat(session));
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
      console.log(`ogstack: migrated ${migrated} chat session(s) to ${CHATS_FOLDER}/`);
    }
  }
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

function encodeMeta(m: ChatMessage): string {
  const meta: Record<string, string> = {};
  if (m.status) meta.status = m.status;
  if (m.errorText) meta.errorText = m.errorText;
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
    "---",
    "",
  ];
  const body = session.messages
    .map((m) => {
      const header = `<!-- ogstack:msg role=${m.role} time=${m.timestamp} -->\n`;
      const tools = m.toolCalls && m.toolCalls.length > 0
        ? `<!-- ogstack:tools\n${JSON.stringify(m.toolCalls)}\n-->\n`
        : "";
      return `${header}${encodeMeta(m)}${tools}${m.content}\n`;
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
    const role = parts[i] as "user" | "assistant";
    const time = parseInt(parts[i + 1], 10);
    // Strip any trailing newlines: the serializer adds one after the message
    // content, plus another from the `.join("\n")` that glues messages together.
    let msgBody = (parts[i + 2] ?? "").replace(/[\r\n]+$/, "");
    if (role !== "user" && role !== "assistant") continue;

    // Optional ogstack:meta comment (status / errorText) right after the header
    let status: MessageStatus | undefined;
    let errorText: string | undefined;
    const metaMatch = msgBody.match(META_BLOCK_RX);
    if (metaMatch) {
      try {
        const parsed = JSON.parse(metaMatch[1]) as { status?: unknown; errorText?: unknown };
        if (typeof parsed.status === "string" && MESSAGE_STATUSES.includes(parsed.status)) {
          status = parsed.status as MessageStatus;
        }
        if (typeof parsed.errorText === "string") errorText = parsed.errorText;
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
        const parsed = JSON.parse(toolsMatch[1]);
        if (Array.isArray(parsed)) toolCalls = parsed as ToolCall[];
      } catch {
        // ignore malformed tools block, keep content as-is
      }
      msgBody = msgBody.slice(toolsMatch[0].length);
    }

    messages.push({
      role,
      content: msgBody,
      timestamp: isNaN(time) ? Date.now() : time,
      ...(toolCalls ? { toolCalls } : {}),
      ...(status ? { status } : {}),
      ...(errorText ? { errorText } : {}),
    });
    if (i + 2 >= parts.length) break;
  }

  let mentionedPaths: string[] | undefined;
  if (fm.mentionedPaths) {
    try {
      const parsed = JSON.parse(fm.mentionedPaths);
      if (Array.isArray(parsed)) mentionedPaths = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      // ignore malformed list
    }
  }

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
  };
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
