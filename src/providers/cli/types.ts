// Shared contracts for the CLI providers (Claude Code, Codex, Gemini CLI).
// Pure types and one constant: no imports, so any module (settings,
// credentials, provider-interface) can depend on it without a cycle.
// AGENT SEE: docs/api/cli-providers.md (run options and purposes).

/** The three agent CLIs ogstack can run as a child process. */
export type CliKind = "claude-cli" | "codex-cli" | "gemini-cli";

/**
 * Why a CLI run is started; decides its tool surface and session handling.
 * - `chat`: an ordinary chat turn (read-only tools).
 * - `agent`: an agent skill turn; the only purpose that may get write tools,
 *   and only together with a non-null {@link CliWritePolicy}.
 * - `side`: a background call (test ping, compaction, context scout): no
 *   tools and no session persistence.
 */
export type CliPurpose = "chat" | "agent" | "side";

/** Where a CLI may write when direct edits are on. Vault-relative folders. */
export interface CliWritePolicy {
  /** Folders the CLI may edit (markdown only). Never empty when a policy exists. */
  allowedFolders: string[];
  /** Folders the CLI must never edit, even inside an allowed folder (config dir, `_agent`, excluded folders). */
  protectedFolders: string[];
}

/** Per-run options for `CliProvider`, built by `getProviderFor` from settings. */
export interface CliRunOptions {
  /** What the run is for; see {@link CliPurpose}. */
  purpose: CliPurpose;
  /** Write permission for the CLI's own edit tools. `null` = read-only. */
  writePolicy: CliWritePolicy | null;
  /** Vault-relative folders the CLI's read tools must not open (config dir, chat files, snapshots, excluded folders). */
  readDeny: string[];
  /** When true the CLI must use its own login (subscription), never an API key from the environment. */
  loginOnly: boolean;
  /** Extra environment variables the user configured for this CLI (already parsed KEY=VALUE pairs). */
  extraEnv: Record<string, string>;
}

/** Defaults for a run nobody configured: a read-only chat turn on the CLI's own login. */
export const DEFAULT_CLI_RUN_OPTIONS: Readonly<CliRunOptions> = {
  purpose: "chat",
  writePolicy: null,
  readDeny: [],
  loginOnly: true,
  extraEnv: {},
};

/**
 * Config folder assumed when a caller does not pass `Vault.configDir`. Callers
 * that have the app should always pass the real value (it is user-configurable);
 * this default only keeps older call sites protecting the usual folder.
 */
export const DEFAULT_VAULT_CONFIG_DIR = ".obsidian";

/** Fill a partial run-options object with defaults. Arrays and maps are copied, never shared with the defaults. */
export function resolveCliRunOptions(partial: Partial<CliRunOptions> = {}): CliRunOptions {
  const wp = partial.writePolicy ?? null;
  return {
    purpose: partial.purpose ?? DEFAULT_CLI_RUN_OPTIONS.purpose,
    writePolicy: wp ? { allowedFolders: [...wp.allowedFolders], protectedFolders: [...wp.protectedFolders] } : null,
    readDeny: [...(partial.readDeny ?? DEFAULT_CLI_RUN_OPTIONS.readDeny)],
    loginOnly: partial.loginOnly ?? DEFAULT_CLI_RUN_OPTIONS.loginOnly,
    extraEnv: { ...(partial.extraEnv ?? DEFAULT_CLI_RUN_OPTIONS.extraEnv) },
  };
}

/**
 * How a CLI run is paid for, as far as ogstack can tell.
 * `subscription` = the CLI's own account login; `api-key` = a key from the
 * environment or config; `helper` = an apiKeyHelper command; `cloud` = Bedrock /
 * Vertex / similar; `none` = not signed in; `unknown` = the CLI did not say.
 */
export type CliBilling = "subscription" | "api-key" | "helper" | "cloud" | "none" | "unknown";

/** What the CLI reported about the run (init event, result event, rate-limit events). */
export interface CliRunInfo {
  kind: CliKind;
  /** CLI version, when reported. */
  version?: string;
  /** Model the CLI actually used. */
  model?: string;
  billing?: CliBilling;
  /** The CLI's own name for its key source (e.g. Claude's `apiKeySource`). Never a secret. */
  apiKeySource?: string;
  /** The CLI's session / thread id for this run. */
  sessionId?: string;
  /** Tools (or similar capabilities) the CLI says it has in this run. */
  capabilities?: string[];
  /** Latest rate-limit state. `resetsAt` is epoch milliseconds; `utilization` 0..1 when given. */
  rateLimit?: { status: string; resetsAt?: number; utilization?: number; type?: string };
}

/** One visible step the CLI took during a run, for activity rows in the chat. */
export interface CliActivity {
  /** `tool` = tool call, `denied` = refused permission, `retry` = API retry, `command` = shell command, `file` = file change, `thinking` = reasoning step. */
  type: "tool" | "denied" | "retry" | "command" | "file" | "thinking";
  /** Short human-readable label (e.g. "Read Projects/plan.md"). */
  label: string;
  /** Optional longer detail (already trimmed and redacted). */
  detail?: string;
  /** When it happened (epoch milliseconds). */
  time: number;
}

/** Classified reason a CLI run failed; drives the error message and the fix hint. */
export type CliErrorCode =
  | "not_signed_in"
  | "auth_failed"
  | "org_not_allowed"
  | "billing"
  | "usage_limit"
  | "rate_limit"
  | "overloaded"
  | "model_not_found"
  | "session_missing"
  | "unknown_option"
  | "not_found"
  | "timeout"
  | "unknown";

/** Ask the CLI to start (`resume: false`) or continue (`resume: true`) the session with this id. */
export interface CliSessionRequest {
  id: string;
  resume: boolean;
}
