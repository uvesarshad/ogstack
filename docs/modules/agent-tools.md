# Agent Tools and Agent Loop

> Scope: The vault tools an agent skill can call, the write gate, privacy filtering, output caps, and the provider-neutral tool-use loop that runs them.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
Agent skills (`agent: true` in the SKILL.md frontmatter) run a tool-use loop. `runAgent` (src/agent/run-agent.ts) picks the provider; `runClaudeAgent` (src/agent-loop.ts) is the Claude entry point it delegates to. Both drive one shared loop (src/agent/loop.ts) that streams each round, runs the tools the model asks for through `executeVaultTool` (src/tools/vault-tools.ts), and feeds the results back until the model stops. Tool input comes from the model, and the model may be steered by text inside notes (prompt injection). Every tool therefore treats its input as untrusted and fails closed.

AGENT NOTE: native tool calling works for claude, openai, grok, gemini and ollama (`supportsNativeTools`). CLI providers do not go through these tools (see A51 in the audit): `runAgent` returns an `unsupported_provider` error event for them. In chat, `claude-cli` and `gemini-cli` answer by plain streaming because the CLI is its own agent (no ogstack tools, no write gate, no approval dialog); `codex-cli` falls back to plain chat with a notice.

## Files
- src/tools/vault-tools.ts: tool schemas (`VAULT_TOOLS`), `resolveTools`, `validateToolInput`, `executeVaultTool`, and the read tools.
- src/tools/write-gate.ts: `checkWritePath`, `gatedWrite`, snapshots, `confirmWrite` handling.
- src/tools/tool-paths.ts: `normaliseVaultPath` and folder helpers (pure, no App access).
- src/agent-loop.ts: `runClaudeAgent` and re-exports (`buildPriorMessages`, `AgentEvent`, caps). Source-compatible entry point for callers.
- src/agent/types.ts: `AgentEvent`, `AgentCommonArgs`, `ClaudeAgentArgs`, `AgentRunArgs`.
- src/agent/shared.ts: caps, `buildPriorMessages`, usage maths and `runToolCalls`, the one guarded tool executor (allow-list, validation, write gate, privacy, caps).
- src/agent/loop.ts: `runAgentLoop(args, adapter)`, the provider-neutral loop.
- src/agent/run-agent.ts: `runAgent`, `supportsNativeTools`. src/agent/runtime.ts: `resolveSkillRuntime`.
- src/agent/adapters/: `openai.ts` (OpenAI and Grok), `gemini.ts`, `ollama.ts`, plus `schema.ts` (schema conversion) and `stream.ts` (`streamWithMachine`, `WireMachine`).
- src/privacy.ts: `isExcluded` / `isExcludedPath` (shared with context and mentions; frozen contract).

## Tools
| Tool | Kind | Input | Notes |
|---|---|---|---|
| read_note | read | path | Capped at 12,000 chars. Neutral error when missing or excluded. |
| list_notes | read | folder?, offset?, limit? (1-500, default 200) | Newest first. Folder match is case-insensitive. Paged. |
| search_vault | read | query (1-200), folder?, offset?, limit? (1-50, default 20) | Matches path or content, newest first. Paged. Capped at 4,000 chars. |
| get_active_note | read | none | Capped at 12,000 chars. Excluded active note reads as unavailable. |
| get_backlinks | read | path | From `metadataCache.resolvedLinks`; excluded sources dropped. |
| get_outgoing_links | read | path | Resolved links (excluded targets dropped) plus unresolved names. |
| get_tags | read | path?, offset?, limit? | One note's tags, or vault-wide counts. Inline and frontmatter tags. |
| write_note | write | path, content (1-200,000) | Write gate below. |
| append_note | write | path, content (1-200,000) | Write gate below. Creates the note if missing. |

`resolveTools(null | [])` returns every tool (existing skill semantics). Unknown names in a skill's allow-list are dropped. The agent loop executes only names that survived `resolveTools`. Anything else gets an `is_error` tool_result ("not available to this skill") and is never run. `executeVaultTool` also accepts `allowedToolNames` as a second check.

## Input validation
`validateToolInput` checks every call against its schema before running it:
- the input must be a JSON object, and every required field must be present;
- strings must be strings, within `minLength` / `maxLength`;
- integers must be integers, within `minimum` / `maximum`;
- extra keys are ignored (never read).

A failure returns `ERROR: invalid input for <tool>: …` and nothing runs. A missing or empty `content` can never write an empty file.

AGENT NOTE: the bounds in `VAULT_TOOLS` are sent to the API and also enforced locally. Change them in one place.

## Paths
`normaliseVaultPath` handles every model-supplied path. It refuses:
- non-strings, empty paths, and paths over 512 chars;
- control characters;
- absolute paths (`/x`, `~/x`, `C:\x`, `\\server`);
- `.` and `..` segments;
- any dot-prefixed segment (`.obsidian`, `.git`, dotfiles);
- segments that start or end with a space, or end with a dot;
- the characters `: * ? " < > |`.

Backslashes become `/` and repeated slashes collapse. Read tools apply the same rules, so `.obsidian/…` (where API keys live) is never readable.

## Privacy (A32/A49)
A note is visible to tools only if it is `.md`, not under a hidden folder, and not excluded by `isExcluded` (`excludeFolders`, or a truthy frontmatter flag `excludeFrontmatterKey`, which defaults to `private`). Excluded notes are:
- left out of `list_notes`, `search_vault`, `get_tags`, backlinks and outgoing links (their content is never read);
- refused by `read_note` and the link tools with the same neutral error as a missing note (`ERROR: note not found or not accessible: <path>`);
- hidden from `get_active_note`.

The frontmatter flag applies even when the caller passes no privacy options.

## Write gate (A50)
`write_note` / `append_note` run these checks in order. Any failure refuses the write.
1. `allowWrites` (settings.allowAgentWrites) must be true.
2. The input is valid, and `content` is a non-empty string.
3. The path normalises (see Paths) and ends in `.md`.
4. The path is not inside `_agent/` (skills, chats, snapshots). A planted `_agent/x/SKILL.md` would otherwise be loaded as a command.
5. The path is not inside the snapshot folder.
6. The note is not excluded by privacy rules (folder, or the existing note's frontmatter flag).
7. The path is inside one of `allowedWriteFolders`, matched case-insensitively. **An empty list refuses every write** and asks the user to configure folders. `/` means the whole vault (rules 3-6 still apply).
8. If `confirmWrite` was passed, it is called with `{ path, before, after, mode }`, where `before` is null for a new note. Resolving anything other than `true`, or throwing, refuses the write. Chats always pass one: the diff dialog (`modalWriteConfirmer`, src/chat/write-approval.ts) shows path, create/overwrite/append and a line diff, and approves only on "Allow write"; Deny, Escape, closing it, or stopping the turn refuses. Callers that pass none (tests, scripts) get no approval step.
9. If the note changed, appeared or disappeared while the confirmation was open, nothing is written.
10. Before an overwrite or append of an existing note, the previous content is saved as `<snapshotFolder>/<ISO time>__<path with / as __>.snapshot.md`. If the snapshot fails, nothing is written.

`snapshotFolder` defaults to `_agent/snapshots`. It may not be `_agent` itself, because flat `_agent/*.md` files load as skills. Snapshot names never end in `/SKILL.md`. An invalid snapshot folder refuses writes.

AGENT AVOID: adding fallbacks that "fix" a bad path. Refuse, and let the model retry.
AGENT NOTE: whether `..` or symlinks escape the vault in real Obsidian **needs a live check**. Here `..` is refused before any vault call.

## Agent loop (src/agent/loop.ts, src/agent-loop.ts)
`runClaudeAgent(args)` and `runAgent(args)` take the same arguments (`runAgent` adds `provider` and `ollamaHost`; a blank `model` means the provider default). Optional ones:
- `excludeFolders`, `excludeFrontmatterKey`, `allowedWriteFolders`, `confirmWrite`, `snapshotFolder`: passed through to the tools;
- `maxCumulativeToolChars` (default 120,000; clamped to 1,000-1,000,000);
- `maxOutputTokens`: output cap (Claude, Gemini `generationConfig`, Ollama `num_predict`). Not sent to OpenAI or Grok (see llm-providers.md);
- `maxRunTokens` (settings.agentMaxRunTokens): see Per-run cap;
- `priorMessages` entries may carry `toolCalls` (the `ToolCall` shape from chat-store.ts).

Rounds and limits:
- Round cap: `maxRounds` (default 10, hard ceiling 40).
- A round finishes cleanly only when the provider sent a `stop` event.
- Text from separate rounds is separated by a `"\n\n"` text_delta.

### Events (`AgentEvent`)
- `text_delta {text}`
- `tool_call {id, name, input}`
- `tool_result {id, name, output, isError, input, durationMs, round}`: full details for an expandable UI.
- `usage {usage, round}`: passed through from the provider.
- `warning {code, message}`: code is one of:
  - `max_tokens`: the reply hit the output cap;
  - `tool_budget`: the cumulative cap was reached;
  - `refusal`;
  - `stop_reason`: any other non-clean stop.
- `error {message, code?}`: code is one of:
  - `api_error`: the request threw;
  - `stream_error`: the provider yielded an in-stream `error` event;
  - `stream_incomplete`: the stream ended with no `stop`;
  - `truncated_tool_call`: `max_tokens` arrived while a tool call was pending, so it was not run;
  - `no_tool_call`: stop reason `tool_use` but no call arrived;
  - `round_limit`;
  - `tool_budget`;
  - `run_cap`: the per-run token cap was exceeded (also carries `usage`);
  - `unsupported_provider`: `runAgent` was given a CLI provider.
- `done {stopReason, rounds, usage, toolChars, totalTokens?}`: emitted only on a clean finish, including after a `max_tokens` warning on plain text. `usage` is summed across rounds (per round, each field takes the max it reported); `totalTokens` is input + output across the run.

The UI must treat a run that ends without `done` as incomplete.

### Per-run cap
`maxRunTokens` (> 0; unset, 0, negative or NaN = unlimited) stops the run with error `run_cap` as soon as input + output tokens across all rounds exceed it, checked on every usage event and after each round. Cache tokens are not counted (providers disagree on whether they are inside the input count). A dollar cap is not implemented: there is no price table.

### Cut-off tool calls (A30)
A `tool_use` event carrying a string `inputError` (an optional field a provider may add when its JSON failed to parse), or a non-object `input`, is never executed. It gets an `is_error` tool_result. A call whose input fell back to `{}` fails validation when the tool has required fields.

### Output caps (A65)
- Each tool result is capped at 16,000 chars (the tools cap themselves lower).
- Total tool output per run is capped by `maxCumulativeToolChars`. The result that crosses the cap is truncated, a `tool_budget` warning is emitted, and the model is told in-band to stop calling tools and answer. If it calls tools again, the run ends with error `tool_budget`.

### History rebuild (A10)
`buildPriorMessages(prior, { toolNames?, outputCap?, totalCap? })` is pure. Exported for tests.

An assistant message whose `toolCalls` all meet these conditions becomes `assistant[tool_use…]`, then `user[tool_result…]`, then `assistant[text]`:
- each has a valid id (`[A-Za-z0-9_-]{1,128}`), unique across the history;
- each names a tool available now;
- each has an object `input`.

Outputs are truncated to 2,000 chars each, and replayed tool data totals at most 24,000 chars. Otherwise the message degrades to `[Notes already read: a.md, … . Other tools used: …]` ahead of the reply text. Empty messages are dropped and repeated roles merged, so tool_result blocks always directly follow their tool_use.

## Provider adapters (src/agent/adapters/)
The loop keeps history in the Anthropic block shape. An adapter converts it to its wire format, streams one round through the shared stream core, and yields neutral events (`text`, `tool_use`, `usage`, `error`, `stop`). A `WireMachine` (pure `feed(json)` / `end()`) does the parsing, so recorded streams are testable without a network. Adapters never run tools.
- OpenAI and Grok: `delta.tool_calls` fragments keyed by `index` (id and name first, then argument text), assembled at stream end. `finish_reason` `tool_calls` (or `stop` with calls) maps to `tool_use`, `length` to `max_tokens`, `content_filter` to `refusal`. Arguments that do not parse become `inputError` (never run). Missing ids become `call_<n>`.
- Gemini: `functionDeclarations` (schema trimmed to type/description/properties/required/enum/items); `functionCall` parts arrive whole; results go back as `functionResponse` parts. `thoughtSignature` rides along as opaque `providerData` on the tool_use block and is echoed back. Safety-type finish reasons and blocked prompts are errors.
- Ollama: `/api/chat` with `tools`; `tool_calls` arrive whole with object arguments and no ids. HTTP 400 "does not support tools" becomes `OllamaToolsUnsupportedError` (a plain message naming the model). `num_ctx` is sized from messages plus tool definitions.
- Error messages name the provider (`label`: Claude, OpenAI, Grok, Gemini, Ollama).

Images: `AgentCommonArgs.userImages` and `AgentPriorMessage.images` carry neutral image blocks (user turns only) through the loop; each adapter converts them to its wire shape (see docs/api/llm-providers.md, Image attachments). Tools never see images.

AGENT NOTE: put security logic in `runToolCalls` (shared.ts) only; never in an adapter.
AGENT UPDATE: adding a provider = a WireMachine + adapter, a case in `runAgent`, and fixtures in src/__tests__/agent-adapters.test.ts.

## Skill overrides
`resolveSkillRuntime(settings, skill)` (src/agent/runtime.ts) applies a skill's frontmatter `provider`, `model` and `max_output_tokens` over settings and returns `{provider, model, apiKey, ollamaHost, maxOutputTokens, maxRunTokens, overridden}`. The key and saved model come from the overridden provider, never the main one. An unknown provider throws a clear error. The chat path (`streamAgent` in src/chat/turn-runner.ts) passes its result to `runAgent`; `runSkill` (auto-insert runner) uses it for plain streaming.

## Update Triggers
- A tool is added, removed or re-parameterised in src/tools/vault-tools.ts.
- Any write-gate or path rule changes (src/tools/write-gate.ts, src/tools/tool-paths.ts).
- An `AgentEvent` variant, cap, or loop stop rule changes in src/agent/ or src/agent-loop.ts.

AGENT UPDATE: update docs/modules/agent-tools.md and the tools section of docs/modules/skill-system.md when tools, the write gate, caps, or agent events change.

## Related Docs
- docs/modules/skill-system.md — skill loading and the `_agent/` folder layout.
- docs/api/llm-providers.md — the Claude stream events the loop consumes.
- docs/infra/environment.md — the settings these options come from.
