import type { LLMProvider, LLMRequest, StopInfo, UsageInfo } from "./provider-interface";
import { isDesktop } from "./platform";

// CLI providers: run a locally installed agent CLI (Claude Code, Codex, Gemini
// CLI) as a child process and stream its reply. Trust boundary, flags and
// lifecycle rules are documented in docs/api/cli-providers.md — read it before
// changing anything here, this file is security-sensitive.

declare const require: ((m: string) => unknown) | undefined;

export type CliKind = "claude-cli" | "codex-cli" | "gemini-cli";

const BINARY_NAMES: Record<CliKind, string> = {
  "claude-cli": "claude",
  "codex-cli": "codex",
  "gemini-cli": "gemini",
};

const CLI_LABELS: Record<CliKind, string> = {
  "claude-cli": "Claude Code CLI",
  "codex-cli": "Codex CLI",
  "gemini-cli": "Gemini CLI",
};

const INSTALL_HINTS: Record<CliKind, string> = {
  "claude-cli": "npm install -g @anthropic-ai/claude-code",
  "codex-cli": "npm install -g @openai/codex",
  "gemini-cli": "npm install -g @google/gemini-cli",
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

// We spawn with shell:false, so spaces, quotes, backslashes and `&` in a path
// are plain characters, not syntax. Only reject what can never be a real path
// or could smuggle a second line: NUL, CR, LF, and absurd lengths. (The Windows
// `.cmd` route through cmd.exe escapes everything; see buildWindowsShimInvocation.)
export const MAX_CLI_PATH_LENGTH = 1024;
const MODEL_NAME_RX = /^[a-zA-Z0-9._:\-/]{1,80}$/;

export function isSafeCliPath(path: string): boolean {
  if (typeof path !== "string") return false;
  if (path.length === 0) return true; // empty = use PATH default, OK
  if (path.length > MAX_CLI_PATH_LENGTH) return false;
  return !/[\0\r\n]/.test(path);
}

// Model names are passed as argv values and, on Windows, through cmd.exe. Keep
// the strict allowlist: it is what makes the cmd.exe route safe by construction.
export function isSafeModelName(model: string): boolean {
  if (typeof model !== "string") return false;
  if (model.length === 0) return true; // empty = use CLI's default
  return MODEL_NAME_RX.test(model);
}

// ---------------------------------------------------------------------------
// Node access (Obsidian desktop exposes require; mobile does not)
// ---------------------------------------------------------------------------

type Listener = (...args: unknown[]) => void;
interface EmitterLike {
  on(event: string, cb: Listener): unknown;
}
export interface SpawnedProc extends EmitterLike {
  pid?: number;
  stdout: EmitterLike | null;
  stderr: EmitterLike | null;
  stdin: (EmitterLike & { write(data: string): unknown; end(): unknown }) | null;
  kill(signal?: string): unknown;
}

export interface ChildProcessModule {
  spawn(cmd: string, args: string[], opts?: Record<string, unknown>): SpawnedProc;
}

function nodeRequire(): ((m: string) => unknown) | null {
  if (typeof require !== "undefined") return require;
  const w = (typeof window !== "undefined" ? window : {}) as { require?: (m: string) => unknown };
  return w.require ?? null;
}

// Loaded lazily, only when a CLI turn actually starts (never at module load), so
// the plugin still loads on mobile where Node built-ins do not exist. esbuild
// leaves `require("child_process")` alone (builtin modules are external).
function getChildProcess(): ChildProcessModule {
  const req = nodeRequire();
  if (!req || !isDesktop()) throw new Error("Node.js child_process is not available in this Obsidian build");
  try {
    return req("child_process") as ChildProcessModule;
  } catch {
    throw new Error("Node.js child_process is not available in this Obsidian build");
  }
}

interface FsModule {
  existsSync(p: string): boolean;
}
interface PathModule {
  join(...parts: string[]): string;
  isAbsolute(p: string): boolean;
}

// Helper for the pre-flight check: true iff `resolveBinary(name)` returned an
// actually-existing file. We call existsSync ourselves because resolveBinary
// returns the input unchanged when it can't find anything, which we can't
// distinguish from "found exactly the bare name in cwd".
export function binaryExistsOnPath(name: string): boolean {
  const req = nodeRequire();
  if (!req) return true; // can't verify — assume yes, let spawn try
  let fs: FsModule;
  try { fs = req("fs") as FsModule; } catch { return true; }
  const resolved = resolveBinary(name);
  // Bare name resolved unchanged → not found.
  if (resolved === name && !name.includes("/") && !name.includes("\\")) return false;
  try { return fs.existsSync(resolved); } catch { return false; }
}

// Resolve an executable by walking PATH × PATHEXT (Windows) ourselves. This
// replaces `shell: true`, which would otherwise re-interpret arguments via
// cmd.exe and open us up to command injection through cliPath / --model values.
export function resolveBinary(binary: string): string {
  const req = nodeRequire();
  if (!req) return binary;

  let fs: FsModule;
  let path: PathModule;
  try {
    fs = req("fs") as FsModule;
    path = req("path") as PathModule;
  } catch {
    return binary;
  }

  if (path.isAbsolute(binary) || binary.includes("/") || binary.includes("\\")) {
    if (fs.existsSync(binary)) return binary;
    if (typeof process !== "undefined" && process.platform === "win32") {
      const exts = (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";");
      for (const ext of exts) {
        const candidate = binary + ext;
        if (fs.existsSync(candidate)) return candidate;
      }
    }
    return binary;
  }

  if (typeof process === "undefined") return binary;
  const pathSep = process.platform === "win32" ? ";" : ":";
  const dirs = (process.env.PATH ?? process.env.Path ?? "").split(pathSep).filter(Boolean);
  const exts = process.platform === "win32"
    ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")
    : [""];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, binary + ext);
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // permission errors on individual dirs — keep walking
      }
    }
  }
  return binary; // not found — let spawn surface the ENOENT
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

// A line in a message body (or a note quoted in the system prompt) that starts
// with "Human:" / "Assistant:" would read as a new turn in the flattened
// transcript. Prefix such lines with a backslash so they stay quoted text.
const ROLE_LINE_RX = /^([ \t]*)(human|assistant)([ \t]*):/gim;
const SYSTEM_TAG_RX = /<(\/?)(system)>/gi;

export function neutraliseTranscriptMarkers(text: string): string {
  return text
    .replace(ROLE_LINE_RX, "$1\\$2$3:")
    .replace(SYSTEM_TAG_RX, "<\\$1$2>");
}

// Each CLI accepts a single prompt. We flatten system + history + current
// message, then end with an "Assistant:" cue so the CLI answers the last turn.
export function buildPrompt(req: LLMRequest): string {
  const parts: string[] = [];
  if (req.systemPrompt) {
    parts.push(`<system>\n${neutraliseTranscriptMarkers(req.systemPrompt)}\n</system>`);
  }
  const turns = req.messages && req.messages.length > 0
    ? req.messages
    : req.userMessage
      ? [{ role: "user" as const, content: req.userMessage }]
      : [];
  for (const m of turns) {
    const tag = m.role === "user" ? "Human" : "Assistant";
    parts.push(`\n\n${tag}: ${neutraliseTranscriptMarkers(m.content ?? "")}`);
  }
  if (turns.length > 0 && turns[turns.length - 1].role === "user") {
    parts.push("\n\nAssistant:");
  }
  return parts.join("");
}

// ---------------------------------------------------------------------------
// Arguments (permission flags) — see docs/api/cli-providers.md
// ---------------------------------------------------------------------------

// Claude Code tools that change files, run commands, or reach the network.
// Reads (Read/Grep/Glob/LS) stay available: cwd is the vault.
const CLAUDE_WRITE_TOOLS = ["Edit", "MultiEdit", "Write", "NotebookEdit"];
const CLAUDE_ALWAYS_DENIED = ["Bash", "WebFetch", "WebSearch"];

export function claudeDeniedTools(allowWrites: boolean): string[] {
  return allowWrites ? [...CLAUDE_ALWAYS_DENIED] : [...CLAUDE_ALWAYS_DENIED, ...CLAUDE_WRITE_TOOLS];
}

export function buildArgs(kind: CliKind, model: string, allowWrites = false): string[] {
  switch (kind) {
    case "claude-cli":
      // Print mode, prompt on stdin. stream-json needs --verbose in print mode;
      // partial messages give token-level deltas. Permission mode is set
      // explicitly so a user's `defaultMode: bypassPermissions` can't apply,
      // deny rules win over any allow rule, no MCP servers are loaded, and only
      // user-level settings are read (a vault-planted .claude/settings.json can
      // carry hooks, allow rules or an apiKeyHelper command).
      return [
        "-p",
        "--output-format", "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--permission-mode", allowWrites ? "acceptEdits" : "default",
        "--disallowedTools", claudeDeniedTools(allowWrites).join(","),
        "--strict-mcp-config",
        "--setting-sources", "user",
        ...(model ? ["--model", model] : []),
      ];
    case "codex-cli":
      // exec mode, JSONL events, prompt on stdin. Vaults usually aren't git
      // repos. read-only sandbox by default; workspace-write (cwd = vault, no
      // network) only when the user allowed agent writes.
      return [
        "exec",
        "--skip-git-repo-check",
        "--json",
        "--sandbox", allowWrites ? "workspace-write" : "read-only",
        ...(model ? ["--model", model] : []),
      ];
    case "gemini-cli":
      // -p with no value: prompt comes from stdin. An explicit approval mode
      // overrides any yolo default; non-interactive "default" keeps shell and
      // edit tools out, "auto_edit" re-admits edits only.
      return [
        "-p",
        "--approval-mode", allowWrites ? "auto_edit" : "default",
        ...(model ? ["--model", model] : []),
      ];
  }
}

// ---------------------------------------------------------------------------
// Child environment
// ---------------------------------------------------------------------------

const BASE_ENV_NAMES = new Set([
  // POSIX basics
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TMP", "TEMP", "TERM",
  "LANG", "LANGUAGE", "TZ",
  // Proxies and TLS trust (corporate networks)
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY",
  "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
  // Node version managers whose shims need their home dir
  "NVM_DIR", "NVM_BIN", "VOLTA_HOME", "ASDF_DIR", "ASDF_DATA_DIR",
  // Windows basics
  "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT", "USERPROFILE",
  "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH", "PROGRAMDATA",
  "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "COMMONPROGRAMFILES",
  "COMMONPROGRAMFILES(X86)", "ALLUSERSPROFILE", "PUBLIC", "OS",
  "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "USERNAME", "USERDOMAIN",
  "COMPUTERNAME",
]);
const BASE_ENV_PREFIXES = ["LC_", "XDG_"];

interface CliEnvRule {
  names: string[];
  prefixes: string[];
}

// Each CLI keeps only its own auth/config variables. Other providers' keys,
// tokens and NODE_OPTIONS are dropped.
function cliEnvRule(kind: CliKind, env: Record<string, string | undefined>): CliEnvRule {
  const has = (n: string): boolean => Object.keys(env).some((k) => k.toUpperCase() === n && !!env[k]);
  switch (kind) {
    case "claude-cli": {
      const names = ["CLAUDE_CONFIG_DIR"];
      const prefixes = ["ANTHROPIC_", "CLAUDE_CODE_"];
      if (has("CLAUDE_CODE_USE_BEDROCK")) prefixes.push("AWS_");
      if (has("CLAUDE_CODE_USE_VERTEX")) {
        names.push("CLOUD_ML_REGION", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_PROJECT");
        prefixes.push("VERTEX_REGION_");
      }
      return { names, prefixes };
    }
    case "codex-cli":
      return { names: [], prefixes: ["OPENAI_", "CODEX_"] };
    case "gemini-cli":
      return {
        names: ["GOOGLE_API_KEY", "GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION", "GOOGLE_APPLICATION_CREDENTIALS"],
        prefixes: ["GEMINI_", "GOOGLE_GENAI_"],
      };
  }
}

export interface ChildEnvOptions {
  platform?: string;
  binaryDir?: string; // prepended to PATH so `#!/usr/bin/env node` shims find node
  maxOutputTokens?: number;
}

export function buildChildEnv(
  kind: CliKind,
  source: Record<string, string | undefined>,
  opts: ChildEnvOptions = {}
): Record<string, string> {
  const rule = cliEnvRule(kind, source);
  const names = new Set<string>([...BASE_ENV_NAMES, ...rule.names]);
  const prefixes = [...BASE_ENV_PREFIXES, ...rule.prefixes];
  const out: Record<string, string> = {};
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (typeof value !== "string") continue;
    const upper = key.toUpperCase();
    if (names.has(upper) || prefixes.some((p) => upper.startsWith(p))) out[key] = value;
  }

  if (opts.binaryDir) {
    const sep = opts.platform === "win32" ? ";" : ":";
    const pathKey = Object.keys(out).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
    const current = out[pathKey] ?? "";
    const parts = current.split(sep).filter(Boolean);
    if (!parts.includes(opts.binaryDir)) out[pathKey] = [opts.binaryDir, ...parts].join(sep);
  }

  out.NO_COLOR = "1"; // plain-text output without ANSI colour codes
  if (kind === "claude-cli" && opts.maxOutputTokens && Number.isInteger(opts.maxOutputTokens) && opts.maxOutputTokens > 0) {
    out.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(opts.maxOutputTokens);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Windows .cmd / .bat shims
// ---------------------------------------------------------------------------

// Node refuses to spawn .cmd/.bat without a shell (CVE-2024-27980), and npm
// installs every global CLI as a .cmd shim. We run the shim through
// `cmd.exe /d /s /c "<line>"` with verbatim arguments and escape each piece
// with the same algorithm cross-spawn uses (https://qntm.org/cmd).
const CMD_META_RX = /([()\][%!^"`<>&|;, *?])/g;

export function escapeCmdArgument(arg: string, doubleEscape = false): string {
  let a = String(arg);
  // Backslashes before a quote are doubled and the quote is escaped (argv rules).
  a = a.replace(/(?=(\\+?)?)\1"/g, "$1$1\\\"");
  // Trailing backslashes are doubled so they don't escape the closing quote.
  a = a.replace(/(?=(\\+?)?)\1$/, "$1$1");
  a = `"${a}"`;
  // Caret-escape cmd.exe metacharacters (including the quotes we just added).
  a = a.replace(CMD_META_RX, "^$1");
  if (doubleEscape) a = a.replace(CMD_META_RX, "^$1");
  return a;
}

export function escapeCmdCommand(command: string): string {
  return command.replace(CMD_META_RX, "^$1");
}

export function isWindowsShim(file: string): boolean {
  return /\.(cmd|bat)$/i.test(file);
}

export interface WindowsShimInvocation {
  file: string;
  args: string[];
  windowsVerbatimArguments: true;
}

export function buildWindowsShimInvocation(shimPath: string, args: string[], comspec = "cmd.exe"): WindowsShimInvocation {
  // `"` can't occur in a Windows file name, and `%` would be expanded by cmd
  // even when escaped in some positions; refuse both instead of guessing.
  if (/["%\0\r\n]/.test(shimPath)) {
    throw new Error("CLI path contains a character that cannot be passed safely to cmd.exe (\" or %).");
  }
  const command = shimPath.replace(/\//g, "\\");
  // Shims under node_modules\.bin re-expand %* through a second cmd parse.
  const doubleEscape = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(command);
  const line = [escapeCmdCommand(command), ...args.map((a) => escapeCmdArgument(a, doubleEscape))].join(" ");
  return { file: comspec, args: ["/d", "/s", "/c", `"${line}"`], windowsVerbatimArguments: true };
}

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
  };
}

export function createOutputParser(kind: CliKind): OutputParser {
  switch (kind) {
    case "claude-cli": return createClaudeStreamJsonParser();
    case "codex-cli": return createCodexJsonParser();
    case "gemini-cli": return createPlainTextParser();
  }
}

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

const UNKNOWN_OPTION_RX = /unknown option|unrecognized option|unknown argument|unexpected argument|invalid value for/i;

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export interface CliProviderOptions {
  /** Kill the CLI when it prints nothing (stdout or stderr) for this long. */
  idleTimeoutMs?: number;
  /** Hard cap on one run. */
  totalTimeoutMs?: number;
  /** Time between SIGTERM and SIGKILL. */
  killGraceMs?: number;
  // Injection points (tests; defaults use Node/Electron).
  childProcess?: ChildProcessModule;
  platform?: string;
  env?: Record<string, string | undefined>;
  resolveBinary?: (name: string) => string;
  binaryExists?: (resolved: string, requested: string) => boolean;
  processKill?: (pid: number, signal: string) => void;
}

export const DEFAULT_IDLE_TIMEOUT_MS = 180_000;
export const DEFAULT_TOTAL_TIMEOUT_MS = 900_000;
export const DEFAULT_KILL_GRACE_MS = 3_000;

/** Thrown for CLI failures. Same `{ status, body }` shape the HTTP providers expose; message mirrors body. */
class ProviderError extends Error {
  readonly status = 0;
  readonly body: string;
  constructor(body: string) {
    super(body);
    this.name = "ProviderError";
    this.body = body;
  }
}

function abortError(): Error {
  const e = new Error("The operation was aborted.");
  e.name = "AbortError";
  return e;
}

function dirOf(file: string): string | undefined {
  const i = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return i > 0 ? file.slice(0, i) : undefined;
}

export class CliProvider implements LLMProvider {
  constructor(
    private kind: CliKind,
    private model: string,
    private cliPath: string,
    private cwd?: string,
    private allowWrites: boolean = false,
    private options: CliProviderOptions = {}
  ) {}

  async *stream(request: LLMRequest): AsyncGenerator<string, void, unknown> {
    const label = CLI_LABELS[this.kind];
    const signal = request.signal;
    let stopReported = false;
    const reportStop = (info: StopInfo): void => {
      if (stopReported) return;
      stopReported = true;
      try { request.onStop?.(info); } catch { /* caller bug — never break the stream */ }
    };
    const fail = (body: string): ProviderError => {
      reportStop({ reason: "error", message: body });
      return new ProviderError(body);
    };

    if (signal?.aborted) {
      reportStop({ reason: "aborted" });
      throw abortError();
    }

    let cp: ChildProcessModule;
    try {
      cp = this.options.childProcess ?? getChildProcess();
    } catch (err: unknown) {
      throw fail((err as Error).message);
    }

    if (!isSafeCliPath(this.cliPath)) {
      throw fail(`Invalid CLI path — it must be a single line under ${MAX_CLI_PATH_LENGTH} characters. Configure in Settings → ogstack.`);
    }
    if (!isSafeModelName(this.model)) {
      throw fail(`Unsafe model name "${this.model}" — allowed: letters, digits, ._:-/`);
    }

    const platform = this.options.platform ?? (typeof process !== "undefined" ? process.platform : "");
    const resolve = this.options.resolveBinary ?? resolveBinary;
    const exists = this.options.binaryExists ?? ((resolved: string) => binaryExistsOnPath(resolved));

    const requestedName = this.cliPath || BINARY_NAMES[this.kind];
    const binary = resolve(requestedName);
    const isBareName = !requestedName.includes("/") && !requestedName.includes("\\");
    const looksUnresolved = isBareName && binary === requestedName;
    if (looksUnresolved && !exists(binary, requestedName)) {
      throw fail(
        `Could not find "${requestedName}" on PATH. ` +
        `\n\n• Install: run \`${INSTALL_HINTS[this.kind]}\` (or the CLI's own installer) in your terminal.` +
        `\n• Verify: \`${requestedName} --version\` should work in a fresh terminal.` +
        `\n• Already installed? Quit and reopen Obsidian — GUI apps cache PATH at launch on Windows/macOS, so a newly-installed CLI isn't visible until you restart.` +
        `\n• Custom location: set the absolute path in Settings → ogstack → CLI binary path.`
      );
    }

    const cliArgs = buildArgs(this.kind, this.model, this.allowWrites);
    const prompt = buildPrompt(request);

    const isWin = platform === "win32";
    let file = binary;
    let args = cliArgs;
    const spawnOpts: Record<string, unknown> = {
      // shell:false (explicit): argv goes straight to the OS, no shell parsing.
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      // POSIX: own process group, so a kill reaches tools the CLI started.
      detached: !isWin,
      env: buildChildEnv(this.kind, this.options.env ?? (typeof process !== "undefined" ? process.env : {}), {
        platform,
        binaryDir: binary === requestedName && isBareName ? undefined : dirOf(binary),
        maxOutputTokens: request.maxOutputTokens,
      }),
    };
    // cwd is the vault root so the CLI sees the user's notes, not the
    // Obsidian app install directory it would inherit from our process.
    if (this.cwd) spawnOpts.cwd = this.cwd;

    if (isWin && isWindowsShim(binary)) {
      try {
        const srcEnv = this.options.env ?? (typeof process !== "undefined" ? process.env : {});
        const comspecKey = Object.keys(srcEnv).find((k) => k.toUpperCase() === "COMSPEC");
        const comspec = comspecKey ? srcEnv[comspecKey] : undefined;
        const inv = buildWindowsShimInvocation(binary, cliArgs, comspec || "cmd.exe");
        file = inv.file;
        args = inv.args;
        spawnOpts.windowsVerbatimArguments = true;
      } catch (err: unknown) {
        throw fail((err as Error).message);
      }
    }

    let proc: SpawnedProc;
    try {
      proc = cp.spawn(file, args, spawnOpts);
    } catch (err: unknown) {
      throw fail(`Failed to start ${label}: ${(err as Error).message}. Run \`${requestedName} --version\` in your terminal to verify the CLI is installed.`);
    }

    const parser = createOutputParser(this.kind);
    const queue: string[] = [];
    let done = false;
    let closed = false;
    let aborted = false;
    let timedOut: string | null = null;
    let spawnError: string | null = null;
    let exitCode: number | null = null;
    let exitSignal = null as string | null;
    let stderr = "";
    let resolver: (() => void) | null = null;
    const wake = (): void => { const r = resolver; resolver = null; r?.(); };

    const processKill = this.options.processKill
      ?? ((pid: number, sig: string) => { (process as unknown as { kill(p: number, s: string): void }).kill(pid, sig); });

    const killTree = (sig: "SIGTERM" | "SIGKILL"): void => {
      const pid = proc.pid;
      if (isWin && typeof pid === "number") {
        // taskkill /T walks the tree (cmd.exe → node → tools); /F forces it.
        try {
          const k = cp.spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { shell: false, windowsHide: true, stdio: "ignore" });
          k.on("error", () => { try { proc.kill(); } catch { /* gone */ } });
        } catch {
          try { proc.kill(); } catch { /* gone */ }
        }
        return;
      }
      if (typeof pid === "number") {
        try { processKill(-pid, sig); return; } catch { /* no group: fall through */ }
      }
      try { proc.kill(sig); } catch { /* already gone */ }
    };

    let graceTimer: number | null = null;
    let terminating = false;
    const terminate = (): void => {
      if (closed || terminating) return;
      terminating = true;
      killTree("SIGTERM");
      graceTimer = window.setTimeout(() => { if (!closed) killTree("SIGKILL"); }, this.options.killGraceMs ?? DEFAULT_KILL_GRACE_MS);
    };

    const idleMs = this.options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    const totalMs = this.options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
    let idleTimer: number | null = null;
    const onTimeout = (msg: string): void => {
      if (done) return;
      timedOut = msg;
      terminate();
      done = true;
      wake();
    };
    const resetIdle = (): void => {
      if (idleTimer) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => onTimeout(`${label} produced no output for ${Math.round(idleMs / 1000)}s and was stopped.`), idleMs);
    };
    const totalTimer = window.setTimeout(() => onTimeout(`${label} ran longer than ${Math.round(totalMs / 1000)}s and was stopped.`), totalMs);
    resetIdle();

    const onAbort = (): void => {
      if (done && closed) return;
      aborted = true;
      terminate();
      done = true;
      wake();
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    proc.stdout?.on("data", (chunk: unknown) => {
      resetIdle();
      for (const t of parser.push(String(chunk))) queue.push(t);
      wake();
    });
    proc.stdout?.on("error", () => { /* surfaced via close/exit code */ });
    proc.stderr?.on("data", (chunk: unknown) => {
      resetIdle();
      stderr += String(chunk);
      if (stderr.length > 16_384) stderr = stderr.slice(stderr.length - 8_192);
    });
    proc.stderr?.on("error", () => { /* ignore */ });
    // EPIPE when the CLI exits before reading the prompt (e.g. not logged in).
    // Without a listener this would be an uncaught exception; the exit code and
    // stderr explain what happened.
    proc.stdin?.on("error", () => { /* ignore */ });

    proc.on("error", (err: unknown) => {
      spawnError = (err as Error)?.message ?? String(err);
      done = true;
      wake();
    });
    // `close` fires after stdout/stderr are drained — `exit` can fire before.
    proc.on("close", (code: unknown, sig: unknown) => {
      closed = true;
      if (graceTimer) window.clearTimeout(graceTimer);
      exitCode = typeof code === "number" ? code : null;
      exitSignal = typeof sig === "string" ? sig : null;
      for (const t of parser.flush()) queue.push(t);
      done = true;
      wake();
    });

    try {
      proc.stdin?.write(prompt);
      proc.stdin?.end();
    } catch {
      // Synchronous write failure: the process is already gone; close reports it.
    }

    let yieldedAnything = false;
    let finishedNormally = false;
    try {
      while (true) {
        if (aborted) break;
        if (queue.length > 0) {
          const next = queue.shift() as string;
          if (next.length === 0) continue;
          yieldedAnything = true;
          yield next;
          continue;
        }
        if (done) break;
        await new Promise<void>((r) => { resolver = r; });
      }

      if (aborted) {
        reportStop({ reason: "aborted" });
        throw abortError();
      }

      const tail = stderrTail(stderr);
      const withTail = (msg: string): string => (tail ? `${msg}\n\n${tail}` : msg);

      if (timedOut) throw fail(withTail(timedOut));
      if (spawnError) {
        throw fail(`Failed to start ${label}: ${redactSecrets(spawnError)}. Run \`${requestedName} --version\` in your terminal to verify the CLI is installed.`);
      }
      if (exitSignal || (exitCode !== null && exitCode !== 0)) {
        const how = exitSignal ? `was stopped by ${exitSignal}` : `exited with code ${exitCode}`;
        let msg = `${label} ${how}${yieldedAnything ? " before finishing its reply" : ""}.`;
        const inBand = parser.fatalError();
        if (inBand) msg += ` ${redactSecrets(inBand)}`;
        if (UNKNOWN_OPTION_RX.test(stderr)) {
          msg += ` It may be too old for the safety flags ogstack passes — update it and try again.`;
        }
        throw fail(withTail(msg));
      }
      const inBand = parser.fatalError();
      if (inBand) throw fail(withTail(`${label} reported an error: ${redactSecrets(inBand)}`));
      if (!yieldedAnything) {
        const diag = parser.diagnostics().slice(-3).map(redactSecrets).join("\n");
        throw fail(withTail(`${label} finished without a reply.${diag ? `\n\n${diag}` : ""}`));
      }

      const usage = parser.usage();
      if (usage) { try { request.onUsage?.(usage); } catch { /* ignore */ } }
      reportStop({ reason: parser.stopReason() ?? "complete" });
      finishedNormally = true;
    } finally {
      if (idleTimer) window.clearTimeout(idleTimer);
      window.clearTimeout(totalTimer);
      signal?.removeEventListener("abort", onAbort);
      // Consumer stopped early, error, abort or timeout: make sure it dies.
      if (!closed) terminate();
      if (!finishedNormally && !stopReported) reportStop({ reason: "aborted" });
    }
  }
}
