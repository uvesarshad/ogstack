# Changelog

All notable changes to ogstack will be documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security

- Agent file writes are gated: Markdown notes only, inside the folders you allow
  (an empty allow-list refuses every write), with paths containing `..`,
  absolute paths, dot-folders, `_agent/` and excluded notes rejected. A
  snapshot is taken before any overwrite or append, and the write is refused
  if the note changed while confirming
- Privacy filtering: notes in excluded folders or marked private are skipped
  by context, `@` mentions and agent read tools
- CLI providers run read-only by default (explicit permission flags per CLI),
  with a scrubbed child environment, process-group kill on stop or timeout,
  redacted stderr in errors, and Windows `.cmd` shim handling
- API keys use Obsidian's secret storage when the running Obsidian provides
  it; otherwise they stay in the plugin's `data.json` as plain text
- Cloud-provider disclosure in settings
- Release and skill-sync tooling: TLS verification is no longer disabled in
  the skill sync script, which now needs a pinned commit and verifies every
  downloaded file

### Providers

- One shared streaming core for Claude, OpenAI, Gemini, Grok and Ollama:
  abort and idle timeouts, retries with backoff, stop-reason and token-usage
  reporting, clearer typed error messages
- Prompt caching for Claude
- Per-provider API keys and models in settings, with migration of old
  single-key settings

### Context

- Real token budget with truncation instead of silent drops
- Lazy, mtime-cached note reads; the context scout can be cancelled
  and refills freed budget; `@[[Note]]` mentions resolved more reliably
- Framing hardening so note text cannot close its own context block

### Agent

- Tool allow-list enforced in the loop; tool inputs validated against their
  schema
- New read-only tools: `get_backlinks`, `get_outgoing_links`, `get_tags`
- `list_notes` / `search_vault` return newest first with paging and early stop
- Missing stop signals, in-stream errors and cut-off tool calls become clear
  errors; a warning is shown when output hits the token limit

### Settings and startup

- Settings writes are serialized (no lost updates), startup is deferred until
  the workspace is ready, optional pinned install of gstack skills, safer and
  lazier output routing, status-bar activity indicator

### Build and release

- `npm run typecheck`; `npm run build` now typechecks first
- `obsidian` dev dependency pinned; `minAppVersion` raised to 1.4.4
- `scripts/bump-version.mjs` and `scripts/check-version-sync.mjs`; release tags
  are now plain `X.Y.Z` (no `v` prefix) and the release workflow checks that
  manifest, package, versions and tag agree
- A mistyped `VAULT_PATH` in `.env` no longer creates stray folders
- Removed an unused 2.7 MB generated skills data file from the source tree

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
