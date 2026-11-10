# Audit: Claudian vs ogstack — how Claudian uses CLI subscriptions, and what ogstack must change

Date: 2026-11-11 · Subject: [YishenTu/claudian](https://github.com/YishenTu/claudian) v2.3.41 (shallow clone read in full where it touches launching, auth, sessions and errors; skimmed elsewhere) vs ogstack v0.2.2 (`src/`). Nothing was run inside Obsidian, and no Claudian code was executed. Claims marked **needs live check** depend on CLI behaviour that can't be proven from source. Prior ogstack audit is `26-11-08-audit-ogstack-plugin.md`; its IDs are written `prev-A##` below.

## Executive summary

**How Claudian "uses the subscription".** It doesn't touch the subscription at all. It never reads, stores, or forwards a login token (no keychain, credential-file or OAuth handling anywhere in `src/`; the only OAuth strings are error-message mappings). Instead it launches the user's own installed `claude` program, as a background process with the vault as its working folder, and lets that program use whatever login the user already did in a terminal (`claude login`). Everything Claudian adds is plumbing around that: finding the program, giving it a sane environment, keeping one long-lived conversation process alive per chat, turning its structured output into UI, and mapping failures to recovery steps. The same pattern is used for Codex, Grok Build, Antigravity, OpenCode, Pi and DeepSeek (through each tool's own server/RPC protocol).

**ogstack already has a CLI path, but it is the thinnest possible version of it.** It starts a fresh one-shot `claude -p` per message, sends the whole flattened transcript as text, reads plain text back, and has no discovery, no session reuse, no cancel, no permission boundary. It works for a developer whose terminal PATH is inherited by Obsidian; it will fail or misbehave for most Mac users who launch Obsidian from the Dock (A1), can silently bill the user's API key instead of the subscription (A2), and burns subscription quota by resending history and spawning a full Claude Code process for even the tiny Context Scout call (A4, A8).

**Biggest strategic point.** Claudian's value comes from *being a coding-agent front end* (the CLI is the brain, tools and memory). ogstack's value is *vault-aware skills with its own context engine*. ogstack should copy Claudian's **launch, auth-delegation, session and error handling** — the parts that make subscriptions actually work — and **keep** its own context builder, skill system and readable chat files. It should not try to become a multi-agent IDE. A decision is needed from the owner on subscription policy (A11).

**Counts:** 3 P0 · 8 P1 · 4 P2 (15 findings) · plus the comparison matrix in §2.

---

## 1. Findings

### P0

### A1 · P0 · `claude` is not found (or fails to start) when Obsidian is launched from the Dock/Finder
- **What Claudian does:** reads PATH once from the user's login shell (`$SHELL -i -l`, 10 s cap, skipped if the profile sets a marker variable), then searches in order: configured path → native-installer dirs (`~/.claude/local`, `~/.local/bin`) → login-shell PATH → npm global prefixes. It also knows version-manager dirs (nvm, fnm, Volta, mise, asdf, pnpm, nodenv, proto, Nix, MacPorts, Linuxbrew, Windows scoop/choco/winget). When the CLI is an npm script, it launches it through the full path of `node` found next to it. The child process gets the same enriched PATH. Evidence: `core/process/loginShellPath.ts`, `core/process/env.ts`, `providers/claude/runtime/ClaudeBinaryLocator.ts`, `claude/runtime/customSpawn.ts`; `docs/troubleshooting.md`.
- **What ogstack does:** `resolveBinary` walks only the inherited `process.env.PATH`, and spawns with no env override. Evidence: `src/providers/cli.ts:83-131,232-234`.
- **Failure scenario:** macOS user installed Claude Code with the native installer (lands in `~/.local/bin`) or via nvm; opens Obsidian from the Dock; GUI PATH lacks both. Result: "Could not find claude on PATH", or — if found via an absolute path — `env: node: No such file or directory` because the npm shim can't find `node`.
- **Fix direction:** add a one-time login-shell PATH read plus the fixed fallback list above; pass the enriched PATH to the child; resolve `node` for npm-script installs. Add a "Detected: /path/to/claude · v…" line in settings.
- **Confidence:** confirmed by reading both codebases; real-world frequency **needs live check** (but this is the #1 support issue Claudian documents).

### A2 · P0 · An inherited `ANTHROPIC_API_KEY` silently overrides the subscription (and bills the API)
- **What Claudian does:** documents and handles this exactly. A key or token in the inherited environment wins over subscription sign-in, so "authentication_failed" appears even though the terminal works, or usage goes to API billing. Fix: per-provider *Custom variables* where the user can blank the variable (`ANTHROPIC_API_KEY=`) for that provider only, plus a targeted error message when `authentication_failed` arrives. Evidence: `docs/troubleshooting.md` ("Authentication fails while the CLI subscription works"); `providers/claude/stream/transformClaudeMessage.ts:99-130`; env merge order `{...envDefaults, ...process.env, ...customEnv}` in `claude/runtime/probeClaudeRuntime.ts`.
- **What ogstack does:** inherits the full environment with no scrubbing, no warning, no override field. Evidence: `src/providers/cli.ts:232-234`; prev-A51 (environment not scrubbed).
- **Failure scenario:** a developer with an API key exported in their shell profile picks "Claude Code CLI (subscription)" in ogstack; every skill run is billed per token, or fails auth, and nothing in the UI says why.
- **Fix direction:** for `claude-cli`, delete `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` from the child env by default (with a "use my API key instead" toggle), and show a clear notice when either is detected. Add a per-provider "extra environment" setting.
- **Confidence:** confirmed (Claudian's documented behaviour); exact precedence in the installed CLI version **needs live check**. Money is involved, hence P0.

### A3 · P0 · Every CLI call spawns a full Claude Code process with no `--model` sanity, and the default Scout config feeds it a Gemini model name
- **What's wrong:** with `claude-cli` selected, the Scout defaults to `scoutProvider: "inherit"` and `scoutModel: "gemini-2.0-flash-lite"`, so a *Claude Code process is started with `--model gemini-2.0-flash-lite`* on every skill run, against an 8 s hard limit. It will fail or time out nearly every time; the failure is swallowed; each attempt still starts a process and may consume subscription quota. Evidence: `src/settings.ts:49-50`; `src/providers/provider-interface.ts:46-52`; `src/context-scout.ts:14,58`. (Builds on prev-A20.)
- **Compare:** Claudian discovers the model list from the runtime (`probeClaudeRuntime`, empty prompt → no inference) and refuses a model that isn't in it (`ProviderModelUnavailableError`); auxiliary jobs (titles, inline edit) use dedicated auxiliary services with `persistSession: false`.
- **Fix direction:** when main = CLI and scout = inherit, either skip the Scout or map to a CLI-valid cheap model (`haiku`); validate the model against what the CLI reports; never start a process for a call that can't succeed.
- **Confidence:** confirmed by reading.

### P1

### A4 · P1 · One-shot text mode: no live streaming, whole history resent every turn, no session reuse
- **Claudian:** drives the CLI through the Claude Agent SDK, which speaks a structured streaming protocol to one long-lived process per chat. It keeps the process alive across turns, changes model and permission mode on the live process (`setModel`, `setPermissionMode`), resumes by native session id (`resume`, `forkSession`, `resumeSessionAt`), requests partial messages (`includePartialMessages`), and restarts only when launch-level inputs change (a `restartKey` of system prompt, tools, cwd, CLI path, settings sources). Evidence: `claude/execution/ClaudeExecutionRequestEncoder.ts:140-230`, `ClaudeExecutionStrategies.ts:255-310`.
- **ogstack:** `claude -p --output-format text`, new process per message, `Human:/Assistant:` transcript of the whole conversation on stdin. Evidence: `src/providers/cli.ts:134-155`.
- **Consequences:** (1) text mode generally prints the answer at the end, so "streaming" is probably a single late chunk (**needs live check**); (2) long chats resend and re-bill the full history against subscription limits each turn; (3) Claude Code's own prompt caching and tool-result memory are lost; (4) a note containing a `Human:` line can spoof a turn (prev-A59).
- **Fix direction:** use `--output-format stream-json --include-partial-messages` and parse events; store the CLI's `session_id` on the ogstack chat and use `--resume <id>` for follow-ups, sending only the new message. Decide separately whether to adopt the SDK (A12).
- **Confidence:** Claudian side confirmed by reading; ogstack side confirmed by reading.

### A5 · P1 · Cancel doesn't stop the CLI; no timeout; exit/stdout race; stdin errors crash
- **Claudian:** every spawn goes through one managed-process layer: abort → `SIGTERM` (own handler, because Obsidian's `AbortSignal` is from a different realm and Node's spawn rejects it), SIGKILL fallback after 3 s, process-tree kill on Windows, stdin-close grace, bounded stderr buffer, SDK `interrupt()` for a graceful stop. Evidence: `core/process/ManagedStdioProcess.ts`, `claude/runtime/customSpawn.ts:44-90`.
- **ogstack:** abort never reaches the provider; completion is on `exit` not `close`; no timeout; no stdin error handler. This is prev-A9/prev-A52, restated because for subscription use each leaked process keeps consuming quota.
- **Fix direction:** one `spawnManaged()` helper (cross-spawn, `signal` handled manually, `close` event, timeout, tree kill, stdin `error` handler); thread an `AbortSignal` through `LLMRequest`.

### A6 · P1 · No permission boundary for the CLI agent
- **Claudian:** runs Claude in `manual` permission mode by default with a `canUseTool` callback that opens an approval UI; allow/deny lists (`disallowedTools`), read-only tool sets for auxiliary jobs, per-mode setters, approval rules store. Evidence: `claude/execution/ClaudeExecutionRequestEncoder.ts:117-190,285-320`, `core/security/approvalRules.ts`.
- **ogstack:** `claude -p` in the vault with no permission flags and the user's global Claude Code settings. The "allow agent writes" setting doesn't apply. (prev-A51.)
- **Failure scenario:** user's Claude Code config allows Bash/Edit; a prompt-injected note makes the CLI edit files or run commands while ogstack says writes are off.
- **Fix direction:** default to read-only tools for chat/skills (`--permission-mode plan` or an explicit `--allowedTools` read list, plus `--disallowedTools` for write/Bash); only widen when the existing write setting is on; consider `--setting-sources` so a user's global allow-list can't widen it. **Needs live check** for exact flag behaviour in the installed CLI version.

### A7 · P1 · Windows, spaces and unusual installs
- **Claudian:** on Windows prefers `claude.exe` or the Node-backed `cli-wrapper.cjs`, never `.cmd`/`.ps1`; resolves cmd shims safely; supports WSL execution targets with path mapping; docs list the exact commands to find the path. Evidence: `claude/runtime/ClaudeBinaryLocator.ts`, `core/process/windowsCmdShim.ts`, `core/process/execution-target/*`, `docs/troubleshooting.md`.
- **ogstack:** path validator rejects spaces and backslashes; `.cmd` shims chosen but can't be spawned without a shell. (prev-A53.)
- **Fix direction:** validate only NUL/newline/length; prefer `.exe`; run shims via `cmd.exe /d /s /c` with escaped args; document WSL as unsupported for now.

### A8 · P1 · One-off CLI calls pollute the user's Claude Code history and load the user's hooks/MCP servers
- **Claudian:** setting sources are explicit (`user`/`project`/`local`, user layer switchable); probes and auxiliary calls run with `persistSession: false`; probes cap MCP startup (`MCP_TIMEOUT=5000`) so one slow server can't stall them. Evidence: `claude/config.ts:149-155`, `claude/runtime/probeClaudeRuntime.ts:19-22,125-130`.
- **ogstack:** nothing set. Every `claude -p` (including Scout and any "hi") likely writes a session transcript under the user's Claude Code project history for the vault folder, runs the user's configured hooks, and waits for their MCP servers to connect before answering.
- **Fix direction:** pass the no-persistence flag for one-shot/Scout calls (flag name **needs live check** against the installed CLI), cap MCP startup, and expose a "load my Claude Code settings" toggle.
- **Confidence:** inferred from Claudian's handling plus CLI behaviour; **needs live check**.

### A9 · P1 · No health check, no model discovery, no typed errors
- **Claudian:** a runtime probe (empty prompt = no inference) returns commands, models and account info; settings show "Discover/Refresh" for models and an installation card with the detected path; errors are classified (session-missing, authentication, configuration, transport, process-exited, provider) each with a recovery message. Evidence: `claude/runtime/probeClaudeRuntime.ts`, `probeClaudeModels.ts`, `claude/execution/classifyClaudeError.ts`.
- **ogstack:** free-text model box with placeholder `sonnet`; stderr text pasted into an error notice; no "Test connection"; the not-signed-in case is just whatever the CLI prints (and can be a crash toast, prev-A52).
- **Fix direction:** a "Test Claude Code" button (`claude --version` + a minimal call), a not-logged-in message with "run `claude login` in a terminal", and a small error classifier that maps the common cases.

### A10 · P1 · Codex and Gemini CLI paths are brittle
- **Claudian:** Codex runs through its long-lived app-server over JSON-RPC (thread binding, streaming events, dynamic tools); Gemini CLI is not supported by name — Google is covered by Antigravity CLI over the Agent Client Protocol. Evidence: `providers/codex/runtime/CodexAppServerRuntime.ts`, `providers/acp/*`, `providers/antigravity/*`.
- **ogstack:** `codex exec --json` one-shot parsed by hand (only last message kept if no deltas; unknown events dropped, prev-A59); `gemini -p` text with no sandbox and no output format.
- **Fix direction:** keep Codex one-shot but pin the event schema with tests; mark Gemini CLI "experimental" and re-check whether the CLI is still current before investing. Do not build app-server/ACP clients (see A12).

### A11 · P1 · **Owner decision:** subscription-use policy and wording
- **Observation:** Claudian stays on the "user's own installed CLI, user's own login" side of the line: it never handles credentials and never offers its own login screen. My understanding is that the vendor's stance is that third-party apps should not themselves offer subscription login or rate limits, and that API keys are the sanctioned path for programmatic/agent-SDK use. **I did not re-verify the current policy text for this audit**, so treat that as unconfirmed.
- **ogstack today:** README and settings call it "CLI subscription access", which is accurate for the CLI path, but a future "log in with your subscription" screen, token reading, or reusing the CLI's stored token over HTTP would cross the line.
- **Recommendation:** keep ogstack strictly at "launches your own `claude`; never reads or copies its credentials"; add a short note in settings/README saying exactly that; check the vendor's current terms before shipping anything stronger, and before adopting the Agent SDK for subscription-backed runs (A12).

### P2

### A12 · P2 · Agent SDK vs raw CLI — a build decision, not a bug
- **Claudian:** bundles `@anthropic-ai/claude-agent-sdk` (lazy-loaded), passes `pathToClaudeCodeExecutable` and a custom spawn function. This buys typed events, `canUseTool`, live setters, interrupt, rewind/checkpoints and in-process MCP tools — at the cost of a heavy build (esbuild patches for `import.meta.url` and renderer-unsafe timer `unref`, dependency-parity scripts, performance checks). Evidence: `package.json`, `esbuild.config.mjs`, `claude/loadClaudeAgentSDK.ts`.
- **ogstack:** deliberately SDK-free to keep `main.js` ~210 KB (docs/overview.md).
- **Recommendation:** stay on the raw CLI with `stream-json` + `--resume` (A4). That captures most of the value without the SDK's weight. Revisit only if tool-approval UI or rewind becomes a goal.

### A13 · P2 · Roadmap conflict: mobile
- `manifest.json` is `isDesktopOnly: true` and the CLI path can never run on iOS/Android; the README roadmap lists mobile support. Claudian is desktop-only for the same reason. Decide whether mobile means "API providers only".

### A14 · P2 · Test and tooling depth gap
- Claudian: ~800 test files, architecture-boundary tests, cross-platform and mutation-test scripts, an in-Obsidian smoke run, startup-performance and open-handle checks. ogstack: ~21 test files, with `cli.test.ts` covering validators and prompt building, not process behaviour (spawn, abort, exit codes, JSONL). Add a fake-CLI test harness (a tiny script that prints canned stream-json / errors / hangs) before touching A4–A5.

### A15 · P2 · Docs gap for the CLI path
- `docs/api/llm-providers.md` covers the executors in four lines; there is no user-facing troubleshooting page. Claudian's `docs/troubleshooting.md` (CLI not found, Node not found, auth fails while CLI works) maps one-to-one onto A1, A2 and A9 and is worth mirroring.

---

## 2. Comparison matrix

Legend: ✅ has it · ◐ partial/basic · ❌ none found · "Take" = what ogstack should do (**Adopt** copy the idea, **Adapt** smaller version, **Keep** ogstack's is the right design, **Skip** out of scope).

### 2.1 CLI / subscription mechanics (the focus)

| Capability | Claudian | ogstack | Take |
|---|---|---|---|
| Subscription mechanism | Launches user's own CLI; CLI uses its own stored login; plugin never sees credentials | Same idea (spawns `claude`/`codex`/`gemini`) | Keep; document the boundary (A11) |
| CLIs supported | Claude Code, Codex, Grok Build, Antigravity, OpenCode, Pi, DeepSeek Harness (7) | Claude Code, Codex, Gemini CLI (3) | Skip adding more; harden the 3 (A10) |
| Direct API providers | Via CLI env vars only (e.g. API key, base URL, Bedrock flags in a "custom variables" box) | ✅ own HTTP clients: Claude, OpenAI, Gemini, Grok, Ollama | Keep — ogstack's advantage |
| Integration protocol | Agent SDK (Claude); app-server JSON-RPC (Codex); ACP (Antigravity, Grok); HTTP server (OpenCode); RPC (Pi) | One-shot process, plain text (JSONL for Codex) | Adapt: stream-json + resume (A4) |
| Long-lived process per chat | ✅ restarts only on launch-affecting changes | ❌ new process per message | Adopt (via `--resume`, A4) |
| Native session resume / fork / rewind | ✅ resume, fork, resume-at, file checkpoints & rewind | ❌ | Adapt resume only |
| Partial-token streaming | ✅ | ◐ text mode (probably one late chunk) | Adopt (A4) |
| CLI discovery | Configured path → native dirs → login-shell PATH → npm prefixes; per-host paths | PATH only; bare name or typed path | Adopt (A1) |
| Child-process environment | Enriched PATH; shared + per-provider env text; WSL env forwarding | Inherited as-is | Adopt (A1, A2) |
| API-key-beats-subscription handling | ✅ documented, per-provider override, targeted error | ❌ | Adopt (A2) |
| Windows support | `.exe`/Node entry, cmd-shim resolution, tree kill, WSL targets | ◐ validator rejects spaces; `.cmd` fails | Adapt (A7), skip WSL |
| Node-backed CLI launch | Uses full path to `node` beside the CLI | ❌ | Adopt (A1) |
| Cancel / abort | SIGTERM → SIGKILL, tree kill, SDK interrupt | ❌ (flag only) | Adopt (A5) |
| Timeouts / hang protection | Probe timeouts, shutdown timeouts, bounded stderr | ❌ | Adopt (A5) |
| Permission model | manual/auto modes, `canUseTool` approval UI, tool allow/deny lists, approval rules | ❌ (`prev-A51`) | Adapt: read-only defaults (A6) |
| Settings isolation (user/project/local) | ✅ toggle for loading user's CLI settings | ❌ | Adapt (A8) |
| One-off call hygiene (no session saved, MCP cap) | ✅ `persistSession:false`, `MCP_TIMEOUT` | ❌ | Adopt (A8) |
| Model discovery | ✅ probe, refresh button, enable/disable per model, aliases | ❌ free text | Adapt (A9) |
| Runtime health probe (no inference) | ✅ | ❌ | Adapt: "Test" button (A9) |
| Typed error classification + recovery text | ✅ 6 categories | ❌ raw stderr | Adapt (A9) |
| Effort / thinking selector | ✅ | ❌ | Skip for now |
| Context-window meter, usage/cost stats | ✅ | ❌ | Adopt once stream-json lands |
| MCP servers | ✅ via CLI-native config + in-process session tools | ❌ | Skip (CLI owns its MCP) |
| Plugins / subagents shown in UI | ✅ | ❌ | Skip |

### 2.2 Product and plugin features

| Capability | Claudian | ogstack | Take |
|---|---|---|---|
| Core idea | Coding agent embedded in the vault | Vault-aware skills with their own context engine | Keep ogstack's identity |
| Vault context | Agent reads the vault with its own tools; `@mention`, editor, canvas and browser context | ✅ link-graph walk, scoring, Scout re-rank, XML context | Keep; fix prev-A3/A4/A5 |
| Skills / commands | `/` and `$` slash commands, Agent Skills from user and vault scope, Claude↔vault skill sync | ✅ gstack-style SKILL.md, ~50 auto-installed, GitHub/local import, `<ASK>` protocol | Keep; fix prev-A48 |
| Inline edit with diff | ✅ word-level diff preview | ◐ insert-at-cursor router only | Adapt (suggest-edit diff) |
| Chat surfaces | Sidebar, tabs, dual-pane, zen-mode composer, side chat | Floating bar + sidebar | Adapt tabs; skip zen |
| Chat persistence | JSONL sessions in vault storage, plus the CLI's native history | ✅ readable markdown sidecars in `_agent/chats/` | Keep (searchable, syncable) |
| Past-session management | Resume dropdown, history, session manager, archive sync | ◐ thin (prev-A45) | Adapt |
| Projects (shared instructions + memory) | ✅ | ❌ | Skip |
| Cross-session messaging, plugin API | ✅ (experimental API v1) | ❌ | Skip |
| Image attachments | ✅ | ❌ | Adapt later |
| Diff view of agent edits, todo list, citations, tool-call cards | ✅ | ❌ | Adopt tool-call cards after A4 |
| Vault write safety | Permission modes + approvals | ✅ single "allow writes" gate, path sanitisation (gaps: prev-A50, A51) | Keep + fix |
| Privacy disclosure | README privacy section; no telemetry beacons | ❌ no first-use notice (prev-A32) | Adopt |
| Localisation | 10 locales | ❌ English only | Skip for now |
| Platform | Desktop (macOS/Linux/Windows), Obsidian ≥ 1.13 | Desktop-only, minApp 1.0.0 | Keep; resolve A13 |
| Size | ~834 TS files, ~139k lines | ~45 files, ~9.3k lines; `main.js` ~210 KB | Keep small |
| Dependencies | Agent SDK, MCP SDK, CodeMirror, ws, cross-spawn, yaml… | None at runtime | Keep; cross-spawn is the only candidate (A5/A7) |
| Tests / CI | ~800 test files, architecture, cross-platform, mutation, smoke | ~21 test files | Adapt (A14) |
| Docs | User guides + per-area agent docs | Agent docs, README | Adapt (A15) |
| Contribution policy | No new-provider PRs | n/a | — |
| Licence | MIT | MIT | — |

---

## 3. Feature suggestions, enhancements & upgrades

**Upgrades (the "do what Claudian does" work, in order of payoff)**
1. A login-shell PATH + fallback-directory finder, with a detected-path line and "Test Claude Code" button in settings (A1, A9).
2. A managed-process helper used by every CLI call: enriched env, API-key scrub, abort, timeout, close-event, tree kill (A2, A5, A7).
3. `stream-json` parsing with `--resume` session reuse; store the CLI session id on each chat (A4).
4. Read-only-by-default permission flags for CLI agents, tied to the existing write setting (A6).
5. One-shot/Scout hygiene: no-persist flag, CLI-valid Scout model or skip (A3, A8).
6. A fake-CLI test harness covering success, partial output, auth failure, hang, EPIPE (A14).

**Feature suggestions**
- "Claude Code mode" badge on chats showing model, session id, and whether subscription or API key is in use (kills A2's invisible-billing problem).
- Tool-call cards and a context/usage meter fed by stream-json events.
- A troubleshooting page mirroring Claudian's, in `docs/` and linked from settings (A15).
- Suggest-edit with diff for selected text, building on the output router.
- Per-provider key and model fields (prev-A34) alongside a per-provider "extra environment" box.

**Feature enhancements**
- Resume dropdown and archive of past chats (prev-A45), with CLI-session-aware titles.
- Optional "load my Claude Code settings" toggle (user/project layers) for people who want their CLI skills and rules, off by default.
- First-use privacy notice and exclude-folders setting (prev-A32), more important once an agent CLI can read the whole vault folder.

**Explicitly not recommended:** more CLI providers, projects, cross-session messaging, zen mode, WSL targets, full Agent SDK adoption (A12).
