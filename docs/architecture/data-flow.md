# Data Flow

> Scope: Full lifecycle of an AI execution turn from command invocation to final output.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-11

## Overview
A request flows from the chat input (or a gs: command), through note-context assembly, out to the LLM, and back into the chat history or the editor. Chat turns are rebuilt from the stored session every time: nothing about the prompt is kept on the window.

## Chat turn pipeline (src/chat/turn-runner.ts `executeTurn`)

### Stage 1: Invocation
The user types in BarChat (floating bar or sidebar), runs a skill (`/name` or a gs: command), answers an ASK form, or presses Retry/Regenerate. All paths go through one dispatcher. For the binding and locking rules, see docs/modules/ui-system.md.

### Stage 2: Mode from the session (A2, A26)
`resolveTurnMode(session, skills, provider)` reads `agentSkillName ?? skillName`:
- No skill: plain chat with the free-chat prompt.
- Skill: that skill's prompt. A missing skill falls back to plain chat with a warning.
- Agent skill on `claude`: the agent loop (`runClaudeAgent`).
- Agent skill on `claude-cli` / `gemini-cli`: plain streaming. The CLI is an agent itself.
- Agent skill on any other provider: plain chat for that turn, with a warning instead of an error.

### Stage 3: Context note and window budget (A3, A15)
- Context note: the active note when `session.followNote`, else `boundNotePath ?? notePath`. Scratch chats have none. A missing note gives a warning.
- Live editor text is used when that note is open in the active editor.
- Model window: `modelWindowFor(provider)` (src/chat/history.ts).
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
3. Note context: `buildVaultContext(app, note, settings, depth, noteBudget, {reservedTokens: mentionTokens, liveText, signal})`.
   - Depth: 2 for free chat, the skill's `maxDepth` for skills.
   - The builder itself emits `<omitted-notes>`, truncation markers and privacy exclusions.
4. Scout (skill chats with `scoutEnabled`): `scoutContext` + `refillWithScoutResults`. Results are cached per session and keyed by skill + `staleKey`, so Scout re-runs only when the note or its links change. Failures become warnings.
5. Assembly:
   - Skill: `injectVaultContext(skillPrompt, context) + ASK protocol`. This replaces every placeholder or appends the context, and treats `$` literally.
   - Free chat: base + ASK protocol + context, or "(No active note open.)".
   - The mention block is appended. The prompt is never empty.

### Stage 5: History (src/chat/history.ts, A6, A10, A15)
- `getMessagesForReplay(session)` drops failed and empty turns.
- `normaliseTurnOrder` merges consecutive same-role turns and drops leading assistant turns.
- `fitHistoryToBudget(history, window − output − systemPrompt − 512)` keeps the newest turns. The final user turn is always kept. If anything was dropped, the first kept user turn gets an "N earlier messages were left out" marker, and the user sees a warning suggesting Compact.
- Agent turns: `toAgentInput` makes the final user turn the `userMessage` and earlier turns `priorMessages`, with their stored `toolCalls` (rebuilt into tool blocks by the agent loop). A stored `/skill rest` turn becomes `Run skill: /skill` plus the rest.

### Stage 6: Streaming (A9, A13, A30, A32, A34, A50)
- Plain chat: `getProvider(settings).stream` with these options:
  - `signal`: the TurnJob's own controller;
  - `maxOutputTokens: settings.maxOutputTokens`;
  - `onStop`.
  Text accumulates in a local buffer that is pushed to the job snapshot.
- Agent: `runClaudeAgent` with these arguments:
  - `getApiKey/getModel(settings, "claude")`;
  - `signal`, `maxOutputTokens`;
  - `excludeFolders`, `excludeFrontmatterKey`;
  - `allowedWriteFolders`, `allowWrites`;
  - the skill's `allowedTools`/`maxRounds`.
  `confirmWrite` is not passed yet.
- Events map onto the snapshot:
  - `text_delta`: appended to the reply text;
  - `tool_call` / `tool_result`: tool lines;
  - `warning`: shown live;
  - `error`: becomes the error text;
  - `done`: marks a clean finish.
- The cloud-provider disclosure has already been accepted before Stage 2 (ui-system.md).

### Stage 7: Outcome and persistence (A6, A13, A14, A30)
`classifyStream` (plain) or the agent rules decide what is stored with `appendAssistantMessage`:
- clean stop with text: status ok (written as no status);
- `max_tokens`, a stream error after some text, a missing stop (`unknown`), or an agent run without `done`: `partial` + `errorText`;
- a thrown provider error: `partial` when text arrived, else `error`. The text comes from `describeProviderError`. Timeouts say the provider stopped responding; there is never a fixed "120s" message;
- an empty reply: an `error` placeholder ("The model returned an empty reply."), which is skipped on replay;
- Stop: `stopped` when text arrived, otherwise nothing is stored. Plugin unload adds an "Interrupted" note;
- agent text empty but tools used: an italic "used tools but wrote no reply" line, so the tool calls stay in replay.
- `plugin.setActivity` reports streaming → done / error / idle.

## Skill runner path (auto-insert)
`skill-runner.ts` still serves `auto_insert` skills from the command palette. It builds context, streams through `output-router.ts` into the editor (inline or a new note), and reports progress via BarChat's `setRunning/setDone/setError`. These are status lines only and never lock the chat.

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
