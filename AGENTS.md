# Agent Instructions — ogstack

ogstack is an Obsidian plugin (desktop only) written in TypeScript. It runs entirely client-side inside Obsidian. There is no server, no database and no web framework.

## Start here
Read docs/overview.md before doing anything else.
It contains the mental model: stack, architecture, data flow, module map, glossary, and an index of every doc file.

## Documentation index
docs/overview.md lists every doc file and what it covers.
Navigate from there. Do not rely on memory or assumptions.

## Before every task
1. Read docs/overview.md
2. Read the relevant module doc in docs/modules/ (and docs/api/ or docs/architecture/ when the change touches providers, storage or the turn pipeline)
3. Make the change
4. Run the update decision tree in the ## Update Rules section of docs/overview.md, or follow the AGENT UPDATE: tags in the affected doc files
5. Output a DOCS UPDATED summary (which docs changed and why, or "none needed" with the reason) before marking the task complete

## Hard rules
- Never invent file paths, component names, or type names. Verify against the actual codebase.
- No external LLM SDKs and no runtime dependencies. Providers use `fetch` or Obsidian's `requestUrl` (src/providers/, src/agent/adapters/). The bundle is built by esbuild from src/main.ts; `obsidian` and Node built-ins stay external.
- Client-side only. Do not add servers, telemetry, analytics or calls to services other than the user's chosen LLM provider, localhost Ollama, and GitHub (skill import, pinned install, update checks). Document any new endpoint in docs/api/external-services.md.
- Every path that sends note text to a provider must honour the privacy gate (src/privacy.ts: `excludeFolders`, `excludeFrontmatterKey`). This covers context, `@` mentions and agent read tools.
- Agent writes go through the write gate (src/tools/write-gate.ts): fail closed, markdown only, allowed folders, user approval, snapshot first. Never add a write path that skips it, and never widen CLI provider permission flags (docs/api/cli-providers.md).
- Treat model output and note text as untrusted. Render assistant markdown only through the safe renderer in src/chat/render-safety.ts, and keep framing tags escaped in context (src/context-builder.ts).
- Chat windows hold no prompt or skill state: everything a turn needs is read from the stored session (docs/modules/ui-system.md). Settings are written only through `plugin.saveSettings()` / `scheduleSaveSettings()`.
- Never add a setting key without updating docs/infra/environment.md. Never change the chat file format without updating docs/api/storage.md. Never add a CSS class or animation without updating docs/ui/theming.md (and the reduced-motion block).
- Never add a Node-only API to code that must also load without it (CLI providers are desktop only and feature-detected).
- Run `npm run typecheck` (strict mode is on; no `any` shortcuts) and `npm run lint` (ESLint with the Obsidian community-plugin rules) before finishing; both must be clean. Fix lint errors in code. The Obsidian rule set forbids inline `eslint-disable` for its own rules, so a justified exception goes in eslint.config.mjs, scoped to one file, with its reason.
- Do not edit docs/plan/** unless the task is explicitly about the plan files.
- The native-Postgres rule in the global instructions does not apply here: this repo has no database.
- If a docs/ file would exceed 200 lines after your update, split it and update docs/overview.md to list both parts.

## Commands
- `npm test` (Vitest, jsdom, Obsidian mock in src/__mocks__/obsidian.ts), `npm run typecheck`, `npm run build` (typechecks first), `npm run dev` (watch). See docs/infra/testing.md.
- Releases: plain `X.Y.Z` tags, `npm run bump-version`, `npm run check-version`; see RELEASING.md.

## Docs update tags
Throughout the /docs files you will find:
  AGENT NOTE:  — constraint you must follow
  AGENT SEE:   — cross-reference to read
  AGENT AVOID: — anti-pattern to skip
  AGENT UPDATE: — doc files to update when this area changes

## Stack summary
TypeScript, esbuild, Vitest (jsdom), and the Obsidian plugin API, compiled to one client-side `main.js`. LLM providers (Claude, OpenAI, Gemini, Grok, Ollama) are called with native `fetch` and `requestUrl`; the Claude, Codex and Gemini CLIs run as shell-less child processes.

## Key paths
- src/main.ts (plugin entry: commands, ribbon, status bar, settings persistence and secret storage, opt-in gstack install)
- src/bar-chat.ts (the conversation surface used by the floating bar and, embedded, by the sidebar)
- src/sidebar-view.ts, src/sidebar/ (sidebar view, chat history list, first-run checklist)
- src/chat/ (turn runner and registry, prompt builder, history budgeting, compaction, context report, pricing, write approval dialog, note writer, safe rendering, ASK helpers, session ops)
- src/chat-store.ts (markdown chat files in _agent/chats/, write queue, outside-change merge)
- src/context-builder.ts, src/context-scout.ts, src/mention-resolver.ts, src/privacy.ts (context engine and privacy gate)
- src/agent/ (provider-neutral agent loop, runner, per-skill runtime, native tool-calling adapters), src/agent-loop.ts (Claude entry point)
- src/tools/ (vault tools, write gate, path normalisation)
- src/providers/ (streaming core, retry, errors, Claude, OpenAI, Gemini, Grok, Ollama, CLI, models and health helpers)
- src/credentials.ts, src/settings.ts (per-provider keys, settings model and settings tab)
- src/skill-loader.ts, src/skill-runner.ts, src/skill-lint.ts, src/yaml-mini.ts, src/manage-skills-modal.ts, src/import-skill-modal.ts, src/skills/ (skills: loading, auto-insert runner, lint, manager, import, pinned install, manifest, updates)
- src/welcome-modal.ts, src/getting-started.ts (first-run dialogs and cloud disclosure)
- src/__tests__/ (tests; helpers in obsidian-fakes.ts, obsidian-dom-shim.ts, chat/harness.ts, providers/helpers.ts)
- scripts/ (version bump and sync checks, gstack skill sync), styles.css, manifest.json, versions.json
