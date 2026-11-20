import type { App } from "obsidian";
import { TFile } from "obsidian";
import { SCRATCH_NOTE_PATH } from "../chat-store";
import type { ChatMessage, ChatSession, ChatStore, CliSessionState, MessageStatus, ToolCall } from "../chat-store";

// Session-level writes the chat flow needs, built only on ChatStore's public
// API (getSession / addMessage / replaceSessionMessages / setAgentSkill).
// AGENT NOTE: ChatStore has no "update fields" or "add message with status"
// method yet, so these helpers mutate the live session object returned by
// getSession() and persist it with replaceSessionMessages(). If ChatStore ever
// returns copies from getSession(), switch these to a real store method.

export type SessionMetaPatch = Partial<
  Pick<ChatSession, "skillName" | "agentSkillName" | "boundNotePath" | "mentionedPaths" | "title" | "followNote">
>;

const MAX_MENTIONED_PATHS = 20;

export function isScratchPath(path: string | undefined | null): boolean {
  return !path || path === SCRATCH_NOTE_PATH;
}

export async function updateSessionMeta(store: ChatStore, sessionId: string, patch: SessionMetaPatch): Promise<void> {
  const session = store.getSession(sessionId);
  if (!session) throw new Error(`Chat ${sessionId} not found`);
  let changed = false;
  for (const [k, v] of Object.entries(patch) as Array<[keyof SessionMetaPatch, unknown]>) {
    const current = (session as unknown as Record<string, unknown>)[k];
    if (v === undefined) {
      if (current !== undefined) {
        delete (session as unknown as Record<string, unknown>)[k];
        changed = true;
      }
    } else if (JSON.stringify(current) !== JSON.stringify(v)) {
      (session as unknown as Record<string, unknown>)[k] = v;
      changed = true;
    }
  }
  if (changed) await store.replaceSessionMessages(sessionId, session.messages);
}

// Record the skill a session runs with (A2). Agent stickiness goes through the
// store's own setter; the rest is session metadata.
export async function setSessionSkill(
  store: ChatStore,
  sessionId: string,
  skill: { name: string; agent: boolean } | null,
  boundNotePath?: string
): Promise<void> {
  await store.setAgentSkill(sessionId, skill?.agent ? skill.name : undefined);
  const patch: SessionMetaPatch = { skillName: skill ? skill.name : undefined };
  if (boundNotePath !== undefined) patch.boundNotePath = boundNotePath;
  await updateSessionMeta(store, sessionId, patch);
}

// Newest mention first, deduped, capped.
export function mergeMentionedPaths(existing: string[] | undefined, added: string[]): string[] {
  const out: string[] = [];
  for (const p of [...added].reverse().concat(existing ?? [])) {
    if (p && !out.includes(p)) out.push(p);
  }
  return out.slice(0, MAX_MENTIONED_PATHS);
}

export async function rememberMentions(store: ChatStore, sessionId: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const session = store.getSession(sessionId);
  if (!session) return;
  const merged = mergeMentionedPaths(session.mentionedPaths, paths);
  await updateSessionMeta(store, sessionId, { mentionedPaths: merged });
}

export interface AssistantRecord {
  content: string;
  status?: MessageStatus;
  errorText?: string;
  toolCalls?: ToolCall[];
  /** CLI session to store with this message (null clears it, absent leaves it). Saved in the same write. */
  cliSession?: CliSessionState | null;
  /** Message time; defaults to now. */
  timestamp?: number;
}

// Append an assistant message with its outcome (A6/A14). An "ok" status is not
// written (absent means ok in the file format).
export async function appendAssistantMessage(store: ChatStore, sessionId: string, rec: AssistantRecord): Promise<ChatMessage> {
  if (!store.getSession(sessionId)) throw new Error(`Chat ${sessionId} not found`);
  // Normal append path: merges with outside (sync) changes instead of replacing them.
  return store.addMessage(sessionId, "assistant", rec.content, rec.toolCalls, {
    status: rec.status,
    errorText: rec.errorText,
    ...(rec.cliSession !== undefined ? { cliSession: rec.cliSession } : {}),
    ...(rec.timestamp !== undefined ? { timestamp: rec.timestamp } : {}),
  });
}

// Retry / Regenerate: remove the trailing assistant message(s) so the last
// stored turn is the user's message again. Returns how many were removed.
export async function dropTrailingAssistant(store: ChatStore, sessionId: string): Promise<number> {
  const session = store.getSession(sessionId);
  if (!session) return 0;
  let end = session.messages.length;
  while (end > 0 && session.messages[end - 1].role === "assistant") end--;
  const removed = session.messages.length - end;
  if (removed > 0) await store.replaceSessionMessages(sessionId, session.messages.slice(0, end));
  return removed;
}

// The note a session's context is built from: the active note in follow-note
// mode, else the bound note, else the note the chat was created for. Scratch
// chats have none. Returns null when the note no longer exists.
export function contextPathFor(session: ChatSession, activePath: string | null): string | null {
  if (session.followNote) return activePath;
  const p = session.boundNotePath ?? session.notePath;
  return isScratchPath(p) ? null : p;
}

export function contextFileFor(app: App, session: ChatSession, activePath: string | null): TFile | null {
  const p = contextPathFor(session, activePath);
  if (!p) return null;
  const f = app.vault.getAbstractFileByPath(p);
  return f instanceof TFile ? f : null;
}
