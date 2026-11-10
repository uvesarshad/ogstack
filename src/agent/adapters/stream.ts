import type { ClaudeStreamEvent } from "../../providers/claude";
import { StreamFormat, StreamHttpSpec, newFrameStats, openStream, readFrames } from "../../providers/stream-core";

// Glue between the shared HTTP stream core (retry, timeouts, abort, SSE/NDJSON
// framing) and a per-provider "wire machine" that turns parsed frames into the
// neutral events the agent loop consumes. Machines are pure and synchronous, so
// recorded stream fixtures can be tested without any network.

export interface WireMachine {
  /** Feed one parsed JSON frame; return the neutral events it produced. */
  feed(json: unknown): ClaudeStreamEvent[];
  /**
   * The stream is over (`sawDone`: a [DONE] sentinel arrived). Return the final
   * events: usage, completed tool calls and exactly one stop or error.
   */
  end(sawDone: boolean): ClaudeStreamEvent[];
  /** True once the machine will accept no more frames (error / terminal frame). */
  finished?: boolean;
}

/**
 * POST `http`, read the body as `format`, and run every frame through `machine`.
 * HTTP failures, aborts and timeouts throw (typed errors from stream-core), like
 * ClaudeProvider.streamWithTools; in-stream failures come back as error events.
 */
export async function* streamWithMachine(
  http: StreamHttpSpec,
  format: StreamFormat,
  machine: WireMachine
): AsyncGenerator<ClaudeStreamEvent, void, unknown> {
  const handle = await openStream(http);
  const stats = newFrameStats();
  let sawDone = false;

  for await (const frame of readFrames(handle, format, stats)) {
    if (frame.kind === "done") {
      sawDone = true;
      break;
    }
    for (const evt of machine.feed(frame.json)) yield evt;
    if (machine.finished) return;
  }

  if (stats.malformed > 0 && stats.frames === 0) {
    yield {
      type: "error",
      message: `The provider sent a response ogstack could not read (${stats.lastMalformed ?? "not JSON"}).`,
    };
    return;
  }
  for (const evt of machine.end(sawDone)) yield evt;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** Parse streamed tool arguments. Empty text means "no arguments" ({}). */
export function parseToolArgs(text: string): { input: Record<string, unknown>; error?: string } {
  if (!text.trim()) return { input: {} };
  try {
    const v = JSON.parse(text) as unknown;
    if (isRecord(v)) return { input: v };
    return { input: {}, error: "arguments were not a JSON object" };
  } catch {
    return { input: {}, error: "arguments were cut off or not valid JSON" };
  }
}

/** Providers that send no call id (Gemini, Ollama) get a stable local one. */
export function makeCallId(n: number): string {
  return `call_${n}`;
}
