# Testing Strategy

> Scope: Test organization, frameworks, helpers, and verification commands.
> Rendering context: N/A
> Project tier: 3
> Last updated: 2026-11-21

## Overview
Tests run on Vitest with the jsdom environment (`globals: true`). The plugin runs inside Obsidian's closed Electron app, so tests use a mock of the `obsidian` module plus small purpose-built fakes. They check logic, parsing, state changes and DOM output without opening Obsidian. Do not hard-code test or file counts in docs; run the suite to see them.

## Commands
- `npm test`: run everything once (`vitest run`).
- `npm run test:watch`: watch mode.
- `npm run typecheck`: `tsc --noEmit` over src/ with `strict` on (tests and mocks are excluded from the typecheck; vitest compiles them itself).
- `npm run lint`: ESLint (flat config, eslint.config.mjs) with typescript-eslint and the Obsidian community-plugin rules (eslint-plugin-obsidianmd) over src/ (tests and mocks are not linted). It must exit 0, warnings included. Per-file exceptions live in eslint.config.mjs with their reasons; the Obsidian rules cannot be disabled inline.
- `npm run build`: typechecks, then bundles.
- `npm run check-version`: version files and changelog agree (also covered by src/__tests__/build/).
- `npm run test:a11y`: only the accessibility checks (src/__tests__/a11y/).
- `npm run smoke:cli`: opt-in, never in CI. See "CLI tests" below.
- CI (.github/workflows/ci.yml, Node 22; vitest 5 needs 22.12 or newer): job `test` on ubuntu runs `npm ci`, typecheck, lint, `npm audit --omit=dev --audit-level=high` (zero runtime dependencies, so it guards future additions), tests, the accessibility step and build. Job `cli-spawn` runs only `src/__tests__/providers/cli-spawn.test.ts` on macOS and Windows. A separate workflow, `codeql.yml`, runs CodeQL (javascript-typescript) on push and PR to main and weekly.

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
- CLI provider unit tests (cli.test.ts and friends) inject a fake `childProcess`, `platform`, `env` and binary resolution through the `CliProvider` options; no real process runs there.
- scripts/fake-cli/: `fake-claude.mjs` (and `fake-claude.cmd` for Windows) is a small stand-in for `claude`. It reads stdin, records its argv, the prompt and environment variable names (never values of secrets) in `fake-claude-record.json` in its working directory, and prints a minimal `stream-json` run. The mode is the value after `--model`: `fake-normal`, `fake-hang`, `fake-stubborn` (ignores SIGINT and SIGTERM), `fake-error`, `fake-grandchild` (a child keeps stdout open).
- src/__tests__/a11y/axe-helper.ts: `expectAccessible(root, known?)` runs axe-core in jsdom and fails on serious or critical violations. It switches off the rules jsdom cannot evaluate (colour contrast, target size, link-in-text-block) and the page-level `region` rule, with the reasons in the file.

## CLI tests
- **Real-process tests** (src/__tests__/providers/cli-spawn.test.ts): the real `CliProvider` spawns the fake CLI through the real `child_process` (nothing mocked) in a temp working directory. They check: reply text streams, the prompt arrives on stdin and never in argv, a program path with spaces, `&` and parentheses works (the `.cmd` and cmd.exe route on Windows), abort kills the whole process tree (parent and child pids are gone), a process that ignores polite stop signals is still killed, a grandchild holding stdout does not delay the end, the environment drops unrelated secrets and API-key variables, and on Windows arguments with special characters survive the shim route. The suite is skipped, not failed, where Node's `child_process` is unavailable. CI runs it on macOS and Windows; ubuntu runs it inside `npm test`. They do not depend on the exact flag list.
- **Smoke script** (`npm run smoke:cli`, src/__tests__/smoke/cli-smoke.test.ts, scripts/smoke-cli.mjs): opt-in because it spends a few requests of your own accounts; the test file is skipped unless `OGSTACK_SMOKE=1`, which the script sets. For each installed CLI (claude, codex, gemini) it runs one read-only turn through the real `CliProvider` in a temp vault with one note, then aborts a second run mid-stream. It checks that the flags are accepted, that the run info reports a version and how the turn is billed (it warns loudly when billing is not the subscription), that a reply arrives and that the kill path stops the run quickly, then prints a short table. Claude uses the cheap `haiku` alias; override models with `OGSTACK_SMOKE_MODEL_CLAUDE`, `_CODEX`, `_GEMINI`. Extra arguments go to vitest (`npm run smoke:cli -- -t Claude`). Re-run it on each new CLI release; minimum tested versions: Claude Code 2.1.329, Codex 0.169.0 (Gemini CLI: none yet, it has never been run live).

## Layout
Tests live in src/__tests__/, named after the module (`context-builder.test.ts`), in subfolders when the source has one:
- chat/: turn lifecycle, agent chat, streaming insert, pricing, render safety, UI units and UI, fork, CLI session, image attachments (attachments.test.ts, attachments-ui.test.ts; the composer hook-up is in ui.test.ts).
- providers/: each provider, the stream core, retry, errors, the factory, the interface contract and CLI (unit tests with mocks, plus the real-process cli-spawn.test.ts).
- a11y/: axe-core checks of the welcome modal, the write-approval dialog, the manage-skills modal and the chat surface.
- smoke/: the opt-in real-CLI smoke test (skipped unless `OGSTACK_SMOKE=1`).
- build/: release scripts and the gstack sync script (pure helpers in scripts/lib/).
- top level: chat store (format, manage, sync, attachments, CLI session), sidebar tabs, inline edit, i18n parity, provider image tests (providers/images.test.ts), context builder and scout, mentions, privacy, credentials, settings (providers, migration), sidebar, skills (loader, runner, runtime, lint, install, update, diff), vault tools (and their security cases), agent loop and adapters, welcome, yaml-mini, output router, floating input.

## What is not tested
- No test drives real Obsidian, a real editor or a real network. Provider tests replay recorded-shape streams; the CLI's spawn, kill and Windows `.cmd` handling run against a fake CLI (macOS and Windows in CI) but the real CLIs only run through the opt-in smoke script on a developer's machine (Gemini CLI and Windows have never been run live); secret storage is tested against a fake.
- Visual layout and CSS (containers, focus rings, reduced motion) are not exercised by tests. The a11y checks cannot judge colour contrast or target size because jsdom has no layout; check those by eye.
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
