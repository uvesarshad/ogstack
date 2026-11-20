# ogstack Overview

> Scope: Central index, tech stack, and architectural baseline for the ogstack Obsidian plugin.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
ogstack is a vault-aware AI chat and skill system for Obsidian (desktop only). The user chats in a floating bar or the sidebar. For every message the plugin rebuilds the context from the bound note: it walks the note graph, scores and optionally re-ranks linked notes with a cheap model, adds `@`-mentioned notes and the editor selection, and packages them into an XML block in the system prompt. Replies stream into the chat; the user decides whether to insert them into a note. Skills (markdown files with YAML frontmatter) add prompts, and agent skills let the model call vault tools behind a write gate. Everything runs inside the Obsidian client: no server, no database, no external SDKs.

## Project Tier and Environment Rationale
ogstack is classified as Tier 3. It has no web backend, but it drives local workflows, spawns CLI child processes, and talks to several external APIs with streaming responses.

- Runtime: Obsidian plugin API under Electron (browser DOM plus Node built-ins for the CLI providers).
- Language: TypeScript compiled by esbuild to a single `main.js`; Vitest (jsdom) for tests.
- Rendering: client-side DOM built through Obsidian helpers. See docs/architecture/rendering-strategy.md.
- Network: Anthropic, OpenAI, Google AI Studio, x.ai, a local Ollama host, and GitHub (skill import, pinned install, update checks). See docs/api/external-services.md.

## Key Architectural Decisions
- No external LLM SDKs (verified: package.json has devDependencies only). Providers use `fetch` or `requestUrl` through one shared stream core, which keeps the bundle small and behaviour uniform (timeouts, retry, abort).
- Context is rebuilt on every turn from stored session state. Chat windows hold no prompt or skill state; a turn is owned by a registry and survives its window.
- Two-stage context: a metadata BFS with scoring and a real token budget (truncate, never silently drop), then optional Context Scout re-ranking for skill chats.
- Chats persist as markdown files in `_agent/chats/` in the vault, with a per-session write queue and merge on outside changes.
- Privacy gate (`src/privacy.ts`) applies to context, mentions and agent tools; for the Claude CLI excluded folders become read-deny rules, while Codex and Gemini CLI cannot honour them. Cloud use, CLI providers included, needs a one-time disclosure naming the company.
- Agent writes are fail-closed: a setting, allowed folders, path rules, a diff approval dialog, a stale check and a snapshot before overwrite. Agent skills run through one provider-neutral loop with native tool-calling adapters; CLI providers run their own agent with a read-only tool allow-list by default; Claude Code may edit files only on an explicit opt-in, inside the allowed folders (docs/api/cli-permissions.md).
- Opt-in, pinned skill install with a hash manifest; nothing downloads at startup.

## Directory Map
- docs/overview.md: this index, glossary, update rules, recent changes.
- docs/architecture/folder-structure.md: source layout and naming conventions.
- docs/architecture/rendering-strategy.md: client runtime, Node usage, caches.
- docs/architecture/data-flow.md: the chat turn pipeline end to end.
- docs/ui/component-library.md: modals, settings tab, chat elements, accessibility.
- docs/ui/layout-system.md: sidebar leaf, floating bar geometry, hotkey and workspace events.
- docs/ui/theming.md: styles.css structure, theme variables, focus, narrow layouts, reduced motion.
- docs/api/llm-providers.md: provider interface, stream core, retry, errors, native tool calling.
- docs/api/cli-providers.md: Claude/Codex/Gemini CLI executors (src/providers/cli/): run options, sessions, env, lifecycle, discovery and status.
- docs/api/cli-permissions.md: CLI argv per purpose, the per-run Claude settings file (deny/allow, hooks off), trust boundary, live findings, tested versions.
- docs/api/cli-output.md: CLI output parsing (reply text, run info and billing, activity rows), error codes and plain-language texts, recorded CLI fixtures.
- docs/api/storage.md: chat file format, write safety, migrations.
- docs/api/external-services.md: every remote endpoint and credential.
- docs/state/app-state.md: settings persistence, startup order, listeners, sidebar state.
- docs/infra/environment.md: build env, settings keys, secret storage, pinned install, mobile.
- docs/infra/testing.md: test layout, mocks and helpers, commands, real-process CLI tests, smoke script, accessibility checks.
- docs/architecture/decisions.md: standing decisions (raw CLI over SDK, subscription wording, CLI login only, which Claudian features to build or reject).
- docs/user/cli-troubleshooting.md: user help for CLI providers (not found, sign-in, billing-key trap, usage limits, privacy limits).
- docs/modules/context-engine.md: BFS, scoring, budget, Scout, mentions, privacy, framing.
- docs/modules/ui-system.md: BarChat, binding, turn lifecycle, rendering, context chip, editor writers.
- docs/modules/inline-edit.md: Rewrite selection with AI: flow, privacy gate, stale check, diff dialog.
- docs/ui/i18n.md: Translation catalogues, t(), adding a string or language, and what is translated so far.
- docs/modules/skill-system.md: skill format, loader, manager/import/lint, pinned install and updates.
- docs/modules/agent-tools.md: vault tools, write gate, agent loop, adapters, events.
- docs/plan/: audit, task list and run notes for the 2026-11 audit run (history; not maintained as docs).

## Cross-Cutting Concerns
- Authentication: API keys are per provider. They live in `data.json` as plain text by default, or in Obsidian secret storage when the user switches it on and the runtime offers it (docs/infra/environment.md). CLI providers use the CLI's own login.
- Error Handling: provider errors are typed and turned into plain-language text by `describeProviderError`. Turns end as ok, partial, error or stopped and are stored with that status; failed turns are skipped on replay.
- Data Fetching: note reads are lazy and cached by mtime. Providers retry 429/5xx/network failures with backoff, and use idle plus total timeouts.
- Styling: one `styles.css` using Obsidian CSS variables; see docs/ui/theming.md.
- Settings writes: one serialized writer (`plugin.saveSettings()`); never call `saveData` directly.

## Glossary
- BFS Traversal: breadth-first walk of forward links from the open note, up to the skill's max depth (ceiling 5), capped at 200 notes.
- Context Scout: a cheap helper model that scores the top 50 candidate notes from short previews; used only for skill chats.
- Context chip: the chip row in the chat window showing what a turn sent (or would send): notes, dropped/truncated, mentions, selection, budget.
- Active / Context Note: the note a chat is bound to (its own note, or the one open when the chat follows the editor).
- Skill: a markdown file with YAML frontmatter and a prompt; `{{VAULT_CONTEXT}}` marks where notes go. Agent skills set `agent: true`.
- Agent loop: the provider-neutral tool-use loop (`src/agent/loop.ts`); adapters convert it to each provider's wire format.
- Native adapters: the OpenAI/Grok, Gemini and Ollama tool-calling adapters in `src/agent/adapters/` (Claude has its own provider method).
- Write gate: the ordered checks in `src/tools/write-gate.ts` every agent write must pass.
- Snapshot: the copy of a note saved to `_agent/snapshots/` before an agent overwrites or appends to it.
- Turn registry: per-session in-flight turn jobs shared by all chat windows; its job is the session lock and holds the abort controller and live buffers.
- Sidecar: a chat markdown file in `_agent/chats/` holding one conversation.
- Manifest: `_agent/gstack/.ogstack-manifest.json`, recording the hashes of installed gstack skills for reviewed updates.
- Scratch chat: a chat with no note (`SCRATCH_NOTE_PATH`).
- Transport (`src/providers/transport.ts`): the one network door for every provider call. It streams with `fetch` and, when the renderer blocks that (CORS), falls back to non-streaming `requestUrl`; the mode is remembered per origin (`getTransportMode`, `resetTransportCache`) and shown in the settings health panel.

## Update Rules
Run this after every change, then print a DOCS UPDATED summary.
- Provider, stream core, retry or error change: docs/api/llm-providers.md (CLI: docs/api/cli-providers.md; endpoints: docs/api/external-services.md).
- Chat turn pipeline, prompt assembly, history budget or outcome mapping: docs/architecture/data-flow.md and docs/modules/ui-system.md.
- Context building, scoring, Scout, mentions or privacy: docs/modules/context-engine.md.
- Skill format, loader, manager, import, install or updates: docs/modules/skill-system.md.
- Agent tools, write gate, loop, adapters or events: docs/modules/agent-tools.md.
- Inline edit (Rewrite selection with AI): docs/modules/inline-edit.md. Strings, languages or the `t()` helper: docs/ui/i18n.md.
- Chat file format, store behaviour: docs/api/storage.md. Settings keys or build env: docs/infra/environment.md and docs/state/app-state.md.
- New or changed CSS, layout or modal: docs/ui/theming.md, layout-system.md or component-library.md.
- Tests, helpers, lint or tooling: docs/infra/testing.md and RELEASING.md. New or removed doc file or folder: this file and docs/architecture/folder-structure.md.
- User-visible change: README.md and CHANGELOG.md (Unreleased).

## Recent Changes
- [2026-11-21] CLI subscriptions job: the Claude, Codex and Gemini CLIs now run with a read-only tool allow-list; Claude Code can edit files only on an explicit opt-in and only inside allowed folders; private and excluded folders are read-denied for Claude; a login-only switch (default on) keeps API keys from silently billing; a billing badge shows who pays; the settings status card has Check and Detect, per-CLI paths and discovery; Claude chats resume their CLI session; failures show typed plain-language messages; activity rows show what a CLI did; Gemini uses structured output when the CLI supports it. Also new: sidebar tabs and Fork from a message, Rewrite selection with AI (diff, accept or reject), image attachments for API vision models, a German UI scaffold (Obsidian's language picks it), CI on macOS and Windows with CodeQL and an audit step, and automated accessibility checks.
- [2026-11-11] Tooling: `strict` TypeScript plus ESLint with the Obsidian community-plugin rules (`npm run lint`, in CI and release), esbuild 0.28, vitest 5; transport mode and a Retry streaming button in the settings health panel.
- [2026-11-11] Audit task-list run, chat: sessions are bound by id; every turn rebuilds its prompt from stored state with a real token budget, fresh mentions, live editor text and selection; replies end as ok/partial/error/stopped with Retry, Regenerate, Edit-last and safe Compact; turns survive closing their window.
- [2026-11-11] Audit run, UI: context chip with per-note detail, provider/model and cost estimate, chat history in the sidebar (search, pin, rename, undo, orphan cleanup, first-run checklist), session picker and Open in sidebar, safe rendering of model output, accessibility and narrow layouts, hotkey left to Obsidian.
- [2026-11-11] Audit run, providers and agents: one shared stream core with typed errors, retries and timeouts; per-provider keys and models, health panel, per-skill overrides; native tool calling for OpenAI, Grok, Gemini and Ollama so agent skills work beyond Claude; read-only CLI flags and a trust boundary doc.
- [2026-11-11] Audit run, safety: agent write gate with allowed folders, approval diff and snapshots; privacy exclusions; cloud disclosure; optional secret storage for keys; hash-verified, opt-in gstack install with manifest and reviewed updates.
- [2026-11-11] Audit run, context and storage: lazy mtime-cached reads, truncation markers, backlink/tag/folder candidates, section and selection extraction; chat files merge outside changes and escape markers.
- [2026-11-11] Audit run, build and docs: plain `X.Y.Z` tags with version-sync scripts, typecheck in build, pinned `obsidian` types, minAppVersion 1.4.4; README, AGENTS.md and every doc brought in line with the code.
- [2026-05-15] Earlier hardening: skill path sanitisation, shell-less CLI spawning, agent write setting (superseded by the 2026-11 write gate).

## Update Triggers
- A doc file is added or removed.
- A major architectural shift or new cross-cutting concern.
- A change that belongs in Recent Changes.

AGENT UPDATE: update docs/overview.md when directories restructure or major features shift.

## Related Docs
- docs/architecture/folder-structure.md: structural layout of files.
- docs/architecture/rendering-strategy.md: client execution model.
- docs/architecture/data-flow.md: data paths.
