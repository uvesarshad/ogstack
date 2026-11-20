> Task list: [26-11-11-tasks-claudian-cli-subscription](./26-11-11-tasks-claudian-cli-subscription.md)
> Branch: `ogstack-tasks` (local only, never pushed), worked in the worktree `.claude/worktrees/job` because the main checkout was switched to `main` with an uncommitted `main.js` change that is not this job's. Started 26-11-11, resumed 26-11-21.

# Run manifest: CLI subscriptions

Main = Opus 5.5 orchestrator (the user's session model). Tier routing per the global rules (the temporary same-model override lapsed on 2026-11-14): H = haiku, S = sonnet, O = opus.

**Resource rule (owner, updated 26-11-21):** heavy commands (typecheck, lint, tests, builds, installs) run one at a time machine-wide under `~/.claude/heavy.lock`, only with ≥25% memory free (`heavy.sh` in the scratchpad enforces both). In parallel waves sub-agents write code only and list acceptance commands; Main runs them afterwards. A sub-agent may run scoped checks only when it is the sole agent running (wave 0).

Baseline (26-11-21, before wave 0): typecheck clean, lint clean, 67 files / 1499 tests green.

Hotspots (Main only unless granted): package.json/lock, tsconfig, eslint config, vitest config, `src/main.ts`, `styles.css`, `src/__mocks__/**`, `.github/**`, `docs/plan/*`, `docs/overview.md`, `docs/architecture/folder-structure.md`, `AGENTS.md`, `CHANGELOG.md`, `README.md`, `manifest.json`, `versions.json`, `main.js` (never committed by agents).

## Live findings (Main, 26-11-11, Claude Code 2.1.322 and Codex 0.167 on macOS; flags re-checked on 2.1.329 / 0.169 on 26-11-21)
Runs were tiny haiku turns in a throwaway folder; Gemini CLI is not installed on this machine.
1. **Tool surface (new, P0 class):** with today's flags `-p --permission-mode default --disallowedTools Bash,WebFetch,WebSearch,Edit,MultiEdit,Write,NotebookEdit` the CLI still exposes `Task, CronCreate, CronDelete, CronList, DesignSync, EnterWorktree, ExitWorktree, ListAgents, LSP, PushNotification, RemoteTrigger, ReportFindings, ScheduleWakeup, SendMessage, Skill, TaskStop, ToolSearch, Workflow` besides `Glob, Grep, Read`. The user's hooks (SessionStart) and plugins also run. Fix: allow-list with `--tools Read,Grep,Glob` (verified: init then reports exactly those three). `--tools ""` gives no tools at all (verified).
2. **Billing trap (A2) confirmed:** with `ANTHROPIC_API_KEY` set, `claude auth status` reports `authMethod: "api_key", apiKeySource: "ANTHROPIC_API_KEY"` and the run's `system/init` reports `apiKeySource: "ANTHROPIC_API_KEY"`. On the subscription, `system/init.apiKeySource` is `"none"` and `auth status` reports `authMethod: "claude.ai"`, `subscriptionType`, `planTier`. **`auth status` JSON also contains `email`, `orgId`, `orgName`: never display, store or log those.** Stderr warns "claude.ai connectors are disabled because ANTHROPIC_API_KEY … takes precedence".
3. **Error shape (A10):** a bad key gives an `assistant` event with top-level `error: "authentication_failed"`, `message.model: "<synthetic>"`, text "Invalid API key · Fix external API key", then `result` with `is_error: true`, `subtype: "success"`, `api_error_status: 401`, `terminal_reason: "api_error"`, exit code 1. Today's parser prints that synthetic text as the reply.
4. **Missing session (A7):** `--resume <unknown uuid>` exits 1, stderr "No conversation found with session ID: …", `result.subtype: "error_during_execution"`, `result.errors: ["No conversation found with session ID: …"]`.
5. **Sessions (A7) work:** `--session-id <uuid>` on turn 1 then `--resume <uuid>` on turn 2 recalled turn 1. `--no-session-persistence` accepted. Sessions are stored per working directory (cwd = vault).
6. **System prompt file (A16):** `--append-system-prompt-file <file>` works (a 0600 temp file). Note `--system-prompt-snapshot` defaults to on: the system prompt recorded on a session's first request is reused verbatim on every resume, so per-turn fresh context must travel in the user message, not the system prompt.
7. **Read deny (A8):** permission rules `Read(./.obsidian/**)`, `Read(./Private/**)` block reads ("File is in a directory that is denied by your permission settings."). Reads outside the vault are refused in `-p` ("requested permissions … you haven't granted it yet"). Passing rules through a temp `--settings <file>` JSON (`{"permissions":{"deny":[…],"allow":[…]}}`) works together with `--setting-sources user`, including folder names with spaces, commas and parentheses; use the file, not argv.
8. **Writes (A1) confirmed dangerous:** `--permission-mode acceptEdits` wrote `.obsidian/evil2.js` without any prompt. Safe design verified: `--permission-mode default --permission-prompts none --tools Read,Grep,Glob,Edit,Write` plus settings `allow: ["Edit(./Projects/**/*.md)","Write(./Projects/**/*.md)"]`, `deny: ["Edit(./.obsidian/**)","Write(./.obsidian/**)", …]` wrote only `Projects/new.md`; `Other/x.md` and `Projects/evil.js` were refused ("requires approval … no approval surface"), `.obsidian/evil.js` denied.
9. **Denials and rate limits (A14):** `result.permission_denials[]` lists `{tool_name, tool_use_id, tool_input}`. A `rate_limit_event` arrives with `rate_limit_info: {status, resetsAt, rateLimitType, utilization…}`. Tool results come back as `user` events with `tool_result` blocks.
10. **Codex (A8, A9):** `codex login status` prints "Logged in using ChatGPT" (exit 0). A vault-planted `.codex/config.toml` with an MCP server command did **not** run (untrusted project). `--sandbox read-only` **can read files outside the vault** (it ran `sed` on a file elsewhere on disk). Codex has `--ephemeral` (no session files) and `--ignore-user-config`; hooks need persisted trust. Event shapes: `thread.started{thread_id}`, `turn.started`, `item.started/completed` with `command_execution{command, aggregated_output, exit_code, status}`, `agent_message{text}`, `turn.completed{usage:{input_tokens, cached_input_tokens, output_tokens, reasoning_output_tokens}}`; stderr "Reading prompt from stdin...".
11. Claude `--permission-mode` help lists `acceptEdits, auto, bypassPermissions, manual, dontAsk, plan`; `default` is still accepted (init reports `permissionMode: "default"`). `--restricted` exists (removes code-running tools, ignores user/project/local settings, confines file tools to working dirs).

## Owner decisions taken on the audit's recommendation (reversible; reported at close-out)
- A2: "Use the CLI's own login only" ships **on** by default.
- A3: wording changes as recommended; asking Anthropic for clarity before a directory submission stays with the owner.
- A12: stay on the raw CLI, no SDK, no runtime dependency.
- A24: decided per surface in docs/architecture/decisions.md; the enhancements list asks for fork-from-message, tabs, images and inline edit, so those are built.

## Blocked on owner / live (not dispatched)
- Gemini CLI live checks (A9, A13, A18 version floor): Gemini CLI is not installed here.
- Windows live checks (A19, A20): no Windows machine.
- Inside-Obsidian end-to-end confirmation of each `[live]` item.
- Community directory submission (outward action).

## Waves
- **W0 contracts** (serial, O, job worktree): split `src/providers/cli.ts` into `src/providers/cli/*` behind the same barrel; shared CLI types; settings keys; `LLMRequest` fields; `ProviderOverride.purpose`; new `CliProvider` run-options signature; one context-window table. No behaviour change.
- **W1** (parallel, worktrees): T1 CLI launch & safety (O) · T2 CLI output, errors, fixtures (O) · T3 settings/onboarding/discovery/status (S) · T4 chat pipeline, sessions, activity rows (O) · T5 quality, CI, smoke script, decisions, security docs (S).
- **W2**: i18n scaffold, fork + tabs, image attachments, inline edit with diff, Gemini structured-output wiring.
- **Close-out**: full verification, acceptance re-run, docs index.

## Entries
Format: id · tier · wave · owns · status · strikes.

### Wave 0
| id | tier | owns | status |
|---|---|---|---|
| C1 CLI module split + contracts | O | `src/providers/cli.ts`, `src/providers/cli/**`, `src/providers/provider-interface.ts`, `src/providers/models.ts`, `src/chat/history.ts`, `src/settings.ts` (interface, defaults, migration only), `src/credentials.ts`, `src/__tests__/providers/cli*.test.ts`, `src/__tests__/settings-migration.test.ts`, `src/__tests__/credentials.test.ts`, `docs/api/cli-providers.md`, `docs/infra/environment.md` | done |

Wave 0 result: 69 files / 1532 tests, typecheck and lint clean (Main re-ran all three). Main additions: CLI write policy also requires the master `allowAgentWrites` switch; contract stubs `describeCliError(code, kind, ctx)` (cli/errors.ts, T2 implements), `notFoundHint(kind, requestedName, platform)` (cli/binary.ts, T3 implements), `ChildEnvOptions.loginOnly/extraEnv` (cli/env.ts, T1 implements); eslint exception for `DEFAULT_VAULT_CONFIG_DIR`. Known gap carried to T3: the settings path field still writes legacy `cliPath`.

### Wave 1 — dispatched 26-11-21 (worktrees from d53e6b6; sub-agents write code only, Main runs all checks)
| id | covers | tier | owns (summary) | status |
|---|---|---|---|---|
| T1 CLI launch & safety | A1, A2 (env), A7 (provider), A8 (Claude deny), A9, A13 (docs), A16, A17 (env cap), A19, A21 (cli docs) | O | cli/{args,env,run,windows,prompt,run-files}.ts, provider-interface.ts, cli.test.ts, cli-args/cli-run tests, docs/api/cli-providers.md (+cli-permissions.md) | done |
| T2 CLI output & errors | A2 (detect), A10, A11 (fixtures), A13 (init), A14 (parser), A18 (parser), A22 (model) | O | cli/{parsers,errors}.ts, providers/errors.ts, cli-parsers/errors/cli-fixtures tests, fixtures/cli/**, docs/api/cli-output.md, llm-providers.md (errors) | done |
| T3 settings, discovery, status | A1 (UI), A2 (UI), A3, A4, A5, A6, A8 (UI), A15 (UI), A17/A22 (hints), A20 (exe), env box, troubleshooting page | S | settings.ts, credentials.ts, welcome-modal, getting-started, sidebar/onboarding, cli/{binary,status}.ts, models.ts, health.ts, chat/pricing.ts, main.ts # grant, README # grant, their tests, docs infra/state/ui, docs/user/cli-troubleshooting.md | done |
| T4 chat pipeline | A1 (purpose), A7 (sessions), A10 (retry), A14 (rows), A15 (scout), A17, A22 (chip), billing badge | O | src/chat/** (not pricing), chat-store, bar-chat, sidebar-view, context-scout, skill-runner, styles.css # grant, their tests, docs storage/data-flow/ui-system/context-engine/theming | done |
| T5 quality & docs | A8 (docs), A11 (spawn test, smoke), A12, A13 (watch), A21, A23 (CI, CodeQL, audit, a11y), A24 (decisions), directory checklist | S | scripts/fake-cli/**, scripts/smoke-cli.mjs, cli-spawn test, smoke/**, a11y/**, .github/** # grant, package.json # grant (scripts), testing.md, RELEASING.md, SECURITY.md, external-services.md, decisions.md | done |

Wave 1 result: all five merged (T1–T5); Main fixes: resume turns carry the full history so a lost CLI session can be replayed (contract gap found by T4), test mocks for getProviderFor, lint (window.crypto, settings-folder wording), shared exports for run-files/status, docs index. Live after merge: `npm run smoke:cli` passed for Claude Code 2.1.329 (subscription) and Codex 0.169.0 (subscription via login status); discovery found both CLIs with a Dock-style PATH (`/usr/bin:/bin:/usr/sbin:/sbin`).
Live finding 12 (26-11-21, Codex 0.169): `CODEX_API_KEY` in the environment makes `codex exec` bill that key while `codex login status` still says ChatGPT; `OPENAI_API_KEY` is ignored by `codex exec`. Login-only strips both; the status card now reports the Codex key (W2e).

### Wave 2 — dispatched together on the owner's "speed up" (base 23fb305; code only, Main checks)
| id | covers | tier | status |
|---|---|---|---|
| W2a translation scaffold (en + de, parity test) | A23 i18n, enhancement | S | done, merged |
| W2b sidebar tabs + fork from message | A24, enhancements | O | done, merged |
| W2c inline edit with diff (API providers) | A24, enhancement | S | done, merged |
| W2d image attachments (vision API providers) + cliLastModel bookkeeping | A24, A22, enhancements | O | done, merged |
| W2e CLI follow-ups: Gemini structured output wiring, Codex key detection, init tool-list check (fail closed), permission_denied events | A18, A2, A13, A14 | S | done, merged |
| W3 integration glue (image picker in chat, styles, docs, README, CHANGELOG) | hotspot requests | S (sole agent) | done |
Main fixes: model suggestions read plugin settings (Main's own slip), a racy inline-edit cancel test, tab restore at startup.

## Close-out (26-11-21)
Final verification on the integrated branch (Main, under the lock): typecheck 0 errors, lint 0 problems, 91 test files / 2017 passed, 5 skipped (opt-in smoke), production build OK (main.js restored to base, not committed). Acceptance commands from every return are covered by the full run. Task list: 43/47 ticked.
Still open: A18 and the Gemini enhancement ([live]: Gemini CLI not installed here), A20 ([live]: never run on Windows; the Windows/macOS CI job has not run because the branch is local only), community directory submission ([owner]).
Pre-existing, not this job: `npm run check-version` fails because versions.json maps 0.2.2 to minAppVersion 1.0.0 while manifest.json says 1.4.4.
Owner decisions taken on the audit's recommendation (reversible): login-only default on; subscription wording; raw CLI, no SDK; A24 surfaces built per decisions.md.
