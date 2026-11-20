# CLI Output: replies, run info, activity and errors

> Scope: How src/providers/cli/parsers.ts turns what the Claude Code, Codex and Gemini CLIs print into reply text, run info (billing, model, version, session, rate limit), activity rows and classified errors, and how src/providers/cli/errors.ts turns an error code into plain-language text. Recorded transcripts that pin this behaviour.
> Rendering context: Client (Electron, Node child_process output)
> Project tier: 3
> Last updated: 2026-11-21

## Overview
Each run gets one `OutputParser` (`createOutputParser(kind)`). `CliProvider` (run.ts) pushes stdout chunks into it and reads back:
- `push` / `flush`: reply text, streamed.
- `runInfo()`: `Partial<CliRunInfo>`; `{}` until the CLI reported something. Includes `kind` once anything is known.
- `drainActivity()`: new `CliActivity` rows since the last call (each returned once, `time` = `Date.now()` when parsed).
- `fatalError()`: the CLI's own failure text (raw; redact before showing). `diagnostics()`: non-fatal lines that explain an empty reply.
- `errorCode()`: `CliErrorCode` for an in-band failure, else `undefined` (never set on a successful run).
- `usage()`, `stopReason()`.

AGENT SEE: docs/api/cli-providers.md (flags, lifecycle, how run.ts builds `CliError`).

## Claude Code (`--output-format stream-json --verbose --include-partial-messages`)
| Event | Used for |
|---|---|
| `system/init` | `version` ← `claude_code_version`; `model`; `sessionId` ← `session_id`; `capabilities` ← `tools` (the tool list the CLI really has; also kept for `initTools()`, which run.ts checks against the allow-list, A13); `apiKeySource` and `billing`; `cwd` (to make tool paths vault-relative; not exposed) |
| `stream_event` `message_start` | separator between messages; model; message id for thinking rows |
| `stream_event` `content_block_start` (thinking) | one "Thinking" row per message |
| `stream_event` `text_delta` | reply text, token by token |
| `stream_event` `message_delta` | stop reason (`max_tokens` → `max_tokens`, else `complete`) |
| `assistant` | model actually used (last non-`<synthetic>` message wins over init); `tool_use` blocks → "tool" rows; text when no deltas arrived; top-level `error` and `api_error_status` |
| `user` | ignored (tool results; may hold note text) |
| `rate_limit_event` | `rateLimit {status, resetsAt (ms), utilization 0..1, type}`; utilization from `unifiedWindows[rateLimitType]`, else the highest window |
| `system/api_retry` | "retry" rows: "Retrying (2/10)", detail "in 4s · overloaded" |
| `system/permission_denied` | "denied" row (tool name + path), deduplicated against `result.permission_denials` |
| `system/hook_*`, `status`, `thinking_tokens` | ignored |
| `result` | usage; `permission_denials[]` → "denied" rows (skipping ones already shown from events); `is_error` / `subtype: error_*` → `fatalError` (`result`, else `errors[]`); session id only from a successful result |

`<synthetic>` messages are the CLI's own notices (e.g. "Invalid API key · Fix external API key"). Their text is never reply text: it becomes `fatalError()` when the run failed and `diagnostics()` otherwise, and a `result` repeating it is not used as the fallback reply.

### Billing (A2)
`apiKeySource` → `billing`: `"none"` → `subscription`; `"apiKeyHelper"` → `helper`; an env-variable name (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`) or any other key-like source → `api-key`; anything else → `unknown`. `served_by_anthropic: false` → `cloud`. Verified live on 2.1.329: subscription runs report `"none"`, a key in the environment reports `"ANTHROPIC_API_KEY"`.

## Codex (`exec --json`)
| Event | Used for |
|---|---|
| `thread.started` | `sessionId` ← `thread_id` |
| `item.*` `agent_message` | reply text (deltas, or the completed item) |
| `item.started/completed` `command_execution` | "command" row, label "Command", detail = the command with Codex's `/bin/zsh -lc '…'` wrapper removed (output never shown) |
| `item.*` `file_change` | "file" row, detail = changed paths |
| `item.*` `reasoning` | "thinking" row (content never shown) |
| `item.completed` `error`, `error` | `diagnostics()` |
| `turn.completed` | usage |
| `turn.failed` | `fatalError()`; `errorCode()` from its text |
Codex reports neither the model nor the billing method in its events. Legacy `{msg:{…}}` events are still parsed (`session_configured` gives model and session).

## Gemini CLI (stream-json, A18)
`createGeminiStreamJsonParser()` reads `--output-format stream-json`: `init {session_id, model}`, `message {role, content, delta?}` (assistant only; a whole message repeating streamed deltas is skipped), `tool_use {tool_name, tool_id, parameters}` → "tool" rows, `tool_result` with `status: error` and a denial message → "denied" rows, `error {severity, message}` → diagnostics, `result {status, error?, stats}` → usage, stop, fatal error. If no JSON line arrives at all, the plain output is used as the reply.
`geminiSupportsStreamJson(helpText)` is true when `--help` lists `--output-format` and `stream-json`.
`createOutputParser("gemini-cli", { geminiStructured: true })` returns this parser; without the option it is the plain-text parser. run.ts sets the option (and adds `--output-format stream-json` to argv) only when the `--help` probe found support (cli-providers.md, "Gemini structured output").
AGENT NOTE: the schema comes from the Gemini CLI source (packages/core/src/output/types.ts); Gemini CLI is not installed on the dev machine, so it is not checked against a live run. Expect to adjust it after the first live recording.

## Activity rows
- `tool`: label = tool name; detail = a short summary of *where* it looked: `pattern`/`glob`/`query`, then `file_path`/`path`/… made vault-relative ("todo in Notes"). Content fields (`content`, `new_string`, …) are never read.
- `denied`: tool name + path, from a `system/permission_denied` event or `result.permission_denials` (Claude), or a denied Gemini tool result. Claude's two sources describe the same refusal, so a denial is shown once: matched by `tool_use_id`, or by tool name plus path when an event has no id. The event is read tolerantly (fields `tool_name`/`tool`, `tool_use_id`, `tool_input`/`input`, at the top level, under `denial`/`permission_denial`, or as a `denials` list) because its exact shape has only been seen in passing, not recorded.
- `retry`, `command`, `file`, `thinking` as above; thinking rows say "Thinking" and nothing else.
- Every label and detail is whitespace-collapsed, secret-redacted (`redactSecrets`) and at most 120 characters (`ACTIVITY_TEXT_MAX`).

## Error codes (A10)
Claude `errorCode()` order: `result.errors` with "No conversation found" → `session_missing`; text saying not logged in / "Please run /login" → `not_signed_in`; "Invalid API key" while `apiKeySource` is `none` → `not_signed_in`; the typed `error` field; then the text classifier; then `api_error_status` (401/403 → `auth_failed`, 429 → usage/rate limit, 529 → `overloaded`); then the last `api_retry` error; then a `rejected` rate-limit state; else `unknown`.

| Claude `error` | Code |
|---|---|
| `authentication_failed`, `authentication_error`, `invalid_api_key`, `permission_error` | `auth_failed` |
| `oauth_org_not_allowed` | `org_not_allowed` |
| `billing_error` | `billing` |
| `rate_limit`, `rate_limit_error` | `usage_limit` on a subscription, else `rate_limit` |
| `overloaded`, `overloaded_error` | `overloaded` |
| `model_not_found`, `invalid_model` | `model_not_found` |

`classifyCliErrorText(text, subscription)` (errors.ts) is the shared text classifier (also usable on stderr): no conversation found → `session_missing`; unknown option → `unknown_option`; not logged in → `not_signed_in`; organisation disabled → `org_not_allowed`; invalid key / 401 / expired token → `auth_failed`; credit / billing → `billing`; usage limit → `usage_limit`; 429 / too many requests → `rate_limit` (or `usage_limit` when `subscription`); overloaded / 529 → `overloaded`; model not found / not supported → `model_not_found`. Codex uses it on `turn.failed` (a ChatGPT login, so 429 = usage limit); Gemini on a failed `result`.
AGENT AVOID: classifying a successful run from stderr: Codex 0.169 prints 401 "token expired" lines on stderr while the turn itself succeeds.

## Plain-language text (`describeCliError(code, kind, ctx)`)
One or two sentences: what happened, then the next step. Sign-in steps: Claude "run `claude` in a terminal and sign in", Codex "run `codex login` in a terminal", Gemini "run `gemini` in a terminal and sign in".
- `not_signed_in`: "<CLI> is not signed in. To fix it, <sign-in step>, then try again."
- `auth_failed` / `billing` on Claude with an env-variable `apiKeySource`: the billing-key trap: "An ANTHROPIC_API_KEY in Obsidian's environment is being used instead of your CLI login; turn on 'Use the CLI's own login only' in Settings → ogstack, or remove the variable." `apiKeyHelper` gets its own sentence. Otherwise: sign-in rejected or expired, sign in again.
- `org_not_allowed`, `rate_limit`, `overloaded`, `model_not_found` (pick another model or leave it blank), `session_missing` (send again for a fresh session; normally retried by run.ts first), `unknown_option` ("may be too old for the safety flags; update it"), `not_found` (install or set the full path), `timeout`, `unknown`.
- `usage_limit`: "It resets at <local time>" when `ctx.resetsAt` (Unix seconds; ms tolerated) is given; time only within 20 hours, else day and time.
- Raw text: only for `unknown`, `model_not_found`, `unknown_option`, `timeout`, `org_not_allowed` and non-trap `billing`, as `The CLI said: "…"` (redacted, max 160 characters).
`unknown` with `ctx.unexpectedTools` is the tool-list safety failure (A13): "<CLI> ignored ogstack's tool restrictions: it offered tools ogstack did not allow (Task, …). ogstack stopped it before anything ran. Update <CLI>, and report this if it still happens after updating."
`describeProviderError` (src/providers/errors.ts) returns a `CliError`'s body as-is (plus its `hint` when the body lacks it), never the status-0 "cannot reach" text.

## Recorded fixtures (A11)
`src/__tests__/providers/fixtures/cli/` holds sanitised real transcripts named by CLI version (Claude Code 2.1.329: plain, read, denied, auth-failed, session-missing; Codex 0.169.0: read, model-not-found; plus one hand-trimmed Claude 2.1.322 init with 18 tools beyond the allow-list, which pins the A13 check), plus `README.md`, `record.sh` (re-record) and `sanitise.mjs`. `cli-fixtures.test.ts` replays each one whole, in 13-character chunks and one character at a time, and asserts text, run info, activity, error code, fatal text and the describeCliError sentence; it also fails if a fixture contains a local path, account field or request id.

## Update Triggers
- A CLI changes its event schema or error texts (re-record, then update parsers.ts and this file).
- A new error code, activity type or billing source.

AGENT UPDATE: update docs/api/cli-output.md, src/__tests__/providers/cli-parsers.test.ts and the fixtures when parsers.ts or the describeCliError texts change; docs/api/cli-providers.md when run.ts's use of them changes.

## Related Docs
- docs/api/cli-providers.md — spawning, flags, lifecycle, trust boundary.
- docs/api/llm-providers.md — `describeProviderError` and the HTTP error mapping.
- docs/overview.md — index.
