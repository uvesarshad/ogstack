import type { LLMImage, LLMProvider, LLMRequest, StopInfo, UsageInfo } from "./provider-interface";
import { ParsedChunk, ProviderOptions, chatMessagesWithImages, imageDataUrl, runTextStream } from "./stream-core";

/**
 * Content of a chat-completions user turn. Plain text stays a string (exactly
 * as before); with images it becomes the content-part array: the text part
 * (when there is text) then one `image_url` part per image, as a data URL.
 * Shared by OpenAI and Grok (x.ai accepts the same shape).
 */
export function openAIUserContent(text: string, images: LLMImage[]): string | Array<Record<string, unknown>> {
  if (images.length === 0) return text;
  return [
    ...(text ? [{ type: "text", text }] : []),
    ...images.map((img) => ({ type: "image_url", image_url: { url: imageDataUrl(img) } })),
  ];
}

/** System prompt plus the conversation in the chat-completions `messages` shape. */
export function openAIChatMessages(request: LLMRequest): Array<Record<string, unknown>> {
  return [
    { role: "system", content: request.systemPrompt },
    ...chatMessagesWithImages(request).map((m) => ({
      role: m.role,
      content: m.role === "user" ? openAIUserContent(m.content, m.images) : m.content,
    })),
  ];
}

// Map an OpenAI-style finish_reason to the provider-neutral StopInfo.
export function openAIStop(finish: string): StopInfo {
  switch (finish) {
    case "stop":
    case "tool_calls":
    case "function_call":
      return { reason: "complete" };
    case "length":
      return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
    case "content_filter":
      return { reason: "error", message: "The provider's content filter stopped the reply." };
    default:
      return { reason: "unknown", message: `Unrecognised finish reason "${finish}".` };
  }
}

// Shared by OpenAI and Grok (x.ai speaks the same chat-completions stream).
export function openAIChatParser(): (json: unknown) => ParsedChunk | undefined {
  return (json) => {
    const p = json as Record<string, unknown>;
    const out: ParsedChunk = {};

    const err = p.error as { message?: string; type?: string; code?: string } | undefined;
    if (err && typeof err === "object") {
      return { error: { message: err.message || "The provider reported an error.", code: err.type ?? err.code } };
    }

    const u = p.usage as { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | null | undefined;
    if (u && typeof u === "object") {
      const usage: UsageInfo = {};
      if (typeof u.prompt_tokens === "number") usage.inputTokens = u.prompt_tokens;
      if (typeof u.completion_tokens === "number") usage.outputTokens = u.completion_tokens;
      if (typeof u.prompt_tokens_details?.cached_tokens === "number") {
        usage.cacheReadTokens = u.prompt_tokens_details.cached_tokens;
      }
      out.usage = usage;
    }

    const choice = (p.choices as Array<Record<string, unknown>> | undefined)?.[0];
    const delta = choice?.delta as Record<string, unknown> | undefined;
    if (typeof delta?.content === "string" && delta.content) out.text = delta.content;
    const finish = choice?.finish_reason;
    if (typeof finish === "string" && finish) out.stop = openAIStop(finish);

    return out.text || out.usage || out.stop ? out : undefined;
  };
}

export class OpenAIProvider implements LLMProvider {
  constructor(
    private apiKey: string,
    private model: string,
    private opts: ProviderOptions = {}
  ) {}

  async *stream(request: LLMRequest): AsyncGenerator<string, void, unknown> {
    yield* runTextStream({
      http: {
        url: "https://api.openai.com/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: {
          model: this.model,
          messages: openAIChatMessages(request),
          stream: true,
          stream_options: { include_usage: true },
        },
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries,
      },
      format: "sse",
      parse: openAIChatParser(),
      request,
      doneImpliesComplete: true,
    });
  }
}
