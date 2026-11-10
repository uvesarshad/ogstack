# Application State Management

> Scope: Client state machines, settings persistence, workspace listeners, and subscriber interfaces.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-12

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
- Secrets: with Obsidian secret storage, keys are loaded into the in-memory apiKeys and blanked in the file (see docs/infra/environment.md).
- Properties: Holds the chosen API provider, per-provider keys and models, custom CLI paths, token budgets, Context Scout toggles, privacy exclusions and allowAgentWrites options.

### Startup Order
- onload (fast): save guard, loadSettings, settings tab, view registration, ribbon, status bar item, BarChat, commands.
- workspace.onLayoutReady: ChatStore.load (chat file scan and legacy migration), skill loader loadAll, then the Welcome note and WelcomeModal when hasSeenWelcome is false.
- No network access and no skill downloads at startup.

### Background Activity Indicator
- Owner: GStackPlugin.setActivity(state, label?) with state idle, streaming, done or error. Chat windows call it; BarChat's onStreamingChange already does while the bar is hidden.
- Behaviour: streaming shows a pulsing dot with the label; done (2.5 s) and error (4 s) flash briefly and then hide; idle hides. Clicking the status bar item opens the chat sidebar.

### Chat Memory Cache
- Class: ChatStore defined in chat-store.ts.
- Lifetime: Kept in memory, synchronized with local Markdown sidecars on note modification, creation, or deletion.
- Methods: manages session creation, adding user and assistant message records, persisting tool outputs, and directory purging.

### Workspace Session Tracking
- Properties: Managed inside BarChat and OgstackSidebarView via currentSessionId.
- Sync Rules: When the active editor sheet shifts, workspace event listeners capture the new note and look up its most recent session. If none exists, they call createSession to spawn a new one, updating currentSessionId.

### Sidebar Sessions Screen State
- Owner: OgstackSidebarView (src/sidebar-view.ts), in memory only: search query, collapsed groups, undo toasts, orphan-cleanup confirm step and the first-run connection-test result. None of it is persisted.
- Re-renders: store and turn-registry changes rebuild only the list area (the search box keeps focus); a list rebuild is held back while an inline rename is open and applied when it closes.
- Delete is a soft delete (ChatStore.trashSession) with an Undo toast; the toast outlives re-renders but not the view.
- The first-run checklist is derived from settings (hasCredentials), the in-memory connection result and whether any chat exists. It polls settings every 3 s while the list is showing.

### Transient Streaming State
- Properties: Variables like state (idle, streaming, waiting-ask, done, error), streamingContent, currentSkill, currentSystemPrompt, and abortController.
- Lifetime: Transient. Cleared when the active conversation completes or is stopped by the user.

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
