import type { ChatMessage, CliSessionState } from "../chat-store";
import type { CliBilling, CliKind, CliSessionRequest } from "../providers/cli/types";

// Resumable Claude CLI sessions (audit A7), pure helpers. The chat file stays
// the source of truth: a turn resumes the stored CLI session only when the
// replayed history before the new user message is exactly what that session
// already holds (same count, same hash of roles + content). Anything that
// rewrote history (Edit-last, Regenerate, Retry, Compact, a merge from another
// device) changes the hash, so the turn starts a fresh session and replays the
// whole history. Windows hold no state: everything comes from the session.
// AGENT SEE: docs/architecture/data-flow.md (Stage 5b, CLI sessions).

/** Providers whose CLI sessions ogstack resumes. Only Claude Code today. */
export const RESUMABLE_CLI_KINDS: readonly CliKind[] = ["claude-cli"];

export function isResumableCli(provider: string): provider is CliKind {
  return (RESUMABLE_CLI_KINDS as readonly string[]).includes(provider);
}

/** The CLI kind of a provider id, or null for API providers. */
export function cliKindOf(provider: string): CliKind | null {
  return provider === "claude-cli" || provider === "codex-cli" || provider === "gemini-cli" ? provider : null;
}

/**
 * Stable, non-cryptographic hash of a string (two 32-bit FNV-1a variants plus
 * the length), as hex. Used only to tell whether history or context changed.
 */
export function hashText(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}${text.length.toString(16)}`;
}

/** Hash of a message list: roles and content only (tool calls, times and status are ignored). */
export function hashMessages(messages: ReadonlyArray<Pick<ChatMessage, "role" | "content">>): string {
  return hashText(messages.map((m) => `${m.role}\u0000${m.content}`).join("\u0001"));
}

/** A fresh CLI session id (UUID v4; `--session-id` requires one). */
export function newCliSessionId(): string {
  const c: Crypto | undefined = typeof window !== "undefined" ? window.crypto : undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface CliSessionPlan {
  kind: CliKind;
  /** What to put on `LLMRequest.cliSession`. */
  request: CliSessionRequest;
  /** What the session was started with besides history (skill prompt, mode); folded into the stored hash. */
  promptKey: string;
  /** History before the new user message (replayed, normalised). */
  prior: ChatMessage[];
  /** The new user message, as stored. */
  user: ChatMessage;
  /** Hash of the context this turn carries. */
  ctxHash: string;
  /** Resume only: the context differs from what the session last saw. */
  contextChanged: boolean;
}

/**
 * Decide whether a turn resumes the stored CLI session or starts a new one.
 * `history` is the replayed history ending with the new user message. Returns
 * null when the history does not end with a user message (nothing to send as
 * the new turn); the caller then runs without a CLI session. `promptKey`
 * stands for what the session was started with besides the history (the
 * skill's own prompt and the turn mode): when it changes, so does the hash.
 */
export function planCliSession(
  stored: CliSessionState | undefined,
  kind: CliKind,
  history: ChatMessage[],
  contextText: string,
  promptKey = "",
  newId: () => string = newCliSessionId
): CliSessionPlan | null {
  const user = history[history.length - 1];
  if (!user || user.role !== "user") return null;
  const prior = history.slice(0, -1);
  const ctxHash = hashText(contextText);
  const base = { kind, promptKey, prior, user, ctxHash };
  if (stored && stored.kind === kind && stored.count === prior.length && stored.hash === sessionHash(promptKey, prior)) {
    return { ...base, request: { id: stored.id, resume: true }, contextChanged: stored.ctxHash !== ctxHash };
  }
  return { ...base, request: { id: newId(), resume: false }, contextChanged: false };
}

/** The stored history hash: the prompt key plus the messages' roles and content. */
export function sessionHash(promptKey: string, messages: ReadonlyArray<Pick<ChatMessage, "role" | "content">>): string {
  return hashText(`${promptKey}\u0002${hashMessages(messages)}`);
}

/** Session state to store after an ok / partial turn. `reportedId` is the id the CLI reported (it may have replaced a lost session). */
export function nextCliSession(plan: CliSessionPlan, reply: string, reportedId?: string): CliSessionState {
  const all = [...plan.prior, plan.user, { role: "assistant" as const, content: reply }];
  return {
    kind: plan.kind,
    id: reportedId || plan.request.id,
    count: all.length,
    hash: sessionHash(plan.promptKey, all),
    ctxHash: plan.ctxHash,
  };
}

export const NO_CONTEXT_LINE = "(No note context for this turn.)";

/**
 * Prefix for the new user message when a resumed session's context changed.
 * Claude Code keeps the first system prompt of a session (system-prompt
 * snapshot), so fresh note context must ride in the user message.
 */
export function withContextUpdate(userText: string, contextText: string): string {
  const body = contextText.trim() || NO_CONTEXT_LINE;
  return `<context_update>\nThe note context changed since earlier in this chat. Use this instead of the earlier context.\n\n${body}\n</context_update>\n\n${userText}`;
}

// ── Billing (audit A2, A22) ─────────────────────────────────────────

/** Billing modes worth tracking. `unknown` and `none` (not signed in) never count as a change. */
export function isTrackedBilling(b: CliBilling | undefined): b is "subscription" | "api-key" | "helper" | "cloud" {
  return b === "subscription" || b === "api-key" || b === "helper" || b === "cloud";
}

/** Short badge text for the provider chip, or null when there is nothing reliable to show. */
export function billingBadge(b: CliBilling | undefined): string | null {
  if (b === "subscription") return "subscription";
  if (b === "api-key" || b === "helper") return "API key";
  return null;
}

function billingPhrase(b: CliBilling): string {
  switch (b) {
    case "subscription":
      return "your CLI login (subscription)";
    case "api-key":
      return "an API key";
    case "helper":
      return "an API key from a key helper";
    case "cloud":
      return "a cloud account (Bedrock / Vertex)";
    default:
      return "an unknown account";
  }
}

const API_KEY_NOTICE = "This reply was billed to an API key, not your CLI login. Check the CLI settings in Settings → ogstack.";

/**
 * The one-line notice for a billing change, or null when none is needed.
 * First-ever value: silent unless it is an API key.
 */
export function billingNotice(previous: CliBilling | undefined, now: CliBilling | undefined): string | null {
  if (!isTrackedBilling(now)) return null;
  if (previous === now) return null;
  if (!isTrackedBilling(previous)) return now === "api-key" || now === "helper" ? API_KEY_NOTICE : null;
  if (now === "api-key") return API_KEY_NOTICE;
  if (now === "subscription" && (previous === "api-key" || previous === "helper")) {
    return "This reply was billed to your CLI login (subscription), not an API key.";
  }
  return `This reply was billed to ${billingPhrase(now)}, not ${billingPhrase(previous)}.`;
}
