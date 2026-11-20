# ogstack

Use AI skills directly in Obsidian: brainstorm ideas, build plans, do market research, write content, and more. Your linked notes become the context automatically.

Built by [Uves Arshad](https://x.com/uvesarshad) · [X](https://x.com/uvesarshad) · [LinkedIn](https://linkedin.com/in/uvesarshad)

---

## Screenshots

<p>
  <img src="public/ogstack-screenshot-1.jpg" width="33%">
  <img src="public/ogstack-screenshot-2.jpg" width="33%">
  <img src="public/ogstack-screenshot-3.jpg" width="33%">
</p>

<p>
  <img src="public/ogstack-screenshot-4.jpg" width="49%">
  <img src="public/ogstack-screenshot-5.jpg" width="49%">
</p>

---

## The story

I wanted to use gstack and other AI skills for brainstorming sessions, research, and writing directly inside Obsidian. The problem: skills only worked in the CLI or inside an IDE, not in a note-taking app where the thinking actually happens.

I posted about it to see if others felt the same way.

<p>
  <img src="public/original-tweet-x-post-by-uves-arshad-about-gstack.jpg" width="45%" alt="Original tweet">
  <img src="public/garry-tan-repost.jpg" width="45%" alt="Garry Tan repost">
</p>

So I built and shipped v1 in the next 48 hours.

---

## What is gstack

[gstack](https://github.com/garrytan/gstack) is an open-source project by [Garry Tan](https://github.com/garrytan): specialist AI skills for developer workflows, defined as simple `SKILL.md` files and run from the command line via Claude Code.

Each skill is a markdown file with a YAML frontmatter header and a system prompt. ogstack takes that same format and brings it into Obsidian. Your vault notes replace the codebase as the context source. gstack skills are **not** installed automatically; you can opt in (see [Skills](#skills)).

---

## What it does

ogstack is a chat with your vault. You talk to a model in a floating bar or in the sidebar. Every message is sent together with the note you are working on, the notes it links to (ranked by relevance), any notes you `@`-mention, and your selection. Replies stay in the chat until you choose to move them into a note.

### Two places to chat

- **Floating bar.** Run the command **ogstack: Show AI bar** (default hotkey **Ctrl/Cmd + Shift + Space**; rebind it in Settings → Hotkeys). It follows the note you have open: switch notes and it shows that note's latest chat. Drag the header to move it, drag the corner to resize; position and size are remembered (Settings → ogstack → Reset bar position undoes that). Escape closes it. The toolbar has New chat, a chat picker, Compact, Save to note, and Open in sidebar.
- **Sidebar.** Click the wand icon in the left ribbon (or the status-bar indicator). It lists your chat history: pinned chats on top, the rest grouped by note, with search, rename, pin, delete with Undo, and "Export all chats to a note". Picking a chat opens it in a tab; several chats can stay open as tabs (restored on restart) and a running reply keeps going when you switch. Chats about notes you deleted are flagged and can be cleaned up in one click. A first-run checklist (add a key, test the connection, open a chat) shows until you are set up.

Chats are plain markdown files in `_agent/chats/` inside your vault, so they sync and are searchable. A reply keeps running if you leave the chat; it is saved when it finishes.

### Talking to it

| You type | What happens |
|---|---|
| a message | Chat with the bound note's context attached |
| `/name` at the start of a line | Run a skill. Text after the name is passed to the skill, e.g. `/research focus on pricing` |
| `@` then a note name | Inserts a `[[note]]` mention. Mentioned notes are re-read fresh and included on every turn of that chat |
| `[[Some note]]` typed by hand | Same as `@` |
| Enter (or Ctrl/Cmd+Enter, see Settings → Send key) | Send. The other combination inserts a new line |

Typing `/` or `@` opens a suggestion list: arrow keys then Enter, or Tab, to pick.

**Images.** The **+** button next to the input (or paste, or drop a file on the chat) attaches up to 4 images per message, 5 MB each (PNG, JPEG, GIF or WebP) for Claude, OpenAI, Gemini, Grok and Ollama vision models. They are saved in `_agent/attachments/` in your vault. CLI providers can't receive images and say so before anything is sent.

**Rewrite selection with AI.** Select text in a note and run **ogstack: Rewrite selection with AI…** (or use the editor right-click menu), say what to change, then review a diff and accept or reject it. Accept makes a single edit, so Undo brings the old text back. API providers only; private and excluded notes are refused.

**German interface.** The interface follows Obsidian's language; German is included, and other languages fall back to English.

### See what was sent

The **context chip** under the toolbar shows what the next message will send (for example "Context: Meeting notes + 4 linked, 2 dropped, 1 mention"). Click it to see each note, which ones were truncated or left out for budget, mentions that failed (unresolved, private, too big), the selection size and the remaining budget. Refresh (↻) re-checks without calling a model. Three toggles can add notes that link to the open note (backlinks), notes sharing a tag, and notes in the same folder. A model chip shows the provider and model that will answer; "Last run" shows tokens, rounds, time and, for priced API models, an approximate cost (an estimate from a hand-kept price list, labelled as such). If the note is open in the editor, its unsaved text and your current selection are what is sent.

### Moving a reply into a note

Nothing is written into your notes by default. Under the latest reply:

- **Insert at cursor**, **Append** (end of the note) and **Copy**. They work on the chat's note even when it is not the one on screen, without switching tabs; an Undo appears when the note was written in the background.
- **Auto-insert replies** (Settings → Where replies go, off by default) appends each finished, successful reply to the chat's note for you. It skips errors, cut-off replies, clarifying questions and chats with no note.
- **Save to note** (toolbar) appends the whole conversation as a transcript.
- Skills that set `auto_insert: true` write straight into the note (see [Output modes](#output-modes)).

### When things go wrong, or you want another go

- **Retry** a failed reply, **Regenerate** the last one, **Edit** your last message and resend it (the reply after it is replaced).
- **Fork** (button on every message) starts a new chat that holds the conversation up to that message, so you can try another direction without losing the original.
- **Stop** (or Escape) cancels a running reply; text that already arrived is kept and marked as stopped. Replies that hit the output limit or lose their connection are kept and marked as incomplete.
- **Compact** summarises the older part of a long chat. A backup copy is saved first (`_agent/chats/backups/`), and nothing changes if the summary comes back empty or too short. When history would not fit the model's window, the oldest turns are left out of that request (never deleted) and you are warned.
- Clarifying questions from the model (`<ASK>`) appear as a form with text boxes or choices; your answers go back as the next message.

---

## Providers and models

Each provider keeps its own API key and model in Settings → ogstack; switching providers never sends one vendor's key to another. A blank model uses the default below. A skill can override `provider`, `model` and `max_output_tokens` for itself.

| Provider | Default model | Key | Notes |
|---|---|---|---|
| Claude | claude-sonnet-4-6 | Yes | Prompt caching; agent skills |
| OpenAI | gpt-4o | Yes | Agent skills |
| Gemini | gemini-2.0-flash | Yes | Key sent in a header, not the URL; agent skills |
| Grok (xAI) | grok-2-latest | Yes | Agent skills |
| Ollama | llama3.2 | No | Local; streams token by token; agent skills if the model supports tools |
| Claude Code CLI / Codex CLI / Gemini CLI | the CLI's own | No (the CLI's own sign-in) | Desktop only; see below |

All HTTP providers stream, with timeouts that reset on every chunk, retries with backoff on rate limits and server errors, and plain-language errors (bad key, model not found, context too long). **Settings → Test connection** pings the provider; the Provider health panel shows which model ranks your notes and an estimate of request size against the model's context window. Ollama models you have pulled can be listed with Refresh.

**CLI providers** run the `claude`, `codex` or `gemini` program you already installed, using the account it is signed in to. The CLI's own terms and usage limits apply, and whatever account it uses is what gets billed (ogstack shows tokens only, no estimate). Nothing is sent to the model when you set one up: **Settings → Provider health** has a status card per CLI with **Check** (installed? version? signed in? who is billed?) and **Detect** (finds a CLI that Obsidian can't see when started from the Dock), both free, and a separate **Send a test message**. By default ogstack starts the CLI with read-only permission flags, a trimmed environment that hides API keys so it uses its own login, no shell, and a kill on Stop or timeout. A CLI is a separate agent program, so ogstack cannot see or veto everything it does. Claude Code chats resume the CLI's own session, a badge in the model chip shows whether the signed-in account or an API key pays, and the activity of an agent CLI (tools, refused actions, retries) shows as rows under its reply. Notes you send through a CLI go to its company (Anthropic, OpenAI or Google), and you see that in the first-use notice. **Private-folder exclusions** are enforced only for Claude Code's read tools; Codex CLI and Gemini CLI can read any file in your vault (Codex also outside it). The separate switch **Let the CLI edit files directly** (off by default) lets Claude Code edit notes inside your allowed write folders without ogstack's approval dialog or snapshots. Troubleshooting: [docs/user/cli-troubleshooting.md](docs/user/cli-troubleshooting.md). Details and limits: [docs/api/cli-providers.md](docs/api/cli-providers.md).

**API keys** are stored in the plugin's `data.json` as plain text by default. If your Obsidian offers secret storage, Settings → ogstack → Provider has "Keep API keys out of data.json", which moves them there (per device). Obsidian Sync does not sync plugin data by default, but Git, Dropbox, iCloud and similar will carry `data.json`: exclude it if you share a vault.

---

## Context

For each message ogstack walks the links from your note, scores candidate notes, and fills a token budget in score order.

1. **Walk** forward links from the open note up to `max_depth` hops (3 for skills unless set, 2 for free chat; at most 5), capped at 200 notes. Optional: backlinks, tag-related and same-folder notes.
2. **Score** each note: closeness (strongest), how many notes link to it, and recency (weakest, over the "Context decay" window).
3. **Rank with a small model** (optional, on by default, skill chats only). The first 200 characters of the top 50 candidates go to a cheap model that scores relevance; notes it rates low are kept only as one-line annotations. The default ranking model depends on the provider (for example claude-haiku-4-5, gpt-4o-mini, gemini-2.0-flash-lite, grok-3-mini); Ollama and the CLIs use your main model (or the CLI's own default). If ranking fails or takes over 8 seconds, it is skipped.
4. **Fill the budget.** Your Token budget setting (or the skill's `max_tokens`) is the real budget. Notes that do not fit are truncated with a visible marker, or listed in an `<omitted-notes>` block so the model can say what it lacks. The open note is capped at 60% of what is left when there are linked notes.
5. **Frame** everything as XML-tagged blocks. Note text cannot close its own block.

Notes in **Excluded folders**, or whose frontmatter has the private key set to true (default `private: true`), are never sent: not as context, not as `@` mentions, not through agent tools. The open note is withheld too if it is excluded. The first time you use a cloud provider, ogstack shows a notice that your notes are sent to it, and nothing is sent until you accept.

---

## Skills

A skill is a markdown file with a YAML header and a system prompt. In the command palette, skills appear as `ogstack: gs: <Name>`; typing `/name` in the chat runs the same skill. Running one stores it on the chat, so follow-up messages keep using it.

**Built-in skills:** `research`, `campaign`, `plan`, `outline`, `review`.

**Your own skills:** drop a file in `_agent/` inside your vault: `_agent/my-skill/SKILL.md`, a flat `_agent/my-skill.md`, or a bundle `_agent/bundle/skill/SKILL.md`. It registers within a second or two of saving; no restart. The skill's identity is its `name:` field. A custom skill with the same name as a built-in is skipped with a notice.

```markdown
---
name: competitor-analysis
description: Summarise competitor notes into a structured comparison
max_depth: 3
max_tokens: 6000
---

You are a senior product strategist. The user's competitor notes are below.

{{VAULT_CONTEXT}}

Produce a comparison table, the key strategic gaps, and a one-paragraph recommendation.
Only use facts from the notes.
```

| Field | Default | Meaning |
|---|---|---|
| `name`, `description` | required | Command name (letters, digits, `-`, `_`, max 40) and the line shown in the list |
| `max_depth` | 3 | Link hops to walk (0 to 5) |
| `max_tokens` | Token budget setting | Budget for linked notes |
| `mode` | `oneshot` | `interactive` lets the model ask questions with `<ASK>` |
| `agent` | `false` | `true` runs the skill as a tool-using agent (below) |
| `allowed_tools` | all | Allow-list of ogstack tool names. Names like `Bash` or `Read` are not tools here and are ignored |
| `max_rounds` | 10 | Agent tool rounds (hard cap 40) |
| `provider`, `model`, `max_output_tokens` | settings | Per-skill override of the provider, model and reply length cap |
| `auto_insert`, `output` | off, `inline` | See [Output modes](#output-modes) |
| `version`, `source` | none | Free text shown in the skill manager |

`{{VAULT_CONTEXT}}` is where the notes go. If a skill omits it, the context is appended instead.

**Manage skills.** *Manage installed skills* lists every skill (nested ones included), grouped by folder, with enable/disable, delete, and duplicate or "not loaded" flags. *Import skill from GitHub* takes a file or repo URL (or local files), shows a preview with the tools the skill asks for, and asks before overwriting. *Check skills for problems* lints every skill file (bad YAML, missing name, missing `{{VAULT_CONTEXT}}`, unknown tools, name clashes).

**gstack skills (opt-in).** *Install gstack skills (optional)* (command, settings button or welcome dialog) downloads skills from one pinned commit of garrytan/gstack into `_agent/gstack/` after showing you the list. Every file is checked against its git hash and refused on mismatch; a manifest of hashes is saved. Nothing downloads on startup. For skills in that manifest, *Check for updates* in the manager shows a diff and only changes the file when you press Apply. The pinned commit changes only when the plugin is released with a new one.

### Output modes

Replies go to the chat. Only skills with `auto_insert: true` write into a note, and those follow their own `output:` field: `inline` streams at the cursor, `new-note` creates `<Active note> — <Skill>.md` in a split. Run from the command palette, an `auto_insert` skill streams into the note as it is written; run from the chat, the finished reply is inserted at the cursor. The old "Default output mode" setting is hidden; its stored value is only the fallback for those skills.

### Agent skills

A skill with `agent: true` can call vault tools in a loop until it has an answer, on Claude, OpenAI, Gemini, Grok and Ollama (Ollama only if the model supports tool calling). The Claude and Gemini CLIs run their own agent; Codex CLI cannot, so an agent skill there answers as plain chat with a notice.

Tools: `list_notes`, `read_note`, `search_vault`, `get_active_note`, `get_backlinks`, `get_outgoing_links`, `get_tags` (read), and `write_note`, `append_note` (write). Tool inputs are validated, outputs are size-capped, and excluded notes and hidden folders are never readable. The model may be steered by text inside notes (prompt injection), so every tool treats its input as untrusted.

**Writes are off by default and gated.** A write happens only when all of this holds:

1. **Allow agent file writes** is on (Settings → Agent safety).
2. The target is a markdown note inside **Folders agents may write to**. An empty list refuses every write; `/` means the whole vault.
3. The path is clean: no `..`, absolute paths, dot-folders or `_agent/`, and not an excluded note.
4. You approve it in a dialog showing the path, create/overwrite/append and a line diff. Closing it any other way refuses.
5. The note did not change while you were deciding.
6. Before an overwrite or append, the old text is saved to `_agent/snapshots/`; if that fails, nothing is written.

An optional **Agent token limit** stops a run once it has used that many tokens. Each tool call is shown in the chat as an expandable detail (input, output, round, time, snapshot path).

---

## Settings

Settings → ogstack, in order:

- **Provider:** provider, API key, model, Ollama host, CLI binary path (per CLI), login-only switch and environment box for a CLI, Test connection, key-storage switch, Provider health (with a status card for each CLI).
- **Context:** Token budget, Max output tokens, Context decay.
- **Smart note ranking:** on/off, ranking model, and optionally a different provider, key, CLI path or Ollama host for it.
- **Privacy:** Excluded folders, private-note frontmatter key.
- **Chat:** Send key, hotkey hint, Reset bar position.
- **Where replies go:** Auto-insert replies.
- **Skills:** Install gstack skills (optional).
- **Agent safety:** Allow agent file writes, Agent token limit, Folders agents may write to, and (for a CLI provider) Let the CLI edit files directly.

---

## Install

ogstack is **desktop only** for now (`isDesktopOnly` is set). It is not yet in the Obsidian community plugin directory; install with BRAT or by hand.

### Via BRAT (beta)

1. Install [BRAT](https://github.com/TfTHacker/obsidian42-brat) from Community plugins.
2. In BRAT: Add Beta Plugin, paste `https://github.com/uvesarshad/ogstack`.
3. Enable **ogstack** in Settings → Community plugins.

### Manual

1. Download `main.js`, `manifest.json` and `styles.css` from the latest [GitHub Release](../../releases).
2. Put them in `.obsidian/plugins/ogstack/` in your vault.
3. Enable the plugin in Settings → Community plugins.

Then open Settings → ogstack, pick a provider, add a key (or choose a CLI / Ollama), press Test connection, and run **Show AI bar** on a note that has links. Obsidian 1.4.4 or newer is required.

---

## Development

```bash
npm install
npm run dev          # watch mode; add VAULT_PATH=/path/to/vault to .env to copy builds into that vault
npm test             # Vitest unit tests
npm run typecheck    # tsc --noEmit
npm run build        # typecheck, then production bundle -> main.js
npm run check-version   # manifest, package, versions.json and CHANGELOG agree
npm run bump-version -- patch   # or minor | major | X.Y.Z
```

**Stack:** TypeScript, esbuild, Vitest, the Obsidian plugin API. No external LLM SDKs: providers use `fetch` and Obsidian's `requestUrl`.

To try it in a real vault, set `VAULT_PATH` in `.env` (the folder that contains `.obsidian`) and run `npm run dev`, then reload Obsidian. Without it, builds land in the repo root.

Releases use plain `X.Y.Z` tags (no `v` prefix); see [RELEASING.md](RELEASING.md). Skill and docs conventions for contributors and agents: [AGENTS.md](AGENTS.md) and [docs/overview.md](docs/overview.md).

---

## Limitations and what is not verified live

- **Claude API from Obsidian's renderer (CORS).** The browser-access header is sent, but this has not been tried with a real key. No equivalent is known for x.ai and none is sent. If a provider is blocked, there is no non-streaming fallback yet.
- **Secret storage.** The Obsidian secret-storage API is detected at runtime; its behaviour is assumed and has only been tested against a fake.
- **CLI providers.** The permission flags follow each CLI's documentation and are tested with fake processes (macOS and Windows in CI); Claude Code and Codex were also checked live, Gemini CLI and Windows were not. A CLI release that renames a flag makes it fail rather than run unrestricted.
- **Minimum Obsidian version** (1.4.4) is set by the code's needs, not tested on that version.
- **Mobile** is not supported: the plugin is desktop only, and whether API calls would work from the mobile renderer is unknown.
- **Paths.** Whether `..` or symlinks could escape the vault inside a real Obsidian is unverified; `..` is refused before any vault call.
- **Cost figures** come from a hand-kept price list and can be out of date. Ollama and CLI runs show tokens only.
- **Skills are not sandboxed.** A skill is a prompt plus a tool grant; read imported skills before running them.

## Roadmap

- [x] Skills system with a small built-in set, optional gstack install
- [x] Custom skills: drop a `SKILL.md` in `_agent/`
- [x] Providers: Claude, OpenAI, Gemini, Grok, Ollama
- [x] CLI providers: Claude Code, Codex, Gemini CLI
- [x] Agent skills with vault tools on all API providers, gated writes
- [x] Interactive skills with the `<ASK>` protocol
- [x] Import skills from GitHub or local disk
- [x] Floating bar and sidebar chat with history
- [ ] Submission to the Obsidian community plugins directory
- [ ] Plugin name finalisation
- [ ] Mobile support (iOS and Android)
- [ ] Skill marketplace / community hub
- [ ] Voice input

## Security

See [SECURITY.md](SECURITY.md) for the threat model and how to report an issue. In short: notes go only to the provider you choose (after a disclosure notice); excluded and private notes are never sent; model output is rendered with remote images and links neutralised; agent writes are off, folder-limited, approved and snapshotted; imported skill names are sanitised; CLI providers run without a shell and read-only by default.

## License

MIT

---

## Documentation

Full project documentation lives in [docs/](docs/overview.md), written for humans and AI coding agents. Start with [docs/overview.md](docs/overview.md): tech stack, architecture decisions, a map of every doc, and a glossary. AI agents should read it before changing this codebase.

---

*Built by [Uves Arshad](https://x.com/uvesarshad). Follow on [X](https://x.com/uvesarshad) for updates.*
