import type { CliErrorCode, CliKind } from "./types";

// ---------------------------------------------------------------------------
// Error text
// ---------------------------------------------------------------------------

const SECRET_RX = /\b(sk-[A-Za-z0-9_-]{8,}|sk-ant-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|xai-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,})\b/g;
const BEARER_RX = /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi;
export const STDERR_TAIL_CHARS = 600;

export function redactSecrets(text: string): string {
  return text.replace(SECRET_RX, "[redacted]").replace(BEARER_RX, "$1[redacted]");
}

export function stderrTail(stderr: string, max = STDERR_TAIL_CHARS): string {
  const cleaned = stderr
    .split(/\r?\n/)
    .filter((l) => !l.includes("Reading prompt from stdin"))
    .join("\n")
    .trim();
  const tail = cleaned.length > max ? "…" + cleaned.slice(cleaned.length - max) : cleaned;
  return redactSecrets(tail);
}

export const UNKNOWN_OPTION_RX = /unknown option|unrecognized option|unknown argument|unexpected argument|invalid value for/i;

/**
 * Thrown for CLI failures. Same `{ status, body }` shape the HTTP providers
 * expose, and the same `name` ("ProviderError") so existing error handling
 * keeps working; `message` mirrors `body`. `code` classifies the failure
 * (default "unknown"); `hint` is an optional one-line fix for the user.
 */
export class CliError extends Error {
  readonly status = 0;
  readonly body: string;
  readonly code: CliErrorCode;
  readonly hint?: string;
  constructor(body: string, code: CliErrorCode = "unknown", hint?: string) {
    super(body);
    this.name = "ProviderError";
    this.body = body;
    this.code = code;
    if (hint !== undefined) this.hint = hint;
  }
}

/** Context for describeCliError. All fields optional. */
export interface CliErrorContext {
  /** `system/init.apiKeySource` of the failed run, when known. */
  apiKeySource?: string;
  /** Raw text the CLI reported (already redacted). */
  rawMessage?: string;
  /** Path or bare name the user configured / ogstack tried. */
  requestedName?: string;
  /** Unix seconds when a usage limit resets, when the CLI said so. */
  resetsAt?: number;
}

/**
 * Plain-language text plus a next step for a classified CLI failure (A10).
 * Contract (wave 0): run.ts builds CliError bodies with this. Implemented in
 * wave 1 by the CLI-output task; this stub returns the raw text.
 */
export function describeCliError(code: CliErrorCode, kind: CliKind, ctx: CliErrorContext = {}): string {
  void code; void kind;
  return ctx.rawMessage ?? "The CLI reported an error.";
}
