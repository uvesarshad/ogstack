import type { ChatMessage, ChatSession } from "../chat-store";

// ASK protocol helpers (pure). The model wraps questions for the user in
// <ASK>...</ASK>; the chat UI renders them as answer widgets.
// AGENT SEE: docs/modules/ui-system.md (ASK lifecycle).

// Case-insensitive so weaker open-source models (which often lowercase tag
// names) still get their questions rendered as interactive widgets.
const ASK_PATTERN = /<ask>([\s\S]*?)<\/ask>/gi;

// Structured shape of a single <ASK>...</ASK> after parsing its body. The
// model can emit either plain text (renders as a textarea) or a JSON object
// with options. Anything malformed falls back to text so a half-formed JSON
// blob never breaks the conversation.
export interface AskSpec {
  question: string;
  type: "text" | "single" | "multi";
  options: string[];
  allowOther: boolean;
}

export function extractAsks(text: string): string[] {
  const out: string[] = [];
  ASK_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ASK_PATTERN.exec(text)) !== null) {
    const q = m[1].trim();
    if (q) out.push(q);
  }
  return out;
}

export function stripAsks(text: string): string {
  return text.replace(ASK_PATTERN, "").trim();
}

// While a reply streams, an ASK block may be half-written ("<ASK>{\"quest").
// Hide complete blocks, any unclosed "<ask" through the end of the text, and a
// trailing partial opening tag ("<", "<A", "<as", "<ASK") so raw protocol text
// never flashes in the bubble (audit A16).
export function stripAsksForStreaming(text: string): string {
  let out = text.replace(ASK_PATTERN, "");
  const open = out.search(/<ask\b/i);
  if (open !== -1) out = out.slice(0, open);
  out = out.replace(/<(?:a(?:s(?:k)?)?)?$/i, "");
  return out.trim();
}

// "Other"-like option detection. The AI often provides its own escape-hatch
// option ("Other", "Other (explain)", "Something else…") — when it does, we
// re-use that as the textbox-revealing option rather than appending a second
// "Other" row that confuses users.
export function isOtherLikeOption(label: string): boolean {
  const s = label.trim().toLowerCase();
  if (!s) return false;
  const head = s.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return (
    head === "other" ||
    head === "something else" ||
    head === "none of the above" ||
    head === "n/a" ||
    head === "na"
  );
}

export function parseAskBody(body: string): AskSpec {
  const trimmed = body.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const q = typeof obj.question === "string" ? obj.question.trim() : "";
      if (q) {
        const rawType = obj.type;
        const type: AskSpec["type"] =
          rawType === "multi" || rawType === "multiple" || rawType === "checkbox" ? "multi" :
          rawType === "single" || rawType === "radio" || rawType === "choice" ? "single" :
          "text";
        const options = Array.isArray(obj.options)
          ? (obj.options as unknown[]).map((o) => String(o)).filter((s) => s.length > 0)
          : [];
        const finalType: AskSpec["type"] = type === "text" && options.length > 0 ? "single" : type;
        const allowOther = options.length > 0 && obj.allowOther !== false;
        return { question: q, type: finalType, options, allowOther };
      }
    } catch {
      // fall through to text
    }
  }
  return { question: trimmed, type: "text", options: [], allowOther: false };
}

// The "waiting for an answer" state is derived from what is stored, not from
// window memory, so it survives reloads, session switches and agent turns
// (audit A16). Only a completed (or partial) last assistant message counts.
export function pendingAsks(message: ChatMessage | undefined): string[] {
  if (!message || message.role !== "assistant") return [];
  if (message.status === "error") return [];
  return extractAsks(message.content);
}

export function isAwaitingAnswer(session: ChatSession | undefined): boolean {
  if (!session || session.messages.length === 0) return false;
  return pendingAsks(session.messages[session.messages.length - 1]).length > 0;
}
