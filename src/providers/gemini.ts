import type { LLMImage, LLMProvider, LLMRequest, StopInfo, UsageInfo } from "./provider-interface";
import { ParsedChunk, ProviderOptions, chatMessagesWithImages, runTextStream } from "./stream-core";

const BLOCKED_FINISH = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "LANGUAGE",
  "MALFORMED_FUNCTION_CALL",
]);

export function geminiStop(finish: string): StopInfo {
  if (finish === "STOP") return { reason: "complete" };
  if (finish === "MAX_TOKENS") {
    return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
  }
  if (BLOCKED_FINISH.has(finish)) {
    return { reason: "error", message: `Gemini stopped the reply (${finish}). Try rephrasing, or use a different model.` };
  }
  return { reason: "unknown", message: `Unrecognised finish reason "${finish}".` };
}

export function parseGeminiChunk(json: unknown): ParsedChunk | undefined {
  const p = json as Record<string, unknown>;
  const out: ParsedChunk = {};

  const topError = p.error as { message?: string; status?: string } | undefined;
  if (topError && typeof topError === "object") {
    return { error: { message: topError.message || "The provider reported an error.", code: topError.status } };
  }

  const block = (p.promptFeedback as { blockReason?: string } | undefined)?.blockReason;
  if (block) {
    return { error: { message: `Gemini blocked the prompt (${block}). Try rephrasing, or use a different model.`, code: block } };
  }

  const md = p.usageMetadata as
    | { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number }
    | undefined;
  if (md && typeof md === "object") {
    const usage: UsageInfo = {};
    if (typeof md.promptTokenCount === "number") usage.inputTokens = md.promptTokenCount;
    if (typeof md.candidatesTokenCount === "number") usage.outputTokens = md.candidatesTokenCount;
    if (typeof md.cachedContentTokenCount === "number") usage.cacheReadTokens = md.cachedContentTokenCount;
    out.usage = usage;
  }

  const candidate = (p.candidates as Array<Record<string, unknown>> | undefined)?.[0];
  const parts = (candidate?.content as { parts?: Array<Record<string, unknown>> } | undefined)?.parts;
  if (Array.isArray(parts)) {
    // A reply can span several parts; "thought" parts are reasoning, not answer text.
    const text = parts
      .filter((part) => part.thought !== true && typeof part.text === "string")
      .map((part) => part.text as string)
      .join("");
    if (text) out.text = text;
  }
  const finish = candidate?.finishReason;
  if (typeof finish === "string" && finish) out.stop = geminiStop(finish);

  return out.text || out.usage || out.stop ? out : undefined;
}

/**
 * Parts of one turn. Plain text is `[{ text }]` exactly as before; with images
 * each image becomes an `inline_data` part (base64), ahead of the text, and an
 * empty text part is left out.
 */
export function geminiParts(text: string, images: LLMImage[]): Array<Record<string, unknown>> {
  if (images.length === 0) return [{ text }];
  return [
    ...images.map((img) => ({ inline_data: { mime_type: img.mediaType, data: img.data } })),
    ...(text ? [{ text }] : []),
  ];
}

/** The request's turns as Gemini `contents` (assistant turns use the "model" role). */
export function geminiChatContents(
  request: LLMRequest
): Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> {
  return chatMessagesWithImages(request).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: geminiParts(m.content, m.images),
  }));
}

export class GeminiProvider implements LLMProvider {
  constructor(
    private apiKey: string,
    private model: string,
    private opts: ProviderOptions = {}
  ) {}

  async *stream(request: LLMRequest): AsyncGenerator<string, void, unknown> {
    // The key travels in a header, not the URL, so it never lands in logs,
    // error messages or proxies (A69).
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:streamGenerateContent?alt=sse`;

    yield* runTextStream({
      http: {
        url,
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
        body: {
          system_instruction: { parts: [{ text: request.systemPrompt }] },
          contents: geminiChatContents(request),
        },
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries,
      },
      format: "sse",
      parse: parseGeminiChunk,
      request,
      requireText: true,
    });
  }
}
