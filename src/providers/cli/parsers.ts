import type { StopInfo, UsageInfo } from "../provider-interface";
import { classifyCliErrorText as classifyText, redactSecrets } from "./errors";
import type { CliActivity, CliBilling, CliErrorCode, CliKind, CliRunInfo } from "./types";

// ---------------------------------------------------------------------------
// Output parsers
// Event handling per CLI, billing detection and error codes:
// docs/api/cli-output.md. Parsers are replayed against recorded real
// transcripts in src/__tests__/providers/fixtures/cli/.
// ---------------------------------------------------------------------------

export interface OutputParser {
  push(chunk: string): string[];
  flush(): string[];
  /** A failure the CLI reported in-band (claude result error, codex turn.failed). */
  fatalError(): string | undefined;
  /** Non-fatal error lines, used only to explain an otherwise empty reply. */
  diagnostics(): string[];
  usage(): UsageInfo | undefined;
  stopReason(): StopInfo["reason"] | undefined;
  /** What the CLI reported about the run so far (model, session, billing, rate limit). `{}` when nothing. */
  runInfo(): Partial<CliRunInfo>;
  /** Activity seen since the last call (tool calls, denials, retries…); each item is returned once. */
  drainActivity(): CliActivity[];
  /** Classified in-band failure, when the output identified one. */
  errorCode(): CliErrorCode | undefined;
  /**
   * Tools the CLI says the session really has (Claude's `system/init.tools`),
   * once reported; `undefined` before that and for CLIs that do not say.
   * The run checks it against the allow-list ogstack passed (A13).
   */
  initTools(): string[] | undefined;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
const strList = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === "string");

function lineSplitter(onLine: (line: string) => void): { push(chunk: string): void; flush(): void } {
  let buf = "";
  return {
    push(chunk: string) {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        onLine(line);
      }
    },
    flush() {
      if (buf.length > 0) { const rest = buf; buf = ""; onLine(rest); }
    },
  };
}

function parseJsonLine(line: string): Json | null {
  const t = line.trim();
  if (!t.startsWith("{")) return null;
  try {
    const v: unknown = JSON.parse(t);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Shared helpers: activity, billing, error classification
// ---------------------------------------------------------------------------

/** Longest activity label/detail, after trimming and redaction. */
export const ACTIVITY_TEXT_MAX = 120;

function clip(text: string, max = ACTIVITY_TEXT_MAX): string {
  const t = redactSecrets(text.replace(/\s+/g, " ").trim());
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/** Make an absolute path relative to the CLI's working directory (the vault) when it lies inside it. */
function relativeTo(path: string, cwd: string | undefined): string {
  if (!cwd) return path;
  const base = cwd.replace(/[\\/]+$/, "");
  const bases = [base];
  // macOS reports /private/tmp for /tmp (and the other way round).
  if (base.startsWith("/private/")) bases.push(base.slice("/private".length));
  else if (base.startsWith("/")) bases.push("/private" + base);
  for (const b of bases) {
    if (path === b) return ".";
    if (path.startsWith(b + "/") || path.startsWith(b + "\\")) return path.slice(b.length + 1);
  }
  return path;
}

// Input fields that name *where* a tool looks. Never content fields
// (content, new_string, old_string, edits…): those can hold note text.
const PATH_KEYS = ["file_path", "notebook_path", "absolute_path", "path", "dir_path", "directory"];
const PATTERN_KEYS = ["pattern", "glob", "query"];

/** Short, safe summary of a tool call's input: its path and/or pattern, never file contents. */
function summarizeToolInput(input: unknown, cwd?: string): string | undefined {
  if (!isObj(input)) return undefined;
  const parts: string[] = [];
  for (const k of PATTERN_KEYS) {
    const v = str(input[k]);
    if (v) { parts.push(v); break; }
  }
  for (const k of PATH_KEYS) {
    const v = str(input[k]);
    if (v) { parts.push(parts.length ? `in ${relativeTo(v, cwd)}` : relativeTo(v, cwd)); break; }
  }
  if (!parts.length) return undefined;
  return clip(parts.join(" "));
}

/** Claude's `apiKeySource` → who pays. Values seen live: "none" (account login), "ANTHROPIC_API_KEY". */
export function billingFromApiKeySource(source: string | undefined): CliBilling {
  if (source === undefined || source === "") return "unknown";
  if (source === "none") return "subscription";
  if (source === "apiKeyHelper") return "helper";
  // An environment variable name (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN…) or
  // any other key source the CLI names (e.g. a /login-managed key).
  if (/^[A-Z][A-Z0-9_]*$/.test(source) || /key|token/i.test(source)) return "api-key";
  return "unknown";
}

/** Claude's typed error field (`assistant.error`, `api_retry.error`) → CliErrorCode. */
function claudeErrorType(type: string, subscription: boolean): CliErrorCode | undefined {
  switch (type) {
    case "authentication_failed":
    case "authentication_error":
    case "invalid_api_key":
    case "permission_error":
      return "auth_failed";
    case "oauth_org_not_allowed":
      return "org_not_allowed";
    case "billing_error":
      return "billing";
    case "rate_limit":
    case "rate_limit_error":
      return subscription ? "usage_limit" : "rate_limit";
    case "overloaded":
    case "overloaded_error":
      return "overloaded";
    case "model_not_found":
    case "invalid_model":
      return "model_not_found";
    default:
      return undefined;
  }
}

function statusCode(status: number | undefined, subscription: boolean): CliErrorCode | undefined {
  switch (status) {
    case 401:
    case 403: return "auth_failed";
    case 429: return subscription ? "usage_limit" : "rate_limit";
    case 529: return "overloaded";
    default: return undefined;
  }
}

/** Epoch seconds or milliseconds → milliseconds. */
function toMs(t: number | undefined): number | undefined {
  if (t === undefined) return undefined;
  return t < 1e12 ? t * 1000 : t;
}

/** A shell wrapper Codex adds around commands (`/bin/zsh -lc '…'`) is noise in an activity row. */
function unwrapShell(command: string): string {
  const m = /^(?:\S*[\\/])?(?:ba|z|da|k)?sh(?:\.exe)?\s+-l?c\s+(['"])([\s\S]*)\1\s*$/.exec(command.trim());
  return m ? m[2] : command;
}

// ---------------------------------------------------------------------------
// Plain text (Gemini CLI without structured output)
// ---------------------------------------------------------------------------

export function createPlainTextParser(): OutputParser {
  return {
    push: (chunk) => (chunk ? [chunk] : []),
    flush: () => [],
    fatalError: () => undefined,
    diagnostics: () => [],
    usage: () => undefined,
    stopReason: () => undefined,
    runInfo: () => ({}),
    drainActivity: () => [],
    errorCode: () => undefined,
    initTools: () => undefined,
  };
}

// ---------------------------------------------------------------------------
// Claude Code `--output-format stream-json --verbose --include-partial-messages`
// ---------------------------------------------------------------------------
// Lines that aren't JSON are forwarded as plain text (safe fallback if the CLI
// ever prints text instead of events). Messages whose model is `<synthetic>`
// are the CLI's own error notices ("Invalid API key · Fix external API key"):
// never reply text, kept as the raw error.
const SYNTHETIC_MODEL = "<synthetic>";

export function createClaudeStreamJsonParser(): OutputParser {
  let out: string[] = [];
  let emitted = false;
  let sawDeltas = false;
  let needSeparator = false;
  let finalResult: string | undefined;
  let fatal: string | undefined;
  let usage: UsageInfo | undefined;
  let stop: StopInfo["reason"] | undefined;

  // Run info, activity and error facts.
  const info: Partial<CliRunInfo> = {};
  let cwd: string | undefined;
  let activity: CliActivity[] = [];
  const seenTools = new Set<string>();
  const seenDenials = new Set<string>();
  const seenDenialsNoId = new Set<string>();
  let sessionTools: string[] | undefined;
  const seenThinking = new Set<string>();
  let streamMsgId: string | undefined;
  let streamMsgCount = 0;
  const syntheticTexts: string[] = [];
  let explicitError: string | undefined;
  let apiErrorStatus: number | undefined;
  let lastRetryError: string | undefined;
  let resultErrors: string[] = [];
  let failed = false;

  const subscription = (): boolean => info.billing === "subscription";
  const addActivity = (a: Omit<CliActivity, "time">): void => { activity.push({ ...a, time: Date.now() }); };
  const thinkingOnce = (key: string): void => {
    if (seenThinking.has(key)) return;
    seenThinking.add(key);
    addActivity({ type: "thinking", label: "Thinking" });
  };

  const emit = (text: string): void => {
    if (!text) return;
    if (needSeparator && emitted) out.push("\n\n");
    needSeparator = false;
    out.push(text);
    emitted = true;
  };

  const onInit = (evt: Json): void => {
    const version = str(evt.claude_code_version);
    if (version) info.version = version;
    const model = str(evt.model);
    if (model && model !== SYNTHETIC_MODEL && !info.model) info.model = model;
    const sid = str(evt.session_id);
    if (sid) info.sessionId = sid;
    const tools = strList(evt.tools);
    if (Array.isArray(evt.tools)) { info.capabilities = tools; sessionTools = [...tools]; }
    const src = str(evt.apiKeySource);
    if (src !== undefined) {
      info.apiKeySource = src;
      info.billing = billingFromApiKeySource(src);
    }
    // Bedrock / Vertex / other non-Anthropic backends.
    if (evt.served_by_anthropic === false) info.billing = "cloud";
    cwd = str(evt.cwd) ?? cwd;
  };

  const onRateLimit = (rl: Json): void => {
    const type = str(rl.rateLimitType);
    let utilization = num(rl.utilization);
    let resetsAt = num(rl.resetsAt);
    if (isObj(rl.unifiedWindows)) {
      const windows = rl.unifiedWindows;
      const ownRaw = type ? windows[type] : undefined;
      const own = isObj(ownRaw) ? ownRaw : undefined;
      if (own) {
        utilization = num(own.utilization) ?? utilization;
        resetsAt = resetsAt ?? num(own.resetsAt);
      } else {
        for (const w of Object.keys(windows).map((k) => windows[k])) {
          const u = isObj(w) ? num(w.utilization) : undefined;
          if (u !== undefined && (utilization === undefined || u > utilization)) utilization = u;
        }
      }
    }
    const next: NonNullable<CliRunInfo["rateLimit"]> = { status: str(rl.status) ?? "unknown" };
    const ms = toMs(resetsAt);
    if (ms !== undefined) next.resetsAt = ms;
    if (utilization !== undefined) next.utilization = utilization > 1 ? utilization / 100 : utilization;
    if (type) next.type = type;
    info.rateLimit = next;
  };

  const onApiRetry = (evt: Json): void => {
    const attempt = num(evt.attempt);
    const max = num(evt.max_retries) ?? num(evt.maxRetries);
    const delay = num(evt.retry_delay_ms) ?? num(evt.delay_ms);
    const httpStatus = num(evt.error_status);
    const errText = str(evt.error) ?? str(evt.error_type) ?? (httpStatus !== undefined ? `HTTP ${httpStatus}` : undefined);
    if (errText) lastRetryError = errText;
    const label = attempt !== undefined ? `Retrying (${attempt}${max !== undefined ? `/${max}` : ""})` : "Retrying";
    const bits: string[] = [];
    if (delay !== undefined) bits.push(`in ${Math.max(1, Math.round(delay / 1000))}s`);
    if (errText) bits.push(errText);
    addActivity({ type: "retry", label, ...(bits.length ? { detail: clip(bits.join(" · ")) } : {}) });
  };

  const onAssistant = (evt: Json, msg: Json): void => {
    const model = str(msg.model);
    const synthetic = model === SYNTHETIC_MODEL;
    if (model && !synthetic) info.model = model;
    const errType = str(evt.error);
    if (errType) { explicitError = errType; failed = true; }
    const st = num(evt.api_error_status);
    if (st !== undefined) apiErrorStatus = st;

    const content = arr(msg.content);
    const msgId = str(msg.id) ?? "";
    for (const b of content) {
      if (!isObj(b)) continue;
      if (b.type === "tool_use") {
        const id = str(b.id) ?? `${msgId}:${seenTools.size}`;
        if (seenTools.has(id)) continue;
        seenTools.add(id);
        const detail = summarizeToolInput(b.input, cwd);
        addActivity({ type: "tool", label: clip(str(b.name) ?? "Tool"), ...(detail ? { detail } : {}) });
      } else if ((b.type === "thinking" || b.type === "redacted_thinking") && !synthetic) {
        thinkingOnce(msgId || `msg${streamMsgCount}`);
      }
    }

    const text = content
      .filter((b): b is Json => isObj(b) && b.type === "text")
      .map((b) => str(b.text) ?? "")
      .join("");
    if (synthetic) {
      if (text) syntheticTexts.push(text);
      return;
    }
    const sr = str(msg.stop_reason);
    if (sr) stop = sr === "max_tokens" ? "max_tokens" : "complete";
    if (sawDeltas) return; // already streamed this text token by token
    if (text) { needSeparator = emitted; emit(text); }
  };

  // A refused tool call, from a `system/permission_denied` event or from
  // `result.permission_denials`: one row each, however many places report it.
  // The event carries the same `tool_use_id` the result later lists; without
  // an id the tool name plus its path is the key.
  const addDenial = (d: Json): void => {
    const name = str(d.tool_name) ?? str(d.tool) ?? "Tool";
    const id = str(d.tool_use_id);
    const detail = summarizeToolInput(d.tool_input ?? d.input, cwd);
    const composite = `${name}|${detail ?? ""}`;
    if (id) {
      if (seenDenials.has(id) || seenDenialsNoId.has(composite)) return;
      seenDenials.add(id);
    } else {
      if (seenDenialsNoId.has(composite)) return;
      seenDenialsNoId.add(composite);
    }
    addActivity({ type: "denied", label: clip(name), ...(detail ? { detail } : {}) });
  };

  const onPermissionDenied = (evt: Json): void => {
    const nested = arr(evt.denials).filter(isObj);
    if (nested.length) { for (const d of nested) addDenial(d); return; }
    addDenial(isObj(evt.denial) ? evt.denial : isObj(evt.permission_denial) ? evt.permission_denial : evt);
  };

  const onResult = (evt: Json): void => {
    const u = evt.usage;
    if (isObj(u)) {
      usage = {
        inputTokens: num(u.input_tokens),
        outputTokens: num(u.output_tokens),
        cacheReadTokens: num(u.cache_read_input_tokens),
        cacheWriteTokens: num(u.cache_creation_input_tokens),
      };
    }
    const sid = str(evt.session_id);
    if (sid && !info.sessionId && evt.is_error !== true) info.sessionId = sid;
    const st = num(evt.api_error_status);
    if (st !== undefined) apiErrorStatus = st;
    resultErrors = strList(evt.errors);

    for (const d of arr(evt.permission_denials)) {
      if (isObj(d)) addDenial(d);
    }

    const subtype = str(evt.subtype) ?? "";
    const resultText = str(evt.result);
    if (evt.is_error === true || subtype.startsWith("error")) {
      failed = true;
      fatal = resultText || resultErrors.join("\n") || syntheticTexts[syntheticTexts.length - 1] || subtype || "the CLI reported an error";
    } else if (resultText && !syntheticTexts.includes(resultText)) {
      finalResult = resultText;
    }
  };

  const onLine = (line: string): void => {
    if (!line.trim()) return;
    const evt = parseJsonLine(line);
    if (!evt) { emit(line + "\n"); return; }
    const type = str(evt.type);
    if (type === "stream_event" && isObj(evt.event)) {
      const e = evt.event;
      const et = str(e.type);
      if (et === "message_start") {
        needSeparator = emitted;
        streamMsgCount++;
        const m = isObj(e.message) ? e.message : undefined;
        streamMsgId = (m && str(m.id)) || `msg${streamMsgCount}`;
        const model = m ? str(m.model) : undefined;
        if (model && model !== SYNTHETIC_MODEL) info.model = model;
      } else if (et === "content_block_start" && isObj(e.content_block)) {
        const bt = e.content_block.type;
        if (bt === "thinking" || bt === "redacted_thinking") thinkingOnce(streamMsgId ?? `msg${streamMsgCount}`);
      } else if (et === "content_block_delta" && isObj(e.delta) && e.delta.type === "text_delta") {
        const t = str(e.delta.text);
        if (t) { sawDeltas = true; emit(t); }
      } else if (et === "message_delta" && isObj(e.delta)) {
        const sr = str(e.delta.stop_reason);
        if (sr) stop = sr === "max_tokens" ? "max_tokens" : "complete";
      }
    } else if (type === "assistant" && isObj(evt.message)) {
      onAssistant(evt, evt.message);
    } else if (type === "result") {
      onResult(evt);
    } else if (type === "system") {
      const sub = str(evt.subtype) ?? "";
      if (sub === "init") onInit(evt);
      else if (sub === "api_retry") onApiRetry(evt);
      else if (sub === "permission_denied") onPermissionDenied(evt);
      // hook_*, status, thinking_tokens and other system events: ignored.
    } else if (type === "rate_limit_event" && isObj(evt.rate_limit_info)) {
      onRateLimit(evt.rate_limit_info);
    }
    // user (tool results) and unknown event types: ignored.
  };
  const split = lineSplitter(onLine);

  const errorCode = (): CliErrorCode | undefined => {
    if (!failed) return undefined;
    if (resultErrors.some((e) => /no conversation found/i.test(e))) return "session_missing";
    const text = [...syntheticTexts, fatal ?? "", ...resultErrors].join("\n");
    if (classifyText(text, false) === "not_signed_in") return "not_signed_in";
    // "Invalid API key" with no key in play means there is no usable login at all.
    if (info.apiKeySource === "none" && /invalid api key/i.test(text)) return "not_signed_in";
    const typed = explicitError ? claudeErrorType(explicitError, subscription()) : undefined;
    if (typed) return typed;
    const fromText = classifyText(text, subscription());
    if (fromText) return fromText;
    const fromStatus = statusCode(apiErrorStatus, subscription());
    if (fromStatus) return fromStatus;
    if (lastRetryError) {
      const fromRetry = claudeErrorType(lastRetryError, subscription()) ?? classifyText(lastRetryError, subscription());
      if (fromRetry) return fromRetry;
    }
    if (info.rateLimit?.status === "rejected") return subscription() ? "usage_limit" : "rate_limit";
    return "unknown";
  };

  const drain = (): string[] => { const o = out; out = []; return o; };
  return {
    push(chunk) { split.push(chunk); return drain(); },
    flush() {
      split.flush();
      if (!emitted && finalResult) emit(finalResult);
      return drain();
    },
    fatalError: () => fatal ?? (failed && syntheticTexts.length ? syntheticTexts[syntheticTexts.length - 1] : undefined),
    diagnostics: () => [...syntheticTexts],
    usage: () => usage,
    stopReason: () => stop,
    runInfo: () => (Object.keys(info).length ? { kind: "claude-cli", ...info, ...(info.capabilities ? { capabilities: [...info.capabilities] } : {}), ...(info.rateLimit ? { rateLimit: { ...info.rateLimit } } : {}) } : {}),
    drainActivity: () => { const a = activity; activity = []; return a; },
    errorCode,
    initTools: () => (sessionTools ? [...sessionTools] : undefined),
  };
}

// ---------------------------------------------------------------------------
// Codex `exec --json`
// ---------------------------------------------------------------------------
// Handles the current item/turn schema and the older `{msg:{type:...}}`
// schema. Every agent message is kept; streamed deltas are not duplicated by
// the matching completed item; unknown events are ignored but remembered as a
// last-resort fallback so a schema bump can't silently produce an empty reply.
const CODEX_MESSAGE_TYPES = new Set(["agent_message", "assistant_message"]);

export function createCodexJsonParser(): OutputParser {
  let out: string[] = [];
  let emitted = false;
  let needSeparator = false;
  let currentDeltaItem: string | null = null;
  const deltaItems = new Set<string>();
  let legacyDeltaOpen = false;
  let fallback: string | undefined;
  let fatal: string | undefined;
  const diags: string[] = [];
  let usage: UsageInfo | undefined;
  const info: Partial<CliRunInfo> = {};
  let activity: CliActivity[] = [];
  const seenItems = new Set<string>();

  const addActivity = (a: Omit<CliActivity, "time">): void => { activity.push({ ...a, time: Date.now() }); };

  const emit = (text: string): void => {
    if (!text) return;
    if (needSeparator && emitted) out.push("\n\n");
    needSeparator = false;
    out.push(text);
    emitted = true;
  };
  const startMessage = (): void => { needSeparator = emitted; };

  /** Activity rows for command, file-change and reasoning items (once per item id). */
  const itemActivity = (item: Json, itemType: string, itemId: string): void => {
    const key = `${itemType}:${itemId}`;
    if (itemId && seenItems.has(key)) return;
    if (itemType === "command_execution") {
      const cmd = str(item.command);
      addActivity({ type: "command", label: "Command", ...(cmd ? { detail: clip(unwrapShell(cmd)) } : {}) });
    } else if (itemType === "file_change") {
      const paths = arr(item.changes)
        .map((c) => (isObj(c) ? str(c.path) : undefined))
        .filter((p): p is string => !!p);
      addActivity({ type: "file", label: "File change", ...(paths.length ? { detail: clip(paths.join(", ")) } : {}) });
    } else if (itemType === "reasoning") {
      addActivity({ type: "thinking", label: "Thinking" });
    } else {
      return;
    }
    if (itemId) seenItems.add(key);
  };

  const onLine = (line: string): void => {
    const evt = parseJsonLine(line);
    if (!evt) return; // "Reading prompt from stdin..." and other banner text
    const type = str(evt.type);
    const item = isObj(evt.item) ? evt.item : undefined;
    const itemType = item ? str(item.type) : undefined;
    const itemId = item ? (str(item.id) ?? "") : "";

    if (type === "thread.started") {
      const tid = str(evt.thread_id);
      if (tid) info.sessionId = tid;
      return;
    }
    if ((type === "item.started" || type === "item.completed") && item && itemType) {
      itemActivity(item, itemType, itemId);
    }
    if (type === "item.delta" && item && itemType && CODEX_MESSAGE_TYPES.has(itemType)) {
      const d = str(item.delta) ?? str(evt.delta);
      if (d) {
        if (currentDeltaItem !== itemId) { startMessage(); currentDeltaItem = itemId; }
        deltaItems.add(itemId);
        emit(d);
      }
      return;
    }
    if (type === "item.completed" && item && itemType && CODEX_MESSAGE_TYPES.has(itemType)) {
      const t = str(item.text);
      if (t && !deltaItems.has(itemId)) { startMessage(); emit(t); }
      currentDeltaItem = null;
      return;
    }
    if (type === "item.completed" && itemType === "error") {
      const m = item ? str(item.message) : undefined;
      if (m) diags.push(m);
      return;
    }
    if (type === "turn.completed" && isObj(evt.usage)) {
      usage = {
        inputTokens: num(evt.usage.input_tokens),
        outputTokens: num(evt.usage.output_tokens),
        cacheReadTokens: num(evt.usage.cached_input_tokens),
      };
      return;
    }
    if (type === "turn.failed") {
      fatal = (isObj(evt.error) ? str(evt.error.message) : undefined) ?? "the turn failed";
      return;
    }
    if (type === "error") {
      const m = str(evt.message) ?? (isObj(evt.msg) ? str(evt.msg.message) : undefined);
      if (m) diags.push(m);
      return;
    }

    // Legacy schema: {"id": "...", "msg": {"type": "...", ...}}
    if (isObj(evt.msg)) {
      const m = evt.msg;
      const mt = str(m.type);
      if (mt === "agent_message_delta") {
        const d = str(m.delta);
        if (d) { if (!legacyDeltaOpen) { startMessage(); legacyDeltaOpen = true; } emit(d); }
      } else if (mt === "agent_message") {
        const t = str(m.message);
        if (legacyDeltaOpen) legacyDeltaOpen = false; // same message, already streamed
        else if (t) { startMessage(); emit(t); }
      } else if (mt === "task_complete") {
        const t = str(m.last_agent_message);
        if (t) fallback = t;
      } else if (mt === "error") {
        const t = str(m.message);
        if (t) diags.push(t);
      } else if (mt === "session_configured") {
        const model = str(m.model);
        if (model) info.model = model;
        const sid = str(m.session_id);
        if (sid) info.sessionId = sid;
      }
      return;
    }

    // Unknown event type: never emit it directly, but remember message-like
    // text as the fallback final answer.
    if (item && itemType && /message/i.test(itemType) && !/reasoning/i.test(itemType)) {
      const t = str(item.text) ?? str(item.message);
      if (t) fallback = t;
    } else {
      const t = str(evt.last_agent_message);
      if (t) fallback = t;
    }
  };
  const split = lineSplitter(onLine);
  const drain = (): string[] => { const o = out; out = []; return o; };
  return {
    push(chunk) { split.push(chunk); return drain(); },
    flush() {
      split.flush();
      if (!emitted && fallback) emit(fallback);
      return drain();
    },
    fatalError: () => fatal,
    diagnostics: () => diags,
    usage: () => usage,
    stopReason: () => undefined,
    runInfo: () => (Object.keys(info).length ? { kind: "codex-cli", ...info } : {}),
    drainActivity: () => { const a = activity; activity = []; return a; },
    // Codex reports no typed error codes; classify the failure text. A
    // ChatGPT-login CLI has no API key in play, so a 429 is a usage limit.
    errorCode: () => (fatal === undefined ? undefined : classifyText(fatal, true) ?? "unknown"),
    initTools: () => undefined,
  };
}

// ---------------------------------------------------------------------------
// Gemini CLI `--output-format stream-json` (A18)
// ---------------------------------------------------------------------------
// Schema from the Gemini CLI source (packages/core/src/output/types.ts), not
// yet checked against a live install: JSONL events
//   init {session_id, model}
//   message {role: "user"|"assistant", content, delta?}
//   tool_use {tool_name, tool_id, parameters}
//   tool_result {tool_id, status: "success"|"error", output?, error?{type,message}}
//   error {severity: "warning"|"error", message}
//   result {status: "success"|"error", error?{type,message}, stats?{input_tokens, output_tokens, cached, …}}
// Used only when the installed Gemini CLI lists the format in `--help`
// (geminiSupportsStreamJson, probed once per binary at run time); otherwise
// Gemini stays plain text.

/** True when `gemini --help` output lists the stream-json output format. */
export function geminiSupportsStreamJson(helpText: string): boolean {
  return /--output-format\b/.test(helpText) && /stream-json/.test(helpText);
}

export function createGeminiStreamJsonParser(): OutputParser {
  let out: string[] = [];
  let emitted = false;
  let needSeparator = false;
  let sawJson = false;
  const plainLines: string[] = [];
  let turnText = ""; // assistant text since the last tool event
  let fatal: string | undefined;
  let failed = false;
  const diags: string[] = [];
  let usage: UsageInfo | undefined;
  let stop: StopInfo["reason"] | undefined;
  const info: Partial<CliRunInfo> = {};
  let activity: CliActivity[] = [];
  const toolNames = new Map<string, string>();

  const addActivity = (a: Omit<CliActivity, "time">): void => { activity.push({ ...a, time: Date.now() }); };
  const emit = (text: string): void => {
    if (!text) return;
    if (needSeparator && emitted) out.push("\n\n");
    needSeparator = false;
    out.push(text);
    emitted = true;
    turnText += text;
  };
  const breakTurn = (): void => { if (emitted) needSeparator = true; turnText = ""; };

  const onLine = (line: string): void => {
    if (!line.trim()) return;
    const evt = parseJsonLine(line);
    if (!evt) {
      // Banner or warning text, or a CLI that ignored the flag. Kept aside:
      // used as the reply only if no JSON event ever arrives.
      if (!sawJson) plainLines.push(line);
      return;
    }
    sawJson = true;
    const type = str(evt.type);
    if (type === "init") {
      const sid = str(evt.session_id);
      if (sid) info.sessionId = sid;
      const model = str(evt.model);
      if (model) info.model = model;
    } else if (type === "message") {
      if (str(evt.role) !== "assistant") return;
      const content = str(evt.content) ?? "";
      if (evt.delta === true) emit(content);
      else if (content && content !== turnText) {
        // A whole message: skip it when it repeats the deltas just streamed.
        if (turnText && content.startsWith(turnText)) emit(content.slice(turnText.length));
        else { if (emitted) needSeparator = true; turnText = ""; emit(content); }
      }
    } else if (type === "tool_use") {
      breakTurn();
      const name = str(evt.tool_name) ?? "Tool";
      const id = str(evt.tool_id);
      if (id) toolNames.set(id, name);
      const detail = summarizeToolInput(evt.parameters);
      addActivity({ type: "tool", label: clip(name), ...(detail ? { detail } : {}) });
    } else if (type === "tool_result") {
      breakTurn();
      if (str(evt.status) === "error") {
        const err = isObj(evt.error) ? evt.error : undefined;
        const msg = (err && (str(err.message) ?? str(err.type))) ?? "";
        if (/denied|not allowed|permission|requires approval|declined/i.test(msg)) {
          const id = str(evt.tool_id);
          addActivity({ type: "denied", label: clip((id && toolNames.get(id)) || "Tool"), ...(msg ? { detail: clip(msg) } : {}) });
        }
      }
    } else if (type === "error") {
      const m = str(evt.message);
      if (m) diags.push(m);
    } else if (type === "result") {
      const stats = isObj(evt.stats) ? evt.stats : undefined;
      if (stats) {
        usage = {
          inputTokens: num(stats.input_tokens),
          outputTokens: num(stats.output_tokens),
          cacheReadTokens: num(stats.cached),
        };
      }
      if (str(evt.status) === "error") {
        failed = true;
        const err = isObj(evt.error) ? evt.error : undefined;
        fatal = (err && (str(err.message) ?? str(err.type))) || diags[diags.length - 1] || "the CLI reported an error";
      } else {
        stop = "complete";
      }
    }
  };
  const split = lineSplitter(onLine);
  const drain = (): string[] => { const o = out; out = []; return o; };
  return {
    push(chunk) { split.push(chunk); return drain(); },
    flush() {
      split.flush();
      if (!sawJson && plainLines.length) emit(plainLines.join("\n") + "\n");
      return drain();
    },
    fatalError: () => fatal,
    diagnostics: () => (sawJson ? [...diags, ...plainLines] : [...diags]),
    usage: () => usage,
    stopReason: () => stop,
    runInfo: () => (Object.keys(info).length ? { kind: "gemini-cli", ...info } : {}),
    drainActivity: () => { const a = activity; activity = []; return a; },
    // Gemini may run on an API key or an account login; a 429 is treated as a rate limit.
    errorCode: () => (failed ? classifyText(fatal ?? "", false) ?? "unknown" : undefined),
    initTools: () => undefined,
  };
}

export interface OutputParserOptions {
  /** Gemini only: the CLI was started with `--output-format stream-json`. Default false (plain text). */
  geminiStructured?: boolean;
}

export function createOutputParser(kind: CliKind, opts: OutputParserOptions = {}): OutputParser {
  switch (kind) {
    case "claude-cli": return createClaudeStreamJsonParser();
    case "codex-cli": return createCodexJsonParser();
    case "gemini-cli": return opts.geminiStructured ? createGeminiStreamJsonParser() : createPlainTextParser();
  }
}
