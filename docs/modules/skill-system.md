# Skill and Agent Tool System

> Scope: Skill parsing, the folder loader and hot-reload, the manage/import/lint dialogs, the pinned install and updates, and how skills reach the agent loop.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-11

## Overview
The skill system loads, parses and runs AI skills. It registers built-in and custom skills as commands (`ogstack: gs: <Name>` in the palette; Obsidian adds the plugin prefix) and keeps them in sync with the `_agent/` folder. The five built-ins are research, campaign, plan, outline and review (src/builtin-skills.ts, generated from skills/). In the chat a skill is selected with `/name rest`; it is stored on the session (`skillName`, and `agentSkillName` for agent skills) and each turn rebuilds its prompt from it. Agent skills drive a tool-use loop on every provider with a native adapter. Vault tools and the write gate are documented in docs/modules/agent-tools.md.

## Key Modules
- skill-loader.ts: `parseSKILL`, `createSkillLoader`, `listSkillFiles`, `resolveDuplicates`, `isSafeSkillName`, tool-name helpers.
- yaml-mini.ts: the small frontmatter parser (see Frontmatter).
- manage-skills-modal.ts: `ManageSkillsModal`, the "Manage installed skills" dialog.
- import-skill-modal.ts: `ImportSkillModal`, the GitHub and local-file importer.
- skill-lint.ts: `lintSkills`, `SkillLintModal`, `runSkillLint`.
- floating-input.ts: the progress panel used by skill-runner (progress mode only).
- skill-runner.ts: `runSkill`, the one-shot runner for `auto_insert` skills run from the palette (no agent loop).
- agent-loop.ts, src/agent/: the agent loop and adapters; see docs/modules/agent-tools.md.
- skills/: the pinned-install and update helpers (see Pinned install, manifest and updates): `gstack.ts` (plan, download, verify, write), `manifest.ts`, `github.ts`, `hash.ts`, `diff.ts`, `update.ts`.

AGENT SEE: docs/modules/agent-tools.md for the tool list, `allowAgentWrites`, write-folder gating and caps.

## Frontmatter
A skill is a markdown file that starts with a `---` block. A leading BOM, CRLF line endings and an empty `---`/`---` block are tolerated (an empty block fails the required-fields check, it does not swallow the body).

Required: `name`, `description`. Optional keys (hyphenated aliases such as `allowed-tools` also work):
- `output` (inline | new-note), `mode` (oneshot | interactive), `auto_insert`, `agent` (true | false). `output` and `auto_insert` matter only for skills that write into a note: everything else answers in the chat (settings.outputMode is a hidden fallback for those skills).
- `max_depth`: clamped to 0..5 (the BFS ceiling). `max_tokens`: values <= 0 are ignored, capped at 200000.
- `allowed_tools`: allow-list of ogstack tool names (VAULT_TOOLS keys, e.g. `read_note`). Other names such as `Bash` or `Read` are not tools here and are dropped when tools are resolved.
- `max_rounds`: agent round ceiling, hard cap 40.
- `provider`, `model`, `max_output_tokens` (clamped to 64000): per-skill overrides, applied by `resolveSkillRuntime` (src/agent/runtime.ts) in chat turns and in `runSkill`. The key and saved model come from the overridden provider, never the main one; an unknown provider is a plain-language error.
- `version`, `source`: free text shown in the manager when present.
- `Skill.sourcePath` records the file the skill came from ("built-in" for embedded skills).

### YAML subset (yaml-mini.ts)
Plain and quoted scalars, block scalars with any indicator (`|`, `>`, `|-`, `>+`, `|2`, `>-2`), block sequences (items may carry `# comments`, ignored when quoted), flow lists including ones that span several lines (returned as `[a, b]`). Anchors, nested maps and tags are not supported; unsupported indented lines are skipped. Bad keys, duplicate keys, unterminated quotes and unclosed flow lists make the parse fail (null).

AGENT AVOID: do not add YAML features without tests in src/__tests__/yaml-mini.test.ts; SKILL.md files in the wild are varied.

## Loader and hot-reload
- Layouts under `_agent/`: flat `skill.md`, foldered `skill/SKILL.md`, and bundles `bundle/skill/SKILL.md` up to 5 levels deep (auxiliary `.md` files below the root are ignored). Identity is the frontmatter `name`, not the path.
- `createSkillLoader(app, pluginDir, registrar, host?)`: `host` is the plugin (anything with `settings.disabledSkills` and an optional `saveSettings`). Without it nothing is disabled.
- `loadAll()` reconciles: it computes the full desired set (built-ins plus custom, minus disabled) and makes the registry match. Removed skills are unregistered, changed skills are re-registered, unchanged skills are left alone. Calls are serialised.
- Vault events are ignored until the first `loadAll()`, and only paths inside `_agent/` (or any `SKILL.md`) schedule a reload; `.md` only for modify events. Reloads are debounced (300ms). A rename counts if either the old or new path qualifies.
- `removeCommand` is a private Obsidian API; every unregister call is wrapped in try/catch.
- Names must pass `isSafeSkillName` (letters, digits, `-`, `_`, max 40, starting alphanumeric) because they become command ids. Others are skipped with a Notice.
- Duplicates: one deterministic winner (shallowest path, then alphabetical). Losers are reported by Notice and console, and exposed by `getCollisions()` (winner first). A custom skill named like a built-in is skipped and reported.
- Warnings are collected into one Notice per load. Watcher reloads only announce problems not already shown.
- Empty tool set: a skill whose `allowed_tools` names none of the real tools gets a console warning and a Notice, because it would run with no tools.
- Disabled skills (`settings.disabledSkills`) are not registered, built-ins included. The manager saves the list through `saveSettings` and calls `onChanged`, which reloads.

AGENT NOTE: main.ts must pass the plugin as the 4th loader argument and 3rd manager argument for enable/disable to work.

## Manage skills dialog
- One `render()` function draws everything; there is no manual onOpen/onClose re-entry.
- Lists every skill file the loader sees (nested bundles included), grouped by source folder, with agent, version, disabled, duplicate and "not loaded" tags and the `source:` line when known.
- Enable/Disable appears when a settings host is supplied.
- "Check for updates" appears on skills that a manifest lists (see below); it never runs on its own.
- Delete uses an in-modal confirm step. It removes only the skill's own folder, never a shared parent: a flat skill or a `SKILL.md` directly in `_agent/` is removed as a file, and a folder that also contains another skill loses only its `SKILL.md`.

## Import dialog
- Single file URL: fetches, then shows a preview (name, description, agent flag, declared tools, a warning for an empty tool set, a note when write tools are listed) and an overwrite warning. Nothing is written until the user confirms.
- Repo URL: scans at most `SCAN_CAP` (100) markdown files, `SKILL.md` first, with a live "Scanning i/n, k found" line and a Cancel scan button. Closing the dialog also stops the scan. Request paths are percent-encoded. Selection is by repo path, the label always shows the current count, and installed skills are flagged and need an in-modal overwrite confirm.
- Local files: same overwrite confirm. Write failures are listed per file and `onImported` fires only when something was written.

## Pinned install, manifest and updates
- Install ("Install gstack skills (optional)", `src/skills/gstack.ts`) downloads SKILL.md files at the commit pinned in `GSTACK_PINNED_SHA`, never a branch. Each file is checked against the blob hash the trees API reports for that commit (`checkBlob`, `gitBlobSha` in `hash.ts`, same rule as scripts/lib/gstack.mjs). A file that differs is refused: nothing is written and it is listed in a Notice. A file the API gave no hash for is installed and recorded with `blobSha: null`.
- The confirmation dialog states the pinned commit, how many files can be verified and that a manifest is saved. The dialog (welcome-modal.ts) renders only `source`, `folder`, `names` and the skipped count, so this text rides in `source`; the same lines are also passed as `summary` for a dialog that lists them separately.
- The manifest is written beside the skills at `_agent/gstack/.ogstack-manifest.json`: `{version, repo, commit, installedAt, files[]}` where each file has `name`, repo `path`, `installedPath`, `sha256` (crypto.subtle), `blobSha`, `size`, `commit`, `installedAt`. A second install merges into it. `parseManifest` validates everything (full commit SHA, safe paths under `_agent/`, 64-hex SHA-256) and drops bad entries, because the file lives in the vault.
- Update check (`skills/update.ts`): for a skill the manifest lists, fetch the same repo path at the commit this plugin release pins (other sources have no pinned version, so nothing is offered), verify it against git's hash, require it to be a valid skill with the same name and under 64 KB, then show a unified line diff (`skills/diff.ts`). Nothing is written until the user presses Apply. If the file on disk no longer matches the manifest's SHA-256 the panel warns that the user's edits will be replaced and the button says so. Apply refuses if the file changed after the diff was shown, writes only that one file, and updates its manifest entry. Manifest lookups walk up from the skill's folder to `_agent/`.
- Existing files are never overwritten by the install; the import dialog keeps its own overwrite confirmations.

AGENT NOTE: only skills with a manifest entry get update checks. Skills imported through the import dialog have none.

## Skill lint
`lintSkills(appOrPlugin)` checks every file under `_agent/` without loading anything and returns issues (error, warning, info): no frontmatter, invalid YAML, missing name or description, unsafe name, missing `{{VAULT_CONTEXT}}` (info: context is appended instead), unknown tools (warning), empty tool set (error), duplicate names, built-in conflicts, unreadable files. `SkillLintModal` shows them; `runSkillLint` lints and opens the modal.

## Agent skills in chat
- A skill with `agent: true` run in a chat sets `agentSkillName` on the session, so follow-up messages continue the loop with the same prompt and tools (the toolbar title and skill chip show `agent /name`).
- `resolveTurnMode` (src/chat/turn-runner.ts) picks the path: native adapters (Claude, OpenAI, Grok, Gemini, Ollama) run `runAgent`; `claude-cli` and `gemini-cli` stream plainly because the CLI is its own agent; `codex-cli` answers as plain chat with a notice.
- Rounds: `maxRounds` (default 10, frontmatter configurable, hard cap 40). Full loop, events and caps: docs/modules/agent-tools.md.

## Vault Tools and Write Gating
See docs/modules/agent-tools.md. It is the source of truth for the tool list, caps, the `allowAgentWrites` gate and allowed write folders.

## Update Triggers
- When loader behaviour, reload events or frontmatter keys change in skill-loader.ts or yaml-mini.ts.
- When the manage, import or lint dialogs change.
- When how skills select a runtime or agent path changes (src/agent/runtime.ts, src/chat/turn-runner.ts).
- When the install, manifest or update flow in src/skills/ changes.

AGENT UPDATE: update docs/modules/skill-system.md when the loader, frontmatter, dialogs or agent loop change.

## Related Docs
- docs/overview.md: glossary and tech stack.
- docs/modules/agent-tools.md: vault tools and write gating.
- docs/api/llm-providers.md: SSE provider interfaces.
- docs/modules/context-engine.md: context gathering BFS.
