# Environment Configuration

> Scope: Environment variables, setting configurations, and secure credential storage.
> Rendering context: N/A
> Project tier: 3
> Last updated: 2026-11-21

## Overview
ogstack has two distinct environment configurations: a build-time system configuration using environment variables for file mirroring, and a runtime user configuration managed through Obsidian settings and persistent storage.

## Build-time Environment Variables
The build system relies on a local .env configuration file placed in the repository root. It contains:
- VAULT_PATH: The absolute system path to a target Obsidian vault directory (the folder containing the .obsidian directory). esbuild.config.mjs (with scripts/lib/vault-path.mjs) reads it to copy main.js, manifest.json and styles.css into `<vault>/.obsidian/plugins/ogstack/` on every build. `.env` is git-ignored and is read only by the build, never by the plugin.

AGENT NOTE: If VAULT_PATH is missing, or the folder does not exist or has no `.obsidian`, the vault copy is skipped with a warning and nothing is created there (a typo cannot create stray folders). Dev builds then write `main.js` to the repo root; production builds (`npm run build`) always write `main.js`, `manifest.json` and `styles.css` to the repo root and additionally mirror to the vault when VAULT_PATH is valid.

## Runtime Settings Storage
All user-facing settings are stored in Obsidian's standard data.json configuration file. This file resides inside the plugin directory at the path: .obsidian/plugins/ogstack/data.json. GStackPlugin (src/main.ts) is the only writer: every write goes through one serialized queue (see docs/state/app-state.md).
- Credentials: API keys are kept per provider in apiKeys and are saved in plaintext in data.json by default. If the running Obsidian has secret storage (app.secretStorage, feature-detected) the user can switch on "Keep API keys out of data.json" (setting keysInSecretStorage); keys then live in secret storage and data.json holds empty strings for them.
- Sync Behaviors: Obsidian Sync excludes plugin configurations from synchronization by default. However, third-party sync protocols (such as Git, iCloud, or Dropbox) will mirror this file across devices. Users sharing their vaults publicly must explicitly exclude data.json to prevent credential leaks (only matters when secret storage is not in use).

### Secret storage boundary
- Detection: app.secretStorage with getSecret and setSecret functions. Absent on older Obsidian versions; the plugin then keeps keys in data.json, the settings screen shows no toggle and says so plainly. The secret storage API shape is assumed from feature detection and has not been verified against a real Obsidian build (tests use a fake).
- Switch: keysInSecretStorage (default false), Settings -> ogstack -> Provider -> "Keep API keys out of data.json". Only shown when secret storage is available. A status line always says where keys are: "stored in secret storage" or "stored in data.json (synced with your vault ...)", and counts keys that could not be moved.
- Migration, on: keys in memory are written to storage first (an in-memory key wins over an older stored copy), then data.json is rewritten with blanks. Off: data.json is rewritten with the keys first, then the stored copies are set to empty strings (the API has no delete we rely on). If storage refuses a key it stays in data.json and the status line says so.
- Older builds moved keys into storage without a switch. A data.json with no keysInSecretStorage value, in a runtime whose storage already holds ogstack keys, is treated as switched on so those keys are not orphaned.
- If the switch is on but this device has no secret storage (vault moved to an older Obsidian), nothing is blanked in data.json and the keys stored elsewhere are not loaded; the settings screen explains this.
- Slots: one secret per provider (ogstack-key-<providerId>, e.g. ogstack-key-claude) plus ogstack-key-scout for the ranking API key, and one per CLI for its environment lines (ogstack-cli-env-<cliId>, e.g. ogstack-cli-env-claude-cli; see cliEnv below).
- Load: secrets are read into the in-memory settings (apiKeys, scoutApiKey), so credentials.ts (getApiKey, hasCredentials) keeps working unchanged. A key found in data.json with no stored secret is moved into storage and the file is rewritten without it.
- Save: changed keys are written to storage; keys that were stored successfully are blanked in the data.json copy. If setSecret throws for a key, that key stays in data.json rather than being lost.
- Limits: secret storage is local to the device and not synced by this plugin; a user who disables or loses it must re-enter keys on other devices.
- Legacy fields: the old single apiKey and model fields are never written any more (data.json carries empty strings). They are read once on load by migrateSettings to seed the saved provider.
- Saves from the settings screen are debounced (about 500 ms) while typing or dragging sliders, and flushed when the tab closes or the plugin unloads.

## Safety Setting Defaults
- Allow Agent File Writes: Stored as allowAgentWrites, default false. It is the first check of the write gate for write_note and append_note (docs/modules/agent-tools.md). When on, ogstack's own tools (API providers and Ollama) still need an allowed folder and an approval, and snapshot the file first. The setting's text says exactly that. It no longer changes the CLI providers' flags on its own (A1): CLI edits need an agent skill run, allowAgentWrites, cliDirectEdits and a non-empty allowedWriteFolders (docs/api/cli-providers.md).

## Settings Keys (contract, 2026-11-11)
New keys in GStackSettings (src/settings.ts), all defaulted in DEFAULT_SETTINGS. migrateSettings(raw) merges defaults over saved data and is idempotent; main.ts must call it when loading data.json.
- apiKeys / models: Per-provider API key and model, keyed by provider id. Replace the single apiKey / model, which stay as deprecated read-only migration sources: migrateSettings copies them only into the saved provider's entry, never to another provider. Read through getApiKey / getModel in src/credentials.ts, which apply the same rule.
- excludeFolders (default empty) and excludeFrontmatterKey (default "private"): Notes in these folders, or carrying that frontmatter key, are never sent to a provider.
- allowedWriteFolders (default empty): When non-empty, agent write tools may only write inside these folders.
- maxOutputTokens (default 8192): Output cap passed to providers via LLMRequest.maxOutputTokens. Shown as "Max output tokens" in settings. A skill can override it with `max_output_tokens` in its frontmatter (along with `provider` and `model`; see resolveSkillRuntime in src/agent/runtime.ts).
- agentMaxRunTokens (default 0 = no limit): Agent runs stop with a `run_cap` error once input + output tokens across all steps pass this. Settings, Agent safety, "Agent token limit". Callers pass it as `maxRunTokens`; migrateSettings repairs non-numbers and negatives to 0.
- hasSeenWelcome, gstackSkillsWritten, cloudDisclosureAccepted (default false): One-time flags for the welcome notice, the optional gstack install having run, and the cloud-provider disclosure.
- provider (default "claude"), ollamaHost (default http://localhost:11434): the main provider and Ollama host. cliPath: legacy single CLI binary path, now a read-only migration source (like apiKey); see cliPaths.
- maxTokens (default 6000, slider 1000-16000): the note budget for linked notes; a skill's `max_tokens` overrides it. compactionThreshold (default 8000, not in the settings screen): estimated chat tokens above which the chat offers Compact. contextDecayDays (default 14).
- scoutEnabled (default true), scoutProvider ("inherit" or a provider id), scoutApiKey, scoutCliPath, scoutOllamaHost: the note-ranking (Context Scout) model and where it runs. The scout key is also a secret-storage slot.
- sendKey ("enter" or "mod-enter", default "enter"): Which key sends a message. Set in Settings -> ogstack -> Chat; consumers (bar-chat, sidebar-view) read it.
- barGeometry (optional): Saved position and size of the floating bar. Settings -> Reset bar position deletes it; the bar must read the cleared value.
- scoutModel (default "", was gemini-2.0-flash-lite): Empty means "use the cheap default model of the ranking provider", chosen by the providers (defaultScoutModel). On load, a saved gemini-2.0-flash-lite is cleared when the effective ranking provider is not Gemini (normalizeLegacyScout).
- excludeFolders / excludeFrontmatterKey / allowedWriteFolders: editable under Settings -> ogstack -> Privacy and Agent safety (comma-separated folder lists).
- outputMode: no longer shown in settings. Replies go to the chat window; only skills with auto_insert: true write into a note, and they use their own output: field. The stored value is still the fallback for those skills.
- hasSeenWelcome is set when the welcome modal closes (button, Esc or X), and gstackSkillsWritten after an optional skill install. Both live in the settings object, so later saves never drop them.
- disabledSkills (default empty): Skill names the user switched off.
- keysInSecretStorage (default false): see Secret storage boundary. migrateSettings accepts only a real `true`.
- autoInsertReplies (default false): "Auto-insert replies" toggle under Settings -> ogstack -> Where replies go. When on, a finished chat reply is inserted into the bound note automatically; when off, nothing is written until the user presses Insert, Append or Copy. The setting only stores the choice; the chat surfaces implement the behaviour.

### CLI provider keys (contract, 2026-11-21)
All five are defaulted in DEFAULT_SETTINGS and repaired by migrateSettings; maps keep only the three CLI ids as keys.
- cliPaths (default empty map): binary path per CLI (claude-cli, codex-cli, gemini-cli); missing or "" = auto-detect (PATH, then the folders Detect found this session, then the standard install folders). Read through getCliPath in src/credentials.ts. Migration, once (only when the saved data has no cliPaths): a non-empty legacy cliPath goes to the saved provider when it is a CLI, else to the CLI its file name names (claude, codex, gemini, optional .exe/.cmd/.bat), else to claude-cli. UI: Settings -> ogstack -> Provider -> "CLI binary path", shown for the selected CLI provider only; it reads and writes cliPaths[provider] (never the legacy cliPath). A path whose file name is another CLI's program (isPathForOtherCli) is refused with a message and not saved. The Detect button in the CLI's health card can offer "Use this path". Storage: data.json (a path is not a secret).
- cliDirectEdits (default false): lets an agent skill run on a CLI edit notes itself, inside allowedWriteFolders only, with the config dir, `_agent` and excluded folders protected. Only a real `true` counts. UI: Settings -> Agent safety -> "Let the CLI edit files directly (not protected by ogstack's write gate)", shown for a CLI provider (or when already on). The description says: only Claude Code can edit, never `.obsidian`/`_agent`/excluded folders, no diff approval and no snapshot, needs "Allow agent file writes" and a folder; Codex CLI and Gemini CLI stay read-only. It warns "Not active yet" while the prerequisites are missing. Storage: data.json.
- cliLoginOnly (default true; an absent or non-boolean value migrates to true): run the CLIs on their own login (the account the CLI is signed in to) and keep API keys in the environment away from them, so a stray key cannot silently bill an API account. UI: Settings -> Provider -> "Use the CLI's own login only (ignore API keys in the environment)", shown for a CLI provider. Storage: data.json.
- cliEnv (default empty map): extra environment per CLI as KEY=VALUE lines (one per line, `#` comments, keys `[A-Za-z_][A-Za-z0-9_]*`), parsed by parseCliEnv in src/credentials.ts. UI: Settings -> Provider -> "Environment variables for <CLI> (advanced)" (a textarea, selected CLI only); enabled only when secret storage is available and on, otherwise disabled with the reason. Storage: secret storage only (slot ogstack-cli-env-<cliId>); GStackPlugin moves any lines found in data.json into storage on load and writes `cliEnv: {}` to the file. A line that storage refuses stays in data.json (counted by keysLeftInFile, like a key). Turning "Keep API keys out of data.json" off drops the lines from memory but leaves them in storage (restored when it is turned back on); they are never written to data.json. With cliLoginOnly on, API-key variable names in this box are removed too.
- cliLastBilling (default empty map): how each CLI was last seen to be paid for (subscription, api-key, helper, cloud, none, unknown), for the status line. Never holds account details. The settings Check button records it. Storage: data.json.
- cliLastModel (default empty map): the model each CLI last reported using (for example `claude-haiku-5-5`), written after a CLI turn and offered first in that CLI's model suggestions. Only names matching the model-name allowlist are kept. Storage: data.json.

### CLI status and discovery (no stored state)
- The status card (Check) runs only free commands (`--version`, `claude auth status`, `codex login status`); Detect runs `$SHELL -l -c 'printenv PATH'` once per click (5 s limit, never `-i`). Results are kept in memory for the session only (getCliStatusCached, the folders Detect found); nothing is written to settings except cliLastBilling. `claude auth status` also prints an email and organisation: those fields are never read.
- "Send a test message" is separate and uses a little of the CLI account's usage (purpose `side`, no output cap, 60 s limit).

AGENT NOTE: unless keysInSecretStorage is on (and available), apiKeys values are plaintext in data.json; the same sync warning applies.
AGENT NOTE: Never call saveData directly for settings. Use plugin.saveSettings() (immediate) or plugin.scheduleSaveSettings() (debounced).

## Mobile
manifest.json sets `isDesktopOnly: true`, so Obsidian does not load the plugin on mobile today; the remaining notes describe the code's own guards for when that changes. CLI providers (claude-cli, codex-cli, gemini-cli) need a child process, so they are Desktop only. On mobile the settings dropdowns leave them out (a saved one stays visible, marked), the CLI path fields are hidden with an explanation, and getProvider throws a plain error. API providers are unaffected; whether they work from the mobile renderer is the unverified CORS question (audit A8).

## Optional gstack skill install
- Nothing is downloaded on startup. The install runs only from the command "Install gstack skills (optional)", the welcome-modal button, or the settings button.
- Source is pinned to an exact commit (`GSTACK_PINNED_SHA` in src/skills/gstack.ts, re-exported from src/main.ts; resolved from garrytan/gstack main on 2026-11-11). The owner should review upstream and bump it deliberately.
- Limits: at most 80 skills, 64 KB per file, 2 MB total; folder and frontmatter names must match ^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$; the five built-in names are skipped; existing files are never overwritten. A confirmation dialog lists the names and the commit first.
- Integrity: each download is compared with the git blob hash the GitHub trees API reports for the pinned commit (when it provides one) and refused on mismatch. A manifest `_agent/gstack/.ogstack-manifest.json` records repo, commit, and per file the path, SHA-256, blob hash and install time. The skill manager uses it for reviewed updates (see docs/modules/skill-system.md). No new environment variables.

## Update Triggers
- When a new environment variable is added to the esbuild pipeline.
- When new API provider options or keys are added to settings.ts.
- When the storage location or sync exclusion policy of keys changes.
- When GSTACK_PINNED_SHA or the install caps change.

AGENT UPDATE: update docs/infra/environment.md when settings keys or build environment variables change.

## Related Docs
- docs/overview.md — General project tech stack.
- docs/infra/testing.md — Local test execution environment.
