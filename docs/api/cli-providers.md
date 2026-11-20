# CLI Providers (Claude Code, Codex, Gemini CLI)

> Scope: How src/providers/cli/ (entry point src/providers/cli.ts) runs local agent CLIs: module layout, shared contracts, run options, sessions, environment scrubbing, process lifecycle, errors, output parsing and Windows shims.
> Rendering context: Client (Electron, Node child_process)
> Project tier: 3
> Last updated: 2026-11-21

AGENT SEE: docs/api/cli-permissions.md for the argv per CLI and purpose, the per-run settings file, the trust boundary, live-verified behaviour and tested versions.

## Overview
`CliProvider` spawns a locally installed CLI (`claude`, `codex`, `gemini`) with the vault root as working directory, writes the prompt to stdin, and streams the reply back. It never uses a shell (`shell: false`), except the narrow Windows `.cmd`/`.bat` route below.

## Module layout
`src/providers/cli.ts` is a barrel that re-exports the modules below, so `import … from "./providers/cli"` keeps working.

| File | Holds |
|---|---|
| `types.ts` | Shared contracts (below). No imports. |
| `binary.ts` | `isSafeCliPath`, `isSafeModelName`, Node access (`getChildProcess`), `resolveBinary`, `binaryExistsOnPath`, `notFoundHint`, names/labels/install hints |
| `prompt.ts` | `neutraliseTranscriptMarkers`, `buildPrompt` (Codex/Gemini), `buildTranscript`, `lastUserMessage` (Claude) |
| `args.ts` | `buildArgs(kind, model, opts)`, `claudeToolList`, `claudeDeniedTools`, `isValidSessionId` |
| `run-files.ts` | `buildClaudeSettings`, `createRunFiles` (temp settings + system prompt), `normaliseVaultFolder`, `escapeRuleGlob`, `findGeminiVaultConfig`, `loadNodeFileDeps` |
| `env.ts` | `buildChildEnv` (scrubbed child environment, login-only, extra env) |
| `windows.ts` | `.cmd`/`.bat` shim escaping and invocation |
| `parsers.ts` | `OutputParser` and the Claude / Codex / plain-text parsers |
| `errors.ts` | `redactSecrets`, `stderrTail`, `UNKNOWN_OPTION_RX`, `CliError`, `describeCliError` |
| `run.ts` | `CliProvider` (spawn, stream, sessions, timeouts, stop) |

Tests: `cli.test.ts` (provider, prompt, env, Windows, contracts), `cli-args.test.ts` (argv, settings rules, temp files, env), `cli-run-safety.test.ts` (settings file and cleanup, sessions, run info, errors, stop and close wait), `cli-parsers.test.ts`, `cli-binary.test.ts`.

## Contracts (types.ts)
- `CliKind` = `claude-cli | codex-cli | gemini-cli`; `CliPurpose` = `chat | agent | side`.
- `CliWritePolicy { allowedFolders, protectedFolders }`, vault-relative.
- `CliRunOptions { purpose, writePolicy, readDeny, loginOnly, extraEnv }`; `DEFAULT_CLI_RUN_OPTIONS` = chat, no write policy, no read deny, login only, no extra env. `resolveCliRunOptions(partial)` fills defaults and copies arrays.
- `CliBilling`, `CliRunInfo` (kind, version, model, billing, apiKeySource, sessionId, capabilities, rateLimit with `resetsAt` in epoch ms), `CliActivity`, `CliErrorCode`, `CliSessionRequest { id, resume }`.
- `LLMRequest` carries the optional CLI fields `cliSession`, `onRunInfo`, `onActivity`; other providers ignore them.
- `OutputParser` has `runInfo()`, `drainActivity()` (each item once) and `errorCode()`.
- `CliError`: `name === "ProviderError"`, `status = 0`, `body` (= `message`), `code: CliErrorCode`, optional `hint`.

## Constructor and run options
`new CliProvider(kind, model, cliPath, cwd?, run: Partial<CliRunOptions> = {}, options: CliProviderOptions = {})`
- `run` is merged over `DEFAULT_CLI_RUN_OPTIONS`; omitted = read-only chat run.
- `options`: timeouts (`idleTimeoutMs`, `totalTimeoutMs`, `killGraceMs`, `closeWaitMs`) and test injection points (`childProcess`, `platform`, `env`, `resolveBinary`, `binaryExists`, `processKill`, `fileDeps`, `randomUUID`).

`getProviderFor(settings, override, cwd, configDir)` builds `run` with `cliRunOptionsFor(settings, kind, purpose, configDir)`:
- `purpose` = `override.purpose ?? "chat"`.
- `writePolicy` only for purpose `agent` with `allowAgentWrites` and `cliDirectEdits` on and a non-empty `allowedWriteFolders`: `{ allowedFolders, protectedFolders: [configDir, "_agent", ...excludeFolders] }`; else `null`. Only Claude Code acts on it (cli-permissions.md).
- `readDeny` = `[configDir, "_agent/snapshots", "_agent/chats", ...excludeFolders]` (Claude deny rules); `loginOnly` = `cliLoginOnly`; `extraEnv` = `parseCliEnv(cliEnv[kind])`.
- `getScoutProvider` always uses purpose `side`.

AGENT NOTE: the scout and every `side` run must stay tool-less and read-only; never build a write policy for them.

## Sessions (Claude Code)
- `request.cliSession` absent, or purpose `side` → `--no-session-persistence`.
- `{ id, resume: false }` → `--session-id <id>`, stdin = full transcript.
- `{ id, resume: true }` → `--resume <id>`, stdin = only the content of the **last user message** of `request.messages` (plain text, no `Human:` prefix). The caller still passes the full budgeted history and system prompt; the provider picks the last user turn.
- A non-UUID id is never put on argv: the run starts a new session with a `crypto.randomUUID()` id and the full transcript, reported through `onRunInfo`.
- Resume fallback: when a resume run fails because the CLI no longer has the session (`parser.errorCode() === "session_missing"` or stderr "No conversation found") and nothing reached the caller yet, the provider retries **once** with a new `--session-id`, the full transcript, the same system prompt file and the same restrictive flags, and reports the new id through `onRunInfo`. `onStop` fires once for the whole call.
- Run info always carries the session id ogstack asked for (the one to resume next turn). With `--system-prompt-snapshot` on, a resumed session keeps its first system prompt (cli-permissions.md).
- Codex runs `--ephemeral`; Gemini has no session handling.

## Run info and activity
After each stdout chunk: `parser.drainActivity()` → `request.onActivity`; the first time `parser.runInfo()` is non-empty → `request.onRunInfo({ ...runInfo, kind })`. Once more at the end of every attempt that is not retried (success or error). Callback exceptions are swallowed.

## Child environment
`buildChildEnv(kind, env, opts)` starts from an allowlist; everything else is dropped (other providers' keys, `GITHUB_TOKEN`, `NODE_OPTIONS`, `ELECTRON_*`, cloud credentials).
- Kept for all: `PATH`, `HOME`, user/shell/temp dirs, `LANG`/`LC_*`/`TZ`, `XDG_*`, proxies, TLS trust, Node version-manager homes, Windows system variables.
- Claude Code: `ANTHROPIC_*`, `CLAUDE_CODE_*`, `CLAUDE_CONFIG_DIR`; `AWS_*` only with `CLAUDE_CODE_USE_BEDROCK`; Vertex vars only with `CLAUDE_CODE_USE_VERTEX`. Codex: `OPENAI_*`, `CODEX_*`. Gemini: `GEMINI_*`, `GOOGLE_GENAI_*`, `GOOGLE_API_KEY`, `GOOGLE_CLOUD_PROJECT/LOCATION`, `GOOGLE_APPLICATION_CREDENTIALS`.
- `loginOnly` (default on, A2) drops, case-insensitively, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` (Claude), `OPENAI_API_KEY`, `CODEX_API_KEY` (Codex), `GEMINI_API_KEY`, `GOOGLE_API_KEY` (Gemini), from the inherited env and from `extraEnv`. `CLAUDE_CODE_OAUTH_TOKEN` is a subscription token and is kept.
- `extraEnv` is merged last (it overrides; a key differing only in case replaces the old entry). Keys must match `[A-Za-z_][A-Za-z0-9_]*`; code-loading variables are skipped (`NODE_OPTIONS`, `NODE_PATH`, `LD_*` preload/library paths, `DYLD_*`, `ELECTRON_*`, `NPM_CONFIG_*`, `BASH_ENV`, `ENV`, `ZDOTDIR`, `PYTHONSTARTUP`/`PYTHONPATH`, `PERL5*`, `RUBY*`, `GIT_SSH_COMMAND`, `GIT_EXEC_PATH`, `PROMPT_COMMAND`, `COMSPEC`, `PATHEXT`), because the settings sync with the vault.
- Added: `NO_COLOR=1`; the resolved binary's folder is prepended to `PATH`; `CLAUDE_CODE_MAX_OUTPUT_TOKENS` only for Claude, purpose not `side`, and a value ≥ 1024 (A17).

AGENT NOTE: logins stored by the CLI itself (keychain, `~/.claude`, `~/.codex`, `~/.gemini`, gcloud ADC) keep working through `HOME`; that is intended.

## Path and model validation
- `isSafeCliPath` rejects only non-strings, NUL, CR/LF and paths over 1024 characters (no shell is involved).
- `isSafeModelName` keeps its strict allowlist (`[a-zA-Z0-9._:\-/]`, max 80); it makes the Windows route safe by construction.

## Windows `.cmd` / `.bat` shims
When the resolved binary ends in `.cmd`/`.bat` on Windows, `buildWindowsShimInvocation` runs `%ComSpec% /d /s /c "<escaped command> <escaped args>"` with `windowsVerbatimArguments: true`. Arguments are quoted and caret-escaped the cross-spawn way (`node_modules\.bin` shims double-escaped); shim paths with `"` or `%` are refused; `.exe` binaries are spawned directly. Kill uses `taskkill /pid <pid> /T /F`.

AGENT NOTE: the escaping is unit-tested only; it has not been run on a real Windows machine. WSL is unsupported.

## Lifecycle
1. Pre-aborted `request.signal` → no spawn, `onStop({reason: "aborted"})`, `AbortError`.
2. Pre-flight: path/model validation, binary lookup (`not_found` with `notFoundHint`), Node file access, the Gemini vault-config refusal, and Claude's temp files (fail closed if any of these fails).
3. Spawn with `shell: false`, `windowsHide`, `detached: true` on POSIX (own process group), scrubbed env, `cwd` = vault. Listeners on stdout, stderr, stdin `error` (EPIPE) and `exit`/`close`. Prompt written to stdin, stdin closed.
4. The stream normally ends on `close` (stdout drained). Close wait (A19): after `exit`, or after Claude's top-level `result` event, ogstack waits at most `closeWaitMs` (2 s) for `close`; then it finishes with what arrived and stops the process group (a hook or grandchild holding stdout cannot delay the end).
5. Idle timeout (180 s without output) and total timeout (15 min) stop the process and raise `timeout`.
6. Stop (POSIX): SIGINT to the process group (Claude Code ends its turn cleanly), SIGTERM after 1.5 s (or half the grace if shorter), SIGKILL at `killGraceMs` (3 s), each only if it has not closed. Windows: taskkill at once and again at the grace.
7. Abort via `request.signal` stops it immediately and throws `AbortError`. If the consumer stops iterating early, the `finally` block stops it.
8. Temp files are removed when the stream has ended and every process of the call has exited (fallback timer otherwise).
9. Outcome, reported once via `onStop`:
   - non-zero exit or a signal → error with exit code and a 600-character redacted stderr tail; args, env and prompt are never included;
   - in-band failure (Claude `result.is_error`, Codex `turn.failed`) → error;
   - clean exit with no text → error ("finished without a reply");
   - otherwise `complete` (or `max_tokens`), with `onUsage` when reported.

## Errors
Every failure throws `CliError(body, code)`. `code` = `parser.errorCode()` if set, else `timeout`, `not_found` (missing binary or spawn ENOENT), `unknown_option` (stderr matches `UNKNOWN_OPTION_RX`), or `unknown`. `body` = `describeCliError(code, kind, { apiKeySource, rawMessage, requestedName, resetsAt })` (resetsAt in Unix seconds), plus the raw technical message and the redacted stderr tail when the description does not already quote them.

## Prompt format
- Codex / Gemini: `buildPrompt` flattens `<system>…</system>`, then `Human:` / `Assistant:` turns, ending with `Assistant:` when the last turn is the user's.
- Claude: the system prompt goes in `--append-system-prompt-file`; stdin is `buildTranscript` (same turns, no system block) or, on resume, `lastUserMessage`.
- In transcripts, lines starting with `Human:` / `Assistant:` get a backslash prefix and `<system>` tags are escaped, so a note can't fake turns.

## Output parsing
- Claude Code (`stream-json`): text deltas stream token by token; whole `assistant` messages are used when no deltas arrive; `result` text is the last fallback; non-JSON lines pass through. `result.usage` → `onUsage`.
- Codex (`--json`): `item.*`/`turn.*` and the legacy `{msg:{…}}` schema; every `agent_message` kept once; `turn.completed.usage` → `onUsage`.
- Gemini CLI: plain text passthrough.

## Update Triggers
- When a CLI flag, the env rules, timeouts, sessions or the Windows escaping changes; when a CLI changes its output schema.

AGENT UPDATE: update docs/api/cli-providers.md, docs/api/cli-permissions.md and the matching test files when anything in src/providers/cli/ changes; update docs/infra/environment.md when a CLI settings key changes.

## Related Docs
- docs/api/cli-permissions.md — argv, settings file, trust boundary, live findings.
- docs/api/llm-providers.md — provider interface and HTTP providers.
- docs/infra/environment.md — settings, including the CLI keys.
- docs/overview.md — index.
