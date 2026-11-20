import type { App } from "obsidian";
import type { ChatMessage, ChatStore } from "../chat-store";
import { getProviderFor } from "../providers/provider-interface";
import { describeProviderError } from "../providers/errors";
import type { GStackSettings } from "../settings";
import { vaultBasePath } from "./turn-runner";
import type { TurnJob } from "./turn-registry";

// Safe compaction (A7): back up first, summarise a length-capped transcript of
// the older turns, refuse empty/short summaries, and store the summary as a
// user-role turn so the history still starts with the user.
// AGENT NOTE: never call replaceSessionMessages here unless backupSession
// returned a path AND the summary passed validateSummary.

export const COMPACT_HEADER = "**[Earlier conversation, compacted]**";
export const MIN_SUMMARY_CHARS = 40;
const PER_MESSAGE_CHARS = 4_000;
const TOTAL_INPUT_CHARS = 48_000;
const SUMMARY_OUTPUT_TOKENS = 2_048;

export interface CompactionSplit {
  older: ChatMessage[];
  recent: ChatMessage[];
}

// Keep the newest two messages (three when that makes the kept part start at an
// assistant turn, so [user(summary), ...recent] alternates; otherwise replay
// merges the two leading user turns). Null when fewer than four messages.
export function splitForCompaction(messages: ChatMessage[]): CompactionSplit | null {
  if (messages.length < 4) return null;
  let start = messages.length - 2;
  if (messages[start].role !== "assistant" && start - 1 >= 2 && messages[start - 1].role === "assistant") start -= 1;
  return { older: messages.slice(0, start), recent: messages.slice(start) };
}

function clip(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n)} […${s.length - n} more chars]`;
}

// Sentinel-delimited transcript, each message and the total capped. When the
// total is over the cap, the oldest turns are left out (they stay in the backup).
export function buildCompactionInput(messages: ChatMessage[]): string {
  const blocks = messages.map((m, i) => {
    const tag = `turn-${i + 1} ${m.role}`;
    const toolLines = (m.toolCalls ?? [])
      .map((t) => `  [tool: ${t.name}(${clip(JSON.stringify(t.input ?? {}), 120)}) → ${t.isError ? "ERROR" : clip(t.output ?? "", 200)}]`)
      .join("\n");
    const body = clip(m.content, PER_MESSAGE_CHARS);
    return `[${tag}]\n${toolLines ? `${toolLines}\n` : ""}${body}\n[/${tag}]`;
  });
  const kept: string[] = [];
  let total = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (total + blocks[i].length > TOTAL_INPUT_CHARS && kept.length > 0) {
      kept.unshift(`[${i + 1} earliest turn(s) left out for length]`);
      break;
    }
    kept.unshift(blocks[i]);
    total += blocks[i].length;
  }
  return kept.join("\n\n");
}

export function validateSummary(summary: string): string | null {
  const t = summary.trim();
  if (!t) return "the summary came back empty";
  if (t.length < MIN_SUMMARY_CHARS) return "the summary was too short to trust";
  return null;
}

export function compactedMessages(summary: string, recent: ChatMessage[]): ChatMessage[] {
  return [{ role: "user", content: `${COMPACT_HEADER}\n\n${summary.trim()}`, timestamp: Date.now() }, ...recent];
}

export interface CompactionDeps {
  app: App;
  settings: GStackSettings;
  store: ChatStore;
}

export type CompactionResult = { ok: true; backupPath: string; removed: number } | { ok: false; reason: string };

export async function compactSession(deps: CompactionDeps, job: TurnJob, sessionId: string): Promise<CompactionResult> {
  const { store, settings, app } = deps;
  const session = store.getSession(sessionId);
  if (!session) return { ok: false, reason: "this chat no longer exists" };
  const split = splitForCompaction(session.messages);
  if (!split || split.older.length < 2) return { ok: false, reason: "there isn't enough earlier conversation to compact yet" };
  const before = { length: session.messages.length, last: session.messages[session.messages.length - 1]?.timestamp };

  let backupPath: string | null = null;
  try {
    backupPath = await store.backupSession(sessionId);
  } catch {
    backupPath = null;
  }
  if (!backupPath) return { ok: false, reason: "a backup of the chat couldn't be made, so nothing was changed" };

  const prompt =
    "Summarize the following conversation into a compact set of key points. Preserve all decisions, facts the user shared, conclusions reached, AND every distinct vault note already explored or modified by agent tools (so the agent doesn't re-read them later). Be brief.\n\n" +
    buildCompactionInput(split.older);

  let summary = "";
  try {
    // A side call (A1, A7): on a CLI no tools, no writes and no saved CLI session.
    const provider = getProviderFor(settings, { purpose: "side" }, vaultBasePath(app), app.vault.configDir);
    const stream = provider.stream({
      systemPrompt: "You compress conversations losslessly into concise bullet points.",
      userMessage: prompt,
      signal: job.signal,
      maxOutputTokens: SUMMARY_OUTPUT_TOKENS,
    });
    for await (const token of stream) {
      if (job.signal.aborted) break;
      summary += token;
    }
  } catch (err) {
    if (job.signal.aborted) return { ok: false, reason: "compaction was stopped" };
    return { ok: false, reason: describeProviderError(err) };
  }
  if (job.signal.aborted) return { ok: false, reason: "compaction was stopped" };
  const bad = validateSummary(summary);
  if (bad) return { ok: false, reason: `${bad}; the chat was left unchanged` };

  const now = store.getSession(sessionId);
  if (!now) return { ok: false, reason: "this chat no longer exists" };
  if (now.messages.length !== before.length || now.messages[now.messages.length - 1]?.timestamp !== before.last) {
    return { ok: false, reason: "the chat changed while it was being summarized; try again" };
  }
  await store.replaceSessionMessages(sessionId, compactedMessages(summary, split.recent));
  return { ok: true, backupPath, removed: split.older.length };
}
