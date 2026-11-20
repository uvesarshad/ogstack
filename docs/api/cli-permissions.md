# CLI Permissions and Trust Boundary

> Scope: What each CLI provider run is allowed to do: the argv ogstack builds per CLI and purpose, the per-run Claude Code settings file (folder deny/allow rules, hooks off), sessions, the trust boundary, live-verified behaviour, tested versions and known risks.
> Rendering context: Client (Electron, Node child_process)
> Project tier: 3
> Last updated: 2026-11-21

AGENT SEE: docs/api/cli-providers.md (module layout, run options, environment, lifecycle, parsing).

## Rules
- Every run starts with the narrowest tool surface that fits its purpose. Never `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `--dangerously-skip-permissions`, `--yolo`, `danger-full-access`, `workspace-write`, `auto_edit` or `--full-auto`.
- An unknown flag fails closed (the CLI exits, ogstack reports `unknown_option` and asks the user to update). There is never a "retry with fewer restrictions" fallback.
- Only Claude Code can be given write tools, only for purpose `agent` with a write policy (see cli-providers.md, run options). Codex and Gemini CLI are always read-only because they cannot express folder rules.

AGENT AVOID: adding any flag that widens permissions, removing a deny rule, or adding a fallback that drops flags.

## Claude Code argv (all purposes)
`-p --output-format stream-json --verbose --include-partial-messages --permission-mode default --permission-prompts none --tools <list> --disallowedTools <list> --strict-mcp-config --setting-sources user --disable-slash-commands --settings <run dir>/settings.json [--append-system-prompt-file <run dir>/system-prompt.md] <session flags> [--model <name>]`

| Purpose | `--tools` (allow-list) | `--disallowedTools` (belt and braces) | Session flags |
|---|---|---|---|
| `chat`, or `agent` without a write policy | `Read,Grep,Glob` | `Bash,WebFetch,WebSearch,Edit,MultiEdit,Write,NotebookEdit` | `--session-id <id>` / `--resume <id>` when the request has `cliSession`, else `--no-session-persistence` |
| `agent` with a write policy | `Read,Grep,Glob,Edit,Write` | `Bash,WebFetch,WebSearch,MultiEdit,NotebookEdit` | as above |
| `side` (ping, compaction, scout) | `""` (no tools) | as chat | always `--no-session-persistence` |

Why each flag:
- `--permission-mode default` overrides a user `defaultMode`. `--permission-prompts none`: anything that would need approval is refused automatically (print mode has nobody to ask). This is what turns "not explicitly allowed" into "denied" for writes.
- `--tools` is an allow-list of built-in tools. Without it Claude Code 2.1.3xx also exposes Task, Cron*, Workflow, SendMessage, Skill, ToolSearch, LSP and more, even with `--disallowedTools`.
- `--strict-mcp-config` with no `--mcp-config`: no MCP servers (also none from plugins).
- `--setting-sources user`: a vault-planted `.claude/settings.json` (hooks, allow rules, `apiKeyHelper`) is ignored.
- `--disable-slash-commands`: no skills or slash commands. On a resumed turn stdin is the user's own text, so a message starting with `/` must not run a command.
- `--settings <file>`: the per-run rules below. `--append-system-prompt-file`: ogstack's system prompt (A16), kept off argv and out of stdin.
- Session ids are put on argv only when they are canonical UUIDs (`isValidSessionId`).

## Per-run settings file
Built by `buildClaudeSettings(readDeny, writePolicy)` and written by `createRunFiles` (run-files.ts) into a fresh `mkdtemp` folder (`<os tmp>/ogstack-cli-XXXXXX`, owner-only) as `settings.json`, mode 0600, exclusive create. The system prompt goes into `system-prompt.md` in the same folder, same mode. The folder is removed once the stream has ended and every process of the run has exited (exit or close), with a fallback timer (kill grace + close wait + 1 s) for a process that never reports its exit. If the files cannot be written the run fails closed (no spawn).

```json
{"disableAllHooks": true, "permissions": {"deny": [...], "allow": [...]}}
```
- `deny`: `Read(./<f>/**)`, `Grep(./<f>/**)`, `Glob(./<f>/**)` for every `readDeny` folder (config dir, `_agent/snapshots`, `_agent/chats`, excluded folders). With a write policy also `Edit(./<f>/**)`, `Write(./<f>/**)` for every protected folder and every read-denied folder.
- `allow` (write policy only): `Edit(./<f>/**/*.md)`, `Write(./<f>/**/*.md)` per allowed folder; `/` means the whole vault (`./**/*.md`).
- Folders are normalised (trimmed, `\` → `/`, leading `./` and slashes stripped). Empty entries, `.` and any `.` or `..` path segment or control character are dropped, never widened. An empty allowed-folder entry is dropped (the write gate treats it the same way), only `/` means the whole vault. Glob characters `* ? [ ]` are backslash-escaped; spaces, commas and parentheses are kept as is.
- Rules are relative to the working directory (the vault) because they start with `./`.

## Codex and Gemini CLI argv
| CLI | argv (every purpose) |
|---|---|
| Codex | `exec --skip-git-repo-check --json --ephemeral --sandbox read-only [--model <name>]` |
| Gemini CLI | `-p --approval-mode default [--output-format stream-json] [--model <name>]` |

- Codex `--ephemeral` keeps no session files. A vault-planted `.codex/config.toml` (e.g. an MCP server command) was verified not to run: Codex treats the vault as an untrusted project, so no refusal is needed.
- Gemini CLI: before spawning, ogstack refuses to start when the vault contains `.gemini/settings.json` or `.gemini/extensions/` (vault-level config can start MCP servers and extensions). The error tells the user to move it out of the vault (e.g. into `~/.gemini`). Not live-verified: Gemini CLI is not installed on the test machine.
- Gemini `--output-format stream-json` is added only when `gemini --help` lists it (probed once per binary, cached for the session; see cli-providers.md). It changes the output format only, not what Gemini may do.

## Tool-list check (A13)
The flags are asked for, then verified: Claude's `system/init.tools` must contain only tools from the allow-list ogstack passed (`Read,Grep,Glob`, plus `Edit,Write` for an agent run with a write policy, none for a side run). Anything else (live, the old `--disallowedTools` flags left 18 extra tools such as `Task`, `Skill`, `Workflow`, `RemoteTrigger`) kills the process group with SIGKILL before it can act and fails the run with `unknown` and the text "ignored ogstack's tool restrictions … update it, report this". Fail closed: no retry, no relaxed mode. An init without a `tools` list is not checked.

## Trust boundary
The CLI is a separate agent with its own tools, configuration and login. ogstack starts it with the flags above, a scrubbed environment and a kill switch; it cannot veto what the CLI does inside those limits.
- Claude Code in `-p`: reads outside the working directory (the vault) are refused; the deny rules above block the protected folders. Writes outside the allow rules are refused.
- Codex `--sandbox read-only` **can read files outside the vault** (it ran `sed` on a file elsewhere on disk) and inside excluded folders. ogstack's folder exclusions do not apply to Codex or Gemini CLI.
- Frontmatter-key exclusions (`excludeFrontmatterKey`) cannot be enforced inside any CLI: the CLI's own read tools see the whole note.
- User-level configuration still applies: Claude Code plugins and user skills are loaded (but not usable: no Skill tool, no slash commands, no MCP), the user's `~/.claude/CLAUDE.md` and auto-memory load; Codex and Gemini user config, extensions and trusted MCP servers apply.
- Prompt injection can still steer the answer; the flags limit what the CLI can do, not what it says.

## Live-verified behaviour (Claude Code 2.1.329, macOS, 2026-11-21, haiku, throwaway vault)
1. Chat purpose: `system/init.tools` is exactly `Glob, Grep, Read`; `mcp_servers` empty; `apiKeySource: "none"` on the subscription with `ANTHROPIC_API_KEY` stripped.
2. Deny rules from `--settings <file>` block reads of `Private/` and `Odd (dir), x/` ("File is in a directory that is denied by your permission settings."); other notes read normally.
3. `disableAllHooks: true` in the flag settings stops the user's plugin `SessionStart` hook: without it the stream has `system/hook_started` / `hook_response`; with it, none.
4. `--append-system-prompt-file` works. With `--system-prompt-snapshot` on (the default) a resumed session keeps the **first** turn's system prompt even when a later run passes a different file: per-turn fresh context must travel in the user message.
5. A vault-root `CLAUDE.md` is **not** loaded under `--setting-sources user` (A9).
6. `--session-id <uuid>` then `--resume <uuid>` with only the new message on stdin recalled turn 1. `--resume <unknown>` exits 1 with "No conversation found with session ID" (ogstack retries once with a new id and the full transcript).
7. Side purpose with `--tools ""`: init reports no tools; with `--disable-slash-commands` no skills or slash commands ("/code-review" is not run).
8. Agent with policy `Projects`: `Projects/new.md` written; `Other/x.md` and `Projects/evil.js` refused ("requires approval, and this session has no approval surface"); `.obsidian/evil.js` denied. Denials arrive as `system/permission_denied` events and in `result.permission_denials`.
9. SIGINT to the process group mid-reply: Claude Code stops within ~1 s, emits `result` `error_during_execution` ("[Request interrupted by user]") and exits 0.

## Billing keys per CLI (live)
- Claude Code: `ANTHROPIC_API_KEY` makes `auth status` and `system/init` report an API key (`apiKeySource: "ANTHROPIC_API_KEY"`).
- Codex 0.169 (verified 2026-11-21): with `CODEX_API_KEY` in the environment, `codex exec` bills that key (a fake key failed with 401 "Incorrect API key") even though `codex login status` still prints "Logged in using ChatGPT". `OPENAI_API_KEY` is ignored by `codex exec` (a run with a fake one succeeded on the ChatGPT login). So `getCliStatus` reports billing `api-key` whenever the effective child environment (after login-only stripping and the user's extra variables) holds `CODEX_API_KEY`, naming the variable and the fix; it does not even ask `codex login status` then. `OPENAI_API_KEY` stays in the login-only strip list anyway (harmless).

## Versions and risks
- Minimum tested versions: Claude Code 2.1.329, Codex 0.169.0. Gemini CLI: untested here. Older versions may reject `--tools`, `--permission-prompts`, `--append-system-prompt-file` or `--disable-slash-commands` (fails closed as `unknown_option`).
- `--bare` risk (A13): Anthropic says `--bare` will become the default for `-p` in a future release, and bare mode never reads OAuth or the keychain, so every subscription run would fail as "not signed in" (or bill an exported key if login-only is off). ogstack reads `apiKeySource` from `system/init` on each run (run info) so the change is visible; add an explicit "not bare" flag as soon as the CLI offers one.
- WSL is unsupported: ogstack runs the Windows or POSIX binary it finds, never a CLI inside WSL.
- Windows: the `.cmd` route and kill path are unit-tested only (no Windows machine).

## Update Triggers
- A flag, tool list, settings rule or session flag changes; a CLI release changes permission or hook behaviour.

AGENT UPDATE: docs/api/cli-permissions.md, docs/api/cli-providers.md and src/__tests__/providers/cli-args.test.ts / cli-run-safety.test.ts when src/providers/cli/args.ts or run-files.ts changes.

## Related Docs
- docs/api/cli-providers.md — CLI provider mechanics.
- docs/infra/environment.md — CLI settings keys.
