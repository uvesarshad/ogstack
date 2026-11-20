# Architecture Decisions

> Scope: Product and architecture decisions about the CLI providers (Claude Code, Codex, Gemini CLI) and the chat surfaces, with the reason for each and what would reverse it.
> Rendering context: N/A
> Project tier: 3
> Last updated: 2026-11-21

## Overview
These decisions come from the audit `docs/plan/26-11-11-audit-claudian-cli-subscription.md` (A2, A3, A12, A24). They were taken on the audit's recommendation during the CLI job (the audit marked them as owner decisions) and are all reversible; the maintainer reviews them at close-out. Format: decision, why, consequences, what would reverse it.

AGENT NOTE: when you change behaviour that one of these decisions covers, update the decision here in the same change and say why.

## D1. Stay on the raw CLI: no Agent SDK, no runtime dependency (A12)
**Decision.** ogstack runs the user's installed CLI as a child process and reads its documented output (`-p`, `stream-json`, `--session-id` / `--resume`, `--append-system-prompt-file`, `system/init`, `claude auth status`). It does not adopt `@anthropic-ai/claude-agent-sdk` or any other LLM SDK. The plugin keeps zero runtime dependencies.

**Why.**
- Everything the CLI work needs (billing detection, sessions, system-prompt file, error codes, activity rows) is in documented flags and events. Nothing important needs the SDK's control channel.
- AGENTS.md forbids runtime dependencies and LLM SDKs. An exact-pinned SDK also brings build-time patches and undocumented options that churn with every release (Claudian carries both).
- Policy (see D2): Anthropic's Agent SDK page says third parties may not offer claude.ai login or rate limits for products "including agents built on the Claude Agent SDK". Adopting the SDK would put ogstack squarely in that category. Starting the user's own program does not.
- A dependency-free bundle keeps the supply-chain surface (and the `npm audit --omit=dev` gate in CI) trivial.

**Consequences.** No live per-tool approval dialog for CLI runs: anything that needs approval is refused (`--permission-prompts none`), and edits are opt-in inside allowed folders (see SECURITY.md). No mid-run steering, no code rewind (D5).

**Reverse when.** Anthropic publishes an explicit allowance for third-party plugins using its SDK with subscription logins, and live approvals become a real user need.

## D2. Subscription wording policy (A3)
**Decision.**
- Labels, tooltips, settings text, README and any store listing say "uses your installed CLI and the account it is signed in to". They never say "(subscription)", never offer or imply a claude.ai login or rate limits, and never name an ogstack feature "Claude Code ...". "Claude Code" appears only to identify the user's installed program.
- The detected billing state is shown as a plain fact ("signed-in account" or "API key"), not as marketing. Code identifiers, internal docs and the developer smoke script may still use `subscription` as the name of that state.
- A short disclosure says the CLI's own terms, limits and billing apply.
- The architecture stays: the user's own logged-in CLI, no token handling, no OAuth, no login UI, no SDK (D1).

**Why.** Anthropic's Agent SDK overview (read 2026-11-11): "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products." Advertising subscription use from a third-party plugin is exactly what that restricts, and it could expose users' accounts and the plugin's directory listing. This is a risk judgement, not a legal conclusion.

**Open owner action (not done by the agents).** Ask Anthropic for clarity before any community-directory submission. Until the answer is in, RELEASING.md keeps that submission blocked (section "Community directory submission").

**Reverse when.** Anthropic confirms in writing that the current shape and wording are fine.

## D3. "Use the CLI's own login only" defaults ON (A2)
**Decision.** For CLI providers the child process does not receive `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` (and the equivalent key variables of the other CLIs) unless the user turns the setting off (`cliLoginOnly`, default true).

**Why.** With an API key in the environment, Claude Code bills that key instead of the signed-in account, silently. Confirmed live on 2026-11-11: with the key set, `system/init` reports `apiKeySource: "ANTHROPIC_API_KEY"`; on a login it reports `"none"`. A user who ran `setx ANTHROPIC_API_KEY` for another tool would otherwise pay API rates while the CLI option looks free. Users who want key billing already have ogstack's own Claude API provider.

**Consequences.** Anyone who deliberately relies on a key through the CLI must switch the setting off. Every run also reads `apiKeySource` from `system/init`, and the UI warns when billing is not the signed-in account.

**Reverse when.** Never silently: flipping the default is a visible release-note item.

## D4. What the CLI providers may touch (A1, A8)
**Decision.** Claude gets an explicit tool allow-list (read-only tools), read-deny rules for the config folder, `_agent/chats`, `_agent/snapshots` and excluded folders, and edit tools only when the user turned on direct CLI edits and an allowed folder exists. Codex and Gemini stay read-only and ignore ogstack's exclusions; the UI and SECURITY.md say so.

**Why.** Live checks (2026-11-11, flags re-checked 2026-11-21) showed today's deny-list approach still exposed 18 extra tools, and that `acceptEdits` wrote under `.obsidian/` without asking. Only Claude can express folder rules; Codex can read outside the vault.

## D5. Surfaces Claudian has that ogstack lacks (A24)
One verdict each. "Build" items were built in the CLI job's wave 2 (status in the Reason column).

| Surface | Verdict | Reason |
|---|---|---|
| Parallel tabs in the sidebar | Built | Chats are already separate markdown files and windows hold no state, so several chat windows side by side cost little and match how people work. Up to 8 tabs, restored on restart (src/sidebar/tabs.ts). |
| Fork from any message | Built | Copies the chat up to that message into a new chat file. A fork starts a fresh CLI session with a full replay; it does not use `--fork-session`, so no session id is shared between chats. |
| Inline edit with a diff | Built, API providers only | Rewrite a selection and show a diff dialog; Accept makes one editor edit, and Undo is the way back. The agent write gate (allowed folders, snapshot) does not apply: the user selects the text, sees the diff and approves it, and nothing else is written. CLIs are excluded: they cannot be held to this flow. See docs/modules/inline-edit.md. |
| Image attachments | Built, vision-capable API providers only | The API providers accept images in a documented way. The CLIs have no stable image input over stdin. |
| Side chat | Later | Needs a clear rule for what context it may see and how it merges back; not required for the CLI work. |
| Projects with memory files | Later (not on the owner's list; recommendation) | Needs a storage and privacy design (memory files are more vault text sent to providers). |
| Code rewind | Reject | Needs the CLI's file checkpoints, which the raw CLI does not expose. ogstack's own writes already snapshot to `_agent/snapshots` and show a diff first. |
| Steering and queued messages | Reject | Print mode is one process per turn. Mid-run input needs the SDK control channel (D1). |
| Cross-session tools | Reject | Agents reading or messaging other chats would widen what one prompt-injected note can reach, and `_agent/chats` is deliberately read-denied. |
| Plugin API for other plugins | Reject | A public API is a support and security promise ogstack does not want to make; other plugins can use the vault files. |
| More CLI hosts (Grok, OpenCode, Pi, DeepSeek, Antigravity) | Reject | Each host needs its own verified safe flags, environment rules and parser. API providers already cover xAI and others. Revisit per host once its documented flags are safe. |
| WSL execution target | Reject | A second execution target with path translation that cannot be tested here. Documented as unsupported; Windows runs the native CLI. |

**Reverse when.** A rejected item gains a documented, safe CLI feature, or user demand justifies the support cost.

## Open items for the maintainer
- Ask Anthropic about third-party subscription use before a directory submission (D2).
- Confirm D3 (default on) and D5 at close-out.
- Gemini CLI and Windows were never run live in this job (no Gemini install, no Windows machine): see docs/infra/testing.md.

## Update Triggers
- A CLI flag, wording or default that one of these decisions covers changes.
- A surface in D5 is built, deferred or reversed.

AGENT UPDATE: update docs/architecture/decisions.md and docs/overview.md (index) when a decision is added or reversed.

## Related Docs
- docs/api/cli-providers.md: flags, run options, trust boundary.
- SECURITY.md: what is and is not blocked.
- docs/plan/26-11-11-audit-claudian-cli-subscription.md: the audit these come from.
