// English catalogue: the source of truth for every translated string.
// Add a key here first; de.ts is typed against this object, so a missing
// German key is a type error. Placeholders look like {name}. See docs/ui/i18n.md.
// The first-run note lives in note-en.ts (one long markdown template) and is the `gettingStarted.note` key.

import { NOTE_EN } from "./note-en";

export const en = {
  // ── Shared ──────────────────────────────────────────────────────
  "common.cancel": "Cancel",
  "common.testing": "Testing…",
  "common.openSettings": "Open settings",

  // ── Welcome modal ───────────────────────────────────────────────
  "welcome.hotkeyNotSet": "not set — assign one in Settings → Hotkeys",
  "welcome.title": "Welcome to ogstack",
  "welcome.subtitle": "Vault-aware AI skills for Obsidian. Your linked notes become the context automatically.",
  "welcome.gettingStarted.heading": "Getting started",
  "welcome.gettingStarted.provider":
    "Open Settings → ogstack, pick a provider and paste its API key. Ollama needs no key. A CLI provider (Claude Code, Codex, Gemini) uses the program you already installed and its own sign-in: click Check there to see if it is ready.",
  "welcome.gettingStarted.bar":
    "Open any note, then run the command “ogstack: Show AI bar” (hotkey: {hotkey}; change it in Settings → Hotkeys).",
  "welcome.gettingStarted.skill": "Type / to pick a skill, or ask anything in free text.",
  "welcome.skills.heading": "Skills",
  "welcome.skills.builtin": "Built-in skills: /research, /plan, /campaign, /outline and /review.",
  "welcome.skills.palette": "In the command palette, skills appear as “ogstack: gs: <name>”. Type gs: to list them.",
  "welcome.skills.install": "Optional: install a pinned set of community gstack skills with the button below.",
  "welcome.sidebar.heading": "Chat sidebar",
  "welcome.sidebar.open": "Click the wand icon in the left ribbon to open the chat panel.",
  "welcome.sidebar.mention": "Type @ to reference a specific note and pull its content into context.",
  "welcome.sidebar.history": "Chat history is saved per note — come back anytime.",
  "welcome.custom.heading": "Custom skills",
  "welcome.custom.drop":
    "Drop a SKILL.md file into _agent/your-skill/ inside your vault (or use the flat form _agent/your-skill.md).",
  "welcome.custom.live": "It registers as a live command within 2 seconds — no restart needed.",
  "welcome.custom.import": "Or import skills from a GitHub repo via the command “ogstack: Import skill from GitHub”.",
  "welcome.installSkills": "Install gstack skills (optional)",
  "welcome.getStarted": "Get started",

  // ── Install gstack skills confirmation ──────────────────────────
  "install.title": "Install gstack skills?",
  "install.body":
    "This downloads {count} skill file(s) from {source} into {folder}/. Skills are prompts written by a third party: read them before you run them, and note that skills which opt in to agent tools can act on your vault.",
  "install.skipped.one": "{count} entry was left out (too large or over the limit).",
  "install.skipped.other": "{count} entries were left out (too large or over the limit).",
  "install.confirm": "Install",

  // ── Cloud disclosure ────────────────────────────────────────────
  "disclosure.title": "Your notes are sent to a cloud provider",
  "disclosure.cli.body":
    "To answer, ogstack passes the text of your open note, the notes it links to, and short previews used for ranking to the {label} installed on your computer. The CLI sends them to {vendor}, using the account it is signed in to. This leaves your computer, and the CLI's own terms and usage limits apply.",
  "disclosure.cli.ollama": "Ollama does not send notes to a cloud service.",
  "disclosure.cli.privacyClaude":
    "Notes in excluded folders are never sent by ogstack, and Claude Code is blocked from reading them itself. The per-note private marker can't be enforced inside the CLI.",
  "disclosure.cli.privacyCodex":
    "Notes in excluded folders are never sent by ogstack, but {label} has its own file tools: ogstack can't stop it reading any file in your vault (Codex can also read outside it).",
  "disclosure.cli.privacyOther":
    "Notes in excluded folders are never sent by ogstack, but {label} has its own file tools: ogstack can't stop it reading any file in your vault.",
  "disclosure.api.body":
    "To answer, ogstack sends the text of your open note, the notes it links to, and short previews used for ranking to {vendor}, using your own API key. This leaves your computer.",
  "disclosure.api.privacy":
    "Notes in excluded folders, or marked private in their frontmatter, are never sent. Set both under Settings → ogstack → Privacy. Ollama does not use these cloud APIs.",
  "disclosure.continue": "I understand, continue",

  // ── Sidebar first-run checklist ─────────────────────────────────
  "onboarding.region": "Getting started",
  "onboarding.title": "Get started with ogstack",
  "onboarding.progress": "{done} of {total} done",
  "onboarding.markDone": "Done",
  "onboarding.markTodo": "Not done yet",
  "onboarding.buttonLabel": "{action}: {title}",
  "onboarding.cli.title": "Install and sign in to your CLI",
  "onboarding.cli.checking": "Checking whether your CLI is installed and signed in…",
  "onboarding.cli.installed": "Installed.",
  "onboarding.cli.installedVersion": "Installed ({version}).",
  "onboarding.cli.billingApiKey": "Heads up: this CLI is billing an API key, not a subscription plan.",
  "onboarding.api.title": "Add an API key or pick a local provider",
  "onboarding.api.hint":
    "Paste a key for Claude, OpenAI, Gemini or Grok, or choose Ollama or a CLI provider, in the plugin settings.",
  "onboarding.connection.title": "Test the connection",
  "onboarding.connection.hint": "Sends a short ping to check your key, model and network.",
  "onboarding.connection.action": "Test connection",
  "onboarding.chat.title": "Start your first chat",
  "onboarding.chat.hint": "Open a note, then start a chat about it.",
  "onboarding.chat.action": "New chat",

  // ── Settings: CLI providers ─────────────────────────────────────
  "settings.cli.help.claude":
    "Uses your installed Claude Code CLI and the account it is signed in to (run `claude auth login` in a terminal first). The CLI's own terms and usage limits apply.",
  "settings.cli.help.codex":
    "Uses your installed Codex CLI and the account it is signed in to (run `codex login` in a terminal first). The CLI's own terms and usage limits apply.",
  "settings.cli.help.gemini":
    "Uses your installed Gemini CLI and the account it is signed in to (run `gemini` once in a terminal and sign in). The CLI's own terms and usage limits apply.",
  "settings.cli.desktopNote":
    "Command-line providers (Claude Code, Codex, Gemini CLI) run a program on your computer, so they only work in Obsidian Desktop. On mobile, pick an API provider (Claude, OpenAI, Gemini, Grok) or a reachable Ollama server.",
  "settings.cli.privacy.claude":
    "Excluded folders, Obsidian's settings folder and ogstack's chat and snapshot folders are blocked from the CLI's read tools; the per-note frontmatter exclusion can't be enforced inside the CLI.",
  "settings.cli.privacy.codex":
    "Private-folder exclusions can't be enforced inside {label}: it can read any file in your vault (Codex can also read outside it).",
  "settings.cli.privacy.other":
    "Private-folder exclusions can't be enforced inside {label}: it can read any file in your vault.",
  "settings.cli.keyStorage.available":
    "Using a CLI? Secret storage is recommended: environment lines you add for it can hold tokens, so they are only kept there, never in data.json.",
  "settings.cli.keyStorage.unavailable":
    "Using a CLI? Environment lines for it can only be stored in Obsidian's secret storage, which this Obsidian does not offer, so that box stays off.",
  "settings.cli.model.help": "Leave blank to use the CLI's own default model. You can type any model name the CLI accepts.",
  "settings.cli.model.placeholder": "CLI default",
  "settings.cli.test.desc":
    "Sends one short test message through your CLI (gives up after 60 seconds). It uses a little of the account the CLI is signed in to. For a free check that sends nothing, click Check in Provider health below. Also checks the note-ranking model when it is on.",

  // CLI binary path
  "settings.cli.path.name": "CLI binary path",
  "settings.cli.path.placeholder": "auto-detect",
  "settings.cli.path.help":
    "Optional. Leave blank and ogstack looks on your PATH, then in the usual install folders. Paste a full path only if the CLI lives somewhere else, or click Detect in Provider health below. One path per CLI; the path must be a single line (max 1024 characters).",
  "settings.cli.path.rejected":
    "Path rejected — it must be a single line (max 1024 characters). Leave it blank to auto-detect.",
  "settings.cli.path.otherCli":
    "That looks like a different CLI's program, not {label}. Paste the path to the {label} program, or leave it blank to auto-detect. (not saved)",

  // Provider health row and CLI status card
  "settings.health.main": "Main provider",
  "settings.health.also": "Also set up",
  "settings.health.head": "{who}. Model: {model}.",
  "settings.health.cliDefault": "the command-line tool's own default",
  "settings.health.connection": "{head} Connection: {mode}.",
  "settings.health.mobile": "{base} Not available on mobile.",
  "settings.cli.card.checking": "Checking…",
  "settings.cli.card.notChecked": "Not checked yet. Click Check: it is free and sends nothing to the model.",
  "settings.cli.card.usePath": "Use this path",
  "settings.cli.card.check": "Check",
  "settings.cli.card.detect": "Detect",
  "settings.cli.card.sendTest": "Send a test message",
  "settings.cli.card.checkFailed": "✕ The check failed. Try again.",
  "settings.cli.card.detecting": "Looking through your login shell and the usual install folders…",
  "settings.cli.card.notFoundShell":
    "✕ Not found in your login shell's folders or the usual install folders. Install {label}, or paste the full path above.",
  "settings.cli.card.notFound":
    "✕ Not found in the usual install folders. Install {label}, or paste the full path above.",
  "settings.cli.card.foundOnPath": "Found on your PATH at {path}. Nothing to set.",
  "settings.cli.card.found": "Found at {path}. Click “Use this path” to save it.",
  "settings.cli.card.detectFailed": "✕ Detect failed. Paste the full path above instead.",
  "settings.cli.card.sending":
    "Sending a test message… (up to 60 seconds; this uses a little of your CLI account's usage)",

  // CLI switches and environment box
  "settings.cli.loginOnly.name": "Use the CLI's own login only (ignore API keys in the environment)",
  "settings.cli.loginOnly.desc":
    "Recommended. If an API key is set in your environment, the CLI would charge that key instead of the account you signed in with; with this on, ogstack hides API-key variables from the CLI.",
  "settings.cli.env.name": "Environment variables for {label} (advanced)",
  "settings.cli.env.desc":
    "One KEY=VALUE per line, passed to the CLI when it runs (for example HTTPS_PROXY=http://proxy.example:3128). Kept in secret storage only, never in data.json. With the login-only switch on, names that would give the CLI an API key (such as ANTHROPIC_API_KEY) are removed from this box too.",
  "settings.cli.env.reasonNoSecret":
    "This box is off because your Obsidian does not offer secret storage, and these lines can hold secrets.",
  "settings.cli.env.reasonNotInUse":
    "This box is off until you turn on “Keep API keys out of data.json” above, because these lines can hold secrets.",
  "settings.cli.direct.name": "Let the CLI edit files directly (not protected by ogstack's write gate)",
  "settings.cli.direct.help":
    "Off by default. Only Claude Code can edit files this way, and only inside the folders listed under “Folders agents may write to”; it never edits Obsidian's settings folder, _agent or excluded folders. There is no diff approval and no snapshot, so ogstack cannot undo these edits. Needs “Allow agent file writes” on and at least one allowed folder. Codex CLI and Gemini CLI always stay read-only.",
  "settings.cli.direct.missingWrites": "turn on “Allow agent file writes”",
  "settings.cli.direct.missingFolder": "add at least one folder below",
  "settings.cli.direct.join": "{a} and {b}",
  "settings.cli.direct.inactive": "{help} ⚠ Not active yet: {missing}.",

  // Ranking provider
  "settings.rank.cliWarning":
    "Ranking would run through {label}, which starts a full agent for every ranking request: it is slow and uses your CLI account's usage. Pick an API provider (for example a cheap Gemini key) or Ollama as the ranking provider instead.",
  "settings.rank.cliPath.name": "Ranking CLI path",
  "settings.rank.cliPath.help":
    "Optional program path for ranking. Leave blank to use the path set for that CLI above, or auto-detect. The path must be a single line (max 1024 characters).",
  "settings.rank.cliPath.rejected": "Path rejected — it must be a single line (max 1024 characters). (not saved)",
  "settings.rank.cliPath.otherCli":
    "That looks like a different CLI's program, not {label}. Paste the right path or leave it blank. (not saved)",

  // ── First-run note (written to the vault once) ──────────────────
  "gettingStarted.note": NOTE_EN,
} as const;

export type MessageKey = keyof typeof en;
