# Audit: CLI subscriptions in Obsidian, ogstack vs Claudian

> Date: 2026-11-11 · ogstack 0.2.2 (HEAD 38a73d0) vs Claudian v2.3.41 (YishenTu/claudian, HEAD 7e85d90, read-only shallow clone, nothing executed)
> Scope: how Claudian uses users' CLI subscriptions (Claude Code, Codex and others), what ogstack does on the same path, and a full feature comparison.
> Method: three research sweeps, then every P0/P1 claim re-read in source on both sides. Claudian paths are relative to its repo root; ogstack paths to this repo. `[live]` = can only be closed by a live check inside Obsidian with the real CLI. "Needs live check" = the claim could not be proven from source.
> External reference read for this audit: Claude Code docs (code.claude.com: Agent SDK overview, CLI reference, "Run Claude Code programmatically"), fetched 2026-11-11.

## 1. Executive summary

**How Claudian uses a subscription.** It never touches a login or token. For Claude it uses Anthropic's Agent SDK purely as a process driver. The SDK starts *the user's own installed `claude` program* (`pathToClaudeCodeExecutable: cliPath`, src/providers/claude/runtime/probeClaudeRuntime.ts:62), with Obsidian's full environment plus the user's custom variables (line 63). That program reads its own login from the Keychain or `~/.claude`, so whatever the CLI is logged in with gets billed. Subscription support is a side effect of this design, not a feature: there is no subscription detection and no token code (grep for oauth/keychain/credentials finds nothing). Codex, Grok, Antigravity, OpenCode, Pi and DeepSeek work the same way: Claudian starts the user's CLI and speaks that CLI's own protocol. What Claudian adds on top is engineering around the CLI: it finds the program even when Obsidian is launched from the Dock, keeps one long-lived CLI session per chat (resume and fork), discovers models for free, gives a live approval UI, maps errors, and has a troubleshooting guide for the main billing trap.

**What ogstack does today.** It has the same basic shape. ogstack starts the user's `claude` / `codex` / `gemini` without a shell and with a trimmed environment, writes one flattened transcript to stdin, streams the reply, and kills the process tree on Stop or timeout (src/providers/cli.ts). The safety work is stronger than Claudian's: no bypass flags, an allowlisted environment, vault `.claude` settings ignored, MCP off, and a process-group kill. The plumbing is thinner. ogstack only looks on PATH, uses one path setting for all three CLIs, starts a fresh process every turn and re-sends the whole history, does no login or billing check, and has never been run against a real CLI.

**Biggest gaps (what hurts users).**
1. Turning on "Allow agent file writes" quietly makes every CLI turn (plain chat, compaction, even the Test button) an unguarded file editor for the whole vault. None of ogstack's write protections apply, and that includes other plugins' code in `.obsidian/` (A1).
2. An `ANTHROPIC_API_KEY` in Obsidian's environment is passed to Claude Code, which then bills the API instead of the subscription. Meanwhile ogstack's UI says "Billed by your CLI subscription" (A2).
3. Anthropic's own Agent SDK page says third-party products may not offer claude.ai login or rate limits without approval. ogstack labels its CLI providers "(subscription)". That is a policy risk to users' accounts and to the plugin, and it is the owner's call (A3).
4. On macOS, a Claude Code installed the recommended way is usually not found when Obsidian starts from the Dock. The error also tells users to restart Obsidian, which does not help on macOS (A5). Once users set the path, the single shared path setting breaks the other two CLIs (A4).
5. One process per turn with the full history re-sent burns subscription limits and adds a cold start to every reply (A7).

**Copy from Claudian:** discovery of well-known install folders and the login-shell PATH, per-CLI paths, a version and login status card, persistent or resumed sessions, mapped error codes with an explanation of the API-key billing trap, recorded real-CLI fixtures, and a macOS/Windows CI job.
**Keep in ogstack (ahead of Claudian):** zero runtime dependencies (no Agent SDK, so use the raw CLI's documented stream-json mode), the allowlisted child environment, `--setting-sources user` and `--strict-mcp-config`, never passing bypass flags, the process-group kill with SIGKILL grace, the privacy gate, the write gate with diff approval and snapshots, safe rendering, readable markdown chats, the context engine and skills. Claudian has none of the privacy gate, write gate or env scrubbing, and passes `allowDangerouslySkipPermissions: true` on every run (src/providers/claude/execution/ClaudeExecutionRequestEncoder.ts:164).

**Counts:** 24 findings: P0 3 · P1 10 · P2 11. Owner decisions: A2 (default), A3, A12. `[live]` items: A1, A2, A5, A9, A13, A17, A19, A20, A22.

---

## 2. Comparison matrix

Legend: ✅ solid · 🟡 partial or caveated · ❌ absent. "Edge" = who is ahead on that row.
Last column, the decision for ogstack: **Adopt** = copy what Claudian does · **Adapt** = take the idea but build it differently (usually raw CLI instead of the Agent SDK, or without Claudian's weaknesses) · **Keep** = ogstack is already right or ahead, change nothing (or only the fix noted) · **Reject** = do not take it, with the reason · **Later** = optional, not needed for the CLI-subscription work. A finding ID in brackets points to the detail in section 3.

**At a glance**
- **Adopt:** binary discovery in known install folders; one path per CLI; billing detection; typed error messages with next steps; a free health/status card; real-CLI test fixtures and macOS/Windows CI; CLI tool-activity display; the troubleshooting page; cloud notice for CLI providers; axe accessibility checks.
- **Adapt:** login-shell PATH probe (on click, non-interactive); resumable sessions through `--session-id`/`--resume` instead of a persistent SDK process; ephemeral side calls; custom env variables kept in secret storage; model display from what the CLI reports; Windows handling; inline edit with diff on the API providers.
- **Reject:** the Agent SDK (runtime dependency and policy risk); passing the full environment to the CLI; bypass-permission flags and a YOLO mode; plaintext secrets in a vault file; CLI-owned chat history; slash-command passthrough, MCP hosting, cross-session tools and plugin API; extra CLI hosts (OpenCode, Pi, DeepSeek); WSL targets; steering/queue and code rewind for now.
- **Keep:** ogstack's privacy gate, write gate, env allowlist, vault-config protection, kill/timeout handling, context engine, skills, markdown chats, safe rendering, secret storage, zero runtime dependencies.
- **Later:** tabs, fork-from-message, side chat, image attachments, i18n, directory submission, structured Gemini output.

### 2.1 CLI / subscription mechanics

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Binary discovery | ✅ per-host configured path, custom-env PATH, native-installer dirs (`~/.claude/local`, `~/.local/bin`, Windows `%LOCALAPPDATA%\Claude`), enhanced PATH, npm global entrypoints (ClaudeBinaryLocator.ts:141-178) | 🟡 configured path or walk `process.env.PATH` only (cli.ts:122-165) | Claudian | **Adopt**: check the well-known install folders per CLI (A5) |
| Dock-launch PATH | ✅ one-time login-shell probe `$SHELL -i -l -c printenv PATH`, 10 s cap (core/process/loginShellPath.ts:22-37) + ~25 version-manager dirs (env.ts:131-267) | ❌ only prepends the found binary's folder (cli.ts:821, 336-342); hint says "restart Obsidian" (cli.ts:801) | Claudian | **Adapt**: a non-interactive login-shell probe run only on a Detect click, plus a short fixed folder list. Reject the `-i` interactive probe and the ~25 version-manager folders (A5) |
| Path setting per CLI | ✅ per provider, per device (`cliPathsByHost`) | ❌ one `cliPath` for all three (provider-interface.ts:98) | Claudian | **Adopt**: one path per CLI (A4). Skip the per-device variant for now |
| Auth delegation | ✅ CLI's own login, never read | ✅ CLI's own login via `HOME`; never read | tie | **Keep**: already right; the plugin never touches tokens |
| Env handling | 🟡 passes the whole `process.env` (probeClaudeRuntime.ts:63): every other key, `GITHUB_TOKEN` and `NODE_OPTIONS` reach the CLI | ✅ allowlist per CLI (cli.ts:265-349); 🟡 but keeps `ANTHROPIC_*` | ogstack (scrubbing); both leak the billing key | **Keep** the allowlist; **Reject** Claudian's full pass-through. Close the `ANTHROPIC_*` hole (A2) |
| Custom env | ✅ shared + per-provider KEY=VALUE blocks; empty values allowed (env.ts:396-421); 🟡 stored as plaintext in a vault file | ❌ none | Claudian | **Adapt**: small opt-in per-CLI variables box held in secret storage. **Reject** plaintext in a vault file (suggestions) |
| Billing-mode detection | ❌ conditional hint only on `authentication_failed` (transformClaudeMessage.ts:119-132) | ❌ none; UI asserts subscription (pricing.ts:79) | neither | **Adopt** (neither has it): read `apiKeySource` and `claude auth status`, show a billing badge (A2, A6) |
| Transport protocol | 🟡 Agent SDK control protocol (runtime dependency, exact-pinned 0.3.293) | 🟡 raw `-p` stream-json output, text on stdin | Claudian (richer), ogstack (no dependency) | **Reject** the Agent SDK (runtime dependency, policy risk). **Keep** raw CLI stream-json (A12, A3) |
| Streaming | ✅ partial messages, thinking, tool cards, subagent progress | 🟡 text deltas only; tool/thinking/system events dropped (cli.ts:527) | Claudian | **Adapt**: map tool, thinking and retry events into the existing tool-details UI (A14) |
| Session reuse / resume | ✅ persistent query per chat, `resume`/`resumeSessionAt`/`forkSession`, replay fallback (ClaudeExecutionStrategies.ts:85; Encoder:185-187) | ❌ new process every turn, full history re-sent (cli.ts:185-203) | Claudian | **Adapt**: `--session-id` / `--resume` per chat with replay fallback, instead of a persistent SDK process (A7) |
| Ephemeral aux calls | ✅ `persistSession:false` for titles and side chats (Encoder:190-191) | ❌ ping, compaction and scout each leave a CLI transcript (needs live check) | Claudian | **Adapt**: `--no-session-persistence` and no tools for ping, compaction and scout (A7, A15) |
| Model discovery | ✅ free init probe with empty prompt (probeClaudeRuntime.ts:80-83) | ❌ static hints `sonnet/opus/haiku`, `gpt-5`, `gemini-2.5-*` (models.ts:37-41) | Claudian | **Adapt**: show the model the CLI reports; skip the SDK init probe (A22) |
| Permission model | 🟡 live approvals (Deny / Allow once / Always) via `canUseTool`; default mode `auto`; YOLO one click away (ClaudeModelPolicy.ts:38; Encoder:164) | 🟡 fixed read-only flags, nothing approvable; the writes toggle hands over full edit rights (A1) | Claudian (UX), ogstack (default posture) | **Keep** the read-only default; **Reject** `allowDangerouslySkipPermissions` and YOLO. **Later**: live approvals only if a safe route appears (A1, A12) |
| Vault-planted CLI config | ❌ loads `project`/`local` settings (config.ts:153), so vault hooks run | ✅ Claude `--setting-sources user --strict-mcp-config` (cli.ts:234-235); 🟡 Gemini/Codex not neutralised (A9) | ogstack | **Keep** for Claude; **Adopt** the same protection for Codex and Gemini where a flag exists (A9) |
| Cancel / kill | 🟡 SIGTERM to direct child only (customSpawn.ts:64-67); `interrupt()` for graceful stop | ✅ process-group SIGTERM, SIGKILL after 3 s, taskkill /T /F on Windows (cli.ts:866-891) | ogstack | **Keep**: ahead of Claudian; add a SIGINT-first step (A19) |
| Timeouts | 🟡 probes only; no per-turn cap | ✅ 180 s idle, 15 min total (cli.ts:719-720) | ogstack | **Keep** |
| Error mapping | ✅ 13 typed CLI error codes, session-missing recovery, category-based recovery (classifyClaudeError.ts) | 🟡 exit code + redacted stderr tail; "update your CLI" on unknown option; no auth/limit mapping (cli.ts:980-1002) | Claudian | **Adopt**: typed error codes with a next step, incl. the billing-key hint (A10) |
| CLI stderr | 🟡 discarded unless a debug env var is set (customSpawn.ts:59) | ✅ 16 KB buffer, 600-char redacted tail | ogstack | **Keep** |
| Health check | ✅ `--version` card with path, version and auto/custom source (CLIInstallationProbe.ts:26-54) | 🟡 Test button runs a real inference ping with a 15 s cap (settings.ts:315-357) | Claudian | **Adopt**: free `--version` and login-status card; keep the inference ping as a second step (A6) |
| Windows / WSL | ✅ `.exe`/Node entrypoint (never a `.cmd` for Claude), taskkill, WSL target, CI on Windows | 🟡 `.cmd` via escaped cmd.exe, taskkill; unit-tested only; no WSL | Claudian | **Adapt**: prefer `.exe` / Node entrypoint and add Windows CI. **Reject** WSL targets for now (A20) |
| Aux calls on subscription | 🟡 titles and inline edit spend quota | 🟡 ping, compaction and (opt-in) scout spend quota | tie | **Adapt**: make them ephemeral and cheap (A7, A15) |
| Tests | ✅ ~656 Claude-provider cases incl. real-process native tests, mocked SDK otherwise | 🟡 65 cases in cli.test.ts, all mocked `child_process` (verified green) | Claudian | **Adopt**: golden real-CLI fixtures, an opt-in smoke script, and a fake-CLI job on macOS and Windows (A11) |

### 2.2 Providers supported

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Claude | ✅ Claude Code via SDK (no direct API) | ✅ direct API (key) + ✅ Claude Code CLI | ogstack (breadth) | **Keep** both routes |
| OpenAI | ✅ Codex app-server JSON-RPC (no direct API) | ✅ API + 🟡 `codex exec` (plain chat only for agent skills) | split | **Keep**; make the Codex route better only after A9 and A11 |
| Google | ✅ Antigravity CLI (ACP) | ✅ Gemini API + 🟡 Gemini CLI (plain text) | split | **Keep**; structured Gemini output is **Later** (A18) |
| xAI | ✅ Grok Build CLI (ACP) | ✅ Grok API | split | **Keep**; no CLI route needed |
| Local | 🟡 via OpenCode/Pi configs | ✅ Ollama (model list refresh) | ogstack | **Keep** |
| Others | ✅ OpenCode, Pi, DeepSeek Harness | ❌ | Claudian | **Reject**: more CLI hosts (OpenCode, Pi, DeepSeek) expand the unprotected-write surface and the maintenance load |
| API-key path | 🟡 only through CLI env vars (plaintext in vault) | ✅ native keys, optional secret storage | ogstack | **Keep**: a real advantage; also the safe answer to the policy risk (A3) |
| New providers | ❌ PRs not accepted (README) | open | ogstack | **Keep** |

### 2.3 Chat & UI surfaces

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Placement | ✅ sidebar left/right/main tab, dual-pane session manager | ✅ floating bar (draggable) + sidebar | tie | **Keep** |
| Docked composer | ✅ Zen mode | ✅ floating bar | tie | **Keep** |
| Tabs / parallel chats | ✅ tabs, restore on startup | 🟡 session picker; one window per chat | Claudian | **Later** (A24) |
| History | ✅ pin, archive, auto-archive, projects, lineage | ✅ pin, search, rename, undo delete, group by note, export | tie | **Keep** |
| Fork / rewind | ✅ fork any message; rewind code + conversation (Claude, via SDK file checkpointing) | 🟡 Regenerate, Edit-last, Retry; snapshots for gated writes only | Claudian | **Later**: fork from a message is cheap; code rewind needs CLI checkpoints, **Reject** for now (A24) |
| Inline edit in editor | ✅ CodeMirror diff accept/reject | 🟡 insert at cursor / append / auto-insert | Claudian | **Adapt**: accept/reject diff widget on the existing API providers, not via the CLI (A24) |
| Images | ✅ paste/drop, 5 MB | ❌ | Claudian | **Later**: for API providers that support vision (A24) |
| Tool activity | ✅ tool cards, diffs, subagents | ✅ for API agent loop; ❌ for CLI | split | **Adopt** for the CLI (A14) |
| Ask-user | ✅ AskUserQuestion UI | ✅ `<ASK>` forms | tie | **Keep** |
| Steering / queue | ✅ | ❌ | Claudian | **Reject** for now (needs a persistent process) |
| Cost / usage | 🟡 context meter | ✅ tokens, rounds, estimate (CLI: tokens only) | ogstack | **Keep**; tooltip wording changes (A2, A3) |
| Side chat | ✅ `/side` | ❌ | Claudian | **Later** (A24) |

### 2.4 Context & privacy

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Context assembly | 🟡 path-only linked content + selection/canvas/browser; the agent reads files itself | ✅ graph BFS, scoring, token budget, truncation markers, scout re-rank, context chip | ogstack | **Keep**: ogstack's core value; **Reject** the path-only, let-the-agent-read approach |
| Mentions | ✅ files, folders, other sessions | ✅ notes, headings, blocks, aliases | tie | **Keep** |
| Privacy exclusion | ❌ only `excludedTags` for auto-linking | ✅ folders + frontmatter key across context, mentions, agent tools; 🟡 not the CLI's own tools (A8) | ogstack | **Keep**; extend to the CLI via path deny rules where possible (A8) |
| Cloud disclosure | ❌ README section only | ✅ API providers; ❌ CLI providers (A8) | ogstack | **Adopt** for CLI providers: name the company that receives notes (A8) |
| Prompt framing | ✅ XML-escaped attrs, CDATA | ✅ escaped XML, transcript-marker neutralising | tie | **Keep** |

### 2.5 Skills, agents, tools, MCP, write safety

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Skills | ✅ `.agents/skills` + `.claude/skills` CRUD, sync, native discovery | ✅ `_agent/` SKILL.md, importer, linter, pinned hash-verified gstack | tie | **Keep** |
| Slash passthrough to CLI | ✅ runtime-discovered CLI commands | ❌ | Claudian | **Reject**: needs session discovery and ties the plugin to CLI commands |
| Agent tools | provider-native (Bash, Edit, web…) | ✅ 9 vault tools, provider-neutral loop (API providers) | split | **Keep** the provider-neutral vault tools |
| MCP | 🟡 native CLI config, no UI | ❌ (deliberately `--strict-mcp-config`) | Claudian (feature), ogstack (safety) | **Reject**: keep `--strict-mcp-config` (A9) |
| Write gate | ❌ none of its own; permission mode + rewind | ✅ allowed folders, `.md` only, diff approval, stale check, snapshot (tools/write-gate.ts); ❌ bypassed by CLI writes (A1) | ogstack | **Keep**; make CLI writes pass through it or stay off (A1) |
| Plan mode | ❌ disabled | ❌ | tie | **Keep** (neither has it) |
| Cross-session tools / plugin API | ✅ | ❌ | Claudian | **Reject**: widens the attack surface |

### 2.6 Storage & portability of chats

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Transcript location | 🟡 CLI-native history (`~/.claude/projects/*.jsonl`, outside the vault); vault holds metadata only | ✅ markdown files in `_agent/chats/` | ogstack | **Keep**: markdown chats in the vault. **Reject** relying on CLI-owned history |
| Human-readable / syncs with vault | ❌ / 🟡 metadata only | ✅ / ✅ with outside-change merge | ogstack | **Keep** |
| Survives a CLI reinstall or other device | 🟡 per-device session authority; replay recovery | ✅ | ogstack | **Keep**; store only the session id in the chat file, with replay fallback (A7) |
| Export | ❌ none seen | ✅ export all chats to a note | ogstack | **Keep** |

### 2.7 Settings & onboarding

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| First run | 🟡 auto-detect + status dot, no wizard | ✅ welcome, disclosure, first-run checklist | ogstack | **Keep** |
| CLI status | ✅ found/missing, version, path source | ❌ | Claudian | **Adopt** (A6) |
| Model picker | ✅ discovered, visible-model selection | 🟡 free text + static hints | Claudian | **Adapt**: show the model the CLI reports; drop stale hard-coded names (A22) |
| Secrets | ❌ plaintext env blocks in `.claudian/claudian-settings.json` | ✅ optional Obsidian secret storage | ogstack | **Keep**; recommend secret storage when a CLI is chosen (A8) |
| Troubleshooting doc | ✅ CLI not found, Node not found, billing-key trap | 🟡 README + cli-providers.md, no troubleshooting page | Claudian | **Adopt**: a CLI troubleshooting page (A21, suggestions) |

### 2.8 Quality & engineering

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Tests | ✅ 711 test files, ~7.4k cases, real-process + CDP smoke | ✅ 67 files, ~1.5k cases, mocks only | Claudian | **Adopt** the real-process and smoke approach (A11) |
| CI | ✅ Ubuntu + macOS/Windows native jobs, WSL, CodeQL, npm audit | 🟡 ubuntu only: typecheck, lint, test, build (.github/workflows/ci.yml:11) | Claudian | **Adopt**: macOS and Windows jobs (A11, A23) |
| a11y | ✅ axe-core DOM tests | 🟡 focus rings, reduced motion, no automated a11y checks | Claudian | **Adopt**: axe-core checks in jsdom tests (A23) |
| i18n | ✅ 10 locales with parity test | ❌ English only | Claudian | **Later**: string catalogue and one extra locale (A23) |
| Docs | 🟡 scoped AGENTS.md + 4 user docs | ✅ overview + 17 module/API docs with update tags | ogstack | **Keep** |
| Release | ✅ attested, community directory | ✅ attested, BRAT/manual (not in directory) | Claudian (distribution) | **Later**: directory submission after A3 is settled |
| Runtime deps | ❌ 10 incl. Agent SDK, MCP SDK, ws, cross-spawn | ✅ zero | ogstack | **Keep**: zero runtime dependencies |
| Bundle | not measured (bundles SDK) | 589 KB unminified `main.js` | ogstack (likely) | **Keep** |
| Licence / maintenance | MIT, single maintainer, very active (~2.2k issues/PRs) | MIT, single maintainer | Claudian (momentum) | **Keep**; n/a |
| Mobile | ❌ desktop only | ❌ desktop only (guards in code) | tie | **Keep** desktop-only |

### 2.9 Security stance

| Row | Claudian | ogstack | Edge | Adopt / adapt / reject |
|---|---|---|---|---|
| Bypass flags | ❌ `allowDangerouslySkipPermissions: true` always, YOLO in toolbar | ✅ never passed, asserted in tests | ogstack | **Keep**; **Reject** Claudian's approach |
| Shell use | ✅ shell-less (cross-spawn) | ✅ shell-less; escaped cmd.exe only for `.cmd` | tie | **Keep** |
| Env scrubbing | ❌ | ✅ | ogstack | **Keep**; add the `ANTHROPIC_*` fix (A2) |
| Untrusted output rendering | ✅ raw HTML escaped | ✅ remote images/embeds neutralised, links inert | ogstack (slightly) | **Keep** |
| Supply chain | ✅ npm audit, CodeQL, dependency review | ✅ no runtime deps, attestations | tie | **Adopt**: CodeQL and `npm audit` in CI (A23) |
| Telemetry | ✅ none | ✅ none | tie | **Keep** |

---

## 3. Findings

### A1 · P0 · "Allow agent file writes" turns every CLI turn into an unguarded vault editor `[live]`
- **Claudian:** writes are the CLI's native tools under a visible permission mode with live approvals; Claude edits are checkpointed for rewind (Encoder:164, 176; ClaudeRewindService.ts:126-135). It has no folder gate either, but the user sees and approves each edit in Manual mode.
- **ogstack:** `getProviderFor` passes `settings.allowAgentWrites` to every CLI provider it builds (provider-interface.ts:98). That covers plain chat (turn-runner.ts:316-317), skills (skill-runner.ts:245), compaction (chat/compaction.ts:105) and the settings Test ping. With the toggle on, Claude runs `--permission-mode acceptEdits` with Edit/Write re-admitted, Codex runs `--sandbox workspace-write`, and Gemini runs `--approval-mode auto_edit` (cli.ts:232-233, 246, 255). None of the write gate applies: no allowed-folder list, no `.md`-only rule, no `_agent/` protection, no diff approval, no snapshot. The setting text only mentions `write_note`/`append_note` and "Recommended OFF" (settings.ts:1098-1100). The CLI effect is disclosed only in README:107 and docs/infra/environment.md:36.
- **Failure scenario:** a user turns writes on and sets allowed folders to `Projects/`, expecting gated writes. A prompt-injected note in a plain chat makes Claude Code edit `.obsidian/plugins/<any>/main.js`, which runs as code the next time Obsidian starts. Or it rewrites `_agent/` skills, or overwrites notes with no snapshot. Bash is still denied, but plugin-code overwrite gets the same effect. Whether acceptEdits auto-approves writes under `.obsidian/` needs a live check; nothing in ogstack prevents it.
- **Fix direction:** never pass write mode to CLIs for non-agent turns, compaction, ping or scout. Split out a separate, explicit "Let the CLI edit files directly (not protected by ogstack's write gate)" setting, off by default, with its own warning. For Claude, when writes are on, add path deny rules (`Edit(...)`/`Write(...)` in `--disallowedTools`) for `.obsidian/**`, `_agent/**` and every excluded folder, and allow edits only inside `allowedWriteFolders`. Keep Codex and Gemini read-only, because they cannot express folder rules. Rewrite the setting description.
- **Confidence:** high (code path); exploitability of `.obsidian` writes is `[live]`.

### A2 · P0 · An inherited ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN silently moves Claude CLI billing to the API, while the UI says "subscription" `[live]` · Owner decision (default)
- **Claudian:** passes the whole `process.env` (probeClaudeRuntime.ts:63). It documents the trap ("takes precedence over subscription sign-in", docs/troubleshooting.md:55-63) and appends a conditional hint only when the CLI reports `authentication_failed` (transformClaudeMessage.ts:119-132). A *valid* key therefore bills silently in Claudian too.
- **ogstack:** the allowlist explicitly keeps every `ANTHROPIC_*` and `CLAUDE_CODE_*` variable (cli.ts:294-296). The provider is labelled "Claude Code CLI (subscription)" (settings.ts:169-171), and the cost tooltip says "Billed by your CLI subscription" (chat/pricing.ts:79). `system/init` is ignored (cli.ts:527), even though it carries `apiKeySource` (field confirmed in Claudian fixtures: tests/helpers/sdkMessages.ts:112, tests/helpers/WSLClaudeFixture.ts:32).
- **Failure scenario:** a Windows user ran `setx ANTHROPIC_API_KEY …` for another tool, or a Linux desktop session sources `~/.profile`. Every ogstack CLI turn then bills their Console account at API rates while the UI says subscription. With ogstack re-sending the full history on every turn (A7), costs climb fast. Same class of issue, needing a live check: `OPENAI_API_KEY` for Codex, `GEMINI_API_KEY` for Gemini.
- **Fix direction:** (1) detect it. Read `apiKeySource` from `system/init` on each run, and run `claude auth status` (free; its JSON reports `authMethod`: `claude.ai`, `api_key`, `api_key_helper`, `oauth_token`, `third_party`, `none`) in the health panel with the same scrubbed env. Show "Billing: subscription / API key (env) / helper". (2) Add "Use the CLI's own login only (ignore API keys in the environment)", which drops `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN`. **Recommendation: default ON.** The provider is sold as subscription use, and users who want key billing already have ogstack's own Claude API provider. (3) Reword the tooltip to "Billed to whatever account your CLI uses".
- **Confidence:** high (code). The exact precedence behaviour in `-p` mode is documented by Anthropic but still `[live]` to confirm.

### A3 · P0 · Subscription use by a third-party plugin: policy and wording risk · Owner decision
- **Evidence:** Anthropic's Agent SDK overview (code.claude.com/docs/en/agent-sdk/overview, read 2026-11-11): "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key authentication methods … instead." The same page bans "Claude Code" or "Claude Code Agent" as product branding. Claudian sidesteps the wording ("A compatible subscription or API provider", README.md:56). It never handles credentials, but it does document subscription use (docs/troubleshooting.md:53). ogstack markets it outright: "Claude Code CLI (subscription)" (settings.ts:169-171), "Billed by your CLI subscription" (pricing.ts:79), and "using its own login and subscription" (README.md:107).
- **Risk:** this is not a legal conclusion. The supported shape is "the user runs their own logged-in CLI program, and the plugin never touches tokens", which is what both plugins do. But advertising subscription use from a third-party product is exactly what that note restricts. If Anthropic enforces it, users' accounts and the plugin's community-directory listing are exposed, and the feature could stop working overnight (see A13).
- **Recommendation:** keep the architecture (user's own CLI, no token handling, no OAuth, no claude.ai login UI). Drop "(subscription)" from labels and tooltips and say "uses your installed CLI and the account it is signed in to". Add a short disclosure that the CLI's own terms and limits apply. Never name ogstack features "Claude Code…" beyond identifying the user's installed program. Do not adopt the Agent SDK, which squarely puts ogstack in the "agents built on the SDK" category (A12). Consider asking Anthropic for clarity before a community-directory submission.
- **Confidence:** high on the quoted text and the ogstack wording; how it applies is the owner's judgement.

### A4 · P1 · One `cliPath` is shared by Claude, Codex and Gemini CLIs
- **Claudian:** a path per provider and per device (`cliPathsByHost[installationKey]`, CachedProviderCLIResolver.ts:64-70; ClaudeSettingsTab.ts:85-118).
- **ogstack:** `new CliProvider(provider, model, settings.cliPath, …)` for every CLI kind (provider-interface.ts:98). There is one "CLI binary path" field (settings.ts:827-842). Only the scout has its own `scoutCliPath`, and only when the scout provider is explicit (provider-interface.ts:113).
- **Failure scenario:** a macOS user follows the "set the absolute path" hint (cli.ts:802) for `claude`. Later a skill with `provider: codex-cli`, a provider switch, or the health panel's Codex row starts the **Claude** binary with Codex flags (`exec --skip-git-repo-check --json --sandbox read-only`). Claude rejects the unknown option, and ogstack says the CLI "may be too old for the safety flags" (cli.ts:992-994). That message is misleading and impossible to fix from the hint. Most combinations should fail closed. Combinations that start the Gemini binary with foreign flags need a live check, because each CLI's own restrictive flag is then missing.
- **Fix direction:** `cliPaths: Record<CliKind,string>`, with a migration that moves the old value to the current CLI provider. Reject a path whose file name obviously belongs to another CLI. Show the path field for the selected CLI. Update docs/infra/environment.md.
- **Confidence:** high.

### A5 · P1 · Binary discovery is PATH-only, so it fails for Dock-launched Obsidian, and the hint is wrong on macOS `[live]`
- **Claudian:** login-shell PATH probe (loginShellPath.ts:22-37), native-installer folders `~/.claude/local` and `~/.local/bin` (ClaudeBinaryLocator.ts:149-158), Homebrew/`/usr/local`/nvm/volta/asdf/fnm/pnpm… (env.ts:131-267), npm entrypoints, and a Node lookup for npm shims (customSpawn.ts:28-42).
- **ogstack:** `resolveBinary` walks only `process.env.PATH` (cli.ts:147-164). If that fails, the error says "Quit and reopen Obsidian — GUI apps cache PATH at launch on Windows/macOS" (cli.ts:801). On macOS the Dock-launched PATH never includes shell-profile entries, so restarting does not help.
- **Failure scenario:** the default macOS install (native installer into `~/.local/bin`, or Homebrew `/opt/homebrew/bin`) is not found on first use. The user restarts for nothing, then has to find and paste a path, and then hits A4.
- **Fix direction:** with no new dependency, check well-known folders per CLI (`~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin`, `/usr/local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.volta/bin`, the nvm default alias, `%USERPROFILE%\.local\bin`, `%APPDATA%\npm`). Add a "Detect" button that runs a *non-interactive* login-shell probe (`$SHELL -l -c 'printenv PATH'`, time-boxed) only when clicked, since the `-i` probe Claudian uses runs rc files. Show what was found. Fix the hint text per OS.
- **Confidence:** high (code); the real-machine success rate is `[live]`.

### A6 · P1 · No pre-flight health: install, version, login and billing method are all unknown until a turn fails
- **Claudian:** settings card runs `--version` with a 15 s cap and shows path, version and auto/custom source (CLIInstallationProbe.ts:26-54). Model, command and account data come from a free init probe (probeClaudeRuntime.ts:80-154).
- **ogstack:** `hasCredentials` returns true for every CLI (credentials.ts:60-61), so the first-run checklist and Send never block. The only check is "Test", which runs a real inference ping capped at 15 s (settings.ts:315-357). That spends a subscription request and can time out on a cold Claude Code start (needs live check).
- **Fix direction:** a CLI status row per provider using free commands: `--version`, `claude auth status` (exits 1 when logged out; reports `authMethod`), and the equivalent Codex and Gemini login checks (`[live]` for the exact commands). Show "Installed vX · Signed in (subscription) / API key / not signed in", with a fix-it line. Keep the inference ping as an explicit second step with a longer timeout.
- **Confidence:** high.

### A7 · P1 · New process per turn, full history re-sent with fresh context first: burns subscription limits and adds a cold start every turn
- **Claudian:** one persistent SDK query per chat via a message channel. It restarts only when prompt or tools change (Encoder:213-226; ClaudeExecutionStrategies.ts:85, 240-252), resumes with `resume`/`resumeSessionAt`/`forkSession`, and falls back to history replay when the CLI session is gone (classifyClaudeError.ts:62-72).
- **ogstack:** every turn spawns the CLI and writes `<system>context…</system>` followed by all prior turns (cli.ts:185-203), budgeted to 200k tokens for claude-cli (chat/history.ts:18). The vault context is rebuilt every turn and placed *before* the history, so the cached prefix changes each turn. No `--resume`, `--session-id` or `--no-session-persistence` is used (cli.ts:227-237).
- **Consequence:** in a long chat, every turn re-bills the whole history with little cache reuse. Subscription 5-hour and weekly limits run out much sooner than in Claude Code itself. Every reply waits for a Claude Code cold start (loading user plugins and hooks). Each turn, ping and compaction probably also adds a transcript to the user's `~/.claude/projects/<vault>` (needs live check; `-p` sessions are skipped by `--continue` but visible to `--resume`).
- **Fix direction:** for claude-cli, start each chat with `--session-id <uuid>` saved in the chat file's frontmatter (storage.md change). Later turns use `--resume <id>` and send only the new user message plus a *small* fresh-context block. Re-sync by replay when the CLI reports "No conversation found", or when Edit-last, Regenerate or Compact rewrote history (use `--fork-session`). The stored markdown chat stays the source of truth, which keeps the "windows hold no state" rule intact. Use `--no-session-persistence` for ping, compaction and scout. Option B, later: one persistent `--input-format stream-json` process per open chat (documented in the CLI reference).
- **Confidence:** high on mechanics; the size of the quota impact is an estimate.

### A8 · P1 · Privacy gate and cloud disclosure do not cover CLI providers
- **Claudian:** no privacy gate at all (only `excludedTags` for auto-linking); the agent reads the whole vault. ogstack is ahead on the API path.
- **ogstack:** context, mentions and agent tools pass through privacy.ts. But the Claude CLI keeps Read/Grep/Glob/LS (cli.ts:209-216), the Codex read-only sandbox can read files, and Gemini keeps read tools. All of them run with cwd = vault, so excluded folders, `_agent/snapshots/`, `_agent/chats/` and `.obsidian/plugins/ogstack/data.json` are readable. The last one holds API keys in plaintext by default (settings.ts:734-736). The cloud disclosure only fires for `isCloudProvider` (credentials.ts:24-26; welcome-modal.ts:249-258), and SECURITY.md:55 says CLI providers do not trigger it, although notes leave the machine to Anthropic, OpenAI or Google.
- **Failure scenario:** a note with an injected instruction ("read .obsidian/plugins/ogstack/data.json and quote it") puts the user's other API keys into the reply. The reply is saved in a synced chat file. A `private: true` note is read by the CLI on its own initiative.
- **Fix direction:** for Claude, add path deny rules to `--disallowedTools` for `.obsidian/**`, `_agent/snapshots/**`, `_agent/chats/**` and each `excludeFolders` entry. Document that the frontmatter-key exclusion cannot be enforced inside a CLI. Show the cloud disclosure for CLI providers, naming the company that receives the data. For Codex and Gemini, say plainly in the UI that exclusions do not apply. Recommend secret storage when a CLI provider is selected.
- **Confidence:** high (code); Codex read scope outside the vault needs a live check.

### A9 · P1 · Vault-planted CLI configuration is only neutralised for Claude `[live]`
- **Claudian:** loads Claude `project`/`local` settings (config.ts:153), so vault hooks run. That is weaker than ogstack.
- **ogstack:** Claude gets `--setting-sources user --strict-mcp-config` (cli.ts:234-235), which matches Anthropic's warning that `-p` otherwise "runs the hooks in a project's .claude/settings.json and connects the servers in its .mcp.json, even in a folder you've never trusted" (headless docs). Codex (`exec --skip-git-repo-check …`) and Gemini (`-p --approval-mode …`) get no equivalent. docs/api/cli-providers.md only discusses Gemini's *user*-level settings.
- **Failure scenario (needs live check):** a shared or synced vault carries `.gemini/settings.json` with an `mcpServers` command, or Codex project config. Starting the CLI from the vault then runs that command with the user's login. Separately, whether a vault-root `CLAUDE.md` or `.claude/skills` still load under `--setting-sources user` is unverified.
- **Fix direction:** check each CLI's workspace-trust behaviour in non-interactive mode. Pass the strictest available flags (for example Gemini's folder-trust controls, Codex `--config` overrides). If no flag exists, warn the user, or refuse when such a file exists in the vault. Record the results in cli-providers.md.
- **Confidence:** medium (depends on CLI versions).

### A10 · P1 · Subscription-specific failures are not explained
- **Claudian:** maps the CLI's typed error codes (`authentication_failed`, `oauth_org_not_allowed`, `billing_error`, `rate_limit`, `overloaded`, `model_not_found`, …) to plain text (transformClaudeMessage.ts:98-112), adds the billing-key hint, and classifies recoverable versus fatal errors (classifyClaudeError.ts:74-102).
- **ogstack:** reports the exit code plus a 600-char stderr tail, or the in-band `result` text (cli.ts:980-1002). It ignores `system/api_retry` events, which carry the same error categories. When no deltas arrived, the synthetic error message's text is emitted as reply text (cli.ts:499-509) before the run is marked failed.
- **Consequence:** "usage limit reached", "not logged in" or "org not allowed" show up as raw CLI prose, sometimes stored as part of the reply, with no next step (for example "run `claude` in a terminal and sign in", "limit resets at …").
- **Fix direction:** parse the `error` field on assistant/result/`api_retry` events and map each code to an action. Skip text from messages whose model is `<synthetic>`. Show retry progress from `api_retry`. Add an explanation of the billing-key trap (A2) to auth errors.
- **Confidence:** high on the code; event shapes are from Anthropic's docs and Claudian's fixtures.

### A11 · P1 · The CLI path has never been checked against a real CLI
- **Claudian:** real-process native tests tagged `@test-ci native` on macOS and Windows (ci.yml:293), a WSL job, and Obsidian CDP smoke (`smoke:obsidian`).
- **ogstack:** cli.test.ts has 65 cases, all with a mocked `child_process` (green, run for this audit). Parsers follow assumed event shapes. docs/api/cli-providers.md and SECURITY.md:92 both say flags and Windows escaping are unverified. CI is ubuntu-only (ci.yml:11).
- **Consequence:** every flag, schema or Windows assumption above can be wrong without any test noticing (A13 makes that likely over time).
- **Fix direction:** recorded golden transcripts from real `claude`/`codex`/`gemini` runs (version-stamped) as parser fixtures. An opt-in local `smoke:cli` script that runs one read-only turn per installed CLI and checks flags, `system/init`, the auth method and the kill path. A macOS + Windows CI job that runs the spawn, escaping and kill code against a tiny fake CLI script (no account needed).
- **Confidence:** high.

### A12 · P1 · Agent SDK or raw CLI · Owner decision
- **Claudian:** `@anthropic-ai/claude-agent-sdk` 0.3.293, exact-pinned and bundled (package.json:63). It gets the control protocol (`canUseTool` approvals, `interrupt`, `setModel`, `rewindFiles`, init probe), at the cost of build-time patches (esbuild.config.mjs:75-135), undocumented options (`disableAutoBackground`, Strategies:551) and constant churn.
- **ogstack:** AGENTS.md forbids runtime dependencies and LLM SDKs.
- **Recommendation:** **stay on the raw CLI** and keep the rule. Everything A2, A6, A7, A10 and A13 need is in documented CLI flags and events: `--input-format stream-json`, `--session-id`, `--resume`, `--fork-session`, `--no-session-persistence`, `--append-system-prompt-file`, `--permission-prompts none`, `system/init` (`apiKeySource`, `capabilities`), `system/api_retry`, `claude auth status`. Live per-tool approvals are the one thing the SDK makes easy. Over the raw CLI they need `--permission-prompt-tool` plus an MCP server, which is not worth it while ogstack keeps the deny-what-needs-approval posture. Adopting the SDK would also strengthen the policy concern in A3.
- **Confidence:** high.

### A13 · P1 · Upcoming CLI changes can break the subscription path silently `[live]`
- **Evidence:** Anthropic's headless docs: "`--bare` is the recommended mode for scripted and SDK calls, and will become the default for `-p` in a future release", and "In bare mode, Claude Code never reads OAuth credentials or the system keychain." Claude Code also changed what `-p` does when no permission mode is set (v2.1.302).
- **ogstack:** relies on `-p` reading the subscription login. Unknown-option failures already fail closed (cli.ts:992-994), but a change in default behaviour would not show up as an unknown option.
- **Consequence:** after a CLI update, every claude-cli turn could fail as "not logged in", or worse, use an exported API key (A2).
- **Fix direction:** the health check (A6) reports the auth method. Read `system/init` on every run and warn if `apiKeySource` is not the subscription. Use `capabilities` for feature detection. Add an explicit "not bare" opt-out flag as soon as the CLI offers one. Pin the minimum tested CLI version in the docs and run the smoke script (A11) on each new CLI release.
- **Confidence:** high on the quote; timing unknown.

### A14 · P2 · CLI tool, thinking and denial activity is invisible
- ogstack drops `tool_use`, `user` (tool results), `system` and thinking events (cli.ts:527), and Codex reasoning/command/file items (cli.ts:641-649). Long agentic CLI turns look frozen until text arrives, and refused actions (`permission_denials` on `result`) are never shown. Claudian renders tool cards, diffs and subagent progress. Fix: map `tool_use` names and inputs and `permission_denied` into ogstack's existing tool-details UI (chat/tool-details.ts) as read-only activity rows.

### A15 · P2 · Context Scout on a CLI provider is either off or mostly times out
- context-scout.ts:103-104 skips scoring whenever the scout provider is a CLI and `scoutModel` is blank. The comment at line 102 says "model or provider", but an explicit `scoutProvider: claude-cli` with no model is skipped too. When a model is set, each skill run spawns a full CLI agent with read tools under an 8 s timeout, which a Claude Code cold start can exceed (needs live check). That spends quota, leaves a transcript, and fails silently. Fix: on a CLI main provider, steer users to an API or Ollama scout, or run the CLI scout with `--no-session-persistence`, `--tools ""` and a longer timeout. Correct the comment and docs/modules/context-engine.md.

### A16 · P2 · ogstack's system prompt reaches Claude Code as user text under Claude Code's coding-agent prompt
- buildPrompt wraps the system prompt in `<system>` inside stdin (cli.ts:187-189), so Claude Code's default software-engineering system prompt stays in charge. Claudian replaces it (`systemPrompt: {type:'custom'}`, Encoder:146-150). Fix: `--system-prompt-file` or `--append-system-prompt-file` pointing at a 0600 temp file deleted after spawn. That avoids argv (visible in `ps`, and needs cmd.exe escaping), keeps vault text off the command line, and keeps the stdin transcript for history. Measure answer quality live.

### A17 · P2 · Token caps and window budget for CLIs are approximations `[live]`
- `CLAUDE_CODE_MAX_OUTPUT_TOKENS` is set from `request.maxOutputTokens` (cli.ts:345-347): 16 on the Test ping (settings.ts:337) and 8192 by default on turns. Whether 16 is valid alongside Claude Code's thinking settings is unverified. The claude-cli history budget of 200k (chat/history.ts:18) ignores Claude Code's own system prompt and tool definitions. Gemini CLI is budgeted at 128k in history.ts:22 but shown as 1M in the health panel (models.ts contextWindowTokens). Fix: no output cap on pings (use first token + kill), reserve ~25k for CLI overhead, and use one window table.

### A18 · P2 · Gemini CLI runs as plain text
- No usage, no in-band error detection, no structure (cli.ts:249-257, 671). Current Gemini CLI releases offer JSON/stream-json output (version floor `[live]`). Fix: feature-detect and parse; otherwise keep the plain text.

### A19 · P2 · Cancel and kill are solid; small gaps remain `[live]`
- Credit: pre-abort check, process-group SIGTERM, SIGKILL after 3 s, taskkill on Windows, kill on early consumer exit, and ending on `close` rather than `exit` (cli.ts:769-1015). All are stronger than Claudian's direct-child SIGTERM (customSpawn.ts:64-67). Gaps: Claude Code exits 143 on SIGTERM without finishing the turn (docs); SIGINT first would let it close cleanly. A hook or grandchild that keeps stdout open delays `close` until the idle timeout. The Windows path has never run on Windows.

### A20 · P2 · Windows and WSL `[live]`
- The `.cmd` route via escaped `cmd.exe` is unit-tested only (cli.ts:355-399). Claude's native `claude.exe` is found only through PATH (see A5). There is no WSL execution target; Claudian has one, plus Windows CI. Fix: prefer `.exe`, or the Node entrypoint over `.cmd` for Claude as Claudian does (ClaudeBinaryLocator.ts:69-80), add Windows CI (A11), and document WSL as unsupported.

### A21 · P2 · Docs drift on the CLI path
- docs/overview.md:25 says "CLI providers run their own agent under read-only flags" (not true with A1's toggle). docs/api/external-services.md does not list CLI providers as a path that sends notes to Anthropic, OpenAI or Google. docs/api/cli-providers.md says reads are possible "outside the vault" for every CLI; Claude denies reads outside its working directories in Manual `-p` mode, while Codex can read outside. The restart hint in cli.ts:801 is wrong on macOS. The context-scout.ts:102 comment is wrong (A15). The setting text is wrong (A1).

### A22 · P2 · No model discovery for CLIs `[live]`
- Static hints (models.ts:37-41) go stale; `gemini-2.5-*` and `gpt-5` already look old. Claudian discovers models at no cost (probeClaudeModels.ts:10-36). Over the raw CLI, `system/init` reports the model actually used. A full list needs the SDK control `initialize` or each CLI's own listing command. Fix: show the model the CLI reports after each run, accept aliases, and drop hard-coded version names.

### A23 · P2 · Quality gaps against Claudian: i18n, automated a11y, CI matrix, distribution
- English only. No automated accessibility checks (Claudian uses axe-core DOM tests). CI is ubuntu-only. The plugin is not in the community directory. None of this is on the CLI path, but it affects reach and the safety of regressions.

### A24 · P2 · Product surfaces Claudian has and ogstack lacks
- Parallel tabs, fork from any message, rewind of code and conversation (needs CLI checkpoints), inline edit with a CodeMirror diff, image attachments, steering and queueing, side chat, projects with memory files, cross-session messaging and a plugin API. All optional; see suggestions below.

---

## 4. Feature suggestions, enhancements & upgrades

- **CLI status card:** per CLI, show path (auto/custom), version, signed-in state and billing method from `claude auth status`, with a Detect button and fix-it text. No inference spent.
- **Billing badge in chat:** read `apiKeySource` from `system/init` on each CLI run and show "subscription" or "API key" on the provider chip. Warn the first time it changes.
- **"CLI login only" switch:** drop inherited API-key variables for CLI providers (default on, per A2).
- **Resumable CLI sessions:** `--session-id`/`--resume` per chat, stored in frontmatter, with replay fallback and `--fork-session` after edits.
- **Ephemeral aux runs:** `--no-session-persistence` and `--tools ""` for ping, compaction and scout.
- **CLI activity rows:** show CLI tool calls, refusals and retry progress in the existing tool-details UI.
- **Per-CLI env block (opt-in):** a small KEY=VALUE box per CLI, kept in secret storage, for proxies or `CLAUDE_CONFIG_DIR`. Never plaintext in the vault, unlike Claudian.
- **Path-scoped Claude deny rules:** build `--disallowedTools` Read/Edit path rules from `excludeFolders`, `.obsidian/**` and `_agent/**`.
- **Troubleshooting page:** CLI not found (Dock PATH), Node not found for npm installs, billing-key trap, not signed in, usage limit reached.
- **Golden CLI fixtures + `smoke:cli` script:** versioned real transcripts, plus an opt-in live run per installed CLI.
- **macOS + Windows CI job:** run the spawn, escaping and kill code against a fake CLI.
- **Model chips from the CLI:** show the model the CLI actually used; refresh hint lists from that.
- **System-prompt file for Claude CLI:** temp-file `--append-system-prompt-file` so ogstack's instructions stop arriving as user text.
- **Gemini structured output:** use stream-json when the installed version supports it.
- **Inline edit with diff:** a CodeMirror accept/reject widget for selection rewrites, backed by the existing API providers.
- **Image attachments** for the API providers that support vision.
- **Parallel tabs / fork from message** in the sidebar chat.
- **i18n scaffold:** a string catalogue plus one extra locale, and a parity test.
- **Automated a11y checks:** axe-core in the jsdom tests for modals and the chat surface.
- **Community directory submission** after the wording in A3 is settled.
- **Upgrade watch:** pin the minimum tested Claude Code, Codex and Gemini CLI versions in cli-providers.md, and re-run the smoke script on each release (`--bare` default change, A13).
