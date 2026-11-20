# UI System

> Scope: Floating command overlays, sidebar panel views, chat window binding, turn lifecycle, and editor integrations.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
The UI System governs how users interact with ogstack inside Obsidian: text input, live reply rendering, the ASK answer form, autocomplete popups, and inserting replies back into notes. The same `BarChat` class runs in the floating bar and inside the sidebar.

## Key UI Modules
- BarChat (src/bar-chat.ts): the conversation surface. Owns DOM, input, suggestions, rendering and the send dispatcher. Holds no prompt or skill state.
- OgstackSidebarView (src/sidebar-view.ts): the right-leaf view. Sessions list, a strip of open chat tabs (src/sidebar/tabs.ts) and one embedded BarChat bound to the selected chat or draft.
- src/chat/: pure or window-independent chat logic.
  - asks.ts: ASK parsing, streaming-safe stripping, derived "waiting for answer".
  - ask-ui.ts: the ASK answer form.
  - history.ts: replay history, turn-order normalisation, model-window budgeting.
  - prompt-builder.ts: the per-turn system prompt.
  - session-ops.ts: session metadata and assistant-message writes on ChatStore's public API.
  - turn-registry.ts: per-session in-flight turns and locks.
  - turn-runner.ts: one turn end to end.
  - compaction.ts: safe compaction.
  - render-safety.ts: defang + neutralize model output before/after markdown rendering (A49).
  - context-report.ts: what a turn sent (Context chip), per-session last report and run usage (A31).
  - pricing.ts: approximate USD-per-million-tokens table by model-id prefix; always labelled "estimate".
  - tool-details.ts: expandable tool-call inspector, plus read-only CLI activity rows and the retry status text.
  - cli-session.ts: resumable Claude CLI sessions (resume-or-fresh decision, history hash, context_update) and billing badge / notice text.
  - write-approval.ts: diff-preview dialog for agent writes (A50).
  - note-writer.ts: Insert/Append without navigating, with undo (A78).
  - session-menu.ts: the floating bar's chat picker.
  - fork.ts: "Fork from here" (A24): the pure fork plan and `forkSession` on ChatStore's public API.
  - geometry.ts: floating bar clamping (A79).

## Window binding (A1, A57)
- A window is bound to an explicit session id, or to a draft (`{notePath, noteTitle}`, no file yet). A draft becomes a session on its first message (`onSessionBound` tells the host).
- Floating bar (`followActiveLeaf` true): on note change while visible, and on every `show()`, it re-binds to the active note's latest chat or a draft for it. It never re-binds while busy.
- Sidebar (`followActiveLeaf` false): bound only by `setSession(id)` or `startDraft(path, title)`. Sending never re-resolves the session from the open note. Switching tabs re-mounts the embedded window on the tab's session id; the window's "New chat" calls the host's `onNewChat` (a draft tab) and a fork calls `onFork` (a new tab). Unsent input text is not kept across a tab switch.
- No note open = `SCRATCH_NOTE_PATH` (imported from chat-store.ts). "+ New chat" always starts a draft, so several scratch chats can exist.

AGENT NOTE: never call `getSessionsForNote(...)[0]` on send. Binding happens on show/note change (floating) or by the host (sidebar).

## Turn lifecycle (A9, A17, A28)
1. Send/skill/ASK answer/Retry all go through one dispatcher (`submitUserText` / `rerunLastTurn`).
2. The session lock is taken synchronously with `TurnRegistry.begin(sessionId)` before any await. A draft has no lock until its session exists; the window's own `sending` flag covers that gap.
3. Credentials (`hasCredentials`) and the cloud disclosure (`ensureCloudDisclosure`) are checked for the provider that will really run (`turnRuntime`: the skill's `provider`/`model`/`max_output_tokens` over the settings, A26, with that provider's own key); declining aborts the send.
4. Skill runs store `skillName`, `agentSkillName` and (for scratch chats) `boundNotePath` on the session before the user message is saved.
5. `[[mentions]]` are resolved and their paths added to `session.mentionedPaths`; unresolved/excluded/too-large ones show as warning chips (A24).
6. The user message is saved, then `executeTurn` runs (see docs/architecture/data-flow.md).
7. The lock is released in `finally`. Busy, Stop/Send swap and "waiting-ask"/"error" are derived from the registry and the last stored message, not a stored state field.

- Stop aborts the turn's signal; the UI stays busy until the turn really exits.
- A turn belongs to the registry, not the window. Leaving the sidebar chat (back arrow) only detaches; the reply keeps running and is saved. Re-opening the chat shows the live reply. The sessions list shows "Writing a reply…" meanwhile.
- The floating bar is destroyed only on plugin unload; it then stops all turns, which save partial text as `stopped` with an "Interrupted" note.
- A message that wasn't saved (no key, declined notice, save error) is put back into the input (A29).

AGENT AVOID: storing streaming buffers or AbortControllers on the window; they belong to the TurnJob.

## Rendering
- Reconciled, not rebuilt (A38): unchanged leading messages keep their DOM; changed/removed ones are dropped; new ones are appended. A reply that was just saved is rendered into its streaming bubble in place.
- Each message gets its own child `Component` (added to the loaded BarChat, removed with the message) and the chat's note as `sourcePath` (A77).
- Assistant markdown goes through `renderSafeMarkdown`: `defangMarkdown` (remote image syntax → link, raw HTML escaped except bare formatting tags, code untouched), render, then `neutralizeRendered` (remote media → placeholder with the URL and an Open button; external links lose href and show the URL; url() styles, on* handlers, scripts removed) plus code-block Copy buttons. A MutationObserver re-applies it to late embeds (A49). ASK questions use the same passes.
- Scrolling sticks to the bottom only when the user is within 48 px of it; otherwise a "Jump to latest" pill shows.
- Stored messages render from the session. Assistant status:
  - `error`: a failed bubble (`gstack-bar2-msg-failed`) with the error text.
  - `partial` / `stopped`: content plus a warning line (`gstack-bar2-msg-warning`).
- Turn controls live in a per-message "tail" rebuilt each render, so only the newest turn has them (A78):
  - last user message: Edit (and Retry when no reply follows);
  - failed last reply: Retry; empty last reply: Regenerate;
  - latest reply with text: Insert at cursor / Append / Copy (+ Regenerate when it is the last message).
- Retry/Regenerate drop the trailing assistant message and re-run from the stored user turn (`gstack-bar2-retry-btn`).
- "Fork from here" (A24): every message's tail ends with a Fork button (hidden while a turn runs). `forkSession` creates a chat for the same note titled "<title> (fork)" holding the messages up to and including that one (deep copies: role, content, timestamp, tool calls, status, error text) plus `skillName`, `agentSkillName`, `boundNotePath`, `mentionedPaths` and `followNote`. It never copies `cliSession` (the fork starts a fresh CLI session with a full replay), the pin or the orphan flag. It refuses with a notice while the source chat has a turn in the registry. The floating bar switches to the fork; the sidebar opens it in a new tab.
- Image attachments (src/chat/attachments-ui.ts): the composer has an attach button left of the input, paste into the input and drop on the card. Up to 4 images per message, 5 MB each, PNG, JPEG, GIF or WebP; chips with remove buttons show above the input row. Images go only with typed sends. `submitUserText` checks `imageProblemFor(provider, images)` before anything is saved: a CLI provider (or a type the provider refuses) gets a Notice and the message and images stay in the composer. On save the files go to `_agent/attachments/<session>/` and the message stores their references; sent messages show an "Image N · size" line. The turn runner re-checks before any network call. A send with only images and no text is allowed.
- Edit puts the last user message in the input with a banner; sending removes that message and everything after it (earlier turns, partial/failed included, stay) right before the new text is saved. Only typed sends apply an edit, never ASK answers. Escape or Cancel drops it.
- The live reply is a `gstack-bar2-msg-streaming` bubble updated in place from the TurnJob snapshot. Markdown is rendered into its `gstack-bar2-live-body` at most every 250 ms (`LIVE_RENDER_MS`: first text immediately, then leading + trailing throttle) through the same defang/neutralize passes as stored replies; text that arrived since the last render shows as plain text in `gstack-bar2-live-tail`, so streaming never stalls. Only this bubble is re-rendered, and it becomes the saved message in place. Tools/warnings redraw only when they change, half-written `<ASK` tags are hidden (`stripAsksForStreaming`). `aria-busy` is true on the log meanwhile.
- Tool calls render as `<details>` with full input, stored output, round, duration (kept in memory per tool id) and the snapshot path of a write.
- CLI activity rows (A14): what an agent CLI reports (tool calls, refused actions as "Refused: …", API retries, commands, file changes, thinking) renders as read-only rows in the same inspector, text only. Live from `snapshot.activity` (last 50) while the turn runs, then under the finished reply from memory (`messageActivityFor(session, message time)`); never written to the chat file, gone after a reload. An API retry shows "Retrying… (attempt n)" in the live status line until new reply text arrives (A10).
- The ASK form shows when the last stored assistant message has ASK tags and nothing is running. This works after reloads and in agent chats. Answers go through the normal dispatcher.
- Re-renders are coalesced (one in flight) and skipped when the session's signature (id, message count, updatedAt, busy) is unchanged, so an open ASK form isn't wiped by unrelated store writes.
- After a turn, warnings that weren't saved with the message are shown as status lines under the chat. Examples: history trimmed, agent fallback, skill missing, Scout failure.

## Context chip (A31, A32, A24, A60, A61)
- A chip row under the toolbar: "Context: A + N linked, M dropped, K truncated, J mentions, selection", Refresh (↻), provider · model, the session's skill, mention warnings, and "Last run: tokens in/out · rounds · seconds" from provider usage events.
- The chip shows the newer of the last sent report (built by turn-runner from the prompt builder's result) and a dry-run preview (`previewTurnContext`, no model call, no Scout). A preview runs 250 ms after a bind/show/note change and on Refresh.
- Clicking it opens a panel: the notes sent (truncated/summary/backlink markers), dropped and omitted notes, failed mentions, privacy-withheld count, selection size and remaining budget, plus three toggles: backlinks, "Tag-related notes" and "Same-folder notes" (window state, passed to the turn and the preview as `includeBacklinks` / `includeTags` / `includeFolderSiblings`; src/context-builder.ts implements them).
- The provider · model chip shows the provider the next message will really use (a skill's override wins). For a CLI, when the last run used the same provider and model setting, it shows the model the CLI reported and a badge: "subscription" or "API key" (nothing when unknown). A billing change shows a one-line notice after the reply and is remembered in `settings.cliLastBilling` through the plugin's settings writer (`ChatHostPlugin.scheduleSaveSettings`, else `saveSettings`). Its tooltip, and the run chip's, state the per-million-token prices behind the estimate, or that Ollama is free / CLI providers and unknown models are tokens only.
- Agent runs add "run total X of CAP" (from `done.totalTokens`) when a per-run cap is set; a run stopped by the cap ("run_cap") keeps its partial reply and the spend so far.
- When the chat's note is the active editor, the turn sends its unsaved text and the current selection (a `<selection>` block), so "rewrite this" works on the selected text.
- The run chip reads "tokens · ~$x (estimate)" for priced API models (src/chat/pricing.ts, hand-kept list prices; update it with DEFAULT_MODELS). Unknown models, Ollama and CLI providers show tokens only.

## Input and keyboard
- `settings.sendKey`: "enter" means Enter sends and Shift+Enter is a newline. "mod-enter" means Ctrl/Cmd+Enter sends.
- Enter during IME composition never sends (A40).
- Escape anywhere in the window (container handler, A39): close picker → stop reply → cancel edit → close context panel → hide floating bar. The input stays enabled while a reply streams; focus returns to it after a reply unless the user moved elsewhere.
- Suggestions (A27): `/` opens only at the start of a line, `@` after whitespace, 70 ms debounce. Nothing is highlighted at first: plain Enter sends. Arrows highlight (aria-activedescendant), then Enter applies; Tab applies the highlighted or first entry; Escape closes.
- A85: the input is a combobox wired to the listbox; the conversation is `role=log`; ASK option groups are fieldsets with a legend; Enter on an ASK checkbox toggles it; an all-empty ASK form is not sent.

## Compaction (A7)
- The Compact button or the threshold prompt calls `compactConversation`, which takes the session lock.
- It refuses (with a Notice) in these cases:
  - fewer than 4 messages;
  - `ChatStore.backupSession` returns null or throws;
  - a provider error;
  - an empty summary, or one under 40 characters;
  - the chat changed while summarising.
- On success the history is `[user: "**[Earlier conversation, compacted]**" + summary, ...recent]`.

## Agent chats (A26)
- A sticky agent skill runs `runAgent` (src/agent/run-agent.ts) on every provider with a native tool adapter (Claude, OpenAI, Gemini, Grok, Ollama); the Claude and Gemini CLIs keep their own agent path (plain stream); other providers (codex-cli) answer as plain chat with a notice. `isAgentCapableProvider` (src/credentials.ts) mirrors this.
- Arguments come from `resolveSkillRuntime(settings, skill)`: provider, model, that provider's key, Ollama host, `maxOutputTokens`, `maxRunTokens` (settings.agentMaxRunTokens). Compaction always uses the main provider.

## Agent writes (A50)
- Every agent write passes `confirmWrite` (default: `WriteApprovalModal`: path, create/overwrite/append, +/− line diff). Only "Allow write" approves; Deny, Escape or closing refuses; a stopped turn closes the dialog and refuses. Folder allow-list, path checks and snapshots stay in src/tools/write-gate.ts.

## Editor Integrations (A78)
- Insert at cursor / Append target the session's note (`boundNotePath ?? notePath`) and never change the active leaf:
  - note open in any leaf: that leaf's editor is edited in place (undo with Ctrl/Cmd+Z);
  - not open: written through the vault API (cursor mode appends at the end), with an inline Undo that restores the old text only if the note is unchanged since;
  - scratch chat: the active editor, else the clipboard.
- The outcome shows as an inline status line in the chat.
- `settings.autoInsertReplies` (default off): after a finished `ok` reply the chat appends it to its bound note through the same writer (end mode, no navigation) and shows "Auto-inserted: …" with Undo (or the Ctrl/Cmd+Z hint). It never runs for error/partial/stopped replies, ASK replies, the tool-only placeholder, scratch chats, skills whose own `auto-insert` already writes at the cursor, or notes excluded by `excludeFolders` / the private frontmatter key. Retry and Regenerate insert the new reply again.
- Save to note appends a transcript. Failed placeholders are skipped; partial/stopped replies are marked.

## Update Triggers
- New buttons, action panels or DOM classes in the conversation views.
- Changes to window binding, the send dispatcher, render coalescing or state derivation.
- Changes to suggestion debouncing or keyboard handling.

AGENT UPDATE: update docs/modules/ui-system.md when DOM builders, binding rules, the turn lifecycle, suggestion handling, or editor writers change. Update docs/architecture/data-flow.md when the turn pipeline changes.

## Related Docs
- docs/overview.md — Glossary and tech stack.
- docs/architecture/data-flow.md — Turn pipeline (prompt, history budget, outcomes).
- docs/api/storage.md — Session fields and message status.
- docs/ui/component-library.md — Shared UI elements.
