import type { CliKind, CliPurpose, CliSessionRequest, CliWritePolicy } from "./types";

// ---------------------------------------------------------------------------
// Arguments (permission flags) — see docs/api/cli-permissions.md
// ---------------------------------------------------------------------------

/** Claude Code tools a read-only run may use (an allow-list via `--tools`). */
export const CLAUDE_READ_TOOLS: readonly string[] = ["Read", "Grep", "Glob"];
/** Extra tools an agent run with a write policy gets; the settings file limits them to `.md` files in allowed folders. */
export const CLAUDE_EDIT_TOOLS: readonly string[] = ["Edit", "Write"];

// Belt and braces: also denied by name, so a future change to `--tools`
// semantics cannot bring back command, network or notebook tools.
const CLAUDE_FILE_CHANGE_TOOLS = ["Edit", "MultiEdit", "Write", "NotebookEdit"];
const CLAUDE_ALWAYS_DENIED = ["Bash", "WebFetch", "WebSearch"];

const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a canonical UUID (the only session id ogstack ever puts on argv). */
export function isValidSessionId(id: unknown): id is string {
  return typeof id === "string" && UUID_RX.test(id);
}

/** Tool names denied by name (`--disallowedTools`). Edit/Write are left out only when writes are allowed. */
export function claudeDeniedTools(allowWrites: boolean): string[] {
  return allowWrites
    ? [...CLAUDE_ALWAYS_DENIED, "MultiEdit", "NotebookEdit"]
    : [...CLAUDE_ALWAYS_DENIED, ...CLAUDE_FILE_CHANGE_TOOLS];
}

/** True only for an agent run that has a write policy. */
export function cliWritesAllowed(purpose: CliPurpose, writePolicy: CliWritePolicy | null | undefined): boolean {
  return purpose === "agent" && !!writePolicy;
}

/** The `--tools` allow-list: none for side runs, read tools for chat/agent, plus Edit/Write with a write policy. */
export function claudeToolList(purpose: CliPurpose, writePolicy: CliWritePolicy | null | undefined): string[] {
  if (purpose === "side") return [];
  return cliWritesAllowed(purpose, writePolicy) ? [...CLAUDE_READ_TOOLS, ...CLAUDE_EDIT_TOOLS] : [...CLAUDE_READ_TOOLS];
}

export interface CliArgsOptions {
  /** Default `chat`. */
  purpose?: CliPurpose;
  /** Only used by Claude Code, and only for purpose `agent`. */
  writePolicy?: CliWritePolicy | null;
  /** Claude Code: path of the per-run settings JSON (required). */
  settingsFile?: string;
  /** Claude Code: path of the per-run system prompt file. */
  systemPromptFile?: string;
  /** Claude Code: session to start or resume. `null`/absent (and every side run) = no session persistence. */
  session?: CliSessionRequest | null;
  /** Gemini CLI: its `--help` lists `--output-format stream-json` (probed at run time), so ask for JSON events. */
  geminiStructured?: boolean;
}

/**
 * argv for one CLI run. Never contains a bypass flag. Claude Code needs a
 * settings file (fail closed: throws without one). Codex and Gemini CLI are
 * always read-only, whatever the write policy says.
 */
export function buildArgs(kind: CliKind, model: string, opts: CliArgsOptions = {}): string[] {
  const purpose: CliPurpose = opts.purpose ?? "chat";
  switch (kind) {
    case "claude-cli": {
      if (!opts.settingsFile) throw new Error("Claude Code needs a per-run settings file; refusing to start without its permission rules.");
      const allowWrites = cliWritesAllowed(purpose, opts.writePolicy);
      const session = purpose !== "side" && opts.session && isValidSessionId(opts.session.id) ? opts.session : null;
      // Print mode, prompt on stdin. stream-json needs --verbose in print mode;
      // partial messages give token-level deltas. `default` permission mode
      // overrides a user `defaultMode` (never acceptEdits/bypass), and with
      // `--permission-prompts none` anything that would need approval is refused.
      // `--tools` is an allow-list of built-in tools; MCP servers are off
      // (`--strict-mcp-config`), only user-level settings load (a vault-planted
      // .claude/settings.json is ignored), and the per-run settings file adds
      // the folder deny/allow rules and disables hooks.
      return [
        "-p",
        "--output-format", "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--permission-mode", "default",
        "--permission-prompts", "none",
        "--tools", claudeToolList(purpose, opts.writePolicy).join(","),
        "--disallowedTools", claudeDeniedTools(allowWrites).join(","),
        "--strict-mcp-config",
        "--setting-sources", "user",
        "--disable-slash-commands",
        "--settings", opts.settingsFile,
        ...(opts.systemPromptFile ? ["--append-system-prompt-file", opts.systemPromptFile] : []),
        ...(session
          ? session.resume ? ["--resume", session.id] : ["--session-id", session.id]
          : ["--no-session-persistence"]),
        ...(model ? ["--model", model] : []),
      ];
    }
    case "codex-cli":
      // exec mode, JSONL events, prompt on stdin. Vaults usually aren't git
      // repos. Always the read-only sandbox (Codex cannot express folder rules);
      // --ephemeral keeps no session files.
      return [
        "exec",
        "--skip-git-repo-check",
        "--json",
        "--ephemeral",
        "--sandbox", "read-only",
        ...(model ? ["--model", model] : []),
      ];
    case "gemini-cli":
      // -p with no value: prompt comes from stdin. An explicit approval mode
      // overrides any yolo default; non-interactive "default" keeps shell and
      // edit tools out. Always read-only (Gemini cannot express folder rules).
      return [
        "-p",
        "--approval-mode", "default",
        ...(opts.geminiStructured ? ["--output-format", "stream-json"] : []),
        ...(model ? ["--model", model] : []),
      ];
  }
}
