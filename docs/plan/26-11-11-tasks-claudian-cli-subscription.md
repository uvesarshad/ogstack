> Source audit: [26-11-11-audit-claudian-cli-subscription](./26-11-11-audit-claudian-cli-subscription.md)
> Updated: 26-11-21 · 43/47 done

`[owner]` = needs the owner's decision before work can finish. `[live]` = can only be closed by a check inside Obsidian with the real CLI installed. Each task that changes behaviour also updates the docs named in the Update Rules of docs/overview.md.

## Findings, by severity

- [x] **(A1, P0)** Stop giving CLI providers write permission on anything except an explicit agent turn: plain chat, compaction, the Test button and the Context Scout must always run read-only, whatever the "Allow agent file writes" setting says.
- [x] **(A1, P0)** Add a separate, off-by-default setting "Let the CLI edit files directly (not protected by ogstack's write gate)" with its own warning, and rewrite the current setting text so it says what really happens. When it is on for Claude, deny edits to `.obsidian/**`, `_agent/**` and every excluded folder, and allow edits only inside the allowed write folders; keep Codex and Gemini read-only. `[live]` confirm whether edit mode auto-approves writes under `.obsidian/`.
- [x] **(A2, P0)** Detect which account a Claude CLI run is billed to: read the billing source the CLI reports at the start of each run and run the CLI's free login-status command in the health panel; show "subscription / API key / not signed in" and warn when an environment API key is in use. Reword the "Billed by your CLI subscription" tooltip to "Billed to whatever account your CLI uses". `[live]` confirm the exact behaviour of an inherited key in non-interactive mode.
- [x] **(A2, P0)** `[owner]` Add "Use the CLI's own login only (ignore API keys in the environment)", which strips the Anthropic key and token variables from the child environment. Recommendation: on by default. Check the same trap for the Codex and Gemini key variables.
- [x] **(A3, P0)** `[owner]` Subscription wording and policy: drop "(subscription)" from provider labels, tooltips and the README; say "uses your installed CLI and the account it is signed in to"; add a short disclosure that the CLI's own terms and limits apply; avoid "Claude Code" branding for ogstack features. Recommendation: keep the design (user's own CLI, no token handling) and consider asking Anthropic for clarity before any directory submission.
- [x] **(A4, P1)** Give each CLI its own path setting (Claude, Codex, Gemini), migrate the old single value to the CLI currently selected, refuse a path whose file name belongs to another CLI, and show the field for the selected CLI. Update docs/infra/environment.md.
- [x] **(A5, P1)** Find the CLI when Obsidian is launched from the Dock or Finder: check the well-known install folders per CLI, add a Detect button that runs a non-interactive login-shell search-path probe only when clicked, show what was found, and fix the "restart Obsidian" hint on macOS. `[live]` real-machine success rate on a default macOS install.
- [x] **(A6, P1)** Add a free CLI status row per provider: installed or missing, version, signed-in state and billing method, with a fix-it line. Keep the real test message as an explicit second step with a longer time limit, and stop treating CLI providers as always credentialed in the first-run checklist.
- [x] **(A7, P1)** Make Claude CLI chats resumable: start each chat with a session id kept in the chat file, send only the new message plus a small fresh-context block on later turns, and fall back to full replay when the session is gone or history was edited, regenerated or compacted. Side calls (test, compaction, scout) must leave no history. Update docs/api/storage.md and docs/architecture/data-flow.md.
- [x] **(A8, P1)** Cover CLI providers in the privacy story: for Claude deny reads of `.obsidian/**`, `_agent/snapshots/**`, `_agent/chats/**` and every excluded folder; say plainly in the UI that exclusions cannot be enforced inside Codex and Gemini; show the cloud notice for CLI providers naming who receives the notes; recommend secret storage when a CLI provider is chosen; fix SECURITY.md and docs/api/external-services.md. `[live]` how far Codex can read outside the vault.
- [x] **(A9, P1)** Protect against CLI configuration planted in a shared or synced vault for Codex and Gemini the way Claude is already protected: find each CLI's strictest non-interactive trust flags, warn or refuse when such files exist and no flag helps, and record the results in docs/api/cli-providers.md. `[live]` also confirm whether a vault-root CLAUDE.md or skills still load under the user-only settings flag.
- [x] **(A10, P1)** Explain subscription failures: map the CLI's typed errors (not signed in, org not allowed, billing, usage limit, overloaded, model not found) to plain text with a next step, show retry progress, stop showing the CLI's synthetic error text as a reply, and add the billing-key explanation to auth errors.
- [x] **(A11, P1)** Test the CLI path against reality: version-stamped recorded transcripts from real `claude`/`codex`/`gemini` runs as parser fixtures, an opt-in local smoke script that runs one read-only turn per installed CLI (flags, start event, auth method, kill path), and a macOS and Windows CI job that runs the spawn, escaping and kill code against a tiny fake CLI. Update docs/infra/testing.md.
- [x] **(A12, P1)** `[owner]` Confirm the decision to stay on the raw CLI and keep the no-SDK, no-runtime-dependency rule (recommended), and record it with its reasons in docs/api/cli-providers.md so it is not reopened.
- [x] **(A13, P1)** Guard against future CLI changes: read the start event on every run and warn if the billing source is not the subscription, use the CLI's capability list for feature detection, add an opt-out as soon as the CLI offers one for its coming "bare" default, and pin the minimum tested CLI versions in the docs. `[live]` re-run the smoke script on each new CLI release.
- [x] **(A14, P2)** Show CLI activity (tool calls, refused actions, Codex commands and file changes) as read-only rows in the existing tool-details UI so long CLI turns do not look frozen.
- [x] **(A15, P2)** Fix the Context Scout on a CLI main provider: steer users to an API or local scout, or run a CLI scout with no session history, no tools and a longer limit; correct the code comment and docs/modules/context-engine.md. `[live]` cold-start time against the 8 s limit.
- [x] **(A16, P2)** Send ogstack's system prompt to Claude through a temporary private file option instead of as user text, deleting the file after the run, and measure answer quality. `[live]`
- [x] **(A17, P2)** Make CLI token limits honest: no output cap on the Test message, reserve room for the CLI's own prompt overhead in the history budget, and use one context-window table so the health panel and the budget agree (Gemini shows 1M but is budgeted at 128k). `[live]`
- [ ] **(A18, P2)** *(code done: detected from `gemini --help`, parser built from Gemini CLI source; blocked [live]: Gemini CLI is not installed on the test machine, so the event schema is unverified)* Use Gemini CLI's structured output when the installed version supports it (usage and in-band errors); otherwise keep plain text. `[live]` find the version floor.
- [x] **(A19, P2)** Tighten cancel: send an interrupt first so Claude closes cleanly before the terminate signal, and make sure a hook or child process holding the output open cannot delay the end of a turn. `[live]`
- [ ] **(A20, P2)** *(code done: `.exe` preferred, `claude.exe` folders searched, WSL documented as unsupported, Windows CI job written; blocked [live]: never run on Windows, and the CI job has not run because the branch is local only)* Windows: prefer the native `.exe` or the Node entrypoint over `.cmd` for Claude, find `claude.exe` beyond PATH, and document WSL as unsupported. `[live]` first-ever run on Windows.
- [x] **(A21, P2)** Fix CLI docs drift: docs/overview.md ("read-only flags" is untrue with the writes toggle), docs/api/external-services.md (CLI providers send notes to their vendor), docs/api/cli-providers.md ("reads outside the vault" differs per CLI), the macOS restart hint and the scout comment.
- [x] **(A22, P2)** Stop hard-coding CLI model names: show the model the CLI actually used after each run, accept aliases, and drop stale version names. `[live]`
- [x] **(A23, P2)** Close the quality gaps that touch reach and safety: automated accessibility checks in the DOM tests, macOS and Windows in CI, CodeQL and dependency audit in CI, and a string catalogue with one extra language and a parity test.
- [x] **(A24, P2)** Decide, one by one, which Claudian-only surfaces are worth building (tabs, fork from message, side chat, images, inline edit with diff); the audit's adopt/adapt/reject column says reject for code rewind, steering/queue, cross-session tools and the plugin API.

## Suggested enhancements

- [x] CLI status card: per CLI, path (auto or custom), version, signed-in state and billing method with a Detect button and fix-it text, spending no quota.
- [x] Billing badge in chat: show "subscription" or "API key" on the provider chip from each CLI run, and warn the first time it changes.
- [x] "CLI login only" switch: drop inherited API-key variables for CLI providers (default on).
- [x] Resumable CLI sessions: session id per chat stored in the chat file, with replay fallback and a fork after edits.
- [x] Ephemeral side runs: no history and no tools for the test message, compaction and scout.
- [x] CLI activity rows: CLI tool calls, refusals and retry progress in the existing tool-details UI.
- [x] Per-CLI environment box (opt-in): small KEY=VALUE field per CLI kept in secret storage, never plaintext in the vault.
- [x] Path-scoped Claude deny rules built from the excluded folders, `.obsidian/**` and `_agent/**`.
- [x] Troubleshooting page: CLI not found (Dock launch), Node not found for npm installs, the billing-key trap, not signed in, usage limit reached.
- [x] Recorded real-CLI transcripts plus an opt-in smoke script that runs one live read-only turn per installed CLI.
- [x] macOS and Windows CI job that runs the spawn, escaping and kill code against a fake CLI.
- [x] Model chips from the CLI: show the model it actually used and refresh the hint list from that.
- [x] System-prompt file for the Claude CLI so ogstack's instructions stop arriving as user text.
- [ ] Gemini structured output when the installed version supports it. *(same as A18: built, unverified live)*
- [x] Inline edit with diff: an accept/reject widget for selection rewrites, backed by the existing API providers.
- [x] Image attachments for the API providers that support vision.
- [x] Parallel tabs and fork from a message in the sidebar chat.
- [x] Translation scaffold: a string catalogue plus one extra language and a parity test.
- [x] Automated accessibility checks in the DOM tests for modals and the chat surface.
- [ ] Community directory submission once the wording question (subscription policy) is settled. *([owner]: checklist ready in RELEASING.md; submitting is an outward action left to the owner)*
- [x] Upgrade watch: pin minimum tested Claude Code, Codex and Gemini CLI versions in the docs and re-run the smoke script on each CLI release.
