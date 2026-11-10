> Task list: [26-11-08-tasks-ogstack-plugin](./26-11-08-tasks-ogstack-plugin.md)
> Branch: `ogstack-tasks` (local only, never pushed) · Started 26-11-11

# Run manifest: ogstack plugin

Main = Sonnet 5.5 orchestrator. Hotspots (Main only): package.json/lock, tsconfig, manifest/versions, `src/main.ts` (unless granted), `styles.css` (unless granted), `docs/plan/*`, `docs/overview.md`, `AGENTS.md`, `CLAUDE.md`, shared test setup (`src/__mocks__/**`, `vitest.config.ts`), `.github/**` (unless granted).

Baseline (before wave 0): 240 tests, typecheck clean, build OK.

## Blocked on owner / live
- A8 [live]: needs a real Claude/x.ai key to see whether CORS blocks. A defensive fix may land (header is harmless) but the box stays unticked until verified live.
- Live-only checks inside A6/A12/A42/A49/A50/A51/A53/A61/A77/A79: code fix lands, live confirmation is the owner's.

## Waves
- **W0 contracts** (serial, S): settings schema + credential helpers, `LLMRequest` fields, chat session/message schema fields, shared scratch constant. Frozen after.
- **W1 areas** (parallel, S, worktrees): providers · context · skills · tools+agent-loop · settings/main/skill-runner/output-router/welcome.
- **W2 chat core** (O on bar-chat.ts; S on chat-store + sidebar-view).
- **W3 chat UI** (S/O on bar-chat.ts, floating-input.ts, styles.css, serial sub-waves) + build/CI/docs/test backfill in parallel where files are disjoint.
- **W4** close-out: test backfill (A90), docs (A88), full verification.

## Entries
Filled per wave as it starts. Format: id · tier · wave · owns · status · strikes.

### Wave 0 — done (commits cdbf377 + 4 small Main contract commits)
- C1 settings/credentials/LLMRequest/chat-schema contracts (S) · done · 272 tests green.
- C2 `src/privacy.ts`, `injectVaultContext`, `ScoutOptions`, Claude `usage`/`error` events (Main) · done.

### Wave 1 — running (worktrees)
| id | tier | owns | status |
|---|---|---|---|
| W1a HTTP providers + stream core: A8(def.), A9p, A12, A13, A30p, A34p, A65p, A67, A68, A69, A71, A76 | S | src/providers/* except cli.ts, tests/providers except cli.test.ts, docs/api/llm-providers.md, external-services.md | merged |
| W1b CLI providers: A51, A52, A53, A59 | O (security) | src/providers/cli.ts, cli.test.ts, docs/api/cli-providers.md | merged |
| W1c context: A3b, A4b, A5b, A11/A22 tests, A20b, A21, A23, A24, A25, A32c, A60-A64 | S | context-builder/scout/mention-resolver + tests + docs/modules/context-engine.md | merged |
| W1d tools+agent loop: A10a, A30a, A32t, A49t, A50, A65a, A66, A72 | O (security) | src/tools/**, agent-loop.ts + tests, docs/modules/agent-tools.md | merged |
| W1e settings/startup: A32s, A33, A34s, A35, A36, A37, A43, A48, A70, A74, A80-A82, A86, A87 | S | main.ts (grant), settings, welcome, getting-started, skill-runner, output-router, builtin-skills + tests, docs infra/state/ui | merged |

Deferred to wave 2: skills (A46, A47, A54, A73, A75), chat core, chat-store, UI.

### Wave 1 — merged (commits on ogstack-tasks), 710 tests, tsc + build green
Main follow-ups applied: scout providers fail fast; CLI providers get `allowAgentWrites`; Scout skips CLI providers unless configured; settings wording for write folders and CLI path; vitest ignores `.claude/`.
Owner decisions logged by agents: skills now get the full token budget (hidden 0.8 factor removed); gstack skills pinned to SHA f0cd9f8c (opt-in install); default command hotkey kept; secret storage API assumed (`app.secretStorage`), unverified.
Carried into wave 2 (callers must adopt): refillWithScoutResults, resolveMentionsDetailed, buildVaultContext options (liveText/selection/reservedTokens), describeProviderError, ensureCloudDisclosure, setActivity, sendKey, barGeometry reset, runClaudeAgent options (excludeFolders, allowedWriteFolders, confirmWrite, toolCalls in priorMessages, warning/done events), ProviderTimeoutError/AbortError handling, onStop/onUsage/maxOutputTokens/signal in bar-chat requests.
Docs to index in overview.md: docs/api/cli-providers.md, docs/modules/agent-tools.md. skill-system.md write-gating section is stale (skills agent updates).

### Wave 2 — running (worktrees; each agent told to `git reset --hard ogstack-tasks` first because worktrees sometimes start from origin/main)
| id | tier | owns | status |
|---|---|---|---|
| W2a chat core: A1, A2, A3c, A4c, A5c, A6, A7, A9c, A10c, A11c/A22c, A13c, A14, A15, A16, A17, A26, A28, A29, A30c, A32c, A34c, A40, A50w, A57, A86c, A87c | O | src/bar-chat.ts, sidebar-view.ts, src/chat/**, chat tests, docs ui-system + data-flow | running |
| W2b chat store: A18, A19, A45s, A56, A57s, A58, A7b | S | src/chat-store.ts + tests, docs/api/storage.md | running |
| W2c skills: A46, A47, A54, A73, A75, A83fi + lint + per-skill frontmatter | S | skill-loader, yaml-mini, manage/import modals, floating-input + tests, docs/modules/skill-system.md | running |
| W2d build/release: A55, A84, A89, A83 data file | S | package.json(scripts), esbuild config, manifest minApp, .github, scripts, RELEASING/CHANGELOG/SECURITY (grants) | running |

Next: W3 chat UI (bar-chat.ts, styles.css, floating-input follow-ups), native tool-calling adapters, README/AGENTS/docs (A88), test backfill (A90), A8 verification handoff.

### Wave 2 progress
- W2d build/release · merged (A55, A84 ticked; A89 partial: lint/strict/upgrades are owner decisions).
- W2b chat store · merged (A19, A56, A58 ticked; A18/A45/A57 need UI/chat wiring).
- W2c skills · merged (A46, A47, A54, A73, A75 + lint ticked; main.ts wired).
- W2a chat core · running (O).
- W2e provider platform (native tool-calling adapters, per-skill overrides, model pickers/health panel, spend cap, mobile gating) · running (S) — owns providers/**, agent-loop, tools, settings, skill-runner, src/agent/**.
Tick count at this point: 45/125.

### Wave 2 — chat core merged (72/125 ticked)
Main follow-ups: replies appended via merge-safe `addMessage` (extra status/errorText); large-vault notice once per note; `plugin: this` passed to BarChat.
Known gaps carried on: skill-runner still on old Scout re-rank (W2e told to switch); `confirmWrite` modal (W3a); chips/UI (W3a); sidebar list (W3s).

### Wave 3 — running
| id | tier | owns | status |
|---|---|---|---|
| W3a floating bar UI: A24ui, A27, A31, A32chip, A38, A39, A41, A42css, A44, A49, A50modal, A60/A61 callers, A77, A78, A79, A83css, A85, A87, chips, copy buttons, edit-last, session picker | O | bar-chat.ts, src/chat/**, styles.css (grant), chat tests, docs ui-system/theming/layout-system | running |
| W3s sidebar: A45ui, A18ui, A44s, A17s, A42js, first-run checklist | S | sidebar-view.ts, src/sidebar/**, tests (CSS returned to Main) | running |
| W2e provider platform (still running) | S | providers/**, agent-loop, tools, settings, skill-runner, src/agent/** | running |
Then W4: switch bar-chat to runAgent + resolveSkillRuntime, README/AGENTS/docs (A88), test backfill (A90), final verification, A8 handoff.
- Flaky test noted: sidebar-view 'openSession ... focuses the input (A44)' failed once in a full run, passes alone and on re-run (timing). Revisit in final verification.

### Wave 3 — merged (floating bar UI, sidebar, provider platform)
Main wiring: BarChat `openSidebar` → sidebar `openSession`/`openForNote`; removed dead `openChatWithMessage`; status-bar click class; sidebar CSS appended to styles.css; notice prefix unified to `ogstack:`.
Left open on purpose: per-run cost (no price table; tokens only), throttled streaming markdown, auto-insert-replies setting, skill update-from-GitHub diff, tag/folder-aware candidates, secure-keystore keep-keys-out mode, API fallback for CLI, CORS/requestUrl (blocked on A8).
Next (W4): bar-chat → runAgent + resolveSkillRuntime + supportsNativeTools; docs (A88); test gaps (A90); final verify.

### Wave 4 — running (109/125 ticked before it)
| id | tier | owns | status |
|---|---|---|---|
| W4a chat: runAgent + resolveSkillRuntime + supportsNativeTools (A26 close-out), cost readout, throttled streaming markdown, auto-insert replies, tag/folder toggles | S | bar-chat.ts, src/chat/**, credentials.ts, styles.css (grant) + tests | running |
| W4b context: tag- and folder-aware candidates | S | context-builder.ts + tests, docs context-engine | running |
| W4c skills/settings: manifest + hash-verified pinned install, update-from-GitHub diff, auto-insert toggle, keep-keys-out-of-data.json mode | S | main.ts (grant), settings.ts, skill-loader, manage/import modals, src/skills/**, SECURITY.md | running |
Then W5: docs (A88) + test-gap pass (A90) in parallel; final verification; owner handoff (A8, A89 tooling decisions, mobile CORS).

### Wave 4 — merged (1265 tests, tsc + build green)
Chat now runs agent skills on every provider with native adapters; cost estimate in run chip; throttled streaming markdown; auto-insert replies; tag/folder-aware candidates with chip toggles; hash-verified pinned installs with manifest; update-from-GitHub diff; opt-in secret-storage key mode (API assumed `app.secretStorage.getSecret/setSecret`, unverified).
Known small gaps: compaction and Scout ignore a skill's provider override; context-report labels don't yet name tag/folder `via`; Opus not in the price table (tokens only).
Next: W5 docs (A88) + test gaps (A90) in parallel, then final verification and owner handoff.

### Wave 5 + close-out — 121/125 ticked
- Docs (A88): README, AGENTS.md, CHANGELOG, docs/** rewritten against the code; SECURITY.md updated by Main.
- Tests (A90): +205 tests (chat e2e, provider stream fixtures, security property tests, settings race), shared obsidian mock fixed. 3 real bugs found and fixed by Main (NFC path matching, backtick-in-tag render defang, bar not following note after a turn crossing a note switch); their pinned `it.fails` tests converted to normal tests.
- Final verification (Main, integrated tree): `tsc --noEmit` clean, `vitest run` 65 files / 1470 tests green twice, `npm run build` OK.
- Bundle size: main.js is ~589 KB (baseline ~340 KB); docs/overview.md states a <500 KB goal. Needs an owner decision (what to trim or whether to relax the goal).

Still open (not dispatchable):
- A8 [live]: Claude/x.ai CORS needs a real-key check. A defensive header is in; unverified.
- A89 + "Build/release: eslint…" enhancement: eslint with Obsidian rules, `strict`, esbuild/vitest upgrades are owner decisions (package changes).
- "Mobile readiness": CLI gate done; CORS-safe HTTP providers depend on A8; manifest is `isDesktopOnly: true`.

### Follow-up pass (after the Stop-hook check)
- Mobile readiness ticked: CLI gate + `requestUrl` fallback transport (src/providers/transport.ts). Neither exercised live; manifest stays `isDesktopOnly: true` (owner decision to flip).
- strict mode enabled (one source error fixed); ESLint + eslint-plugin-obsidianmd installed (285 findings at start) — cleanup agent next.

### Final state — 124/125 ticked
Verified by Main on the integrated tree: `npm run lint` exit 0, `tsc --noEmit` (strict) clean, `vitest run` 67 files / 1499 tests green twice, `npm run build` OK, `npm ci` OK. Tooling: esbuild 0.28.2, vitest 5.1.0 (needs Node 22+; fallback 4.1.x), eslint 9.39.5 + eslint-plugin-obsidianmd 0.5.1, typescript 5.9.3.
Open: A8 [live] — needs a real Claude/x.ai key in a running Obsidian. Defensive header and `requestUrl` fallback are in code; unverified live.
Owner decisions: bundle ~589 KB vs <500 KB goal in docs/overview.md (unminified build; minify would cut roughly in half); `isDesktopOnly` stays true; default Mod+Shift+Space hotkey kept (lint rule suppressed in eslint.config.mjs); two `!important` rules were added in styles.css (origin/main history shows a review-score cleanup of those — drop them if the Obsidian review flags them); minAppVersion 1.4.4 is from memory; secret-storage API shape and CLI flags unverified; origin/main has unrelated history (do not push without deciding how to reconcile).
