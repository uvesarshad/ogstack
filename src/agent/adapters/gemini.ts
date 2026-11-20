import type { ClaudeMessage, ClaudeStreamEvent, ClaudeToolDef } from "../../providers/claude";
import type { UsageInfo } from "../../providers/provider-interface";
import type { ProviderOptions } from "../../providers/stream-core";
import { toBlocks } from "../shared";
import type { AgentAdapter } from "../loop";
import { toGeminiTools } from "./schema";
import { WireMachine, isRecord, makeCallId, streamWithMachine } from "./stream";

// Gemini function calling: tools are `functionDeclarations`; the model answers
// with `functionCall` parts (complete, not fragmented) and expects the results
// back as `functionResponse` parts in the next user turn. Calls carry no id, so
// local ones are generated. Thinking models attach a `thoughtSignature` that
// must be sent back with the call; it travels as opaque providerData.

export interface GeminiAdapterConfig {
  apiKey: string;
  model: string;
  maxOutputTokens?: number;
  opts?: ProviderOptions;
}

interface ThoughtData {
  thoughtSignature: string;
}

type Part = Record<string, unknown>;

/** Neutral history -> Gemini `contents`. */
export function toGeminiContents(messages: ClaudeMessage[]): Array<{ role: "user" | "model"; parts: Part[] }> {
  const nameById = new Map<string, string>();
  const out: Array<{ role: "user" | "model"; parts: Part[] }> = [];
  for (const m of messages) {
    const blocks = toBlocks(m.content);
    const parts: Part[] = [];
    for (const b of blocks) {
      if (b.type === "text") {
        if (b.text) parts.push({ text: b.text });
      } else if (b.type === "image") {
        parts.push({ inline_data: { mime_type: b.source.media_type, data: b.source.data } });
      } else if (b.type === "tool_use") {
        nameById.set(b.id, b.name);
        const part: Part = { functionCall: { name: b.name, args: b.input ?? {} } };
        const pd = b.providerData as Partial<ThoughtData> | undefined;
        if (pd && typeof pd.thoughtSignature === "string") part.thoughtSignature = pd.thoughtSignature;
        parts.push(part);
      } else if (b.type === "tool_result") {
        parts.push({
          functionResponse: {
            name: nameById.get(b.tool_use_id) ?? "tool",
            response: b.is_error ? { error: b.content } : { output: b.content },
          },
        });
      }
    }
    if (parts.length === 0) continue;
    out.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return out;
}

const BLOCKED = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "LANGUAGE",
  "MALFORMED_FUNCTION_CALL",
  "UNEXPECTED_TOOL_CALL",
]);

function usageOf(u: unknown): UsageInfo | undefined {
  if (!isRecord(u)) return undefined;
  const out: UsageInfo = {};
  if (typeof u.promptTokenCount === "number") out.inputTokens = u.promptTokenCount;
  // Thinking tokens are billed as output but reported separately.
  const cand = typeof u.candidatesTokenCount === "number" ? u.candidatesTokenCount : undefined;
  const thought = typeof u.thoughtsTokenCount === "number" ? u.thoughtsTokenCount : 0;
  if (cand !== undefined || thought > 0) out.outputTokens = (cand ?? 0) + thought;
  if (typeof u.cachedContentTokenCount === "number") out.cacheReadTokens = u.cachedContentTokenCount;
  return Object.keys(out).length ? out : undefined;
}

export class GeminiWireMachine implements WireMachine {
  finished = false;
  private calls: Array<{ name: string; args: unknown; signature?: string }> = [];
  private finish: string | null = null;
  private usage: UsageInfo | undefined;

  feed(json: unknown): ClaudeStreamEvent[] {
    if (!isRecord(json)) return [];
    const out: ClaudeStreamEvent[] = [];

    if (isRecord(json.error)) {
      const msg = typeof json.error.message === "string" && json.error.message ? json.error.message : "The provider reported an error.";
      this.finished = true;
      return [...this.usageEvent(), { type: "error", message: msg }];
    }
    if (isRecord(json.promptFeedback) && typeof json.promptFeedback.blockReason === "string") {
      this.finished = true;
      return [
        ...this.usageEvent(),
        { type: "error", message: `Gemini blocked the prompt (${json.promptFeedback.blockReason}). Try rephrasing, or use a different model.` },
      ];
    }

    const u = usageOf(json.usageMetadata);
    if (u) this.usage = { ...(this.usage ?? {}), ...u };

    const cand = Array.isArray(json.candidates) && isRecord(json.candidates[0]) ? json.candidates[0] : undefined;
    const content = cand && isRecord(cand.content) ? cand.content : undefined;
    if (content && Array.isArray(content.parts)) {
      for (const raw of content.parts) {
        if (!isRecord(raw)) continue;
        if (isRecord(raw.functionCall) && typeof raw.functionCall.name === "string") {
          this.calls.push({
            name: raw.functionCall.name,
            args: raw.functionCall.args,
            ...(typeof raw.thoughtSignature === "string" ? { signature: raw.thoughtSignature } : {}),
          });
        } else if (raw.thought !== true && typeof raw.text === "string" && raw.text) {
          out.push({ type: "text", text: raw.text });
        }
      }
    }
    const fin = cand?.finishReason;
    if (typeof fin === "string" && fin) this.finish = fin;
    return out;
  }

  private usageEvent(): ClaudeStreamEvent[] {
    return this.usage ? [{ type: "usage", usage: this.usage }] : [];
  }

  end(): ClaudeStreamEvent[] {
    const out = this.usageEvent();
    if (this.finish === null) {
      out.push({ type: "error", message: "The stream ended before the reply was complete." });
      return out;
    }
    if (BLOCKED.has(this.finish)) {
      out.push({
        type: "error",
        message: `Gemini stopped the reply (${this.finish}). Try rephrasing, or use a different model.`,
      });
      return out;
    }
    this.calls.forEach((c, i) => {
      const isObj = isRecord(c.args) || c.args === undefined;
      out.push({
        type: "tool_use",
        id: makeCallId(i + 1),
        name: c.name,
        input: isRecord(c.args) ? c.args : {},
        ...(isObj ? {} : { inputError: "arguments were not a JSON object" }),
        ...(c.signature ? { providerData: { thoughtSignature: c.signature } satisfies ThoughtData } : {}),
      });
    });
    let stopReason: string;
    if (this.finish === "MAX_TOKENS") stopReason = "max_tokens";
    else if (this.calls.length > 0 && this.finish === "STOP") stopReason = "tool_use";
    else if (this.finish === "STOP") stopReason = "end_turn";
    else stopReason = this.finish;
    out.push({ type: "stop", stopReason });
    return out;
  }
}

export function geminiAdapter(cfg: GeminiAdapterConfig): AgentAdapter {
  return {
    label: "Gemini",
    stream: (systemPrompt: string, messages: ClaudeMessage[], tools: ClaudeToolDef[], signal?: AbortSignal) => {
      const body: Record<string, unknown> = {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: toGeminiContents(messages),
      };
      const declared = toGeminiTools(tools);
      if (declared.length > 0) body.tools = declared;
      if (cfg.maxOutputTokens && cfg.maxOutputTokens > 0) body.generationConfig = { maxOutputTokens: cfg.maxOutputTokens };
      return streamWithMachine(
        {
          url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`,
          // The key travels in a header, never the URL (A69).
          headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
          body,
          signal,
          timeouts: cfg.opts?.timeouts,
          maxRetries: cfg.opts?.maxRetries,
        },
        "sse",
        new GeminiWireMachine()
      );
    },
  };
}
