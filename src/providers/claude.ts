import type { LLMImage, LLMImageMediaType, LLMProvider, LLMRequest, StopInfo, UsageInfo } from "./provider-interface";
import { ProviderHttpError } from "./errors";
import { fetchWithRetry } from "./retry";
import {
  ParsedChunk,
  StreamTimeouts,
  chatMessagesWithImages,
  mergeUsage,
  newFrameStats,
  openStream,
  readFrames,
  runTextStream,
} from "./stream-core";

// Anthropic content-block shapes for tool use (subset of the full schema).
export type ClaudeContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown>; providerData?: unknown };

/** An Anthropic image content block (base64 source). Only ever on user turns. */
export interface ClaudeImageBlock {
  type: "image";
  source: { type: "base64"; media_type: LLMImageMediaType; data: string };
}

export interface ClaudeMessage {
  role: "user" | "assistant";
  // Strings are auto-wrapped into a single text block by the API. We keep
  // structured arrays for tool_use / tool_result rounds and image attachments.
  content: string | Array<
    | { type: "text"; text: string }
    | ClaudeImageBlock
    | { type: "tool_use"; id: string; name: string; input: Record<string, unknown>; providerData?: unknown }
    | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean }
  >;
}

export function claudeImageBlock(img: LLMImage): ClaudeImageBlock {
  return { type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } };
}

/**
 * Content of a user turn with images: the image blocks first (Anthropic's
 * advice), then the text. An empty text block is left out (the API rejects it).
 * Without images the plain string is returned, exactly as before.
 */
export function claudeUserContent(text: string, images: LLMImage[]): ClaudeMessage["content"] {
  if (images.length === 0) return text;
  return [...images.map(claudeImageBlock), ...(text ? [{ type: "text" as const, text }] : [])];
}

/** Chat messages for the Messages API, with image blocks on user turns that carry images. */
export function claudeChatMessages(request: LLMRequest): ClaudeMessage[] {
  return chatMessagesWithImages(request).map((m) => ({
    role: m.role,
    content: m.role === "user" ? claudeUserContent(m.content, m.images) : m.content,
  }));
}

export interface ClaudeToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface ClaudeCompletion {
  stopReason: string;
  content: ClaudeContentBlock[];
}

export type ClaudeStreamEvent =
  | { type: "text"; text: string }
  // `inputError` flags arguments that could not be parsed (the call is never run).
  // `providerData` is opaque per-provider data that must be echoed back with the
  // call on the next request (Gemini thought signatures); Claude never sets it.
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown>; inputError?: string; providerData?: unknown }
  | { type: "stop"; stopReason: string }
  // Wave-1 contract: providers emit usage (token counts) and in-stream errors
  // (e.g. overloaded_error) so the agent loop can surface them (audit A30/A65).
  | { type: "usage"; usage: UsageInfo }
  | { type: "error"; message: string };

const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_MAX_OUTPUT_TOKENS = 8192;

export interface ClaudeProviderOptions {
  maxOutputTokens?: number;
  timeouts?: StreamTimeouts;
  maxRetries?: number;
}

// Map Anthropic stop_reason to the provider-neutral StopInfo.
export function claudeStop(stopReason: string | undefined): StopInfo {
  switch (stopReason) {
    case undefined:
    case "end_turn":
    case "stop_sequence":
    case "tool_use":
    case "pause_turn":
      return { reason: "complete" };
    case "max_tokens":
      return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
    case "model_context_window_exceeded":
      return { reason: "max_tokens", message: "The reply hit the model's context window and was cut off." };
    case "refusal":
      return { reason: "complete", message: "The model declined to answer (refusal)." };
    default:
      return { reason: "unknown", message: `Unrecognised stop reason "${stopReason}".` };
  }
}

function claudeUsage(u: unknown): UsageInfo | undefined {
  if (!u || typeof u !== "object") return undefined;
  const r = u as Record<string, unknown>;
  const out: UsageInfo = {};
  if (typeof r.input_tokens === "number") out.inputTokens = r.input_tokens;
  if (typeof r.output_tokens === "number") out.outputTokens = r.output_tokens;
  if (typeof r.cache_read_input_tokens === "number") out.cacheReadTokens = r.cache_read_input_tokens;
  if (typeof r.cache_creation_input_tokens === "number") out.cacheWriteTokens = r.cache_creation_input_tokens;
  return Object.keys(out).length ? out : undefined;
}

function streamErrorOf(evt: Record<string, unknown>): { message: string; code?: string } {
  const e = (evt.error ?? {}) as { type?: string; message?: string };
  return { message: e.message || "The provider reported an error.", code: e.type };
}

export class ClaudeProvider implements LLMProvider {
  constructor(
    private apiKey: string,
    private model: string,
    private opts: ClaudeProviderOptions = {}
  ) {}

  private maxTokens(requested?: number): number {
    return requested ?? this.opts.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  }

  // `anthropic-dangerous-direct-browser-access` lets Anthropic accept the call
  // from a browser-like origin (Obsidian's renderer). Defensive for audit A8;
  // whether the call is blocked without it has not been verified live.
  private headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      "x-api-key": this.apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    };
  }

  // The system prompt (and tool list) repeat on every turn of a chat or agent
  // loop, so mark them cacheable (A65). Too-short prompts are simply not cached.
  private systemBlocks(systemPrompt: string): Array<Record<string, unknown>> | undefined {
    if (!systemPrompt) return undefined;
    return [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }];
  }

  private cachedTools(tools: ClaudeToolDef[]): Array<Record<string, unknown>> | undefined {
    if (tools.length === 0) return undefined;
    return tools.map((t, i) =>
      i === tools.length - 1 ? { ...t, cache_control: { type: "ephemeral" } } : { ...t }
    );
  }

  private body(
    systemPrompt: string,
    messages: unknown,
    maxTokens: number,
    tools: ClaudeToolDef[] | undefined,
    stream: boolean
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      max_tokens: maxTokens,
      messages,
    };
    const system = this.systemBlocks(systemPrompt);
    if (system) body.system = system;
    const t = tools ? this.cachedTools(tools) : undefined;
    if (t) body.tools = t;
    if (stream) body.stream = true;
    return body;
  }

  // Streaming completion with optional tools. Yields structured events so the
  // agent loop can render text deltas live AND collect full tool_use blocks
  // (which arrive as input_json_delta chunks that we re-assemble).
  //
  // Abort -> throws ProviderAbortError; idle/total timeout -> ProviderTimeoutError;
  // non-2xx -> ProviderHttpError. In-stream errors and a stream that ends without
  // message_stop come back as `{type:"error"}` events (no `stop` event follows).
  async *streamWithTools(
    systemPrompt: string,
    messages: ClaudeMessage[],
    tools: ClaudeToolDef[],
    signal?: AbortSignal
  ): AsyncGenerator<ClaudeStreamEvent, void, unknown> {
    const handle = await openStream({
      url: CLAUDE_URL,
      headers: this.headers(),
      body: this.body(systemPrompt, messages, this.maxTokens(), tools, true),
      signal,
      timeouts: this.opts.timeouts,
      maxRetries: this.opts.maxRetries,
    });

    // Per-block scratch state. Claude sends content_block_start with the block
    // shape, then deltas until content_block_stop.
    const blocks: Record<number, { type: "text" | "tool_use"; id?: string; name?: string; partialJson: string }> = {};
    let stopReason = "end_turn";
    let usage: UsageInfo | undefined;
    let sawStop = false;
    const stats = newFrameStats();

    const usageEvent = (): ClaudeStreamEvent | undefined => (usage ? { type: "usage", usage } : undefined);

    for await (const frame of readFrames(handle, "sse", stats)) {
      if (frame.kind === "done") break;
      const evt = frame.json as Record<string, unknown>;
      const type = evt.type as string;

      if (type === "message_start") {
        const u = claudeUsage((evt.message as { usage?: unknown } | undefined)?.usage);
        if (u) usage = mergeUsage(usage, u);
      } else if (type === "content_block_start") {
        const idx = evt.index as number;
        const cb = evt.content_block as { type: string; id?: string; name?: string };
        if (cb.type === "text") {
          blocks[idx] = { type: "text", partialJson: "" };
        } else if (cb.type === "tool_use") {
          blocks[idx] = { type: "tool_use", id: cb.id, name: cb.name, partialJson: "" };
        }
      } else if (type === "content_block_delta") {
        const idx = evt.index as number;
        const delta = evt.delta as { type: string; text?: string; partial_json?: string };
        const block = blocks[idx];
        if (!block) continue;
        if (delta.type === "text_delta" && typeof delta.text === "string") {
          yield { type: "text", text: delta.text };
        } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
          block.partialJson += delta.partial_json;
        }
      } else if (type === "content_block_stop") {
        const idx = evt.index as number;
        const block = blocks[idx];
        if (block?.type === "tool_use" && block.id && block.name) {
          let input: Record<string, unknown> = {};
          let ok = true;
          try {
            input = block.partialJson ? (JSON.parse(block.partialJson) as Record<string, unknown>) : {};
          } catch {
            ok = false;
          }
          if (!ok) {
            const u = usageEvent();
            if (u) yield u;
            yield { type: "error", message: `The model's "${block.name}" tool call was cut off or malformed.` };
            return;
          }
          yield { type: "tool_use", id: block.id, name: block.name, input };
        }
        delete blocks[idx];
      } else if (type === "message_delta") {
        const delta = evt.delta as { stop_reason?: string } | undefined;
        if (delta?.stop_reason) stopReason = delta.stop_reason;
        const u = claudeUsage(evt.usage);
        if (u) usage = mergeUsage(usage, u);
      } else if (type === "message_stop") {
        sawStop = true;
        const u = usageEvent();
        if (u) yield u;
        yield { type: "stop", stopReason };
        return;
      } else if (type === "error") {
        const e = streamErrorOf(evt);
        const u = usageEvent();
        if (u) yield u;
        yield { type: "error", message: e.code ? `${e.code}: ${e.message}` : e.message };
        return;
      }
    }

    if (!sawStop) {
      const u = usageEvent();
      if (u) yield u;
      yield { type: "error", message: "The stream ended before the reply was complete." };
    }
  }

  // Non-streaming completion with optional tools. Kept for unit tests and as a
  // fallback path; the agent loop uses streamWithTools.
  async complete(
    systemPrompt: string,
    messages: ClaudeMessage[],
    tools?: ClaudeToolDef[],
    signal?: AbortSignal
  ): Promise<ClaudeCompletion> {
    const response = await fetchWithRetry(
      CLAUDE_URL,
      {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(this.body(systemPrompt, messages, this.maxTokens(), tools, false)),
      },
      { signal, maxRetries: this.opts.maxRetries }
    );
    if (!response.ok) {
      const errBody = await response.text();
      throw new ProviderHttpError(response.status, errBody);
    }
    const json = (await response.json()) as { stop_reason: string; content: ClaudeContentBlock[] };
    return { stopReason: json.stop_reason, content: json.content };
  }

  async *stream(request: LLMRequest): AsyncGenerator<string, void, unknown> {
    let stopReason: string | undefined;
    const parse = (json: unknown): ParsedChunk | undefined => {
      const p = json as Record<string, unknown>;
      switch (p.type) {
        case "message_start": {
          const usage = claudeUsage((p.message as { usage?: unknown } | undefined)?.usage);
          return usage ? { usage } : undefined;
        }
        case "content_block_delta": {
          const delta = p.delta as Record<string, unknown> | undefined;
          if (delta?.type === "text_delta" && typeof delta.text === "string") return { text: delta.text };
          return undefined;
        }
        case "message_delta": {
          const delta = p.delta as { stop_reason?: string } | undefined;
          if (delta?.stop_reason) stopReason = delta.stop_reason;
          const usage = claudeUsage(p.usage);
          return usage ? { usage } : undefined;
        }
        case "message_stop":
          return { stop: claudeStop(stopReason), terminal: true };
        case "error":
          return { error: streamErrorOf(p) };
        default:
          return undefined;
      }
    };

    yield* runTextStream({
      http: {
        url: CLAUDE_URL,
        headers: this.headers(),
        body: this.body(
          request.systemPrompt,
          claudeChatMessages(request),
          this.maxTokens(request.maxOutputTokens),
          undefined,
          true
        ),
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries,
      },
      format: "sse",
      parse,
      request,
    });
  }
}
