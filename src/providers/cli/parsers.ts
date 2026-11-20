import type { StopInfo, UsageInfo } from "../provider-interface";
import type { CliActivity, CliErrorCode, CliKind, CliRunInfo } from "./types";

// ---------------------------------------------------------------------------
// Output parsers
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
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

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
  };
}

// Claude Code `--output-format stream-json --verbose --include-partial-messages`.
// Lines that aren't JSON are forwarded as plain text (safe fallback if the CLI
// ever prints text instead of events).
export function createClaudeStreamJsonParser(): OutputParser {
  let out: string[] = [];
  let emitted = false;
  let sawDeltas = false;
  let needSeparator = false;
  let finalResult: string | undefined;
  let fatal: string | undefined;
  let usage: UsageInfo | undefined;
  let stop: StopInfo["reason"] | undefined;

  const emit = (text: string): void => {
    if (!text) return;
    if (needSeparator && emitted) out.push("\n\n");
    needSeparator = false;
    out.push(text);
    emitted = true;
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
      } else if (et === "content_block_delta" && isObj(e.delta) && e.delta.type === "text_delta") {
        const t = str(e.delta.text);
        if (t) { sawDeltas = true; emit(t); }
      } else if (et === "message_delta" && isObj(e.delta)) {
        const sr = str(e.delta.stop_reason);
        if (sr) stop = sr === "max_tokens" ? "max_tokens" : "complete";
      }
    } else if (type === "assistant" && isObj(evt.message)) {
      const msg = evt.message;
      const sr = str(msg.stop_reason);
      if (sr) stop = sr === "max_tokens" ? "max_tokens" : "complete";
      if (sawDeltas) return; // already streamed this text token by token
      const content = Array.isArray(msg.content) ? msg.content : [];
      const text = content
        .filter((b): b is Json => isObj(b) && b.type === "text")
        .map((b) => str(b.text) ?? "")
        .join("");
      if (text) { needSeparator = emitted; emit(text); }
    } else if (type === "result") {
      const u = evt.usage;
      if (isObj(u)) {
        usage = {
          inputTokens: num(u.input_tokens),
          outputTokens: num(u.output_tokens),
          cacheReadTokens: num(u.cache_read_input_tokens),
          cacheWriteTokens: num(u.cache_creation_input_tokens),
        };
      }
      const subtype = str(evt.subtype) ?? "";
      if (evt.is_error === true || subtype.startsWith("error")) {
        fatal = str(evt.result) || subtype || "the CLI reported an error";
      } else {
        finalResult = str(evt.result);
      }
    }
    // system/init, user (tool results) and unknown event types: ignored.
  };
  const split = lineSplitter(onLine);

  const drain = (): string[] => { const o = out; out = []; return o; };
  return {
    push(chunk) { split.push(chunk); return drain(); },
    flush() {
      split.flush();
      if (!emitted && finalResult) emit(finalResult);
      return drain();
    },
    fatalError: () => fatal,
    diagnostics: () => [],
    usage: () => usage,
    stopReason: () => stop,
    runInfo: () => ({}),
    drainActivity: () => [],
    errorCode: () => undefined,
  };
}

// Codex `exec --json`. Handles the current item/turn schema and the older
// `{msg:{type:...}}` schema. Every agent message is kept; streamed deltas are
// not duplicated by the matching completed item; unknown events are ignored
// but remembered as a last-resort fallback so a schema bump can't silently
// produce an empty reply.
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

  const emit = (text: string): void => {
    if (!text) return;
    if (needSeparator && emitted) out.push("\n\n");
    needSeparator = false;
    out.push(text);
    emitted = true;
  };
  const startMessage = (): void => { needSeparator = emitted; };

  const onLine = (line: string): void => {
    const evt = parseJsonLine(line);
    if (!evt) return; // "Reading prompt from stdin..." and other banner text
    const type = str(evt.type);
    const item = isObj(evt.item) ? evt.item : undefined;
    const itemType = item ? str(item.type) : undefined;
    const itemId = item ? (str(item.id) ?? "") : "";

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
    runInfo: () => ({}),
    drainActivity: () => [],
    errorCode: () => undefined,
  };
}

export function createOutputParser(kind: CliKind): OutputParser {
  switch (kind) {
    case "claude-cli": return createClaudeStreamJsonParser();
    case "codex-cli": return createCodexJsonParser();
    case "gemini-cli": return createPlainTextParser();
  }
}
