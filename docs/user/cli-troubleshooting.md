# CLI Troubleshooting (Claude Code, Codex, Gemini)

> Scope: Plain-English help for users of the CLI providers: finding the program, checking it, who gets billed, sign-in, limits and privacy.
> Rendering context: N/A (user documentation; the plugin links to it from the "CLI not found" message)
> Project tier: 3
> Last updated: 2026-11-21

## Overview
A CLI provider runs a program you already installed (`claude`, `codex` or `gemini`) and uses the account that program is signed in to. ogstack does not log in for you and never sees your password or tokens. The program's own terms and usage limits apply.

Start in **Settings → ogstack → Provider health**. Each CLI there has a status card with three buttons:
- **Check** is free. It runs `--version` and the program's login check (Claude Code and Codex only) and shows what it found, who gets billed, and what to do next. Nothing is sent to the model.
- **Detect** looks for the program when ogstack can't find it (see below). It is free too.
- **Send a test message** is a separate step that really talks to the model. It uses a little of your CLI account's usage and can take up to a minute on a cold start.

## ogstack says the CLI was not found
Obsidian started from the Dock (macOS), the Start menu (Windows) or a launcher (Linux) does not see the PATH your terminal has. A program installed in `~/.local/bin`, with Homebrew, or through a Node version manager is often invisible to it. Restarting Obsidian does not fix this on macOS.

Try, in order:
1. Settings → ogstack → Provider health → your CLI → **Detect**. ogstack asks your login shell for its PATH once, then searches it and the usual install folders. If it finds the program, click **Use this path**.
2. Paste the full path into **CLI binary path**. In a terminal, run `which claude` (macOS/Linux) or `where claude` (Windows) and copy the result. There is one path per CLI, so a path for Claude Code does not affect Codex or Gemini. ogstack refuses a path that is clearly another CLI's program (for example `codex` pasted into the Claude Code field).
3. Not installed yet? Install it with the command shown in the card (for example `npm install -g @anthropic-ai/claude-code`), or with the CLI's own installer, then click **Check**.
4. On Windows or Linux, after installing, quit and reopen Obsidian so it picks up your current PATH.

Folders ogstack looks in, after PATH: `~/.local/bin`, `~/.claude/local` (Claude Code), `/opt/homebrew/bin`, `/usr/local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.volta/bin` and your nvm Node folders (macOS/Linux); `%USERPROFILE%\.local\bin`, `%LOCALAPPDATA%\Claude` (Claude Code) and `%APPDATA%\npm` (Windows). On Windows a native `.exe` is preferred over an npm `.cmd` shim.

## "Found, but it didn't run" or "Node not found"
Installs made with npm start through a small script that needs Node.js on the PATH. When Obsidian can't see Node, the card says the program didn't run. Click **Detect** (ogstack also adds the program's own folder to the PATH it gives the CLI), or reinstall Claude Code with its own installer, which doesn't need Node. Run `<name> --version` in a terminal to see the real error.

## You are being billed for an API key, not your plan
If an API key is set in your environment, a CLI can use it instead of your subscription login, and every message is then charged to that key. The status card shows this as a warning ("billing an API key"). The variables that matter: `ANTHROPIC_API_KEY` for Claude Code, `CODEX_API_KEY` for Codex, `GEMINI_API_KEY` or `GOOGLE_API_KEY` for Gemini CLI.

Codex is the sneaky one: with `CODEX_API_KEY` set, Codex bills that key even though `codex login status` still says "Logged in using ChatGPT", so only ogstack's card (which looks at the variable) tells you. `OPENAI_API_KEY` is ignored by Codex when ogstack runs it, so it does not change your billing. If the key is invalid you will see a 401 "Incorrect API key" error instead of a reply.

What to do:
- Leave **Use the CLI's own login only (ignore API keys in the environment)** on (it is on by default). ogstack then hides API-key variables from the CLI. If you turned it off, either turn it back on or remove `CODEX_API_KEY` from Obsidian's environment and from the CLI's extra variables.
- If the card still says API key, the key comes from the CLI's own configuration (for example an API key helper). Sign out and back in with your account in a terminal (`claude auth login` or `codex login`), and remove the key from the CLI's own settings.
- Turn the switch off only if you really want the CLI to bill an API key.

## "Ignored ogstack's tool restrictions"
ogstack tells Claude Code to use only a short list of tools (read files, search; edit only when you allowed direct edits). It then checks the tool list Claude Code reports for the run. If Claude Code offers anything beyond that list, ogstack stops it immediately and shows this error, before anything runs. Update Claude Code (`claude update`) and try again. If it still happens after updating, report it with your Claude Code version.

## Not signed in
The card says "Not signed in" (Claude Code, Codex). Open a terminal and run:
- Claude Code: `claude auth login`
- Codex: `codex login`
- Gemini CLI: run `gemini` once and choose how to sign in. Gemini CLI has no free sign-in check, so the card can only confirm that it is installed; use **Send a test message** to confirm the login. The card also checks `gemini --help` once: if your Gemini CLI supports structured output, ogstack uses it so tool steps and usage show up in the chat. Older versions keep working with plain text.

Then click **Check**. If a message fails with a sign-in error, the same steps apply.

## Usage limit reached
Subscription plans have usage windows (for example a 5-hour and a weekly limit). When you hit one, the CLI refuses further messages until the window resets, and ogstack shows the CLI's message. Long chats use more of your limit, because each turn sends the conversation again; start a new chat or use **Compact** when a chat gets long.

Two things quietly spend usage: note ranking and the test message. If your main provider is a CLI and ranking inherits it, every ranking request starts a full CLI agent. Pick an API provider (for example a cheap Gemini key) or Ollama as the ranking provider in Settings → Smart note ranking.

## Privacy limits of each CLI
ogstack's privacy gate (excluded folders and the private-note key) controls what **ogstack** sends. A CLI is a separate agent with its own file tools:
- **Claude Code:** ogstack blocks it from reading `.obsidian`, `_agent/chats`, `_agent/snapshots` and your excluded folders. The per-note private marker (frontmatter key) can't be enforced inside the CLI.
- **Codex CLI:** exclusions can't be enforced. It can read any file in your vault, and files outside it.
- **Gemini CLI:** exclusions can't be enforced. It can read any file in your vault.

The notes ogstack passes on are sent by the CLI to Anthropic, OpenAI or Google, using your account. Keep very private notes out of vaults you use with Codex or Gemini CLI.

## Letting the CLI edit files
**Let the CLI edit files directly** is off by default. When on, Claude Code (never Codex or Gemini CLI) may edit markdown files inside the folders listed under "Folders agents may write to", and never `.obsidian`, `_agent` or excluded folders. These edits bypass ogstack's approval dialog and snapshots, so ogstack can't undo them. It also needs "Allow agent file writes" on. Keep your vault under version control or backups before using it.

## Environment variables for a CLI
**Environment variables for <CLI> (advanced)** passes extra `KEY=VALUE` lines to that CLI (for example a proxy). These lines can contain secrets, so they are kept only in Obsidian's secret storage: the box is disabled until "Keep API keys out of data.json" is on, and on Obsidian versions without secret storage it stays off. With the login-only switch on, API-key names in the box are removed too.

## Update Triggers
- When the not-found hint, the status card wording or the discovery folder list changes.
- When a CLI changes its login-status command or output.

AGENT UPDATE: update docs/user/cli-troubleshooting.md when src/providers/cli/binary.ts (discovery, notFoundHint), src/providers/cli/status.ts or the CLI part of src/settings.ts changes.

## Related Docs
- docs/api/cli-providers.md — how the CLIs are started, flags and the trust boundary.
- docs/infra/environment.md — the settings keys behind these controls.
- docs/overview.md — index.
