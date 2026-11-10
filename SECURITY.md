# Security policy

This document describes ogstack's threat model, the controls in place, and how to report a vulnerability. It describes the plugin as of the 0.2.x line (see CHANGELOG.md for what is unreleased). Everything below was verified with automated tests against mocks; items that need a real Obsidian, a real API key or a real CLI are listed at the end.

## Reporting a vulnerability

Open a GitHub issue tagged `security` with a minimal repro. For sensitive issues, you can DM the maintainer on X ([@uvesarshad](https://x.com/uvesarshad)) before public disclosure.

## Threat model

ogstack runs entirely inside Obsidian's Electron renderer on the user's desktop. The threat model has three actors:

1. **The user** — owns the vault and the API keys.
2. **Vault content** — implicitly trusted by the user but often partly authored by other people (linked notes, copy-pasted text, imported markdown). Vault content can contain prompt-injection attempts.
3. **Third-party skills** — imported from arbitrary GitHub repos via the "Import skill from GitHub" command. Skill files are markdown that the plugin parses and executes (as a system prompt + tool grant). They are NOT sandboxed at the runtime level.

The plugin makes outbound network calls to:

- `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `api.x.ai` — when configured as the AI provider.
- `localhost:11434` — when configured to use Ollama.
- `api.github.com` and `raw.githubusercontent.com` — only when the user invokes "Import skill from GitHub", "Install gstack skills (optional)", or presses "Check for updates" on an installed skill. Nothing contacts GitHub on startup.

No telemetry, analytics, or crash reporting is sent anywhere.

## Controls

### Imported skills

- Skill `name` from frontmatter is validated against `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$` before being used as a path segment. This prevents path-traversal attacks (e.g., a malicious repo declaring `name: ../../.obsidian/plugins/ogstack/data` to overwrite the plugin's settings file).
- Skills that fail validation are silently skipped during scan and rejected with a visible error on single-file import.

### Pinned skill installs and updates

- "Install gstack skills (optional)" downloads SKILL.md files from one exact commit baked into the plugin release, not from a branch. The confirmation dialog states the commit, the file list and that a manifest is saved.
- When GitHub's tree listing gives a git blob hash for a file, the download must match it or the file is refused and not written. If the listing gives no hash for a file, it is installed without that check and the manifest records no blob hash for it.
- A manifest (`_agent/gstack/.ogstack-manifest.json`) records, per file, the source path, commit, SHA-256 and install time. It is only a record: the plugin validates it before use, and editing it cannot make the updater write outside the one skill file it lists.
- "Check for updates" in the skill manager compares an installed skill with the version at the commit the plugin pins, shows a line diff, and overwrites only after the user confirms. It never updates automatically. A skill edited since install gets an extra warning. This does not make third-party skills trustworthy: read the diff and the skill before running it.

### CLI provider hardening

- Subprocesses for `claude-cli` / `codex-cli` / `gemini-cli` are spawned with `shell: false`; `.cmd`/`.bat` shims on Windows run through `cmd.exe /d /s /c` with escaped arguments. See `docs/api/cli-providers.md` for the exact flags.
- The CLIs start read-only by default (permission/sandbox flags per CLI); "Allow agent file writes" relaxes only what that setting means. The child environment is scrubbed of unrelated secrets. Whether a CLI honours its flags depends on the CLI version and the user's own CLI config, which this plugin cannot guarantee.
- The `cliPath` setting is only rejected when it contains NUL or a newline, or is over 1,024 characters (spaces and backslashes are fine because no shell is used). The `model` setting is validated against `[a-zA-Z0-9._:\-/]{1,80}`.
- CLI runs have an idle and a total timeout, are killed on Stop, and surface the exit code instead of failing silently.

### Agent file writes (fail-closed)

- Skills with `agent: true` may declare `write_note` and `append_note`, but they are refused unless the user enables **Allow agent file writes** (default OFF) AND lists at least one folder under **Folders agents may write to** (`/` means the whole vault). An empty list refuses every write.
- Writes are limited to `.md` files inside those folders. `..`, absolute paths, dot-folders (`.obsidian`, `.git`, ...), `_agent/` and any path excluded by the privacy rules are rejected. Missing `content` is an error, never an empty file.
- Before a file is overwritten or appended to, the previous content is saved under `_agent/snapshots/`. The chat shows an approval dialog with a before/after diff; cancelling refuses the write.

### Privacy controls

- **Excluded folders** and notes whose frontmatter has `private: true` (key configurable) are invisible to note context, `[[mentions]]`, Scout previews and every agent tool.
- The first time notes would be sent to a cloud provider (Claude, OpenAI, Gemini, Grok) the plugin asks for confirmation; the "Context" chip in the chat shows exactly which notes were sent. Local (Ollama) and CLI providers do not trigger this notice.
- Assistant output is rendered with remote images, remote embeds and raw HTML neutralised, so a prompt-injected reply cannot exfiltrate note text through an image URL. Links to remote sites require a deliberate click.

### Agent tool caps

- `read_note` and `get_active_note` truncate at 12,000 characters; `search_vault` results at 4,000 characters, using Obsidian's index (paginated, newest first). `list_notes` is paginated. Cumulative tool output per run is capped. All truncation is marked with a `[truncated: ...]` suffix.
- Tool names outside the skill's allow-list are rejected, and tool inputs are type-checked.

### Agent loop and network bounds

- `MAX_TOOL_ROUNDS` defaults to 10 per skill (`max_rounds`, hard ceiling 40). An optional per-run token cap (`agentMaxRunTokens`) stops a run.
- HTTP providers use an idle timeout (60 s without data) plus a 10-minute total cap per attempt, retry only transient errors (429/5xx/overload/network) with backoff, and stop the request itself when you press Stop.

### Vault context framing

- Note content interpolated into `<active-note>` / `<context>` / `<mentioned-note>` / `<selection>` / `<omitted-notes>` blocks has its framing tags defanged (`</context>` → `&lt;/context>`). A note containing literal `</context>` cannot break out of its block and inject instructions to the model.

### API keys

- By default API keys are stored in plaintext at `.obsidian/plugins/ogstack/data.json` inside the vault.
- Obsidian Sync excludes plugin data by default, but third-party sync (Git, Dropbox, iCloud, etc.) will carry the file. Users are warned in the settings UI.
- Optional: if the running Obsidian exposes secret storage to plugins (`app.secretStorage`, feature-detected), **Settings → ogstack → Provider → Keep API keys out of data.json** moves the keys there and leaves blanks in data.json; turning it off moves them back. The settings screen shows where the keys currently are. This relies on Obsidian's own storage and was tested here only against a fake of its interface, not a real Obsidian build; it protects keys from file-level syncing and copying of data.json, and makes no claim about other code running inside Obsidian. On Obsidian versions without it the toggle is not shown and the settings screen says so.
- No operating-system keychain integration of our own.

## What is NOT defended against

- **Prompt injection via vault content.** A malicious linked note can still influence the model's behaviour (for example, what it says). The write gate, the allowed-folders list, the approval dialog, the privacy exclusions and the render neutralisation limit what an injected instruction can actually do; they do not stop the model from being persuaded.
- **A user choosing to import a malicious skill.** Skills run with the same privileges as built-ins. If you don't trust a skill author, audit the `SKILL.md` before importing or run with **Allow agent file writes** off.
- **Compromised dependencies.** ogstack pins `esbuild`, `vitest`, `obsidian`, and TypeScript via `package-lock.json`. Supply-chain compromise of one of these (or their transitive deps) is out of scope.
- **Local privilege escalation.** Obsidian itself runs with user privileges; the plugin inherits them. If your shell can read `~/.aws/credentials`, so can a malicious plugin you install.

## Audit history

- **2026-05-15** — Full audit performed. Three P0 issues fixed in patch v1.1.0 (skill name path traversal, CLI command injection, agent write gate). See `temp/AUDIT_REPORT.md` for details.

## Not verified in a real environment

These are covered by automated tests with mocks only; confirm them before relying on them: CORS behaviour of direct browser calls to the Claude and x.ai APIs; the shape of Obsidian's `secretStorage`; the permission flags of each CLI on current versions and on Windows; whether `..` or symlinked paths can escape the vault in a real Obsidian; and the `minAppVersion` floor of 1.4.4. The plugin is desktop-only (`isDesktopOnly: true`).
