import type { CliKind, CliPurpose } from "./types";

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

// API-key variables that move a CLI from its own login (subscription) to API
// billing (A2). Dropped when `loginOnly` is on, from the inherited environment
// and from the user's extra variables. CLAUDE_CODE_OAUTH_TOKEN is a
// subscription token and is kept.
const LOGIN_ONLY_DROPPED: Record<CliKind, string[]> = {
  "claude-cli": ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
  "codex-cli": ["OPENAI_API_KEY", "CODEX_API_KEY"],
  "gemini-cli": ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
};

/** Names `loginOnly` removes for this CLI (upper case, matched case-insensitively). */
export function loginOnlyDroppedNames(kind: CliKind): string[] {
  return [...LOGIN_ONLY_DROPPED[kind]];
}

const ENV_KEY_RX = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Variables that make a program load code or libraries chosen by whoever sets
// them. The extra environment lives in the plugin's settings, which sync with
// the vault, so a shared vault must not be able to set these for the CLI.
const CODE_LOADING_NAMES = new Set([
  "NODE_OPTIONS", "NODE_PATH", "NODE_REPL_EXTERNAL_MODULE", "LD_PRELOAD", "LD_LIBRARY_PATH", "LD_AUDIT",
  "BASH_ENV", "ENV", "ZDOTDIR", "PYTHONSTARTUP", "PYTHONPATH", "PERL5OPT", "PERL5LIB", "RUBYOPT", "RUBYLIB",
  "GIT_SSH_COMMAND", "GIT_EXEC_PATH", "PROMPT_COMMAND", "COMSPEC", "PATHEXT",
]);
const CODE_LOADING_PREFIXES = ["DYLD_", "ELECTRON_", "NPM_CONFIG_"];

/** True when a user-supplied extra variable may be passed to the CLI (valid name, not a code-loading variable). */
export function isAllowedExtraEnvKey(key: string): boolean {
  if (!ENV_KEY_RX.test(key)) return false;
  const upper = key.toUpperCase();
  if (CODE_LOADING_NAMES.has(upper)) return false;
  return !CODE_LOADING_PREFIXES.some((p) => upper.startsWith(p));
}

/** Below this an output cap is not passed to Claude Code (tiny caps clash with its own thinking budget; A17). */
export const MIN_CLAUDE_OUTPUT_TOKENS = 1024;

export interface ChildEnvOptions {
  platform?: string;
  binaryDir?: string; // prepended to PATH so `#!/usr/bin/env node` shims find node
  /** Output cap for Claude Code; passed only for non-side runs and when ≥ {@link MIN_CLAUDE_OUTPUT_TOKENS}. */
  maxOutputTokens?: number;
  /** What the run is for; side runs never get an output cap. */
  purpose?: CliPurpose;
  /** Drop API-key variables (also from `extraEnv`) so the CLI uses its own login (A2). */
  loginOnly?: boolean;
  /** User's per-CLI KEY=VALUE variables, merged last. Invalid and code-loading names are skipped. */
  extraEnv?: Record<string, string>;
}

export function buildChildEnv(
  kind: CliKind,
  source: Record<string, string | undefined>,
  opts: ChildEnvOptions = {}
): Record<string, string> {
  const rule = cliEnvRule(kind, source);
  const names = new Set<string>([...BASE_ENV_NAMES, ...rule.names]);
  const prefixes = [...BASE_ENV_PREFIXES, ...rule.prefixes];
  const dropped = new Set(opts.loginOnly ? LOGIN_ONLY_DROPPED[kind] : []);
  const out: Record<string, string> = {};
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (typeof value !== "string") continue;
    const upper = key.toUpperCase();
    if (dropped.has(upper)) continue;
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
  const cap = opts.maxOutputTokens;
  if (kind === "claude-cli" && opts.purpose !== "side" && typeof cap === "number" && Number.isInteger(cap) && cap >= MIN_CLAUDE_OUTPUT_TOKENS) {
    out.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(cap);
  }

  // The user's own variables last, so they can override the defaults above.
  const extra = opts.extraEnv ?? {};
  for (const key of Object.keys(extra)) {
    const value = extra[key];
    if (typeof value !== "string" || value.includes("\0")) continue;
    if (!isAllowedExtraEnvKey(key) || dropped.has(key.toUpperCase())) continue;
    // Replace an entry that differs only in case (Windows `Path` vs `PATH`).
    for (const k of Object.keys(out)) {
      if (k !== key && k.toUpperCase() === key.toUpperCase()) delete out[k];
    }
    out[key] = value;
  }
  return out;
}
