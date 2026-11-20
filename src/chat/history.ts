import { getMessagesForReplay } from "../chat-store";
import type { ChatMessage, ChatSession } from "../chat-store";
import { estimateTokens } from "../context-builder";
import type { AgentPriorMessage } from "../agent-loop";
import type { LLMImage, LLMMessage } from "../providers/provider-interface";
import { IMAGE_TOKEN_ESTIMATE } from "./attachments";
import { isCliProvider } from "../credentials";
import { budgetWindowTokens, CLI_PROMPT_OVERHEAD_TOKENS, FALLBACK_WINDOW_TOKENS } from "../providers/models";

// Provider history for a chat turn (pure). Built from getMessagesForReplay so
// failed / empty turns never reach a provider (A6), normalised to strict
// user/assistant alternation starting with a user turn (A7/A14), and budgeted
// to the model window by dropping the oldest turns (A15).
// AGENT SEE: docs/architecture/data-flow.md (chat turn lifecycle).

// The window comes from the one table in providers/models.ts (A17), the same
// one the settings health panel shows. CLI agents add their own system prompt
// and tool definitions, so that overhead is taken off for the CLI providers.
export { FALLBACK_WINDOW_TOKENS };
// Headroom for message framing and estimate error.
export const WINDOW_SAFETY_TOKENS = 512;
const PRIOR_TOOL_OUTPUT_CHARS = 2_000; // mirrors agent-loop's replay cap

export function modelWindowFor(provider: string, model?: string): number {
  const window = budgetWindowTokens(provider, model);
  return isCliProvider(provider) ? window - CLI_PROMPT_OVERHEAD_TOKENS : window;
}

// Output tokens to keep free in the window: the configured cap, but never more
// than a quarter of the window.
export function outputReserveFor(window: number, maxOutputTokens: number | undefined): number {
  const want = typeof maxOutputTokens === "number" && maxOutputTokens > 0 ? maxOutputTokens : 8192;
  return Math.max(256, Math.min(Math.floor(want), Math.floor(window / 4)));
}

export const EARLIER_OMITTED_MARKER = (n: number): string =>
  `[${n} earlier message${n === 1 ? " was" : "s were"} left out to fit the model's context window.]`;

function messageTokens(m: ChatMessage): number {
  // Each attached image counts as a fixed cost (IMAGE_TOKEN_ESTIMATE).
  let t = estimateTokens(m.content) + 4 + (m.attachments?.length ?? 0) * IMAGE_TOKEN_ESTIMATE;
  for (const c of m.toolCalls ?? []) {
    t += estimateTokens(JSON.stringify(c.input ?? {}));
    t += estimateTokens((c.output ?? "").slice(0, PRIOR_TOOL_OUTPUT_CHARS));
  }
  return t;
}

// Merge consecutive same-role messages and drop leading assistant turns, so
// providers that require alternation (Anthropic, Gemini) accept the history.
// Tool calls of merged assistant messages are concatenated, and so are the
// attachments of merged user messages.
export function normaliseTurnOrder(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (out.length === 0 && m.role === "assistant") continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      const calls = [...(last.toolCalls ?? []), ...(m.toolCalls ?? [])];
      const attachments = [...(last.attachments ?? []), ...(m.attachments ?? [])];
      out[out.length - 1] = {
        ...last,
        content: [last.content, m.content].filter((s) => s.trim()).join("\n\n"),
        ...(calls.length > 0 ? { toolCalls: calls } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      };
    } else {
      out.push({ ...m });
    }
  }
  return out;
}

export interface FitResult {
  messages: ChatMessage[];
  dropped: number;
}

// Keep the newest messages that fit `budgetTokens`. The final user turn is
// always kept (never cut mid-turn). The kept slice always starts with a user
// turn; when anything was dropped the first kept user turn carries a marker.
export function fitHistoryToBudget(messages: ChatMessage[], budgetTokens: number): FitResult {
  if (messages.length === 0) return { messages: [], dropped: 0 };
  let used = 0;
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    const cost = messageTokens(messages[i]);
    const isLastTurn = i === messages.length - 1;
    if (!isLastTurn && used + cost > budgetTokens) break;
    used += cost;
    start = i;
  }
  while (start < messages.length - 1 && messages[start].role !== "user") start++;
  const dropped = start;
  const kept = messages.slice(start).map((m) => ({ ...m }));
  if (dropped > 0 && kept.length > 0 && kept[0].role === "user") {
    kept[0] = { ...kept[0], content: `${EARLIER_OMITTED_MARKER(dropped)}\n\n${kept[0].content}` };
  }
  return { messages: kept, dropped };
}

export function replayMessages(session: ChatSession): ChatMessage[] {
  return normaliseTurnOrder(getMessagesForReplay(session));
}

export function historyTokens(messages: ChatMessage[]): number {
  return messages.reduce((n, m) => n + messageTokens(m), 0);
}

/** Loaded (base64) images of a message, from src/chat/attachments.ts loadMessageImages. */
export type ImagesFor = (m: ChatMessage) => LLMImage[] | undefined;

// `imagesFor` gives the loaded images of a user message; without it (or for a
// message with none) the message is plain text, exactly as before.
export function toLLMMessages(messages: ChatMessage[], imagesFor?: ImagesFor): LLMMessage[] {
  const out: LLMMessage[] = messages.map((m) => {
    const images = m.role === "user" ? imagesFor?.(m) : undefined;
    return images && images.length > 0 ? { role: m.role, content: m.content, images } : { role: m.role, content: m.content };
  });
  if (out.length === 0 || out[out.length - 1].role !== "user") out.push({ role: "user", content: "Continue." });
  return out;
}

// Agent loop input: everything before the final user turn becomes priorMessages
// (with stored tool calls, A10); the final user turn is the userMessage, and
// its images (when `imagesFor` gives any) are userImages.
export function toAgentInput(
  messages: ChatMessage[],
  imagesFor?: ImagesFor
): { prior: AgentPriorMessage[]; userMessage: string; userImages?: LLMImage[] } {
  const copy = [...messages];
  let userMessage = "Continue.";
  let userImages: LLMImage[] | undefined;
  if (copy.length > 0 && copy[copy.length - 1].role === "user") {
    const last = copy.pop()!;
    userMessage = last.content;
    const imgs = imagesFor?.(last);
    if (imgs && imgs.length > 0) userImages = imgs;
  }
  const prior: AgentPriorMessage[] = copy.map((m) => {
    const images = m.role === "user" ? imagesFor?.(m) : undefined;
    return {
      role: m.role,
      content: m.content,
      ...(m.toolCalls && m.toolCalls.length > 0 ? { toolCalls: m.toolCalls } : {}),
      ...(images && images.length > 0 ? { images } : {}),
    };
  });
  return userImages ? { prior, userMessage, userImages } : { prior, userMessage };
}

// Rough size of a whole session, including tool output, for the compaction hint.
export function sessionTokens(session: ChatSession | undefined): number {
  return session ? historyTokens(session.messages) : 0;
}
