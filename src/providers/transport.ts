// One HTTP transport for every provider call (audit A8, "Mobile readiness").
//
// `fetch` first (true streaming). Obsidian's renderer may refuse a direct
// cross-origin browser call (CORS) and the browser reports that as a bare
// network-level TypeError with no HTTP response. When that happens and Obsidian's
// `requestUrl` exists, the same request is repeated ONCE through `requestUrl`
// (which is not subject to CORS) and the result is wrapped in a standard
// `Response`, so the SSE / NDJSON parser consumes it unchanged. The trade-off:
// `requestUrl` returns the whole body at once, so the reply arrives in one chunk
// instead of token by token ("compatibility (non-streaming)" mode).
//
// The choice is remembered per origin for the session, so later calls go straight
// to `requestUrl`. Nothing here logs URLs, headers or keys.

import * as obsidian from "obsidian";
import { isAbortError } from "./errors";

export type TransportMode = "streaming" | "compatibility (non-streaming)";

export interface TransportInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface TransportHooks {
  /**
   * Called right before a request is sent through `requestUrl`. Nothing arrives
   * until the whole reply is ready, so callers use it to pause their idle timer.
   */
  onCompatibility?: () => void;
}

interface RequestUrlResult {
  status: number;
  text?: string;
  headers?: Record<string, string>;
}
type RequestUrlFn = (req: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  contentType?: string;
  throw?: boolean;
}) => Promise<RequestUrlResult>;

// Origins that were reached only through requestUrl this session.
const compatOrigins = new Map<string, true>();

/** Forget which origins needed the fallback (tests, or "retry streaming" in settings). */
export function resetTransportCache(): void {
  compatOrigins.clear();
}

function originOf(urlOrOrigin: string): string {
  try {
    return new URL(urlOrOrigin).origin;
  } catch {
    return urlOrOrigin;
  }
}

/** For the settings health panel: how calls to this origin (or URL) are being sent. */
export function getTransportMode(urlOrOrigin: string): TransportMode {
  return compatOrigins.has(originOf(urlOrOrigin)) ? "compatibility (non-streaming)" : "streaming";
}

function getRequestUrl(): RequestUrlFn | null {
  try {
    const fn = (obsidian as unknown as { requestUrl?: unknown }).requestUrl;
    return typeof fn === "function" ? (fn as RequestUrlFn) : null;
  } catch {
    return null; // a mocked or older host without the export
  }
}

function newAbortError(): Error {
  const err = new Error("aborted");
  err.name = "AbortError";
  return err;
}

/** A fetch that rejected with a bare TypeError and no HTTP response (CORS block, offline, refused). */
function looksBlocked(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted || isAbortError(err)) return false;
  return !!err && typeof err === "object" && (err as { name?: string }).name === "TypeError";
}

function headerValue(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key ? headers[key] : undefined;
}

async function viaRequestUrl(
  requestUrl: RequestUrlFn,
  url: string,
  init: TransportInit
): Promise<Response> {
  const signal = init.signal;
  if (signal?.aborted) throw newAbortError();

  const pending = requestUrl({
    url,
    method: init.method ?? "GET",
    headers: init.headers,
    body: init.body,
    contentType: headerValue(init.headers, "content-type"),
    throw: false, // an HTTP error status comes back as a normal result, like fetch
  });

  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(newAbortError());
    signal?.addEventListener("abort", onAbort, { once: true });
  });
  aborted.catch(() => { /* handled through the race */ });
  pending.catch(() => { /* a losing request may reject after an abort */ });

  let res: RequestUrlResult;
  try {
    res = await (signal ? Promise.race([pending, aborted]) : pending);
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
  if (signal?.aborted) throw newAbortError();

  const status = res.status;
  if (!Number.isInteger(status) || status < 200 || status > 599) {
    throw new TypeError(`Unexpected HTTP status ${String(status)} from requestUrl`);
  }
  let text = "";
  try { text = typeof res.text === "string" ? res.text : ""; } catch { /* non-text body */ }
  const nullBody = status === 204 || status === 205 || status === 304;
  return new Response(nullBody ? null : text, { status, headers: res.headers });
}

/**
 * Send one request. Streaming `fetch` first; see the file header for the
 * `requestUrl` fallback. Never loops between transports: at most one fetch and
 * one requestUrl per call. Typed provider errors are the caller's job.
 */
export async function transportFetch(
  url: string,
  init: TransportInit = {},
  hooks: TransportHooks = {}
): Promise<Response> {
  const signal = init.signal;
  if (signal?.aborted) throw newAbortError();

  const origin = originOf(url);
  const requestUrl = getRequestUrl();

  if (requestUrl && compatOrigins.has(origin)) {
    hooks.onCompatibility?.();
    return viaRequestUrl(requestUrl, url, init);
  }

  try {
    // eslint-disable-next-line no-restricted-globals -- requestUrl cannot stream; streaming needs fetch, and requestUrl is the fallback below when fetch is blocked
    return await fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal,
    });
  } catch (err) {
    if (!requestUrl || !looksBlocked(err, signal)) throw err;
    hooks.onCompatibility?.();
    let response: Response;
    try {
      response = await viaRequestUrl(requestUrl, url, init);
    } catch (second) {
      if (signal?.aborted || isAbortError(second)) throw newAbortError();
      throw err; // both transports failed: report the original network error
    }
    compatOrigins.set(origin, true); // requestUrl got an answer, so remember it
    return response;
  }
}
