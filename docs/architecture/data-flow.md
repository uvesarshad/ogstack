# Data Flow

> Scope: Full lifecycle of an AI execution turn from command invocation to final output.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
A request flows from the chat input (or a gs: command), through note-context assembly, out to the LLM, and back into the chat history or the editor. Chat turns are rebuilt from the stored session every time: nothing about the prompt is kept on the window. A turn is one `TurnJob` in the turn registry (src/chat/turn-registry.ts): it holds the session lock, its own abort controller and the live buffers, and keeps running if its window closes.

## Chat turn pipeline (src/chat/turn-runner.ts `executeTurn`)

### Stage 1: Invocation
The user types in BarChat (floating bar or sidebar), runs a skill (`/name` or a gs: command), answers an ASK form, or presses Retry/Regenerate. All paths go through one dispatcher. Images attached in the composer (src/chat/attachments-ui.ts: button, paste, drop; 4 per message, 5 MB each) are saved as vault files and referenced on the user message (docs/api/storage.md). Before the turn starts, the provider that will really run is resolved (`turnRuntime`: the skill's `provider`/`model`/`max_output_tokens` over the settings, that provider's own key), credentials and the cloud disclosure are checked, `[[mentions]]` in the text are resolved and their paths remembered on the session, and the user message is saved. For the binding and locking rules, see docs/modules/ui-system.md.

### Stage 2: Mode from the session (A2, A26)
`resolveTurnMode(session, skills, provider)` reads `agentSkillName ?? skillName`:
- No skill: plain chat with the free-chat prompt.
- Skill: that skill's prompt. A missing skill falls back to plain chat with a warning.
- Agent skill on `claude`, `openai`, `grok`, `gemini` or `ollama` (`supportsNativeTools`): ogstack's own agent loop through `runAgent` (mode `agent-loop`).
- Agent skill on `claude-cli` / `gemini-cli`: plain streaming (mode `cli-agent`). The CLI is an agent itself and does not use ogstack's tools or write gate.
- Agent skill on `codex-cli`: plain chat for that turn (mode `agent-fallback`), with a warning instead of an error.

### Stage 3: Context note and window budget (A3, A15)
- Context note: the active note when `session.followNote`, else `boundNotePath ?? notePath`. Scratch chats have none. A missing note gives a warning.
- Live editor text is used when that note is open in the active editor.
- Model window: `modelWindowFor(provider)` (src/chat/history.ts; a conservative per-provider guess, unrelated to the settings health panel's `contextWindowTokens`).
  - claude: 200k;
  - openai, codex-cli, gemini, gemini-cli: 128k;
  - grok: 131k;
  - ollama: 32k (the provider's num_ctx ceiling);
  - unknown: 32k.
- Output reserve: `settings.maxOutputTokens`, at most a quarter of the window.
- Room for notes = window − output reserve − base prompt − the newest two history messages − 512.

### Stage 4: System prompt (src/chat/prompt-builder.ts, A3–A5, A11, A22)
1. Note budget = `skill.maxTokens ?? settings.maxTokens`, limited only by the window room. There is no hidden clamp.
2. Mentions: `session.mentionedPaths` (newest first) are resolved fresh every turn with `resolveMentionsDetailed`, within the privacy rules. They get half the note budget when there is a context note, the whole budget when there isn't.
3. Note context: `buildVaultContext(app, note, settings, depth, noteBudget, {reservedTokens: mentionTokens, liveText, selection, includeBacklinks, includeTags, includeFolderSiblings, signal})`. The editor's unsaved text and selection are used when the note is open in the active editor; the three include flags come from the context panel toggles.
   - Depth: 2 for free chat, the skill's `maxDepth` for skills.
   - The builder itself emits `<omitted-notes>`, truncation markers and privacy exclusions.
4. Scout (skill chats with `scoutEnabled`; never for free chat or the preview): `scoutContext` + `refillWithScoutResults`. Results are cached per session and keyed by skill + `staleKey`, so Scout re-runs only when the note or its links change. Failures become warnings.
5. Assembly:
   - Skill: `injectVaultContext(skillPrompt, context) + ASK protocol`. This replaces every placeholder or appends the context, and treats `$` literally.
   - Free chat: base + ASK protocol + context, or "(No active note open.)".
   - The mention block is appended. The prompt is never empty.

### Stage 5: History (src/chat/history.ts, A6, A10, A15)
- `getMessagesForReplay(session)` drops failed and empty turns.
- `normaliseTurnOrder` merges consecutive same-role turns and drops leading assistant turns.
- `fitHistoryToBudget(history, window − output − systemPrompt − 512)` keeps the newest turns. The final user turn is always kept. If anything was dropped, the first kept user turn gets an "N earlier messages were left out" marker, and the user sees a warning suggesting Compact.
- Agent turns: `toAgentInput` makes the final user turn the `userMessage` and earlier turns `priorMessages`, with their stored `toolCalls` (rebuilt into tool blocks by the agent loop). A stored `/skill rest` turn becomes `Run skill: /skill` plus the rest.
- Images (src/chat/attachments.ts): each stored attachment counts as `IMAGE_TOKEN_ESTIMATE` (1,600 tokens) in the budget, and merged user turns keep both turns' attachments. Before the window budget (so before the Scout or any provider call), a final user turn with images on a provider that can't take them (`supportsImages` false for every CLI, or a type the provider refuses, `imageProblemFor`) throws a plain error: "Image attachments work with the API providers; <provider> can't receive them." Nothing is sent or stored. On such a provider earlier images are stripped with a one-line warning. After budgeting, `loadMessageImages` reads the kept turns' files (local, no network) and `toLLMMessages(messages, imagesFor)` / `toAgentInput(messages, imagesFor)` attach them as `LLMMessage.images` / `userImages`. Images are user-provided, so the note privacy gate does not apply; the cloud disclosure does.

### Stage 5b: Claude CLI sessions (src/chat/cli-session.ts, A7, A17)
Only for `claude-cli` turns (chat and agent purpose; never side calls). `prior` = the replayed history before the new user message.
- Resume when `session.cliSession` has the same kind, `count === prior.length` and `hash === hash(prompt key + roles/content of prior)` (prompt key = turn mode + the skill's own prompt, so running another skill starts fresh). The request gets `cliSession: {id, resume: true}` and only the new user message. That message is prefixed with `<context_update>…</context_update>` (the prompt builder's `contextText`) only when the context hash differs from `ctxHash`: Claude keeps a session's first system prompt, so fresh context must ride in the user message. Dropped history is not re-budgeted and no "left out" warning appears.
- Otherwise start a new session: `crypto.randomUUID()`, `{id, resume: false}`, full system prompt and budgeted history (Stage 5).
- After an ok/partial reply, `{kind, id: runInfo.sessionId ?? id, count: prior + 2, hash, ctxHash}` is saved with the assistant message (one write). An error, a stop mid-stream or a turn on another provider clears it. A stop before streaming keeps it (the CLI never saw that message).
- Edit-last, Regenerate, Retry, Compact and merges from another device need no special code: they change the history, so the hash no longer matches and the next turn starts a fresh session with a full replay. Windows still hold no state.

### Stage 6: Streaming (A9, A13, A30, A32, A34, A50)
- Plain chat: `getProviderFor(settings, {purpose, provider?, model?}, vaultPath, app.vault.configDir).stream` (provider/model only when the skill overrides them). `purpose` is `agent` for an agent skill on a CLI (mode `cli-agent`), else `chat`; compaction uses `side`. Options:
  - `signal`: the TurnJob's own controller;
  - `maxOutputTokens: settings.maxOutputTokens`;
  - `onStop` (stop reason) and `onUsage` (token counts for the run chip);
  - CLI only: `cliSession` (Stage 5b), `onRunInfo` (merged into `snapshot.runInfo`) and `onActivity` (`snapshot.activity`, last 50; a `retry` sets `snapshot.retry`).
  Text accumulates in a local buffer that is pushed to the job snapshot.
- CLI billing (A2): after the stream, when `runInfo.billing` (subscription, api-key, helper, cloud) differs from `settings.cliLastBilling[kind]`, the new value is stored through `TurnDeps.saveSettings` (the plugin's settings writer) and a one-line notice is added to the turn's warnings. The first value ever seen is silent unless it is an API key.
- CLI model: when the reported `runInfo.model` is a usable name (the settings loader's pattern) that differs from `settings.cliLastModel[kind]`, it is stored the same way (one save covers both changes); model suggestions offer it first.
- Agent: `runAgent` (src/agent/run-agent.ts) with these arguments:
  - `provider`, `apiKey`, `ollamaHost`, `model` from the turn runtime;
  - `signal`, `maxOutputTokens`, `maxRunTokens` (settings.agentMaxRunTokens);
  - `excludeFolders`, `excludeFrontmatterKey`;
  - `allowedWriteFolders`, `allowWrites`;
  - `confirmWrite`: the window's approval callback (the diff dialog by default); a stopped turn closes the dialog and refuses;
  - the skill's `allowedTools`/`maxRounds`.
- Events map onto the snapshot:
  - `text_delta`: appended to the reply text;
  - `tool_call` / `tool_result`: tool lines (with round and duration for the inspector);
  - `usage`: summed into the turn's usage;
  - `warning`: shown live;
  - `error`: becomes the error text;
  - `done`: marks a clean finish (rounds, `totalTokens`). An `error` with code `run_cap` marks a run stopped by the per-run token cap and keeps the spend so far.
- The cloud-provider disclosure has already been accepted before Stage 2 (ui-system.md).

### Stage 7: Outcome and persistence (A6, A13, A14, A30)
`classifyStream` (plain) or the agent rules decide what is stored with `appendAssistantMessage`:
- clean stop with text: status ok (written as no status);
- `max_tokens`, a stream error after some text, a missing stop (`unknown`), or an agent run without `done`: `partial` + `errorText`;
- a thrown provider error: `partial` when text arrived, else `error`. The text comes from `describeProviderError`. Timeouts say the provider stopped responding; there is never a fixed "120s" message;
- an empty reply: an `error` placeholder ("The model returned an empty reply."), which is skipped on replay;
- Stop: `stopped` when text arrived, otherwise nothing is stored. Plugin unload adds an "Interrupted" note;
- agent text empty but tools used: an italic "used tools but wrote no reply" line, so the tool calls stay in replay.
- `plugin.setActivity` reports streaming → done / error / idle (status bar indicator).
- The turn's `ContextReport` (what was sent) and run info (provider, model, usage, rounds, duration, estimated cost, and for CLIs the reported `CliRunInfo`) are kept in memory per session for the chips; they are never written to the chat file. CLI activity rows are kept in memory per reply (`rememberMessageActivity`, keyed by the message time), also never written.
- After the turn, the window may auto-insert the reply (`autoInsertReplies`), and offers Compact when the chat is long.

## Skill runner path (auto-insert)
`skill-runner.ts` serves `auto_insert` one-shot skills run from the command palette (see `runSkillFromCommand` in main.ts; interactive skills and everything else go to the chat). It resolves the skill's runtime (`resolveSkillRuntime`), checks credentials and the cloud disclosure, builds context from the live editor text and selection, optionally runs Scout, streams (provider purpose `agent` for agent skills, else `chat`; `app.vault.configDir` passed) through `output-router.ts` into the editor (inline at the cursor, or a new note, per the skill's `output:` with `settings.outputMode` as fallback), and reports progress via the progress panel or BarChat's `setRunning/setDone/setError` (status lines only; they never lock the chat). It has no agent loop and no mention handling. A per-note mutex stops two inline runs on one note.

## Error Propagation
- Scout failures fall back to metadata scoring and appear as a warning.
- Context-build failures (other than Stop) continue without note context, with a warning.
- Provider retries and timeouts live in the providers (docs/api/llm-providers.md); the chat sees only the final error.
- Errors before the user message is saved show a Notice and restore the input.

## Update Triggers
- The turn pipeline (mode, budget, prompt assembly, history, outcome mapping) changes in src/chat/.
- The BFS, scoring or formatting in context-builder.ts changes.
- New output targets are added to output-router.ts.

AGENT UPDATE: update docs/architecture/data-flow.md when the chat turn pipeline, context builder, providers, or output routing steps change.

## Related Docs
- docs/overview.md — Glossary and tech stack.
- docs/modules/ui-system.md — Window binding, locks, rendering.
- docs/modules/context-engine.md — Deep context logic.
- docs/modules/agent-tools.md — Agent loop events and tool rules.
