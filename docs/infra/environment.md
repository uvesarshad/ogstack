# Environment Configuration

> Scope: Environment variables, setting configurations, and secure credential storage.
> Rendering context: N/A
> Project tier: 3
> Last updated: 2026-11-12

## Overview
ogstack has two distinct environment configurations: a build-time system configuration using environment variables for file mirroring, and a runtime user configuration managed through Obsidian settings and persistent storage.

## Build-time Environment Variables
The build system relies on a local .env configuration file placed in the repository root. It contains:
- VAULT_PATH: The absolute system path to a target Obsidian vault directory (the folder containing the .obsidian directory). The build script, defined in esbuild.config.mjs, reads this path to copy compiled bundle files (main.js, manifest.json, and styles.css) directly to the target vault's plugin directory on every compilation turn.

AGENT NOTE: If VAULT_PATH is not configured or is invalid, esbuild will output files to the local dist directory instead of mirroring them into Obsidian.

## Runtime Settings Storage
All user-facing settings are stored in Obsidian's standard data.json configuration file. This file resides inside the plugin directory at the path: .obsidian/plugins/ogstack/data.json. GStackPlugin (src/main.ts) is the only writer: every write goes through one serialized queue (see docs/state/app-state.md).
- Credentials: API keys are kept per provider in apiKeys. When the running Obsidian has secret storage (app.secretStorage, feature-detected), keys are written there instead and data.json holds empty strings for them. Otherwise keys are saved in plaintext in data.json.
- Sync Behaviors: Obsidian Sync excludes plugin configurations from synchronization by default. However, third-party sync protocols (such as Git, iCloud, or Dropbox) will mirror this file across devices. Users sharing their vaults publicly must explicitly exclude data.json to prevent credential leaks (only matters when secret storage is not in use).

### Secret storage boundary
- Detection: app.secretStorage with getSecret and setSecret functions. Absent on older Obsidian versions; the plugin then keeps the plaintext behaviour above. There is no separate "keep keys out of data.json" switch: without secret storage there is nowhere else to put them that survives a restart.
- Slots: one secret per provider (ogstack-key-<providerId>, e.g. ogstack-key-claude) plus ogstack-key-scout for the ranking API key.
- Load: secrets are read into the in-memory settings (apiKeys, scoutApiKey), so credentials.ts (getApiKey, hasCredentials) keeps working unchanged. A key found in data.json with no stored secret is moved into storage and the file is rewritten without it.
- Save: changed keys are written to storage; keys that were stored successfully are blanked in the data.json copy. If setSecret throws for a key, that key stays in data.json rather than being lost.
- Limits: secret storage is local to the device and not synced by this plugin; a user who disables or loses it must re-enter keys.
- Legacy fields: the old single apiKey and model fields are never written any more (data.json carries empty strings). They are read once on load by migrateSettings to seed the saved provider.
- Saves from the settings screen are debounced (about 500 ms) while typing or dragging sliders, and flushed when the tab closes or the plugin unloads.

## Safety Setting Defaults
- Allow Agent File Writes: Stored as allowAgentWrites, this boolean controls whether agent skills can perform write_note and append_note tool operations. By default, it is false (disabled) to block malicious prompt injections from modifying vault notes.

## Settings Keys (contract, 2026-11-11)
New keys in GStackSettings (src/settings.ts), all defaulted in DEFAULT_SETTINGS. migrateSettings(raw) merges defaults over saved data and is idempotent; main.ts must call it when loading data.json.
- apiKeys / models: Per-provider API key and model, keyed by provider id. Replace the single apiKey / model, which stay as deprecated read-only migration sources: migrateSettings copies them only into the saved provider's entry, never to another provider. Read through getApiKey / getModel in src/credentials.ts, which apply the same rule.
- excludeFolders (default empty) and excludeFrontmatterKey (default "private"): Notes in these folders, or carrying that frontmatter key, are never sent to a provider.
- allowedWriteFolders (default empty): When non-empty, agent write tools may only write inside these folders.
- maxOutputTokens (default 8192): Output cap passed to providers via LLMRequest.maxOutputTokens. Shown as "Max output tokens" in settings. A skill can override it with `max_output_tokens` in its frontmatter (along with `provider` and `model`; see resolveSkillRuntime in src/agent/runtime.ts).
- agentMaxRunTokens (default 0 = no limit): Agent runs stop with a `run_cap` error once input + output tokens across all steps pass this. Settings, Agent safety, "Agent token limit". Callers pass it as `maxRunTokens`; migrateSettings repairs non-numbers and negatives to 0.
- hasSeenWelcome, gstackSkillsWritten, cloudDisclosureAccepted (default false): One-time flags for the welcome notice, bundled skill seeding, and the cloud-provider disclosure.
- sendKey ("enter" or "mod-enter", default "enter"): Which key sends a message. Set in Settings -> ogstack -> Chat; consumers (bar-chat, sidebar-view) read it.
- barGeometry (optional): Saved position and size of the floating bar. Settings -> Reset bar position deletes it; the bar must read the cleared value.
- scoutModel (default "", was gemini-2.0-flash-lite): Empty means "use the cheap default model of the ranking provider", chosen by the providers (defaultScoutModel). On load, a saved gemini-2.0-flash-lite is cleared when the effective ranking provider is not Gemini (normalizeLegacyScout).
- excludeFolders / excludeFrontmatterKey / allowedWriteFolders: editable under Settings -> ogstack -> Privacy and Agent safety (comma-separated folder lists).
- outputMode: no longer shown in settings. Replies go to the chat window; only skills with auto_insert: true write into a note, and they use their own output: field. The stored value is still the fallback for those skills.
- hasSeenWelcome is set when the welcome modal closes (button, Esc or X), and gstackSkillsWritten after an optional skill install. Both live in the settings object, so later saves never drop them.
- disabledSkills (default empty): Skill names the user switched off.

AGENT NOTE: without secret storage, apiKeys values are plaintext in data.json; the same sync warning applies.
AGENT NOTE: Never call saveData directly for settings. Use plugin.saveSettings() (immediate) or plugin.scheduleSaveSettings() (debounced).

## Mobile
CLI providers (claude-cli, codex-cli, gemini-cli) need a child process, so they are Desktop only. On mobile the settings dropdowns leave them out (a saved one stays visible, marked), the CLI path fields are hidden with an explanation, and getProvider throws a plain error. API providers are unaffected; whether they work from the mobile renderer is the unverified CORS question (audit A8).

## Optional gstack skill install
- Nothing is downloaded on startup. The install runs only from the command "Install gstack skills (optional)", the welcome-modal button, or the settings button.
- Source is pinned to an exact commit (GSTACK_PINNED_SHA in src/main.ts, resolved from garrytan/gstack main on 2026-11-11). The owner should review upstream and bump it deliberately.
- Limits: at most 80 skills, 64 KB per file, 2 MB total; folder and frontmatter names must match ^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$; the five built-in names are skipped; existing files are never overwritten. A confirmation dialog lists the names and the commit first.

## Update Triggers
- When a new environment variable is added to the esbuild pipeline.
- When new API provider options or keys are added to settings.ts.
- When the storage location or sync exclusion policy of keys changes.
- When GSTACK_PINNED_SHA or the install caps change.

AGENT UPDATE: update docs/infra/environment.md when settings keys or build environment variables change.

## Related Docs
- docs/overview.md — General project tech stack.
- docs/infra/testing.md — Local test execution environment.
