# Layout and Theming Styling

> Scope: Custom CSS layouts, global themes variable mapping, focus, hit targets and animation safety.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
ogstack styles its interface through a single global styles.css file at the root. It uses Obsidian's CSS custom properties only, so colours, borders and type follow the active theme in light and dark mode. styles.css starts with a section index; search the `── header ──` text to jump.

## Theme Variable Integration
- Backgrounds: --background-primary / --background-secondary / --background-modifier-*.
- Text: --text-normal, --text-muted, --text-faint, --text-accent, --text-error, --text-warning.
- Accent: --interactive-accent, --text-on-accent.
- Layers: --layer-modal (the floating bar sits one below it).
- Sizes: --font-ui-smaller, --radius-s with px fallbacks.

## Key Selectors in styles.css
- gstack-bar2-container / gstack-bar2-card: the floating overlay and its card. `.embedded` = sidebar host.
- gstack-bar2-conversation-wrap / gstack-bar2-conversation: scroll pane (role=log) and the "Jump to latest" pill (gstack-bar2-jump-latest).
- gstack-bar2-msg (+ -user, -assistant, -streaming, -failed, -warning, -status): bubbles and turn states.
- gstack-bar2-msg-tail / -actions / -retry-btn / -edit-btn: controls of the newest turn only.
- gstack-bar2-chips, gstack-bar2-chip (+ -context-chip, -model-chip, -skill-chip, -run-chip, -chip-warning), gstack-bar2-context-panel: the context and model chips (A31).
- gstack-bar2-agent-tool-*: the `<details>` tool-call inspector.
- gstack-bar2-cli-activity, gstack-bar2-activity-row, gstack-bar2-activity-${type} (tool, denied, retry, command, file, thinking; only -retry is styled): read-only CLI activity rows inside the tool inspector (A14); refused actions also carry gstack-bar2-agent-tool-error. gstack-bar2-billing-badge (with data-billing): the "subscription" / "API key" badge inside the model chip (A2).
- gstack-bar2-blocked-media, gstack-bar2-ext-link, gstack-bar2-ext-url, gstack-bar2-ext-open: neutralized remote images/links in replies (A49).
- gstack-bar2-code-copy: copy button on reply code blocks.
- gstack-bar2-session-menu / -session-item: floating chat picker.
- gstack-bar2-edit-banner, gstack-bar2-undo: edit-last and insert-undo strips.
- gstack-write-approval-*: the agent write diff dialog (A50).
- gstack-bar2-popup: suggestion listbox.
- gstack-statusbar-streaming / -done / -error / -clickable: status bar indicator states.
- gstack-bar2-live-body / -live-tail: the streaming bubble's rendered markdown and the plain text that arrived since the last render.
- gstack-chat-*, gstack-session-* (-search, -group, -title, -rename, -pin, -del), gstack-toasts / gstack-toast-*, gstack-orphan-*, gstack-onboarding-*, gstack-sidebar-bar-host, gstack-embedded, gstack-narrow: the sidebar shell, chat history list, undo toasts, deleted-note banner and first-run checklist.
- gstack-chat-tabs (strip; size container `gstack-tabs`), gstack-chat-tablist, gstack-chat-tab (+ is-active, is-running, is-unread), gstack-chat-tab-btn, gstack-chat-tab-dot, gstack-chat-tab-title, gstack-chat-tab-close, gstack-chat-tab-new: the sidebar's open-chat tabs (A24). The running dot pulses (gstack-pulse); close buttons show on hover, focus within, the active tab, and always on touch (`hover: none`).
- gstack-bar2-msg-fork / gstack-bar2-fork-btn: the "Fork from here" button at the end of each message's tail (A24); quiet until the message is hovered or the button has keyboard focus, always shown on touch.
- gstack-attach, gstack-attach-btn, gstack-attach-input, gstack-attach-chips, gstack-attach-chip, gstack-attach-thumb, gstack-attach-name, gstack-attach-remove, gstack-attach-dragover, gstack-attach-sent, gstack-attach-sent-item: the composer's image control (button, paste/drop target, preview chips with remove) and the "Image N · size" line under a sent user message (src/chat/attachments-ui.ts). The buttons sit inside the bar container, so the shared focus ring covers them; nothing animates.
- gstack-inline-edit, gstack-inline-edit-hint, gstack-inline-edit-input, gstack-inline-edit-reject, gstack-inline-edit-retry, gstack-inline-edit-accept: the "Rewrite selection with AI" dialogs (src/inline-edit/ui.ts). Only the input and hint are styled; the buttons are Obsidian's modal buttons. The input has its own focus ring because it is outside the shared-ring containers. Nothing animates.
- gstack-welcome-*, gstack-import-*, gstack-manage-skills-* (group, update, diff), gstack-diff-line / -add / -del / -hunk / -meta, gstack-import-confirm: first-run, import and skill manager dialogs, including the update diff view.
- gstack-test-connection-*, gstack-key-storage-note, gstack-setting-slider-value: settings screen helpers.
- gstack-hidden (`display: none !important`): the one way code hides an element (toggled with classList; never set `style.display`). gstack-autosize-measure: transient `height: auto` while a textarea is measured (chat/autosize.ts). gstack-bar2-pinned: the dragged bar drops its bottom anchor and centring transform. The lint rule no-static-styles-assignment forbids fixed inline styles, so fixed styles belong in classes here; only computed values (left/top/height in px) stay inline.
- gstack-fi-*: the legacy progress overlay (floating-input.ts).

## Focus and hit targets (A41, A85)
- One shared `:focus-visible` ring (2 px --interactive-accent) covers every control inside the bar, sidebar chat, write dialog, welcome, import and manage-skills modals. Many buttons use `all: unset`, so never rely on the browser outline.
- The chat textarea has no outline; the input row shows the ring through `:has(.gstack-bar2-input:focus-visible)`.
- Buttons in the bar are at least 2rem (32 px at default size) tall, sized in rem. Exceptions, kept small so they do not crowd every message or tab: the per-message Fork button and the code-block Copy button (1.75rem), and the tab close button (1.5rem, pointer only; Delete on the tab closes it from the keyboard).

## Narrow layouts (A42)
The card is a size container (`container-type: inline-size; container-name: gstack-bar`). Inside `@container gstack-bar (max-width: 460px)` the toolbar buttons hide their text label (`.gstack-bar2-toolbar-label`) and show only the icon; the accessible name stays in aria-label. The sidebar adds `gstack-narrow` to its host below 420 px (set from a ResizeObserver in sidebar-view.ts); the embedded card has no minimum width and no resize grip. The sidebar tab strip is its own size container (`gstack-tabs`): below 300 px tabs shrink to 7rem; the tablist scrolls sideways and "+" stays visible. Tab buttons draw the focus ring inside (`outline-offset: -2px`) because the tablist clips overflow.

## Motion and Animation Safety
`@media (prefers-reduced-motion: reduce)` at the end of styles.css turns off animations and transitions for the bar container, popups, buttons, the status-bar dots, the progress spinner and the streaming cursor (`.gstack-bar2-msg-streaming::after`). CLI activity rows and the billing badge are listed there too (they do not animate today). The sidebar tabs (tab, running dot via `.gstack-chat-tab.is-running .gstack-chat-tab-dot` so it outranks the pulse rule, close, new) and the fork button are listed as well.

AGENT NOTE: add any new animated selector to the reduced-motion block.
AGENT AVOID: class names in CSS that nothing in src/ uses. Check with a grep before adding or after removing UI (A83). Dynamic names (`gstack-statusbar-${state}`, `gstack-test-connection-${worst}`, `gstack-write-approval-${kind}`, `gstack-bar2-ask-${type}`, `gstack-bar2-activity-${type}`) count as used.

## Update Triggers
- When new CSS classes are introduced to the UI in styles.css.
- When Obsidian theme variables are renamed or custom stylesheets are split.
- When the motion policy or keyframe animations are refactored.

AGENT UPDATE: update docs/ui/theming.md when selectors are added or custom stylesheet properties are altered.

## Related Docs
- docs/overview.md — Tech stack.
- docs/ui/component-library.md — Markup components.
- docs/ui/layout-system.md — Layout leaf containers and bar geometry.
