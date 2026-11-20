import { getCliPath, parseCliEnv } from "../../credentials";
import type { GStackSettings } from "../../settings";
import {
  BINARY_NAMES,
  CLI_LABELS,
  INSTALL_HINTS,
  captureCliCommand,
  detectGeminiStructuredOutput,
  findCliBinary,
  getChildProcess,
  isPathForOtherCli,
  isSafeCliPath,
  GEMINI_PROBE_TIMEOUT_MS,
  peekGeminiStructuredOutput,
  type CaptureResult,
  type ChildProcessModule,
  type CliBinarySource,
  type DiscoveryDeps,
  type FoundCli,
} from "./binary";
import { buildChildEnv } from "./env";
import type { CliBilling, CliKind } from "./types";

// Free pre-flight check for one CLI (A6): is it installed, which version, is it
// signed in, and who pays. Uses only commands that cost no quota (`--version`,
// `claude auth status`, `codex login status`), never a shell, with the same
// scrubbed environment a real run gets. AGENT SEE: docs/api/cli-providers.md.
// Privacy: `claude auth status` also prints the account email and organisation.
// This module reads four named fields from it and nothing else; the raw output
// is never kept, shown or logged.

export interface CliStatus {
  installed: boolean;
  /** Resolved binary, or "" when not found. */
  path: string;
  source: CliBinarySource | null;
  version?: string;
  /** True / false when the CLI says so, null when it can't be checked without a message. */
  signedIn: boolean | null;
  billing: CliBilling;
  /** One plain sentence about the sign-in state (never account details). */
  detail: string;
  /** What to do next, when something is wrong. */
  fix?: string;
  /**
   * Gemini CLI only: true when its `--help` lists `--output-format stream-json`
   * (so replies carry tool activity and usage), false when it stays plain
   * text. Absent for other CLIs and when the probe could not run.
   */
  structuredOutput?: boolean;
}

export interface CliStatusOptions {
  childProcess?: ChildProcessModule;
  platform?: string;
  env?: Record<string, string | undefined>;
  discovery?: DiscoveryDeps;
  /** Limit per command (default 10 s). */
  timeoutMs?: number;
}

export const CLI_STATUS_TIMEOUT_MS = 10_000;
const STATUS_TTL_MS = 5 * 60_000;

const SIGN_IN_FIX: Record<CliKind, string> = {
  "claude-cli": "Run `claude auth login` in a terminal, then click Check.",
  "codex-cli": "Run `codex login` in a terminal, then click Check.",
  "gemini-cli": "Run `gemini` once in a terminal and sign in, then send a test message.",
};

function dirOf(file: string): string | undefined {
  const i = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return i > 0 ? file.slice(0, i) : undefined;
}

function notFoundFix(kind: CliKind, platform: string): string {
  const base = `Install it with \`${INSTALL_HINTS[kind]}\` (or the CLI's own installer), then click Check.`;
  if (platform === "darwin") {
    return `${base} Already installed? Obsidian started from the Dock doesn't see your terminal's PATH: click Detect, or paste the full path (run \`which ${BINARY_NAMES[kind]}\` in Terminal).`;
  }
  if (platform === "win32") {
    return `${base} Already installed? Restart Obsidian, or paste the full path (run \`where ${BINARY_NAMES[kind]}\` in a terminal).`;
  }
  return `${base} Already installed? Restart Obsidian, or paste the full path (run \`which ${BINARY_NAMES[kind]}\` in a terminal).`;
}

function notInstalled(kind: CliKind, platform: string, detail: string, fix?: string): CliStatus {
  return { installed: false, path: "", source: null, signedIn: null, billing: "unknown", detail, fix: fix ?? notFoundFix(kind, platform) };
}

// First version-looking token of `--version` output, else the first line (short).
function parseVersion(stdout: string): string | undefined {
  const line = stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  if (!line) return undefined;
  const m = /\d+\.\d+(?:\.\d+)?(?:[-+.][0-9A-Za-z.]+)?/.exec(line);
  return (m ? m[0] : line).slice(0, 60);
}

// ---------------------------------------------------------------------------
// Claude Code: `claude auth status`
// ---------------------------------------------------------------------------

interface ClaudeAuth {
  loggedIn?: boolean;
  authMethod?: string;
  apiKeySource?: string;
  subscriptionType?: string;
}

/**
 * Read only `loggedIn`, `authMethod`, `apiKeySource` and `subscriptionType`
 * from the JSON `claude auth status` prints. Everything else (email,
 * organisation) is dropped here and never reaches a variable.
 */
export function parseClaudeAuthStatus(text: string): ClaudeAuth | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let raw: unknown;
  try { raw = JSON.parse(text.slice(start, end + 1)); } catch { return null; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out: ClaudeAuth = {};
  if (typeof o.loggedIn === "boolean") out.loggedIn = o.loggedIn;
  if (typeof o.authMethod === "string") out.authMethod = o.authMethod.slice(0, 40);
  if (typeof o.apiKeySource === "string" && /^[A-Za-z0-9_]{1,64}$/.test(o.apiKeySource)) out.apiKeySource = o.apiKeySource;
  if (typeof o.subscriptionType === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(o.subscriptionType)) out.subscriptionType = o.subscriptionType;
  return out;
}

function claudeAuthStatus(auth: ClaudeAuth): Pick<CliStatus, "signedIn" | "billing" | "detail" | "fix"> {
  const method = auth.authMethod ?? "";
  if (auth.loggedIn === false || method === "none") {
    return { signedIn: false, billing: "none", detail: "Not signed in.", fix: SIGN_IN_FIX["claude-cli"] };
  }
  switch (method) {
    case "claude.ai":
    case "oauth_token": {
      const plan = auth.subscriptionType ? ` (${auth.subscriptionType})` : "";
      return { signedIn: true, billing: "subscription", detail: `Signed in with your Claude account${plan}. Usage counts against that account's plan limits.` };
    }
    case "api_key": {
      const src = auth.apiKeySource && auth.apiKeySource !== "none" ? ` from ${auth.apiKeySource}` : "";
      return {
        signedIn: true,
        billing: "api-key",
        detail: `Using an API key${src}. Usage is billed to that API account, not a subscription.`,
        fix: "To use your Claude account instead, keep \"Use the CLI's own login only\" on, remove the key from the environment, and run `claude auth login`.",
      };
    }
    case "api_key_helper":
      return { signedIn: true, billing: "helper", detail: "Using an API key helper command from your Claude Code settings. Usage is billed to that key." };
    case "third_party":
      return { signedIn: true, billing: "cloud", detail: "Using a cloud provider (Bedrock, Vertex or similar). Usage is billed there." };
    default:
      return { signedIn: auth.loggedIn === true ? true : null, billing: "unknown", detail: auth.loggedIn === true ? "Signed in (the billing method wasn't reported)." : "Sign-in state wasn't reported. Send a test message to check." };
  }
}

// ---------------------------------------------------------------------------
// Codex: `codex login status`
// ---------------------------------------------------------------------------

// `codex exec` bills CODEX_API_KEY when it is in the environment, even though
// `codex login status` still says "Logged in using ChatGPT" (live, Codex
// 0.169). OPENAI_API_KEY is ignored by `codex exec`.
const CODEX_BILLING_KEY = "CODEX_API_KEY";

function hasEnvKey(env: Record<string, string>, name: string): boolean {
  return Object.keys(env).some((k) => k.toUpperCase() === name && !!env[k]);
}

function codexKeyInEnvStatus(): Pick<CliStatus, "signedIn" | "billing" | "detail" | "fix"> {
  return {
    signedIn: true,
    billing: "api-key",
    detail: `${CODEX_BILLING_KEY} is set, so Codex bills that OpenAI API key instead of your ChatGPT plan (even if your ChatGPT login also works).`,
    fix: `Turn on "Use the CLI's own login only" in Settings → ogstack, or remove ${CODEX_BILLING_KEY} from Obsidian's environment and from this CLI's extra variables.`,
  };
}

// Never echoes the output: `codex login status` can print a masked API key.
function codexLoginStatus(r: CaptureResult): Pick<CliStatus, "signedIn" | "billing" | "detail" | "fix"> {
  const text = `${r.stdout}\n${r.stderr}`.toLowerCase();
  const notIn = /not logged in|not signed in|no credentials/.test(text);
  if (r.code !== 0 || notIn) {
    return { signedIn: false, billing: "none", detail: "Not signed in.", fix: SIGN_IN_FIX["codex-cli"] };
  }
  if (/api key/.test(text)) {
    return {
      signedIn: true,
      billing: "api-key",
      detail: "Using an API key. Usage is billed to that OpenAI API account, not a ChatGPT plan.",
      fix: "To use your ChatGPT plan instead, run `codex login` in a terminal and choose ChatGPT.",
    };
  }
  if (/chatgpt/.test(text)) {
    return { signedIn: true, billing: "subscription", detail: "Signed in with your ChatGPT account. Usage counts against that account's plan limits." };
  }
  return { signedIn: true, billing: "unknown", detail: "Signed in (the billing method wasn't reported)." };
}

// ---------------------------------------------------------------------------
// Running the free commands
// ---------------------------------------------------------------------------

/** The scrubbed environment a real run of this CLI would get (login-only stripping and the user's extra variables applied). */
function statusEnv(kind: CliKind, settings: GStackSettings, binary: string, opts: CliStatusOptions): Record<string, string> {
  const platform = opts.platform ?? (typeof process !== "undefined" ? process.platform : "");
  const src = opts.env ?? (typeof process !== "undefined" ? process.env : {});
  return buildChildEnv(kind, src, {
    platform,
    binaryDir: dirOf(binary),
    loginOnly: settings.cliLoginOnly !== false,
    extraEnv: parseCliEnv(settings.cliEnv?.[kind] ?? ""),
  });
}

async function runFree(
  cp: ChildProcessModule,
  kind: CliKind,
  settings: GStackSettings,
  binary: string,
  args: string[],
  opts: CliStatusOptions
): Promise<CaptureResult> {
  const platform = opts.platform ?? (typeof process !== "undefined" ? process.platform : "");
  const src = opts.env ?? (typeof process !== "undefined" ? process.env : {});
  const comspecKey = Object.keys(src).find((k) => k.toUpperCase() === "COMSPEC");
  return captureCliCommand(cp, binary, args, {
    env: statusEnv(kind, settings, binary, opts),
    timeoutMs: opts.timeoutMs ?? CLI_STATUS_TIMEOUT_MS,
    platform,
    comspec: comspecKey ? src[comspecKey] : undefined,
  });
}

function shortReason(r: CaptureResult, seconds: number): string {
  if (r.timedOut) return `it didn't answer within ${seconds} seconds`;
  if (r.error) return r.error.replace(/\s+/g, " ").slice(0, 120);
  return `it exited with code ${r.code ?? "unknown"}`;
}

/**
 * Free status check for one CLI. Never throws; never sends a message to the
 * model. Commands: `--version`, plus `claude auth status` or `codex login
 * status`. Gemini CLI has no free sign-in check, so `signedIn` stays null; its
 * `--help` is read once (cached per binary) to see whether it can print
 * structured output. A CODEX_API_KEY in the child environment makes Codex
 * report API-key billing whatever `codex login status` says.
 */
export async function getCliStatus(kind: CliKind, settings: GStackSettings, opts: CliStatusOptions = {}): Promise<CliStatus> {
  const platform = opts.platform ?? (typeof process !== "undefined" ? process.platform : "");
  const label = CLI_LABELS[kind];
  const configured = getCliPath(settings, kind).trim();

  if (configured && !isSafeCliPath(configured)) {
    return notInstalled(kind, platform, "The saved path isn't valid (it must be a single line).", "Clear the path field or paste the full path to the program.");
  }
  if (configured && isPathForOtherCli(kind, configured)) {
    return notInstalled(kind, platform, `That path looks like a different CLI, not ${label}.`, "Paste the path to the right program, or clear the field.");
  }

  let cp: ChildProcessModule;
  try {
    cp = opts.childProcess ?? getChildProcess();
  } catch {
    return notInstalled(kind, platform, "CLI providers need Obsidian Desktop.", "Pick an API provider or Ollama on mobile.");
  }

  const found: FoundCli | null = findCliBinary(kind, configured, { platform, env: opts.env, ...opts.discovery });
  if (!found) {
    return notInstalled(
      kind,
      platform,
      configured ? `Nothing was found at the saved path.` : `${label} wasn't found on this computer.`,
      configured ? "Fix the path, or clear it and click Detect." : undefined
    );
  }

  const seconds = Math.round((opts.timeoutMs ?? CLI_STATUS_TIMEOUT_MS) / 1000);
  const ver = await runFree(cp, kind, settings, found.path, ["--version"], opts);
  if (ver.code !== 0) {
    const nodeMissing = /node(js)?: (command )?not found|env: ['"]?node|cannot find module|no such file or directory.*node/i.test(`${ver.stderr}\n${ver.stdout}`);
    return {
      installed: true,
      path: found.path,
      source: found.source,
      signedIn: null,
      billing: "unknown",
      detail: `Found, but it didn't run: ${shortReason(ver, seconds)}.`,
      fix: nodeMissing
        ? "This install needs Node.js, which Obsidian can't see. Click Detect, or reinstall with the CLI's own installer."
        : `Run \`${BINARY_NAMES[kind]} --version\` in a terminal to see what's wrong.`,
    };
  }
  const version = parseVersion(ver.stdout) ?? parseVersion(ver.stderr);
  const base = { installed: true, path: found.path, source: found.source, ...(version ? { version } : {}) };

  if (kind === "gemini-cli") {
    // Same probe (and memory) a run uses: `gemini --help`, once per binary.
    const help = await detectGeminiStructuredOutput(found.path, () => runFree(cp, kind, settings, found.path, ["--help"], { ...opts, timeoutMs: opts.timeoutMs ?? GEMINI_PROBE_TIMEOUT_MS }));
    const probed = peekGeminiStructuredOutput(found.path);
    return {
      ...base,
      signedIn: null,
      billing: "unknown",
      detail: "Sign-in state can't be checked without sending a message. Send a test message to confirm.",
      ...(probed !== undefined ? { structuredOutput: help } : {}),
    };
  }

  if (kind === "claude-cli") {
    const r = await runFree(cp, kind, settings, found.path, ["auth", "status"], opts);
    const auth = parseClaudeAuthStatus(r.stdout) ?? parseClaudeAuthStatus(r.stderr);
    if (!auth) {
      return {
        ...base,
        signedIn: null,
        billing: "unknown",
        detail: r.timedOut
          ? "Checking the sign-in state timed out. Send a test message to confirm."
          : "This version can't report its sign-in state. Update Claude Code, or send a test message to confirm.",
      };
    }
    return { ...base, ...claudeAuthStatus(auth) };
  }

  // CODEX_API_KEY wins over the ChatGPT login: no need to ask the CLI.
  if (hasEnvKey(statusEnv(kind, settings, found.path, opts), CODEX_BILLING_KEY)) {
    return { ...base, ...codexKeyInEnvStatus() };
  }
  const r = await runFree(cp, kind, settings, found.path, ["login", "status"], opts);
  if (r.timedOut || (r.code === null && r.error)) {
    return { ...base, signedIn: null, billing: "unknown", detail: "Checking the sign-in state didn't finish. Send a test message to confirm." };
  }
  return { ...base, ...codexLoginStatus(r) };
}

// ---------------------------------------------------------------------------
// Cache for UI that polls (first-run checklist, settings cards)
// ---------------------------------------------------------------------------

interface CacheEntry {
  at: number;
  key: string;
  status: CliStatus;
}
const cache = new Map<CliKind, CacheEntry>();
const inflight = new Map<CliKind, { key: string; promise: Promise<CliStatus> }>();

// What a status depends on besides the machine: the saved path, the login-only
// switch and the extra variables (CODEX_API_KEY there changes the billing).
function cacheKey(kind: CliKind, settings: GStackSettings): string {
  return `${getCliPath(settings, kind).trim()}|${settings.cliLoginOnly !== false ? 1 : 0}|${settings.cliEnv?.[kind] ?? ""}`;
}

/** The last status for a CLI if it is recent and was taken with the same settings, else null. Never runs anything. */
export function peekCliStatus(kind: CliKind, settings?: GStackSettings): CliStatus | null {
  const hit = cache.get(kind);
  if (!hit || Date.now() - hit.at > STATUS_TTL_MS) return null;
  if (settings && hit.key !== cacheKey(kind, settings)) return null;
  return hit.status;
}

/**
 * `getCliStatus` with a short-lived cache and one run at a time per CLI.
 * `force` skips the cache (the Check button). Never throws.
 */
export function getCliStatusCached(
  kind: CliKind,
  settings: GStackSettings,
  opts: CliStatusOptions & { force?: boolean } = {}
): Promise<CliStatus> {
  const key = cacheKey(kind, settings);
  if (!opts.force) {
    const hit = peekCliStatus(kind, settings);
    if (hit) return Promise.resolve(hit);
    const running = inflight.get(kind);
    if (running && running.key === key) return running.promise;
  }
  const promise = getCliStatus(kind, settings, opts)
    .catch((): CliStatus => notInstalled(kind, "", "The check failed unexpectedly.", "Click Check to try again."))
    .then((status) => {
      cache.set(kind, { at: Date.now(), key, status });
      return status;
    })
    .finally(() => {
      if (inflight.get(kind)?.promise === promise) inflight.delete(kind);
    });
  inflight.set(kind, { key, promise });
  return promise;
}

/** Forget cached statuses (after the user changes a path, or in tests). */
export function clearCliStatusCache(): void {
  cache.clear();
  inflight.clear();
}

// ---------------------------------------------------------------------------
// Text for the settings status card
// ---------------------------------------------------------------------------

const SOURCE_TEXT: Record<CliBinarySource, string> = {
  custom: "your saved path",
  path: "found on your PATH",
  "known-folder": "found in a standard install folder",
  "login-shell": "found through your login shell",
};

/**
 * One short paragraph for a status: a mark (✓ fine, ⚠ billing needs a look,
 * ✕ not usable), what was found, who is billed, and the fix. Contains no
 * account details.
 */
export function describeCliStatus(status: CliStatus): string {
  const version = status.version ? ` ${/^\d/.test(status.version) ? "v" : ""}${status.version}` : "";
  const fix = status.fix ? ` ${status.fix}` : "";
  if (!status.installed) return `✕ Not found. ${status.detail}${fix}`;
  const where = `${status.path}${status.source ? ` (${SOURCE_TEXT[status.source]})` : ""}`;
  const mark = status.signedIn === false ? "✕" : status.billing === "api-key" || (status.signedIn === null && status.fix) ? "⚠" : "✓";
  return `${mark} Installed${version} at ${where}. ${status.detail}${fix}`;
}
