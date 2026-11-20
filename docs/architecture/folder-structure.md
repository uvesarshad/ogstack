# Folder Structure

> Scope: Directory mapping, conventions, and layout rules.
> Rendering context: N/A
> Project tier: 3
> Last updated: 2026-11-21

## Overview
ogstack compiles `src/main.ts` into one `main.js` at the repo root (esbuild, CJS). Obsidian loads `main.js`, `manifest.json` and `styles.css`. Source is flat at the top level for the plugin shell and split into folders by concern for logic that grew.

## Repo root
- src/: all TypeScript source.
- skills/: the five built-in skill markdown files (campaign, outline, plan, research, review). `scripts/sync-gstack-skills.mjs` regenerates `src/builtin-skills.ts` from this folder. Do not edit `builtin-skills.ts` by hand.
- scripts/: Node scripts: `bump-version.mjs`, `check-version-sync.mjs`, `sync-gstack-skills.mjs` (pinned download to git-ignored `temp/`), `skill-sizes.mjs`; helpers in `scripts/lib/`.
- docs/: this documentation. docs/plan/ holds the audit, task list and run notes.
- public/: README images.
- .github/workflows/: `ci.yml` (typecheck, tests, build) and `release.yml` (tag-triggered release).
- main.js, manifest.json, styles.css: the release files (`main.js` is generated; `npm run build` writes it).
- versions.json, package.json, RELEASING.md, SECURITY.md, CHANGELOG.md, AGENTS.md, README.md.

## src/
Plugin shell and UI (top level):
- main.ts: plugin class: commands, ribbon, status bar, settings persistence, secret storage, opt-in gstack install.
- bar-chat.ts: `BarChat`, the conversation surface (floating bar, and embedded in the sidebar).
- sidebar-view.ts: `OgstackSidebarView` (sessions list plus embedded chat).
- settings.ts: `GStackSettings`, defaults, migration, validation, settings tab.
- credentials.ts: per-provider keys, models and provider capability helpers.
- welcome-modal.ts, getting-started.ts: first-run modal, install confirmation, cloud disclosure, welcome note.
- floating-input.ts: progress panel for the auto-insert skill runner.
- manage-skills-modal.ts, import-skill-modal.ts, skill-lint.ts: skill dialogs.
- skill-loader.ts, skill-runner.ts, output-router.ts, builtin-skills.ts, yaml-mini.ts: skill parsing, loading, the auto-insert runner, editor routing.
- context-builder.ts, context-scout.ts, mention-resolver.ts, privacy.ts: context engine and privacy gate.
- chat-store.ts: chat files, cache, write queue, rename/delete handling.
- agent-loop.ts: Claude agent entry point and re-exports.

Folders:
- src/chat/: window-independent chat logic: turn-runner, turn-registry, prompt-builder, history, compaction, session-ops, session-menu, context-report, pricing, tool-details, write-approval, note-writer, render-safety, asks, ask-ui, autosize, geometry, fork, cli-session, attachments, attachments-ui.
- src/sidebar/: sessions list rendering (session-list.ts), the first-run checklist (onboarding.ts) and the chat tabs (tabs.ts).
- src/i18n/: translations: index (`t`, locale), en, de, note-en, note-de (the first-run note per language).
- src/inline-edit/: Rewrite selection with AI: index (command and menu), run (flow), prompt, ui (dialogs).
- src/agent/: provider-neutral loop (loop.ts), types, shared guarded tool executor (shared.ts), runner (run-agent.ts), per-skill runtime (runtime.ts), and adapters/ (openai, gemini, ollama, schema, stream).
- src/tools/: vault-tools.ts (tool schemas and executors), write-gate.ts, tool-paths.ts.
- src/providers/: provider-interface, stream-core, transport (fetch with a requestUrl fallback for CORS-blocked renderers), retry, errors, claude, openai, gemini, grok, ollama, cli (barrel), models, scout-target, health, platform.
- src/skills/: gstack install plan and writer, manifest, GitHub download helpers, hashing, line diff, update checks.
- src/__mocks__/obsidian.ts: the Obsidian mock the tests alias to. src/__mocks__/obsidian-globals.ts: vitest setup that defines the Obsidian DOM globals jsdom lacks.
- src/__tests__/: tests and helpers; see docs/infra/testing.md.

## Naming Conventions
- Files: kebab-case (`bar-chat.ts`, `turn-runner.ts`). Classes: PascalCase (`BarChat`, `ChatStore`, `ClaudeProvider`).
- src/providers/cli/: the CLI providers split by concern: types (shared CLI contracts), binary (validation, discovery), prompt, args (permission flags), env (child environment), windows (cmd shims), parsers (output events), errors, run (`CliProvider`).
- Tests: `<module>.test.ts` under `src/__tests__/`, in a subfolder when the source has one (`chat/`, `providers/`, `build/`).
- CSS classes: `gstack-` prefix (`gstack-bar2-*` for the chat surface, `gstack-chat-*` for the sidebar shell). The prefix is historical; the plugin id is `ogstack`.
- Inside the user's vault, ogstack uses `_agent/`: custom skills, `_agent/chats/` (chat files, backups), `_agent/gstack/` (opt-in installs and manifest) and `_agent/snapshots/` (pre-write copies).

## Shared vs Co-Located
- One global `styles.css` at the root (Obsidian ships a single stylesheet).
- Logic used by both the floating bar and the sidebar lives in modules both import (for example src/chat/ and yaml-mini.ts), never in one surface and re-imported from the other. `bar-chat.ts` deliberately does not import `sidebar-view.ts` (the sidebar imports the bar).

## Update Triggers
- Folders are added, removed or renamed; files move between folders.
- Naming conventions or root-level files change.

AGENT UPDATE: update docs/architecture/folder-structure.md (and the directory map in docs/overview.md) when folders are renamed or conventions shift.

## Related Docs
- docs/overview.md: directory list.
- docs/architecture/rendering-strategy.md: compilation targets.
