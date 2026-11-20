import type { ChatMessage, ChatSession, ChatStore } from "../chat-store";
import { turnRegistryFor, TurnRegistry } from "./turn-registry";

// Fork from a message (audit A24, docs/architecture/decisions.md D5): a new
// chat bound to the same note that holds the conversation up to and including
// that message, plus the session's skill and context settings. The stored CLI
// session id (`cliSession`) is never copied, so the fork starts a fresh CLI
// session with a full replay. Built only on ChatStore's public API.
// AGENT NOTE: planFork is pure and synchronous; forkSession takes its snapshot
// before the first await, so a turn starting meanwhile cannot leak into it.

export const FORK_TITLE_SUFFIX = " (fork)";
export const FORK_BUSY_NOTICE = "ogstack: a reply is still being written in this chat. Wait for it to finish, then fork.";
export const FORK_MISSING_NOTICE = "ogstack: that message is no longer in this chat. Try again.";

/** Session fields a fork carries over. Everything else (pin, orphan flag, CLI session) starts fresh. */
export type ForkMeta = Partial<
  Pick<ChatSession, "skillName" | "agentSkillName" | "boundNotePath" | "mentionedPaths" | "followNote">
>;

export interface ForkPlan {
  notePath: string;
  noteTitle: string;
  title: string;
  meta: ForkMeta;
  messages: ChatMessage[];
}

export type ForkResult =
  | { ok: true; session: ChatSession }
  | { ok: false; reason: "running" | "missing"; message: string };

export function forkTitle(sourceTitle: string): string {
  const base = sourceTitle.trim() || "Chat";
  return `${base}${FORK_TITLE_SUFFIX}`;
}

/** A deep copy of one stored message (tool-call inputs included), so the fork never shares objects with its source. */
export function copyMessage(m: ChatMessage): ChatMessage {
  const out: ChatMessage = { ...m };
  if (m.toolCalls) {
    out.toolCalls = m.toolCalls.map((t) => ({ ...t, input: JSON.parse(JSON.stringify(t.input ?? {})) as Record<string, unknown> }));
  }
  return out;
}

/** What a fork of `session` up to and including message `upTo` holds; null when the index is out of range. */
export function planFork(session: ChatSession, upTo: number, sourceTitle: string): ForkPlan | null {
  if (!Number.isInteger(upTo) || upTo < 0 || upTo >= session.messages.length) return null;
  const meta: ForkMeta = {};
  if (session.skillName !== undefined) meta.skillName = session.skillName;
  if (session.agentSkillName !== undefined) meta.agentSkillName = session.agentSkillName;
  if (session.boundNotePath !== undefined) meta.boundNotePath = session.boundNotePath;
  if (session.mentionedPaths !== undefined) meta.mentionedPaths = [...session.mentionedPaths];
  if (session.followNote !== undefined) meta.followNote = session.followNote;
  return {
    notePath: session.notePath,
    noteTitle: session.noteTitle,
    title: forkTitle(sourceTitle),
    meta,
    messages: session.messages.slice(0, upTo + 1).map(copyMessage),
  };
}

/** Index of the stored message with this identity, or -1 (the chat changed since it was rendered). */
export function findMessageIndex(session: ChatSession, matches: (m: ChatMessage) => boolean): number {
  return session.messages.findIndex(matches);
}

/**
 * Create the fork and return it. Refuses while the source chat has a turn
 * running (its last messages are still changing) or when the index is gone.
 */
export async function forkSession(
  store: ChatStore,
  sourceId: string,
  upTo: number,
  registry: TurnRegistry = turnRegistryFor(store)
): Promise<ForkResult> {
  if (registry.isBusy(sourceId)) return { ok: false, reason: "running", message: FORK_BUSY_NOTICE };
  const source = store.getSession(sourceId);
  const plan = source ? planFork(source, upTo, store.getDisplayTitle(source)) : null;
  if (!plan) return { ok: false, reason: "missing", message: FORK_MISSING_NOTICE };

  const created = await store.createSession(plan.notePath, plan.noteTitle);
  // Same pattern as session-ops.updateSessionMeta: set the fields on the live
  // session, then persist them together with the messages in one write.
  const live = store.getSession(created.id) ?? created;
  Object.assign(live, plan.meta, { title: plan.title });
  await store.replaceSessionMessages(created.id, plan.messages);
  return { ok: true, session: live };
}
