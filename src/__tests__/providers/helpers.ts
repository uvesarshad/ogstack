import { vi } from "vitest";

export interface StreamOpts {
  status?: number;
  headers?: Record<string, string>;
  /** Keep the stream open after the chunks (never closes by itself). */
  hang?: boolean;
  onCancel?: () => void;
}

/** A Response whose body emits `chunks` one by one (strings are UTF-8 encoded). */
export function streamResponse(chunks: Array<string | Uint8Array>, opts: StreamOpts = {}): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(typeof c === "string" ? enc.encode(c) : c);
      if (!opts.hang) controller.close();
    },
    cancel() {
      opts.onCancel?.();
    },
  });
  return new Response(stream, { status: opts.status ?? 200, headers: opts.headers });
}

/** SSE body from raw lines, joined the way a server would (blank line between events). */
export function sse(...events: unknown[]): string {
  return events
    .map((e) => (typeof e === "string" ? e : `data: ${JSON.stringify(e)}`))
    .join("\n\n") + "\n\n";
}

/** A fetch mock that never answers but rejects with AbortError when its signal aborts. */
export function hangingFetch() {
  return vi.fn().mockImplementation(
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      })
  );
}

export async function drain<T>(gen: AsyncGenerator<T, void, unknown>): Promise<T[]> {
  const out: T[] = [];
  for await (const v of gen) out.push(v);
  return out;
}

export function bodyOf(fetchMock: ReturnType<typeof vi.fn>, call = 0): Record<string, unknown> {
  const init = fetchMock.mock.calls[call][1] as RequestInit;
  return JSON.parse(init.body as string);
}
