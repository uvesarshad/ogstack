// Shared streaming core for every HTTP LLM provider (audit A9, A13, A30, A71).
//
// One place for: the POST + bounded retry, an idle timeout (reset on every
// chunk) plus a total cap, caller-abort that also cancels the body reader, SSE and
// NDJSON line framing (chunk-split safe, `data:` with or without a space, final
// unterminated line flushed), in-stream error events, usage, and stop reasons.
// Providers are thin request builders plus a `parse(json)` function.

import type { LLMImage, LLMMessage, LLMRequest, StopInfo, UsageInfo } from "./provider-interface";
import {
  ProviderAbortError,
  ProviderHttpError,
  ProviderStreamError,
  ProviderTimeoutError,
  describeProviderError,
  isAbortError,
} from "./errors";
import { RetryOptions, retryLoop } from "./retry";
import { transportFetch } from "./transport";

export const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
export const DEFAULT_TOTAL_TIMEOUT_MS = 600_000;

export interface StreamTimeouts {
  /** Abort when no bytes arrive for this long. Reset on every chunk. */
  idleMs?: number;
  /** Hard cap for one attempt, however healthy the stream looks. */
  totalMs?: number;
}

/** Optional constructor options shared by the non-Claude providers. */
export interface ProviderOptions {
  timeouts?: StreamTimeouts;
  /** Retries after the first attempt (default 3). */
  maxRetries?: number;
}

export interface StreamHttpSpec {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  /** The caller's abort signal (Stop button). */
  signal?: AbortSignal;
  timeouts?: StreamTimeouts;
  maxRetries?: number;
  retry?: Omit<RetryOptions, "signal" | "maxRetries">;
}

// ---------------------------------------------------------------------------
// Timeouts
// ---------------------------------------------------------------------------

/** Idle + total timers for one attempt. Fires by aborting the attempt's controller. */
export class TimeoutGuard {
  reason: "idle" | "total" | null = null;
  private idleTimer: number | undefined;
  private totalTimer: number | undefined;
  private stopped = false;

  constructor(
    private ctl: AbortController,
    readonly idleMs: number,
    readonly totalMs: number
  ) {
    this.totalTimer = window.setTimeout(() => this.fire("total"), totalMs);
    this.touch();
  }

  /** Call whenever the provider shows signs of life. */
  touch(): void {
    if (this.stopped) return;
    if (this.idleTimer) window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => this.fire("idle"), this.idleMs);
  }

  /**
   * Pause the idle timer while a non-streaming (requestUrl) request is in
   * flight: nothing can arrive until the whole reply is ready. The total cap
   * still applies, and the next touch() re-arms the idle timer.
   */
  suspendIdle(): void {
    if (this.idleTimer) window.clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }

  stop(): void {
    this.stopped = true;
    if (this.idleTimer) window.clearTimeout(this.idleTimer);
    if (this.totalTimer) window.clearTimeout(this.totalTimer);
  }

  private fire(kind: "idle" | "total"): void {
    if (this.stopped) return;
    this.reason = kind;
    this.stop();
    this.ctl.abort();
  }

  error(): ProviderTimeoutError | null {
    return this.reason ? new ProviderTimeoutError(this.reason, this.reason === "idle" ? this.idleMs : this.totalMs) : null;
  }
}

// ---------------------------------------------------------------------------
// Opening the request
// ---------------------------------------------------------------------------

export interface StreamHandle {
  response: Response;
  reader: ReadableStreamDefaultReader<Uint8Array>;
  ctl: AbortController;
  guard: TimeoutGuard;
  /** Typed error describing why the attempt was aborted (timeout vs caller). */
  abortError(): Error;
  dispose(): void;
}

interface AttemptState {
  ctl: AbortController;
  guard: TimeoutGuard;
  dispose: () => void;
}

/**
 * POST with bounded retry. Every attempt gets its own controller and timers, so
 * a retry never inherits an exhausted timeout budget. Throws ProviderHttpError
 * for a non-2xx final response, ProviderAbortError/ProviderTimeoutError for
 * aborts and timeouts.
 */
export async function openStream(spec: StreamHttpSpec): Promise<StreamHandle> {
  const idleMs = spec.timeouts?.idleMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const totalMs = spec.timeouts?.totalMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
  let current: AttemptState | undefined;

  const attempt = async (): Promise<Response> => {
    current?.dispose(); // drop the previous attempt's timers and listeners

    const ctl = new AbortController();
    const guard = new TimeoutGuard(ctl, idleMs, totalMs);
    const onCaller = () => ctl.abort();
    spec.signal?.addEventListener("abort", onCaller, { once: true });
    const dispose = () => {
      guard.stop();
      spec.signal?.removeEventListener("abort", onCaller);
    };
    current = { ctl, guard, dispose };
    if (spec.signal?.aborted) ctl.abort();

    try {
      return await transportFetch(
        spec.url,
        {
          method: "POST",
          headers: spec.headers,
          body: JSON.stringify(spec.body),
          signal: ctl.signal,
        },
        { onCompatibility: () => guard.suspendIdle() }
      );
    } catch (err) {
      dispose();
      const t = guard.error();
      if (t) throw t;
      if (spec.signal?.aborted || isAbortError(err)) throw new ProviderAbortError();
      throw err;
    }
  };

  let response: Response;
  try {
    response = await retryLoop(attempt, {
      ...spec.retry,
      maxRetries: spec.maxRetries,
      signal: spec.signal,
    });
  } catch (err) {
    current?.dispose();
    throw err;
  }

  const state = current;
  if (!state) throw new ProviderStreamError("No request was made.");

  if (!response.ok) {
    let body = "";
    try { body = await response.text(); } catch { /* ignore */ }
    const timeout = state.guard.error();
    state.dispose();
    if (timeout) throw timeout;
    if (spec.signal?.aborted) throw new ProviderAbortError();
    throw new ProviderHttpError(response.status, body);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    state.dispose();
    throw new ProviderStreamError("The provider returned an empty response.");
  }

  return {
    response,
    reader,
    ctl: state.ctl,
    guard: state.guard,
    abortError: () => state.guard.error() ?? new ProviderAbortError(),
    dispose: state.dispose,
  };
}

// ---------------------------------------------------------------------------
// Frame reader (SSE + NDJSON)
// ---------------------------------------------------------------------------

export type StreamFormat = "sse" | "ndjson";

export type Frame = { kind: "json"; json: unknown } | { kind: "done" };

export interface FrameStats {
  /** Frames that parsed as JSON. */
  frames: number;
  /** Lines that looked like data but were not valid JSON. */
  malformed: number;
  lastMalformed?: string;
}

export function newFrameStats(): FrameStats {
  return { frames: 0, malformed: 0 };
}

/** Parse one logical line. Returns undefined for lines that carry no data. */
function parseLine(line: string, format: StreamFormat, stats: FrameStats): Frame | undefined {
  let data: string;
  if (format === "sse") {
    if (!line.startsWith("data:")) return undefined; // event:, id:, comments, blanks
    data = line.slice(5);
    if (data.startsWith(" ")) data = data.slice(1);
    data = data.trim();
  } else {
    data = line.trim();
  }
  if (!data) return undefined;
  if (data === "[DONE]") return { kind: "done" };
  try {
    const json: unknown = JSON.parse(data);
    stats.frames++;
    return { kind: "json", json };
  } catch {
    stats.malformed++;
    stats.lastMalformed = data.slice(0, 120);
    return undefined;
  }
}

/**
 * Read the response body as frames. Cancels the body reader and disposes the
 * handle when the generator ends for any reason (finish, error, abort, or the
 * consumer stopping early). Throws ProviderAbortError / ProviderTimeoutError
 * if the attempt is aborted mid-stream.
 */
export async function* readFrames(
  handle: StreamHandle,
  format: StreamFormat,
  stats: FrameStats = newFrameStats()
): AsyncGenerator<Frame, void, unknown> {
  const { reader, ctl, guard } = handle;
  const decoder = new TextDecoder();
  let buffer = "";

  // A mocked or custom body may not react to the abort signal, so race every
  // read against the signal ourselves.
  const aborted = new Promise<never>((_, reject) => {
    const on = () => reject(handle.abortError());
    if (ctl.signal.aborted) on();
    else ctl.signal.addEventListener("abort", on, { once: true });
  });
  aborted.catch(() => { /* handled via the race below */ });

  try {
    while (true) {
      if (ctl.signal.aborted) throw handle.abortError();
      const pending = reader.read();
      pending.catch(() => { /* a losing read may reject after cancel */ });
      const { done, value } = await Promise.race([pending, aborted]);
      guard.touch();

      if (done) {
        buffer += decoder.decode();
        const last = parseLine(buffer, format, stats);
        buffer = "";
        if (last) yield last;
        return;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r\n|\n|\r/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const frame = parseLine(line, format, stats);
        if (frame) yield frame;
      }
    }
  } finally {
    // Stop the download (and the provider's billing) whatever the reason.
    try { void reader.cancel().catch(() => { /* ignore */ }); } catch { /* ignore */ }
    try { reader.releaseLock(); } catch { /* a pending read may still hold the lock */ }
    handle.dispose();
  }
}

// ---------------------------------------------------------------------------
// Text streams (OpenAI, Grok, Gemini, Ollama, Claude.stream)
// ---------------------------------------------------------------------------

export interface ParsedChunk {
  text?: string;
  usage?: UsageInfo;
  stop?: StopInfo;
  /** An error reported inside the stream; becomes a thrown ProviderStreamError. */
  error?: { message: string; code?: string };
  /** No further frames matter (e.g. Claude message_stop, Ollama done). */
  terminal?: boolean;
}

export interface TextStreamSpec {
  http: StreamHttpSpec;
  format: StreamFormat;
  parse: (json: unknown) => ParsedChunk | undefined;
  request: Pick<LLMRequest, "onStop" | "onUsage">;
  /** A `[DONE]` sentinel with no explicit stop reason counts as a clean finish. */
  doneImpliesComplete?: boolean;
  /** An empty reply is an error (Gemini safety blocks). */
  requireText?: boolean;
}

export function mergeUsage(a: UsageInfo | undefined, b: UsageInfo): UsageInfo {
  const out: UsageInfo = { ...(a ?? {}) };
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    if (typeof b[k] === "number") out[k] = b[k];
  }
  return out;
}

export async function* runTextStream(spec: TextStreamSpec): AsyncGenerator<string, void, unknown> {
  let stopReported = false;
  let usageReported = false;
  let usage: UsageInfo | undefined;
  const reportStop = (info: StopInfo) => {
    if (stopReported) return;
    stopReported = true;
    try { spec.request.onStop?.(info); } catch { /* a bad callback must not break the stream */ }
  };
  const reportUsage = () => {
    if (usageReported || !usage) return;
    usageReported = true;
    try { spec.request.onUsage?.(usage); } catch { /* ignore */ }
  };

  const stats = newFrameStats();
  let stop: StopInfo | undefined;
  let sawDone = false;
  let textChars = 0;

  try {
    const handle = await openStream(spec.http);
    for await (const frame of readFrames(handle, spec.format, stats)) {
      if (frame.kind === "done") { sawDone = true; break; }
      const chunk = spec.parse(frame.json);
      if (!chunk) continue;
      if (chunk.usage) usage = mergeUsage(usage, chunk.usage);
      if (chunk.error) throw new ProviderStreamError(chunk.error.message, chunk.error.code);
      if (chunk.text) {
        textChars += chunk.text.length;
        yield chunk.text;
      }
      if (chunk.stop) stop = chunk.stop;
      if (chunk.terminal) break;
    }

    if (stats.malformed > 0 && stats.frames === 0) {
      throw new ProviderStreamError(
        `The provider sent a response ogstack could not read (${stats.lastMalformed ?? "not JSON"}).`
      );
    }

    let info: StopInfo = stop ?? (sawDone && spec.doneImpliesComplete
      ? { reason: "complete" }
      : { reason: "unknown", message: "The stream ended without a stop signal; the reply may be cut off." });
    if (stats.malformed > 0) {
      const note = `${stats.malformed} unreadable stream line(s) were skipped.`;
      info = { ...info, message: info.message ? `${info.message} ${note}` : note };
    }

    if (textChars === 0 && (info.reason === "unknown" || (spec.requireText && info.reason === "complete"))) {
      const message = info.message ?? "The provider returned an empty reply.";
      reportUsage();
      reportStop(info.reason === "unknown" ? info : { reason: "error", message });
      throw new ProviderStreamError(message);
    }
    if (info.reason === "error") {
      reportUsage();
      reportStop(info);
      throw new ProviderStreamError(info.message ?? "The provider ended the reply with an error.");
    }
    reportUsage();
    reportStop(info);
  } catch (err) {
    reportUsage();
    reportStop({
      reason: isAbortError(err) ? "aborted" : "error",
      message: isAbortError(err) ? undefined : describeProviderError(err),
    });
    throw err;
  } finally {
    // The consumer stopped reading before the stream finished.
    reportUsage();
    reportStop({ reason: "aborted", message: "Reading stopped before the reply finished." });
  }
}

/** Plain messages (no tool blocks) in the {role, content} shape most APIs use. Images are left out. */
export function chatMessages(request: LLMRequest): Array<{ role: "user" | "assistant"; content: string }> {
  return request.messages
    ? request.messages.map((m) => ({ role: m.role, content: m.content }))
    : [{ role: "user", content: request.userMessage ?? "" }];
}

/**
 * Rough prompt cost of one attached image, in tokens. Providers size images
 * differently (Claude up to ~1,600 for a large one, OpenAI and Gemini less), so
 * one fixed, slightly high figure keeps history budgets and Ollama's num_ctx safe.
 */
export const IMAGE_TOKEN_ESTIMATE = 1_600;

/** Images on a user message, or [] (assistant turns never carry images to a provider). */
export function userImagesOf(m: LLMMessage): LLMImage[] {
  return m.role === "user" && Array.isArray(m.images) ? m.images : [];
}

/** The request's messages with each one's user images ([] when none), for providers that send images. */
export function chatMessagesWithImages(
  request: LLMRequest
): Array<{ role: "user" | "assistant"; content: string; images: LLMImage[] }> {
  return request.messages
    ? request.messages.map((m) => ({ role: m.role, content: m.content, images: userImagesOf(m) }))
    : [{ role: "user", content: request.userMessage ?? "", images: [] }];
}

/** `data:` URL of an image (OpenAI / x.ai `image_url`). */
export function imageDataUrl(img: LLMImage): string {
  return `data:${img.mediaType};base64,${img.data}`;
}
