# Releasing ogstack

This is the mechanical checklist for cutting a release. Releases are
distributed through BRAT today, with a later submission to the official
Obsidian community plugins directory.

## Tag style: plain `X.Y.Z`, no `v` prefix

Obsidian and BRAT match the GitHub release tag to the `version` in
`manifest.json` exactly, so tags are `0.3.0`, never `v0.3.0`. The release
workflow (`.github/workflows/release.yml`) only triggers on tags shaped
`[0-9]+.[0-9]+.[0-9]+`, and its first step fails the run unless
`manifest.json`, `package.json` and the tag agree, `versions.json` has the
version (mapped to the manifest's `minAppVersion`) and `CHANGELOG.md` has a
`## [X.Y.Z]` section. The existing tags (`0.2.0`, `0.2.1`, `0.2.2`) already
follow this style.

## Per-release checklist

1. **Write the changelog.** Put the user-visible changes under
   `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md). Only list what
   actually ships.
2. **Bump versions** with the script (do not hand-edit):
   ```
   npm run bump-version -- patch     # or minor | major | X.Y.Z
   ```
   It updates `manifest.json`, `package.json`, `versions.json` (adds
   `"X.Y.Z": "<manifest minAppVersion>"`) and turns `## [Unreleased]` into a
   dated `## [X.Y.Z]` heading. `--dry-run` shows the new version without
   writing. Review the diff.
3. **Verify locally**:
   ```
   npm run check-version     # versions + changelog agree
   npm run typecheck
   npm run lint              # ESLint with the Obsidian rules; must exit 0
   npm test
   npm run build             # typechecks first, then emits main.js
   ```
   `npm run build` emits `main.js`, `manifest.json` and `styles.css` to the
   repo root: the three files BRAT and the community store look for.
   **CLI check (opt-in, on your own machine, never in CI):** re-run
   `npm run smoke:cli` on each new Claude Code, Codex or Gemini CLI release, and
   before any release that touches `src/providers/cli/`. It runs one short
   read-only turn per installed CLI and aborts a second run, so it spends a few
   requests of your own accounts. It must print `ok` for flags, reply and kill
   for every CLI, and the billing column must say `subscription`; any warning
   means stop and look (a renamed flag, a changed default such as `--bare`, or an
   API key in your environment). Minimum tested versions: Claude Code 2.1.329,
   Codex 0.169.0 (Gemini CLI: not yet run live). Raise the numbers here and in
   docs/infra/testing.md only after a passing run on the newer version.
4. **Commit and tag**:
   ```
   git add -A
   git commit -m "release: X.Y.Z"
   git tag -a X.Y.Z -m "X.Y.Z"
   git push origin main --tags
   ```
5. **CI does the rest.** On the tag push the workflow checks version sync,
   typechecks, lints, runs the tests, builds, attests `main.js`, `manifest.json` and
   `styles.css`, and publishes a GitHub Release titled `X.Y.Z` whose body is the
   `## [X.Y.Z]` section of the changelog and whose assets are the three files
   (as separate binary assets, not a zip). Check the Release page afterwards.
   The regular CI (`.github/workflows/ci.yml`) also runs the real-process CLI tests on
   macOS and Windows against a fake CLI, `npm audit --omit=dev`, and the accessibility
   checks; CodeQL runs from its own workflow. Make sure the latest run on `main` is green
   before tagging.

If a release run fails the sync check, fix the files, delete the tag locally
and on origin, and tag again.

## `minAppVersion`

`manifest.json` currently says `1.4.4`. How it was chosen: every Obsidian API
imported from `obsidian` in `src/` was checked against the bundled type
definitions. The imports are `App`, `Component`, `Editor`, `ItemView`,
`MarkdownRenderer`, `MarkdownView`, `Modal`, `Notice`, `Plugin`,
`PluginSettingTab`, `requestUrl`, `setIcon`, `Setting`, `TFile`, `TFolder` and
`WorkspaceLeaf`. Almost everything is old (`Workspace.onLayoutReady` 0.11.0,
`requestUrl` 0.12.11, `getLeaf` 0.16.0, `Setting.setHeading` 0.9.16). The one
that sets the floor is the static `MarkdownRenderer.render(app, ...)`, which
replaced the deprecated `renderMarkdown` in 1.4.4. `app.secretStorage` (1.11.4)
is read defensively at runtime and falls back to `data.json`, so it does not
raise the floor.

The type definitions do not record `@since` for `MarkdownRenderer.render` and
there is no way to test older Obsidian builds from CI, so treat 1.4.4 as a
conservative estimate and smoke-test on that version before relying on it. If
you move the floor, bump it in `manifest.json` before running
`npm run bump-version` so `versions.json` records it.

## Build and dependency notes

- `obsidian` is pinned to an exact version in `package.json` (the version
  resolved in `package-lock.json`), not `latest`, so the type definitions the
  code is checked against only change on purpose.
- Tooling: TypeScript 5 in `strict` mode, ESLint 9 with `eslint-plugin-obsidianmd` (the Obsidian community-plugin rules), esbuild 0.28 and vitest 5. CI and the release workflow run on Node 22 (vitest 5 needs 22.12 or newer). `npm run lint` and `npm run typecheck` gate both workflows.
- The dev build can sync into a vault: set `VAULT_PATH` in `.env`. The folder
  must already exist and contain `.obsidian`; otherwise the sync is skipped
  with a warning and nothing is created.
- `node scripts/sync-gstack-skills.mjs --curated-only` regenerates
  `src/builtin-skills.ts` from `skills/`. Fetching upstream gstack skills
  needs `--sha <full commit sha>`; the output goes to the git-ignored `temp/`
  folder with a hash manifest, never into `src/`.

## Distribution channels

### BRAT (active)

Users install via the [BRAT plugin](https://github.com/TfTHacker/obsidian42-brat):

> BRAT → Add Beta Plugin → paste `https://github.com/<owner>/ogstack`

BRAT auto-updates from the latest GitHub Release on each Obsidian launch.

### Obsidian community plugins (planned)

When ready, submit a PR to
[`obsidianmd/obsidian-releases`](https://github.com/obsidianmd/obsidian-releases)
adding `ogstack` to `community-plugins.json`. Review typically takes 1–4
weeks. Once accepted, the plugin appears in Settings → Community plugins
for everyone.

Pre-submission checklist (Obsidian's [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Submission+requirements+for+plugins)):

- [x] `manifest.json` `id` doesn't include "obsidian" or "plugin"
- [x] No mobile-incompatible features OR `isDesktopOnly: true` is set (we set it)
- [x] No telemetry / analytics
- [x] No automatic updates outside Obsidian's mechanism
- [x] No bundled fonts / theme overrides
- [x] `fundingUrl` field added to manifest if accepting support
- [ ] README has a clear screenshot or GIF (add one before submitting)

### Community directory submission (blocked: do not submit yet)

Blocked on an owner action: ask Anthropic whether a third-party plugin that
starts the user's own logged-in `claude` program may be listed (see
docs/architecture/decisions.md, D2, and audit finding A3). Do nothing below
until that is answered and the answer is written into the decisions doc. This
checklist does not submit anything.

Before opening the PR to `obsidianmd/obsidian-releases`:

- [ ] Anthropic's answer on third-party use of CLI logins is recorded in
      docs/architecture/decisions.md; wording is changed if the answer requires it.
- [ ] Wording sweep: no "(subscription)" or "Claude Code ..." product naming in
      the manifest `description`, README, settings labels, tooltips and the
      listing text (search the repo); the CLI's own terms are disclosed.
- [ ] The README names the cloud providers and states that CLI providers send
      notes to Anthropic, OpenAI or Google under the CLI's own account, matching
      SECURITY.md and docs/api/external-services.md.
- [ ] The latest `npm run smoke:cli` passed on current Claude Code and Codex
      (billing `subscription`), and CI is green on `main` (macOS and Windows
      CLI jobs, audit, accessibility, CodeQL).
- [ ] A release exists whose tag equals `manifest.json` `version` exactly (no
      `v`), with `main.js`, `manifest.json` and `styles.css` as assets, and
      `versions.json` has that version.
- [ ] `manifest.json`: `id` without "obsidian" or "plugin", a short `description`
      without the word "Obsidian", `isDesktopOnly: true`, `minAppVersion`
      confirmed on that Obsidian build.
- [ ] Obsidian's automated review (ESLint with `eslint-plugin-obsidianmd`) is
      clean: `npm run lint` exits 0.
- [ ] README has a screenshot or GIF, LICENSE is present, and no telemetry,
      remote code or self-updating is added.
- [ ] The PR entry in `community-plugins.json` uses the same `id`, `name`,
      `author`, `description` and `repo` as the manifest and README.
