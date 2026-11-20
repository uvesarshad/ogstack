# UI Component Library

> Scope: Reusable UI components, modal panels, the settings screen, and interactive elements.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
ogstack builds its UI from native DOM nodes and Obsidian's UI classes (`Modal`, `ItemView`, `Setting`, `Component`). Components are presentational or bound to the ChatStore and turn registry; chat windows re-render incrementally so typed text and open forms survive store changes.

## Modal Dialogs
All modals extend Obsidian's `Modal`.
- Text: the welcome screen, install confirmation, cloud disclosure, sidebar first-run checklist and the CLI parts of the settings tab take their text from the translation catalogues through `t()` (English and German; see docs/ui/i18n.md). New user-visible text on those surfaces goes into `src/i18n/en.ts` and `de.ts`, not inline.
- WelcomeModal (src/welcome-modal.ts): first-run screen with provider setup, the real command names and the current hotkey (read from Obsidian), skills and sidebar tips. Buttons: Open settings, Install gstack skills (optional), Get started. Any way of closing it (button, Esc, X) marks the welcome as seen in the settings object.
- InstallSkillsModal (src/welcome-modal.ts): confirmation for the optional gstack install. Renders `source` (which carries the pinned commit and verification summary), target folder, every skill name and the skipped count. Cancel or closing is a decline.
- CloudDisclosureModal (src/welcome-modal.ts), via `ensureCloudDisclosure(plugin)`: shown once before notes are sent to a cloud provider or a CLI provider (the provider that will really run, which may be a skill's override, or the ranking provider). It names the company that receives the notes (`cloudVendorFor`: Anthropic, OpenAI, Google, xAI); for a CLI it says the CLI sends them on using the account it is signed in to, that the CLI's own terms and usage limits apply, and what the privacy exclusions can and cannot cover for that CLI. Ollama never triggers it. Accepting sets `cloudDisclosureAccepted`; declining or closing returns false. Concurrent callers share one dialog.
- WriteApprovalModal (src/chat/write-approval.ts): "Allow this agent write?" with the path, create/overwrite/append and a +/- line diff. Only "Allow write" approves; Deny, Escape, the close button or a stopped turn refuse. Created by `modalWriteConfirmer`.
- ImportSkillModal (src/import-skill-modal.ts): takes a GitHub file or repo URL or local files. Shows a preview (name, description, agent flag, declared tools, an empty-tool-set warning) and asks before overwriting. Repo scans show a live count and a Cancel scan button, capped at 100 files. Names are sanitised before any path is built.
- ManageSkillsModal (src/manage-skills-modal.ts): every skill file the loader sees, grouped by folder, with agent/version/disabled/duplicate tags, Enable/Disable, in-modal Delete confirm, and "Check for updates" on skills a manifest lists, which shows a unified diff (`.gstack-diff-*` classes) and an Apply button.
- SkillLintModal (src/skill-lint.ts): lists lint issues (error, warning, info) for every skill file; opened by the "Check skills for problems" command.

## Settings Screen
GStackSettingTab (src/settings.ts), sections in order: Provider (provider, per-provider key and model with a mismatch warning and a pick-from-list row, Ollama host check, CLI binary path (selected CLI only, one path per CLI, a path for another CLI is refused), Test connection with a 15 s limit (60 s for a CLI, sent as a tool-free `side` run with no output cap) that also pings the ranking model, key-storage switch when Obsidian offers secret storage plus, for a CLI provider, a recommendation to turn it on, and for a CLI provider: the "Use the CLI's own login only" toggle, the per-CLI privacy limits text (Claude: excluded folders blocked, frontmatter exclusion not enforceable; Codex/Gemini: no exclusions, can read any vault file) and the "Environment variables for <CLI> (advanced)" textarea (enabled only with secret storage on); Provider health panel: one row per provider with its model, a Connection line (streaming or compatibility (non-streaming)) and, in compatibility mode, a Retry streaming button; plus Test; a CLI row is a status card instead: installed/missing, version, signed in, who is billed and a fix-it line, with buttons Check (free), Detect (login-shell probe, then "Use this path") and Send a test message (explicit, uses a little usage)), Context (Token budget, Max output tokens, Context decay), Smart note ranking (the Context Scout in plain words, with optional own provider, key, CLI path and host, and a hint to use an API or Ollama ranking model when ranking would run through a CLI), Privacy (excluded folders, private-note key), Chat (send key, read-only hotkey hint, Reset bar position), Where replies go (explanatory text and the Auto-insert replies toggle; the old Default output mode control is gone), Skills (optional gstack install), Agent safety (Allow agent file writes, whose text says what really happens: ogstack's own write tools with approval and snapshots; Agent token limit; Folders agents may write to; for a CLI provider "Let the CLI edit files directly (not protected by ogstack's write gate)", off by default, with a "Not active yet" warning while its prerequisites are missing). Text and slider changes use the debounced save; dropdowns and toggles save immediately. Changing the provider re-renders the screen so key and model fields show that provider's own values. On mobile the CLI providers are left out of the dropdown.

## Sidebar view
OgstackSidebarView (src/sidebar-view.ts) with src/sidebar/: a header (Export all chats to a note, New chat), a search box, the first-run checklist (`renderOnboarding`: add key, test connection, open a chat; ticks itself and disappears; for a CLI provider the first step is "Install and sign in to your CLI", driven by the cached free CLI status), pinned and per-note groups of chat rows (editable title, preview, pin, delete), an orphan-cleanup banner for chats whose note was deleted, and Undo toasts. When a chat is open it hosts an embedded BarChat; below 420 px wide the host gets `gstack-narrow`.

## Interactive Chat Elements (BarChat)
- Toolbar: back (sidebar) or close (floating), title, chat picker (floating), New chat, Compact, Save to note, Open in sidebar (floating).
- Chip row: Context chip with refresh and an expandable panel (notes sent, dropped/truncated, mention problems, three include toggles), provider and model chip, skill chip, warning chips, "Last run" chip.
- Suggestion popup: a listbox (`role="listbox"`, options with `aria-selected`) opened by `/` at the start of a line (skills) or `@` (notes, inserted as `[[note]]`).
- Message tail: Edit and Retry on the last user turn; Retry or Regenerate on the last reply; Insert at cursor, Append and Copy on a finished reply; each code block gets a Copy button.
- Tool-call inspector: one `<details>` per call with full input, output, round, duration and snapshot path.
- ASK form (src/chat/ask-ui.ts): option groups as fieldsets, a textarea or radio/checkbox choices plus "Other"; answers are sent through the normal dispatcher.
- Edit banner, "Jump to latest" pill, inline Undo strips, a compaction prompt, and status lines for warnings.
- Status bar item: streaming dots with a label, a brief done or error flash; click opens the sidebar.

## Accessibility Controls
- Icon-only buttons carry `aria-label`. The input is a combobox wired to the suggestion listbox; the conversation is `role="log"` with `aria-live="polite"` (`aria-busy` while a reply streams).
- Keyboard: arrows, Enter, Tab and Escape in the suggestion popup; Escape anywhere in the chat window; Enter during IME composition never sends.
- A shared `:focus-visible` ring, targets at least 32 px, `inert` while the floating bar is hidden, and a `prefers-reduced-motion` block (docs/ui/theming.md).

## Update Triggers
- A modal is added or its fields change.
- Settings sections or controls change in settings.ts.
- The markup of the suggestion popup, message tail, chip row or sidebar list changes.
- New ARIA roles or keyboard behaviour are added.

AGENT UPDATE: update docs/ui/component-library.md when modals, settings sections, shared overlays or chat controls change.

## Related Docs
- docs/overview.md — General tech stack.
- docs/ui/layout-system.md — Leaves and view layout.
- docs/ui/theming.md — Styles and stylesheets.
- docs/modules/ui-system.md — BarChat behaviour in depth.
- docs/ui/i18n.md — Translation catalogues, `t()`, adding a string or language.
