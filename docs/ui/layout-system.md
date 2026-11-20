# Layout System

> Scope: Workspace leaves, the floating bar overlay (geometry, layering, visibility), and workspace event systems.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21 (sidebar chat tabs)

## Overview
ogstack registers multiple view spaces inside Obsidian's workspace framework. It divides user interactions between a long-lived sidebar leaf panel, a globally accessible floating command bar, modal dialogs, and a settings tab.

## View containers

### Sidebar Leaf View
- View Type: SIDEBAR_VIEW_TYPE, resolved as ogstack-sidebar.
- Class: OgstackSidebarView in sidebar-view.ts.
- Location: the right sidebar. A sessions list plus an embedded BarChat (`host` set) bound to one chat or draft. Opened by the wand ribbon icon (toggles: a second click detaches the leaf), by clicking the status-bar indicator, or by the bar's Open in sidebar (`openSession(id)`).
- Screens: `sessions` (history list with search, groups, orphan banner, first-run checklist), `chat` (session id) and `draft` (note path and title, no file until the first message). A chat running when you go back keeps running; the list shows it as writing a reply.
- Tabs (A24, src/sidebar/tabs.ts): a strip above the screen lists the open chats (title, a running dot while a reply is written, an unread dot when a reply finished off screen, a close button) and "+" for a new chat. Opening a chat from the history, the floating bar, a fork or `openForNote` opens it in a tab or focuses its tab. "+" (strip, header or the chat's own New chat) opens the one draft tab, which becomes the chat's tab on its first message. Switching re-mounts the embedded BarChat on that session id; a turn keeps running in the background (it belongs to the turn registry). Closing the tab on screen shows its right neighbour (else left, else the list); closing never stops a reply; deleting a chat closes its tab. At most 8 tabs: opening a ninth closes the least recently used idle tab.
- Tab keyboard: the strip is a `role="tablist"` ("Open chats") of `role="tab"` buttons with `aria-selected` and one tab stop (roving tabindex). Left/Right (wrapping), Home and End move focus; Enter or Space opens; Delete or Backspace closes the focused tab and focus moves to its neighbour. Close buttons are pointer-only (`tabindex=-1`) with an `aria-label` "Close tab: <title>". The embedded chat host is the `role="tabpanel"` labelled by the selected tab.
- The open tab ids and the shown one are saved in the leaf's view state (`getState`/`setState`, see docs/state/app-state.md), so they come back after a restart.
- The embedded card has no minimum width, no resize grip and icon-only toolbar buttons when narrow (A42), so a ~300 px sidebar shows Send/Stop and the whole toolbar.

### Floating Command Bar
- Class: BarChat in bar-chat.ts, appended to document.body.
- Hidden until summoned. While hidden the container is `inert`, `aria-hidden` and `visibility: hidden` (after the fade), so it is out of the tab order and the accessibility tree (A41).
- Layer: `z-index: calc(var(--layer-modal) - 1)`, i.e. below Obsidian's modals, notices and menus (A79).
- Geometry (A79, src/chat/geometry.ts):
  - Drag from the toolbar; the position is clamped to the viewport while dragging, on restore, on every `show()` and on window resize (`registerDomEvent(window, "resize")`).
  - The card is resizable (CSS grip). Only a user resize (inline width/height) is persisted; the container is sized to the card so the card never overflows it. The card is capped at the viewport minus 8 px per side.
  - The input row has extra right/bottom padding so the grip never covers Send.
  - "Reset bar position" in settings deletes `settings.barGeometry`; the bar drops its inline geometry on the next `show()` or `updateSettings()`. `BarChat.resetGeometry()` does it directly.
- Session picker ("Chats" toolbar button, floating only): this note's chats, recent chats elsewhere, New chat, Continue in sidebar. A pick re-binds the window; the floating bar still re-binds to the active note on note change or the next `show()` if the picked chat belongs to another note.
- "Open in sidebar" (A44): calls `config.openSidebar(sessionId)` when given (main.ts wires it to `OgstackSidebarView.openSession`). Without it the bar reuses the existing `ogstack-sidebar` leaf (creating one only if none exists), calls the view's `openSession(id)` when present, and hides itself. It never opens duplicate leaves.

### Settings Panel Tab
- Class: GStackSettingTab in settings.ts.
- Location: Placed inside Obsidian's Settings dashboard, providing text fields, dropdown selectors, toggles, and verification triggers.

## Event Listeners and Bindings
- Hotkey: the "Show AI bar" command (id `show-ai-bar`, shown as "ogstack: Show AI bar", default Mod+Shift+Space) registered in main.ts. The default is kept on purpose (existing users rely on it; the lint rule against default hotkeys is switched off for main.ts in eslint.config.mjs). The user can rebind it in Settings, Hotkeys. There is no window-level key handler, so open dialogs and user rebinding behave normally. Other commands: Import skill from GitHub, Manage installed skills, Check skills for problems, Install gstack skills (optional), and one `gs: <Name>` command per skill.
- Workspace note switch: the floating bar listens to `active-leaf-change` and re-binds to the active note's latest chat (never while busy). The sidebar is bound only by its host.
- Escape inside the bar window (any element, not just the textarea): closes the chat picker, else stops a running reply, else cancels an edit, else closes the context panel, else hides the floating bar (A39).
- Window/document listeners use the Component `register*` helpers so plugin unload removes them (A77).

AGENT NOTE: BarChat is a loaded Component from its constructor; `destroy()` unloads it. Element listeners on the bar's own DOM are plain `addEventListener` (they go with the DOM); anything on window/document must be registered.

## Update Triggers
- When a new view leaf or overlay container is introduced.
- When keydown hotkeys or keyboard listeners are changed.
- When workspace event bindings are added or refactored.
- When bar geometry, layering or visibility rules change.

AGENT UPDATE: update docs/ui/layout-system.md when workspace leaves, layout classes, or window keyboard bindings change.

## Related Docs
- docs/overview.md — General tech stack.
- docs/modules/ui-system.md — BarChat behaviour, rendering and context chip.
- docs/ui/theming.md — CSS selectors and motion policy.
- docs/state/app-state.md — Workspace note state tracking.
