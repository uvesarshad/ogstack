// Typed errors thrown by the HTTP LLM providers, plus a plain-language mapper
// for the UI (audit A9, A13, A14, A87).
//
// Compatibility: the chat UI / skill runner still inspect `err.name === "AbortError"`,
// `err.message === "timeout"`, `err.status` and `err.body`. The typed errors keep
// those shapes so existing call sites keep working until they adopt
// describeProviderError().

import { CliError } from "./cli/errors";

/** Non-2xx HTTP response, or `status: 0` when the server could not be reached. */
export class ProviderHttpError extends Error {
  readonly status: number;
  readonly body: string;
  /** Milliseconds the server asked us to wait (Retry-After), when it sent one. */
  readonly retryAfterMs?: number;
  constructor(status: number, body: string, retryAfterMs?: number) {
    super(status === 0 ? `Network error: ${body}` : `HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = "ProviderHttpError";
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Connection failure (DNS, refused, reset). A ProviderHttpError with status 0. */
export class ProviderNetworkError extends ProviderHttpError {
  constructor(detail: string) {
    super(0, detail);
    this.name = "ProviderNetworkError";
  }
}

/** The caller aborted (Stop button). Named "AbortError" for existing call sites. */
export class ProviderAbortError extends Error {
  constructor(message = "aborted") {
    super(message);
    this.name = "AbortError";
  }
}

/**
 * The provider went quiet (`idle`: no bytes for idleMs) or the whole request ran
 * past the hard cap (`total`). Distinct from a user abort. The message stays
 * "timeout" so older checks (`e.message === "timeout"`) still match.
 */
export class ProviderTimeoutError extends Error {
  readonly kind: "idle" | "total";
  readonly ms: number;
  constructor(kind: "idle" | "total", ms: number) {
    super("timeout");
    this.name = "TimeoutError";
    this.kind = kind;
    this.ms = ms;
  }
}

/** An error reported inside an otherwise successful stream (e.g. overloaded_error). */
export class ProviderStreamError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "ProviderStreamError";
    this.code = code;
  }
}

export function isAbortError(err: unknown): boolean {
  return !!err && typeof err === "object" && (err as { name?: string }).name === "AbortError";
}

function seconds(ms: number): string {
  return ms >= 120_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} seconds`;
}

function looksLikeContextLimit(body: string): boolean {
  return /context (length|window)|too long|too many tokens|maximum (context|prompt)|token limit|exceeds the (context|maximum)|prompt is too large|input is too long|reduce the length/i.test(body);
}

function describeStatus(status: number, body: string): string {
  switch (true) {
    case status === 0:
      return "Cannot reach the provider. Check your internet connection (or that Ollama is running).";
    case status === 400 && looksLikeContextLimit(body):
      return "The prompt is too long for this model. Remove some context or pick a model with a larger window.";
    case status === 400:
      return `The provider rejected the request (400)${snippet(body)}`;
    case status === 401 || status === 403:
      return "The API key was rejected. Check the key for this provider in Settings → ogstack.";
    case status === 404:
      return "Model not found. Check the model name in Settings → ogstack (for Ollama, make sure it is pulled).";
    case status === 408:
      return "The request timed out before the provider answered. Try again.";
    case status === 413:
      return "The request was too large for the provider. Remove some context and try again.";
    case status === 429:
      return "Rate limit or quota reached. Wait a moment and try again, or check your plan and billing.";
    case status === 529 || status === 503:
      return "The provider is overloaded right now. Try again in a minute.";
    case status >= 500:
      return `The provider had a server error (${status}). Try again shortly.`;
    default:
      return `The provider returned an error (${status})${snippet(body)}`;
  }
}

function snippet(body: string): string {
  const t = (body ?? "").replace(/\s+/g, " ").trim();
  return t ? `: ${t.slice(0, 200)}` : ".";
}

/**
 * Short, plain-language explanation of any error thrown by a provider.
 * A CliError's body is already plain language (built by describeCliError),
 * so it is used as-is, with its fix hint appended when the body lacks it;
 * it must not fall into the `status` branch (its status is always 0).
 */
export function describeProviderError(err: unknown): string {
  if (err instanceof CliError) {
    const body = err.body.trim();
    const hint = err.hint?.trim();
    if (!body) return hint || "The CLI reported an error.";
    return hint && !body.includes(hint) ? `${body} ${hint}` : body;
  }
  if (err instanceof ProviderTimeoutError) {
    return err.kind === "idle"
      ? `The provider stopped responding (nothing received for ${seconds(err.ms)}). Try again, or pick a faster model.`
      : `The reply was still running after ${seconds(err.ms)} and was cut off.`;
  }
  if (isAbortError(err)) return "Stopped.";
  if (err instanceof ProviderStreamError) {
    switch (err.code) {
      case "overloaded_error":
        return "The provider is overloaded right now. Try again in a minute.";
      case "rate_limit_error":
        return "Rate limit reached. Wait a moment and try again.";
      case "authentication_error":
      case "permission_error":
        return "The API key was rejected. Check the key for this provider in Settings → ogstack.";
      default:
        return `The provider reported an error mid-reply: ${err.message}`;
    }
  }
  if (err && typeof err === "object" && typeof (err as { status?: unknown }).status === "number") {
    const e = err as { status: number; body?: unknown };
    return describeStatus(e.status, typeof e.body === "string" ? e.body : "");
  }
  if (err instanceof Error) {
    if (err.message === "timeout") return "The request timed out. Try again.";
    return err.message || "Something went wrong talking to the provider.";
  }
  if (typeof err === "string" && err) return err;
  return "Something went wrong talking to the provider.";
}
