import type { LLMProvider, LLMRequest, StopInfo, UsageInfo } from "./provider-interface";
import { ProviderAbortError, ProviderHttpError, ProviderNetworkError, ProviderTimeoutError } from "./errors";
import { fetchWithRetry } from "./retry";
import {
  IMAGE_TOKEN_ESTIMATE,
  ParsedChunk,
  ProviderOptions,
  chatMessages,
  chatMessagesWithImages,
  runTextStream,
  userImagesOf,
} from "./stream-core";

// A local model can take a long time to load before the first byte, so Ollama gets
// a longer idle window than the cloud providers.
const OLLAMA_IDLE_MS = 180_000;
// Connection refused will not fix itself; one quick retry is enough.
const OLLAMA_RETRIES = 1;

export interface OllamaProviderOptions extends ProviderOptions {
  /** Lower bound for `num_ctx`. Default 4096. */
  minContext?: number;
  /** Upper bound for `num_ctx` (RAM guard). Default 32768. */
  maxContext?: number;
}

const CHARS_PER_TOKEN = 3; // conservative: code and non-English text tokenise denser than 4 chars/token
const OUTPUT_RESERVE_TOKENS = 2048;
const CTX_STEP = 1024;

/** Estimated prompt tokens for a request (system + all turns, plus a fixed cost per attached image). */
export function estimatePromptTokens(request: LLMRequest): number {
  let chars = request.systemPrompt.length;
  for (const m of chatMessages(request)) chars += m.content.length;
  let images = 0;
  for (const m of request.messages ?? []) images += userImagesOf(m).length;
  return Math.ceil(chars / CHARS_PER_TOKEN) + images * IMAGE_TOKEN_ESTIMATE;
}

/**
 * The request's turns as Ollama chat messages. A user turn with images gets an
 * `images` array of base64 strings (vision models read it). Without images a
 * message is `{ role, content }` exactly as before.
 */
export function ollamaChatMessages(request: LLMRequest): Array<Record<string, unknown>> {
  return chatMessagesWithImages(request).map((m) =>
    m.images.length > 0
      ? { role: m.role, content: m.content, images: m.images.map((img) => img.data) }
      : { role: m.role, content: m.content }
  );
}

/**
 * Context window to ask Ollama for: estimated prompt plus room for the answer,
 * rounded up to a 1024 step, clamped to [min, max]. Without `num_ctx` Ollama
 * silently truncates the prompt to its small default window (A12).
 */
export function computeNumCtx(request: LLMRequest, min = 4096, max = 32768): number {
  const reserve = Math.min(request.maxOutputTokens ?? OUTPUT_RESERVE_TOKENS, 4096);
  const wanted = estimatePromptTokens(request) + reserve;
  const rounded = Math.ceil(wanted / CTX_STEP) * CTX_STEP;
  return Math.max(min, Math.min(max, rounded));
}

export function ollamaStop(reason: string | undefined): StopInfo {
  switch (reason) {
    case undefined:
    case "stop":
    case "load":
    case "unload":
      return { reason: "complete" };
    case "length":
      return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
    default:
      return { reason: "unknown", message: `Unrecognised done reason "${reason}".` };
  }
}

export function parseOllamaChunk(json: unknown): ParsedChunk | undefined {
  const p = json as Record<string, unknown>;
  if (typeof p.error === "string" && p.error) return { error: { message: p.error } };
  if (p.error && typeof p.error === "object") {
    return { error: { message: typeof (p.error as { message?: unknown }).message === "string" ? (p.error as { message: string }).message : "Ollama reported an error." } };
  }

  const out: ParsedChunk = {};
  const message = p.message as Record<string, unknown> | undefined;
  if (typeof message?.content === "string" && message.content) out.text = message.content;

  if (p.done === true) {
    const usage: UsageInfo = {};
    if (typeof p.prompt_eval_count === "number") usage.inputTokens = p.prompt_eval_count;
    if (typeof p.eval_count === "number") usage.outputTokens = p.eval_count;
    if (Object.keys(usage).length) out.usage = usage;
    out.stop = ollamaStop(typeof p.done_reason === "string" ? p.done_reason : undefined);
    out.terminal = true;
  }
  return out.text || out.usage || out.stop ? out : undefined;
}

export class OllamaProvider implements LLMProvider {
  constructor(
    private host: string,
    private model: string,
    private opts: OllamaProviderOptions = {}
  ) {}

  async *stream(request: LLMRequest): AsyncGenerator<string, void, unknown> {
    const options: Record<string, unknown> = {
      num_ctx: computeNumCtx(request, this.opts.minContext, this.opts.maxContext),
    };
    if (request.maxOutputTokens) options.num_predict = request.maxOutputTokens;

    yield* runTextStream({
      http: {
        url: `${this.host.replace(/\/$/, "")}/api/chat`,
        headers: { "Content-Type": "application/json" },
        body: {
          model: this.model,
          messages: [{ role: "system", content: request.systemPrompt }, ...ollamaChatMessages(request)],
          stream: true,
          options,
        },
        signal: request.signal,
        timeouts: { idleMs: OLLAMA_IDLE_MS, ...this.opts.timeouts },
        maxRetries: this.opts.maxRetries ?? OLLAMA_RETRIES,
      },
      // Ollama streams NDJSON: one JSON object per line, no SSE framing.
      format: "ndjson",
      parse: parseOllamaChunk,
      request,
    });
  }
}

export interface OllamaModelInfo {
  name: string;
  size?: number;
  modifiedAt?: string;
}

/**
 * Models installed on an Ollama server (GET /api/tags). For a provider-health
 * panel. Throws ProviderNetworkError when the server is unreachable.
 */
export async function listOllamaModels(host: string, signal?: AbortSignal): Promise<OllamaModelInfo[]> {
  const ctl = new AbortController();
  const onCaller = () => ctl.abort();
  signal?.addEventListener("abort", onCaller, { once: true });
  if (signal?.aborted) ctl.abort();
  let timedOut = false;
  const timer = window.setTimeout(() => { timedOut = true; ctl.abort(); }, 10_000);
  try {
    const response = await fetchWithRetry(
      `${host.replace(/\/$/, "")}/api/tags`,
      { method: "GET" },
      { signal: ctl.signal, maxRetries: 0 }
    );
    if (!response.ok) throw new ProviderHttpError(response.status, await response.text());
    const json = (await response.json()) as { models?: Array<{ name?: string; size?: number; modified_at?: string }> };
    return (json.models ?? [])
      .filter((m) => typeof m.name === "string")
      .map((m) => ({ name: m.name as string, size: m.size, modifiedAt: m.modified_at }));
  } catch (err) {
    if (timedOut) throw new ProviderTimeoutError("total", 10_000);
    if (err instanceof ProviderAbortError || err instanceof ProviderHttpError || err instanceof ProviderNetworkError) throw err;
    throw new ProviderNetworkError(err instanceof Error ? err.message : String(err));
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", onCaller);
  }
}
