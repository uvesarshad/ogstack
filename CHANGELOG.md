# Changelog

All notable changes to ogstack will be documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed behaviour (read this first)

- Replies now stay in the chat. Nothing is written into a note until you press
  Insert at cursor, Append or Copy, or turn on **Auto-insert replies** (off by
  default). Only skills with `auto_insert: true` write straight into a note, and
  they follow their own `output:` field. The old "Default output mode" setting
  is hidden
- gstack skills are no longer installed automatically. **Install gstack skills
  (optional)** (command, welcome dialog or settings) shows the list first and
  installs from one pinned commit, verifying every file
- Agent file writes are fail-closed: they need **Allow agent file writes** on, a
  folder in **Folders agents may write to** (empty means nothing can be
  written), and your approval of a diff for each write. An empty allow-list
  after upgrading means agents cannot write until you add a folder
- The token budget you set (or a skill's `max_tokens`) is now the real budget
  for linked notes; the hidden 20% reduction is gone, and notes that do not fit
  are truncated with a marker instead of dropped
- The note-ranking (Scout) model now defaults per provider (for example
  claude-haiku-4-5, gpt-4o-mini, gemini-2.0-flash-lite, grok-3-mini) instead of
  one Gemini model for everyone; Ollama and the CLIs use your main model. A
  saved old default on a non-Gemini provider is cleared
- The bar hotkey (Ctrl/Cmd+Shift+Space) is now only Obsidian's command hotkey,
  so rebinding it in Settings, Hotkeys works and open dialogs are not hijacked
- Minimum Obsidian version raised to 1.4.4. Release tags are plain `X.Y.Z`
  (no `v` prefix)
- API keys stay in `data.json` unless you switch on **Keep API keys out of
  data.json** (only offered when your Obsidian has secret storage)

### Chat

- Chats are bound to their own session and note, so sending can no longer
  jump into another conversation. The prompt is rebuilt every turn, so edits to
  your note, `@` mentions and the editor selection are always current
- Replies end as complete, incomplete (output limit or lost connection), failed
  or stopped, and are kept accordingly. Retry, Regenerate and Edit-last-message
  are available; Stop actually cancels; a reply keeps running if you leave the
  chat
- Compact backs up the chat first and refuses to replace history with an empty
  or too-short summary; history that does not fit the model window is trimmed
  oldest first with a warning
- Context chip shows what was sent (notes, dropped, truncated, mentions,
  selection, remaining budget) with a preview and optional backlink, tag and
  same-folder notes; provider/model chip and a per-run token and approximate
  cost readout
- Sidebar chat history: search, pin, rename, grouped by note, delete with
  Undo, export all, cleanup for deleted notes, and a first-run checklist.
  Floating bar chat picker and Open in sidebar
- `/skill arguments` pass the arguments to the skill; clarifying questions
  (`<ASK>`) survive reloads and work in agent chats
- Model output is rendered safely: remote images and links are neutralised so a
  crafted note cannot leak text through a URL
- Accessibility and layout: visible keyboard focus, hidden bar is not
  focusable, 32 px targets, narrow sidebar, reduced motion, code-block Copy
  buttons, scroll sticks to the bottom only when you are there
- Chat files merge outside changes (sync, hand edits), escape their own markers
  and truncate stored tool output; renamed or deleted notes no longer strand
  their chats

### Agent skills and providers

- Agent skills (`agent: true`) now run on Claude, OpenAI, Gemini, Grok and
  Ollama, not only Claude. The Claude and Gemini CLIs run their own agent;
  Codex CLI answers as plain chat
- Writes are snapshotted to `_agent/snapshots/` before any overwrite or append,
  refused if the note changed while you were deciding, and limited to markdown
  notes in allowed folders (no `..`, absolute, dot-folder or `_agent/` paths).
  Optional per-run token limit
- Tool allow-list enforced in the loop; inputs validated; new read tools
  `get_backlinks`, `get_outgoing_links`, `get_tags`; `list_notes` and
  `search_vault` return newest first with paging
- One shared streaming core for every provider: abort and idle timeouts,
  retries with backoff, stop-reason and usage reporting, plain-language errors.
  Ollama is sized to the prompt (`num_ctx`) and streams. Claude uses prompt
  caching; Gemini keys go in a header, not the URL
- Per-provider API keys and models, model lists and a provider health panel in
  settings, `provider` / `model` / `max_output_tokens` per skill
- CLI providers start read-only with explicit permission flags, a scrubbed
  environment, process-group kill on stop or timeout, redacted errors and Windows
  `.cmd` handling (see "CLI providers" below for the current rules)
- Skill manager lists nested skills with enable/disable; import previews and
  confirms overwrites; **Check skills for problems** lints skills; reviewed
  updates for installed gstack skills show a diff and change nothing until you
  press Apply

### CLI providers (Claude Code, Codex, Gemini CLI)

- CLIs run with a read-only tool allow-list. Claude Code can edit files only if
  you turn on **Let the CLI edit files directly**, and only inside your allowed
  write folders (no ogstack approval dialog or snapshots for those edits)
- Excluded and private folders are read-denied for Claude Code. Codex and
  Gemini CLI cannot honour them, and the settings and docs say so
- **Use the CLI's own login only** (on by default) keeps API keys out of the
  CLI's environment so it cannot silently bill a key. A billing badge in the
  model chip shows whether the signed-in account or an API key pays
- Settings status card per CLI with **Check** (installed, version, signed in,
  who is billed) and **Detect** (finds a CLI that Obsidian cannot see when
  started from the Dock); both are free. Each CLI has its own path
- Claude Code chats resume their CLI session instead of replaying everything
- CLI failures show plain-language messages (not installed, not signed in,
  usage limit, timeout, refused action) instead of raw output
- Activity rows under a CLI reply show what it did: tools used, refused
  actions, retries, commands and file changes
- Gemini CLI uses structured output when your version supports it

### Chat surfaces

- Sidebar: keep several chats open as tabs (restored on restart). **Fork from
  here** on any message starts a new chat with the conversation up to that point
- **Rewrite selection with AI**: select text, say what to change, review a diff,
  accept or reject (API providers only; Undo works)
- Attach images to chat messages (button, paste or drop; up to 4 per message,
  5 MB each) for Claude, OpenAI, Gemini, Grok and Ollama vision models. CLI
  providers say they can't receive images
- German interface (follows Obsidian's language); the strings are in
  translation files, so more languages can be added

### Privacy

- Excluded folders and a private-note frontmatter key keep notes out of context,
  `@` mentions and agent tools; a one-time notice is shown before notes go to a
  cloud provider

### Settings, startup and build

- Settings writes are serialized (no lost updates), startup waits for the
  workspace, the status bar shows activity and opens the sidebar when clicked
- CI also runs the CLI process tests on macOS and Windows, CodeQL and an
  `npm audit` step, plus automated accessibility checks of the main dialogs
- `npm run typecheck`; `npm run build` typechecks first; `obsidian` dev
  dependency pinned; `scripts/bump-version.mjs` and
  `scripts/check-version-sync.mjs`; the release workflow checks that manifest,
  package, versions and tag agree
- Skill sync script no longer disables TLS verification; it needs a pinned
  commit and verifies every downloaded file
- A mistyped `VAULT_PATH` in `.env` no longer creates stray folders
- Removed an unused 2.7 MB generated skills data file from the source tree
- README, AGENTS.md and the docs rewritten to match the code

### Tooling

- TypeScript `strict` mode is on and `npm run lint` runs ESLint with the
  Obsidian community-plugin rules (typescript-eslint plus
  eslint-plugin-obsidianmd). CI and the release workflow run it next to the
  typecheck. The code was cleaned up to pass (window timers, popout-safe
  document access, stylesheet classes instead of inline styles, a real error
  class for CLI provider failures) with no change in what the plugin does
- esbuild upgraded to 0.28 and vitest to 5.1 (with `vite` 8 and `@types/node` 22
  as its required peers); CI runs on Node 22
- The settings Provider health panel shows each provider's connection mode
  (streaming or compatibility) with a **Retry streaming** button

### Known gaps

- Not yet checked live: the Claude API from Obsidian's renderer (CORS), the
  secret-storage API, the Gemini CLI and Windows (Claude Code and Codex were checked live), and
  the minimum Obsidian version. The plugin stays desktop only

## [0.2.2] — 2026-05-20

### Changed

- Floating bar geometry is saved through Obsidian's plugin data instead of
  `localStorage`
- Removed `!important` from the stylesheet
- Release builds carry build-provenance attestations

## [0.2.1] — 2026-05-20

### Changed

- Manifest description and network-request metadata adjusted for the Obsidian
  plugin review

## [0.2.0] — 2026-05-20

First public release.

### Conversation surfaces

- Floating bar (Ctrl/Cmd+Shift+Space) for ad-hoc chat with vault context
- Right-sidebar view with full session history, sharing the exact same chat
  engine as the floating bar — agents, ASK widgets, compaction, and the
  Insert / Append / Copy / Save-to-note actions are available in both
- Resizable floating bar, drag-to-reposition from the toolbar, geometry
  persisted across sessions
- Per-note chat sessions stored under `_agent/chats/`, durable across
  reloads, with cross-surface sync

### Skills

- Built-in gstack skills plus a `_agent/` folder for custom SKILL.md files
- Flat (`_agent/name.md`) and folder (`_agent/name/SKILL.md`) layouts both
  supported
- `/<skill-name>` slash invocation in the chat input with live suggestions
- Agent skills run the Claude API tool loop with vault read/write tools
  (write-access opt-in via Settings)
- Interactive `<ASK>` protocol — questions render as textareas, radio
  buttons, or checkboxes with an automatic "Other" row. Markdown rendered
  in question text. Enter submits.
- Import from GitHub: paste a repo URL to scan + pick, or a `/blob/` URL
  for a single file
- Import from disk: file picker accepts one or many local SKILL.md files
- Hyphenated frontmatter aliases (`allowed-tools`, `max-rounds`, …) so
  community SKILL.md files work without rewriting

### Providers

- Hosted APIs: Anthropic Claude, OpenAI, Google Gemini, xAI Grok
- Local / CLI: Ollama, Claude Code CLI, Codex CLI, Gemini CLI
- Pre-flight check for CLI providers with a clear error when the binary
  isn't on PATH (the #1 source of "works in terminal but not Obsidian")

### Context

- Vault-aware system prompt assembled from the active note's linked notes
  out to a configurable depth
- Token-budget aware: drops the least-relevant candidates first
- Optional context scout (separate provider call to rank candidate notes
  for relevance before they reach the main prompt)
- `@[[Note]]` mentions resolve to the actual note content per turn

### Long-conversation handling

- Token-estimate banner prompts to compact when the chat passes the
  configured threshold (default 8k tokens)
- Compaction preserves the last two turns verbatim, summarizes everything
  before via the active provider, and stores the summary as a leading
  assistant message so the next turn picks up coherently
- Agent tool calls survive compaction as inline `[tool: …]` lines so the
  agent doesn't re-discover the same notes

### Security

- CLI provider arguments and binary paths validated against shell
  metacharacters, never passed through a shell
- Skill names validated against a tight charset before becoming file paths
  (no traversal via frontmatter)
- API keys stored in the plugin's `data.json` inside the vault as plain text
  (not encrypted)
- Optional opt-in for agent write access to the vault

### Documentation

- README with story, features, quickstart, and skill format reference
- AGENTS.md / SECURITY.md alongside in-repo CLAUDE.md technical docs
