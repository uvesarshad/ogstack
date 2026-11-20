import type { CliKind } from "./types";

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
