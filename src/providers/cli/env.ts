import type { CliKind } from "./types";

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
  /** Drop API-key variables so the CLI uses its own login (A2). Contract stub: implemented in wave 1 (T1). */
  loginOnly?: boolean;
  /** User's per-CLI KEY=VALUE variables, merged last. Contract stub: implemented in wave 1 (T1). */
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
