# Testing Strategy

> Scope: Test organization, frameworks, helpers, and verification commands.
> Rendering context: N/A
> Project tier: 3
> Last updated: 2026-11-11

## Overview
Tests run on Vitest with the jsdom environment (`globals: true`). The plugin runs inside Obsidian's closed Electron app, so tests use a mock of the `obsidian` module plus small purpose-built fakes. They check logic, parsing, state changes and DOM output without opening Obsidian. Do not hard-code test or file counts in docs; run the suite to see them.

## Commands
- `npm test`: run everything once (`vitest run`).
- `npm run test:watch`: watch mode.
- `npm run typecheck`: `tsc --noEmit` over src/ with `strict` on (tests and mocks are excluded from the typecheck; vitest compiles them itself).
- `npm run lint`: ESLint (flat config, eslint.config.mjs) with typescript-eslint and the Obsidian community-plugin rules (eslint-plugin-obsidianmd) over src/ (tests and mocks are not linted). It must exit 0, warnings included. Per-file exceptions live in eslint.config.mjs with their reasons; the Obsidian rules cannot be disabled inline.
- `npm run build`: typechecks, then bundles.
- `npm run check-version`: version files and changelog agree (also covered by src/__tests__/build/).
- CI (.github/workflows/ci.yml): `npm ci`, typecheck, lint, tests, build (Node 22; vitest 5 needs 22.12 or newer).

## Configuration
vitest.config.mts excludes `node_modules` and `.claude/` (agent worktrees), uses jsdom, aliases `obsidian` to src/__mocks__/obsidian.ts, and runs src/__mocks__/obsidian-globals.ts before every file. That setup file defines the globals Obsidian provides but jsdom does not (`createEl`, `createDiv`, `createSpan`, `createFragment`, `activeDocument`, `activeWindow`) plus `Node.instanceOf`, so source can use the Obsidian helpers the lint rules require. The `obsidian` npm package is types only at runtime. Tooling: vitest 5, esbuild 0.28.

## Mocks and helpers
- src/__mocks__/obsidian.ts: shared mock of `Platform` (desktop, not mac), `Plugin`, `App`, `Vault`, `Workspace`, `MetadataCache`, `TFile`, `Modal`, `ItemView`, `Notice`, `Component`, `Setting`, `PluginSettingTab`, `MarkdownRenderer`, `requestUrl` and friends. It is deliberately thin.
- Known limits of that mock: `Modal` and `PluginSettingTab`/`Setting` cannot be constructed usefully (their element helper recurses forever) and cannot fire `onChange` callbacks. Tests that need them use `vi.mock("obsidian", ...)` with the fakes below.
- src/__tests__/obsidian-fakes.ts: working `Modal`, `PluginSettingTab` and `Setting` fakes (text, dropdown, toggle, slider, button) that can fire change callbacks.
- src/__tests__/obsidian-dom-shim.ts: `installObsidianDom()` adds `createEl`, `createDiv`, `createSpan`, `addClass`, `empty` and friends to jsdom elements so views run `onOpen` and render against real DOM.
- src/__tests__/chat/harness.ts: chat lifecycle harness: a real `ChatStore` on a fake vault (`FakeVault`: files, contents, active note, edits), a scriptable provider, and DOM setup.
- src/__tests__/providers/helpers.ts: `streamResponse` and friends to build fake streaming `Response` objects (chunk splits, hangs, cancel hooks) for provider and stream-core tests.
- src/__tests__/skill-test-utils.ts: an in-memory vault adapter and event bus (`makeFakeApp`, `skillMd`) for the loader, manager, importer and linter.
- CLI provider tests inject fake `childProcess`, `platform`, `env` and binary resolution through the `CliProvider` options; no real CLI is run.

## Layout
Tests live in src/__tests__/, named after the module (`context-builder.test.ts`), in subfolders when the source has one:
- chat/: turn lifecycle, agent chat, streaming insert, pricing, render safety, UI units and UI.
- providers/: each provider, the stream core, retry, errors, the factory, the interface contract and CLI.
- build/: release scripts and the gstack sync script (pure helpers in scripts/lib/).
- top level: chat store (format, manage, sync), context builder and scout, mentions, privacy, credentials, settings (providers, migration), sidebar, skills (loader, runner, runtime, lint, install, update, diff), vault tools (and their security cases), agent loop and adapters, welcome, yaml-mini, output router, floating input.

## What is not tested
- No test drives real Obsidian, a real editor or a real network. Provider tests replay recorded-shape streams; CLI tests use mocked child processes (flags and escaping are unit-tested, not run against live CLIs or on Windows); secret storage is tested against a fake.
- Visual layout and CSS (containers, focus rings, reduced motion) are not exercised by tests.
- Whether the Claude API is reachable from Obsidian's renderer (CORS) needs a manual check with a real key.

AGENT NOTE: when you add a feature, add its tests next to the module's existing test file. Turn every bug you fix into a regression test.
AGENT NOTE: vitest 4+ reuses an existing `vi.spyOn` spy on the same method, so call `vi.restoreAllMocks()` in `afterEach` when a file spies on a prototype method across tests (see agent-loop.test.ts).
AGENT NOTE: reuse the fakes above rather than extending the shared obsidian mock's Modal or Setting.

## Update Triggers
- The test framework, config or aliases change.
- Helpers or fakes are added, removed or renamed.
- Test folders are restructured.

AGENT UPDATE: update docs/infra/testing.md when test configuration, helpers or structure change.

## Related Docs
- docs/overview.md — General tech stack.
- docs/infra/environment.md — Environments and variables.
