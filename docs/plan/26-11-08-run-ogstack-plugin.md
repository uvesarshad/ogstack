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
