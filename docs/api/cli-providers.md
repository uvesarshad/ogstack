# CLI Providers (Claude Code, Codex, Gemini CLI)

> Scope: How src/providers/cli/ (entry point src/providers/cli.ts) runs local agent CLIs: module layout, shared contracts, run options, permission flags, environment scrubbing, process lifecycle, output parsing, Windows shims, and the trust boundary.
> Rendering context: Client (Electron, Node child_process)
> Project tier: 3
> Last updated: 2026-11-21

## Overview
`CliProvider` spawns a locally installed CLI (`claude`, `codex`, `gemini`) with the vault root as working directory, writes a flattened transcript to stdin, and streams the reply back. It never uses a shell (`shell: false`), except the narrow Windows `.cmd`/`.bat` route described below.

## Module layout
`src/providers/cli.ts` is a barrel: it re-exports everything below, so `import … from "./providers/cli"` keeps working. Code lives in `src/providers/cli/`:

| File | Holds |
|---|---|
| `types.ts` | Shared contracts (below). No imports. |
| `binary.ts` | `isSafeCliPath`, `isSafeModelName`, Node access (`getChildProcess`), `resolveBinary`, `binaryExistsOnPath`, `BINARY_NAMES` / `CLI_LABELS` / `INSTALL_HINTS` |
| `prompt.ts` | `neutraliseTranscriptMarkers`, `buildPrompt` |
| `args.ts` | `buildArgs`, `claudeDeniedTools` (permission flags) |
| `env.ts` | `buildChildEnv` (scrubbed child environment) |
| `windows.ts` | `.cmd`/`.bat` shim escaping and invocation |
| `parsers.ts` | `OutputParser` and the Claude / Codex / plain-text parsers |
| `errors.ts` | `redactSecrets`, `stderrTail`, `UNKNOWN_OPTION_RX`, `CliError` |
| `run.ts` | `CliProvider` (spawn, stream, timeouts, kill) |

Tests follow the same split: `src/__tests__/providers/cli.test.ts` (provider, args, env, prompt, Windows, contracts), `cli-parsers.test.ts`, `cli-binary.test.ts`.

## Contracts (types.ts)
- `CliKind` = `claude-cli | codex-cli | gemini-cli`.
- `CliPurpose` = `chat` (ordinary turn) | `agent` (agent skill turn; the only purpose that may get write tools) | `side` (test ping, compaction, scout: no tools, no session persistence).
- `CliWritePolicy { allowedFolders, protectedFolders }`, vault-relative.
- `CliRunOptions { purpose, writePolicy, readDeny, loginOnly, extraEnv }`; `DEFAULT_CLI_RUN_OPTIONS` = chat, no write policy, no read deny, login only, no extra env. `resolveCliRunOptions(partial)` fills defaults and copies arrays.
- `CliBilling` = `subscription | api-key | helper | cloud | none | unknown`; `CliRunInfo` (kind, version, model, billing, apiKeySource, sessionId, capabilities, rateLimit); `CliActivity` (tool / denied / retry / command / file / thinking, label, detail, time); `CliErrorCode` (not_signed_in, auth_failed, org_not_allowed, billing, usage_limit, rate_limit, overloaded, model_not_found, session_missing, unknown_option, not_found, timeout, unknown); `CliSessionRequest { id, resume }`.
- `LLMRequest` (provider-interface.ts) carries the optional CLI fields `cliSession`, `onRunInfo`, `onActivity`; other providers ignore them.
- `OutputParser` also has `runInfo()`, `drainActivity()` (each item returned once) and `errorCode()`. Changing in this job: today every parser returns `{}`, `[]`, `undefined`.
- `CliError` (thrown for every CLI failure): `name === "ProviderError"`, `status = 0`, `body` (= `message`), `code: CliErrorCode` (default `unknown`), optional `hint`. Constructor `new CliError(body, code = "unknown", hint?)`. Changing in this job: failures are not classified yet.

## Constructor and run options
`new CliProvider(kind, model, cliPath, cwd?, run: Partial<CliRunOptions> = {}, options: CliProviderOptions = {})`
- `run` is merged over `DEFAULT_CLI_RUN_OPTIONS`; omitted = read-only chat run.
- `options` holds timeouts and test injection points (`childProcess`, `platform`, `env`, `resolveBinary`, `binaryExists`, `processKill`).

`getProviderFor(settings, override, cwd, configDir = DEFAULT_VAULT_CONFIG_DIR)` (`".obsidian"`; callers with the app should pass `app.vault.configDir`) builds `run` with `cliRunOptionsFor(settings, kind, purpose, configDir)`:
- `purpose` = `override.purpose ?? "chat"`.
- `writePolicy` only when purpose is `agent`, `cliDirectEdits` is on and `allowedWriteFolders` is non-empty: `{ allowedFolders, protectedFolders: [configDir, "_agent", ...excludeFolders] }`; otherwise `null`. `allowAgentWrites` alone no longer grants CLI write flags (A1).
- `readDeny` = `[configDir, "_agent/snapshots", "_agent/chats", ...excludeFolders]`; `loginOnly` = `cliLoginOnly`; `extraEnv` = `parseCliEnv(cliEnv[kind])`.
- The binary path is `getCliPath(settings, kind)` (per-CLI `cliPaths`).
- `getScoutProvider` always uses purpose `side` (never writable); its path is the explicit `scoutCliPath` when the scout provider is explicit and the field is set, else `getCliPath` for that CLI.

Changing in this job: only `purpose` + `writePolicy` reach the flags so far (write flags iff purpose `agent` with a policy, same flags as before). `readDeny`, `loginOnly`, `extraEnv` and the purpose-specific tool surface are carried but not applied yet.

AGENT NOTE: the scout and every `side` run must stay read-only; never build a write policy for them.

## Trust boundary
The CLI is a separate agent program with its own tools, configuration and login. ogstack cannot see or veto what it does at the tool level; it can only start it with restrictive flags, a reduced environment, and a kill switch. Treat everything below as defence in depth, not a sandbox ogstack controls.

What ogstack guarantees (tested with mocked child processes, not verified against live CLIs):
- The flags below are always passed, and never any bypass flag (`--dangerously-skip-permissions`, `bypassPermissions`, `--yolo`, `danger-full-access`, `--full-auto`, `--dangerously-bypass-approvals-and-sandbox`).
- No shell parses the path or arguments. Model names are allowlisted (`[a-zA-Z0-9._:\-/]`, max 80). The prompt goes through stdin, never argv.
- The child gets a scrubbed environment (see below).
- The process is killed on Stop, on timeout, and when the caller stops reading.

What ogstack cannot guarantee (depends on the user's CLI version and configuration):
- That the CLI honours the flags. They are the CLIs' documented options as of late 2025/2026; a future release could rename or change them. An unknown flag makes the CLI exit with an error (fail closed): ogstack reports it and suggests updating the CLI. It never retries with fewer restrictions.
- Claude Code hooks, plugins and status-line commands in the user's own `~/.claude` settings still run; they are user-level configuration. Project/local settings in the vault are not loaded (`--setting-sources user`).
- Gemini CLI: user-level settings, extensions and MCP servers marked `trust: true` still apply. No sandbox is requested (`--sandbox` needs Docker/Podman or Seatbelt and would break setups without them).
- Codex: on platforms where its sandbox is unavailable or weaker (notably Windows), "read-only" is only as strong as Codex makes it. Read-only mode still lets Codex run sandboxed read commands (e.g. `cat`).
- Reads: every CLI can read files under (and possibly outside) the vault with its own read tools. Private-note exclusions in ogstack's context builder do not apply to the CLI's own tools.
- Prompt injection: a note can still steer the CLI's answer. The flags limit what it can do, not what it says.

AGENT AVOID: adding any flag that widens permissions beyond what the write policy means, or "retry without flags" fallbacks.

## Permission flags (changing in this job)
"Writes on" below = purpose `agent` with a write policy (see run options).

| CLI | Default (writes off) | Writes on |
|---|---|---|
| Claude Code | `-p --output-format stream-json --verbose --include-partial-messages --permission-mode default --disallowedTools Bash,WebFetch,WebSearch,Edit,MultiEdit,Write,NotebookEdit --strict-mcp-config --setting-sources user` | `--permission-mode acceptEdits`, `--disallowedTools Bash,WebFetch,WebSearch` (file edits re-admitted, exec and network still denied) |
| Codex | `exec --skip-git-repo-check --json --sandbox read-only` | `--sandbox workspace-write` (vault only, no network by Codex default) |
| Gemini CLI | `-p --approval-mode default` | `--approval-mode auto_edit` (edits auto-approved; shell stays out in non-interactive mode) |

`--model <name>` is appended when set.

Why each Claude flag:
- `--permission-mode default` overrides a user `defaultMode: bypassPermissions`. In print mode nothing can be approved interactively, so anything needing approval is refused.
- `--disallowedTools`: deny rules win over allow rules from any settings file. Network tools are denied because they are exfiltration channels.
- `--strict-mcp-config` with no `--mcp-config`: no MCP servers (whose tools could write) are loaded.
- `--setting-sources user`: a synced vault could carry `.claude/settings.json` with hooks, allow rules or an `apiKeyHelper` command; those are ignored.

## Child environment
Built by `buildChildEnv(kind, env)` from an allowlist; everything else is dropped (other providers' API keys, `GITHUB_TOKEN`, `NODE_OPTIONS`, `ELECTRON_*`, cloud credentials).
- Kept for all: `PATH`, `HOME`, user/shell/temp dirs, `LANG`/`LC_*`/`TZ`, `XDG_*`, proxies (`HTTP(S)_PROXY`, `NO_PROXY`, `ALL_PROXY`, any case), TLS trust (`NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE/DIR`), Node version-manager homes, Windows system variables (`SystemRoot`, `ComSpec`, `APPDATA`, …).
- Claude Code: `ANTHROPIC_*`, `CLAUDE_CODE_*`, `CLAUDE_CONFIG_DIR`; `AWS_*` only with `CLAUDE_CODE_USE_BEDROCK`; Vertex vars only with `CLAUDE_CODE_USE_VERTEX`.
- Codex: `OPENAI_*`, `CODEX_*`.
- Gemini CLI: `GEMINI_*`, `GOOGLE_GENAI_*`, `GOOGLE_API_KEY`, `GOOGLE_CLOUD_PROJECT/LOCATION`, `GOOGLE_APPLICATION_CREDENTIALS`.
- Added: `NO_COLOR=1`; the resolved binary's folder is prepended to `PATH` (so npm `#!/usr/bin/env node` shims find Node when Obsidian was launched from the Dock); `CLAUDE_CODE_MAX_OUTPUT_TOKENS` from `request.maxOutputTokens` (Claude only).

AGENT NOTE: logins stored by the CLI itself (keychain, `~/.claude`, `~/.codex`, `~/.gemini`, gcloud ADC) keep working through `HOME`; that is intended.

## Path and model validation
- `isSafeCliPath` rejects only non-strings, NUL, CR/LF and paths over 1024 characters. Spaces, backslashes, parentheses and `&` are fine because no shell is involved.
- `isSafeModelName` keeps its strict allowlist; it is what makes the Windows route safe by construction.

## Windows `.cmd` / `.bat` shims
Node refuses to spawn batch files without a shell, and npm installs CLIs as `.cmd` shims. When the resolved binary ends in `.cmd`/`.bat` on Windows, `buildWindowsShimInvocation` runs
`%ComSpec% /d /s /c "<escaped command> <escaped args>"` with `windowsVerbatimArguments: true`.
- Escaping follows cross-spawn: arguments are quoted, backslashes before quotes and at the end are doubled, then every cmd metacharacter (`()[]%!^"`<>&|;, *?`) is caret-escaped; shims under `node_modules\.bin` are double-escaped.
- Shim paths containing `"` or `%` are refused (not valid or not safely expressible).
- `.exe` binaries are spawned directly.
- Kill on Windows uses `taskkill /pid <pid> /T /F` so the cmd.exe → node → tool tree dies together.

AGENT NOTE: the escaping is unit-tested only; it has not been run on a real Windows machine.

## Lifecycle
1. Pre-aborted `request.signal` → no spawn, `onStop({reason: "aborted"})`, throws `AbortError`.
2. Spawn with `shell: false`, `windowsHide`, `detached: true` on POSIX (own process group), scrubbed `env`, `cwd` = vault.
3. Listeners on stdout, stderr and stdin `error` (EPIPE when the CLI exits before reading the prompt can't become an uncaught exception).
4. Prompt written to stdin, stdin closed.
5. The stream ends on `close` (stdout drained), not `exit`.
6. Idle timeout (default 180 s without stdout/stderr) and total timeout (default 15 min). Either kills the process and raises an error.
7. Kill = SIGTERM to the process group (`process.kill(-pid)`, falling back to `proc.kill`), then SIGKILL after a 3 s grace if it hasn't closed.
8. Abort via `request.signal` kills immediately and throws `AbortError`.
9. Outcome, reported once via `request.onStop`:
   - non-zero exit or a signal (even after partial output) → error with exit code and a 600-character stderr tail, secrets redacted; args, env and prompt are never included;
   - in-band failure (Claude `result.is_error`, Codex `turn.failed`) → error;
   - clean exit with no text → error ("finished without a reply"), so callers never save an empty reply;
   - otherwise `complete` (or `max_tokens` when Claude reports it), with `onUsage` when the CLI reported token counts.
10. If the consumer stops iterating early, the `finally` block kills the process.

## Prompt format
`buildPrompt` flattens the request into `<system>…</system>`, then `Human: …` / `Assistant: …` turns, and ends with `Assistant:` when the last turn is the user's. Inside bodies (and the system prompt, which carries vault notes), lines starting with `Human:` / `Assistant:` (any case, leading whitespace) get a backslash prefix, and `<system>` / `</system>` tags are escaped, so a note can't fake turns or close the system block.

## Output parsing (changing in this job)
- Claude Code (`stream-json`): `stream_event` text deltas stream token by token; whole `assistant` messages are used when no deltas arrive; the final `result` text is the last fallback; non-JSON lines pass through as plain text. Successive assistant messages (around tool calls) are separated by a blank line. `result.usage` → `onUsage`.
- Codex (`--json`): current `item.*`/`turn.*` schema and the legacy `{msg:{…}}` schema. Every `agent_message` is kept; deltas aren't duplicated by the completed item; reasoning, command and file items are never shown; unknown events are ignored but message-like text in them (or `last_agent_message`) is the fallback when nothing else arrived. `turn.completed.usage` → `onUsage`.
- Gemini CLI: plain text passthrough (its JSON modes are newer than many installs; not used).

## Update Triggers
- When a CLI flag, the env allowlist, timeouts, or the Windows escaping changes.
- When a CLI changes its output schema.

AGENT UPDATE: update docs/api/cli-providers.md and the matching test file (cli.test.ts, cli-parsers.test.ts, cli-binary.test.ts) when anything in src/providers/cli/ changes; update docs/infra/environment.md when a CLI settings key changes.

## Related Docs
- docs/api/llm-providers.md — provider interface and HTTP providers.
- docs/infra/environment.md — settings, including the CLI keys (`cliPaths`, `cliDirectEdits`, `cliLoginOnly`, `cliEnv`, `cliLastBilling`).
- docs/overview.md — index.
