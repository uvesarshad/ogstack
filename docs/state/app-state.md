# Application State Management

> Scope: Client state machines, settings persistence, workspace listeners, and subscriber interfaces.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
ogstack manages state completely inside the client application memory. State is divided into persistent settings (saved in a JSON file), a cache of chat conversations (synced from Markdown sidecars), active session trackers, and transient streaming variables.

## Key State Containers

### User Settings
- Class: GStackSettings defined in settings.ts.
- Lifetime: Persistent.
- Persistence Mechanism: Loaded once with loadData through migrateSettings (plus normalizeLegacyScout) on GStackPlugin startup. The settings object keeps the same identity for the whole session, so BarChat and the settings screen share it.
- Single writer: GStackPlugin.saveSettings() is the only code that writes data.json. Calls are chained on one promise queue, so writes never overlap and each one snapshots the newest in-memory settings (a stale startup copy can never overwrite newer values). A guard on saveData sends any other caller, for example ChatStore clearing migrated sessions, through the same queue and overlays the in-memory settings on whatever it passed.
- Debounce: scheduleSaveSettings() (typing, sliders, bar geometry) waits about 500 ms; flushSettings() runs on settings-tab close and plugin unload.
- Flags: hasSeenWelcome (set in WelcomeModal.onClose), gstackSkillsWritten and cloudDisclosureAccepted live in the settings object.
- Legacy: apiKey and model are never written back; chatSessions from old versions is held aside and kept in data.json only until ChatStore has migrated it to _agent/chats/, then dropped.
- Secrets: with Obsidian secret storage, keys are loaded into the in-memory apiKeys and blanked in the file (see docs/infra/environment.md). The per-CLI environment lines (cliEnv) follow the same load and save path through their own slots, but they are never written to data.json at all: with storage on they live only in storage, and turning storage off drops them from memory.
- CLI session state (memory only, never saved): the last status check per CLI (`getCliStatusCached` in src/providers/cli/status.ts, valid for 5 minutes and only for the same saved path and login-only switch), the folders the last Detect click found in the user's login shell (`rememberLoginShellDirs` in src/providers/cli/binary.ts), and the settings screen's own per-CLI card state. All of it is dropped on reload.
- Properties: the chosen provider, per-provider keys and models, CLI paths, Ollama host, token budgets, Context Scout settings, privacy exclusions, send key, auto-insert, write-gate settings, disabled skills and the saved bar geometry. The full key list is in docs/infra/environment.md.

### Startup Order
- onload (fast): save guard, loadSettings, settings tab, view registration, ribbon, status bar item, BarChat, commands.
- workspace.onLayoutReady: ChatStore.load (chat file scan and legacy migration), skill loader loadAll, then the Welcome note and WelcomeModal when hasSeenWelcome is false.
- No network access and no skill downloads at startup.

### Background Activity Indicator
- Owner: GStackPlugin.setActivity(state, label?) with state idle, streaming, done or error. Chat windows call it; BarChat's onStreamingChange already does while the bar is hidden.
- Behaviour: streaming shows a pulsing dot with the label; done (2.5 s) and error (4 s) flash briefly and then hide; idle hides. Clicking the status bar item opens the chat sidebar.

### Chat Memory Cache
- Class: ChatStore defined in chat-store.ts.
- Lifetime: kept in memory, synchronized with the chat markdown files through `registerChatStoreEvents` (registered after the first scan, so startup events do not flood the store).
- Methods: session creation (lazy: a chat file appears on its first message), adding messages, replacing messages, titles, pin, search, soft delete with undo, orphan handling, backups, per-session write queue. See docs/api/storage.md.
- Per-session, in memory only (module maps in src/chat/): the last context report, run info (provider, model, usage, cost basis) and tool-call round/duration. They vanish on reload and are never written to chat files.

### Workspace Session Tracking
- Properties: each BarChat holds either `currentSessionId` or a draft (`{notePath, noteTitle}` with no file yet). The sidebar view's screen is `sessions`, `chat` (session id) or `draft`; the chat and draft screens are the selected tab.
- Sync Rules: the floating bar (follow mode) listens to `active-leaf-change` and on every show re-binds to the active note's latest chat, or a draft; it never re-binds while busy. The sidebar chat is bound only by its host. A draft becomes a session on its first message. See docs/modules/ui-system.md.

### Sidebar Sessions Screen State
- Owner: OgstackSidebarView (src/sidebar-view.ts), in memory only: search query, collapsed groups, undo toasts, orphan-cleanup confirm step and the first-run connection-test result. None of it is persisted.
- Re-renders: store and turn-registry changes rebuild only the list area (the search box keeps focus); a list rebuild is held back while an inline rename is open and applied when it closes.
- Delete is a soft delete (ChatStore.trashSession) with an Undo toast; the toast outlives re-renders but not the view.

### Sidebar Tabs State (A24)
- Owner: OgstackSidebarView with a `TabSet` (src/sidebar/tabs.ts): open session ids in strip order, at most one unsaved draft (`DRAFT_TAB`, held as note path and title), last-used order for the 8-tab cap, and an in-memory unread set. Tabs hold no prompt or skill state; the embedded BarChat reads everything from the stored session.
- Persisted in the leaf's view state (Obsidian workspace layout, not data.json): `getState()` returns `{ tabs: string[], activeTab: string | null }` (session ids only; the draft is never saved; `activeTab` is the chat on screen, or null on the list). Every tab change calls `workspace.requestSaveLayout()`.
- Restore: `setState` validates the ids (`parseTabsState`: strings, unique, capped, active among them). The chat history loads after the layout, so while it is empty the ids are kept and the view polls (500 ms, up to 60 s) or waits for `refreshFromStore()`; then tabs of missing chats are dropped and the saved active chat is shown unless the user has moved on.
- Unread dots and the draft are memory only and reset on reload.
- The first-run checklist is derived from settings (hasCredentials, or for a CLI provider the cached CLI status), the in-memory connection result and whether any chat exists. It polls settings every 3 s while the list is showing. For a CLI provider the first render starts one free status check in the background (hasCredentials stays true for CLIs, so sending is never blocked); the poll picks the result up.

### Turn registry (in-flight replies)
- Owner: `TurnRegistry` (src/chat/turn-registry.ts), one per ChatStore, shared by the floating bar and the sidebar. One `TurnJob` per session holds the abort controller, the live text, tool calls, warnings, context report and usage. The job's presence is the session lock.
- Lifetime: from `begin()` to `end()` around one turn; a turn outlives the window that started it. On plugin unload `stopAll` stops every job, and partial text is saved as `stopped`.
- The window keeps only view state: busy/idle and waiting-ask are derived from the registry and the last stored message; the prompt and skill are never held on the window (they are rebuilt from the session each turn). Window-local state is limited to the draft, the pending edit, context-panel toggles (`includeBacklinks`, `includeTags`, `includeFolderSiblings`), and a preview of the next context.

## State Listeners and Subscriptions
- Event Notification: ChatStore maintains a listeners set containing callback handlers.
- Subscription: UI components register themselves by calling chatStore.onChange(callback).
- State Updates: When a message or turn is added to the store, notify triggers, calling all callbacks. The views execute incremental rendering to append message elements without destroying typed textarea buffers.

## Update Triggers
- When new settings properties are added to settings.ts.
- When the save queue, startup order or activity states in main.ts change.
- When the state interface or method signatures are refactored in chat-store.ts.
- When new subscription mechanisms or listener events are registered.

AGENT UPDATE: update docs/state/app-state.md when settings variables, state models, or subscriber patterns change.

## Related Docs
- docs/overview.md — Glossary and tech stack.
- docs/api/storage.md — Markdown sidecar structures.
- docs/modules/ui-system.md — Progressive DOM updates.
