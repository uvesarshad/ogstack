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

// Each CLI accepts a single prompt. We flatten system + history + current
// message, then end with an "Assistant:" cue so the CLI answers the last turn.
export function buildPrompt(req: LLMRequest): string {
  const parts: string[] = [];
  if (req.systemPrompt) {
    parts.push(`<system>\n${neutraliseTranscriptMarkers(req.systemPrompt)}\n</system>`);
  }
  const turns = req.messages && req.messages.length > 0
    ? req.messages
    : req.userMessage
      ? [{ role: "user" as const, content: req.userMessage }]
      : [];
  for (const m of turns) {
    const tag = m.role === "user" ? "Human" : "Assistant";
    parts.push(`\n\n${tag}: ${neutraliseTranscriptMarkers(m.content ?? "")}`);
  }
  if (turns.length > 0 && turns[turns.length - 1].role === "user") {
    parts.push("\n\nAssistant:");
  }
  return parts.join("");
}
