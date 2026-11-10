# UI System

> Scope: Floating command overlays, sidebar panel views, chat window binding, turn lifecycle, and editor integrations.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-11

## Overview
The UI System governs how users interact with ogstack inside Obsidian: text input, live reply rendering, the ASK answer form, autocomplete popups, and inserting replies back into notes. The same `BarChat` class runs in the floating bar and inside the sidebar.

## Key UI Modules
- BarChat (src/bar-chat.ts): the conversation surface. Owns DOM, input, suggestions, rendering and the send dispatcher. Holds no prompt or skill state.
- OgstackSidebarView (src/sidebar-view.ts): the right-leaf view. Sessions list plus an embedded BarChat bound to one chat or draft.
- src/chat/: pure or window-independent chat logic.
  - asks.ts: ASK parsing, streaming-safe stripping, derived "waiting for answer".
  - ask-ui.ts: the ASK answer form.
  - history.ts: replay history, turn-order normalisation, model-window budgeting.
  - prompt-builder.ts: the per-turn system prompt.
  - session-ops.ts: session metadata and assistant-message writes on ChatStore's public API.
  - turn-registry.ts: per-session in-flight turns and locks.
  - turn-runner.ts: one turn end to end.
  - compaction.ts: safe compaction.

## Window binding (A1, A57)
- A window is bound to an explicit session id, or to a draft (`{notePath, noteTitle}`, no file yet). A draft becomes a session on its first message (`onSessionBound` tells the host).
- Floating bar (`followActiveLeaf` true): on note change while visible, and on every `show()`, it re-binds to the active note's latest chat or a draft for it. It never re-binds while busy.
- Sidebar (`followActiveLeaf` false): bound only by `setSession(id)` or `startDraft(path, title)`. Sending never re-resolves the session from the open note.
- No note open = `SCRATCH_NOTE_PATH` (imported from chat-store.ts). "+ New chat" always starts a draft, so several scratch chats can exist.

AGENT NOTE: never call `getSessionsForNote(...)[0]` on send. Binding happens on show/note change (floating) or by the host (sidebar).

## Turn lifecycle (A9, A17, A28)
1. Send/skill/ASK answer/Retry all go through one dispatcher (`submitUserText` / `rerunLastTurn`).
2. The session lock is taken synchronously with `TurnRegistry.begin(sessionId)` before any await. A draft has no lock until its session exists; the window's own `sending` flag covers that gap.
3. Credentials (`hasCredentials`) and the cloud disclosure (`ensureCloudDisclosure`) are checked; declining aborts the send.
4. Skill runs store `skillName`, `agentSkillName` and (for scratch chats) `boundNotePath` on the session before the user message is saved.
5. `[[mentions]]` are resolved and their paths added to `session.mentionedPaths`; unresolved/excluded ones raise a Notice.
6. The user message is saved, then `executeTurn` runs (see docs/architecture/data-flow.md).
7. The lock is released in `finally`. Busy, Stop/Send swap and "waiting-ask"/"error" are derived from the registry and the last stored message, not a stored state field.

- Stop aborts the turn's signal; the UI stays busy until the turn really exits.
- A turn belongs to the registry, not the window. Leaving the sidebar chat (back arrow) only detaches; the reply keeps running and is saved. Re-opening the chat shows the live reply. The sessions list shows "Writing a reply…" meanwhile.
- The floating bar is destroyed only on plugin unload; it then stops all turns, which save partial text as `stopped` with an "Interrupted" note.
- A message that wasn't saved (no key, declined notice, save error) is put back into the input (A29).

AGENT AVOID: storing streaming buffers or AbortControllers on the window; they belong to the TurnJob.

## Rendering
- Stored messages render from the session. Assistant status:
  - `error`: a failed bubble (`gstack-bar2-msg-failed`) with the error text.
  - `partial` / `stopped`: content plus a warning line (`gstack-bar2-msg-warning`).
- The last turn gets Retry (failed, or a user turn with no reply) or Regenerate (last reply). Both drop the trailing assistant message and re-run from the stored user turn (`gstack-bar2-retry-btn`).
- The live reply is a `gstack-bar2-msg-streaming` bubble rebuilt from the TurnJob snapshot. It shows warnings, tool calls and text with half-written `<ASK` tags hidden (`stripAsksForStreaming`).
- The ASK form shows when the last stored assistant message has ASK tags and nothing is running. This works after reloads and in agent chats. Answers go through the normal dispatcher.
- Re-renders are coalesced (one in flight) and skipped when the session's signature (id, message count, updatedAt, busy) is unchanged, so an open ASK form isn't wiped by unrelated store writes.
- After a turn, warnings that weren't saved with the message are shown as status lines under the chat. Examples: history trimmed, agent fallback, skill missing, Scout failure.

## Input and keyboard
- `settings.sendKey`: "enter" means Enter sends and Shift+Enter is a newline. "mod-enter" means Ctrl/Cmd+Enter sends.
- Enter during IME composition never sends (A40).
- Escape stops a running reply, otherwise hides the floating bar. The input stays enabled while a reply streams.
- Suggestions: `/` lists skills, `@` lists notes, with a 70 ms debounce. Arrows move, Enter applies the highlighted entry, Escape closes.

## Compaction (A7)
- The Compact button or the threshold prompt calls `compactConversation`, which takes the session lock.
- It refuses (with a Notice) in these cases:
  - fewer than 4 messages;
  - `ChatStore.backupSession` returns null or throws;
  - a provider error;
  - an empty summary, or one under 40 characters;
  - the chat changed while summarising.
- On success the history is `[user: "**[Earlier conversation, compacted]**" + summary, ...recent]`.

## Editor Integrations
- Insert at cursor / Append write to the session's bound note (`boundNotePath ?? notePath`). That note is opened if needed, falling back to the active editor, then to the clipboard.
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
