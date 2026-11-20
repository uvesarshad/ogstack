import type { LLMRequest } from "../provider-interface";

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

// A line in a message body (or a note quoted in the system prompt) that starts
// with "Human:" / "Assistant:" would read as a new turn in the flattened
// transcript. Prefix such lines with a backslash so they stay quoted text.
const ROLE_LINE_RX = /^([ \t]*)(human|assistant)([ \t]*):/gim;
const SYSTEM_TAG_RX = /<(\/?)(system)>/gi;

export function neutraliseTranscriptMarkers(text: string): string {
  return text
    .replace(ROLE_LINE_RX, "$1\\$2$3:")
    .replace(SYSTEM_TAG_RX, "<\\$1$2>");
}

function turnsOf(req: LLMRequest): { role: "user" | "assistant"; content: string }[] {
  if (req.messages && req.messages.length > 0) return req.messages;
  return req.userMessage ? [{ role: "user", content: req.userMessage }] : [];
}

function transcriptParts(req: LLMRequest): string[] {
  const parts: string[] = [];
  const turns = turnsOf(req);
  for (const m of turns) {
    const tag = m.role === "user" ? "Human" : "Assistant";
    parts.push(`\n\n${tag}: ${neutraliseTranscriptMarkers(m.content ?? "")}`);
  }
  if (turns.length > 0 && turns[turns.length - 1].role === "user") {
    parts.push("\n\nAssistant:");
  }
  return parts;
}

// Codex and Gemini CLI accept a single prompt. We flatten system + history +
// current message, then end with an "Assistant:" cue so the CLI answers the
// last turn.
export function buildPrompt(req: LLMRequest): string {
  const parts: string[] = [];
  if (req.systemPrompt) {
    parts.push(`<system>\n${neutraliseTranscriptMarkers(req.systemPrompt)}\n</system>`);
  }
  parts.push(...transcriptParts(req));
  return parts.join("");
}

/**
 * Claude Code stdin for a new or session-less run: the `Human:`/`Assistant:`
 * transcript only. The system prompt travels in `--append-system-prompt-file`.
 */
export function buildTranscript(req: LLMRequest): string {
  return transcriptParts(req).join("").replace(/^\n+/, "");
}

/**
 * Claude Code stdin when resuming a session: the CLI already has the earlier
 * turns, so only the last user message is sent, as plain text.
 */
export function lastUserMessage(req: LLMRequest): string {
  const turns = turnsOf(req);
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].role === "user") return turns[i].content ?? "";
  }
  return "";
}
