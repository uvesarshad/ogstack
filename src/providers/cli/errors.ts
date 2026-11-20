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

// ---------------------------------------------------------------------------
// Classification and plain-language text (A10). Codes → texts are listed in
// docs/api/cli-output.md.
// ---------------------------------------------------------------------------

const NOT_SIGNED_IN_RX = /not (?:logged|signed) in|please (?:run \/login|log ?in|sign in)|run `?\/login|login required|codex login|no credentials? (?:found|configured)/i;
const AUTH_RX = /invalid api key|invalid x-api-key|authentication[_ ](?:failed|error)|unauthori[sz]ed|\b401\b|token (?:has )?expired|token_expired|oauth token|invalid (?:credentials|token)/i;
const ORG_RX = /organi[sz]ation (?:is )?(?:not allowed|disabled|has been disabled|does not have access)|oauth_org_not_allowed/i;
const BILLING_RX = /credit balance|billing|payment required|insufficient (?:credits|funds|quota)/i;
const USAGE_LIMIT_RX = /usage limit|hit your (?:\w+ )?limit|out of (?:usage|messages)|quota exceeded|exceeded your (?:current )?quota|(?:5-hour|five-hour|weekly|daily|session) limit/i;
const RATE_LIMIT_RX = /rate.?limit|too many requests|\b429\b|resource_exhausted/i;
const OVERLOADED_RX = /overloaded|\b529\b|at capacity|server is busy/i;
const MODEL_RX = /model[^.]{0,80}(?:not (?:found|supported|available)|does not exist)|issue with the selected model|(?:unknown|invalid|unsupported) model|model_not_found/i;
const SESSION_MISSING_RX = /no conversation found/i;

/**
 * Classify free-form CLI error text (in-band messages or stderr). `subscription`
 * = the run is on the CLI's account login, so a plain 429 is a usage limit
 * rather than an API rate limit. Undefined when nothing matches.
 */
export function classifyCliErrorText(text: string, subscription = false): CliErrorCode | undefined {
  if (!text) return undefined;
  if (SESSION_MISSING_RX.test(text)) return "session_missing";
  if (UNKNOWN_OPTION_RX.test(text)) return "unknown_option";
  if (NOT_SIGNED_IN_RX.test(text)) return "not_signed_in";
  if (ORG_RX.test(text)) return "org_not_allowed";
  if (AUTH_RX.test(text)) return "auth_failed";
  if (BILLING_RX.test(text)) return "billing";
  if (USAGE_LIMIT_RX.test(text)) return "usage_limit";
  if (RATE_LIMIT_RX.test(text)) return subscription ? "usage_limit" : "rate_limit";
  if (OVERLOADED_RX.test(text)) return "overloaded";
  if (MODEL_RX.test(text)) return "model_not_found";
  return undefined;
}

/** True when a Claude `apiKeySource` names an environment variable (the billing-key trap, A2). */
export function isEnvKeySource(source: string | undefined): boolean {
  return !!source && source !== "none" && /^[A-Z][A-Z0-9_]*$/.test(source);
}

const LABELS: Record<CliKind, string> = {
  "claude-cli": "Claude Code CLI",
  "codex-cli": "Codex CLI",
  "gemini-cli": "Gemini CLI",
};

const SIGN_IN_STEPS: Record<CliKind, string> = {
  "claude-cli": "run `claude` in a terminal and sign in",
  "codex-cli": "run `codex login` in a terminal",
  "gemini-cli": "run `gemini` in a terminal and sign in",
};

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
  /** Tools the CLI offered beyond ogstack's allow-list: it ignored the tool restrictions (A13). Used with code `unknown`. */
  unexpectedTools?: string[];
}

/** Local time a limit resets: time only when it is within the next 20 hours, else day and time. */
function formatReset(resetsAt: number, now = Date.now()): string {
  const ms = resetsAt < 1e12 ? resetsAt * 1000 : resetsAt; // tolerate epoch ms too
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const soon = ms - now < 20 * 3_600_000;
  return soon
    ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const RAW_MAX = 160;

function rawSuffix(raw: string | undefined): string {
  const t = redactSecrets((raw ?? "").replace(/\s+/g, " ").trim());
  if (!t) return "";
  const clipped = t.length > RAW_MAX ? t.slice(0, RAW_MAX - 1) + "…" : t;
  return ` The CLI said: "${clipped}"`;
}

/**
 * Plain-language text plus a next step for a classified CLI failure (A10).
 * One or two short sentences; raw CLI text is appended (short, redacted) only
 * where it adds information (unknown errors, model, flag, timeout, org, billing).
 */
export function describeCliError(code: CliErrorCode, kind: CliKind, ctx: CliErrorContext = {}): string {
  const label = LABELS[kind];
  const signIn = SIGN_IN_STEPS[kind];
  const src = ctx.apiKeySource;
  const envKey = kind === "claude-cli" && isEnvKeySource(src);
  const keyTrap = `An ${src ?? "API key"} in Obsidian's environment is being used instead of your CLI login; turn on 'Use the CLI's own login only' in Settings → ogstack, or remove the variable.`;

  switch (code) {
    case "not_signed_in":
      return `${label} is not signed in. To fix it, ${signIn}, then try again.`;
    case "auth_failed":
      if (envKey) return `${label} rejected its API key. ${keyTrap}`;
      if (kind === "claude-cli" && src === "apiKeyHelper") {
        return `${label} rejected the key from your apiKeyHelper. Fix the helper in your Claude settings, or remove it and sign in with \`claude\`.`;
      }
      return `${label}'s sign-in was rejected or has expired. Sign in again (${signIn}), then try again.`;
    case "org_not_allowed":
      return `The account ${label} is signed in to belongs to an organisation that does not allow this use. Sign in with another account (${signIn}) or ask your admin.${rawSuffix(ctx.rawMessage)}`;
    case "billing":
      if (envKey) return `${label} hit a billing problem on an API key. ${keyTrap}`;
      return `${label} reported a billing problem with its account (for example no credit left, or the plan has ended). Check the account the CLI is signed in to.${rawSuffix(ctx.rawMessage)}`;
    case "usage_limit": {
      const when = ctx.resetsAt !== undefined ? formatReset(ctx.resetsAt) : "";
      return when
        ? `You have reached ${label}'s usage limit for now. It resets at ${when}.`
        : `You have reached ${label}'s usage limit for now. Try again later, or check your plan's limits.`;
    }
    case "rate_limit":
      return `${label} is being rate limited. Wait a minute and try again.`;
    case "overloaded":
      return `The model service behind ${label} is overloaded right now. Try again in a minute.`;
    case "model_not_found":
      return `${label} does not recognise the selected model, or your account cannot use it. Pick another model in Settings → ogstack, or leave the model blank to use the CLI's default.${rawSuffix(ctx.rawMessage)}`;
    case "session_missing":
      return `${label} could not find the earlier conversation to continue. Send your message again to start a fresh session.`;
    case "unknown_option":
      return `${label} did not accept a flag ogstack passes; it may be too old for the safety flags. Update it and try again.${rawSuffix(ctx.rawMessage)}`;
    case "not_found":
      return `Could not find ${label}${ctx.requestedName ? ` ("${redactSecrets(ctx.requestedName)}")` : ""}. Install it, or set its full path in Settings → ogstack.`;
    case "timeout":
      return `${label} stopped responding and was stopped. Try again, or ask for something shorter.${rawSuffix(ctx.rawMessage)}`;
    case "unknown":
    default: {
      if (ctx.unexpectedTools && ctx.unexpectedTools.length > 0) {
        const shown = ctx.unexpectedTools.slice(0, 5).map((t) => t.replace(/[^\w.:*-]/g, "").slice(0, 40)).filter(Boolean);
        const more = ctx.unexpectedTools.length > shown.length ? ` and ${ctx.unexpectedTools.length - shown.length} more` : "";
        return `${label} ignored ogstack's tool restrictions: it offered tools ogstack did not allow (${shown.join(", ")}${more}). ogstack stopped it before anything ran. Update ${label}, and report this if it still happens after updating.`;
      }
      const raw = rawSuffix(ctx.rawMessage);
      return raw
        ? `${label} reported an error.${raw}`
        : `${label} reported an error. Try again; if it keeps happening, run it in a terminal to see more.`;
    }
  }
}

