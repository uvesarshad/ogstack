"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  GSTACK_MAX_SKILLS: () => GSTACK_MAX_SKILLS,
  GSTACK_MAX_SKILL_BYTES: () => GSTACK_MAX_SKILL_BYTES,
  GSTACK_MAX_TOTAL_BYTES: () => GSTACK_MAX_TOTAL_BYTES,
  GSTACK_PINNED_SHA: () => GSTACK_PINNED_SHA,
  GSTACK_REPO: () => GSTACK_REPO,
  default: () => GStackPlugin,
  fetchGstackFile: () => fetchGstackFile,
  fetchGstackPlan: () => fetchGstackPlan,
  parseSkillName: () => parseSkillName,
  planGstackInstall: () => planGstackInstall,
  writeGstackSkills: () => writeGstackSkills
});
module.exports = __toCommonJS(main_exports);
var import_obsidian23 = require("obsidian");

// src/getting-started.ts
var GETTING_STARTED_NOTE = `# Welcome to ogstack \u2726

You just installed **ogstack** \u2014 a vault-aware AI skill system for Obsidian. Your linked notes become the context for every conversation. This note is a quick reference. Keep it, edit it, or delete it once you're up and running.

> **Tip:** This note is a regular markdown file. Edit it freely \u2014 it won't be recreated unless you uninstall and reinstall the plugin.

---

## 1. Add your API key (60 seconds)

Open **Settings \u2192 ogstack** and pick a provider:

| Provider | Free? | Best for |
|---|---|---|
| **Claude** (Anthropic) | Paid API | Default. Best reasoning, agent skills work here. [Get key](https://console.anthropic.com/) |
| **OpenAI** | Paid API | GPT-5, GPT-4o. [Get key](https://platform.openai.com/api-keys) |
| **Gemini** | Free tier | Generous free tier. [Get key](https://aistudio.google.com/apikey) |
| **xAI / Grok** | Paid API | Grok models. [Get key](https://console.x.ai/) |
| **Ollama** | Free, local | Privacy-first. Runs models on your machine. No key needed. |
| **Claude CLI / Codex CLI** | Subscription | Uses your existing Claude Code or Codex CLI login. No API key. |

Paste the key, pick your model (defaults are sensible), press **Test connection**, and you're done. Each provider keeps its own key and model, so switching providers never sends one vendor's key to another.

---

## 2. Start a conversation

Three ways to open ogstack:

- **Floating bar** \u2014 run the command **ogstack: Show AI bar** (default hotkey **Ctrl/Cmd + Shift + Space**; change it under **Settings \u2192 Hotkeys**). Drag the header to reposition; drag the corner to resize. Your geometry persists, and **Settings \u2192 ogstack \u2192 Reset bar position** puts it back.
- **Sidebar** \u2014 click the wand icon in the left ribbon. Full session history on one screen.
- **Per-note chat** \u2014 both surfaces auto-bind to the active note. Switch notes, the chat follows.

In the input row:

- Type a message \u2192 chat normally with vault context auto-attached
- Type \`/\` \u2192 pick a skill (research, plan, review, \u2026)
- Type \`@\` \u2192 mention a specific note to inject its content for this turn

---

## 3. Try a built-in skill

Open any note that has linked notes (\`[[Other Note]]\` references). Then in the chat:

- **\`/research\`** \u2014 synthesizes the linked notes into a structured research brief
- **\`/plan\`** \u2014 drafts a project plan from your goals
- **\`/outline\`** \u2014 builds a document outline from linked research
- **\`/campaign\`** \u2014 turns product + audience notes into a marketing campaign
- **\`/review\`** \u2014 editorial critique of the active note

The skill reads your linked notes (up to its configured depth), passes them to the model with the right system prompt, and streams the answer. Use **Insert at cursor**, **Append**, or **Copy** on any reply to bring it back into your note.

---

## 4. Add your own skills

Skills live in the \`_agent/\` folder of your vault. Three valid layouts:

\`\`\`
_agent/
\u251C\u2500\u2500 quick-note.md                       \u2190 flat (single file)
\u251C\u2500\u2500 competitor-analysis/
\u2502   \u2514\u2500\u2500 SKILL.md                        \u2190 foldered (with optional resources next to it)
\u2514\u2500\u2500 gstack-bundle/                      \u2190 bundled (a whole collection)
    \u251C\u2500\u2500 research/SKILL.md
    \u251C\u2500\u2500 plan/SKILL.md
    \u2514\u2500\u2500 ship/SKILL.md
\`\`\`

Every \`SKILL.md\` starts with frontmatter:

\`\`\`markdown
---
name: my-skill
description: One-line summary that shows in the / picker
mode: oneshot          # or "interactive" \u2014 interactive skills can ask questions via <ASK>
output: inline         # or "new-note"
max_depth: 3
max_tokens: 6000
---

Your system prompt goes here.

The placeholder \`{{VAULT_CONTEXT}}\` gets replaced with the linked-note context.
\`\`\`

Save the file and it appears as \`/my-skill\` within 2 seconds \u2014 no restart. In the command palette your skills show up as **ogstack: gs: My Skill** (type \`gs:\` to list them).

### Import skills

**Command Palette \u2192 "ogstack: Import skill from GitHub"** opens the import modal. You can:

- Paste a GitHub **repo URL** (e.g. \`https://github.com/owner/skills\`) \u2192 scans the repo, lets you pick which skills to install
- Paste a **single file URL** (e.g. \`\u2026/blob/main/skill.md\`) \u2192 imports that one skill
- Click **Import local files** \u2192 file picker for SKILL.md files already on disk

### Optional: community gstack skills

Nothing is downloaded automatically. If you want the community gstack skill set, run **ogstack: Install gstack skills (optional)** (or use the button in the welcome dialog or in Settings \u2192 ogstack). You see the full list of files and the exact GitHub commit they come from before anything is written to \`_agent/gstack/\`.

---

## 5. Interactive questions

When a skill needs clarification, it asks via the \`<ASK>\` protocol \u2014 the question renders as a real form widget instead of inline prose:

- Plain question \u2192 textarea
- Multiple-choice \u2192 radio buttons
- Multi-select \u2192 checkboxes
- Always has an **Other** row that reveals a free-text input

Press **Enter** to submit (Shift+Enter for newlines).

---

## 6. Long conversations

When a chat gets long, ogstack will offer to **Compact** it. The last two turns stay verbatim; everything before is summarized into a leading bullet-list message. Agent tool calls survive compaction so the agent doesn't re-explore notes it already read.

Click **Save to note** in the toolbar to dump the entire transcript into the bound note before compacting if you want to preserve the full record.

---

## Where things live

- \`_agent/\` \u2014 your custom skills
- \`_agent/chats/\` \u2014 saved chat sessions (one file per session)
- \`.obsidian/plugins/ogstack/data.json\` \u2014 your settings (and API keys, unless your Obsidian version keeps them in its secret storage)

> **Privacy note:** with a cloud provider (Claude, OpenAI, Gemini, Grok) the text of your open note and its linked notes is sent to that provider. List folders to keep out under **Settings \u2192 ogstack \u2192 Privacy**, or add \`private: true\` to a note's frontmatter. On Obsidian versions without secret storage, API keys are stored in plaintext at \`.obsidian/plugins/ogstack/data.json\`; third-party sync (Git, Dropbox, iCloud) WILL carry that file \u2014 exclude it if you sync your vault to a public location.

---

## Going further

- **GitHub**: [ogstack repo](https://github.com/uvesarshad/ostack) \u2014 issues, PRs, discussion
- **Sponsor**: [GitHub Sponsors](https://github.com/sponsors/uvesarshad) \u2014 if this saves you time, consider supporting development
- **Built by** [Uves Arshad](https://x.com/uvesarshad)

Inspired by [gstack](https://github.com/garrytan/gstack) by [Garry Tan](https://x.com/garrytan).

---

*You can delete this note when you no longer need it.*
`;

// src/bar-chat.ts
var import_obsidian12 = require("obsidian");

// src/chat-store.ts
var import_obsidian = require("obsidian");

// src/yaml-mini.ts
function parseYamlFrontmatter(input) {
  var _a, _b;
  const out = {};
  const lines = input.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmedFull = stripTrailingComment(rawLine).trim();
    if (trimmedFull === "") {
      i++;
      continue;
    }
    if (/^\s/.test(rawLine)) {
      i++;
      continue;
    }
    const colonIdx = findKeyColon(trimmedFull);
    if (colonIdx <= 0)
      return null;
    const key = trimmedFull.slice(0, colonIdx).trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(key))
      return null;
    if (Object.prototype.hasOwnProperty.call(out, key))
      return null;
    const rawValue = trimmedFull.slice(colonIdx + 1).trim();
    const header = parseBlockHeader(rawValue);
    if (header) {
      const folded = header.folded;
      i++;
      const collected = [];
      let baseIndent = header.indent > 0 ? header.indent : -1;
      while (i < lines.length) {
        const ln = lines[i];
        if (ln.trim() === "") {
          collected.push("");
          i++;
          continue;
        }
        const indent = (_b = (_a = ln.match(/^(\s*)/)) == null ? void 0 : _a[1].length) != null ? _b : 0;
        if (indent === 0)
          break;
        if (baseIndent === -1)
          baseIndent = indent;
        if (indent < baseIndent)
          break;
        collected.push(ln.slice(baseIndent));
        i++;
      }
      let trailing = 0;
      while (collected.length && collected[collected.length - 1] === "") {
        collected.pop();
        trailing++;
      }
      let text = folded ? collected.join(" ").replace(/\s+/g, " ").trim() : collected.join("\n");
      if (header.chomp === "keep" && collected.length > 0)
        text += "\n".repeat(trailing + 1);
      out[key] = text;
      continue;
    }
    if (rawValue.startsWith("[") && !flowClosed(rawValue)) {
      let acc = rawValue;
      i++;
      let closed = false;
      while (i < lines.length) {
        const piece = stripTrailingComment(lines[i]).trim();
        i++;
        if (piece === "")
          continue;
        acc += " " + piece;
        if (flowClosed(acc)) {
          closed = true;
          break;
        }
      }
      if (!closed)
        return null;
      out[key] = normalizeFlowList(acc);
      continue;
    }
    if (rawValue === "") {
      i++;
      const items = [];
      let consumed = false;
      while (i < lines.length) {
        const ln = lines[i];
        if (ln.trim() === "") {
          i++;
          continue;
        }
        if (!/^\s/.test(ln))
          break;
        const m = stripTrailingComment(ln).trim().match(/^-\s*(.*)$/);
        if (m) {
          let v = m[1].trim();
          if (v.startsWith('"') && v.endsWith('"') || v.startsWith("'") && v.endsWith("'")) {
            v = v.slice(1, -1);
          }
          items.push(v);
          consumed = true;
          i++;
          continue;
        }
        i++;
      }
      out[key] = consumed ? `[${items.join(", ")}]` : "";
      continue;
    }
    const parsed = parseScalar(rawValue);
    if (parsed === null)
      return null;
    out[key] = parsed;
    i++;
  }
  return out;
}
function stripTrailingComment(line) {
  let inSingle = false;
  let inDouble = false;
  let escape = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (c === "\\" && inDouble) {
      escape = true;
      continue;
    }
    if (c === "'" && !inDouble)
      inSingle = !inSingle;
    else if (c === '"' && !inSingle)
      inDouble = !inDouble;
    else if (c === "#" && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(line[i - 1]))
        return line.slice(0, i);
    }
  }
  return line;
}
function findKeyColon(line) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== ":")
      continue;
    if (i + 1 === line.length)
      return i;
    const next = line[i + 1];
    if (next === " " || next === "	")
      return i;
  }
  return -1;
}
function parseScalar(s) {
  if (s === "")
    return "";
  const c = s[0];
  if (c === '"' || c === "'")
    return parseQuoted(s, c);
  return s;
}
function parseQuoted(s, quote) {
  if (s.length < 2 || s[s.length - 1] !== quote)
    return null;
  const body = s.slice(1, -1);
  if (quote === "'") {
    return body.replace(/''/g, "'");
  }
  let out = "";
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "\\" && i + 1 < body.length) {
      const next = body[i + 1];
      if (next === "n")
        out += "\n";
      else if (next === "t")
        out += "	";
      else if (next === "r")
        out += "\r";
      else
        out += next;
      i += 2;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}
function parseBlockHeader(raw) {
  var _a, _b;
  const m = raw.match(/^([|>])(?:([+-])(\d?)|(\d)([+-]?))?$/);
  if (!m)
    return null;
  const chompCh = (_b = (_a = m[2]) != null ? _a : m[5]) != null ? _b : "";
  const digit = m[3] || m[4] || "";
  return {
    folded: m[1] === ">",
    chomp: chompCh === "+" ? "keep" : chompCh === "-" ? "strip" : "clip",
    indent: digit ? parseInt(digit, 10) : 0
  };
}
function flowClosed(text) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && inDouble) {
      i++;
      continue;
    }
    if (c === "'" && !inDouble)
      inSingle = !inSingle;
    else if (c === '"' && !inSingle)
      inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (c === "[")
        depth++;
      else if (c === "]") {
        depth--;
        if (depth === 0)
          return true;
      }
    }
  }
  return false;
}
function normalizeFlowList(text) {
  return text.replace(/\s+/g, " ").replace(/\[\s+/g, "[").replace(/,\s*\]/g, "]").replace(/\s+\]/g, "]").trim();
}

// src/chat-store.ts
var MESSAGE_STATUSES = ["ok", "error", "partial", "stopped"];
var CHATS_FOLDER = "_agent/chats";
var BACKUPS_FOLDER = `${CHATS_FOLDER}/backups`;
var MAX_STORED_TOOL_OUTPUT = 2e3;
var TRASH_TTL_MS = 3e4;
var SCRATCH_NOTE_PATH = "__ogstack_scratch__";
var MSG_DELIM_RX = /<!--\s*ogstack:msg\s+role=(user|assistant)\s+time=(\d+)\s*-->\r?\n?/g;
var META_BLOCK_RX = /^<!--\s*ogstack:meta\s+(\{[^\r\n]*\})\s*-->\r?\n?/;
var TOOLS_BLOCK_RX = /^<!--\s*ogstack:tools\r?\n([\s\S]*?)\r?\n-->\r?\n?/;
var FM_RX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
var ChatStore = class {
  constructor(plugin) {
    this.plugin = plugin;
    this.sessions = [];
    this.sessionPaths = /* @__PURE__ */ new Map();
    // sessionId -> file path
    this.listeners = /* @__PURE__ */ new Set();
    // Per-session write queues (A19): writes to one session never overlap.
    this.queues = /* @__PURE__ */ new Map();
    this.pendingWrites = /* @__PURE__ */ new Map();
    // What we last wrote or read for each file; used to spot outside changes.
    this.known = /* @__PURE__ */ new Map();
    // Extra files carrying the same session id (sync conflict copies), per id.
    this.duplicatePaths = /* @__PURE__ */ new Map();
    this.trash = /* @__PURE__ */ new Map();
  }
  async load() {
    await this.migrateFromDataJsonIfNeeded();
    await this.ensureChatsFolder();
    await this.scanFolder();
  }
  onChange(fn) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  notify() {
    for (const l of this.listeners) {
      try {
        l();
      } catch (e) {
      }
    }
  }
  getSessions() {
    return [...this.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  }
  getSessionsForNote(notePath) {
    return this.sessions.filter((s) => s.notePath === notePath).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  getSession(id) {
    return this.sessions.find((s) => s.id === id);
  }
  async createSession(notePath, noteTitle2) {
    const session = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      notePath,
      noteTitle: noteTitle2,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: []
    };
    this.sessions.push(session);
    const path = this.buildFilePath(session);
    this.sessionPaths.set(session.id, path);
    await this.writeSessionFile(session, { path });
    this.notify();
    return session;
  }
  // Lazy flow (A57): UIs show an empty state without a session and call this when
  // the first message is about to be sent. Returns the existing session when
  // `existingId` still resolves, otherwise creates one. Nothing is written until then.
  async getOrCreateSessionForFirstMessage(notePath, noteTitle2, existingId) {
    if (existingId) {
      const found = this.getSession(existingId);
      if (found)
        return found;
    }
    return this.createSession(notePath, noteTitle2);
  }
  // Scratch chats (no note) are unlimited; each call starts a fresh one.
  async createScratchSession(noteTitle2 = "Scratch") {
    return this.createSession(SCRATCH_NOTE_PATH, noteTitle2);
  }
  // Removes sessions with no messages (leftovers from the old eager flow).
  // Never called automatically. `exceptId` keeps the one currently on screen.
  async deleteEmptySessions(exceptId) {
    const empties = this.sessions.filter((s) => s.messages.length === 0 && s.id !== exceptId);
    for (const s of empties)
      await this.deleteSession(s.id);
    return empties.length;
  }
  async addMessage(sessionId, role, content, toolCalls, extra) {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session)
      throw new Error(`Session ${sessionId} not found`);
    const msg = {
      role,
      content,
      timestamp: Date.now(),
      ...toolCalls && toolCalls.length > 0 ? { toolCalls } : {},
      ...(extra == null ? void 0 : extra.status) && extra.status !== "ok" ? { status: extra.status } : {},
      ...(extra == null ? void 0 : extra.errorText) ? { errorText: extra.errorText } : {}
    };
    session.messages.push(msg);
    session.updatedAt = Date.now();
    await this.writeSessionFile(session);
    this.notify();
    return msg;
  }
  async updateLastAssistantMessage(sessionId, content) {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session)
      return;
    const last = session.messages[session.messages.length - 1];
    if ((last == null ? void 0 : last.role) === "assistant") {
      last.content = content;
      session.updatedAt = Date.now();
      await this.writeSessionFile(session);
      this.notify();
    }
  }
  // Messages to send back to the provider on the next turn: drops failed turns
  // and empty assistant placeholders so they don't poison the history.
  getMessagesForReplay(session) {
    return getMessagesForReplay(session);
  }
  // Stick (or unstick) an agent skill on a session. Once stuck, free-text
  // follow-ups continue the agent loop with this skill until cleared or a new
  // skill is run.
  async setAgentSkill(sessionId, skillName) {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session)
      return;
    if (session.agentSkillName === skillName)
      return;
    if (skillName)
      session.agentSkillName = skillName;
    else
      delete session.agentSkillName;
    session.updatedAt = Date.now();
    await this.writeSessionFile(session);
    this.notify();
  }
  async replaceSessionMessages(sessionId, messages) {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session)
      return;
    session.messages = messages;
    session.updatedAt = Date.now();
    await this.writeSessionFile(session, { replace: true });
    this.notify();
  }
  // Copy a session's file to _agent/chats/backups/<file>.<timestamp>.bak.md before a
  // destructive rewrite (compaction). Returns the backup path, or null when the
  // backup could not be made — callers must then refuse to proceed.
  async backupSession(id) {
    var _a;
    const session = this.getSession(id);
    const path = this.sessionPaths.get(id);
    if (!session || !path)
      return null;
    try {
      await ((_a = this.queues.get(id)) == null ? void 0 : _a.catch(() => void 0));
      const adapter = this.plugin.app.vault.adapter;
      let content;
      try {
        content = await adapter.exists(path) ? await adapter.read(path) : serializeChat(session);
      } catch (e) {
        content = serializeChat(session);
      }
      return await this.writeBackupFile(path, content, "bak");
    } catch (err2) {
      console.warn(`ogstack: could not back up chat ${id}`, err2);
      return null;
    }
  }
  async deleteSession(id) {
    const path = this.sessionPaths.get(id);
    this.sessions = this.sessions.filter((s) => s.id !== id);
    this.sessionPaths.delete(id);
    if (path) {
      this.known.delete(path);
      try {
        const adapter = this.plugin.app.vault.adapter;
        if (await adapter.exists(path))
          await adapter.remove(path);
      } catch (err2) {
        console.warn(`ogstack: could not delete chat file ${path}`, err2);
      }
    }
    this.notify();
  }
  // ── Chat management (A45) ───────────────────────────────────────
  // Rename a chat. An empty or blank title clears it (display falls back to the
  // auto title). Does not change updatedAt, so the list order stays put.
  async setTitle(id, title2) {
    const session = this.getSession(id);
    if (!session)
      return;
    const t = title2.trim();
    if (t)
      session.title = t;
    else
      delete session.title;
    await this.writeSessionFile(session);
    this.notify();
  }
  // Title to show in lists: explicit title, else derived from the first user
  // message, else the note title. Derived titles are never persisted.
  getDisplayTitle(session) {
    return displayTitleOf(session);
  }
  // Flips the pin flag and returns the new state (undefined when no such chat).
  async togglePin(id) {
    const session = this.getSession(id);
    if (!session)
      return void 0;
    if (session.pinned)
      delete session.pinned;
    else
      session.pinned = true;
    await this.writeSessionFile(session);
    this.notify();
    return !!session.pinned;
  }
  // Case-insensitive search over titles and message text. Every whitespace
  // separated term must match somewhere. Empty query returns every chat.
  searchSessions(query) {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const all = this.getSessions();
    if (terms.length === 0)
      return all;
    return all.filter((s) => {
      var _a;
      const hay = [(_a = s.title) != null ? _a : "", displayTitleOf(s), s.noteTitle, ...s.messages.map((m) => m.content)].join("\n").toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }
  // Short plain-text preview of the latest message, tags and markdown stripped.
  previewOf(session, maxLen = 100) {
    return previewOf(session, maxLen);
  }
  // Soft delete: removes the chat (file included) but keeps an in-memory snapshot
  // for TRASH_TTL_MS so a UI "undo" toast can bring it back. Returns the token.
  async trashSession(id) {
    var _a, _b;
    const session = this.getSession(id);
    if (!session)
      return null;
    this.purgeTrash();
    const path = (_a = this.sessionPaths.get(id)) != null ? _a : this.buildFilePath(session);
    await ((_b = this.queues.get(id)) == null ? void 0 : _b.catch(() => void 0));
    const token = `trash-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.trash.set(token, { session, path, expires: Date.now() + TRASH_TTL_MS });
    await this.deleteSession(id);
    return token;
  }
  async restoreSession(token) {
    this.purgeTrash();
    const entry2 = this.trash.get(token);
    if (!entry2)
      return null;
    this.trash.delete(token);
    const { session, path } = entry2;
    const existing = this.getSession(session.id);
    if (existing)
      return existing;
    this.sessions.push(session);
    this.sessionPaths.set(session.id, path);
    await this.writeSessionFile(session, { path, replace: true });
    this.notify();
    return session;
  }
  purgeTrash() {
    const now = Date.now();
    for (const [t, e] of this.trash)
      if (e.expires <= now)
        this.trash.delete(t);
  }
  // One markdown document containing every chat, newest first.
  exportAll() {
    var _a;
    const out = ["# ogstack chat export", ""];
    for (const s of this.getSessions()) {
      out.push(`## ${displayTitleOf(s).replace(/\n+/g, " ")}`);
      out.push(
        `- note: ${s.notePath === SCRATCH_NOTE_PATH ? "(none)" : s.notePath}`,
        `- created: ${new Date(s.createdAt).toISOString()}`,
        `- updated: ${new Date(s.updatedAt).toISOString()}`,
        ""
      );
      for (const m of s.messages) {
        out.push(`**${m.role}** (${new Date(m.timestamp).toISOString()})`, "", m.content, "");
        if ((_a = m.toolCalls) == null ? void 0 : _a.length)
          out.push(`_tools: ${m.toolCalls.map((t) => t.name).join(", ")}_`, "");
      }
    }
    return out.join("\n");
  }
  // ── Note rename / delete (A18) ──────────────────────────────────
  // Follow a renamed note: sessions attached to oldPath (or bound to it, or
  // mentioning it) move to newPath; matching sessions also adopt newTitle.
  // Also handles a renamed folder (paths under oldPath/ get the new prefix).
  // Returns the number of sessions changed.
  async handleNoteRename(oldPath, newPath, newTitle) {
    var _a;
    const remap = (p) => {
      if (!p)
        return p;
      if (p === oldPath)
        return newPath;
      if (p.startsWith(oldPath + "/"))
        return newPath + p.slice(oldPath.length);
      return p;
    };
    const changed = [];
    for (const s of this.sessions) {
      let dirty = false;
      if (s.notePath !== SCRATCH_NOTE_PATH) {
        const np = remap(s.notePath);
        if (np !== s.notePath) {
          s.noteTitle = s.notePath === oldPath ? newTitle : basename(np);
          s.notePath = np;
          delete s.orphaned;
          dirty = true;
        }
      }
      const bp = remap(s.boundNotePath);
      if (bp !== s.boundNotePath) {
        s.boundNotePath = bp;
        dirty = true;
      }
      if ((_a = s.mentionedPaths) == null ? void 0 : _a.some((p) => remap(p) !== p)) {
        s.mentionedPaths = s.mentionedPaths.map((p) => remap(p));
        dirty = true;
      }
      if (dirty)
        changed.push(s);
    }
    for (const s of changed)
      await this.writeSessionFile(s);
    if (changed.length > 0)
      this.notify();
    return changed.length;
  }
  // A note (or folder) was deleted: flag its chats as orphaned. Never deletes.
  async handleNoteDelete(path) {
    const changed = this.sessions.filter(
      (s) => s.notePath !== SCRATCH_NOTE_PATH && !s.orphaned && (s.notePath === path || s.notePath.startsWith(path + "/"))
    );
    for (const s of changed) {
      s.orphaned = true;
      await this.writeSessionFile(s);
    }
    if (changed.length > 0)
      this.notify();
    return changed.length;
  }
  // A note appeared at a path (e.g. restored from trash): its chats are no longer orphans.
  async handleNoteCreate(path) {
    const changed = this.sessions.filter((s) => s.orphaned && s.notePath === path);
    for (const s of changed) {
      delete s.orphaned;
      await this.writeSessionFile(s);
    }
    if (changed.length > 0)
      this.notify();
    return changed.length;
  }
  getOrphanedSessions() {
    return this.getSessions().filter((s) => s.orphaned);
  }
  // Explicit cleanup, only ever called from a user action. Returns how many were removed.
  async deleteOrphans() {
    const orphans = this.getOrphanedSessions();
    for (const s of orphans)
      await this.deleteSession(s.id);
    return orphans.length;
  }
  // ── Outside changes (A19) ───────────────────────────────────────
  // True when a vault path is a chat file this store owns (backups excluded).
  isChatFilePath(path) {
    return path.startsWith(CHATS_FOLDER + "/") && !path.startsWith(BACKUPS_FOLDER + "/") && !path.slice(CHATS_FOLDER.length + 1).includes("/") && path.endsWith(".md");
  }
  // Vault event entry point. With a path: re-read that one file; without: rescan
  // the whole folder. Echoes of our own writes are recognised and ignored.
  async reloadFromDisk(path) {
    var _a, _b;
    try {
      if (path === void 0) {
        await this.scanFolder();
        this.notify();
        return;
      }
      if (!this.isChatFilePath(path))
        return;
      const adapter = this.plugin.app.vault.adapter;
      if (!await adapter.exists(path)) {
        await this.reloadFromDisk();
        return;
      }
      const content = await adapter.read(path);
      if (((_a = this.known.get(path)) == null ? void 0 : _a.content) === content)
        return;
      const parsed = parseChatFile(content);
      if (!parsed)
        return;
      const existing = this.getSession(parsed.id);
      if (existing && this.sessionPaths.get(parsed.id) === path && !this.duplicatePaths.has(parsed.id)) {
        await this.rememberFile(path, content);
        if (((_b = this.pendingWrites.get(parsed.id)) != null ? _b : 0) > 0) {
          adoptSession(existing, mergeSessions(existing, parsed));
        } else {
          adoptSession(existing, parsed);
        }
        this.notify();
        return;
      }
      await this.scanFolder();
      this.notify();
    } catch (err2) {
      console.warn(`ogstack: could not reload chat file ${path != null ? path : "(folder)"}`, err2);
    }
  }
  // ── File I/O ────────────────────────────────────────────────────
  async ensureChatsFolder() {
    const adapter = this.plugin.app.vault.adapter;
    if (!await adapter.exists("_agent")) {
      try {
        await adapter.mkdir("_agent");
      } catch (e) {
      }
    }
    if (!await adapter.exists(CHATS_FOLDER)) {
      try {
        await adapter.mkdir(CHATS_FOLDER);
      } catch (e) {
      }
    }
  }
  // Reads every chat file, resolves duplicate ids deterministically, and
  // reconciles the in-memory cache. Sessions with writes in flight are merged,
  // not replaced, so a rescan can never drop unsaved local turns.
  async scanFolder() {
    var _a, _b, _c;
    const adapter = this.plugin.app.vault.adapter;
    if (!await adapter.exists(CHATS_FOLDER))
      return;
    const listing = await adapter.list(CHATS_FOLDER);
    const mdFiles = listing.files.filter((f) => this.isChatFilePath(f)).sort();
    const results = await Promise.allSettled(
      mdFiles.map(async (filePath) => ({ filePath, content: await adapter.read(filePath) }))
    );
    const byId = /* @__PURE__ */ new Map();
    for (const r of results) {
      if (r.status === "rejected") {
        console.warn("ogstack: could not read a chat file during scan", r.reason);
        continue;
      }
      const { filePath, content } = r.value;
      try {
        const session = parseChatFile(content);
        if (!session)
          continue;
        const list = (_a = byId.get(session.id)) != null ? _a : [];
        list.push({ filePath, content, session });
        byId.set(session.id, list);
      } catch (err2) {
        console.warn(`ogstack: could not parse chat file ${filePath}`, err2);
      }
    }
    const loaded = [];
    this.duplicatePaths.clear();
    for (const [id, entries] of byId) {
      entries.sort(
        (a, b) => b.session.updatedAt - a.session.updatedAt || b.session.messages.length - a.session.messages.length || (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0)
      );
      const winner = entries[0];
      let resolved = winner.session;
      for (const loser of entries.slice(1))
        resolved = mergeSessions(resolved, loser.session);
      if (entries.length > 1)
        this.duplicatePaths.set(id, entries.slice(1).map((e) => e.filePath));
      const existing = this.getSession(id);
      const pending = ((_b = this.pendingWrites.get(id)) != null ? _b : 0) > 0;
      if (existing) {
        adoptSession(existing, pending ? mergeSessions(existing, resolved) : resolved);
        loaded.push(existing);
      } else {
        loaded.push(resolved);
      }
      this.sessionPaths.set(id, winner.filePath);
      await this.rememberFile(winner.filePath, winner.content);
    }
    for (const s of this.sessions) {
      if (!byId.has(s.id) && ((_c = this.pendingWrites.get(s.id)) != null ? _c : 0) > 0)
        loaded.push(s);
    }
    for (const id of [...this.sessionPaths.keys()]) {
      if (!loaded.some((s) => s.id === id)) {
        const p = this.sessionPaths.get(id);
        this.sessionPaths.delete(id);
        if (p)
          this.known.delete(p);
      }
    }
    this.sessions = loaded;
  }
  buildFilePath(session) {
    const slug = session.notePath === SCRATCH_NOTE_PATH || !session.notePath ? "_scratch" : slugify(session.noteTitle || basename(session.notePath));
    return `${CHATS_FOLDER}/${slug}__${session.id}.md`;
  }
  async statMtime(path) {
    const adapter = this.plugin.app.vault.adapter;
    if (typeof adapter.stat !== "function")
      return void 0;
    try {
      const st = await adapter.stat(path);
      return st ? st.mtime : null;
    } catch (e) {
      return void 0;
    }
  }
  async rememberFile(path, content) {
    const mtime = await this.statMtime(path);
    this.known.set(path, { content, ...typeof mtime === "number" ? { mtime } : {} });
  }
  // Returns the on-disk content when it changed since we last wrote/read it
  // (mtime fast path, content comparison as the authority), else null.
  async externalChange(path) {
    const adapter = this.plugin.app.vault.adapter;
    const known = this.known.get(path);
    const mtime = await this.statMtime(path);
    if (mtime === null)
      return null;
    if (known && typeof mtime === "number" && known.mtime === mtime)
      return null;
    if (!await adapter.exists(path))
      return null;
    const disk = await adapter.read(path);
    if (known && disk === known.content) {
      if (typeof mtime === "number")
        this.known.set(path, { content: disk, mtime });
      return null;
    }
    return disk;
  }
  // Queue a write for this session. Serialization happens when the write runs,
  // so queued writes always persist the newest in-memory state.
  writeSessionFile(session, opts = {}) {
    var _a, _b;
    const id = session.id;
    const prev = (_a = this.queues.get(id)) != null ? _a : Promise.resolve();
    this.pendingWrites.set(id, ((_b = this.pendingWrites.get(id)) != null ? _b : 0) + 1);
    const run = prev.catch(() => void 0).then(() => this.doWrite(session, opts));
    this.queues.set(id, run);
    const done = () => {
      var _a2;
      const n = ((_a2 = this.pendingWrites.get(id)) != null ? _a2 : 1) - 1;
      if (n <= 0)
        this.pendingWrites.delete(id);
      else
        this.pendingWrites.set(id, n);
      if (this.queues.get(id) === run)
        this.queues.delete(id);
    };
    run.then(done, done);
    return run;
  }
  async doWrite(session, opts) {
    var _a, _b;
    const adapter = this.plugin.app.vault.adapter;
    const path = (_b = (_a = opts.path) != null ? _a : this.sessionPaths.get(session.id)) != null ? _b : this.buildFilePath(session);
    this.sessionPaths.set(session.id, path);
    await this.ensureChatsFolder();
    let merged = false;
    const disk = await this.externalChange(path);
    if (disk !== null) {
      const remote = parseChatFile(disk);
      if (opts.replace || !remote || remote.id !== session.id) {
        try {
          await this.writeBackupFile(path, disk, "conflict");
        } catch (err2) {
          console.warn(`ogstack: could not save conflict copy of ${path}`, err2);
        }
      } else {
        adoptSession(session, mergeSessions(session, remote));
        merged = true;
      }
    }
    const content = serializeChat(session);
    await adapter.write(path, content);
    await this.rememberFile(path, content);
    if (merged)
      this.notify();
  }
  async writeBackupFile(sourcePath, content, kind) {
    var _a;
    const adapter = this.plugin.app.vault.adapter;
    await this.ensureChatsFolder();
    if (!await adapter.exists(BACKUPS_FOLDER)) {
      try {
        await adapter.mkdir(BACKUPS_FOLDER);
      } catch (e) {
      }
    }
    const file = ((_a = sourcePath.split("/").pop()) != null ? _a : sourcePath).replace(/\.md$/, "");
    const stamp = Date.now();
    let dest = `${BACKUPS_FOLDER}/${file}.${stamp}.${kind}.md`;
    for (let n = 1; await adapter.exists(dest); n++) {
      dest = `${BACKUPS_FOLDER}/${file}.${stamp}-${n}.${kind}.md`;
    }
    await adapter.write(dest, content);
    if (kind === "bak" && await adapter.read(dest) !== content) {
      throw new Error("backup verification failed");
    }
    return dest;
  }
  // ── Migration ──────────────────────────────────────────────────
  async migrateFromDataJsonIfNeeded() {
    const data = await this.plugin.loadData();
    const old = data == null ? void 0 : data.chatSessions;
    if (!old || !Array.isArray(old) || old.length === 0)
      return;
    await this.ensureChatsFolder();
    const adapter = this.plugin.app.vault.adapter;
    let migrated = 0;
    for (const session of old) {
      if (!(session == null ? void 0 : session.id))
        continue;
      const path = `${CHATS_FOLDER}/${session.notePath === SCRATCH_NOTE_PATH || !session.notePath ? "_scratch" : slugify(session.noteTitle || basename(session.notePath))}__${session.id}.md`;
      try {
        if (await adapter.exists(path))
          continue;
        await adapter.write(path, serializeChat(session));
        migrated++;
      } catch (err2) {
        console.warn(`ogstack: failed migrating session ${session.id}`, err2);
      }
    }
    const rest = { ...data != null ? data : {} };
    delete rest.chatSessions;
    await this.plugin.saveData(rest);
    if (migrated > 0) {
      console.log(`ogstack: migrated ${migrated} chat session(s) to ${CHATS_FOLDER}/`);
    }
  }
};
function registerChatStoreEvents(plugin) {
  const vault = plugin.app.vault;
  const store = () => plugin.chatStore;
  const inBackups = (p) => p.startsWith(BACKUPS_FOLDER + "/");
  const isChatsArea = (p) => p.startsWith(CHATS_FOLDER + "/") || p === CHATS_FOLDER;
  const isNote = (f) => f instanceof import_obsidian.TFile && f.extension === "md";
  const guard = (p) => {
    p.catch((e) => console.warn("ogstack: chat store event failed", e));
  };
  plugin.registerEvent(vault.on("create", (file) => {
    if (isChatsArea(file.path)) {
      if (store().isChatFilePath(file.path))
        guard(store().reloadFromDisk(file.path));
    } else if (isNote(file)) {
      guard(store().handleNoteCreate(file.path));
    }
  }));
  plugin.registerEvent(vault.on("modify", (file) => {
    if (store().isChatFilePath(file.path))
      guard(store().reloadFromDisk(file.path));
  }));
  plugin.registerEvent(vault.on("delete", (file) => {
    if (isChatsArea(file.path)) {
      if (!inBackups(file.path))
        guard(store().reloadFromDisk());
    } else if (isNote(file) || file instanceof import_obsidian.TFolder) {
      guard(store().handleNoteDelete(file.path));
    }
  }));
  plugin.registerEvent(vault.on("rename", (file, oldPath) => {
    if (isChatsArea(file.path) || isChatsArea(oldPath)) {
      if (!(inBackups(file.path) && inBackups(oldPath)))
        guard(store().reloadFromDisk());
    } else if (isNote(file)) {
      guard(store().handleNoteRename(oldPath, file.path, file.basename));
    } else if (file instanceof import_obsidian.TFolder) {
      guard(store().handleNoteRename(oldPath, file.path, file.name));
    }
  }));
}
function messageKeys(msgs) {
  const seen = /* @__PURE__ */ new Map();
  return msgs.map((m) => {
    var _a;
    const base = `${m.role}:${m.timestamp}`;
    const n = (_a = seen.get(base)) != null ? _a : 0;
    seen.set(base, n + 1);
    return `${base}#${n}`;
  });
}
function mergeSessions(local, remote) {
  const have = new Set(messageKeys(local.messages));
  const extra = [];
  messageKeys(remote.messages).forEach((k, i) => {
    if (!have.has(k))
      extra.push(remote.messages[i]);
  });
  const messages = [...local.messages, ...extra].map((m, i) => ({ m, i })).sort((a, b) => a.m.timestamp - b.m.timestamp || a.i - b.i).map((x) => x.m);
  const base = remote.updatedAt > local.updatedAt ? remote : local;
  return {
    ...base,
    messages,
    createdAt: Math.min(local.createdAt, remote.createdAt),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt)
  };
}
function adoptSession(target, src) {
  if (target === src)
    return;
  const t = target;
  for (const k of Object.keys(t)) {
    if (!(k in src))
      delete t[k];
  }
  Object.assign(target, src);
}
function stripMarkup(text) {
  return text.replace(/```[\s\S]*?```/g, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<\/?[A-Za-z][^>\n]*>/g, " ").replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2").replace(/\[\[([^\]]*)\]\]/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "").replace(/(\*\*|__|~~|`|\*)/g, "").replace(/\s+/g, " ").trim();
}
function clip(s, max) {
  return s.length > max ? s.slice(0, Math.max(1, max - 1)).trimEnd() + "\u2026" : s;
}
function deriveTitle(session, maxLen = 60) {
  const first = session.messages.find((m) => m.role === "user" && stripMarkup(m.content));
  return first ? clip(stripMarkup(first.content), maxLen) : "";
}
function displayTitleOf(session) {
  return session.title || deriveTitle(session) || session.noteTitle || "Chat";
}
function previewOf(session, maxLen = 100) {
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const t = stripMarkup(session.messages[i].content);
    if (t)
      return clip(t, maxLen);
  }
  return "";
}
function getMessagesForReplay(session) {
  return session.messages.filter((m) => {
    const empty = !m.content || m.content.trim() === "";
    if (m.status === "error")
      return false;
    if (m.status === "partial" && empty)
      return false;
    if (m.role === "assistant" && empty)
      return false;
    return true;
  });
}
var ZWSP = "\u200B";
function escapeContent(text) {
  return text.replace(/<!--(\u200b*)(\s*)ogstack:/g, `<!--${ZWSP}$1$2ogstack:`);
}
function unescapeContent(text) {
  return text.replace(/<!--\u200b(\u200b*)(\s*)ogstack:/g, "<!--$1$2ogstack:");
}
function truncateToolOutput(output) {
  const text = typeof output === "string" ? output : String(output != null ? output : "");
  if (text.length <= MAX_STORED_TOOL_OUTPUT)
    return text;
  const marker = `
\u2026[truncated ${text.length} chars]`;
  return text.slice(0, MAX_STORED_TOOL_OUTPUT - marker.length) + marker;
}
function encodeTools(calls) {
  const json = JSON.stringify(calls.map((c) => ({ ...c, output: truncateToolOutput(c.output) }))).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return `<!-- ogstack:tools
${json}
-->
`;
}
function encodeMeta(m) {
  const meta = {};
  if (m.status)
    meta.status = m.status;
  if (m.errorText)
    meta.errorText = m.errorText;
  if (Object.keys(meta).length === 0)
    return "";
  const json = JSON.stringify(meta).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return `<!-- ogstack:meta ${json} -->
`;
}
function serializeChat(session) {
  const fmLines = [
    "---",
    "ogstack: chat",
    `id: ${session.id}`,
    `notePath: ${yamlScalar(session.notePath)}`,
    `noteTitle: ${yamlScalar(session.noteTitle)}`,
    `createdAt: ${session.createdAt}`,
    `updatedAt: ${session.updatedAt}`,
    ...session.agentSkillName ? [`agentSkillName: ${yamlScalar(session.agentSkillName)}`] : [],
    ...session.skillName ? [`skillName: ${yamlScalar(session.skillName)}`] : [],
    ...session.boundNotePath ? [`boundNotePath: ${yamlScalar(session.boundNotePath)}`] : [],
    ...session.mentionedPaths && session.mentionedPaths.length > 0 ? [`mentionedPaths: ${yamlScalar(JSON.stringify(session.mentionedPaths))}`] : [],
    ...session.title ? [`title: ${yamlScalar(session.title)}`] : [],
    ...session.pinned ? ["pinned: true"] : [],
    ...session.followNote !== void 0 ? [`followNote: ${session.followNote ? "true" : "false"}`] : [],
    ...session.orphaned ? ["orphaned: true"] : [],
    "---",
    ""
  ];
  const body = session.messages.map((m) => {
    const header = `<!-- ogstack:msg role=${m.role} time=${m.timestamp} -->
`;
    const tools = m.toolCalls && m.toolCalls.length > 0 ? encodeTools(m.toolCalls) : "";
    return `${header}${encodeMeta(m)}${tools}${escapeContent(m.content)}
`;
  }).join("\n");
  return fmLines.join("\n") + body;
}
function parseChatFile(content) {
  var _a, _b, _c;
  const fmMatch = content.match(FM_RX);
  if (!fmMatch)
    return null;
  const fmText = fmMatch[1];
  const body = fmMatch[2];
  if (!/^\s*ogstack:\s*chat\s*$/m.test(fmText))
    return null;
  const fm = parseYamlFrontmatter(fmText);
  if (!fm || !fm.id)
    return null;
  const parts = body.split(MSG_DELIM_RX);
  const messages = [];
  for (let i = 1; i + 2 < parts.length || i + 1 < parts.length; i += 3) {
    const isLast = i + 3 >= parts.length;
    const role = parts[i];
    const time = parseInt(parts[i + 1], 10);
    let msgBody = ((_a = parts[i + 2]) != null ? _a : "").replace(isLast ? /(?:\r?\n)?$/ : /(?:\r?\n){0,2}$/, "");
    if (role !== "user" && role !== "assistant")
      continue;
    let status;
    let errorText;
    const metaMatch = msgBody.match(META_BLOCK_RX);
    if (metaMatch) {
      try {
        const parsed = JSON.parse(metaMatch[1]);
        if (typeof parsed.status === "string" && MESSAGE_STATUSES.includes(parsed.status)) {
          status = parsed.status;
        }
        if (typeof parsed.errorText === "string")
          errorText = parsed.errorText;
      } catch (e) {
      }
      msgBody = msgBody.slice(metaMatch[0].length);
    }
    let toolCalls;
    const toolsMatch = msgBody.match(TOOLS_BLOCK_RX);
    if (toolsMatch) {
      try {
        const parsed = JSON.parse(toolsMatch[1]);
        if (Array.isArray(parsed))
          toolCalls = parsed;
      } catch (e) {
      }
      msgBody = msgBody.slice(toolsMatch[0].length);
    }
    messages.push({
      role,
      content: unescapeContent(msgBody),
      timestamp: isNaN(time) ? Date.now() : time,
      ...toolCalls ? { toolCalls } : {},
      ...status ? { status } : {},
      ...errorText ? { errorText } : {}
    });
    if (i + 2 >= parts.length)
      break;
  }
  let mentionedPaths;
  if (fm.mentionedPaths) {
    try {
      const parsed = JSON.parse(fm.mentionedPaths);
      if (Array.isArray(parsed))
        mentionedPaths = parsed.filter((x) => typeof x === "string");
    } catch (e) {
    }
  }
  return {
    id: fm.id,
    notePath: (_b = fm.notePath) != null ? _b : "",
    noteTitle: (_c = fm.noteTitle) != null ? _c : "",
    createdAt: parseInt(fm.createdAt, 10) || Date.now(),
    updatedAt: parseInt(fm.updatedAt, 10) || Date.now(),
    messages,
    ...fm.agentSkillName ? { agentSkillName: fm.agentSkillName } : {},
    ...fm.skillName ? { skillName: fm.skillName } : {},
    ...fm.boundNotePath ? { boundNotePath: fm.boundNotePath } : {},
    ...mentionedPaths ? { mentionedPaths } : {},
    ...fm.title ? { title: fm.title } : {},
    ...fm.pinned === "true" ? { pinned: true } : {},
    ...fm.followNote === "true" || fm.followNote === "false" ? { followNote: fm.followNote === "true" } : {},
    ...fm.orphaned === "true" ? { orphaned: true } : {}
  };
}
function yamlScalar(s) {
  if (s === "")
    return '""';
  if (/[:#"'\n\r]|^[\s\-?!&*|>%@`]|\s$/.test(s)) {
    return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`;
  }
  return s;
}
function slugify(name) {
  const s = name.toLowerCase().replace(/\.md$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return s || "untitled";
}
function basename(path) {
  var _a;
  const last = (_a = path.split("/").pop()) != null ? _a : path;
  return last.replace(/\.md$/, "");
}

// src/mention-resolver.ts
var import_obsidian3 = require("obsidian");

// src/context-builder.ts
var import_obsidian2 = require("obsidian");

// src/privacy.ts
function normalise(p) {
  return p.normalize("NFC").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
}
function isExcludedPath(path, excludeFolders) {
  if (!excludeFolders || excludeFolders.length === 0)
    return false;
  const target = normalise(path);
  for (const raw of excludeFolders) {
    const folder = normalise(raw != null ? raw : "");
    if (!folder)
      continue;
    if (target === folder || target.startsWith(folder + "/"))
      return true;
  }
  return false;
}
function isPrivateByFrontmatter(app, file, key) {
  var _a, _b, _c;
  const k = (key != null ? key : "private").trim();
  if (!k)
    return false;
  const fm = (_c = (_b = (_a = app.metadataCache) == null ? void 0 : _a.getFileCache) == null ? void 0 : _b.call(_a, file)) == null ? void 0 : _c.frontmatter;
  if (!fm)
    return false;
  const v = fm[k];
  return v === true || typeof v === "string" && v.trim().toLowerCase() === "true";
}
function isExcluded(app, file, settings) {
  return isExcludedPath(file.path, settings.excludeFolders) || isPrivateByFrontmatter(app, file, settings.excludeFrontmatterKey);
}

// src/context-builder.ts
function unitCost(c) {
  if (c < 128)
    return 1;
  if (c >= 55296 && c <= 56319)
    return 8;
  if (c >= 56320 && c <= 57343)
    return 0;
  if (c >= 11904 && c <= 40959 || // CJK radicals, kana, ideographs
  c >= 44032 && c <= 55215 || // Hangul
  c >= 63744 && c <= 64255 || // CJK compatibility
  c >= 65280 && c <= 65519) {
    return 4;
  }
  return 2;
}
function estimateTokens(text) {
  if (!text)
    return 0;
  let q = 0;
  for (let i = 0; i < text.length; i++)
    q += unitCost(text.charCodeAt(i));
  return Math.ceil(q / 4);
}
function sliceToTokens(text, maxTokens) {
  if (maxTokens <= 0)
    return "";
  const maxQ = maxTokens * 4;
  let q = 0;
  let i = 0;
  for (; i < text.length; i++) {
    q += unitCost(text.charCodeAt(i));
    if (q > maxQ)
      break;
  }
  if (i >= text.length)
    return text;
  const prev = text.charCodeAt(i - 1);
  if (prev >= 55296 && prev <= 56319)
    i -= 1;
  let cut = i;
  const nl = text.lastIndexOf("\n", i - 1);
  if (nl > i * 0.85)
    cut = nl;
  return text.slice(0, cut);
}
function truncateToTokens(text, maxTokens) {
  const total = estimateTokens(text);
  if (total <= maxTokens)
    return { text, truncated: false, tokens: total };
  const probe = `

[\u2026 truncated: ~${total} of ~${total} tokens shown \u2026]`;
  const markerTokens = estimateTokens(probe);
  const body = sliceToTokens(text, Math.max(0, maxTokens - markerTokens));
  const shown = estimateTokens(body);
  const out = `${body}

[\u2026 truncated: ~${shown} of ~${total} tokens shown \u2026]`;
  return { text: out, truncated: true, tokens: estimateTokens(out) };
}
var SCORE_WEIGHTS = { depth: 0.55, links: 0.2, recency: 0.25 };
function scoreCandidate(i) {
  const depth = Math.max(1, i.depth);
  const links = Math.max(1, i.linkCount);
  const decay = i.decayDays > 0 ? i.decayDays : 14;
  const recency = Number.isFinite(i.mtime) && i.mtime > 0 ? Math.exp(-Math.max(0, i.now - i.mtime) / 864e5 / decay) : 0.3;
  const linkScore = Math.min(1, Math.log(1 + links) / Math.log(6));
  const s = SCORE_WEIGHTS.depth / depth + SCORE_WEIGHTS.links * linkScore + SCORE_WEIGHTS.recency * recency;
  return Math.min(1, Math.max(0, s));
}
var BFS_NODE_CAP = 200;
var MAX_DEPTH_CEILING = 5;
var MAX_NOTE_BYTES = 1e6;
var FRAME_OVERHEAD_TOKENS = 30;
var MIN_NOTE_TOKENS = 60;
var ACTIVE_SHARE = 0.6;
var PER_NOTE_SHARE = 0.4;
var SELECTION_SHARE = 0.25;
var OMITTED_LIST_MAX = 20;
var ALLOWED_EXTENSIONS = /* @__PURE__ */ new Set(["md", "txt"]);
var CACHE_MAX_ENTRIES = 400;
var SIBLING_DEPTH_EQUIVALENT = 2;
var MAX_SHARED_TAG_WEIGHT = 5;
var EXCLUDED_ACTIVE_PLACEHOLDER = "[This note is excluded from AI context by the user's privacy settings (excluded folder or private frontmatter). Its content was not shared.]";
function noteTitle(path) {
  var _a;
  return ((_a = path.split("/").pop()) != null ? _a : path).replace(/\.(md|txt)$/i, "");
}
function isContextFile(file) {
  var _a;
  return ALLOWED_EXTENSIONS.has(((_a = file.extension) != null ? _a : "").toLowerCase());
}
function abortError() {
  const e = new Error("Context build aborted");
  e.name = "AbortError";
  return e;
}
function throwIfAborted(signal) {
  if (signal == null ? void 0 : signal.aborted)
    throw abortError();
}
var readCaches = /* @__PURE__ */ new WeakMap();
async function readNoteText(app, file) {
  var _a, _b, _c, _d;
  let cache = readCaches.get(app);
  if (!cache) {
    cache = /* @__PURE__ */ new Map();
    readCaches.set(app, cache);
  }
  const mtime = (_b = (_a = file.stat) == null ? void 0 : _a.mtime) != null ? _b : 0;
  const size = (_d = (_c = file.stat) == null ? void 0 : _c.size) != null ? _d : 0;
  const hit = cache.get(file.path);
  if (hit && mtime > 0 && hit.mtime === mtime && hit.size === size) {
    cache.delete(file.path);
    cache.set(file.path, hit);
    return hit.text;
  }
  const text = await app.vault.cachedRead(file);
  if (mtime > 0) {
    cache.delete(file.path);
    cache.set(file.path, { mtime, size, text });
    if (cache.size > CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== void 0)
        cache.delete(oldest);
    }
  }
  return text;
}
function fnv1a(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36);
}
function contextStalenessKey(app, file) {
  var _a, _b, _c, _d, _e, _f;
  const links = (_b = (_a = app.metadataCache.resolvedLinks) == null ? void 0 : _a[file.path]) != null ? _b : {};
  const parts = Object.keys(links).sort().map((p) => {
    var _a2, _b2;
    const f = app.vault.getAbstractFileByPath(p);
    const m = f instanceof import_obsidian2.TFile ? (_b2 = (_a2 = f.stat) == null ? void 0 : _a2.mtime) != null ? _b2 : 0 : 0;
    return `${p}:${links[p]}:${m}`;
  });
  return `${file.path}|${(_d = (_c = file.stat) == null ? void 0 : _c.mtime) != null ? _d : 0}|${(_f = (_e = file.stat) == null ? void 0 : _e.size) != null ? _f : 0}|${fnv1a(parts.join(","))}`;
}
function normHeading(s) {
  return s.replace(/\[\[|\]\]|[*_`~]/g, "").replace(/[:#|^\[\]%]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}
function parseHeadings(lines) {
  const out = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s*(```|~~~)/.exec(l);
    if (f) {
      if (fence === null)
        fence = f[1];
      else if (fence === f[1])
        fence = null;
      continue;
    }
    if (fence)
      continue;
    const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (m)
      out.push({ line: i, level: m[1].length, text: normHeading(m[2]) });
  }
  return out;
}
function extractHeading(lines, parts) {
  const headings = parseHeadings(lines);
  let start = 0;
  let end = lines.length;
  let found = null;
  for (const raw of parts) {
    const want = normHeading(raw);
    const idx = headings.findIndex((h) => h.line >= start && h.line < end && h.text === want);
    if (idx < 0)
      return null;
    found = headings[idx];
    start = found.line;
    end = lines.length;
    for (let j = idx + 1; j < headings.length; j++) {
      if (headings[j].level <= found.level) {
        end = headings[j].line;
        break;
      }
    }
  }
  if (!found)
    return null;
  return lines.slice(start, end).join("\n").trim();
}
function extractBlock(lines, id) {
  const rx = new RegExp(`(^|\\s)\\^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
  const at = lines.findIndex((l) => rx.test(l));
  if (at < 0)
    return null;
  const listItem = /^(\s*)([-*+]|\d+[.)])\s/.exec(lines[at]);
  if (listItem) {
    const indent = listItem[1].length;
    let end = at + 1;
    while (end < lines.length && lines[end].trim() !== "" && /^(\s*)/.exec(lines[end])[1].length > indent)
      end++;
    return lines.slice(at, end).join("\n").trim();
  }
  let s = at;
  let e = at + 1;
  while (s > 0 && lines[s - 1].trim() !== "")
    s--;
  while (e < lines.length && lines[e].trim() !== "")
    e++;
  return lines.slice(s, e).join("\n").trim();
}
function extractSubpath(text, subpath) {
  const sp = subpath.trim().replace(/^#+/, "").trim();
  if (!sp)
    return null;
  const lines = text.split(/\r?\n/);
  if (sp.startsWith("^"))
    return extractBlock(lines, sp.slice(1));
  return extractHeading(
    lines,
    sp.split("#").map((s) => s.trim()).filter(Boolean)
  );
}
function collectSectionScopes(app, active) {
  var _a, _b, _c, _d;
  const out = /* @__PURE__ */ new Map();
  const cache = (_b = (_a = app.metadataCache).getFileCache) == null ? void 0 : _b.call(_a, active);
  const resolve = app.metadataCache.getFirstLinkpathDest;
  if (!cache || typeof resolve !== "function")
    return out;
  for (const l of [...(_c = cache.links) != null ? _c : [], ...(_d = cache.embeds) != null ? _d : []]) {
    if (!(l == null ? void 0 : l.link))
      continue;
    const hash = l.link.indexOf("#");
    const linkpath = (hash >= 0 ? l.link.slice(0, hash) : l.link).trim();
    if (!linkpath)
      continue;
    const dest = resolve.call(app.metadataCache, linkpath, active.path);
    if (!dest)
      continue;
    const sub = hash >= 0 ? l.link.slice(hash + 1).trim() : "";
    const prev = out.get(dest.path);
    if (!sub || prev === "whole")
      out.set(dest.path, "whole");
    else
      out.set(dest.path, [...prev != null ? prev : [], sub]);
  }
  return out;
}
function noteTags(app, file) {
  var _a, _b, _c;
  const out = /* @__PURE__ */ new Set();
  const cache = (_b = (_a = app.metadataCache).getFileCache) == null ? void 0 : _b.call(_a, file);
  if (!cache)
    return out;
  const add = (raw) => {
    if (typeof raw !== "string")
      return;
    const t = raw.trim().replace(/^#+/, "").toLowerCase();
    if (t)
      out.add(t);
  };
  for (const t of (_c = cache.tags) != null ? _c : [])
    add(t == null ? void 0 : t.tag);
  const fm = cache.frontmatter;
  if (fm) {
    for (const key of ["tags", "tag"]) {
      const v = fm[key];
      if (Array.isArray(v))
        v.forEach(add);
      else if (typeof v === "string")
        v.split(/[\s,]+/).forEach(add);
    }
  }
  return out;
}
function listMarkdownFiles(app) {
  var _a, _b;
  const files = (_b = (_a = app.vault).getMarkdownFiles) == null ? void 0 : _b.call(_a);
  return Array.isArray(files) ? files : [];
}
function findTagRelated(app, active) {
  const mine = noteTags(app, active);
  if (mine.size === 0)
    return [];
  const out = [];
  for (const f of listMarkdownFiles(app)) {
    if (f.path === active.path)
      continue;
    let shared = 0;
    for (const t of noteTags(app, f))
      if (mine.has(t))
        shared++;
    if (shared > 0)
      out.push({ file: f, sharedTags: shared });
  }
  out.sort(
    (a, b) => {
      var _a, _b, _c, _d;
      return b.sharedTags - a.sharedTags || ((_b = (_a = b.file.stat) == null ? void 0 : _a.mtime) != null ? _b : 0) - ((_d = (_c = a.file.stat) == null ? void 0 : _c.mtime) != null ? _d : 0) || (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0);
    }
  );
  return out;
}
function dirOf(path) {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}
function findFolderSiblings(app, active) {
  const dir = dirOf(active.path);
  return listMarkdownFiles(app).filter((f) => {
    var _a;
    return f.path !== active.path && dirOf(f.path) === dir && ((_a = f.extension) != null ? _a : "").toLowerCase() === "md";
  }).sort(
    (a, b) => {
      var _a, _b, _c, _d;
      return ((_b = (_a = b.stat) == null ? void 0 : _a.mtime) != null ? _b : 0) - ((_d = (_c = a.stat) == null ? void 0 : _c.mtime) != null ? _d : 0) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    }
  ).map((file) => ({ file }));
}
function discover(app, active, settings, maxDepth, includeBacklinks, now, extras = {}) {
  var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j;
  const resolved = (_a = app.metadataCache.resolvedLinks) != null ? _a : {};
  const visited = /* @__PURE__ */ new Set([active.path]);
  const found = /* @__PURE__ */ new Map();
  let excludedCount = 0;
  let capped = false;
  const acceptFile = (f) => {
    visited.add(f.path);
    if (!isContextFile(f))
      return null;
    if (isExcluded(app, f, settings)) {
      excludedCount++;
      return null;
    }
    return f;
  };
  const accept = (path) => {
    if (visited.has(path))
      return null;
    const f = app.vault.getAbstractFileByPath(path);
    if (!f || !(f instanceof import_obsidian2.TFile)) {
      visited.add(path);
      return null;
    }
    return acceptFile(f);
  };
  let frontier = [];
  for (const p of Object.keys((_b = resolved[active.path]) != null ? _b : {}))
    frontier.push({ path: p, depth: 1 });
  if (includeBacklinks) {
    for (const [src, targets] of Object.entries(resolved)) {
      if (src !== active.path && targets && targets[active.path]) {
        frontier.push({ path: src, depth: -1 });
      }
    }
  }
  while (frontier.length > 0 && !capped) {
    const next = [];
    for (const item of frontier) {
      const backlink = item.depth === -1;
      const depth = backlink ? 1 : item.depth;
      const file = accept(item.path);
      if (!file)
        continue;
      if (found.size >= BFS_NODE_CAP) {
        capped = true;
        break;
      }
      found.set(file.path, { file, depth, backlink, via: backlink ? "backlink" : "link" });
      if (depth < maxDepth) {
        for (const p of Object.keys((_c = resolved[file.path]) != null ? _c : {})) {
          if (!visited.has(p))
            next.push({ path: p, depth: depth + 1 });
        }
      }
    }
    frontier = next;
  }
  if (extras.tags || extras.folder) {
    const addExtras = (list, via) => {
      for (const item of list) {
        if (capped)
          return;
        if (visited.has(item.file.path))
          continue;
        const file = acceptFile(item.file);
        if (!file)
          continue;
        if (found.size >= BFS_NODE_CAP) {
          capped = true;
          return;
        }
        found.set(file.path, {
          file,
          depth: 1,
          backlink: false,
          via,
          sharedTags: item.sharedTags,
          scoreDepth: via === "folder" ? SIBLING_DEPTH_EQUIVALENT : void 0
        });
      }
    };
    if (extras.tags)
      addExtras(findTagRelated(app, active), "tag");
    if (extras.folder)
      addExtras(findFolderSiblings(app, active), "folder");
  }
  const sources = /* @__PURE__ */ new Set([active.path, ...found.keys()]);
  const inbound = /* @__PURE__ */ new Map();
  for (const src of sources) {
    const targets = (_d = resolved[src]) != null ? _d : {};
    for (const [t, n] of Object.entries(targets)) {
      if (found.has(t))
        inbound.set(t, ((_e = inbound.get(t)) != null ? _e : 0) + Math.min(3, Math.max(1, n || 1)));
    }
  }
  for (const [path, info] of found) {
    if (info.backlink && !inbound.has(path))
      inbound.set(path, 1);
  }
  for (const [path, info] of found) {
    if (info.via === "tag")
      inbound.set(path, Math.min(MAX_SHARED_TAG_WEIGHT, Math.max(1, (_f = info.sharedTags) != null ? _f : 1)));
  }
  const scopes = collectSectionScopes(app, active);
  const candidates = [];
  for (const [path, info] of found) {
    const linkCount = (_g = inbound.get(path)) != null ? _g : 1;
    const scope = scopes.get(path);
    candidates.push({
      file: info.file,
      depth: info.depth,
      backlink: info.backlink || void 0,
      via: info.via,
      sharedTags: info.via === "tag" ? info.sharedTags : void 0,
      linkCount,
      sections: info.depth === 1 && info.via !== "tag" && info.via !== "folder" && Array.isArray(scope) ? scope : void 0,
      score: scoreCandidate({
        depth: (_h = info.scoreDepth) != null ? _h : info.depth,
        linkCount,
        mtime: (_j = (_i = info.file.stat) == null ? void 0 : _i.mtime) != null ? _j : 0,
        decayDays: settings.contextDecayDays,
        now
      })
    });
  }
  sortCandidates(candidates);
  return { candidates, excludedCount, capped };
}
function sortCandidates(c) {
  c.sort((a, b) => b.score - a.score || (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0));
}
function withVia(reason, via) {
  return via === "tag" || via === "folder" ? `${reason}; via ${via}` : reason;
}
async function fillLinkedNotes(app, items, available, signal) {
  var _a, _b;
  const res = { linked: [], included: [], dropped: [], truncated: [], omitted: [], used: 0 };
  let remaining = Math.max(0, available);
  const pushSummary = (item) => {
    if (!item.annotation)
      return false;
    const tokens = estimateTokens(item.annotation);
    if (tokens + FRAME_OVERHEAD_TOKENS > remaining)
      return false;
    const path = item.file.path;
    res.linked.push({
      path,
      content: item.annotation,
      score: item.score,
      depth: item.depth,
      annotation: item.annotation,
      summaryOnly: true,
      tokens,
      backlink: item.backlink || void 0,
      via: item.via
    });
    res.included.push({ path, title: noteTitle(path), tokens, reason: "summary only (budget)", via: item.via });
    remaining -= tokens + FRAME_OVERHEAD_TOKENS;
    return true;
  };
  for (const item of items) {
    throwIfAborted(signal);
    const path = item.file.path;
    const title2 = noteTitle(path);
    const size = (_b = (_a = item.file.stat) == null ? void 0 : _a.size) != null ? _b : 0;
    const lowerBound = Math.ceil(size / 4);
    const budgetDrop = (tokens2) => res.dropped.push({ path, title: title2, tokens: tokens2, reason: withVia("token budget exhausted", item.via), via: item.via });
    if (size > MAX_NOTE_BYTES) {
      res.omitted.push({
        path,
        title: title2,
        tokens: lowerBound,
        reason: withVia(`file too large (${Math.round(size / 1024)} KB)`, item.via),
        via: item.via
      });
      continue;
    }
    if (remaining < FRAME_OVERHEAD_TOKENS + MIN_NOTE_TOKENS) {
      if (!(item.lowPriority && pushSummary(item)))
        budgetDrop(lowerBound);
      continue;
    }
    if (item.lowPriority && lowerBound + FRAME_OVERHEAD_TOKENS > remaining) {
      if (!pushSummary(item))
        budgetDrop(lowerBound);
      continue;
    }
    let text;
    try {
      text = await readNoteText(app, item.file);
    } catch (e) {
      res.omitted.push({
        path,
        title: title2,
        tokens: lowerBound,
        reason: withVia("could not be read", item.via),
        via: item.via
      });
      continue;
    }
    throwIfAborted(signal);
    let section;
    if (item.sections && item.sections.length > 0) {
      const parts = [];
      const names = [];
      for (const sp of item.sections) {
        const part = extractSubpath(text, sp);
        if (part) {
          parts.push(part);
          names.push(sp);
        }
      }
      if (parts.length > 0) {
        text = parts.join("\n\n[\u2026]\n\n");
        section = names.join(", ");
      }
    }
    const tokens = estimateTokens(text);
    const base = {
      path,
      score: item.score,
      depth: item.depth,
      annotation: item.annotation,
      backlink: item.backlink || void 0,
      via: item.via,
      section
    };
    if (tokens + FRAME_OVERHEAD_TOKENS <= remaining) {
      res.linked.push({ ...base, content: text, tokens });
      res.included.push({ path, title: title2, tokens, reason: "included", via: item.via });
      remaining -= tokens + FRAME_OVERHEAD_TOKENS;
      continue;
    }
    if (item.lowPriority) {
      if (!pushSummary(item))
        budgetDrop(tokens);
      continue;
    }
    const allowance = Math.min(
      remaining - FRAME_OVERHEAD_TOKENS,
      Math.max(MIN_NOTE_TOKENS * 2, Math.floor(available * PER_NOTE_SHARE))
    );
    if (allowance < MIN_NOTE_TOKENS) {
      budgetDrop(tokens);
      continue;
    }
    const cut = truncateToTokens(text, allowance);
    res.linked.push({ ...base, content: cut.text, tokens: cut.tokens, truncated: true });
    res.included.push({ path, title: title2, tokens: cut.tokens, reason: "truncated to fit budget", via: item.via });
    res.truncated.push({ path, title: title2, tokens: cut.tokens, reason: `truncated from ~${tokens} tokens`, via: item.via });
    remaining -= cut.tokens + FRAME_OVERHEAD_TOKENS;
  }
  res.used = Math.max(0, available) - remaining;
  return res;
}
var cappedNoticeShown = /* @__PURE__ */ new Set();
async function buildVaultContext(app, activeFile, settings, maxDepthOverride = 3, maxTokensOverride, options) {
  var _a, _b, _c, _d;
  if (!activeFile) {
    new import_obsidian2.Notice("ogstack: open a note first");
    return null;
  }
  const opts = options != null ? options : {};
  throwIfAborted(opts.signal);
  const now = (_a = opts.now) != null ? _a : Date.now();
  const maxDepth = Math.max(0, Math.min(Math.floor(maxDepthOverride), MAX_DEPTH_CEILING));
  const limit = Math.max(0, Math.floor(maxTokensOverride != null ? maxTokensOverride : settings.maxTokens));
  const available = Math.max(0, limit - Math.max(0, Math.floor((_b = opts.reservedTokens) != null ? _b : 0)));
  const staleKey = contextStalenessKey(app, activeFile);
  if (isExcluded(app, activeFile, settings)) {
    const used2 = estimateTokens(EXCLUDED_ACTIVE_PLACEHOLDER);
    return {
      activeNote: { path: activeFile.path, content: EXCLUDED_ACTIVE_PLACEHOLDER, excluded: true },
      linkedNotes: [],
      tokenCount: used2,
      candidates: [],
      included: [],
      dropped: [],
      truncated: [],
      omitted: [],
      excludedCount: 0,
      budget: { limit, used: used2, remaining: Math.max(0, limit - used2) },
      linkedBudget: 0,
      staleKey
    };
  }
  const activeText = (_c = opts.liveText) != null ? _c : await app.vault.cachedRead(activeFile);
  throwIfAborted(opts.signal);
  const discovery = maxDepth >= 1 ? discover(app, activeFile, settings, maxDepth, !!opts.includeBacklinks, now, {
    tags: !!opts.includeTags,
    folder: !!opts.includeFolderSiblings
  }) : { candidates: [], excludedCount: 0, capped: false };
  const { candidates } = discovery;
  if (discovery.capped && !cappedNoticeShown.has(activeFile.path)) {
    cappedNoticeShown.add(activeFile.path);
    new import_obsidian2.Notice(`ogstack: large vault \u2014 context capped at ${BFS_NODE_CAP} notes`);
  }
  let selection;
  let selectionTokens = 0;
  const rawSel = (_d = opts.selection) == null ? void 0 : _d.trim();
  if (rawSel) {
    const cut = truncateToTokens(rawSel, Math.max(MIN_NOTE_TOKENS, Math.floor(available * SELECTION_SHARE)));
    selection = cut.text;
    selectionTokens = cut.tokens + FRAME_OVERHEAD_TOKENS;
  }
  const omittedReserve = candidates.length > 0 ? Math.min(200, Math.floor(available * 0.05)) : 0;
  const afterSelection = Math.max(0, available - selectionTokens - omittedReserve);
  const activeCap = Math.max(
    MIN_NOTE_TOKENS,
    (candidates.length > 0 ? Math.floor(afterSelection * ACTIVE_SHARE) : afterSelection) - FRAME_OVERHEAD_TOKENS
  );
  const activeCut = truncateToTokens(activeText, activeCap);
  const activeUsed = activeCut.tokens + FRAME_OVERHEAD_TOKENS;
  const linkedBudget = Math.max(0, afterSelection - activeUsed);
  const fill = await fillLinkedNotes(
    app,
    candidates.map((c) => ({
      file: c.file,
      score: c.score,
      depth: c.depth,
      backlink: c.backlink,
      via: c.via,
      sections: c.sections
    })),
    linkedBudget,
    opts.signal
  );
  const used = activeUsed + selectionTokens + fill.used;
  const truncated = [...fill.truncated];
  if (activeCut.truncated) {
    truncated.unshift({
      path: activeFile.path,
      title: noteTitle(activeFile.path),
      tokens: activeCut.tokens,
      reason: "open note truncated to its share of the budget"
    });
  }
  return {
    activeNote: { path: activeFile.path, content: activeCut.text, truncated: activeCut.truncated || void 0 },
    linkedNotes: fill.linked,
    tokenCount: used,
    candidates,
    selection,
    included: fill.included,
    dropped: fill.dropped,
    truncated,
    omitted: fill.omitted,
    budget: { limit, used, remaining: Math.max(0, limit - used) },
    linkedBudget,
    excludedCount: discovery.excludedCount,
    capped: discovery.capped || void 0,
    staleKey
  };
}
function formatVaultContext(ctx) {
  var _a;
  const a = ctx.activeNote;
  const activeAttrs = `title="${escapeAttr(noteTitle(a.path))}" path="${escapeAttr(a.path)}"` + (a.truncated ? ` truncated="true"` : "") + (a.excluded ? ` excluded="true"` : "");
  const parts = [`<active-note ${activeAttrs}>
${escapeForFraming(a.content)}
</active-note>`];
  if (ctx.selection && ctx.selection.trim()) {
    parts.push(`<selection>
${escapeForFraming(ctx.selection)}
</selection>`);
  }
  for (const note of ctx.linkedNotes) {
    const title2 = noteTitle(note.path);
    const score = note.score.toFixed(2);
    const annotation = (_a = note.annotation) != null ? _a : "";
    const common = `title="${escapeAttr(title2)}" path="${escapeAttr(note.path)}" score="${score}" depth="${note.depth}"` + (note.backlink ? ` backlink="true"` : "") + (note.via === "tag" || note.via === "folder" ? ` via="${note.via}"` : "") + (note.section ? ` section="${escapeAttr(note.section)}"` : "") + (note.truncated ? ` truncated="true"` : "");
    if (note.summaryOnly && annotation) {
      parts.push(
        `<context ${common} annotation="${escapeAttr(annotation)}" summary-only="true">${escapeForFraming(annotation)}</context>`
      );
    } else {
      const annotationAttr = annotation ? ` annotation="${escapeAttr(annotation)}"` : "";
      parts.push(`<context ${common}${annotationAttr}>
${escapeForFraming(note.content)}
</context>`);
    }
  }
  const omitted = formatOmittedNotes(ctx);
  if (omitted)
    parts.push(omitted);
  return parts.join("\n\n");
}
function oneLine(s) {
  return s.replace(/[\r\n]+/g, " ");
}
function formatOmittedNotes(ctx) {
  var _a, _b, _c;
  const entries = [...(_a = ctx.dropped) != null ? _a : [], ...(_b = ctx.omitted) != null ? _b : []];
  const excluded = (_c = ctx.excludedCount) != null ? _c : 0;
  if (entries.length === 0 && excluded === 0 && !ctx.capped)
    return "";
  const lines = [
    "These notes are linked to, or related to (shared tag or same folder), the open note but are NOT in your context. If the user asks about them, say you don't have them instead of guessing."
  ];
  for (const e of entries.slice(0, OMITTED_LIST_MAX)) {
    lines.push(`- ${escapeForFraming(oneLine(e.path))} \u2014 ${escapeForFraming(oneLine(e.reason))}`);
  }
  if (entries.length > OMITTED_LIST_MAX)
    lines.push(`- \u2026 and ${entries.length - OMITTED_LIST_MAX} more`);
  if (excluded > 0)
    lines.push(`- ${excluded} linked note(s) withheld by the user's privacy settings`);
  if (ctx.capped)
    lines.push(`- link traversal stopped at ${BFS_NODE_CAP} notes; further linked notes were not considered`);
  return `<omitted-notes>
${lines.join("\n")}
</omitted-notes>`;
}
function escapeAttr(s) {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\r\n]+/g, " ");
}
var FRAMING_TAGS = "context|active-note|mentioned-note|selection|omitted-notes|ask";
var GAP = "[\\s\\u200b-\\u200d\\u2060\\ufeff]*";
var FRAMING_RX = new RegExp(`<${GAP}\\/?${GAP}(?:${FRAMING_TAGS})(?![\\w])`, "gi");
function escapeForFraming(content) {
  return content.replace(FRAMING_RX, (m) => "&lt;" + m.slice(1));
}
var VAULT_CONTEXT_PLACEHOLDER = "{{VAULT_CONTEXT}}";
function injectVaultContext(systemPrompt, vaultContext) {
  if (systemPrompt.includes(VAULT_CONTEXT_PLACEHOLDER)) {
    return systemPrompt.split(VAULT_CONTEXT_PLACEHOLDER).join(vaultContext);
  }
  if (!vaultContext.trim())
    return systemPrompt;
  return `${systemPrompt}

${vaultContext}`;
}

// src/mention-resolver.ts
var WIKI_LINK_RX = /\[\[([^\]|]+?)(?:\|[^\]]+?)?\]\]/g;
var DEFAULT_MENTION_BUDGET = 4e3;
var MIN_MENTION_TOKENS = 60;
var MAX_MENTION_BYTES = 1e6;
function parseTarget(inner) {
  const raw = inner.trim();
  const hash = raw.indexOf("#");
  return {
    raw,
    linkpath: (hash >= 0 ? raw.slice(0, hash) : raw).trim(),
    subpath: hash >= 0 ? raw.slice(hash + 1).trim() : ""
  };
}
function makeFallbackResolver(app) {
  let index = null;
  return (linkpath) => {
    var _a;
    if (!index) {
      index = /* @__PURE__ */ new Map();
      for (const f of app.vault.getFiles()) {
        const withoutExt = f.path.replace(/\.[^.]+$/, "").toLowerCase();
        if (!index.has(withoutExt))
          index.set(withoutExt, f);
        const base = f.basename.toLowerCase();
        if (!index.has(base))
          index.set(base, f);
      }
    }
    const key = linkpath.replace(/\.md$/i, "").toLowerCase();
    return (_a = index.get(key)) != null ? _a : null;
  };
}
async function resolveMentionsDetailed(text, app, opts = {}) {
  var _a, _b, _c, _d;
  const result = { block: "", resolved: [], unresolved: [], excluded: [], skipped: [] };
  const targets = [...text.matchAll(WIKI_LINK_RX)].map((m) => parseTarget(m[1])).filter((t) => t.raw);
  if (targets.length === 0)
    return result;
  const sourcePath = (_a = opts.sourcePath) != null ? _a : "";
  const cache = app.metadataCache;
  const fallback = typeof cache.getFirstLinkpathDest === "function" ? null : makeFallbackResolver(app);
  const resolveLink = (t) => {
    if (!t.linkpath) {
      const self = sourcePath ? app.vault.getAbstractFileByPath(sourcePath) : null;
      return self instanceof import_obsidian3.TFile ? self : null;
    }
    return fallback ? fallback(t.linkpath) : cache.getFirstLinkpathDest(t.linkpath, sourcePath);
  };
  let budget = Math.max(0, Math.floor((_b = opts.tokenBudget) != null ? _b : DEFAULT_MENTION_BUDGET));
  const seen = /* @__PURE__ */ new Set();
  const unique = [];
  for (const t of targets) {
    let file = null;
    try {
      file = resolveLink(t);
    } catch (e) {
      file = null;
    }
    if (!file || !isContextFile(file)) {
      if (!result.unresolved.includes(t.raw))
        result.unresolved.push(t.raw);
      continue;
    }
    if (isExcluded(app, file, opts)) {
      if (!result.excluded.includes(t.raw))
        result.excluded.push(t.raw);
      continue;
    }
    const key = `${file.path}#${t.subpath.toLowerCase()}`;
    if (seen.has(key))
      continue;
    seen.add(key);
    unique.push({ t, file });
  }
  const snippets = [];
  for (let i = 0; i < unique.length; i++) {
    const { t, file } = unique[i];
    if (budget < MIN_MENTION_TOKENS) {
      result.skipped.push(t.raw);
      continue;
    }
    if (((_d = (_c = file.stat) == null ? void 0 : _c.size) != null ? _d : 0) > MAX_MENTION_BYTES) {
      result.skipped.push(t.raw);
      continue;
    }
    let content;
    try {
      content = await readNoteText(app, file);
    } catch (e) {
      if (!result.unresolved.includes(t.raw))
        result.unresolved.push(t.raw);
      continue;
    }
    let section = "";
    if (t.subpath) {
      const part = extractSubpath(content, t.subpath);
      if (part) {
        content = part;
        section = t.subpath;
      }
    }
    const share = Math.max(MIN_MENTION_TOKENS, Math.floor(budget / (unique.length - i)));
    const cut = truncateToTokens(content, Math.min(budget, share));
    budget -= Math.min(budget, cut.tokens);
    const attrs = `title="${escapeAttr(noteTitle(file.path))}" path="${escapeAttr(file.path)}"` + (section ? ` section="${escapeAttr(section)}"` : "") + (cut.truncated ? ` truncated="true"` : "");
    snippets.push(`<mentioned-note ${attrs}>
${escapeForFraming(cut.text)}
</mentioned-note>`);
    result.resolved.push({
      path: file.path,
      title: noteTitle(file.path),
      tokens: cut.tokens || estimateTokens(cut.text),
      truncated: cut.truncated
    });
  }
  result.block = snippets.join("\n\n");
  return result;
}

// src/credentials.ts
var PROVIDER_IDS = [
  "claude",
  "openai",
  "gemini",
  "grok",
  "ollama",
  "claude-cli",
  "codex-cli",
  "gemini-cli"
];
function isCliProvider(p) {
  return p === "claude-cli" || p === "codex-cli" || p === "gemini-cli";
}
function isLocalOrCliProvider(p) {
  return p === "ollama" || isCliProvider(p);
}
function isCloudProvider(p) {
  return p === "claude" || p === "openai" || p === "gemini" || p === "grok";
}
var NATIVE_TOOL_PROVIDERS = ["claude", "openai", "gemini", "grok", "ollama"];
function hasNativeToolAdapter(p) {
  return NATIVE_TOOL_PROVIDERS.includes(p);
}
function isAgentCapableProvider(p) {
  return hasNativeToolAdapter(p) || p === "claude-cli" || p === "gemini-cli";
}
function getApiKey(settings, provider = settings.provider) {
  var _a, _b;
  const own = (_a = settings.apiKeys) == null ? void 0 : _a[provider];
  if (own !== void 0)
    return own;
  return provider === settings.provider ? (_b = settings.apiKey) != null ? _b : "" : "";
}
function getModel(settings, provider = settings.provider) {
  var _a, _b;
  const own = (_a = settings.models) == null ? void 0 : _a[provider];
  if (own !== void 0)
    return own;
  return provider === settings.provider ? (_b = settings.model) != null ? _b : "" : "";
}
function hasCredentials(settings, provider = settings.provider) {
  if (isLocalOrCliProvider(provider))
    return true;
  return getApiKey(settings, provider).trim() !== "";
}

// src/providers/errors.ts
var ProviderHttpError = class extends Error {
  constructor(status, body, retryAfterMs) {
    super(status === 0 ? `Network error: ${body}` : `HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = "ProviderHttpError";
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
};
var ProviderNetworkError = class extends ProviderHttpError {
  constructor(detail) {
    super(0, detail);
    this.name = "ProviderNetworkError";
  }
};
var ProviderAbortError = class extends Error {
  constructor(message = "aborted") {
    super(message);
    this.name = "AbortError";
  }
};
var ProviderTimeoutError = class extends Error {
  constructor(kind, ms) {
    super("timeout");
    this.name = "TimeoutError";
    this.kind = kind;
    this.ms = ms;
  }
};
var ProviderStreamError = class extends Error {
  constructor(message, code) {
    super(message);
    this.name = "ProviderStreamError";
    this.code = code;
  }
};
function isAbortError(err2) {
  return !!err2 && typeof err2 === "object" && err2.name === "AbortError";
}
function seconds(ms) {
  return ms >= 12e4 ? `${Math.round(ms / 6e4)} minutes` : `${Math.round(ms / 1e3)} seconds`;
}
function looksLikeContextLimit(body) {
  return /context (length|window)|too long|too many tokens|maximum (context|prompt)|token limit|exceeds the (context|maximum)|prompt is too large|input is too long|reduce the length/i.test(body);
}
function describeStatus(status, body) {
  switch (true) {
    case status === 0:
      return "Cannot reach the provider. Check your internet connection (or that Ollama is running).";
    case (status === 400 && looksLikeContextLimit(body)):
      return "The prompt is too long for this model. Remove some context or pick a model with a larger window.";
    case status === 400:
      return `The provider rejected the request (400)${snippet(body)}`;
    case (status === 401 || status === 403):
      return "The API key was rejected. Check the key for this provider in Settings \u2192 ogstack.";
    case status === 404:
      return "Model not found. Check the model name in Settings \u2192 ogstack (for Ollama, make sure it is pulled).";
    case status === 408:
      return "The request timed out before the provider answered. Try again.";
    case status === 413:
      return "The request was too large for the provider. Remove some context and try again.";
    case status === 429:
      return "Rate limit or quota reached. Wait a moment and try again, or check your plan and billing.";
    case (status === 529 || status === 503):
      return "The provider is overloaded right now. Try again in a minute.";
    case status >= 500:
      return `The provider had a server error (${status}). Try again shortly.`;
    default:
      return `The provider returned an error (${status})${snippet(body)}`;
  }
}
function snippet(body) {
  const t = (body != null ? body : "").replace(/\s+/g, " ").trim();
  return t ? `: ${t.slice(0, 200)}` : ".";
}
function describeProviderError(err2) {
  if (err2 instanceof ProviderTimeoutError) {
    return err2.kind === "idle" ? `The provider stopped responding (nothing received for ${seconds(err2.ms)}). Try again, or pick a faster model.` : `The reply was still running after ${seconds(err2.ms)} and was cut off.`;
  }
  if (isAbortError(err2))
    return "Stopped.";
  if (err2 instanceof ProviderStreamError) {
    switch (err2.code) {
      case "overloaded_error":
        return "The provider is overloaded right now. Try again in a minute.";
      case "rate_limit_error":
        return "Rate limit reached. Wait a moment and try again.";
      case "authentication_error":
      case "permission_error":
        return "The API key was rejected. Check the key for this provider in Settings \u2192 ogstack.";
      default:
        return `The provider reported an error mid-reply: ${err2.message}`;
    }
  }
  if (err2 && typeof err2 === "object" && typeof err2.status === "number") {
    const e = err2;
    return describeStatus(e.status, typeof e.body === "string" ? e.body : "");
  }
  if (err2 instanceof Error) {
    if (err2.message === "timeout")
      return "The request timed out. Try again.";
    return err2.message || "Something went wrong talking to the provider.";
  }
  if (typeof err2 === "string" && err2)
    return err2;
  return "Something went wrong talking to the provider.";
}

// src/welcome-modal.ts
var import_obsidian4 = require("obsidian");
var DEFAULT_HOTKEY_LABEL = "Ctrl/Cmd+Shift+Space";
var SHOW_BAR_COMMAND = "show-ai-bar";
function isMac() {
  var _a;
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test((_a = navigator.platform) != null ? _a : "");
}
function formatHotkey(h) {
  var _a, _b;
  const mac = isMac();
  const names = mac ? { Mod: "Cmd", Ctrl: "Ctrl", Meta: "Cmd", Shift: "Shift", Alt: "Option" } : { Mod: "Ctrl", Ctrl: "Ctrl", Meta: "Win", Shift: "Shift", Alt: "Alt" };
  const mods = ((_a = h.modifiers) != null ? _a : []).map((m) => {
    var _a2;
    return (_a2 = names[m]) != null ? _a2 : m;
  });
  const key = h.key === " " ? "Space" : (_b = h.key) != null ? _b : "";
  return [...mods, key].filter(Boolean).join("+");
}
function getBarHotkeyLabel(app, pluginId) {
  var _a, _b, _c;
  try {
    const mgr = app.hotkeyManager;
    const id = `${pluginId}:${SHOW_BAR_COMMAND}`;
    const list = (_c = (_a = mgr == null ? void 0 : mgr.getHotkeys) == null ? void 0 : _a.call(mgr, id)) != null ? _c : (_b = mgr == null ? void 0 : mgr.getDefaultHotkeys) == null ? void 0 : _b.call(mgr, id);
    if (list && list.length > 0)
      return list.map(formatHotkey).join(" or ");
    if (list && list.length === 0)
      return "not set \u2014 assign one in Settings \u2192 Hotkeys";
  } catch (e) {
  }
  return DEFAULT_HOTKEY_LABEL;
}
function openPluginSettings(app, pluginId) {
  const setting = app.setting;
  if (!(setting == null ? void 0 : setting.open) || !setting.openTabById)
    return false;
  setting.open();
  setting.openTabById(pluginId);
  return true;
}
var WelcomeModal = class extends import_obsidian4.Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("gstack-welcome");
    const hotkey = getBarHotkeyLabel(this.app, this.plugin.manifest.id);
    contentEl.createEl("div", { text: "\u2726", cls: "gstack-welcome-icon" });
    contentEl.createEl("h2", { text: "Welcome to ogstack" });
    contentEl.createEl("p", {
      text: "Vault-aware AI skills for Obsidian. Your linked notes become the context automatically.",
      cls: "gstack-welcome-sub"
    });
    const sections = [
      {
        heading: "Getting started",
        items: [
          "Open Settings \u2192 ogstack, pick a provider and paste its API key. Ollama and the CLI providers need no key.",
          `Open any note, then run the command \u201Cogstack: Show AI bar\u201D (hotkey: ${hotkey}; change it in Settings \u2192 Hotkeys).`,
          "Type / to pick a skill, or ask anything in free text."
        ]
      },
      {
        heading: "Skills",
        items: [
          "Built-in skills: /research, /plan, /campaign, /outline and /review.",
          "In the command palette, skills appear as \u201Cogstack: gs: <name>\u201D. Type gs: to list them.",
          "Optional: install a pinned set of community gstack skills with the button below."
        ]
      },
      {
        heading: "Chat sidebar",
        items: [
          "Click the wand icon in the left ribbon to open the chat panel.",
          "Type @ to reference a specific note and pull its content into context.",
          "Chat history is saved per note \u2014 come back anytime."
        ]
      },
      {
        heading: "Custom skills",
        items: [
          "Drop a SKILL.md file into _agent/your-skill/ inside your vault (or use the flat form _agent/your-skill.md).",
          "It registers as a live command within 2 seconds \u2014 no restart needed.",
          "Or import skills from a GitHub repo via the command \u201Cogstack: Import skill from GitHub\u201D."
        ]
      }
    ];
    for (const { heading, items } of sections) {
      contentEl.createEl("h4", { text: heading, cls: "gstack-welcome-heading" });
      const ul = contentEl.createEl("ul", { cls: "gstack-welcome-list" });
      for (const item of items) {
        ul.createEl("li", { text: item });
      }
    }
    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });
    const settingsBtn = footer.createEl("button", { text: "Open settings", cls: "gstack-welcome-btn" });
    settingsBtn.addEventListener("click", () => {
      openPluginSettings(this.app, this.plugin.manifest.id);
    });
    const installBtn = footer.createEl("button", {
      text: "Install gstack skills (optional)",
      cls: "gstack-welcome-btn"
    });
    installBtn.addEventListener("click", () => {
      void this.plugin.installGstackSkills();
    });
    const btn = footer.createEl("button", { text: "Get started", cls: "gstack-welcome-btn mod-cta" });
    btn.addEventListener("click", () => this.close());
  }
  // Every way of leaving the modal (button, Esc, X, click outside) counts as "seen" (audit A33).
  onClose() {
    this.contentEl.empty();
    this.plugin.settings.hasSeenWelcome = true;
    void this.plugin.saveSettings();
  }
};
var InstallSkillsModal = class extends import_obsidian4.Modal {
  constructor(app, preview, onDecision) {
    super(app);
    this.preview = preview;
    this.onDecision = onDecision;
    this.decided = false;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("gstack-welcome");
    contentEl.createEl("h2", { text: "Install gstack skills?" });
    contentEl.createEl("p", {
      text: `This downloads ${this.preview.names.length} skill file(s) from ${this.preview.source} into ${this.preview.folder}/. Skills are prompts written by a third party: read them before you run them, and note that skills which opt in to agent tools can act on your vault.`
    });
    if (this.preview.skippedCount > 0) {
      contentEl.createEl("p", {
        text: `${this.preview.skippedCount} entr${this.preview.skippedCount === 1 ? "y was" : "ies were"} left out (too large or over the limit).`
      });
    }
    const ul = contentEl.createEl("ul", { cls: "gstack-welcome-list" });
    for (const n of this.preview.names)
      ul.createEl("li", { text: n });
    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });
    const cancel = footer.createEl("button", { text: "Cancel", cls: "gstack-welcome-btn" });
    cancel.addEventListener("click", () => this.decide(false));
    const ok = footer.createEl("button", { text: "Install", cls: "gstack-welcome-btn mod-cta" });
    ok.addEventListener("click", () => this.decide(true));
  }
  decide(confirmed) {
    if (this.decided)
      return;
    this.decided = true;
    this.onDecision(confirmed);
    this.close();
  }
  onClose() {
    this.contentEl.empty();
    if (!this.decided) {
      this.decided = true;
      this.onDecision(false);
    }
  }
};
var CloudDisclosureModal = class extends import_obsidian4.Modal {
  constructor(app, providerName, onDecision) {
    super(app);
    this.providerName = providerName;
    this.onDecision = onDecision;
    this.decided = false;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("gstack-welcome");
    contentEl.createEl("h2", { text: "Your notes are sent to a cloud provider" });
    contentEl.createEl("p", {
      text: `To answer, ogstack sends the text of your open note, the notes it links to, and short previews used for ranking to ${this.providerName}, using your own API key. This leaves your computer.`
    });
    contentEl.createEl("p", {
      text: "Notes in excluded folders, or marked private in their frontmatter, are never sent. Set both under Settings \u2192 ogstack \u2192 Privacy. Ollama and the CLI providers do not use these cloud APIs."
    });
    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });
    const cancel = footer.createEl("button", { text: "Cancel", cls: "gstack-welcome-btn" });
    cancel.addEventListener("click", () => this.decide(false));
    const ok = footer.createEl("button", { text: "I understand, continue", cls: "gstack-welcome-btn mod-cta" });
    ok.addEventListener("click", () => this.decide(true));
  }
  decide(accepted) {
    if (this.decided)
      return;
    this.decided = true;
    this.onDecision(accepted);
    this.close();
  }
  onClose() {
    this.contentEl.empty();
    if (!this.decided) {
      this.decided = true;
      this.onDecision(false);
    }
  }
};
function sendsToCloud(settings) {
  if (isCloudProvider(settings.provider))
    return settings.provider;
  if (settings.scoutEnabled && settings.scoutProvider !== "inherit" && isCloudProvider(settings.scoutProvider)) {
    return settings.scoutProvider;
  }
  return null;
}
var pendingDisclosure = null;
function ensureCloudDisclosure(plugin) {
  const provider = sendsToCloud(plugin.settings);
  if (!provider || plugin.settings.cloudDisclosureAccepted)
    return Promise.resolve(true);
  if (pendingDisclosure)
    return pendingDisclosure;
  pendingDisclosure = new Promise((resolve) => {
    new CloudDisclosureModal(plugin.app, provider, (accepted) => {
      if (accepted) {
        plugin.settings.cloudDisclosureAccepted = true;
        void plugin.saveSettings();
      }
      pendingDisclosure = null;
      resolve(accepted);
    }).open();
  });
  return pendingDisclosure;
}

// src/chat/asks.ts
var ASK_PATTERN = /<ask>([\s\S]*?)<\/ask>/gi;
function extractAsks(text) {
  const out = [];
  ASK_PATTERN.lastIndex = 0;
  let m;
  while ((m = ASK_PATTERN.exec(text)) !== null) {
    const q = m[1].trim();
    if (q)
      out.push(q);
  }
  return out;
}
function stripAsks(text) {
  return text.replace(ASK_PATTERN, "").trim();
}
function stripAsksForStreaming(text) {
  let out = text.replace(ASK_PATTERN, "");
  const open = out.search(/<ask\b/i);
  if (open !== -1)
    out = out.slice(0, open);
  out = out.replace(/<(?:a(?:s(?:k)?)?)?$/i, "");
  return out.trim();
}
function isOtherLikeOption(label) {
  const s = label.trim().toLowerCase();
  if (!s)
    return false;
  const head = s.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return head === "other" || head === "something else" || head === "none of the above" || head === "n/a" || head === "na";
}
function parseAskBody(body) {
  const trimmed = body.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const obj = JSON.parse(trimmed);
      const q = typeof obj.question === "string" ? obj.question.trim() : "";
      if (q) {
        const rawType = obj.type;
        const type = rawType === "multi" || rawType === "multiple" || rawType === "checkbox" ? "multi" : rawType === "single" || rawType === "radio" || rawType === "choice" ? "single" : "text";
        const options = Array.isArray(obj.options) ? obj.options.map((o) => String(o)).filter((s) => s.length > 0) : [];
        const finalType = type === "text" && options.length > 0 ? "single" : type;
        const allowOther = options.length > 0 && obj.allowOther !== false;
        return { question: q, type: finalType, options, allowOther };
      }
    } catch (e) {
    }
  }
  return { question: trimmed, type: "text", options: [], allowOther: false };
}
function pendingAsks(message) {
  if (!message || message.role !== "assistant")
    return [];
  if (message.status === "error")
    return [];
  return extractAsks(message.content);
}
function isAwaitingAnswer(session) {
  if (!session || session.messages.length === 0)
    return false;
  return pendingAsks(session.messages[session.messages.length - 1]).length > 0;
}

// src/chat/ask-ui.ts
var import_obsidian5 = require("obsidian");

// src/chat/render-safety.ts
var SAFE_TAGS = /* @__PURE__ */ new Set([
  "b",
  "i",
  "em",
  "strong",
  "u",
  "s",
  "del",
  "ins",
  "mark",
  "small",
  "sub",
  "sup",
  "kbd",
  "br",
  "hr",
  "p",
  "ul",
  "ol",
  "li",
  "blockquote",
  "details",
  "summary",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "span",
  "div",
  "code",
  "pre"
]);
var REMOTE_RX = /^\s*(?:(?:https?|ftp|wss?):)?\/\//i;
var SCHEME_RX = /^\s*([a-z][a-z0-9+.-]*):/i;
var LOCAL_MEDIA_SCHEMES = /* @__PURE__ */ new Set(["app", "capacitor", "blob"]);
var SAFE_DATA_IMAGE = /^\s*data:image\/(?:png|jpe?g|gif|webp|avif);/i;
var BLOCKED_IMAGE_LABEL = "Blocked remote image";
function isExternalUrl(url) {
  if (!url)
    return false;
  if (REMOTE_RX.test(url))
    return true;
  const m = url.match(SCHEME_RX);
  if (!m)
    return false;
  const scheme = m[1].toLowerCase();
  return !LOCAL_MEDIA_SCHEMES.has(scheme) && scheme !== "data";
}
function isSafeMediaSrc(src) {
  if (!src)
    return true;
  if (REMOTE_RX.test(src))
    return false;
  const m = src.match(SCHEME_RX);
  if (!m)
    return true;
  const scheme = m[1].toLowerCase();
  if (LOCAL_MEDIA_SCHEMES.has(scheme))
    return true;
  return scheme === "data" && SAFE_DATA_IMAGE.test(src);
}
function mapOutsideCode(md, fn) {
  const out = [];
  const lines = md.split("\n");
  let fence = null;
  let buf = [];
  const flushProse = () => {
    if (buf.length === 0)
      return;
    out.push(mapOutsideInlineCode(buf.join("\n"), fn));
    buf = [];
  };
  for (const line of lines) {
    const m = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      out.push(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1])
        fence = null;
      continue;
    }
    if (m) {
      flushProse();
      fence = m[1];
      out.push(line);
      continue;
    }
    buf.push(line);
  }
  flushProse();
  return out.join("\n");
}
function mapOutsideInlineCode(text, fn) {
  const parts = text.split(/(`+[^`]*?`+)/g);
  const out = [];
  let prose = "";
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (i % 2 === 0) {
      prose += p;
      continue;
    }
    if (/<\/?[a-zA-Z][^>]*$/.test(prose)) {
      prose += p;
      continue;
    }
    out.push(fn(prose), p);
    prose = "";
  }
  out.push(fn(prose));
  return out.join("");
}
function defangProse(text) {
  let t = text.replace(
    /!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g,
    (whole, alt, url) => isSafeMediaSrc(url) ? whole : `[${BLOCKED_IMAGE_LABEL}${alt.trim() ? `: ${alt.trim()}` : ""}](${url})`
  );
  t = t.replace(/!\[([^\]\n]*)\]\[([^\]\n]*)\]/g, (_w, alt, ref) => `[${BLOCKED_IMAGE_LABEL}: ${alt}][${ref || alt}]`);
  t = t.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g, (whole, slash, name, rest) => {
    if (rest.startsWith(":"))
      return whole;
    const tag = name.toLowerCase();
    const bare = rest.trim() === "" || rest.trim() === "/";
    if (SAFE_TAGS.has(tag) && bare)
      return whole;
    return `&lt;${slash}${name}${rest}&gt;`;
  });
  return t;
}
function defangMarkdown(md) {
  if (!md)
    return md;
  return mapOutsideCode(md, defangProse);
}
var MEDIA_SELECTOR = "img, picture, video, audio, source, track, iframe, frame, object, embed, image, use, input[type=image]";
var DROP_SELECTOR = "script, style, link, meta, base, form";
var URL_ATTRS = ["src", "srcset", "poster", "background", "data", "formaction", "action", "xlink:href", "ping", "lowsrc", "dynsrc"];
function defaultOpen(url) {
  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch (e) {
  }
}
function mediaUrl(el) {
  for (const a of ["src", "srcset", "data", "poster", "href", "xlink:href"]) {
    const v = el.getAttribute(a);
    if (v)
      return v.trim().split(/\s+/)[0];
  }
  return "";
}
function makeOpenButton(doc, url, open, label) {
  const btn = doc.createElement("button");
  btn.className = "gstack-bar2-ext-open";
  btn.type = "button";
  btn.textContent = label;
  btn.setAttribute("aria-label", `Open ${url} in your browser`);
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    open(url);
  });
  return btn;
}
function neutralizeRendered(root, opts = {}) {
  var _a, _b;
  const open = (_a = opts.openUrl) != null ? _a : defaultOpen;
  const doc = (_b = root.ownerDocument) != null ? _b : document;
  let count = 0;
  root.querySelectorAll(DROP_SELECTOR).forEach((el) => el.remove());
  root.querySelectorAll(MEDIA_SELECTOR).forEach((el) => {
    var _a2, _b2;
    const url = mediaUrl(el);
    const srcsetRemote = ((_a2 = el.getAttribute("srcset")) != null ? _a2 : "").split(",").some((part) => !isSafeMediaSrc(part.trim().split(/\s+/)[0]));
    const isFrame = /^(iframe|frame|object|embed)$/i.test(el.tagName);
    if (!isFrame && isSafeMediaSrc(url) && !srcsetRemote && !(el.tagName.toLowerCase() === "use" && isExternalUrl(url)))
      return;
    count++;
    const ph = doc.createElement("span");
    ph.className = "gstack-bar2-blocked-media";
    const alt = (_b2 = el.getAttribute("alt")) == null ? void 0 : _b2.trim();
    const text = doc.createElement("span");
    text.className = "gstack-bar2-blocked-media-text";
    text.textContent = `${BLOCKED_IMAGE_LABEL}${alt ? ` (${alt})` : ""}: ${url || "(no address)"}`;
    ph.appendChild(text);
    if (url && isExternalUrl(url))
      ph.appendChild(makeOpenButton(doc, url, open, "Open"));
    el.replaceWith(ph);
  });
  root.querySelectorAll("a[href]").forEach((a) => {
    var _a2, _b2;
    const href = (_a2 = a.getAttribute("href")) != null ? _a2 : "";
    if (a.classList.contains("internal-link") || !isExternalUrl(href))
      return;
    count++;
    a.removeAttribute("href");
    a.removeAttribute("target");
    a.setAttribute("data-external-href", href);
    a.setAttribute("title", href);
    a.classList.add("gstack-bar2-ext-link");
    a.classList.remove("external-link");
    const label = ((_b2 = a.textContent) != null ? _b2 : "").trim();
    if (label !== href) {
      const shown = doc.createElement("span");
      shown.className = "gstack-bar2-ext-url";
      shown.textContent = ` (${href})`;
      a.appendChild(shown);
    }
    a.after(makeOpenButton(doc, href, open, "\u2197"));
  });
  root.querySelectorAll("*").forEach((el) => {
    for (const attr of URL_ATTRS) {
      const v = el.getAttribute(attr);
      if (v !== null && (attr !== "src" || !isSafeMediaSrc(v)))
        el.removeAttribute(attr);
    }
    const style = el.getAttribute("style");
    if (style && /url\s*\(|@import|expression\s*\(/i.test(style))
      el.removeAttribute("style");
    for (const a of [...el.attributes])
      if (/^on/i.test(a.name))
        el.removeAttribute(a.name);
  });
  return count;
}

// src/chat/ask-ui.ts
function formatAnswers(specs, answers) {
  return specs.map((s, i) => `**Q: ${s.question}**
A: ${answers[i] || "(no answer)"}`).join("\n\n");
}
var formSeq = 0;
function renderAskForm(parent, asks, opts) {
  const formId = `gstack-ask-${++formSeq}`;
  const askContainer = parent.createDiv({ cls: "gstack-bar2-ask" });
  askContainer.setAttribute("role", "form");
  askContainer.setAttribute("aria-label", asks.length > 1 ? "Questions from the assistant" : "Question from the assistant");
  askContainer.createDiv({
    cls: "gstack-bar2-ask-header",
    text: asks.length > 1 ? `${asks.length} questions` : "1 question"
  });
  const specs = asks.map(parseAskBody);
  const readers = [];
  let firstFocusable = null;
  const submit = async () => doSubmit();
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const isText = spec.type === "text";
    const row = askContainer.createEl(isText ? "div" : "fieldset", { cls: `gstack-bar2-ask-row gstack-bar2-ask-${spec.type}` });
    const qEl = row.createEl(isText ? "div" : "legend", { cls: "gstack-bar2-ask-question" });
    qEl.id = `${formId}-q${i}`;
    void Promise.resolve(import_obsidian5.MarkdownRenderer.render(opts.app, defangMarkdown(spec.question), qEl, opts.sourcePath, opts.component)).then(() => neutralizeRendered(qEl)).catch(() => void 0);
    if (isText) {
      const ta = row.createEl("textarea", { cls: "gstack-bar2-ask-input" });
      ta.setAttribute("aria-labelledby", qEl.id);
      ta.rows = 1;
      ta.placeholder = "Your answer\u2026 (Enter to send, Shift+Enter for newline)";
      ta.addEventListener("input", () => {
        ta.style.height = "auto";
        ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
      });
      ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          void submit();
        }
      });
      readers.push(() => ta.value.trim());
      if (!firstFocusable)
        firstFocusable = ta;
      continue;
    }
    const groupName = `${formId}-${i}`;
    const optionsList = row.createDiv({ cls: "gstack-bar2-ask-options" });
    const aiOtherIdx = spec.options.findIndex((o) => isOtherLikeOption(o));
    const aiHasOther = aiOtherIdx !== -1;
    const showOtherRow = !aiHasOther && spec.allowOther;
    const inputs = [];
    let aiOtherInput = null;
    for (let oi = 0; oi < spec.options.length; oi++) {
      const opt = spec.options[oi];
      const id = `${groupName}-${oi}`;
      const isAiOther = oi === aiOtherIdx;
      const optionRow = optionsList.createEl("label", {
        cls: "gstack-bar2-ask-option" + (isAiOther ? " gstack-bar2-ask-option-other" : "")
      });
      optionRow.setAttribute("for", id);
      const input = optionRow.createEl("input");
      input.type = spec.type === "single" ? "radio" : "checkbox";
      input.name = groupName;
      input.value = opt;
      input.id = id;
      optionRow.createEl("span", { text: opt, cls: "gstack-bar2-ask-option-label" });
      inputs.push(input);
      if (isAiOther)
        aiOtherInput = input;
      if (!firstFocusable)
        firstFocusable = input;
    }
    let otherInput = aiOtherInput;
    let otherText = null;
    if (aiHasOther || showOtherRow) {
      if (showOtherRow) {
        const id = `${groupName}-other`;
        const otherRow = optionsList.createEl("label", { cls: "gstack-bar2-ask-option gstack-bar2-ask-option-other" });
        otherRow.setAttribute("for", id);
        otherInput = otherRow.createEl("input");
        otherInput.type = spec.type === "single" ? "radio" : "checkbox";
        otherInput.name = groupName;
        otherInput.value = "__other__";
        otherInput.id = id;
        otherRow.createEl("span", { text: "Other", cls: "gstack-bar2-ask-option-label" });
      }
      const otherTextWrap = optionsList.createDiv({ cls: "gstack-bar2-ask-other-input-wrap" });
      const ot = otherTextWrap.createEl("textarea", { cls: "gstack-bar2-ask-input gstack-bar2-ask-other-input" });
      otherText = ot;
      ot.rows = 1;
      ot.placeholder = "Type your answer\u2026 (Enter to send)";
      otherTextWrap.style.display = "none";
      const syncOther = () => {
        const show = !!(otherInput == null ? void 0 : otherInput.checked);
        otherTextWrap.style.display = show ? "" : "none";
        if (show)
          ot.focus();
      };
      otherInput == null ? void 0 : otherInput.addEventListener("change", syncOther);
      if (spec.type === "single") {
        for (const inp of inputs)
          if (inp !== otherInput)
            inp.addEventListener("change", syncOther);
      }
      ot.addEventListener("input", () => {
        ot.style.height = "auto";
        ot.style.height = Math.min(ot.scrollHeight, 120) + "px";
      });
      ot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          void submit();
        }
      });
    }
    for (const inp of [...inputs, ...otherInput && !inputs.includes(otherInput) ? [otherInput] : []]) {
      inp.addEventListener("keydown", (e) => {
        if (e.key !== "Enter")
          return;
        e.preventDefault();
        if (inp.type === "checkbox") {
          inp.checked = !inp.checked;
          inp.dispatchEvent(new Event("change", { bubbles: true }));
          return;
        }
        void submit();
      });
    }
    const finalOther = otherInput;
    const finalOtherText = otherText;
    readers.push(() => {
      var _a, _b;
      const picked = [];
      for (const inp of inputs) {
        if (!inp.checked)
          continue;
        if (inp === aiOtherInput) {
          const txt = (_a = finalOtherText == null ? void 0 : finalOtherText.value.trim()) != null ? _a : "";
          picked.push(txt ? `${inp.value}: ${txt}` : inp.value);
        } else {
          picked.push(inp.value);
        }
      }
      if (!aiHasOther && showOtherRow && (finalOther == null ? void 0 : finalOther.checked)) {
        const otherVal = (_b = finalOtherText == null ? void 0 : finalOtherText.value.trim()) != null ? _b : "";
        picked.push(otherVal ? `Other: ${otherVal}` : "Other");
      }
      return picked.join("; ");
    });
  }
  const errorEl = askContainer.createDiv({ cls: "gstack-bar2-ask-error" });
  errorEl.setAttribute("role", "alert");
  errorEl.style.display = "none";
  const submitBtn = askContainer.createEl("button", { cls: "gstack-bar2-ask-submit", text: "Send answers" });
  const setDisabled = (d) => {
    submitBtn.disabled = d;
    askContainer.querySelectorAll("input, textarea").forEach((el) => {
      el.disabled = d;
    });
  };
  const doSubmit = async () => {
    if (submitBtn.disabled)
      return;
    const answers = readers.map((r) => r());
    if (answers.every((a) => !a)) {
      errorEl.textContent = specs.length > 1 ? "Answer at least one question before sending." : "Type or pick an answer before sending.";
      errorEl.style.display = "";
      firstFocusable == null ? void 0 : firstFocusable.focus();
      return;
    }
    errorEl.style.display = "none";
    const answerText = formatAnswers(specs, answers);
    setDisabled(true);
    let sent = false;
    try {
      sent = await opts.onSubmit(answerText);
    } finally {
      if (!sent)
        setDisabled(false);
    }
  };
  submitBtn.addEventListener("click", () => void doSubmit());
  setTimeout(() => firstFocusable == null ? void 0 : firstFocusable.focus(), 50);
}

// src/providers/platform.ts
var obsidian = __toESM(require("obsidian"));
function isDesktop() {
  try {
    const platform = obsidian.Platform;
    return (platform == null ? void 0 : platform.isDesktop) !== false;
  } catch (e) {
    return true;
  }
}
function cliUnavailableOnMobile(provider) {
  return new Error(
    `The ${provider} provider needs Obsidian Desktop (it runs a program on your computer) and cannot be used on mobile. Pick an API provider such as Claude, OpenAI, Gemini or Grok in Settings \u2192 ogstack.`
  );
}

// src/providers/transport.ts
var obsidian2 = __toESM(require("obsidian"));
var compatOrigins = /* @__PURE__ */ new Map();
function originOf(urlOrOrigin) {
  try {
    return new URL(urlOrOrigin).origin;
  } catch (e) {
    return urlOrOrigin;
  }
}
function getRequestUrl() {
  try {
    const fn = obsidian2.requestUrl;
    return typeof fn === "function" ? fn : null;
  } catch (e) {
    return null;
  }
}
function newAbortError() {
  const err2 = new Error("aborted");
  err2.name = "AbortError";
  return err2;
}
function looksBlocked(err2, signal) {
  if ((signal == null ? void 0 : signal.aborted) || isAbortError(err2))
    return false;
  return !!err2 && typeof err2 === "object" && err2.name === "TypeError";
}
function headerValue(headers, name) {
  if (!headers)
    return void 0;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key ? headers[key] : void 0;
}
async function viaRequestUrl(requestUrl5, url, init) {
  var _a;
  const signal = init.signal;
  if (signal == null ? void 0 : signal.aborted)
    throw newAbortError();
  const pending = requestUrl5({
    url,
    method: (_a = init.method) != null ? _a : "GET",
    headers: init.headers,
    body: init.body,
    contentType: headerValue(init.headers, "content-type"),
    throw: false
    // an HTTP error status comes back as a normal result, like fetch
  });
  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(newAbortError());
    signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
  });
  aborted.catch(() => {
  });
  pending.catch(() => {
  });
  let res;
  try {
    res = await (signal ? Promise.race([pending, aborted]) : pending);
  } finally {
    if (onAbort)
      signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
  }
  if (signal == null ? void 0 : signal.aborted)
    throw newAbortError();
  const status = res.status;
  if (!Number.isInteger(status) || status < 200 || status > 599) {
    throw new TypeError(`Unexpected HTTP status ${String(status)} from requestUrl`);
  }
  let text = "";
  try {
    text = typeof res.text === "string" ? res.text : "";
  } catch (e) {
  }
  const nullBody = status === 204 || status === 205 || status === 304;
  return new Response(nullBody ? null : text, { status, headers: res.headers });
}
async function transportFetch(url, init = {}, hooks = {}) {
  var _a, _b;
  const signal = init.signal;
  if (signal == null ? void 0 : signal.aborted)
    throw newAbortError();
  const origin = originOf(url);
  const requestUrl5 = getRequestUrl();
  if (requestUrl5 && compatOrigins.has(origin)) {
    (_a = hooks.onCompatibility) == null ? void 0 : _a.call(hooks);
    return viaRequestUrl(requestUrl5, url, init);
  }
  try {
    return await fetch(url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal
    });
  } catch (err2) {
    if (!requestUrl5 || !looksBlocked(err2, signal))
      throw err2;
    (_b = hooks.onCompatibility) == null ? void 0 : _b.call(hooks);
    let response;
    try {
      response = await viaRequestUrl(requestUrl5, url, init);
    } catch (second) {
      if ((signal == null ? void 0 : signal.aborted) || isAbortError(second))
        throw newAbortError();
      throw err2;
    }
    compatOrigins.set(origin, true);
    return response;
  }
}

// src/providers/retry.ts
var RETRYABLE_STATUSES = /* @__PURE__ */ new Set([429, 500, 502, 503, 504, 529]);
async function retryLoop(attempt, options = {}) {
  var _a, _b, _c, _d, _e;
  const maxRetries = (_a = options.maxRetries) != null ? _a : 3;
  const base = (_b = options.baseDelayMs) != null ? _b : 1e3;
  const maxDelay = (_c = options.maxDelayMs) != null ? _c : 1e4;
  const maxRetryAfter = (_d = options.maxRetryAfterMs) != null ? _d : 3e4;
  const random = (_e = options.random) != null ? _e : Math.random;
  const signal = options.signal;
  let timeouts = 0;
  for (let n = 0; n <= maxRetries; n++) {
    if (signal == null ? void 0 : signal.aborted)
      throw new ProviderAbortError();
    let response;
    try {
      response = await attempt(n);
    } catch (err2) {
      if ((signal == null ? void 0 : signal.aborted) || isAbortError(err2) && !(err2 instanceof ProviderTimeoutError)) {
        throw err2 instanceof ProviderAbortError ? err2 : new ProviderAbortError();
      }
      if (err2 instanceof ProviderTimeoutError) {
        if (n === maxRetries || ++timeouts > 1)
          throw err2;
      } else if (err2 && typeof err2 === "object" && typeof err2.status === "number") {
        throw err2;
      } else {
        const detail = err2 instanceof Error ? err2.message : String(err2);
        if (n === maxRetries)
          throw new ProviderNetworkError(detail);
      }
      await sleep(backoff(n, base, maxDelay, random), signal);
      continue;
    }
    if (response.ok || !RETRYABLE_STATUSES.has(response.status) || n === maxRetries) {
      return response;
    }
    const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
    try {
      await response.text();
    } catch (e) {
    }
    const wait = retryAfter !== null ? Math.min(retryAfter, maxRetryAfter) : backoff(n, base, maxDelay, random);
    await sleep(wait, signal);
  }
  throw new ProviderNetworkError("retry loop exhausted");
}
async function fetchWithRetry(url, init, options = {}) {
  return retryLoop(
    () => {
      var _a, _b;
      return transportFetch(url, {
        method: init.method,
        headers: init.headers,
        body: typeof init.body === "string" ? init.body : void 0,
        signal: (_b = (_a = options.signal) != null ? _a : init.signal) != null ? _b : void 0
      });
    },
    options
  );
}
function backoff(n, base, max, random) {
  const ceiling = Math.min(max, base * 2 ** n);
  return Math.round(ceiling * (0.5 + random() * 0.5));
}
function parseRetryAfter(header, now = Date.now()) {
  if (!header)
    return null;
  const trimmed = header.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed))
    return Math.round(parseFloat(trimmed) * 1e3);
  const date = Date.parse(trimmed);
  if (!isNaN(date))
    return Math.max(0, date - now);
  return null;
}
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal == null ? void 0 : signal.aborted) {
      reject(new ProviderAbortError());
      return;
    }
    const t = setTimeout(() => {
      signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new ProviderAbortError());
    };
    signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
  });
}

// src/providers/stream-core.ts
var DEFAULT_IDLE_TIMEOUT_MS = 6e4;
var DEFAULT_TOTAL_TIMEOUT_MS = 6e5;
var TimeoutGuard = class {
  constructor(ctl, idleMs, totalMs) {
    this.ctl = ctl;
    this.idleMs = idleMs;
    this.totalMs = totalMs;
    this.reason = null;
    this.stopped = false;
    this.totalTimer = setTimeout(() => this.fire("total"), totalMs);
    this.touch();
  }
  /** Call whenever the provider shows signs of life. */
  touch() {
    if (this.stopped)
      return;
    if (this.idleTimer)
      clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.fire("idle"), this.idleMs);
  }
  /**
   * Pause the idle timer while a non-streaming (requestUrl) request is in
   * flight: nothing can arrive until the whole reply is ready. The total cap
   * still applies, and the next touch() re-arms the idle timer.
   */
  suspendIdle() {
    if (this.idleTimer)
      clearTimeout(this.idleTimer);
    this.idleTimer = void 0;
  }
  stop() {
    this.stopped = true;
    if (this.idleTimer)
      clearTimeout(this.idleTimer);
    if (this.totalTimer)
      clearTimeout(this.totalTimer);
  }
  fire(kind) {
    if (this.stopped)
      return;
    this.reason = kind;
    this.stop();
    this.ctl.abort();
  }
  error() {
    return this.reason ? new ProviderTimeoutError(this.reason, this.reason === "idle" ? this.idleMs : this.totalMs) : null;
  }
};
async function openStream(spec) {
  var _a, _b, _c, _d, _e, _f;
  const idleMs = (_b = (_a = spec.timeouts) == null ? void 0 : _a.idleMs) != null ? _b : DEFAULT_IDLE_TIMEOUT_MS;
  const totalMs = (_d = (_c = spec.timeouts) == null ? void 0 : _c.totalMs) != null ? _d : DEFAULT_TOTAL_TIMEOUT_MS;
  let current;
  const attempt = async () => {
    var _a2, _b2, _c2;
    current == null ? void 0 : current.dispose();
    const ctl = new AbortController();
    const guard = new TimeoutGuard(ctl, idleMs, totalMs);
    const onCaller = () => ctl.abort();
    (_a2 = spec.signal) == null ? void 0 : _a2.addEventListener("abort", onCaller, { once: true });
    const dispose = () => {
      var _a3;
      guard.stop();
      (_a3 = spec.signal) == null ? void 0 : _a3.removeEventListener("abort", onCaller);
    };
    current = { ctl, guard, dispose };
    if ((_b2 = spec.signal) == null ? void 0 : _b2.aborted)
      ctl.abort();
    try {
      return await transportFetch(
        spec.url,
        {
          method: "POST",
          headers: spec.headers,
          body: JSON.stringify(spec.body),
          signal: ctl.signal
        },
        { onCompatibility: () => guard.suspendIdle() }
      );
    } catch (err2) {
      dispose();
      const t = guard.error();
      if (t)
        throw t;
      if (((_c2 = spec.signal) == null ? void 0 : _c2.aborted) || isAbortError(err2))
        throw new ProviderAbortError();
      throw err2;
    }
  };
  let response;
  try {
    response = await retryLoop(attempt, {
      ...spec.retry,
      maxRetries: spec.maxRetries,
      signal: spec.signal
    });
  } catch (err2) {
    current == null ? void 0 : current.dispose();
    throw err2;
  }
  const state = current;
  if (!state)
    throw new ProviderStreamError("No request was made.");
  if (!response.ok) {
    let body = "";
    try {
      body = await response.text();
    } catch (e) {
    }
    const timeout = state.guard.error();
    state.dispose();
    if (timeout)
      throw timeout;
    if ((_e = spec.signal) == null ? void 0 : _e.aborted)
      throw new ProviderAbortError();
    throw new ProviderHttpError(response.status, body);
  }
  const reader = (_f = response.body) == null ? void 0 : _f.getReader();
  if (!reader) {
    state.dispose();
    throw new ProviderStreamError("The provider returned an empty response.");
  }
  return {
    response,
    reader,
    ctl: state.ctl,
    guard: state.guard,
    abortError: () => {
      var _a2;
      return (_a2 = state.guard.error()) != null ? _a2 : new ProviderAbortError();
    },
    dispose: state.dispose
  };
}
function newFrameStats() {
  return { frames: 0, malformed: 0 };
}
function parseLine(line, format, stats) {
  let data;
  if (format === "sse") {
    if (!line.startsWith("data:"))
      return void 0;
    data = line.slice(5);
    if (data.startsWith(" "))
      data = data.slice(1);
    data = data.trim();
  } else {
    data = line.trim();
  }
  if (!data)
    return void 0;
  if (data === "[DONE]")
    return { kind: "done" };
  try {
    const json = JSON.parse(data);
    stats.frames++;
    return { kind: "json", json };
  } catch (e) {
    stats.malformed++;
    stats.lastMalformed = data.slice(0, 120);
    return void 0;
  }
}
async function* readFrames(handle, format, stats = newFrameStats()) {
  var _a;
  const { reader, ctl, guard } = handle;
  const decoder = new TextDecoder();
  let buffer = "";
  const aborted = new Promise((_, reject) => {
    const on = () => reject(handle.abortError());
    if (ctl.signal.aborted)
      on();
    else
      ctl.signal.addEventListener("abort", on, { once: true });
  });
  aborted.catch(() => {
  });
  try {
    while (true) {
      if (ctl.signal.aborted)
        throw handle.abortError();
      const pending = reader.read();
      pending.catch(() => {
      });
      const { done, value } = await Promise.race([pending, aborted]);
      guard.touch();
      if (done) {
        buffer += decoder.decode();
        const last = parseLine(buffer, format, stats);
        buffer = "";
        if (last)
          yield last;
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r\n|\n|\r/);
      buffer = (_a = lines.pop()) != null ? _a : "";
      for (const line of lines) {
        const frame = parseLine(line, format, stats);
        if (frame)
          yield frame;
      }
    }
  } finally {
    try {
      void reader.cancel().catch(() => {
      });
    } catch (e) {
    }
    try {
      reader.releaseLock();
    } catch (e) {
    }
    handle.dispose();
  }
}
function mergeUsage(a, b) {
  const out = { ...a != null ? a : {} };
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"]) {
    if (typeof b[k] === "number")
      out[k] = b[k];
  }
  return out;
}
async function* runTextStream(spec) {
  var _a, _b, _c;
  let stopReported = false;
  let usageReported = false;
  let usage;
  const reportStop = (info) => {
    var _a2, _b2;
    if (stopReported)
      return;
    stopReported = true;
    try {
      (_b2 = (_a2 = spec.request).onStop) == null ? void 0 : _b2.call(_a2, info);
    } catch (e) {
    }
  };
  const reportUsage = () => {
    var _a2, _b2;
    if (usageReported || !usage)
      return;
    usageReported = true;
    try {
      (_b2 = (_a2 = spec.request).onUsage) == null ? void 0 : _b2.call(_a2, usage);
    } catch (e) {
    }
  };
  const stats = newFrameStats();
  let stop;
  let sawDone = false;
  let textChars = 0;
  try {
    const handle = await openStream(spec.http);
    for await (const frame of readFrames(handle, spec.format, stats)) {
      if (frame.kind === "done") {
        sawDone = true;
        break;
      }
      const chunk = spec.parse(frame.json);
      if (!chunk)
        continue;
      if (chunk.usage)
        usage = mergeUsage(usage, chunk.usage);
      if (chunk.error)
        throw new ProviderStreamError(chunk.error.message, chunk.error.code);
      if (chunk.text) {
        textChars += chunk.text.length;
        yield chunk.text;
      }
      if (chunk.stop)
        stop = chunk.stop;
      if (chunk.terminal)
        break;
    }
    if (stats.malformed > 0 && stats.frames === 0) {
      throw new ProviderStreamError(
        `The provider sent a response ogstack could not read (${(_a = stats.lastMalformed) != null ? _a : "not JSON"}).`
      );
    }
    let info = stop != null ? stop : sawDone && spec.doneImpliesComplete ? { reason: "complete" } : { reason: "unknown", message: "The stream ended without a stop signal; the reply may be cut off." };
    if (stats.malformed > 0) {
      const note = `${stats.malformed} unreadable stream line(s) were skipped.`;
      info = { ...info, message: info.message ? `${info.message} ${note}` : note };
    }
    if (textChars === 0 && (info.reason === "unknown" || spec.requireText && info.reason === "complete")) {
      const message = (_b = info.message) != null ? _b : "The provider returned an empty reply.";
      reportUsage();
      reportStop(info.reason === "unknown" ? info : { reason: "error", message });
      throw new ProviderStreamError(message);
    }
    if (info.reason === "error") {
      reportUsage();
      reportStop(info);
      throw new ProviderStreamError((_c = info.message) != null ? _c : "The provider ended the reply with an error.");
    }
    reportUsage();
    reportStop(info);
  } catch (err2) {
    reportUsage();
    reportStop({
      reason: isAbortError(err2) ? "aborted" : "error",
      message: isAbortError(err2) ? void 0 : describeProviderError(err2)
    });
    throw err2;
  } finally {
    reportUsage();
    reportStop({ reason: "aborted", message: "Reading stopped before the reply finished." });
  }
}
function chatMessages(request) {
  var _a;
  return request.messages ? request.messages.map((m) => ({ role: m.role, content: m.content })) : [{ role: "user", content: (_a = request.userMessage) != null ? _a : "" }];
}

// src/providers/claude.ts
var CLAUDE_URL = "https://api.anthropic.com/v1/messages";
var DEFAULT_MAX_OUTPUT_TOKENS = 8192;
function claudeStop(stopReason) {
  switch (stopReason) {
    case void 0:
    case "end_turn":
    case "stop_sequence":
    case "tool_use":
    case "pause_turn":
      return { reason: "complete" };
    case "max_tokens":
      return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
    case "model_context_window_exceeded":
      return { reason: "max_tokens", message: "The reply hit the model's context window and was cut off." };
    case "refusal":
      return { reason: "complete", message: "The model declined to answer (refusal)." };
    default:
      return { reason: "unknown", message: `Unrecognised stop reason "${stopReason}".` };
  }
}
function claudeUsage(u) {
  if (!u || typeof u !== "object")
    return void 0;
  const r = u;
  const out = {};
  if (typeof r.input_tokens === "number")
    out.inputTokens = r.input_tokens;
  if (typeof r.output_tokens === "number")
    out.outputTokens = r.output_tokens;
  if (typeof r.cache_read_input_tokens === "number")
    out.cacheReadTokens = r.cache_read_input_tokens;
  if (typeof r.cache_creation_input_tokens === "number")
    out.cacheWriteTokens = r.cache_creation_input_tokens;
  return Object.keys(out).length ? out : void 0;
}
function streamErrorOf(evt) {
  var _a;
  const e = (_a = evt.error) != null ? _a : {};
  return { message: e.message || "The provider reported an error.", code: e.type };
}
var ClaudeProvider = class {
  constructor(apiKey, model, opts = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.opts = opts;
  }
  maxTokens(requested) {
    var _a;
    return (_a = requested != null ? requested : this.opts.maxOutputTokens) != null ? _a : DEFAULT_MAX_OUTPUT_TOKENS;
  }
  // `anthropic-dangerous-direct-browser-access` lets Anthropic accept the call
  // from a browser-like origin (Obsidian's renderer). Defensive for audit A8;
  // whether the call is blocked without it has not been verified live.
  headers() {
    return {
      "Content-Type": "application/json",
      "x-api-key": this.apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    };
  }
  // The system prompt (and tool list) repeat on every turn of a chat or agent
  // loop, so mark them cacheable (A65). Too-short prompts are simply not cached.
  systemBlocks(systemPrompt) {
    if (!systemPrompt)
      return void 0;
    return [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }];
  }
  cachedTools(tools) {
    if (tools.length === 0)
      return void 0;
    return tools.map(
      (t, i) => i === tools.length - 1 ? { ...t, cache_control: { type: "ephemeral" } } : { ...t }
    );
  }
  body(systemPrompt, messages, maxTokens, tools, stream) {
    const body = {
      model: this.model,
      max_tokens: maxTokens,
      messages
    };
    const system = this.systemBlocks(systemPrompt);
    if (system)
      body.system = system;
    const t = tools ? this.cachedTools(tools) : void 0;
    if (t)
      body.tools = t;
    if (stream)
      body.stream = true;
    return body;
  }
  // Streaming completion with optional tools. Yields structured events so the
  // agent loop can render text deltas live AND collect full tool_use blocks
  // (which arrive as input_json_delta chunks that we re-assemble).
  //
  // Abort -> throws ProviderAbortError; idle/total timeout -> ProviderTimeoutError;
  // non-2xx -> ProviderHttpError. In-stream errors and a stream that ends without
  // message_stop come back as `{type:"error"}` events (no `stop` event follows).
  async *streamWithTools(systemPrompt, messages, tools, signal) {
    var _a;
    const handle = await openStream({
      url: CLAUDE_URL,
      headers: this.headers(),
      body: this.body(systemPrompt, messages, this.maxTokens(), tools, true),
      signal,
      timeouts: this.opts.timeouts,
      maxRetries: this.opts.maxRetries
    });
    const blocks = {};
    let stopReason = "end_turn";
    let usage;
    let sawStop = false;
    const stats = newFrameStats();
    const usageEvent = () => usage ? { type: "usage", usage } : void 0;
    for await (const frame of readFrames(handle, "sse", stats)) {
      if (frame.kind === "done")
        break;
      const evt = frame.json;
      const type = evt.type;
      if (type === "message_start") {
        const u = claudeUsage((_a = evt.message) == null ? void 0 : _a.usage);
        if (u)
          usage = mergeUsage(usage, u);
      } else if (type === "content_block_start") {
        const idx = evt.index;
        const cb = evt.content_block;
        if (cb.type === "text") {
          blocks[idx] = { type: "text", partialJson: "" };
        } else if (cb.type === "tool_use") {
          blocks[idx] = { type: "tool_use", id: cb.id, name: cb.name, partialJson: "" };
        }
      } else if (type === "content_block_delta") {
        const idx = evt.index;
        const delta = evt.delta;
        const block = blocks[idx];
        if (!block)
          continue;
        if (delta.type === "text_delta" && typeof delta.text === "string") {
          yield { type: "text", text: delta.text };
        } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
          block.partialJson += delta.partial_json;
        }
      } else if (type === "content_block_stop") {
        const idx = evt.index;
        const block = blocks[idx];
        if ((block == null ? void 0 : block.type) === "tool_use" && block.id && block.name) {
          let input = {};
          let ok = true;
          try {
            input = block.partialJson ? JSON.parse(block.partialJson) : {};
          } catch (e) {
            ok = false;
          }
          if (!ok) {
            const u = usageEvent();
            if (u)
              yield u;
            yield { type: "error", message: `The model's "${block.name}" tool call was cut off or malformed.` };
            return;
          }
          yield { type: "tool_use", id: block.id, name: block.name, input };
        }
        delete blocks[idx];
      } else if (type === "message_delta") {
        const delta = evt.delta;
        if (delta == null ? void 0 : delta.stop_reason)
          stopReason = delta.stop_reason;
        const u = claudeUsage(evt.usage);
        if (u)
          usage = mergeUsage(usage, u);
      } else if (type === "message_stop") {
        sawStop = true;
        const u = usageEvent();
        if (u)
          yield u;
        yield { type: "stop", stopReason };
        return;
      } else if (type === "error") {
        const e = streamErrorOf(evt);
        const u = usageEvent();
        if (u)
          yield u;
        yield { type: "error", message: e.code ? `${e.code}: ${e.message}` : e.message };
        return;
      }
    }
    if (!sawStop) {
      const u = usageEvent();
      if (u)
        yield u;
      yield { type: "error", message: "The stream ended before the reply was complete." };
    }
  }
  // Non-streaming completion with optional tools. Kept for unit tests and as a
  // fallback path; the agent loop uses streamWithTools.
  async complete(systemPrompt, messages, tools, signal) {
    const response = await fetchWithRetry(
      CLAUDE_URL,
      {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(this.body(systemPrompt, messages, this.maxTokens(), tools, false))
      },
      { signal, maxRetries: this.opts.maxRetries }
    );
    if (!response.ok) {
      const errBody = await response.text();
      throw new ProviderHttpError(response.status, errBody);
    }
    const json = await response.json();
    return { stopReason: json.stop_reason, content: json.content };
  }
  async *stream(request) {
    let stopReason;
    const parse = (json) => {
      var _a;
      const p = json;
      switch (p.type) {
        case "message_start": {
          const usage = claudeUsage((_a = p.message) == null ? void 0 : _a.usage);
          return usage ? { usage } : void 0;
        }
        case "content_block_delta": {
          const delta = p.delta;
          if ((delta == null ? void 0 : delta.type) === "text_delta" && typeof delta.text === "string")
            return { text: delta.text };
          return void 0;
        }
        case "message_delta": {
          const delta = p.delta;
          if (delta == null ? void 0 : delta.stop_reason)
            stopReason = delta.stop_reason;
          const usage = claudeUsage(p.usage);
          return usage ? { usage } : void 0;
        }
        case "message_stop":
          return { stop: claudeStop(stopReason), terminal: true };
        case "error":
          return { error: streamErrorOf(p) };
        default:
          return void 0;
      }
    };
    yield* runTextStream({
      http: {
        url: CLAUDE_URL,
        headers: this.headers(),
        body: this.body(
          request.systemPrompt,
          chatMessages(request),
          this.maxTokens(request.maxOutputTokens),
          void 0,
          true
        ),
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries
      },
      format: "sse",
      parse,
      request
    });
  }
};

// src/providers/cli.ts
var BINARY_NAMES = {
  "claude-cli": "claude",
  "codex-cli": "codex",
  "gemini-cli": "gemini"
};
var CLI_LABELS = {
  "claude-cli": "Claude Code CLI",
  "codex-cli": "Codex CLI",
  "gemini-cli": "Gemini CLI"
};
var INSTALL_HINTS = {
  "claude-cli": "npm install -g @anthropic-ai/claude-code",
  "codex-cli": "npm install -g @openai/codex",
  "gemini-cli": "npm install -g @google/gemini-cli"
};
var MAX_CLI_PATH_LENGTH = 1024;
var MODEL_NAME_RX = /^[a-zA-Z0-9._:\-/]{1,80}$/;
function isSafeCliPath(path) {
  if (typeof path !== "string")
    return false;
  if (path.length === 0)
    return true;
  if (path.length > MAX_CLI_PATH_LENGTH)
    return false;
  return !/[\0\r\n]/.test(path);
}
function isSafeModelName(model) {
  if (typeof model !== "string")
    return false;
  if (model.length === 0)
    return true;
  return MODEL_NAME_RX.test(model);
}
function nodeRequire() {
  var _a;
  if (typeof require !== "undefined")
    return require;
  const w = typeof window !== "undefined" ? window : {};
  return (_a = w.require) != null ? _a : null;
}
function getChildProcess() {
  const req = nodeRequire();
  if (!req || !isDesktop())
    throw new Error("Node.js child_process is not available in this Obsidian build");
  try {
    return req("child_process");
  } catch (e) {
    throw new Error("Node.js child_process is not available in this Obsidian build");
  }
}
function binaryExistsOnPath(name) {
  const req = nodeRequire();
  if (!req)
    return true;
  let fs;
  try {
    fs = req("fs");
  } catch (e) {
    return true;
  }
  const resolved = resolveBinary(name);
  if (resolved === name && !name.includes("/") && !name.includes("\\"))
    return false;
  try {
    return fs.existsSync(resolved);
  } catch (e) {
    return false;
  }
}
function resolveBinary(binary) {
  var _a, _b, _c, _d;
  const req = nodeRequire();
  if (!req)
    return binary;
  let fs;
  let path;
  try {
    fs = req("fs");
    path = req("path");
  } catch (e) {
    return binary;
  }
  if (path.isAbsolute(binary) || binary.includes("/") || binary.includes("\\")) {
    if (fs.existsSync(binary))
      return binary;
    if (typeof process !== "undefined" && process.platform === "win32") {
      const exts2 = ((_a = process.env.PATHEXT) != null ? _a : ".COM;.EXE;.BAT;.CMD").split(";");
      for (const ext of exts2) {
        const candidate = binary + ext;
        if (fs.existsSync(candidate))
          return candidate;
      }
    }
    return binary;
  }
  if (typeof process === "undefined")
    return binary;
  const pathSep = process.platform === "win32" ? ";" : ":";
  const dirs = ((_c = (_b = process.env.PATH) != null ? _b : process.env.Path) != null ? _c : "").split(pathSep).filter(Boolean);
  const exts = process.platform === "win32" ? ((_d = process.env.PATHEXT) != null ? _d : ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, binary + ext);
      try {
        if (fs.existsSync(candidate))
          return candidate;
      } catch (e) {
      }
    }
  }
  return binary;
}
var ROLE_LINE_RX = /^([ \t]*)(human|assistant)([ \t]*):/gim;
var SYSTEM_TAG_RX = /<(\/?)(system)>/gi;
function neutraliseTranscriptMarkers(text) {
  return text.replace(ROLE_LINE_RX, "$1\\$2$3:").replace(SYSTEM_TAG_RX, "<\\$1$2>");
}
function buildPrompt(req) {
  var _a;
  const parts = [];
  if (req.systemPrompt) {
    parts.push(`<system>
${neutraliseTranscriptMarkers(req.systemPrompt)}
</system>`);
  }
  const turns = req.messages && req.messages.length > 0 ? req.messages : req.userMessage ? [{ role: "user", content: req.userMessage }] : [];
  for (const m of turns) {
    const tag = m.role === "user" ? "Human" : "Assistant";
    parts.push(`

${tag}: ${neutraliseTranscriptMarkers((_a = m.content) != null ? _a : "")}`);
  }
  if (turns.length > 0 && turns[turns.length - 1].role === "user") {
    parts.push("\n\nAssistant:");
  }
  return parts.join("");
}
var CLAUDE_WRITE_TOOLS = ["Edit", "MultiEdit", "Write", "NotebookEdit"];
var CLAUDE_ALWAYS_DENIED = ["Bash", "WebFetch", "WebSearch"];
function claudeDeniedTools(allowWrites) {
  return allowWrites ? [...CLAUDE_ALWAYS_DENIED] : [...CLAUDE_ALWAYS_DENIED, ...CLAUDE_WRITE_TOOLS];
}
function buildArgs(kind, model, allowWrites = false) {
  switch (kind) {
    case "claude-cli":
      return [
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--permission-mode",
        allowWrites ? "acceptEdits" : "default",
        "--disallowedTools",
        claudeDeniedTools(allowWrites).join(","),
        "--strict-mcp-config",
        "--setting-sources",
        "user",
        ...model ? ["--model", model] : []
      ];
    case "codex-cli":
      return [
        "exec",
        "--skip-git-repo-check",
        "--json",
        "--sandbox",
        allowWrites ? "workspace-write" : "read-only",
        ...model ? ["--model", model] : []
      ];
    case "gemini-cli":
      return [
        "-p",
        "--approval-mode",
        allowWrites ? "auto_edit" : "default",
        ...model ? ["--model", model] : []
      ];
  }
}
var BASE_ENV_NAMES = /* @__PURE__ */ new Set([
  // POSIX basics
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TMP",
  "TEMP",
  "TERM",
  "LANG",
  "LANGUAGE",
  "TZ",
  // Proxies and TLS trust (corporate networks)
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  // Node version managers whose shims need their home dir
  "NVM_DIR",
  "NVM_BIN",
  "VOLTA_HOME",
  "ASDF_DIR",
  "ASDF_DATA_DIR",
  // Windows basics
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "HOMEDRIVE",
  "HOMEPATH",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "COMMONPROGRAMFILES",
  "COMMONPROGRAMFILES(X86)",
  "ALLUSERSPROFILE",
  "PUBLIC",
  "OS",
  "PROCESSOR_ARCHITECTURE",
  "NUMBER_OF_PROCESSORS",
  "USERNAME",
  "USERDOMAIN",
  "COMPUTERNAME"
]);
var BASE_ENV_PREFIXES = ["LC_", "XDG_"];
function cliEnvRule(kind, env) {
  const has = (n) => Object.keys(env).some((k) => k.toUpperCase() === n && !!env[k]);
  switch (kind) {
    case "claude-cli": {
      const names = ["CLAUDE_CONFIG_DIR"];
      const prefixes = ["ANTHROPIC_", "CLAUDE_CODE_"];
      if (has("CLAUDE_CODE_USE_BEDROCK"))
        prefixes.push("AWS_");
      if (has("CLAUDE_CODE_USE_VERTEX")) {
        names.push("CLOUD_ML_REGION", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_PROJECT");
        prefixes.push("VERTEX_REGION_");
      }
      return { names, prefixes };
    }
    case "codex-cli":
      return { names: [], prefixes: ["OPENAI_", "CODEX_"] };
    case "gemini-cli":
      return {
        names: ["GOOGLE_API_KEY", "GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION", "GOOGLE_APPLICATION_CREDENTIALS"],
        prefixes: ["GEMINI_", "GOOGLE_GENAI_"]
      };
  }
}
function buildChildEnv(kind, source, opts = {}) {
  var _a, _b;
  const rule = cliEnvRule(kind, source);
  const names = /* @__PURE__ */ new Set([...BASE_ENV_NAMES, ...rule.names]);
  const prefixes = [...BASE_ENV_PREFIXES, ...rule.prefixes];
  const out = {};
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (typeof value !== "string")
      continue;
    const upper = key.toUpperCase();
    if (names.has(upper) || prefixes.some((p) => upper.startsWith(p)))
      out[key] = value;
  }
  if (opts.binaryDir) {
    const sep = opts.platform === "win32" ? ";" : ":";
    const pathKey = (_a = Object.keys(out).find((k) => k.toUpperCase() === "PATH")) != null ? _a : "PATH";
    const current = (_b = out[pathKey]) != null ? _b : "";
    const parts = current.split(sep).filter(Boolean);
    if (!parts.includes(opts.binaryDir))
      out[pathKey] = [opts.binaryDir, ...parts].join(sep);
  }
  out.NO_COLOR = "1";
  if (kind === "claude-cli" && opts.maxOutputTokens && Number.isInteger(opts.maxOutputTokens) && opts.maxOutputTokens > 0) {
    out.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(opts.maxOutputTokens);
  }
  return out;
}
var CMD_META_RX = /([()\][%!^"`<>&|;, *?])/g;
function escapeCmdArgument(arg, doubleEscape = false) {
  let a = String(arg);
  a = a.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
  a = a.replace(/(?=(\\+?)?)\1$/, "$1$1");
  a = `"${a}"`;
  a = a.replace(CMD_META_RX, "^$1");
  if (doubleEscape)
    a = a.replace(CMD_META_RX, "^$1");
  return a;
}
function escapeCmdCommand(command) {
  return command.replace(CMD_META_RX, "^$1");
}
function isWindowsShim(file) {
  return /\.(cmd|bat)$/i.test(file);
}
function buildWindowsShimInvocation(shimPath, args, comspec = "cmd.exe") {
  if (/["%\0\r\n]/.test(shimPath)) {
    throw new Error('CLI path contains a character that cannot be passed safely to cmd.exe (" or %).');
  }
  const command = shimPath.replace(/\//g, "\\");
  const doubleEscape = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(command);
  const line = [escapeCmdCommand(command), ...args.map((a) => escapeCmdArgument(a, doubleEscape))].join(" ");
  return { file: comspec, args: ["/d", "/s", "/c", `"${line}"`], windowsVerbatimArguments: true };
}
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var str = (v) => typeof v === "string" ? v : void 0;
var num = (v) => typeof v === "number" && Number.isFinite(v) ? v : void 0;
function lineSplitter(onLine) {
  let buf = "";
  return {
    push(chunk) {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        onLine(line);
      }
    },
    flush() {
      if (buf.length > 0) {
        const rest = buf;
        buf = "";
        onLine(rest);
      }
    }
  };
}
function parseJsonLine(line) {
  const t = line.trim();
  if (!t.startsWith("{"))
    return null;
  try {
    const v = JSON.parse(t);
    return isObj(v) ? v : null;
  } catch (e) {
    return null;
  }
}
function createPlainTextParser() {
  return {
    push: (chunk) => chunk ? [chunk] : [],
    flush: () => [],
    fatalError: () => void 0,
    diagnostics: () => [],
    usage: () => void 0,
    stopReason: () => void 0
  };
}
function createClaudeStreamJsonParser() {
  let out = [];
  let emitted = false;
  let sawDeltas = false;
  let needSeparator = false;
  let finalResult;
  let fatal;
  let usage;
  let stop;
  const emit = (text) => {
    if (!text)
      return;
    if (needSeparator && emitted)
      out.push("\n\n");
    needSeparator = false;
    out.push(text);
    emitted = true;
  };
  const onLine = (line) => {
    var _a;
    if (!line.trim())
      return;
    const evt = parseJsonLine(line);
    if (!evt) {
      emit(line + "\n");
      return;
    }
    const type = str(evt.type);
    if (type === "stream_event" && isObj(evt.event)) {
      const e = evt.event;
      const et = str(e.type);
      if (et === "message_start") {
        needSeparator = emitted;
      } else if (et === "content_block_delta" && isObj(e.delta) && e.delta.type === "text_delta") {
        const t = str(e.delta.text);
        if (t) {
          sawDeltas = true;
          emit(t);
        }
      } else if (et === "message_delta" && isObj(e.delta)) {
        const sr = str(e.delta.stop_reason);
        if (sr)
          stop = sr === "max_tokens" ? "max_tokens" : "complete";
      }
    } else if (type === "assistant" && isObj(evt.message)) {
      const msg = evt.message;
      const sr = str(msg.stop_reason);
      if (sr)
        stop = sr === "max_tokens" ? "max_tokens" : "complete";
      if (sawDeltas)
        return;
      const content = Array.isArray(msg.content) ? msg.content : [];
      const text = content.filter((b) => isObj(b) && b.type === "text").map((b) => {
        var _a2;
        return (_a2 = str(b.text)) != null ? _a2 : "";
      }).join("");
      if (text) {
        needSeparator = emitted;
        emit(text);
      }
    } else if (type === "result") {
      const u = evt.usage;
      if (isObj(u)) {
        usage = {
          inputTokens: num(u.input_tokens),
          outputTokens: num(u.output_tokens),
          cacheReadTokens: num(u.cache_read_input_tokens),
          cacheWriteTokens: num(u.cache_creation_input_tokens)
        };
      }
      const subtype = (_a = str(evt.subtype)) != null ? _a : "";
      if (evt.is_error === true || subtype.startsWith("error")) {
        fatal = str(evt.result) || subtype || "the CLI reported an error";
      } else {
        finalResult = str(evt.result);
      }
    }
  };
  const split = lineSplitter(onLine);
  const drain = () => {
    const o = out;
    out = [];
    return o;
  };
  return {
    push(chunk) {
      split.push(chunk);
      return drain();
    },
    flush() {
      split.flush();
      if (!emitted && finalResult)
        emit(finalResult);
      return drain();
    },
    fatalError: () => fatal,
    diagnostics: () => [],
    usage: () => usage,
    stopReason: () => stop
  };
}
var CODEX_MESSAGE_TYPES = /* @__PURE__ */ new Set(["agent_message", "assistant_message"]);
function createCodexJsonParser() {
  let out = [];
  let emitted = false;
  let needSeparator = false;
  let currentDeltaItem = null;
  const deltaItems = /* @__PURE__ */ new Set();
  let legacyDeltaOpen = false;
  let fallback;
  let fatal;
  const diags = [];
  let usage;
  const emit = (text) => {
    if (!text)
      return;
    if (needSeparator && emitted)
      out.push("\n\n");
    needSeparator = false;
    out.push(text);
    emitted = true;
  };
  const startMessage = () => {
    needSeparator = emitted;
  };
  const onLine = (line) => {
    var _a, _b, _c, _d, _e;
    const evt = parseJsonLine(line);
    if (!evt)
      return;
    const type = str(evt.type);
    const item = isObj(evt.item) ? evt.item : void 0;
    const itemType = item ? str(item.type) : void 0;
    const itemId = item ? (_a = str(item.id)) != null ? _a : "" : "";
    if (type === "item.delta" && item && itemType && CODEX_MESSAGE_TYPES.has(itemType)) {
      const d = (_b = str(item.delta)) != null ? _b : str(evt.delta);
      if (d) {
        if (currentDeltaItem !== itemId) {
          startMessage();
          currentDeltaItem = itemId;
        }
        deltaItems.add(itemId);
        emit(d);
      }
      return;
    }
    if (type === "item.completed" && item && itemType && CODEX_MESSAGE_TYPES.has(itemType)) {
      const t = str(item.text);
      if (t && !deltaItems.has(itemId)) {
        startMessage();
        emit(t);
      }
      currentDeltaItem = null;
      return;
    }
    if (type === "item.completed" && itemType === "error") {
      const m = item ? str(item.message) : void 0;
      if (m)
        diags.push(m);
      return;
    }
    if (type === "turn.completed" && isObj(evt.usage)) {
      usage = {
        inputTokens: num(evt.usage.input_tokens),
        outputTokens: num(evt.usage.output_tokens),
        cacheReadTokens: num(evt.usage.cached_input_tokens)
      };
      return;
    }
    if (type === "turn.failed") {
      fatal = (_c = isObj(evt.error) ? str(evt.error.message) : void 0) != null ? _c : "the turn failed";
      return;
    }
    if (type === "error") {
      const m = (_d = str(evt.message)) != null ? _d : isObj(evt.msg) ? str(evt.msg.message) : void 0;
      if (m)
        diags.push(m);
      return;
    }
    if (isObj(evt.msg)) {
      const m = evt.msg;
      const mt = str(m.type);
      if (mt === "agent_message_delta") {
        const d = str(m.delta);
        if (d) {
          if (!legacyDeltaOpen) {
            startMessage();
            legacyDeltaOpen = true;
          }
          emit(d);
        }
      } else if (mt === "agent_message") {
        const t = str(m.message);
        if (legacyDeltaOpen)
          legacyDeltaOpen = false;
        else if (t) {
          startMessage();
          emit(t);
        }
      } else if (mt === "task_complete") {
        const t = str(m.last_agent_message);
        if (t)
          fallback = t;
      } else if (mt === "error") {
        const t = str(m.message);
        if (t)
          diags.push(t);
      }
      return;
    }
    if (item && itemType && /message/i.test(itemType) && !/reasoning/i.test(itemType)) {
      const t = (_e = str(item.text)) != null ? _e : str(item.message);
      if (t)
        fallback = t;
    } else {
      const t = str(evt.last_agent_message);
      if (t)
        fallback = t;
    }
  };
  const split = lineSplitter(onLine);
  const drain = () => {
    const o = out;
    out = [];
    return o;
  };
  return {
    push(chunk) {
      split.push(chunk);
      return drain();
    },
    flush() {
      split.flush();
      if (!emitted && fallback)
        emit(fallback);
      return drain();
    },
    fatalError: () => fatal,
    diagnostics: () => diags,
    usage: () => usage,
    stopReason: () => void 0
  };
}
function createOutputParser(kind) {
  switch (kind) {
    case "claude-cli":
      return createClaudeStreamJsonParser();
    case "codex-cli":
      return createCodexJsonParser();
    case "gemini-cli":
      return createPlainTextParser();
  }
}
var SECRET_RX = /\b(sk-[A-Za-z0-9_-]{8,}|sk-ant-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|xai-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,})\b/g;
var BEARER_RX = /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi;
var STDERR_TAIL_CHARS = 600;
function redactSecrets(text) {
  return text.replace(SECRET_RX, "[redacted]").replace(BEARER_RX, "$1[redacted]");
}
function stderrTail(stderr, max = STDERR_TAIL_CHARS) {
  const cleaned = stderr.split(/\r?\n/).filter((l) => !l.includes("Reading prompt from stdin")).join("\n").trim();
  const tail = cleaned.length > max ? "\u2026" + cleaned.slice(cleaned.length - max) : cleaned;
  return redactSecrets(tail);
}
var UNKNOWN_OPTION_RX = /unknown option|unrecognized option|unknown argument|unexpected argument|invalid value for/i;
var DEFAULT_IDLE_TIMEOUT_MS2 = 18e4;
var DEFAULT_TOTAL_TIMEOUT_MS2 = 9e5;
var DEFAULT_KILL_GRACE_MS = 3e3;
function abortError2() {
  const e = new Error("The operation was aborted.");
  e.name = "AbortError";
  return e;
}
function dirOf2(file) {
  const i = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return i > 0 ? file.slice(0, i) : void 0;
}
var CliProvider = class {
  constructor(kind, model, cliPath, cwd, allowWrites = false, options = {}) {
    this.kind = kind;
    this.model = model;
    this.cliPath = cliPath;
    this.cwd = cwd;
    this.allowWrites = allowWrites;
    this.options = options;
  }
  async *stream(request) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r;
    const label = CLI_LABELS[this.kind];
    const signal = request.signal;
    let stopReported = false;
    const reportStop = (info) => {
      var _a2;
      if (stopReported)
        return;
      stopReported = true;
      try {
        (_a2 = request.onStop) == null ? void 0 : _a2.call(request, info);
      } catch (e) {
      }
    };
    const fail = (body) => {
      reportStop({ reason: "error", message: body });
      return { status: 0, body };
    };
    if (signal == null ? void 0 : signal.aborted) {
      reportStop({ reason: "aborted" });
      throw abortError2();
    }
    let cp;
    try {
      cp = (_a = this.options.childProcess) != null ? _a : getChildProcess();
    } catch (err2) {
      throw fail(err2.message);
    }
    if (!isSafeCliPath(this.cliPath)) {
      throw fail(`Invalid CLI path \u2014 it must be a single line under ${MAX_CLI_PATH_LENGTH} characters. Configure in Settings \u2192 ogstack.`);
    }
    if (!isSafeModelName(this.model)) {
      throw fail(`Unsafe model name "${this.model}" \u2014 allowed: letters, digits, ._:-/`);
    }
    const platform = (_b = this.options.platform) != null ? _b : typeof process !== "undefined" ? process.platform : "";
    const resolve = (_c = this.options.resolveBinary) != null ? _c : resolveBinary;
    const exists = (_d = this.options.binaryExists) != null ? _d : (resolved) => binaryExistsOnPath(resolved);
    const requestedName = this.cliPath || BINARY_NAMES[this.kind];
    const binary = resolve(requestedName);
    const isBareName = !requestedName.includes("/") && !requestedName.includes("\\");
    const looksUnresolved = isBareName && binary === requestedName;
    if (looksUnresolved && !exists(binary, requestedName)) {
      throw fail(
        `Could not find "${requestedName}" on PATH. 

\u2022 Install: run \`${INSTALL_HINTS[this.kind]}\` (or the CLI's own installer) in your terminal.
\u2022 Verify: \`${requestedName} --version\` should work in a fresh terminal.
\u2022 Already installed? Quit and reopen Obsidian \u2014 GUI apps cache PATH at launch on Windows/macOS, so a newly-installed CLI isn't visible until you restart.
\u2022 Custom location: set the absolute path in Settings \u2192 ogstack \u2192 CLI binary path.`
      );
    }
    const cliArgs = buildArgs(this.kind, this.model, this.allowWrites);
    const prompt = buildPrompt(request);
    const isWin = platform === "win32";
    let file = binary;
    let args = cliArgs;
    const spawnOpts = {
      // shell:false (explicit): argv goes straight to the OS, no shell parsing.
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      // POSIX: own process group, so a kill reaches tools the CLI started.
      detached: !isWin,
      env: buildChildEnv(this.kind, (_e = this.options.env) != null ? _e : typeof process !== "undefined" ? process.env : {}, {
        platform,
        binaryDir: binary === requestedName && isBareName ? void 0 : dirOf2(binary),
        maxOutputTokens: request.maxOutputTokens
      })
    };
    if (this.cwd)
      spawnOpts.cwd = this.cwd;
    if (isWin && isWindowsShim(binary)) {
      try {
        const srcEnv = (_f = this.options.env) != null ? _f : typeof process !== "undefined" ? process.env : {};
        const comspecKey = Object.keys(srcEnv).find((k) => k.toUpperCase() === "COMSPEC");
        const comspec = comspecKey ? srcEnv[comspecKey] : void 0;
        const inv = buildWindowsShimInvocation(binary, cliArgs, comspec || "cmd.exe");
        file = inv.file;
        args = inv.args;
        spawnOpts.windowsVerbatimArguments = true;
      } catch (err2) {
        throw fail(err2.message);
      }
    }
    let proc;
    try {
      proc = cp.spawn(file, args, spawnOpts);
    } catch (err2) {
      throw fail(`Failed to start ${label}: ${err2.message}. Run \`${requestedName} --version\` in your terminal to verify the CLI is installed.`);
    }
    const parser = createOutputParser(this.kind);
    const queue = [];
    let done = false;
    let closed = false;
    let aborted = false;
    let timedOut = null;
    let spawnError = null;
    let exitCode = null;
    let exitSignal = null;
    let stderr = "";
    let resolver = null;
    const wake = () => {
      const r = resolver;
      resolver = null;
      r == null ? void 0 : r();
    };
    const processKill = (_g = this.options.processKill) != null ? _g : (pid, sig) => {
      process.kill(pid, sig);
    };
    const killTree = (sig) => {
      const pid = proc.pid;
      if (isWin && typeof pid === "number") {
        try {
          const k = cp.spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { shell: false, windowsHide: true, stdio: "ignore" });
          k.on("error", () => {
            try {
              proc.kill();
            } catch (e) {
            }
          });
        } catch (e) {
          try {
            proc.kill();
          } catch (e2) {
          }
        }
        return;
      }
      if (typeof pid === "number") {
        try {
          processKill(-pid, sig);
          return;
        } catch (e) {
        }
      }
      try {
        proc.kill(sig);
      } catch (e) {
      }
    };
    let graceTimer = null;
    let terminating = false;
    const terminate = () => {
      var _a2;
      if (closed || terminating)
        return;
      terminating = true;
      killTree("SIGTERM");
      graceTimer = setTimeout(() => {
        if (!closed)
          killTree("SIGKILL");
      }, (_a2 = this.options.killGraceMs) != null ? _a2 : DEFAULT_KILL_GRACE_MS);
    };
    const idleMs = (_h = this.options.idleTimeoutMs) != null ? _h : DEFAULT_IDLE_TIMEOUT_MS2;
    const totalMs = (_i = this.options.totalTimeoutMs) != null ? _i : DEFAULT_TOTAL_TIMEOUT_MS2;
    let idleTimer = null;
    const onTimeout = (msg) => {
      if (done)
        return;
      timedOut = msg;
      terminate();
      done = true;
      wake();
    };
    const resetIdle = () => {
      if (idleTimer)
        clearTimeout(idleTimer);
      idleTimer = setTimeout(() => onTimeout(`${label} produced no output for ${Math.round(idleMs / 1e3)}s and was stopped.`), idleMs);
    };
    const totalTimer = setTimeout(() => onTimeout(`${label} ran longer than ${Math.round(totalMs / 1e3)}s and was stopped.`), totalMs);
    resetIdle();
    const onAbort = () => {
      if (done && closed)
        return;
      aborted = true;
      terminate();
      done = true;
      wake();
    };
    signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
    (_j = proc.stdout) == null ? void 0 : _j.on("data", (chunk) => {
      resetIdle();
      for (const t of parser.push(String(chunk)))
        queue.push(t);
      wake();
    });
    (_k = proc.stdout) == null ? void 0 : _k.on("error", () => {
    });
    (_l = proc.stderr) == null ? void 0 : _l.on("data", (chunk) => {
      resetIdle();
      stderr += String(chunk);
      if (stderr.length > 16384)
        stderr = stderr.slice(stderr.length - 8192);
    });
    (_m = proc.stderr) == null ? void 0 : _m.on("error", () => {
    });
    (_n = proc.stdin) == null ? void 0 : _n.on("error", () => {
    });
    proc.on("error", (err2) => {
      var _a2;
      spawnError = (_a2 = err2 == null ? void 0 : err2.message) != null ? _a2 : String(err2);
      done = true;
      wake();
    });
    proc.on("close", (code, sig) => {
      closed = true;
      if (graceTimer)
        clearTimeout(graceTimer);
      exitCode = typeof code === "number" ? code : null;
      exitSignal = typeof sig === "string" ? sig : null;
      for (const t of parser.flush())
        queue.push(t);
      done = true;
      wake();
    });
    try {
      (_o = proc.stdin) == null ? void 0 : _o.write(prompt);
      (_p = proc.stdin) == null ? void 0 : _p.end();
    } catch (e) {
    }
    let yieldedAnything = false;
    let finishedNormally = false;
    try {
      while (true) {
        if (aborted)
          break;
        if (queue.length > 0) {
          const next = queue.shift();
          if (next.length === 0)
            continue;
          yieldedAnything = true;
          yield next;
          continue;
        }
        if (done)
          break;
        await new Promise((r) => {
          resolver = r;
        });
      }
      if (aborted) {
        reportStop({ reason: "aborted" });
        throw abortError2();
      }
      const tail = stderrTail(stderr);
      const withTail = (msg) => tail ? `${msg}

${tail}` : msg;
      if (timedOut)
        throw fail(withTail(timedOut));
      if (spawnError) {
        throw fail(`Failed to start ${label}: ${redactSecrets(spawnError)}. Run \`${requestedName} --version\` in your terminal to verify the CLI is installed.`);
      }
      if (exitSignal || exitCode !== null && exitCode !== 0) {
        const how = exitSignal ? `was stopped by ${exitSignal}` : `exited with code ${exitCode}`;
        let msg = `${label} ${how}${yieldedAnything ? " before finishing its reply" : ""}.`;
        const inBand2 = parser.fatalError();
        if (inBand2)
          msg += ` ${redactSecrets(inBand2)}`;
        if (UNKNOWN_OPTION_RX.test(stderr)) {
          msg += ` It may be too old for the safety flags ogstack passes \u2014 update it and try again.`;
        }
        throw fail(withTail(msg));
      }
      const inBand = parser.fatalError();
      if (inBand)
        throw fail(withTail(`${label} reported an error: ${redactSecrets(inBand)}`));
      if (!yieldedAnything) {
        const diag = parser.diagnostics().slice(-3).map(redactSecrets).join("\n");
        throw fail(withTail(`${label} finished without a reply.${diag ? `

${diag}` : ""}`));
      }
      const usage = parser.usage();
      if (usage) {
        try {
          (_q = request.onUsage) == null ? void 0 : _q.call(request, usage);
        } catch (e) {
        }
      }
      reportStop({ reason: (_r = parser.stopReason()) != null ? _r : "complete" });
      finishedNormally = true;
    } finally {
      if (idleTimer)
        clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
      if (!closed)
        terminate();
      if (!finishedNormally && !stopReported)
        reportStop({ reason: "aborted" });
    }
  }
};

// src/providers/gemini.ts
var BLOCKED_FINISH = /* @__PURE__ */ new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "LANGUAGE",
  "MALFORMED_FUNCTION_CALL"
]);
function geminiStop(finish2) {
  if (finish2 === "STOP")
    return { reason: "complete" };
  if (finish2 === "MAX_TOKENS") {
    return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
  }
  if (BLOCKED_FINISH.has(finish2)) {
    return { reason: "error", message: `Gemini stopped the reply (${finish2}). Try rephrasing, or use a different model.` };
  }
  return { reason: "unknown", message: `Unrecognised finish reason "${finish2}".` };
}
function parseGeminiChunk(json) {
  var _a, _b, _c;
  const p = json;
  const out = {};
  const topError = p.error;
  if (topError && typeof topError === "object") {
    return { error: { message: topError.message || "The provider reported an error.", code: topError.status } };
  }
  const block = (_a = p.promptFeedback) == null ? void 0 : _a.blockReason;
  if (block) {
    return { error: { message: `Gemini blocked the prompt (${block}). Try rephrasing, or use a different model.`, code: block } };
  }
  const md = p.usageMetadata;
  if (md && typeof md === "object") {
    const usage = {};
    if (typeof md.promptTokenCount === "number")
      usage.inputTokens = md.promptTokenCount;
    if (typeof md.candidatesTokenCount === "number")
      usage.outputTokens = md.candidatesTokenCount;
    if (typeof md.cachedContentTokenCount === "number")
      usage.cacheReadTokens = md.cachedContentTokenCount;
    out.usage = usage;
  }
  const candidate = (_b = p.candidates) == null ? void 0 : _b[0];
  const parts = (_c = candidate == null ? void 0 : candidate.content) == null ? void 0 : _c.parts;
  if (Array.isArray(parts)) {
    const text = parts.filter((part) => part.thought !== true && typeof part.text === "string").map((part) => part.text).join("");
    if (text)
      out.text = text;
  }
  const finish2 = candidate == null ? void 0 : candidate.finishReason;
  if (typeof finish2 === "string" && finish2)
    out.stop = geminiStop(finish2);
  return out.text || out.usage || out.stop ? out : void 0;
}
var GeminiProvider = class {
  constructor(apiKey, model, opts = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.opts = opts;
  }
  async *stream(request) {
    var _a;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:streamGenerateContent?alt=sse`;
    yield* runTextStream({
      http: {
        url,
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey },
        body: {
          system_instruction: { parts: [{ text: request.systemPrompt }] },
          contents: request.messages ? request.messages.map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }]
          })) : [{ role: "user", parts: [{ text: (_a = request.userMessage) != null ? _a : "" }] }]
        },
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries
      },
      format: "sse",
      parse: parseGeminiChunk,
      request,
      requireText: true
    });
  }
};

// src/providers/openai.ts
function openAIStop(finish2) {
  switch (finish2) {
    case "stop":
    case "tool_calls":
    case "function_call":
      return { reason: "complete" };
    case "length":
      return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
    case "content_filter":
      return { reason: "error", message: "The provider's content filter stopped the reply." };
    default:
      return { reason: "unknown", message: `Unrecognised finish reason "${finish2}".` };
  }
}
function openAIChatParser() {
  return (json) => {
    var _a, _b, _c;
    const p = json;
    const out = {};
    const err2 = p.error;
    if (err2 && typeof err2 === "object") {
      return { error: { message: err2.message || "The provider reported an error.", code: (_a = err2.type) != null ? _a : err2.code } };
    }
    const u = p.usage;
    if (u && typeof u === "object") {
      const usage = {};
      if (typeof u.prompt_tokens === "number")
        usage.inputTokens = u.prompt_tokens;
      if (typeof u.completion_tokens === "number")
        usage.outputTokens = u.completion_tokens;
      if (typeof ((_b = u.prompt_tokens_details) == null ? void 0 : _b.cached_tokens) === "number") {
        usage.cacheReadTokens = u.prompt_tokens_details.cached_tokens;
      }
      out.usage = usage;
    }
    const choice = (_c = p.choices) == null ? void 0 : _c[0];
    const delta = choice == null ? void 0 : choice.delta;
    if (typeof (delta == null ? void 0 : delta.content) === "string" && delta.content)
      out.text = delta.content;
    const finish2 = choice == null ? void 0 : choice.finish_reason;
    if (typeof finish2 === "string" && finish2)
      out.stop = openAIStop(finish2);
    return out.text || out.usage || out.stop ? out : void 0;
  };
}
var OpenAIProvider = class {
  constructor(apiKey, model, opts = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.opts = opts;
  }
  async *stream(request) {
    yield* runTextStream({
      http: {
        url: "https://api.openai.com/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`
        },
        body: {
          model: this.model,
          messages: [{ role: "system", content: request.systemPrompt }, ...chatMessages(request)],
          stream: true,
          stream_options: { include_usage: true }
        },
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries
      },
      format: "sse",
      parse: openAIChatParser(),
      request,
      doneImpliesComplete: true
    });
  }
};

// src/providers/grok.ts
var GrokProvider = class {
  constructor(apiKey, model, opts = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.opts = opts;
  }
  async *stream(request) {
    yield* runTextStream({
      http: {
        url: "https://api.x.ai/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`
        },
        body: {
          model: this.model,
          messages: [{ role: "system", content: request.systemPrompt }, ...chatMessages(request)],
          stream: true,
          stream_options: { include_usage: true }
        },
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries
      },
      format: "sse",
      parse: openAIChatParser(),
      request,
      doneImpliesComplete: true
    });
  }
};

// src/providers/ollama.ts
var OLLAMA_IDLE_MS = 18e4;
var OLLAMA_RETRIES = 1;
var CHARS_PER_TOKEN = 3;
var OUTPUT_RESERVE_TOKENS = 2048;
var CTX_STEP = 1024;
function estimatePromptTokens(request) {
  let chars = request.systemPrompt.length;
  for (const m of chatMessages(request))
    chars += m.content.length;
  return Math.ceil(chars / CHARS_PER_TOKEN);
}
function computeNumCtx(request, min = 4096, max = 32768) {
  var _a;
  const reserve = Math.min((_a = request.maxOutputTokens) != null ? _a : OUTPUT_RESERVE_TOKENS, 4096);
  const wanted = estimatePromptTokens(request) + reserve;
  const rounded = Math.ceil(wanted / CTX_STEP) * CTX_STEP;
  return Math.max(min, Math.min(max, rounded));
}
function ollamaStop(reason) {
  switch (reason) {
    case void 0:
    case "stop":
    case "load":
    case "unload":
      return { reason: "complete" };
    case "length":
      return { reason: "max_tokens", message: "The reply hit the output token limit and was cut off." };
    default:
      return { reason: "unknown", message: `Unrecognised done reason "${reason}".` };
  }
}
function parseOllamaChunk(json) {
  var _a;
  const p = json;
  if (typeof p.error === "string" && p.error)
    return { error: { message: p.error } };
  if (p.error && typeof p.error === "object") {
    return { error: { message: String((_a = p.error.message) != null ? _a : "Ollama reported an error.") } };
  }
  const out = {};
  const message = p.message;
  if (typeof (message == null ? void 0 : message.content) === "string" && message.content)
    out.text = message.content;
  if (p.done === true) {
    const usage = {};
    if (typeof p.prompt_eval_count === "number")
      usage.inputTokens = p.prompt_eval_count;
    if (typeof p.eval_count === "number")
      usage.outputTokens = p.eval_count;
    if (Object.keys(usage).length)
      out.usage = usage;
    out.stop = ollamaStop(typeof p.done_reason === "string" ? p.done_reason : void 0);
    out.terminal = true;
  }
  return out.text || out.usage || out.stop ? out : void 0;
}
var OllamaProvider = class {
  constructor(host, model, opts = {}) {
    this.host = host;
    this.model = model;
    this.opts = opts;
  }
  async *stream(request) {
    var _a;
    const options = {
      num_ctx: computeNumCtx(request, this.opts.minContext, this.opts.maxContext)
    };
    if (request.maxOutputTokens)
      options.num_predict = request.maxOutputTokens;
    yield* runTextStream({
      http: {
        url: `${this.host.replace(/\/$/, "")}/api/chat`,
        headers: { "Content-Type": "application/json" },
        body: {
          model: this.model,
          messages: [{ role: "system", content: request.systemPrompt }, ...chatMessages(request)],
          stream: true,
          options
        },
        signal: request.signal,
        timeouts: { idleMs: OLLAMA_IDLE_MS, ...this.opts.timeouts },
        maxRetries: (_a = this.opts.maxRetries) != null ? _a : OLLAMA_RETRIES
      },
      // Ollama streams NDJSON: one JSON object per line, no SSE framing.
      format: "ndjson",
      parse: parseOllamaChunk,
      request
    });
  }
};
async function listOllamaModels(host, signal) {
  var _a;
  const ctl = new AbortController();
  const onCaller = () => ctl.abort();
  signal == null ? void 0 : signal.addEventListener("abort", onCaller, { once: true });
  if (signal == null ? void 0 : signal.aborted)
    ctl.abort();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, 1e4);
  try {
    const response = await fetchWithRetry(
      `${host.replace(/\/$/, "")}/api/tags`,
      { method: "GET" },
      { signal: ctl.signal, maxRetries: 0 }
    );
    if (!response.ok)
      throw new ProviderHttpError(response.status, await response.text());
    const json = await response.json();
    return ((_a = json.models) != null ? _a : []).filter((m) => typeof m.name === "string").map((m) => ({ name: m.name, size: m.size, modifiedAt: m.modified_at }));
  } catch (err2) {
    if (timedOut)
      throw new ProviderTimeoutError("total", 1e4);
    if (err2 instanceof ProviderAbortError || err2 instanceof ProviderHttpError || err2 instanceof ProviderNetworkError)
      throw err2;
    throw new ProviderNetworkError(err2 instanceof Error ? err2.message : String(err2));
  } finally {
    clearTimeout(timer);
    signal == null ? void 0 : signal.removeEventListener("abort", onCaller);
  }
}

// src/providers/models.ts
var DEFAULT_MODELS = {
  claude: "claude-sonnet-4-6",
  openai: "gpt-4o",
  gemini: "gemini-2.0-flash",
  grok: "grok-2-latest",
  ollama: "llama3.2",
  "claude-cli": "",
  "codex-cli": "",
  "gemini-cli": ""
};
var SCOUT_MODELS = {
  claude: "claude-haiku-4-5",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.0-flash-lite",
  grok: "grok-3-mini",
  ollama: "",
  "claude-cli": "",
  "codex-cli": "",
  "gemini-cli": ""
};
function defaultScoutModel(provider) {
  var _a;
  return (_a = SCOUT_MODELS[provider]) != null ? _a : "";
}
var CLI_MODEL_HINTS = {
  "claude-cli": ["sonnet", "opus", "haiku"],
  "codex-cli": ["gpt-5"],
  "gemini-cli": ["gemini-2.5-pro", "gemini-2.5-flash"]
};
function modelSuggestions(provider) {
  const out = [];
  const add = (m) => {
    if (m && !out.includes(m))
      out.push(m);
  };
  add(DEFAULT_MODELS[provider]);
  add(defaultScoutModel(provider));
  if (provider === "claude-cli" || provider === "codex-cli" || provider === "gemini-cli") {
    for (const m of CLI_MODEL_HINTS[provider])
      add(m);
  }
  return out;
}
function contextWindowTokens(provider, model) {
  const m = (model || DEFAULT_MODELS[provider] || "").toLowerCase();
  switch (provider) {
    case "claude":
    case "claude-cli":
      return 2e5;
    case "openai":
    case "codex-cli":
      if (/^gpt-4\.1/.test(m))
        return 1e6;
      if (/^(o[1-9]|gpt-5)/.test(m))
        return 2e5;
      if (/^gpt-4o|^gpt-4-turbo/.test(m))
        return 128e3;
      return m ? null : 128e3;
    case "gemini":
    case "gemini-cli":
      return 1e6;
    case "grok":
      return 131072;
    case "ollama":
      return 32768;
    default:
      return null;
  }
}

// src/providers/scout-target.ts
var LEGACY_SCOUT_MODEL = "gemini-2.0-flash-lite";
function resolveScoutTarget(settings) {
  var _a;
  const inherited = settings.scoutProvider === "inherit" || !settings.scoutProvider;
  const provider = inherited ? settings.provider : settings.scoutProvider;
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, provider))
    return null;
  const explicit = ((_a = settings.scoutModel) != null ? _a : "").trim();
  const untouchedLegacy = explicit === LEGACY_SCOUT_MODEL && provider !== "gemini";
  const mainModel = getModel(settings, provider) || DEFAULT_MODELS[provider];
  const model = (explicit && !untouchedLegacy ? explicit : "") || defaultScoutModel(provider) || mainModel;
  return { provider, model, inherited };
}

// src/providers/provider-interface.ts
function unknownProvider(p) {
  return new Error(
    `Unknown provider "${String(p)}". Choose a provider in Settings \u2192 ogstack. Known providers: ${Object.keys(DEFAULT_MODELS).join(", ")}.`
  );
}
function isKnownProvider(p) {
  return typeof p === "string" && Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, p);
}
function getProviderFor(settings, override = {}, cwd) {
  var _a, _b;
  const wanted = ((_a = override.provider) == null ? void 0 : _a.trim()) || settings.provider;
  if (!isKnownProvider(wanted))
    throw unknownProvider(wanted);
  const provider = wanted;
  if (isCliProvider(provider) && !isDesktop())
    throw cliUnavailableOnMobile(provider);
  const model = ((_b = override.model) == null ? void 0 : _b.trim()) || getModel(settings, provider);
  const key = getApiKey(settings, provider);
  switch (provider) {
    case "claude":
      return new ClaudeProvider(key, model || DEFAULT_MODELS.claude, {
        maxOutputTokens: settings.maxOutputTokens
      });
    case "openai":
      return new OpenAIProvider(key, model || DEFAULT_MODELS.openai);
    case "gemini":
      return new GeminiProvider(key, model || DEFAULT_MODELS.gemini);
    case "grok":
      return new GrokProvider(key, model || DEFAULT_MODELS.grok);
    case "ollama":
      return new OllamaProvider(settings.ollamaHost, model || DEFAULT_MODELS.ollama);
    case "claude-cli":
    case "codex-cli":
    case "gemini-cli":
      return new CliProvider(provider, model, settings.cliPath, cwd, settings.allowAgentWrites === true);
    default:
      throw unknownProvider(provider);
  }
}
function getProvider(settings, cwd) {
  return getProviderFor(settings, {}, cwd);
}
function getScoutProvider(settings, cwd) {
  var _a, _b;
  const useInherit = settings.scoutProvider === "inherit" || !settings.scoutProvider;
  const scoutProviderId = useInherit ? settings.provider : settings.scoutProvider;
  const scoutApiKey = useInherit ? getApiKey(settings, settings.provider) : settings.scoutApiKey;
  const scoutCliPath = useInherit ? settings.cliPath : settings.scoutCliPath;
  const scoutOllamaHost = useInherit ? settings.ollamaHost : settings.scoutOllamaHost || settings.ollamaHost;
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, scoutProviderId)) {
    throw unknownProvider(scoutProviderId);
  }
  const scoutModel = (_b = (_a = resolveScoutTarget(settings)) == null ? void 0 : _a.model) != null ? _b : DEFAULT_MODELS[scoutProviderId];
  switch (scoutProviderId) {
    case "claude":
      return new ClaudeProvider(scoutApiKey, scoutModel, { maxOutputTokens: settings.maxOutputTokens, maxRetries: 0 });
    case "openai":
      return new OpenAIProvider(scoutApiKey, scoutModel, { maxRetries: 0 });
    case "gemini":
      return new GeminiProvider(scoutApiKey, scoutModel, { maxRetries: 0 });
    case "grok":
      return new GrokProvider(scoutApiKey, scoutModel, { maxRetries: 0 });
    case "ollama":
      return new OllamaProvider(scoutOllamaHost, scoutModel, { maxRetries: 0 });
    case "claude-cli":
    case "codex-cli":
    case "gemini-cli":
      if (!isDesktop())
        throw cliUnavailableOnMobile(scoutProviderId);
      return new CliProvider(scoutProviderId, scoutModel, scoutCliPath, cwd);
    default:
      throw unknownProvider(scoutProviderId);
  }
}

// src/chat/turn-runner.ts
var import_obsidian9 = require("obsidian");

// src/tools/vault-tools.ts
var import_obsidian7 = require("obsidian");

// src/tools/tool-paths.ts
var MAX_PATH_LENGTH = 512;
var AGENT_FOLDER = "_agent";
var DEFAULT_SNAPSHOT_FOLDER = "_agent/snapshots";
var FORBIDDEN_CHARS = /[:*?"<>|]/;
var CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
function normaliseVaultPath(raw, opts = {}) {
  if (typeof raw !== "string")
    return { ok: false, reason: "path must be a string" };
  let p = raw.trim();
  if (p === "") {
    return opts.allowEmpty ? { ok: true, path: "" } : { ok: false, reason: "path is required" };
  }
  if (p.length > MAX_PATH_LENGTH)
    return { ok: false, reason: `path is longer than ${MAX_PATH_LENGTH} characters` };
  if (CONTROL_CHARS.test(p))
    return { ok: false, reason: "path contains control characters" };
  p = p.normalize("NFC").replace(/[\u00a0\u202f]/g, " ").replace(/\\/g, "/");
  if (p.startsWith("/") || p.startsWith("~") || /^[a-zA-Z]:/.test(p)) {
    return { ok: false, reason: "absolute paths are not allowed; use a path relative to the vault root" };
  }
  p = p.replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  if (p === "")
    return opts.allowEmpty ? { ok: true, path: "" } : { ok: false, reason: "path is required" };
  const segments = p.split("/");
  for (const seg of segments) {
    if (seg === "." || seg === "..")
      return { ok: false, reason: "'.' and '..' path segments are not allowed" };
    if (seg.startsWith("."))
      return { ok: false, reason: "hidden (dot) files and folders are not accessible" };
    if (seg !== seg.trim() || seg.endsWith(".")) {
      return { ok: false, reason: "path segments may not start or end with a space or end with a dot" };
    }
    if (FORBIDDEN_CHARS.test(seg))
      return { ok: false, reason: 'path contains a character that is not allowed (: * ? " < > |)' };
  }
  return { ok: true, path: segments.join("/") };
}
function isInsideFolder(path, folder) {
  const p = path.toLowerCase();
  const f = folder.toLowerCase();
  if (f === "")
    return true;
  return p === f || p.startsWith(f + "/");
}
function hasHiddenSegment(path) {
  return path.split("/").some((s) => s.startsWith("."));
}
function normaliseAllowedFolders(folders) {
  const out = [];
  for (const raw of folders != null ? folders : []) {
    if (typeof raw !== "string")
      continue;
    const t = raw.trim();
    if (t === "/" || t === ".") {
      out.push("");
      continue;
    }
    const r = normaliseVaultPath(t);
    if (r.ok && r.path)
      out.push(r.path);
  }
  return out;
}

// src/tools/write-gate.ts
var import_obsidian6 = require("obsidian");
var NO_WRITE_FOLDERS_MSG = 'ERROR: agent writes are enabled but no folders are allowed. Add one or more folders under Settings \u2192 ogstack \u2192 Agent safety \u2192 "Allowed write folders" (use / for the whole vault).';
function err(msg) {
  return `ERROR: ${msg}`;
}
function resolveSnapshotFolder(raw) {
  if (raw === void 0 || raw.trim() === "")
    return { ok: true, path: DEFAULT_SNAPSHOT_FOLDER };
  const r = normaliseVaultPath(raw);
  if (!r.ok)
    return { ok: false, reason: `invalid snapshot folder: ${r.reason}` };
  if (r.path.toLowerCase() === AGENT_FOLDER) {
    return { ok: false, reason: "snapshot folder may not be the _agent folder itself" };
  }
  return r;
}
function checkWritePath(rawPath, opts) {
  const r = normaliseVaultPath(rawPath);
  if (!r.ok)
    return r;
  const path = r.path;
  if (!path.endsWith(".md"))
    return { ok: false, reason: "agent writes are limited to .md notes" };
  if (isInsideFolder(path, AGENT_FOLDER)) {
    return { ok: false, reason: "writes inside _agent/ (skills, chats, snapshots) are not allowed" };
  }
  const snap = resolveSnapshotFolder(opts.snapshotFolder);
  if (snap.ok && isInsideFolder(path, snap.path)) {
    return { ok: false, reason: "writes inside the snapshot folder are not allowed" };
  }
  if (isExcludedPath(path, opts.excludeFolders)) {
    return { ok: false, reason: "this note is not accessible to agent tools" };
  }
  const allowed = normaliseAllowedFolders(opts.allowedWriteFolders);
  if (allowed.length === 0)
    return { ok: false, reason: NO_WRITE_FOLDERS_MSG.replace(/^ERROR: /, "") };
  if (!allowed.some((f) => isInsideFolder(path, f))) {
    return {
      ok: false,
      reason: `writes are only allowed inside: ${allowed.map((f) => f === "" ? "/" : f).join(", ")}`
    };
  }
  return { ok: true, path };
}
function snapshotName(path, now, n) {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const flat = path.replace(/\//g, "__").replace(/\.md$/, "");
  return `${stamp}__${flat}${n > 0 ? `-${n}` : ""}.snapshot.md`;
}
async function ensureFolder(app, folder) {
  if (!folder)
    return;
  const existing = app.vault.getAbstractFileByPath(folder);
  if (existing instanceof import_obsidian6.TFolder)
    return;
  if (await app.vault.adapter.exists(folder))
    return;
  await app.vault.adapter.mkdir(folder);
}
async function takeSnapshot(app, path, before, folder) {
  await ensureFolder(app, folder);
  const now = /* @__PURE__ */ new Date();
  for (let n = 0; n < 50; n++) {
    const snapPath = `${folder}/${snapshotName(path, now, n)}`;
    if (await app.vault.adapter.exists(snapPath))
      continue;
    await app.vault.create(snapPath, before);
    return snapPath;
  }
  throw new Error("could not find a free snapshot file name");
}
async function gatedWrite(app, mode, rawPath, content, opts) {
  var _a, _b;
  const check = checkWritePath(rawPath, opts);
  if (!check.ok)
    return err(check.reason);
  const path = check.path;
  const snap = resolveSnapshotFolder(opts.snapshotFolder);
  if (!snap.ok)
    return err(snap.reason);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing && !(existing instanceof import_obsidian6.TFile))
    return err(`${path} is a folder, not a note`);
  if (existing instanceof import_obsidian6.TFile) {
    if (existing.extension !== "md")
      return err("agent writes are limited to .md notes");
    if (isExcluded(app, existing, opts))
      return err("this note is not accessible to agent tools");
  }
  const before = existing instanceof import_obsidian6.TFile ? await app.vault.read(existing) : null;
  let after;
  if (mode === "append" && before !== null) {
    const sep = before === "" || before.endsWith("\n") ? "" : "\n";
    after = before + sep + content;
  } else {
    after = content;
  }
  if (opts.confirmWrite) {
    let approved = false;
    try {
      approved = await opts.confirmWrite({ path, before, after, mode }) === true;
    } catch (e) {
      approved = false;
    }
    if (!approved)
      return err(`the user declined the ${mode === "append" ? "append to" : "write to"} ${path}`);
  }
  if ((_a = opts.signal) == null ? void 0 : _a.aborted)
    return err("cancelled");
  const current = app.vault.getAbstractFileByPath(path);
  if (before === null && current)
    return err(`${path} was created while waiting for confirmation; nothing written`);
  if (before !== null) {
    if (!(current instanceof import_obsidian6.TFile))
      return err(`${path} was moved or deleted while waiting for confirmation; nothing written`);
    const now = await app.vault.read(current);
    if (now !== before)
      return err(`${path} changed while waiting for confirmation; nothing written`);
  }
  let snapshotPath = null;
  if (before !== null && current instanceof import_obsidian6.TFile) {
    try {
      snapshotPath = await takeSnapshot(app, path, before, snap.path);
    } catch (e) {
      return err(`could not save a snapshot of ${path} before writing (${(_b = e.message) != null ? _b : "unknown error"}); nothing written`);
    }
    await app.vault.modify(current, after);
    return mode === "append" ? `appended to ${path} (+${content.length} chars; previous version saved to ${snapshotPath})` : `wrote ${path} (${after.length} chars, overwritten; previous version saved to ${snapshotPath})`;
  }
  const lastSlash = path.lastIndexOf("/");
  if (lastSlash > 0)
    await ensureFolder(app, path.slice(0, lastSlash));
  await app.vault.create(path, after);
  return `created ${path} (${after.length} chars)`;
}

// src/tools/vault-tools.ts
var READ_NOTE_CHAR_CAP = 12e3;
var SEARCH_VAULT_CHAR_CAP = 4e3;
var GET_ACTIVE_NOTE_CHAR_CAP = 12e3;
var LINKS_CHAR_CAP = 6e3;
var SEARCH_VAULT_FILE_CAP = 5e3;
var SEARCH_READ_CHUNK = 25;
var MAX_CONTENT_CHARS = 2e5;
var PATH_PROP = {
  type: "string",
  description: "Path to the note relative to vault root, including .md extension.",
  minLength: 1,
  maxLength: 512
};
var OFFSET_PROP = {
  type: "integer",
  description: "Number of results to skip (for paging). Default 0.",
  minimum: 0,
  maximum: 1e5
};
var FOLDER_PROP = {
  type: "string",
  description: "Folder path relative to vault root (case-insensitive). Omit or pass empty string for the entire vault.",
  maxLength: 512
};
var VAULT_TOOLS = {
  read_note: {
    name: "read_note",
    description: "Read the full contents of a note from the vault. Returns the markdown text.",
    input_schema: { type: "object", properties: { path: PATH_PROP }, required: ["path"] }
  },
  write_note: {
    name: "write_note",
    description: "Create a new note or overwrite an existing one with the given content. Only .md notes inside the user's allowed write folders; the previous version is snapshotted and the user may be asked to confirm.",
    input_schema: {
      type: "object",
      properties: {
        path: PATH_PROP,
        content: {
          type: "string",
          description: "The full markdown content of the note.",
          minLength: 1,
          maxLength: MAX_CONTENT_CHARS
        }
      },
      required: ["path", "content"]
    }
  },
  append_note: {
    name: "append_note",
    description: "Append content to the end of a note (creates it if missing). Same folder restrictions as write_note.",
    input_schema: {
      type: "object",
      properties: {
        path: PATH_PROP,
        content: { type: "string", description: "Markdown content to append.", minLength: 1, maxLength: MAX_CONTENT_CHARS }
      },
      required: ["path", "content"]
    }
  },
  list_notes: {
    name: "list_notes",
    description: "List markdown notes in a folder (or the whole vault), most recently modified first. Returns relative paths, one per line. Use offset/limit to page.",
    input_schema: {
      type: "object",
      properties: {
        folder: FOLDER_PROP,
        offset: OFFSET_PROP,
        limit: { type: "integer", description: "Max paths to return (1-500). Default 200.", minimum: 1, maximum: 500 }
      },
      required: []
    }
  },
  search_vault: {
    name: "search_vault",
    description: "Search note paths and contents for a case-insensitive substring, newest notes first. Returns 'path: snippet' lines. Use offset/limit to page.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Substring to search for.", minLength: 1, maxLength: 200 },
        folder: FOLDER_PROP,
        offset: OFFSET_PROP,
        limit: { type: "integer", description: "Max matches to return (1-50). Default 20.", minimum: 1, maximum: 50 }
      },
      required: ["query"]
    }
  },
  get_active_note: {
    name: "get_active_note",
    description: "Return the path and contents of the note the user currently has open. Empty if no note is active.",
    input_schema: { type: "object", properties: {}, required: [] }
  },
  get_backlinks: {
    name: "get_backlinks",
    description: "List notes that link to the given note, with link counts, most links first.",
    input_schema: { type: "object", properties: { path: PATH_PROP }, required: ["path"] }
  },
  get_outgoing_links: {
    name: "get_outgoing_links",
    description: "List the notes the given note links to (resolved links), plus unresolved link names.",
    input_schema: { type: "object", properties: { path: PATH_PROP }, required: ["path"] }
  },
  get_tags: {
    name: "get_tags",
    description: "With a path: list the tags of that note. Without a path: list tags used across the vault with counts, most used first.",
    input_schema: {
      type: "object",
      properties: {
        path: { ...PATH_PROP, description: "Optional note path. Omit for vault-wide tag counts." },
        offset: OFFSET_PROP,
        limit: { type: "integer", description: "Max tags to return (1-500). Default 100.", minimum: 1, maximum: 500 }
      },
      required: []
    }
  }
};
var WRITE_TOOL_NAMES = /* @__PURE__ */ new Set(["write_note", "append_note"]);
var ALL_TOOL_NAMES = Object.keys(VAULT_TOOLS);
function truncateWithMarker(content, cap, label = "note") {
  if (content.length <= cap)
    return content;
  return `${content.slice(0, cap)}

[truncated: ${label} continues \u2014 ${content.length - cap} more chars]`;
}
function resolveTools(allowed) {
  const names = !allowed || allowed.length === 0 ? ALL_TOOL_NAMES : allowed;
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const n of names) {
    const t = VAULT_TOOLS[n];
    if (t && !seen.has(n)) {
      seen.add(n);
      out.push(t);
    }
  }
  return out;
}
function validateToolInput(name, input) {
  const def = VAULT_TOOLS[name];
  if (!def)
    return `unknown tool "${name}"`;
  if (!input || typeof input !== "object" || Array.isArray(input))
    return "tool input must be a JSON object";
  const obj = input;
  for (const req of def.input_schema.required) {
    if (obj[req] === void 0 || obj[req] === null)
      return `missing required field "${req}"`;
  }
  for (const [key, prop] of Object.entries(def.input_schema.properties)) {
    const v = obj[key];
    if (v === void 0 || v === null)
      continue;
    if (prop.type === "string") {
      if (typeof v !== "string")
        return `field "${key}" must be a string`;
      if (prop.minLength !== void 0 && v.length < prop.minLength)
        return `field "${key}" must not be empty`;
      if (prop.maxLength !== void 0 && v.length > prop.maxLength) {
        return `field "${key}" is too long (max ${prop.maxLength} characters)`;
      }
    } else if (prop.type === "integer") {
      if (typeof v !== "number" || !Number.isInteger(v))
        return `field "${key}" must be an integer`;
      if (prop.minimum !== void 0 && v < prop.minimum)
        return `field "${key}" must be at least ${prop.minimum}`;
      if (prop.maximum !== void 0 && v > prop.maximum)
        return `field "${key}" must be at most ${prop.maximum}`;
    }
  }
  return null;
}
var WRITE_DISABLED_MSG = 'ERROR: agent file writes are disabled. Enable Settings \u2192 ogstack \u2192 Agent safety \u2192 "Allow agent file writes" to grant write access.';
function notAccessible(path) {
  return `ERROR: note not found or not accessible: ${path}`;
}
function optInt(v, dflt) {
  return typeof v === "number" && Number.isInteger(v) ? v : dflt;
}
async function executeVaultTool(app, name, input, options = {}) {
  var _a;
  if (!Object.prototype.hasOwnProperty.call(VAULT_TOOLS, name))
    return `ERROR: unknown tool "${name}"`;
  if (options.allowedToolNames && !options.allowedToolNames.includes(name)) {
    return `ERROR: tool "${name}" is not available to this skill`;
  }
  if (WRITE_TOOL_NAMES.has(name) && !((_a = options.allowWrites) != null ? _a : false))
    return WRITE_DISABLED_MSG;
  const invalid = validateToolInput(name, input);
  if (invalid)
    return `ERROR: invalid input for ${name}: ${invalid}`;
  const privacy = {
    excludeFolders: options.excludeFolders,
    excludeFrontmatterKey: options.excludeFrontmatterKey
  };
  const gate = {
    ...privacy,
    allowedWriteFolders: options.allowedWriteFolders,
    confirmWrite: options.confirmWrite,
    snapshotFolder: options.snapshotFolder,
    signal: options.signal
  };
  switch (name) {
    case "read_note":
      return await readNote(app, input.path, privacy);
    case "write_note":
      return await gatedWrite(app, "write", input.path, input.content, gate);
    case "append_note":
      return await gatedWrite(app, "append", input.path, input.content, gate);
    case "list_notes":
      return listNotes(app, input, privacy);
    case "search_vault":
      return await searchVault(app, input, privacy);
    case "get_active_note":
      return await getActiveNote(app, privacy);
    case "get_backlinks":
      return getBacklinks(app, input.path, privacy);
    case "get_outgoing_links":
      return getOutgoingLinks(app, input.path, privacy);
    case "get_tags":
      return getTags(app, input, privacy);
    default:
      return `ERROR: unknown tool "${name}"`;
  }
}
function isVisible(app, file, privacy) {
  if (file.extension !== "md")
    return false;
  if (hasHiddenSegment(file.path))
    return false;
  return !isExcluded(app, file, privacy);
}
function resolveVisibleNote(app, raw, privacy) {
  const r = normaliseVaultPath(raw);
  if (!r.ok)
    return null;
  const file = app.vault.getAbstractFileByPath(r.path);
  if (!(file instanceof import_obsidian7.TFile))
    return null;
  return isVisible(app, file, privacy) ? file : null;
}
function visibleFiles(app, privacy, folder) {
  return app.vault.getMarkdownFiles().filter((f) => isInsideFolder(f.path, folder) && isVisible(app, f, privacy)).sort((a, b) => {
    var _a, _b, _c, _d;
    return ((_b = (_a = b.stat) == null ? void 0 : _a.mtime) != null ? _b : 0) - ((_d = (_c = a.stat) == null ? void 0 : _c.mtime) != null ? _d : 0) || a.path.localeCompare(b.path);
  });
}
function folderArg(raw) {
  const r = normaliseVaultPath(raw != null ? raw : "", { allowEmpty: true });
  return r.ok ? { ok: true, folder: r.path } : { ok: false, error: `ERROR: invalid folder: ${r.reason}` };
}
async function readNote(app, raw, privacy) {
  const file = resolveVisibleNote(app, raw, privacy);
  if (!file)
    return notAccessible(String(raw));
  const content = await app.vault.read(file);
  return truncateWithMarker(content, READ_NOTE_CHAR_CAP, file.path);
}
function listNotes(app, input, privacy) {
  const fa = folderArg(input.folder);
  if (!fa.ok)
    return fa.error;
  const offset = optInt(input.offset, 0);
  const limit = optInt(input.limit, 200);
  const files = visibleFiles(app, privacy, fa.folder);
  if (files.length === 0)
    return fa.folder ? `no notes in ${fa.folder}` : "no notes in vault";
  const page = files.slice(offset, offset + limit);
  if (page.length === 0)
    return `no more notes (total ${files.length})`;
  const lines = page.map((f) => f.path).join("\n");
  const remaining = files.length - (offset + page.length);
  return remaining > 0 ? `${lines}
(... ${remaining} more truncated; call list_notes again with offset=${offset + page.length})` : lines;
}
async function searchVault(app, input, privacy) {
  const query = input.query;
  const fa = folderArg(input.folder);
  if (!fa.ok)
    return fa.error;
  const offset = optInt(input.offset, 0);
  const limit = optInt(input.limit, 20);
  const needle = query.toLowerCase();
  const candidates = visibleFiles(app, privacy, fa.folder);
  const scanLimit = Math.min(candidates.length, SEARCH_VAULT_FILE_CAP);
  const want = offset + limit;
  const matches = [];
  let scanned = 0;
  for (let i = 0; i < scanLimit && matches.length <= want; i += SEARCH_READ_CHUNK) {
    const chunk = candidates.slice(i, Math.min(i + SEARCH_READ_CHUNK, scanLimit));
    const contents = await Promise.all(
      chunk.map((f) => Promise.resolve(app.vault.cachedRead(f)).catch(() => null))
    );
    for (let j = 0; j < chunk.length; j++) {
      scanned++;
      const f = chunk[j];
      const content = contents[j];
      const idx = typeof content === "string" ? content.toLowerCase().indexOf(needle) : -1;
      if (idx !== -1 && typeof content === "string") {
        const start = Math.max(0, idx - 40);
        const end = Math.min(content.length, idx + query.length + 80);
        const snippet2 = content.slice(start, end).replace(/\s+/g, " ").trim();
        matches.push(`${f.path}: \u2026${snippet2}\u2026`);
      } else if (f.path.toLowerCase().includes(needle)) {
        matches.push(`${f.path}: [matched in path]`);
      }
      if (matches.length > want)
        break;
    }
  }
  const scanTruncated = scanned < candidates.length && matches.length <= want;
  const page = matches.slice(offset, want);
  if (page.length === 0) {
    const base = offset > 0 && matches.length > 0 ? `no more matches for "${query}"` : `no matches for "${query}"`;
    return scanTruncated ? `${base} (note: only the ${scanned} most recent of ${candidates.length} notes were scanned \u2014 narrow the query or folder)` : base;
  }
  let result = page.join("\n");
  if (matches.length > want) {
    result += `
[more matches: call search_vault again with offset=${want}]`;
  } else if (scanTruncated) {
    result += `
[scan truncated: only the ${scanned} most recent of ${candidates.length} notes searched]`;
  }
  return truncateWithMarker(result, SEARCH_VAULT_CHAR_CAP, "results");
}
async function getActiveNote(app, privacy) {
  const file = app.workspace.getActiveFile();
  if (!file)
    return "no active note";
  if (!isVisible(app, file, privacy))
    return "no active note available to agent tools";
  const content = await app.vault.read(file);
  return truncateWithMarker(`path: ${file.path}
---
${content}`, GET_ACTIVE_NOTE_CHAR_CAP, file.path);
}
function getBacklinks(app, raw, privacy) {
  var _a, _b;
  const target = resolveVisibleNote(app, raw, privacy);
  if (!target)
    return notAccessible(String(raw));
  const resolved = (_b = (_a = app.metadataCache) == null ? void 0 : _a.resolvedLinks) != null ? _b : {};
  const hits = [];
  for (const [src, targets] of Object.entries(resolved)) {
    const count = targets == null ? void 0 : targets[target.path];
    if (!count || src === target.path)
      continue;
    const f = app.vault.getAbstractFileByPath(src);
    if (!(f instanceof import_obsidian7.TFile) || !isVisible(app, f, privacy))
      continue;
    hits.push({ path: src, count });
  }
  if (hits.length === 0)
    return `no backlinks to ${target.path}`;
  hits.sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
  const lines = hits.map((h) => `${h.path} (${h.count})`).join("\n");
  return truncateWithMarker(lines, LINKS_CHAR_CAP, "backlinks");
}
function getOutgoingLinks(app, raw, privacy) {
  var _a, _b, _c, _d, _e;
  const source = resolveVisibleNote(app, raw, privacy);
  if (!source)
    return notAccessible(String(raw));
  const resolved = (_c = (_b = (_a = app.metadataCache) == null ? void 0 : _a.resolvedLinks) == null ? void 0 : _b[source.path]) != null ? _c : {};
  const lines = [];
  for (const [dest, count] of Object.entries(resolved)) {
    const f = app.vault.getAbstractFileByPath(dest);
    if (!(f instanceof import_obsidian7.TFile) || !isVisible(app, f, privacy))
      continue;
    lines.push(`${dest} (${count})`);
  }
  const unresolved = (_e = (_d = app.metadataCache.unresolvedLinks) == null ? void 0 : _d[source.path]) != null ? _e : {};
  for (const name of Object.keys(unresolved))
    lines.push(`${name} (unresolved)`);
  if (lines.length === 0)
    return `no outgoing links from ${source.path}`;
  return truncateWithMarker(lines.join("\n"), LINKS_CHAR_CAP, "links");
}
function collectTags(app, file) {
  var _a, _b, _c, _d;
  const cache = (_b = (_a = app.metadataCache) == null ? void 0 : _a.getFileCache) == null ? void 0 : _b.call(_a, file);
  if (!cache)
    return [];
  const out = /* @__PURE__ */ new Set();
  for (const t of (_c = cache.tags) != null ? _c : [])
    if (typeof (t == null ? void 0 : t.tag) === "string")
      out.add(t.tag.startsWith("#") ? t.tag : `#${t.tag}`);
  const fm = cache.frontmatter;
  const raw = (_d = fm == null ? void 0 : fm.tags) != null ? _d : fm == null ? void 0 : fm.tag;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s]+/) : [];
  for (const t of list) {
    if (typeof t !== "string")
      continue;
    const s = t.trim().replace(/^#/, "");
    if (s)
      out.add(`#${s}`);
  }
  return [...out];
}
function getTags(app, input, privacy) {
  var _a;
  if (input.path !== void 0 && input.path !== null && input.path !== "") {
    const file = resolveVisibleNote(app, input.path, privacy);
    if (!file)
      return notAccessible(String(input.path));
    const tags = collectTags(app, file);
    return tags.length ? tags.join("\n") : `no tags in ${file.path}`;
  }
  const offset = optInt(input.offset, 0);
  const limit = optInt(input.limit, 100);
  const counts = /* @__PURE__ */ new Map();
  for (const f of visibleFiles(app, privacy, "")) {
    for (const t of collectTags(app, f))
      counts.set(t, ((_a = counts.get(t)) != null ? _a : 0) + 1);
  }
  if (counts.size === 0)
    return "no tags in vault";
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const page = sorted.slice(offset, offset + limit);
  if (page.length === 0)
    return `no more tags (total ${sorted.length})`;
  const remaining = sorted.length - (offset + page.length);
  const lines = page.map(([t, c]) => `${t} (${c})`).join("\n");
  return remaining > 0 ? `${lines}
(... ${remaining} more; call get_tags again with offset=${offset + page.length})` : lines;
}

// src/agent/shared.ts
var DEFAULT_MAX_TOOL_ROUNDS = 10;
var HARD_MAX_TOOL_ROUNDS = 40;
var DEFAULT_MAX_CUMULATIVE_TOOL_CHARS = 12e4;
var MIN_CUMULATIVE_TOOL_CHARS = 1e3;
var HARD_MAX_CUMULATIVE_TOOL_CHARS = 1e6;
var MAX_SINGLE_TOOL_OUTPUT_CHARS = 16e3;
var PRIOR_TOOL_OUTPUT_CAP = 2e3;
var PRIOR_TOOL_TOTAL_CAP = 24e3;
var TOOL_ID_RX = /^[A-Za-z0-9_-]{1,128}$/;
var CLEAN_STOPS = /* @__PURE__ */ new Set(["end_turn", "stop_sequence"]);
function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function toBlocks(content) {
  return typeof content === "string" ? [{ type: "text", text: content }] : content;
}
function pushMessage(messages, msg) {
  const last = messages[messages.length - 1];
  if (last && last.role === msg.role) {
    last.content = [...toBlocks(last.content), ...toBlocks(msg.content)];
  } else {
    messages.push(msg);
  }
}
function capText(s, cap) {
  return s.length <= cap ? s : `${s.slice(0, cap)}
[truncated: ${s.length - cap} more chars]`;
}
function toolsUsedLine(calls) {
  const read = [];
  const others = /* @__PURE__ */ new Set();
  for (const c of calls) {
    if (!c || typeof c !== "object")
      continue;
    const p = isPlainObject(c.input) ? c.input.path : void 0;
    if ((c.name === "read_note" || c.name === "get_active_note") && typeof p === "string" && p)
      read.push(p.slice(0, 256));
    else if (typeof c.name === "string")
      others.add(c.name.slice(0, 64));
  }
  const parts = [];
  if (read.length)
    parts.push(`Notes already read: ${[...new Set(read)].join(", ")}`);
  if (others.size)
    parts.push(`Other tools used: ${[...others].join(", ")}`);
  return capText(`[${parts.join(". ") || "Tools were used"}]`, 2e3);
}
function buildPriorMessages(prior, opts = {}) {
  var _a, _b, _c;
  const names = new Set((_a = opts.toolNames) != null ? _a : Object.keys(VAULT_TOOLS));
  const outputCap = (_b = opts.outputCap) != null ? _b : PRIOR_TOOL_OUTPUT_CAP;
  let budget = (_c = opts.totalCap) != null ? _c : PRIOR_TOOL_TOTAL_CAP;
  const usedIds = /* @__PURE__ */ new Set();
  const messages = [];
  for (const m of prior) {
    if (!m || m.role !== "user" && m.role !== "assistant")
      continue;
    const text = typeof m.content === "string" ? m.content : "";
    const calls = m.role === "assistant" && Array.isArray(m.toolCalls) ? m.toolCalls.filter(isPlainObject) : [];
    if (calls.length === 0) {
      if (text.trim())
        pushMessage(messages, { role: m.role, content: text });
      continue;
    }
    const ids = /* @__PURE__ */ new Set();
    const rebuildable = calls.every((c) => {
      const ok = typeof c.id === "string" && TOOL_ID_RX.test(c.id) && !usedIds.has(c.id) && !ids.has(c.id) && typeof c.name === "string" && names.has(c.name) && isPlainObject(c.input);
      if (ok)
        ids.add(c.id);
      return ok;
    });
    const outputs = calls.map((c) => capText(typeof c.output === "string" && c.output ? c.output : "(no output recorded)", outputCap));
    const cost = outputs.reduce((n, o) => n + o.length, 0) + calls.reduce((n, c) => {
      var _a2;
      return n + JSON.stringify((_a2 = c.input) != null ? _a2 : {}).length;
    }, 0);
    if (rebuildable && cost <= budget) {
      budget -= cost;
      for (const id of ids)
        usedIds.add(id);
      pushMessage(messages, {
        role: "assistant",
        content: calls.map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: c.input }))
      });
      pushMessage(messages, {
        role: "user",
        content: calls.map((c, i) => ({
          type: "tool_result",
          tool_use_id: c.id,
          content: outputs[i],
          ...c.isError ? { is_error: true } : {}
        }))
      });
      if (text.trim())
        pushMessage(messages, { role: "assistant", content: text });
    } else {
      const line = toolsUsedLine(calls);
      pushMessage(messages, { role: "assistant", content: text.trim() ? `${line}

${text}` : line });
    }
  }
  return messages;
}
function mergeMax(into, u) {
  var _a;
  if (!u)
    return;
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"]) {
    const v = u[k];
    if (typeof v === "number" && Number.isFinite(v))
      into[k] = Math.max((_a = into[k]) != null ? _a : 0, v);
  }
}
function addUsage(into, u) {
  var _a;
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"]) {
    const v = u[k];
    if (typeof v === "number")
      into[k] = ((_a = into[k]) != null ? _a : 0) + v;
  }
}
function runTokens(u) {
  var _a, _b;
  return ((_a = u.inputTokens) != null ? _a : 0) + ((_b = u.outputTokens) != null ? _b : 0);
}
function resolveMaxRounds(requested) {
  return Math.max(1, Math.min(requested != null ? requested : DEFAULT_MAX_TOOL_ROUNDS, HARD_MAX_TOOL_ROUNDS));
}
function resolveToolCharCap(raw) {
  return typeof raw === "number" && Number.isFinite(raw) ? Math.max(MIN_CUMULATIVE_TOOL_CHARS, Math.min(Math.floor(raw), HARD_MAX_CUMULATIVE_TOOL_CHARS)) : DEFAULT_MAX_CUMULATIVE_TOOL_CHARS;
}
function resolveRunTokenCap(raw) {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
}
async function* runToolCalls(ctx, calls, round) {
  var _a, _b;
  const { app, args, toolNames, toolNameSet, maxToolChars, state } = ctx;
  const signal = args.signal;
  const results = [];
  let budgetHit = false;
  for (const tu of calls) {
    if (signal == null ? void 0 : signal.aborted)
      return { results, budgetHit, aborted: true };
    yield { type: "tool_call", id: tu.id, name: tu.name, input: tu.input };
    const started = Date.now();
    let output;
    let isError = true;
    let counted = true;
    if (tu.bad) {
      output = `ERROR: the input for ${tu.name} was cut off or malformed (${tu.bad}); the call was not run.`;
    } else if (!toolNameSet.has(tu.name)) {
      output = `ERROR: tool "${tu.name}" is not available to this skill`;
    } else if (state.budgetExhausted) {
      output = "ERROR: tool output budget exhausted; the call was not run.";
      counted = false;
    } else {
      try {
        output = await executeVaultTool(app, tu.name, tu.input, {
          allowWrites: (_a = args.allowWrites) != null ? _a : false,
          allowedToolNames: toolNames,
          excludeFolders: args.excludeFolders,
          excludeFrontmatterKey: args.excludeFrontmatterKey,
          allowedWriteFolders: args.allowedWriteFolders,
          confirmWrite: args.confirmWrite,
          snapshotFolder: args.snapshotFolder,
          signal
        });
        isError = output.startsWith("ERROR:");
      } catch (err2) {
        output = `ERROR: ${(_b = err2 == null ? void 0 : err2.message) != null ? _b : "tool failed"}`;
      }
    }
    if (signal == null ? void 0 : signal.aborted)
      return { results, budgetHit, aborted: true };
    output = capText(output, MAX_SINGLE_TOOL_OUTPUT_CHARS);
    if (counted) {
      const remaining = maxToolChars - state.toolChars;
      if (output.length > remaining) {
        output = `${output.slice(0, Math.max(0, remaining))}

[truncated: tool output budget exhausted]`;
        state.budgetExhausted = true;
        budgetHit = true;
      }
      state.toolChars += output.length;
      if (state.toolChars >= maxToolChars && !state.budgetExhausted) {
        state.budgetExhausted = true;
        budgetHit = true;
      }
    }
    yield {
      type: "tool_result",
      id: tu.id,
      name: tu.name,
      output,
      isError,
      input: tu.input,
      durationMs: Date.now() - started,
      round
    };
    results.push({ id: tu.id, name: tu.name, output, isError });
  }
  return { results, budgetHit, aborted: false };
}
var BUDGET_NUDGE = "The tool output budget for this task is used up. Do not call any more tools; answer now with the information you already have.";

// src/agent/loop.ts
async function* runAgentLoop(args, adapter) {
  var _a, _b;
  const { app, systemPrompt, userMessage, priorMessages, allowedTools, signal } = args;
  const label = adapter.label;
  const maxRounds = resolveMaxRounds(args.maxRounds);
  const maxToolChars = resolveToolCharCap(args.maxCumulativeToolChars);
  const runCap = resolveRunTokenCap(args.maxRunTokens);
  const resolved = resolveTools(allowedTools);
  const toolNames = resolved.map((t) => t.name);
  const tools = resolved.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema
  }));
  const ctx = {
    app,
    args,
    toolNames,
    toolNameSet: new Set(toolNames),
    maxToolChars,
    state: { toolChars: 0, budgetExhausted: false }
  };
  const messages = buildPriorMessages(priorMessages != null ? priorMessages : [], { toolNames });
  pushMessage(messages, { role: "user", content: userMessage });
  const totalUsage = {};
  let anyTextEmitted = false;
  const done = (stopReason, rounds) => ({
    type: "done",
    stopReason,
    rounds,
    usage: totalUsage,
    toolChars: ctx.state.toolChars,
    totalTokens: runTokens(totalUsage)
  });
  const capError = (used) => ({
    type: "error",
    code: "run_cap",
    usage: totalUsage,
    message: `Agent stopped: this run used about ${used} tokens, over the limit of ${runCap} set in Settings \u2192 ogstack \u2192 Agent token limit. Raise the limit, or try a narrower task.`
  });
  for (let round = 0; round < maxRounds; round++) {
    if (signal == null ? void 0 : signal.aborted)
      return;
    const pendingTextChunks = [];
    const pendingToolCalls = [];
    let stopReason = null;
    let streamError = null;
    let capHit = false;
    const roundUsage = {};
    const usedBefore = runTokens(totalUsage);
    try {
      const stream = adapter.stream(systemPrompt, messages, tools, signal);
      for await (const evt of stream) {
        if (signal == null ? void 0 : signal.aborted)
          return;
        if (evt.type === "text") {
          if (!evt.text)
            continue;
          if (pendingTextChunks.length === 0 && anyTextEmitted)
            yield { type: "text_delta", text: "\n\n" };
          pendingTextChunks.push(evt.text);
          anyTextEmitted = true;
          yield { type: "text_delta", text: evt.text };
        } else if (evt.type === "tool_use") {
          const flagged = evt.inputError;
          const bad = typeof flagged === "string" && flagged ? flagged : !isPlainObject(evt.input) ? "input was not a JSON object" : void 0;
          pendingToolCalls.push({
            id: evt.id,
            name: evt.name,
            input: isPlainObject(evt.input) ? evt.input : {},
            ...bad ? { bad } : {},
            ...evt.providerData !== void 0 ? { providerData: evt.providerData } : {}
          });
        } else if (evt.type === "stop") {
          stopReason = evt.stopReason;
        } else if (evt.type === "usage") {
          mergeMax(roundUsage, evt.usage);
          yield { type: "usage", usage: evt.usage, round };
          if (runCap !== null && usedBefore + runTokens(roundUsage) > runCap) {
            capHit = true;
            break;
          }
        } else if (evt.type === "error") {
          streamError = evt.message || "unknown stream error";
          break;
        }
      }
    } catch (err2) {
      if (signal == null ? void 0 : signal.aborted)
        return;
      const e = err2;
      yield { type: "error", code: "api_error", message: (_b = (_a = e.body) != null ? _a : e.message) != null ? _b : `${label} API request failed` };
      return;
    }
    if (signal == null ? void 0 : signal.aborted)
      return;
    addUsage(totalUsage, roundUsage);
    if (capHit || runCap !== null && runTokens(totalUsage) > runCap && streamError === null) {
      yield capError(runTokens(totalUsage));
      return;
    }
    if (streamError !== null) {
      yield {
        type: "error",
        code: "stream_error",
        message: `${label} stopped with an error: ${streamError}. The reply above may be incomplete.`
      };
      return;
    }
    if (stopReason === null) {
      yield {
        type: "error",
        code: "stream_incomplete",
        message: `The connection ended before ${label} finished. The reply above may be incomplete.`
      };
      return;
    }
    if (stopReason === "max_tokens") {
      yield {
        type: "warning",
        code: "max_tokens",
        message: "The reply hit the output-token limit and was cut off. Raise the output token limit in settings or ask for a shorter answer."
      };
      if (pendingToolCalls.length > 0) {
        yield {
          type: "error",
          code: "truncated_tool_call",
          message: `${label} ran out of output tokens while writing a tool call, so the call was not run.`
        };
        return;
      }
      yield done(stopReason, round + 1);
      return;
    }
    if (stopReason !== "tool_use") {
      if (stopReason === "refusal") {
        yield { type: "warning", code: "refusal", message: `${label} declined to continue this request.` };
      } else if (!CLEAN_STOPS.has(stopReason)) {
        yield { type: "warning", code: "stop_reason", message: `${label} stopped early (reason: ${stopReason}).` };
      }
      yield done(stopReason, round + 1);
      return;
    }
    if (pendingToolCalls.length === 0) {
      yield {
        type: "error",
        code: "no_tool_call",
        message: `${label} asked to use a tool but no complete tool call arrived.`
      };
      return;
    }
    if (ctx.state.budgetExhausted) {
      yield {
        type: "error",
        code: "tool_budget",
        message: `Agent stopped: the tool output budget (${maxToolChars} characters) is used up. Try a narrower task.`
      };
      return;
    }
    const turnAssistantContent = [];
    if (pendingTextChunks.length > 0)
      turnAssistantContent.push({ type: "text", text: pendingTextChunks.join("") });
    for (const tu of pendingToolCalls) {
      turnAssistantContent.push({
        type: "tool_use",
        id: tu.id,
        name: tu.name,
        input: tu.input,
        ...tu.providerData !== void 0 ? { providerData: tu.providerData } : {}
      });
    }
    messages.push({ role: "assistant", content: turnAssistantContent });
    const outcome = yield* runToolCalls(ctx, pendingToolCalls, round);
    if (outcome.aborted)
      return;
    const resultBlocks = outcome.results.map((r) => ({
      type: "tool_result",
      tool_use_id: r.id,
      content: r.output,
      ...r.isError ? { is_error: true } : {}
    }));
    if (outcome.budgetHit) {
      yield {
        type: "warning",
        code: "tool_budget",
        message: `Tool output budget (${maxToolChars} characters) reached; ${label} was asked to answer with what it has.`
      };
      resultBlocks.push({ type: "text", text: BUDGET_NUDGE });
    }
    messages.push({ role: "user", content: resultBlocks });
  }
  yield {
    type: "error",
    code: "round_limit",
    message: `Agent gave up after ${maxRounds} tool rounds. Try a narrower task, raise max_rounds in the skill's frontmatter (current cap: ${HARD_MAX_TOOL_ROUNDS}), or use a more capable model.`
  };
}

// src/agent-loop.ts
function runClaudeAgent(args) {
  const provider = new ClaudeProvider(
    args.apiKey,
    args.model,
    typeof args.maxOutputTokens === "number" && args.maxOutputTokens > 0 ? { maxOutputTokens: args.maxOutputTokens } : {}
  );
  return runAgentLoop(args, {
    label: "Claude",
    stream: (system, messages, tools, signal) => provider.streamWithTools(system, messages, tools, signal)
  });
}

// src/agent/adapters/schema.ts
function toFunctionTools(tools) {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.input_schema }
  }));
}
var GEMINI_KEEP = /* @__PURE__ */ new Set(["type", "description", "properties", "required", "enum", "items"]);
function geminiSchema(node) {
  if (Array.isArray(node))
    return node.map(geminiSchema);
  if (!node || typeof node !== "object")
    return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "properties" && v && typeof v === "object") {
      out.properties = Object.fromEntries(
        Object.entries(v).map(([name, s]) => [name, geminiSchema(s)])
      );
    } else if (GEMINI_KEEP.has(k)) {
      out[k] = geminiSchema(v);
    }
  }
  return out;
}
function toGeminiTools(tools) {
  if (tools.length === 0)
    return [];
  return [
    {
      functionDeclarations: tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: geminiSchema(t.input_schema)
      }))
    }
  ];
}

// src/agent/adapters/stream.ts
async function* streamWithMachine(http, format, machine) {
  var _a;
  const handle = await openStream(http);
  const stats = newFrameStats();
  let sawDone = false;
  for await (const frame of readFrames(handle, format, stats)) {
    if (frame.kind === "done") {
      sawDone = true;
      break;
    }
    for (const evt of machine.feed(frame.json))
      yield evt;
    if (machine.finished)
      return;
  }
  if (stats.malformed > 0 && stats.frames === 0) {
    yield {
      type: "error",
      message: `The provider sent a response ogstack could not read (${(_a = stats.lastMalformed) != null ? _a : "not JSON"}).`
    };
    return;
  }
  for (const evt of machine.end(sawDone))
    yield evt;
}
function isRecord(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function parseToolArgs(text) {
  if (!text.trim())
    return { input: {} };
  try {
    const v = JSON.parse(text);
    if (isRecord(v))
      return { input: v };
    return { input: {}, error: "arguments were not a JSON object" };
  } catch (e) {
    return { input: {}, error: "arguments were cut off or not valid JSON" };
  }
}
function makeCallId(n) {
  return `call_${n}`;
}

// src/agent/adapters/gemini.ts
function toGeminiContents(messages) {
  var _a, _b;
  const nameById = /* @__PURE__ */ new Map();
  const out = [];
  for (const m of messages) {
    const blocks = toBlocks(m.content);
    const parts = [];
    for (const b of blocks) {
      if (b.type === "text") {
        if (b.text)
          parts.push({ text: b.text });
      } else if (b.type === "tool_use") {
        nameById.set(b.id, b.name);
        const part = { functionCall: { name: b.name, args: (_a = b.input) != null ? _a : {} } };
        const pd = b.providerData;
        if (pd && typeof pd.thoughtSignature === "string")
          part.thoughtSignature = pd.thoughtSignature;
        parts.push(part);
      } else if (b.type === "tool_result") {
        parts.push({
          functionResponse: {
            name: (_b = nameById.get(b.tool_use_id)) != null ? _b : "tool",
            response: b.is_error ? { error: b.content } : { output: b.content }
          }
        });
      }
    }
    if (parts.length === 0)
      continue;
    out.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return out;
}
var BLOCKED = /* @__PURE__ */ new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "LANGUAGE",
  "MALFORMED_FUNCTION_CALL",
  "UNEXPECTED_TOOL_CALL"
]);
function usageOf(u) {
  if (!isRecord(u))
    return void 0;
  const out = {};
  if (typeof u.promptTokenCount === "number")
    out.inputTokens = u.promptTokenCount;
  const cand = typeof u.candidatesTokenCount === "number" ? u.candidatesTokenCount : void 0;
  const thought = typeof u.thoughtsTokenCount === "number" ? u.thoughtsTokenCount : 0;
  if (cand !== void 0 || thought > 0)
    out.outputTokens = (cand != null ? cand : 0) + thought;
  if (typeof u.cachedContentTokenCount === "number")
    out.cacheReadTokens = u.cachedContentTokenCount;
  return Object.keys(out).length ? out : void 0;
}
var GeminiWireMachine = class {
  constructor() {
    this.finished = false;
    this.calls = [];
    this.finish = null;
  }
  feed(json) {
    var _a;
    if (!isRecord(json))
      return [];
    const out = [];
    if (isRecord(json.error)) {
      const msg = typeof json.error.message === "string" && json.error.message ? json.error.message : "The provider reported an error.";
      this.finished = true;
      return [...this.usageEvent(), { type: "error", message: msg }];
    }
    if (isRecord(json.promptFeedback) && typeof json.promptFeedback.blockReason === "string") {
      this.finished = true;
      return [
        ...this.usageEvent(),
        { type: "error", message: `Gemini blocked the prompt (${json.promptFeedback.blockReason}). Try rephrasing, or use a different model.` }
      ];
    }
    const u = usageOf(json.usageMetadata);
    if (u)
      this.usage = { ...(_a = this.usage) != null ? _a : {}, ...u };
    const cand = Array.isArray(json.candidates) && isRecord(json.candidates[0]) ? json.candidates[0] : void 0;
    const content = cand && isRecord(cand.content) ? cand.content : void 0;
    if (content && Array.isArray(content.parts)) {
      for (const raw of content.parts) {
        if (!isRecord(raw))
          continue;
        if (isRecord(raw.functionCall) && typeof raw.functionCall.name === "string") {
          this.calls.push({
            name: raw.functionCall.name,
            args: raw.functionCall.args,
            ...typeof raw.thoughtSignature === "string" ? { signature: raw.thoughtSignature } : {}
          });
        } else if (raw.thought !== true && typeof raw.text === "string" && raw.text) {
          out.push({ type: "text", text: raw.text });
        }
      }
    }
    const fin = cand == null ? void 0 : cand.finishReason;
    if (typeof fin === "string" && fin)
      this.finish = fin;
    return out;
  }
  usageEvent() {
    return this.usage ? [{ type: "usage", usage: this.usage }] : [];
  }
  end() {
    const out = this.usageEvent();
    if (this.finish === null) {
      out.push({ type: "error", message: "The stream ended before the reply was complete." });
      return out;
    }
    if (BLOCKED.has(this.finish)) {
      out.push({
        type: "error",
        message: `Gemini stopped the reply (${this.finish}). Try rephrasing, or use a different model.`
      });
      return out;
    }
    this.calls.forEach((c, i) => {
      const isObj2 = isRecord(c.args) || c.args === void 0;
      out.push({
        type: "tool_use",
        id: makeCallId(i + 1),
        name: c.name,
        input: isRecord(c.args) ? c.args : {},
        ...isObj2 ? {} : { inputError: "arguments were not a JSON object" },
        ...c.signature ? { providerData: { thoughtSignature: c.signature } } : {}
      });
    });
    let stopReason;
    if (this.finish === "MAX_TOKENS")
      stopReason = "max_tokens";
    else if (this.calls.length > 0 && this.finish === "STOP")
      stopReason = "tool_use";
    else if (this.finish === "STOP")
      stopReason = "end_turn";
    else
      stopReason = this.finish;
    out.push({ type: "stop", stopReason });
    return out;
  }
};
function geminiAdapter(cfg) {
  return {
    label: "Gemini",
    stream: (systemPrompt, messages, tools, signal) => {
      var _a, _b;
      const body = {
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: toGeminiContents(messages)
      };
      const declared = toGeminiTools(tools);
      if (declared.length > 0)
        body.tools = declared;
      if (cfg.maxOutputTokens && cfg.maxOutputTokens > 0)
        body.generationConfig = { maxOutputTokens: cfg.maxOutputTokens };
      return streamWithMachine(
        {
          url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`,
          // The key travels in a header, never the URL (A69).
          headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
          body,
          signal,
          timeouts: (_a = cfg.opts) == null ? void 0 : _a.timeouts,
          maxRetries: (_b = cfg.opts) == null ? void 0 : _b.maxRetries
        },
        "sse",
        new GeminiWireMachine()
      );
    }
  };
}

// src/agent/adapters/ollama.ts
var OLLAMA_IDLE_MS2 = 18e4;
var OLLAMA_RETRIES2 = 1;
var OllamaToolsUnsupportedError = class extends Error {
  constructor(model) {
    super(
      `The Ollama model "${model}" does not support tool use, so it cannot run agent skills. Pick a tool-capable model (for example llama3.1, llama3.2, qwen2.5 or mistral-nemo) in Settings \u2192 ogstack, or run this as a normal chat.`
    );
    this.name = "OllamaToolsUnsupportedError";
  }
};
function toOllamaMessages(systemPrompt, messages) {
  var _a;
  const out = [{ role: "system", content: systemPrompt }];
  const nameById = /* @__PURE__ */ new Map();
  for (const m of messages) {
    const blocks = toBlocks(m.content);
    if (m.role === "assistant") {
      const text = blocks.flatMap((b) => b.type === "text" ? [b.text] : []).join("");
      const calls = blocks.flatMap((b) => b.type === "tool_use" ? [b] : []);
      for (const c of calls)
        nameById.set(c.id, c.name);
      if (!text && calls.length === 0)
        continue;
      const msg = { role: "assistant", content: text };
      if (calls.length > 0)
        msg.tool_calls = calls.map((c) => {
          var _a2;
          return { function: { name: c.name, arguments: (_a2 = c.input) != null ? _a2 : {} } };
        });
      out.push(msg);
    } else {
      for (const b of blocks) {
        if (b.type === "tool_result") {
          out.push({ role: "tool", tool_name: (_a = nameById.get(b.tool_use_id)) != null ? _a : "tool", content: b.content });
        }
      }
      const text = blocks.flatMap((b) => b.type === "text" ? [b.text] : []).join("\n\n");
      if (text)
        out.push({ role: "user", content: text });
    }
  }
  return out;
}
var OllamaWireMachine = class {
  constructor() {
    this.finished = false;
    this.calls = [];
  }
  feed(json) {
    var _a;
    if (!isRecord(json))
      return [];
    if (typeof json.error === "string" && json.error) {
      this.finished = true;
      return [{ type: "error", message: json.error }];
    }
    if (isRecord(json.error)) {
      this.finished = true;
      return [{ type: "error", message: String((_a = json.error.message) != null ? _a : "Ollama reported an error.") }];
    }
    const out = [];
    const message = isRecord(json.message) ? json.message : void 0;
    if (message) {
      if (typeof message.content === "string" && message.content)
        out.push({ type: "text", text: message.content });
      if (Array.isArray(message.tool_calls)) {
        for (const raw of message.tool_calls) {
          const fn = isRecord(raw) && isRecord(raw.function) ? raw.function : void 0;
          if (fn && typeof fn.name === "string" && fn.name)
            this.calls.push({ name: fn.name, args: fn.arguments });
        }
      }
    }
    if (json.done === true) {
      this.finished = true;
      const usage = {};
      if (typeof json.prompt_eval_count === "number")
        usage.inputTokens = json.prompt_eval_count;
      if (typeof json.eval_count === "number")
        usage.outputTokens = json.eval_count;
      if (Object.keys(usage).length)
        out.push({ type: "usage", usage });
      this.calls.forEach((c, i) => {
        let input = {};
        let error;
        if (typeof c.args === "string")
          ({ input, error } = parseToolArgs(c.args));
        else if (isRecord(c.args))
          input = c.args;
        else if (c.args !== void 0 && c.args !== null)
          error = "arguments were not a JSON object";
        out.push({
          type: "tool_use",
          id: makeCallId(i + 1),
          name: c.name,
          input,
          ...error ? { inputError: error } : {}
        });
      });
      const reason = typeof json.done_reason === "string" ? json.done_reason : void 0;
      let stopReason;
      if (reason === "length")
        stopReason = "max_tokens";
      else if (this.calls.length > 0)
        stopReason = "tool_use";
      else if (reason === void 0 || reason === "stop" || reason === "load" || reason === "unload")
        stopReason = "end_turn";
      else
        stopReason = reason;
      out.push({ type: "stop", stopReason });
    }
    return out;
  }
  end() {
    return [{ type: "error", message: "The stream ended before the reply was complete." }];
  }
};
function isToolsUnsupported(err2) {
  if (!(err2 instanceof ProviderHttpError) || err2.status !== 400)
    return false;
  return /does not support tools|tools? (are )?not supported/i.test(err2.body);
}
function ollamaAdapter(cfg) {
  return {
    label: "Ollama",
    stream: async function* (systemPrompt, messages, tools, signal) {
      var _a, _b, _c, _d, _e;
      const wire = toOllamaMessages(systemPrompt, messages);
      const wireTools = tools.length > 0 ? toFunctionTools(tools) : void 0;
      const sizing = JSON.stringify(wire) + (wireTools ? JSON.stringify(wireTools) : "");
      const options = {
        num_ctx: computeNumCtx(
          { systemPrompt: sizing, userMessage: "", maxOutputTokens: cfg.maxOutputTokens },
          (_a = cfg.opts) == null ? void 0 : _a.minContext,
          (_b = cfg.opts) == null ? void 0 : _b.maxContext
        )
      };
      if (cfg.maxOutputTokens && cfg.maxOutputTokens > 0)
        options.num_predict = cfg.maxOutputTokens;
      const body = { model: cfg.model, messages: wire, stream: true, options };
      if (wireTools)
        body.tools = wireTools;
      try {
        yield* streamWithMachine(
          {
            url: `${cfg.host.replace(/\/$/, "")}/api/chat`,
            headers: { "Content-Type": "application/json" },
            body,
            signal,
            timeouts: { idleMs: OLLAMA_IDLE_MS2, ...(_c = cfg.opts) == null ? void 0 : _c.timeouts },
            maxRetries: (_e = (_d = cfg.opts) == null ? void 0 : _d.maxRetries) != null ? _e : OLLAMA_RETRIES2
          },
          "ndjson",
          new OllamaWireMachine()
        );
      } catch (err2) {
        if (isToolsUnsupported(err2))
          throw new OllamaToolsUnsupportedError(cfg.model);
        throw err2;
      }
    }
  };
}

// src/agent/adapters/openai.ts
function toOpenAIMessages(systemPrompt, messages) {
  const out = [{ role: "system", content: systemPrompt }];
  for (const m of messages) {
    const blocks = toBlocks(m.content);
    if (m.role === "assistant") {
      const text = blocks.flatMap((b) => b.type === "text" ? [b.text] : []).join("");
      const calls = blocks.flatMap((b) => b.type === "tool_use" ? [b] : []);
      if (!text && calls.length === 0)
        continue;
      const msg = { role: "assistant", content: text || null };
      if (calls.length > 0) {
        msg.tool_calls = calls.map((c) => {
          var _a;
          return {
            id: c.id,
            type: "function",
            function: { name: c.name, arguments: JSON.stringify((_a = c.input) != null ? _a : {}) }
          };
        });
      }
      out.push(msg);
    } else {
      for (const b of blocks) {
        if (b.type === "tool_result")
          out.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.content });
      }
      const text = blocks.flatMap((b) => b.type === "text" ? [b.text] : []).join("\n\n");
      if (text)
        out.push({ role: "user", content: text });
    }
  }
  return out;
}
function usageOf2(u) {
  if (!isRecord(u))
    return void 0;
  const out = {};
  if (typeof u.prompt_tokens === "number")
    out.inputTokens = u.prompt_tokens;
  if (typeof u.completion_tokens === "number")
    out.outputTokens = u.completion_tokens;
  const cached = isRecord(u.prompt_tokens_details) ? u.prompt_tokens_details.cached_tokens : void 0;
  if (typeof cached === "number")
    out.cacheReadTokens = cached;
  return Object.keys(out).length ? out : void 0;
}
var OpenAIWireMachine = class {
  constructor() {
    this.finished = false;
    this.calls = /* @__PURE__ */ new Map();
    this.finish = null;
  }
  feed(json) {
    var _a;
    if (!isRecord(json))
      return [];
    const out = [];
    if (isRecord(json.error)) {
      const e = json.error;
      const msg = typeof e.message === "string" && e.message ? e.message : "The provider reported an error.";
      const code = typeof e.type === "string" ? e.type : typeof e.code === "string" ? e.code : "";
      this.finished = true;
      return [...this.usageEvent(), { type: "error", message: code ? `${code}: ${msg}` : msg }];
    }
    const u = usageOf2(json.usage);
    if (u)
      this.usage = { ...(_a = this.usage) != null ? _a : {}, ...u };
    const choice = Array.isArray(json.choices) && isRecord(json.choices[0]) ? json.choices[0] : void 0;
    const delta = choice && isRecord(choice.delta) ? choice.delta : void 0;
    if (delta) {
      if (typeof delta.content === "string" && delta.content)
        out.push({ type: "text", text: delta.content });
      if (Array.isArray(delta.tool_calls)) {
        delta.tool_calls.forEach((raw, pos) => {
          var _a2;
          if (!isRecord(raw))
            return;
          const index = typeof raw.index === "number" ? raw.index : pos;
          const call = (_a2 = this.calls.get(index)) != null ? _a2 : { name: "", args: "" };
          if (typeof raw.id === "string" && raw.id)
            call.id = raw.id;
          const fn = isRecord(raw.function) ? raw.function : {};
          if (typeof fn.name === "string" && fn.name)
            call.name = call.name + fn.name;
          if (typeof fn.arguments === "string")
            call.args += fn.arguments;
          this.calls.set(index, call);
        });
      }
    }
    const finish2 = choice == null ? void 0 : choice.finish_reason;
    if (typeof finish2 === "string" && finish2)
      this.finish = finish2;
    return out;
  }
  usageEvent() {
    return this.usage ? [{ type: "usage", usage: this.usage }] : [];
  }
  end(sawDone) {
    var _a;
    const out = this.usageEvent();
    if (this.finish === null && !sawDone) {
      out.push({ type: "error", message: "The stream ended before the reply was complete." });
      return out;
    }
    const ordered = [...this.calls.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    let n = 0;
    for (const c of ordered) {
      n++;
      if (!c.name)
        continue;
      const { input, error } = parseToolArgs(c.args);
      out.push({
        type: "tool_use",
        id: (_a = c.id) != null ? _a : makeCallId(n),
        name: c.name,
        input,
        ...error ? { inputError: error } : {}
      });
    }
    out.push({ type: "stop", stopReason: this.stopReason(ordered.some((c) => c.name)) });
    return out;
  }
  stopReason(hasCalls) {
    switch (this.finish) {
      case "tool_calls":
      case "function_call":
        return "tool_use";
      case "stop":
      case null:
        return hasCalls ? "tool_use" : "end_turn";
      case "length":
        return "max_tokens";
      case "content_filter":
        return "refusal";
      default:
        return this.finish;
    }
  }
};
function openAICompatAdapter(cfg) {
  return {
    label: cfg.label,
    stream: (systemPrompt, messages, tools, signal) => {
      var _a, _b;
      const body = {
        model: cfg.model,
        messages: toOpenAIMessages(systemPrompt, messages),
        stream: true,
        stream_options: { include_usage: true }
      };
      if (tools.length > 0)
        body.tools = toFunctionTools(tools);
      if (cfg.maxOutputTokens && cfg.maxOutputTokens > 0)
        body[cfg.maxTokensField] = cfg.maxOutputTokens;
      return streamWithMachine(
        {
          url: cfg.url,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
          body,
          signal,
          timeouts: (_a = cfg.opts) == null ? void 0 : _a.timeouts,
          maxRetries: (_b = cfg.opts) == null ? void 0 : _b.maxRetries
        },
        "sse",
        new OpenAIWireMachine()
      );
    }
  };
}

// src/agent/run-agent.ts
var NATIVE_TOOL_PROVIDERS2 = /* @__PURE__ */ new Set(["claude", "openai", "grok", "gemini", "ollama"]);
function supportsNativeTools(provider) {
  return NATIVE_TOOL_PROVIDERS2.has(provider);
}
function runAgent(input) {
  var _a;
  const args = { ...input, model: ((_a = input.model) == null ? void 0 : _a.trim()) || DEFAULT_MODELS[input.provider] || "" };
  const maxOutputTokens = typeof args.maxOutputTokens === "number" && args.maxOutputTokens > 0 ? args.maxOutputTokens : void 0;
  switch (args.provider) {
    case "claude":
      return runClaudeAgent(args);
    case "openai":
      return runAgentLoop(
        args,
        openAICompatAdapter({
          label: "OpenAI",
          url: "https://api.openai.com/v1/chat/completions",
          apiKey: args.apiKey,
          model: args.model,
          maxTokensField: "max_completion_tokens"
          // No output cap is sent: older OpenAI models cap output below the
          // 8192 default and would reject the request (see docs/api/llm-providers.md).
        })
      );
    case "grok":
      return runAgentLoop(
        args,
        openAICompatAdapter({
          label: "Grok",
          url: "https://api.x.ai/v1/chat/completions",
          apiKey: args.apiKey,
          model: args.model,
          maxTokensField: "max_tokens"
        })
      );
    case "gemini":
      return runAgentLoop(args, geminiAdapter({ apiKey: args.apiKey, model: args.model, maxOutputTokens }));
    case "ollama":
      return runAgentLoop(
        args,
        ollamaAdapter({ host: args.ollamaHost || "http://localhost:11434", model: args.model, maxOutputTokens })
      );
    default:
      return unsupported(args.provider);
  }
}
async function* unsupported(provider) {
  yield {
    type: "error",
    code: "unsupported_provider",
    message: `${provider} does not support agent tools through ogstack's own tool loop. Use a plain chat, or switch to Claude, OpenAI, Gemini, Grok or Ollama.`
  };
}

// src/agent/runtime.ts
function resolveSkillRuntime(settings, skill = {}) {
  var _a, _b, _c;
  const wanted = ((_a = skill.provider) == null ? void 0 : _a.trim()) || settings.provider;
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MODELS, wanted)) {
    const who = skill.name ? `Skill "${skill.name}"` : "This skill";
    throw new Error(
      `${who} asks for provider "${wanted}", which ogstack does not know. Use one of: ${Object.keys(DEFAULT_MODELS).join(", ")}.`
    );
  }
  const provider = wanted;
  const modelOverride = (_c = (_b = skill.model) == null ? void 0 : _b.trim()) != null ? _c : "";
  const model = modelOverride || getModel(settings, provider).trim() || DEFAULT_MODELS[provider];
  const out = skill.maxOutputTokens;
  const maxOutputTokens = typeof out === "number" && Number.isFinite(out) && out > 0 ? Math.floor(out) : settings.maxOutputTokens;
  const cap = settings.agentMaxRunTokens;
  return {
    provider,
    model,
    apiKey: getApiKey(settings, provider),
    ollamaHost: settings.ollamaHost,
    maxOutputTokens,
    maxRunTokens: typeof cap === "number" && Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 0,
    overridden: provider !== settings.provider || modelOverride !== ""
  };
}

// src/chat/history.ts
var PROVIDER_WINDOWS = {
  claude: 2e5,
  "claude-cli": 2e5,
  openai: 128e3,
  "codex-cli": 128e3,
  gemini: 128e3,
  "gemini-cli": 128e3,
  grok: 131072,
  // Matches the Ollama provider's num_ctx ceiling.
  ollama: 32768
};
var FALLBACK_WINDOW_TOKENS = 32768;
var WINDOW_SAFETY_TOKENS = 512;
var PRIOR_TOOL_OUTPUT_CHARS = 2e3;
function modelWindowFor(provider, _model) {
  var _a;
  return (_a = PROVIDER_WINDOWS[provider]) != null ? _a : FALLBACK_WINDOW_TOKENS;
}
function outputReserveFor(window2, maxOutputTokens) {
  const want = typeof maxOutputTokens === "number" && maxOutputTokens > 0 ? maxOutputTokens : 8192;
  return Math.max(256, Math.min(Math.floor(want), Math.floor(window2 / 4)));
}
var EARLIER_OMITTED_MARKER = (n) => `[${n} earlier message${n === 1 ? " was" : "s were"} left out to fit the model's context window.]`;
function messageTokens(m) {
  var _a, _b, _c;
  let t = estimateTokens(m.content) + 4;
  for (const c of (_a = m.toolCalls) != null ? _a : []) {
    t += estimateTokens(JSON.stringify((_b = c.input) != null ? _b : {}));
    t += estimateTokens(((_c = c.output) != null ? _c : "").slice(0, PRIOR_TOOL_OUTPUT_CHARS));
  }
  return t;
}
function normaliseTurnOrder(messages) {
  var _a, _b;
  const out = [];
  for (const m of messages) {
    if (out.length === 0 && m.role === "assistant")
      continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      const calls = [...(_a = last.toolCalls) != null ? _a : [], ...(_b = m.toolCalls) != null ? _b : []];
      out[out.length - 1] = {
        ...last,
        content: [last.content, m.content].filter((s) => s.trim()).join("\n\n"),
        ...calls.length > 0 ? { toolCalls: calls } : {}
      };
    } else {
      out.push({ ...m });
    }
  }
  return out;
}
function fitHistoryToBudget(messages, budgetTokens) {
  if (messages.length === 0)
    return { messages: [], dropped: 0 };
  let used = 0;
  let start = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    const cost = messageTokens(messages[i]);
    const isLastTurn = i === messages.length - 1;
    if (!isLastTurn && used + cost > budgetTokens)
      break;
    used += cost;
    start = i;
  }
  while (start < messages.length - 1 && messages[start].role !== "user")
    start++;
  const dropped = start;
  const kept = messages.slice(start).map((m) => ({ ...m }));
  if (dropped > 0 && kept.length > 0 && kept[0].role === "user") {
    kept[0] = { ...kept[0], content: `${EARLIER_OMITTED_MARKER(dropped)}

${kept[0].content}` };
  }
  return { messages: kept, dropped };
}
function replayMessages(session) {
  return normaliseTurnOrder(getMessagesForReplay(session));
}
function historyTokens(messages) {
  return messages.reduce((n, m) => n + messageTokens(m), 0);
}
function toLLMMessages(messages) {
  const out = messages.map((m) => ({ role: m.role, content: m.content }));
  if (out.length === 0 || out[out.length - 1].role !== "user")
    out.push({ role: "user", content: "Continue." });
  return out;
}
function toAgentInput(messages) {
  const copy = [...messages];
  let userMessage = "Continue.";
  if (copy.length > 0 && copy[copy.length - 1].role === "user")
    userMessage = copy.pop().content;
  const prior = copy.map((m) => ({
    role: m.role,
    content: m.content,
    ...m.toolCalls && m.toolCalls.length > 0 ? { toolCalls: m.toolCalls } : {}
  }));
  return { prior, userMessage };
}
function sessionTokens(session) {
  return session ? historyTokens(session.messages) : 0;
}

// src/context-scout.ts
var SCOUT_CANDIDATE_CAP = 50;
var SCOUT_PREVIEW_CHARS = 200;
var SCOUT_TIMEOUT_MS = 8e3;
var MAX_PREVIEW_BYTES = 1e6;
function normaliseScoutPath(p) {
  return p.normalize("NFC").trim().replace(/\\/g, "/").replace(/^(\.\/)+/, "").replace(/^\/+/, "").toLowerCase();
}
function clamp01(n) {
  return Math.min(1, Math.max(0, n));
}
function previewOf2(content) {
  const body = content.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  return escapeForFraming(body.replace(/\s+/g, " ").trim().slice(0, SCOUT_PREVIEW_CHARS));
}
async function previewFor(c, ctx, app) {
  var _a, _b;
  const included = ctx.linkedNotes.find((n) => n.path === c.file.path && !n.summaryOnly);
  if (included)
    return previewOf2(included.content);
  if (!isContextFile(c.file) || ((_b = (_a = c.file.stat) == null ? void 0 : _a.size) != null ? _b : 0) > MAX_PREVIEW_BYTES)
    return "";
  try {
    return previewOf2(await readNoteText(app, c.file));
  } catch (e) {
    return "";
  }
}
async function scoutContext(candidates, ctx, app, settings, options) {
  var _a, _b, _c, _d, _e, _f, _g, _h;
  const topCandidates = candidates.slice(0, SCOUT_CANDIDATE_CAP);
  if (topCandidates.length === 0)
    return null;
  if (ctx.activeNote.excluded)
    return null;
  if ((_a = options == null ? void 0 : options.signal) == null ? void 0 : _a.aborted)
    return null;
  let failed = false;
  const fail = (reason) => {
    var _a2;
    if (!failed) {
      failed = true;
      try {
        (_a2 = options == null ? void 0 : options.onFailure) == null ? void 0 : _a2.call(options, reason);
      } catch (e) {
      }
    }
    return null;
  };
  const adapter = app.vault.adapter;
  const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
  const scoutProviderId = !settings.scoutProvider || settings.scoutProvider === "inherit" ? settings.provider : settings.scoutProvider;
  if (isCliProvider(scoutProviderId) && !((_b = settings.scoutModel) != null ? _b : "").trim())
    return null;
  let provider;
  try {
    provider = getScoutProvider(settings, cwd);
  } catch (err2) {
    return fail(`scout provider unavailable: ${(_c = err2 == null ? void 0 : err2.message) != null ? _c : String(err2)}`);
  }
  if (!provider)
    return null;
  const activeTitle = noteTitle(ctx.activeNote.path);
  const activePreview = previewOf2(ctx.activeNote.content);
  const previews = await Promise.all(topCandidates.map((c) => previewFor(c, ctx, app)));
  if ((_d = options == null ? void 0 : options.signal) == null ? void 0 : _d.aborted)
    return null;
  const candidateList = topCandidates.map((c, i) => `${i + 1}. "${noteTitle(c.file.path)}" \u2014 ${previews[i] || "[no preview]"}`).join("\n");
  const systemPrompt = `You are a relevance scorer. The user is working on a note titled "${activeTitle}".
Active note preview: ${activePreview}

Below are candidate linked notes. Score each for relevance to the active note on a scale of 0.0 to 1.0 and provide a one-line annotation.

Return ONLY a JSON array with this exact structure:
[{"path": "<exact path>", "score": <0.0-1.0>, "annotation": "<one line>"}]

Candidate notes:
${candidateList}

Paths for reference:
${topCandidates.map((c, i) => `${i + 1}. ${c.file.path}`).join("\n")}`;
  const ac = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => ac.abort();
  (_e = options == null ? void 0 : options.signal) == null ? void 0 : _e.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, SCOUT_TIMEOUT_MS);
  const stop = {};
  const collecting = collectStream(provider, systemPrompt, ac.signal, stop);
  collecting.catch(() => void 0);
  const aborted = new Promise((resolve) => {
    if (ac.signal.aborted)
      resolve("aborted");
    else
      ac.signal.addEventListener("abort", () => resolve("aborted"), { once: true });
  });
  let output;
  try {
    output = await Promise.race([collecting, aborted]);
  } catch (err2) {
    return fail(`scout request failed: ${(_f = err2 == null ? void 0 : err2.message) != null ? _f : String(err2)}`);
  } finally {
    clearTimeout(timer);
    (_g = options == null ? void 0 : options.signal) == null ? void 0 : _g.removeEventListener("abort", onExternalAbort);
  }
  if (output === "aborted") {
    return timedOut ? fail(`scout timed out after ${SCOUT_TIMEOUT_MS / 1e3}s`) : null;
  }
  if (!output.trim()) {
    return fail(stop.reason === "error" ? `scout request failed: ${(_h = stop.message) != null ? _h : "provider error"}` : "scout returned an empty response");
  }
  try {
    const jsonMatch = output.match(/\[[\s\S]*\]/);
    if (!jsonMatch)
      return fail("scout response had no JSON array");
    const parsed = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed))
      return fail("scout response was not a JSON array");
    const results = [];
    for (const r of parsed) {
      if (!r || typeof r.path !== "string")
        continue;
      const score = typeof r.score === "string" ? Number(r.score) : r.score;
      if (typeof score !== "number" || !Number.isFinite(score))
        continue;
      const annotation = typeof r.annotation === "string" ? r.annotation.replace(/\s+/g, " ").trim().slice(0, 240) : "";
      results.push({ path: r.path, score: clamp01(score), annotation });
    }
    return results;
  } catch (e) {
    return fail("scout response was not valid JSON");
  }
}
async function collectStream(provider, systemPrompt, signal, stop) {
  let result = "";
  for await (const chunk of provider.stream({
    systemPrompt,
    userMessage: "Score the candidate notes now.",
    signal,
    onStop: (info) => {
      stop.reason = info.reason;
      stop.message = info.message;
    }
  })) {
    if (signal.aborted)
      break;
    if (typeof chunk === "string")
      result += chunk;
  }
  return result;
}
function scoreMapOf(results) {
  return new Map(results.map((r) => [normaliseScoutPath(r.path), { ...r, score: clamp01(r.score) }]));
}
function applyScoutResults(ctx, scoutResults, highScoreThreshold = 0.5) {
  const scoreMap = scoreMapOf(scoutResults);
  const hide = ctx.budget === void 0;
  const updatedNotes = ctx.linkedNotes.map((note) => {
    const scout = scoreMap.get(normaliseScoutPath(note.path));
    if (!scout)
      return note;
    return {
      ...note,
      score: scout.score,
      annotation: `Scout: ${scout.annotation}`,
      summaryOnly: hide ? scout.score < highScoreThreshold : note.summaryOnly
    };
  });
  updatedNotes.sort((a, b) => b.score - a.score);
  return { ...ctx, linkedNotes: updatedNotes };
}
async function refillWithScoutResults(ctx, scoutResults, app, highScoreThreshold = 0.5, options) {
  var _a;
  if (ctx.budget === void 0 || ctx.linkedBudget === void 0 || ctx.candidates.length === 0) {
    return applyScoutResults(ctx, scoutResults, highScoreThreshold);
  }
  const scoreMap = scoreMapOf(scoutResults);
  const items = ctx.candidates.map((c) => {
    const scout = scoreMap.get(normaliseScoutPath(c.file.path));
    return {
      file: c.file,
      score: scout ? scout.score : c.score,
      depth: c.depth,
      backlink: c.backlink,
      via: c.via,
      sections: c.sections,
      annotation: scout ? `Scout: ${scout.annotation}` : void 0,
      lowPriority: scout ? scout.score < highScoreThreshold : false
    };
  });
  items.sort(
    (a, b) => Number(!!a.lowPriority) - Number(!!b.lowPriority) || b.score - a.score || (a.file.path < b.file.path ? -1 : 1)
  );
  const fill = await fillLinkedNotes(app, items, ctx.linkedBudget, options == null ? void 0 : options.signal);
  const oldLinkedUsed = ctx.linkedNotes.reduce(
    (sum, n) => {
      var _a2;
      return sum + ((_a2 = n.tokens) != null ? _a2 : estimateTokens(n.content)) + FRAME_OVERHEAD_TOKENS;
    },
    0
  );
  const used = Math.max(0, ctx.budget.used - oldLinkedUsed + fill.used);
  const activeTruncated = ((_a = ctx.truncated) != null ? _a : []).filter((t) => t.path === ctx.activeNote.path);
  const candidates = items.map((i) => {
    const orig = ctx.candidates.find((c) => c.file.path === i.file.path);
    return { ...orig, score: i.score };
  });
  sortCandidates(candidates);
  return {
    ...ctx,
    linkedNotes: fill.linked,
    candidates,
    included: fill.included,
    dropped: fill.dropped,
    truncated: [...activeTruncated, ...fill.truncated],
    omitted: fill.omitted,
    tokenCount: used,
    budget: { limit: ctx.budget.limit, used, remaining: Math.max(0, ctx.budget.limit - used) }
  };
}

// src/chat/prompt-builder.ts
var FREE_CHAT_BASE = "You are a concise AI assistant embedded in Obsidian. Help the user think through their notes. When listing or formatting, use markdown.";
var ASK_PROTOCOL_PROMPT = `

<!-- OGSTACK ASK PROTOCOL \u2014 MANDATORY -->
This UI does NOT show plain prose questions as interactive controls. If you need an answer from the user, you MUST wrap the question in <ASK>...</ASK> tags. A question written as ordinary prose will be missed and the user will not see a reply box.

# Format

Two shapes are valid:

A) Plain text \u2014 renders as a single textarea:
   <ASK>What is the target launch date?</ASK>

B) JSON with options \u2014 renders as radio buttons (single-select) or checkboxes (multi-select), plus an auto-added "Other" row that reveals a textbox:
   <ASK>{"question": "What kind of business is this?", "type": "single", "options": ["SaaS", "Service-based", "Marketplace", "Content / media"]}</ASK>
   <ASK>{"question": "Which channels are you using today?", "type": "multi", "options": ["Email", "Paid ads", "SEO", "Cold outbound", "Referrals"]}</ASK>

# Wrong vs right

WRONG (the user never sees a control \u2014 they'll just see prose):
  How will you help ecommerce businesses overcome their pain points?

RIGHT (renders as a textarea):
  <ASK>How will you help ecommerce businesses overcome their pain points related to visibility and conversion rates?</ASK>

RIGHT (renders as buttons):
  <ASK>{"question": "What is the primary metric you want to improve?", "type": "single", "options": ["Revenue", "Conversion rate", "Traffic", "Retention"]}</ASK>

# Rules

- Every interrogative directed at the user must live inside <ASK>...</ASK>. No exceptions.
- Prefer the JSON form whenever 2\u20136 distinct answers cover the realistic space. Users click faster than they type.
- Use plain text only when the answer is genuinely freeform (numbers, dates, names, descriptions, long opinions).
- Ask at most 3 ASKs per turn. Batch related questions; don't interleave them with explanations.
- Don't restate the question outside the tag \u2014 the UI shows the inner text.
- Set "allowOther": false only when "Other" makes no sense (e.g. yes/no). "Other" is on by default.
- If you have enough context to proceed, don't ask anything \u2014 just answer.
`;
var NO_NOTE_LINE = "(No active note open.)";
var FREE_CHAT_DEPTH = 2;
var MENTION_SHARE = 0.5;
var scoutCache = /* @__PURE__ */ new Map();
function mentionText(paths) {
  return paths.filter((p) => p && !/[\][|#]/.test(p)).map((p) => `[[${p}]]`).join(" ");
}
function basePromptFor(skill) {
  var _a;
  const own = ((_a = skill == null ? void 0 : skill.systemPrompt) == null ? void 0 : _a.trim()) ? skill.systemPrompt : "";
  return own || FREE_CHAT_BASE;
}
function noteBudgetFor(skill, settings, windowRoom) {
  var _a;
  const wanted = (_a = skill == null ? void 0 : skill.maxTokens) != null ? _a : settings.maxTokens;
  return Math.max(0, Math.floor(Math.min(wanted, windowRoom)));
}
async function buildTurnPrompt(input) {
  var _a, _b, _c;
  const { app, settings, skill, contextFile, signal } = input;
  const warnings = [];
  const base = basePromptFor(skill);
  const noteBudget = noteBudgetFor(skill, settings, input.windowRoom);
  let mentions = null;
  const mText = mentionText(input.mentionedPaths);
  if (mText) {
    const share = contextFile ? Math.floor(noteBudget * MENTION_SHARE) : noteBudget;
    mentions = await resolveMentionsDetailed(mText, app, {
      excludeFolders: settings.excludeFolders,
      excludeFrontmatterKey: settings.excludeFrontmatterKey,
      sourcePath: (_a = contextFile == null ? void 0 : contextFile.path) != null ? _a : "",
      tokenBudget: share
    });
    throwIfAborted2(signal);
  }
  const mentionTokens = (mentions == null ? void 0 : mentions.block) ? estimateTokens(mentions.block) : 0;
  let context = null;
  let vaultStr = "";
  if (contextFile) {
    try {
      context = await buildVaultContext(
        app,
        contextFile,
        settings,
        skill ? skill.maxDepth : FREE_CHAT_DEPTH,
        noteBudget,
        {
          reservedTokens: mentionTokens,
          liveText: input.liveText,
          selection: input.selection,
          includeBacklinks: input.includeBacklinks,
          includeTags: input.includeTags,
          includeFolderSiblings: input.includeFolderSiblings,
          signal
        }
      );
      if (context && skill && ((_b = input.useScout) != null ? _b : settings.scoutEnabled) && context.candidates.length > 0) {
        context = await applyScout(input, context, warnings);
      }
      if (context)
        vaultStr = formatVaultContext(context);
    } catch (err2) {
      if (isAbortError(err2) || (signal == null ? void 0 : signal.aborted))
        throw err2;
      warnings.push(`Couldn't read the note context: ${(_c = err2 == null ? void 0 : err2.message) != null ? _c : "unknown error"}. Answering without it.`);
    }
  }
  let systemPrompt;
  if (skill) {
    systemPrompt = injectVaultContext(base, vaultStr) + ASK_PROTOCOL_PROMPT;
  } else {
    systemPrompt = base + ASK_PROTOCOL_PROMPT + "\n\n" + (vaultStr || (contextFile ? "" : NO_NOTE_LINE));
  }
  if (mentions == null ? void 0 : mentions.block)
    systemPrompt += `

${mentions.block}`;
  systemPrompt = systemPrompt.trimEnd();
  if (!systemPrompt.trim())
    systemPrompt = FREE_CHAT_BASE;
  return { systemPrompt, context, mentions, warnings };
}
async function applyScout(input, ctx, warnings) {
  var _a, _b, _c;
  const { app, settings, signal } = input;
  const cacheKey = `${(_b = (_a = input.skill) == null ? void 0 : _a.name) != null ? _b : ""}|${(_c = ctx.staleKey) != null ? _c : ""}`;
  const cached = scoutCache.get(input.sessionId);
  let results = cached && cached.key === cacheKey ? cached.results : null;
  if (!results) {
    results = await scoutContext(ctx.candidates, ctx, app, settings, {
      signal,
      onFailure: (reason) => warnings.push(`Context ranking (Scout) failed: ${reason}`)
    });
    throwIfAborted2(signal);
    if (results && results.length > 0)
      scoutCache.set(input.sessionId, { key: cacheKey, results });
  }
  if (!results || results.length === 0)
    return ctx;
  return refillWithScoutResults(ctx, results, app, 0.5, { signal });
}
function throwIfAborted2(signal) {
  if (signal == null ? void 0 : signal.aborted) {
    const e = new Error("aborted");
    e.name = "AbortError";
    throw e;
  }
}

// src/chat/session-ops.ts
var import_obsidian8 = require("obsidian");
var MAX_MENTIONED_PATHS = 20;
function isScratchPath(path) {
  return !path || path === SCRATCH_NOTE_PATH;
}
async function updateSessionMeta(store, sessionId, patch) {
  const session = store.getSession(sessionId);
  if (!session)
    throw new Error(`Chat ${sessionId} not found`);
  let changed = false;
  for (const [k, v] of Object.entries(patch)) {
    const current = session[k];
    if (v === void 0) {
      if (current !== void 0) {
        delete session[k];
        changed = true;
      }
    } else if (JSON.stringify(current) !== JSON.stringify(v)) {
      session[k] = v;
      changed = true;
    }
  }
  if (changed)
    await store.replaceSessionMessages(sessionId, session.messages);
}
async function setSessionSkill(store, sessionId, skill, boundNotePath) {
  await store.setAgentSkill(sessionId, (skill == null ? void 0 : skill.agent) ? skill.name : void 0);
  const patch = { skillName: skill ? skill.name : void 0 };
  if (boundNotePath !== void 0)
    patch.boundNotePath = boundNotePath;
  await updateSessionMeta(store, sessionId, patch);
}
function mergeMentionedPaths(existing, added) {
  const out = [];
  for (const p of [...added].reverse().concat(existing != null ? existing : [])) {
    if (p && !out.includes(p))
      out.push(p);
  }
  return out.slice(0, MAX_MENTIONED_PATHS);
}
async function rememberMentions(store, sessionId, paths) {
  if (paths.length === 0)
    return;
  const session = store.getSession(sessionId);
  if (!session)
    return;
  const merged = mergeMentionedPaths(session.mentionedPaths, paths);
  await updateSessionMeta(store, sessionId, { mentionedPaths: merged });
}
async function appendAssistantMessage(store, sessionId, rec) {
  if (!store.getSession(sessionId))
    throw new Error(`Chat ${sessionId} not found`);
  return store.addMessage(sessionId, "assistant", rec.content, rec.toolCalls, {
    status: rec.status,
    errorText: rec.errorText
  });
}
async function dropTrailingAssistant(store, sessionId) {
  const session = store.getSession(sessionId);
  if (!session)
    return 0;
  let end = session.messages.length;
  while (end > 0 && session.messages[end - 1].role === "assistant")
    end--;
  const removed = session.messages.length - end;
  if (removed > 0)
    await store.replaceSessionMessages(sessionId, session.messages.slice(0, end));
  return removed;
}
function contextPathFor(session, activePath) {
  var _a;
  if (session.followNote)
    return activePath;
  const p = (_a = session.boundNotePath) != null ? _a : session.notePath;
  return isScratchPath(p) ? null : p;
}
function contextFileFor(app, session, activePath) {
  const p = contextPathFor(session, activePath);
  if (!p)
    return null;
  const f = app.vault.getAbstractFileByPath(p);
  return f instanceof import_obsidian8.TFile ? f : null;
}

// src/chat/pricing.ts
var PRICE_TABLE = [
  ["claude-sonnet-4", { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }],
  ["claude-haiku-4", { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }],
  ["gpt-4o-mini", { input: 0.15, output: 0.6 }],
  ["gpt-4o", { input: 2.5, output: 10 }],
  ["gemini-2.0-flash-lite", { input: 0.075, output: 0.3 }],
  ["gemini-2.0-flash", { input: 0.1, output: 0.4 }],
  ["grok-3-mini", { input: 0.3, output: 0.5 }],
  ["grok-2", { input: 2, output: 10 }]
];
function priceFor(provider, model) {
  if (provider === "ollama" || isCliProvider(provider))
    return null;
  const id = (model != null ? model : "").trim().toLowerCase();
  if (!id)
    return null;
  let best = null;
  for (const [prefix, price] of PRICE_TABLE) {
    if (id.startsWith(prefix) && (!best || prefix.length > best.len))
      best = { len: prefix.length, price };
  }
  return best ? best.price : null;
}
function estimateCostUsd(provider, model, usage) {
  var _a, _b, _c, _d, _e, _f;
  const price = priceFor(provider, model);
  if (!price || !usage)
    return null;
  if (usage.inputTokens === void 0 && usage.outputTokens === void 0)
    return null;
  const cacheRead = (_a = usage.cacheReadTokens) != null ? _a : 0;
  const cacheWrite = (_b = usage.cacheWriteTokens) != null ? _b : 0;
  const usd = (((_c = usage.inputTokens) != null ? _c : 0) * price.input + ((_d = usage.outputTokens) != null ? _d : 0) * price.output + cacheRead * ((_e = price.cacheRead) != null ? _e : price.input) + cacheWrite * ((_f = price.cacheWrite) != null ? _f : price.input)) / 1e6;
  return Number.isFinite(usd) ? usd : null;
}
function formatUsd(usd) {
  if (usd <= 0)
    return "~$0";
  if (usd < 1e-3)
    return "<$0.001";
  if (usd < 0.1)
    return `~$${usd.toFixed(3)}`;
  return `~$${usd.toFixed(2)}`;
}
function costLabel(provider, model, usage) {
  const usd = estimateCostUsd(provider, model, usage);
  return usd === null ? null : `${formatUsd(usd)} (estimate)`;
}
function priceTooltip(provider, model) {
  if (provider === "ollama")
    return "Runs locally: free, tokens only.";
  if (isCliProvider(provider))
    return "Billed by your CLI subscription: tokens only, no estimate.";
  const p = priceFor(provider, model);
  if (!p)
    return "No price on file for this model: tokens only.";
  return `Estimate only: ~$${p.input}/M input, ~$${p.output}/M output tokens (list prices, may be out of date).`;
}

// src/chat/context-report.ts
function title(path) {
  var _a, _b;
  return (_b = (_a = path.split("/").pop()) == null ? void 0 : _a.replace(/\.md$/, "")) != null ? _b : path;
}
function buildContextReport(ctx, mentions, opts) {
  var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l;
  const linked = ((_a = ctx == null ? void 0 : ctx.linkedNotes) != null ? _a : []).map((n) => {
    var _a2;
    const notes = [];
    if (n.truncated)
      notes.push("truncated");
    if (n.summaryOnly)
      notes.push("summary only");
    if (n.backlink)
      notes.push("backlink");
    if (n.section)
      notes.push(`section: ${n.section}`);
    return { path: n.path, title: title(n.path), tokens: (_a2 = n.tokens) != null ? _a2 : 0, note: notes.join(", ") || void 0 };
  });
  const ref = (r) => ({
    path: r.path,
    title: r.title || title(r.path),
    tokens: r.tokens,
    note: r.reason
  });
  return {
    preview: opts.preview,
    computedAt: (_b = opts.now) != null ? _b : Date.now(),
    activeNote: ctx ? {
      path: ctx.activeNote.path,
      truncated: !!ctx.activeNote.truncated,
      excluded: !!ctx.activeNote.excluded,
      live: opts.liveText
    } : null,
    linked,
    truncated: ((_c = ctx == null ? void 0 : ctx.truncated) != null ? _c : []).map(ref),
    dropped: ((_d = ctx == null ? void 0 : ctx.dropped) != null ? _d : []).map(ref),
    omitted: ((_e = ctx == null ? void 0 : ctx.omitted) != null ? _e : []).map(ref),
    excludedCount: (_f = ctx == null ? void 0 : ctx.excludedCount) != null ? _f : 0,
    capped: !!(ctx == null ? void 0 : ctx.capped),
    mentions: ((_g = mentions == null ? void 0 : mentions.resolved) != null ? _g : []).map((m) => ({
      path: m.path,
      title: m.title || title(m.path),
      tokens: m.tokens,
      note: m.truncated ? "truncated" : void 0
    })),
    unresolvedMentions: [...(_h = mentions == null ? void 0 : mentions.unresolved) != null ? _h : []],
    excludedMentions: [...(_i = mentions == null ? void 0 : mentions.excluded) != null ? _i : []],
    skippedMentions: [...(_j = mentions == null ? void 0 : mentions.skipped) != null ? _j : []],
    selectionChars: (_l = (_k = ctx == null ? void 0 : ctx.selection) == null ? void 0 : _k.length) != null ? _l : 0,
    backlinks: opts.backlinks,
    budget: (ctx == null ? void 0 : ctx.budget) ? { ...ctx.budget } : null
  };
}
function contextChipLabel(r, pendingNote) {
  var _a, _b;
  if (!r)
    return pendingNote ? `Context: ${title(pendingNote)}` : "Context: none";
  const parts = [];
  const head = r.activeNote ? r.activeNote.excluded ? "note excluded" : title(r.activeNote.path) : "no note";
  let s = `Context: ${head}`;
  if (r.linked.length > 0)
    s += ` + ${r.linked.length} linked`;
  if (r.dropped.length + r.omitted.length > 0)
    parts.push(`${r.dropped.length + r.omitted.length} dropped`);
  if (r.truncated.length > 0 || ((_a = r.activeNote) == null ? void 0 : _a.truncated))
    parts.push(`${r.truncated.length + (((_b = r.activeNote) == null ? void 0 : _b.truncated) ? 1 : 0)} truncated`);
  if (r.mentions.length > 0)
    parts.push(`${r.mentions.length} mention${r.mentions.length === 1 ? "" : "s"}`);
  if (r.selectionChars > 0)
    parts.push("selection");
  if (parts.length > 0)
    s += `, ${parts.join(", ")}`;
  return s;
}
function mentionProblems(r) {
  return [
    ...r.unresolvedMentions.map((u) => `[[${u}]] wasn't found`),
    ...r.excludedMentions.map((u) => `[[${u}]] is excluded by your privacy settings`),
    ...r.skippedMentions.map((u) => `[[${u}]] is too large to include`)
  ];
}
function formatTokens(n) {
  if (n === void 0 || !Number.isFinite(n))
    return "?";
  if (n >= 1e4)
    return `${Math.round(n / 1e3)}k`;
  if (n >= 1e3)
    return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}
function runInfoLabel(info) {
  var _a, _b, _c;
  const parts = [];
  const u = info.usage;
  if (u && (u.inputTokens !== void 0 || u.outputTokens !== void 0)) {
    let tokens = `${formatTokens(u.inputTokens)} in \xB7 ${formatTokens(u.outputTokens)} out tokens`;
    const cached = ((_a = u.cacheReadTokens) != null ? _a : 0) + ((_b = u.cacheWriteTokens) != null ? _b : 0);
    if (cached > 0)
      tokens += ` (${formatTokens((_c = u.cacheReadTokens) != null ? _c : 0)} cache read)`;
    parts.push(tokens);
    const cost = costLabel(info.provider, info.model, u);
    if (cost)
      parts.push(cost);
  } else {
    parts.push("token usage not reported by this provider");
  }
  if (info.rounds && info.rounds > 1)
    parts.push(`${info.rounds} rounds`);
  if (info.totalTokens !== void 0 && info.runCap && info.runCap > 0) {
    parts.push(`${info.capHit ? "hit the run cap: " : "run total "}${formatTokens(info.totalTokens)} of ${formatTokens(info.runCap)}`);
  }
  parts.push(`${(info.durationMs / 1e3).toFixed(1)} s`);
  return parts.join(" \xB7 ");
}
function addUsage2(a, b) {
  if (!b)
    return a;
  if (!a)
    return { ...b };
  const sum = (x, y) => x === void 0 && y === void 0 ? void 0 : (x != null ? x : 0) + (y != null ? y : 0);
  return {
    inputTokens: sum(a.inputTokens, b.inputTokens),
    outputTokens: sum(a.outputTokens, b.outputTokens),
    cacheReadTokens: sum(a.cacheReadTokens, b.cacheReadTokens),
    cacheWriteTokens: sum(a.cacheWriteTokens, b.cacheWriteTokens)
  };
}
var reports = /* @__PURE__ */ new Map();
var runs = /* @__PURE__ */ new Map();
function rememberContextReport(sessionId, r) {
  reports.set(sessionId, r);
}
function contextReportFor(sessionId) {
  var _a;
  return sessionId ? (_a = reports.get(sessionId)) != null ? _a : null : null;
}
function rememberRunInfo(sessionId, info) {
  runs.set(sessionId, info);
}
function runInfoFor(sessionId) {
  var _a;
  return sessionId ? (_a = runs.get(sessionId)) != null ? _a : null : null;
}
function renderContextPanel(panel, r, onOpenNote) {
  var _a, _b, _c;
  panel.empty();
  if (!r) {
    panel.createDiv({ cls: "gstack-bar2-context-empty", text: "Nothing computed yet. Press Refresh to preview what the next message sends." });
    return;
  }
  panel.createDiv({
    cls: "gstack-bar2-context-when",
    text: r.preview ? "Preview of what the next message sends" : "Sent with the last message"
  });
  const list = panel.createEl("ul", { cls: "gstack-bar2-context-list" });
  const item = (label, cls, n, path) => {
    const li = list.createEl("li", { cls: `gstack-bar2-context-item ${cls}` });
    const p = path != null ? path : n == null ? void 0 : n.path;
    if (p && onOpenNote) {
      const link = li.createEl("button", { cls: "gstack-bar2-context-note", text: label });
      link.addEventListener("click", () => onOpenNote(p));
    } else {
      li.createSpan({ cls: "gstack-bar2-context-note", text: label });
    }
    const extra = [];
    if (n == null ? void 0 : n.tokens)
      extra.push(`~${formatTokens(n.tokens)} tokens`);
    if (n == null ? void 0 : n.note)
      extra.push(n.note);
    if (extra.length)
      li.createSpan({ cls: "gstack-bar2-context-meta", text: ` \u2014 ${extra.join(", ")}` });
  };
  if (r.activeNote) {
    const a = r.activeNote;
    const flags = [a.excluded ? "excluded by privacy settings, not sent" : "", a.truncated ? "truncated" : "", a.live ? "unsaved editor text" : ""].filter(Boolean);
    item(`${title(a.path)} (open note)`, "is-active", { path: a.path, title: title(a.path), tokens: 0, note: flags.join(", ") || void 0 });
  } else {
    list.createEl("li", { cls: "gstack-bar2-context-item", text: "No note (scratch chat)" });
  }
  if (r.selectionChars > 0)
    list.createEl("li", { cls: "gstack-bar2-context-item is-selection", text: `Selection: ${r.selectionChars} characters` });
  for (const n of r.linked)
    item(n.title, "is-linked" + (((_a = n.note) == null ? void 0 : _a.includes("truncated")) ? " is-truncated" : ""), n);
  for (const n of r.mentions)
    item(`@${n.title}`, "is-mention", n);
  for (const n of r.dropped)
    item(n.title, "is-dropped", { ...n, note: `not sent: ${(_b = n.note) != null ? _b : "budget"}` });
  for (const n of r.omitted)
    item(n.title, "is-dropped", { ...n, note: `not sent: ${(_c = n.note) != null ? _c : "omitted"}` });
  for (const line of mentionProblems(r))
    list.createEl("li", { cls: "gstack-bar2-context-item is-warning", text: `\u26A0 ${line}` });
  if (r.excludedCount > 0) {
    list.createEl("li", {
      cls: "gstack-bar2-context-item is-excluded",
      text: `${r.excludedCount} linked note${r.excludedCount === 1 ? "" : "s"} withheld by privacy settings`
    });
  }
  if (r.capped)
    list.createEl("li", { cls: "gstack-bar2-context-item is-warning", text: "\u26A0 Link traversal hit its note cap; some linked notes were not considered" });
  if (r.budget) {
    panel.createDiv({
      cls: "gstack-bar2-context-budget",
      text: `Budget: ~${formatTokens(r.budget.used)} of ~${formatTokens(r.budget.limit)} tokens used, ~${formatTokens(r.budget.remaining)} left`
    });
  }
}

// src/chat/tool-details.ts
var metaById = /* @__PURE__ */ new Map();
var MAX_META = 500;
function rememberToolMeta(id, meta) {
  if (!id)
    return;
  if (metaById.size >= MAX_META) {
    const first = metaById.keys().next().value;
    if (first !== void 0)
      metaById.delete(first);
  }
  metaById.set(id, meta);
}
function toolMetaFor(id) {
  return id ? metaById.get(id) : void 0;
}
function snapshotPathOf(output) {
  const m = output.match(/previous version saved to ([^)\n]+)\)?/);
  return m ? m[1].trim() : null;
}
function short(v, n) {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > n ? s.slice(0, n - 1) + "\u2026" : s;
}
function toolSummary(t) {
  const args = Object.keys(t.input).map((k) => `${k}=${short(t.input[k], 60)}`).join(", ");
  return `${t.name}(${args})`;
}
function renderToolCallDetails(parent, calls) {
  const toolsEl = parent.createDiv({ cls: "gstack-bar2-agent-tools" });
  for (const t of calls) {
    const meta = { round: t.round, durationMs: t.durationMs, ...t.round === void 0 ? toolMetaFor(t.id) : {} };
    const details = toolsEl.createEl("details", {
      cls: "gstack-bar2-agent-tool-call" + (t.isError ? " gstack-bar2-agent-tool-error" : "") + (t.done ? "" : " is-running")
    });
    const summary = details.createEl("summary", { cls: "gstack-bar2-agent-tool-summary" });
    const mark = t.done ? t.isError ? " \u2715" : " \u2713" : " \u2026";
    summary.textContent = `\u{1F527} ${toolSummary(t)}${mark}`;
    const body = details.createDiv({ cls: "gstack-bar2-agent-tool-body" });
    const facts = [];
    if (meta.round !== void 0)
      facts.push(`round ${meta.round + 1}`);
    if (meta.durationMs !== void 0)
      facts.push(`${meta.durationMs} ms`);
    if (!t.done)
      facts.push("running\u2026");
    if (facts.length)
      body.createDiv({ cls: "gstack-bar2-agent-tool-facts", text: facts.join(" \xB7 ") });
    body.createDiv({ cls: "gstack-bar2-agent-tool-label", text: "Input" });
    body.createEl("pre", { cls: "gstack-bar2-agent-tool-pre", text: JSON.stringify(t.input, null, 2) });
    if (t.done) {
      body.createDiv({ cls: "gstack-bar2-agent-tool-label", text: t.isError ? "Error" : "Output" });
      body.createEl("pre", { cls: "gstack-bar2-agent-tool-pre", text: t.output || "(empty)" });
      const snap = snapshotPathOf(t.output);
      if (snap)
        body.createDiv({ cls: "gstack-bar2-agent-tool-snapshot", text: `Previous version saved to ${snap}` });
    }
  }
  return toolsEl;
}

// src/chat/turn-runner.ts
var AGENT_NO_TEXT = "_(The agent used tools but wrote no reply.)_";
var UNLOAD_NOTE = "Interrupted: Obsidian closed or the plugin was reloaded before the reply finished.";
var MAX_TOKENS_NOTE = "The reply hit the output-token limit and was cut off. Raise \u201CMax output tokens\u201D in Settings \u2192 ogstack or ask for a shorter answer.";
function resolveTurnMode(session, skills, provider) {
  var _a;
  const warnings = [];
  const agentName = session.agentSkillName;
  const name = agentName != null ? agentName : session.skillName;
  const skill = name ? (_a = skills.get(name)) != null ? _a : null : null;
  if (name && !skill) {
    warnings.push(`The skill /${name} is no longer installed, so this turn is answered as plain chat.`);
  }
  if (agentName && skill && skill.agent) {
    if (supportsNativeTools(provider))
      return { skill, mode: "agent-loop", warnings };
    if (isAgentCapableProvider(provider))
      return { skill, mode: "cli-agent", warnings };
    warnings.push(
      `/${skill.name} is an agent skill, but the ${provider} provider can't run its tools. This turn is answered as plain chat; switch to Claude, OpenAI, Gemini, Grok, Ollama, the Claude CLI or the Gemini CLI for tool use.`
    );
    return { skill, mode: "agent-fallback", warnings };
  }
  return { skill, mode: "chat", warnings };
}
function sessionSkill(session, skills) {
  var _a, _b;
  const name = (_a = session.agentSkillName) != null ? _a : session.skillName;
  return name ? (_b = skills.get(name)) != null ? _b : null : null;
}
function turnRuntime(settings, skill) {
  return resolveSkillRuntime(settings, skill != null ? skill : {});
}
function kickoffFor(skill, userMessage) {
  if (!skill)
    return userMessage;
  const t = userMessage.trim();
  const cmd = `/${skill.name}`;
  if (t === cmd || t.startsWith(cmd + " ") || t.startsWith(cmd + "\n")) {
    const rest = t.slice(cmd.length).trim();
    return `Run skill: ${cmd}` + (rest ? `

${rest}` : "");
  }
  return userMessage;
}
function vaultBasePath(app) {
  const adapter = app.vault.adapter;
  if (typeof adapter.getBasePath === "function")
    return adapter.getBasePath();
  if (typeof adapter.basePath === "string")
    return adapter.basePath;
  return void 0;
}
function liveEditorState(app, file) {
  var _a, _b;
  if (!file)
    return {};
  try {
    const view = app.workspace.getActiveViewOfType(import_obsidian9.MarkdownView);
    if (view && ((_a = view.file) == null ? void 0 : _a.path) === file.path && typeof ((_b = view.editor) == null ? void 0 : _b.getValue) === "function") {
      const ed = view.editor;
      const sel = typeof ed.getSelection === "function" ? ed.getSelection() : "";
      return { text: ed.getValue(), selection: sel && sel.trim() ? sel : void 0 };
    }
  } catch (e) {
  }
  return {};
}
function classifyStream(text, stop) {
  const has = text.trim().length > 0;
  switch (stop == null ? void 0 : stop.reason) {
    case "max_tokens":
      return { kind: has ? "partial" : "failed", text, errorText: MAX_TOKENS_NOTE };
    case "error": {
      const detail = stop.message ? `: ${stop.message}` : ".";
      return { kind: has ? "partial" : "failed", text, errorText: `The provider stopped with an error${detail}` };
    }
    case "unknown":
      return has ? { kind: "partial", text, errorText: "The connection ended before the reply finished; it may be incomplete." } : { kind: "failed", text, errorText: "The provider ended the reply without sending anything." };
    case "aborted":
      return { kind: "stopped", text };
    default:
      return has ? { kind: "ok", text } : { kind: "failed", text, errorText: "The model returned an empty reply." };
  }
}
async function executeTurn(deps, job, req) {
  var _a, _b, _c, _d;
  const label = job.snapshot.label;
  const started = Date.now();
  (_a = deps.setActivity) == null ? void 0 : _a.call(deps, "streaming", label);
  let outcome;
  try {
    outcome = await runTurn(deps, job, req);
    rememberRunInfo(req.sessionId, {
      provider: (_b = outcome.provider) != null ? _b : deps.settings.provider,
      model: outcome.model || "default",
      usage: (_c = job.snapshot.usage) != null ? _c : null,
      rounds: outcome.rounds,
      durationMs: Date.now() - started,
      totalTokens: outcome.totalTokens,
      runCap: outcome.totalTokens !== void 0 ? deps.settings.agentMaxRunTokens : void 0,
      capHit: outcome.capHit
    });
  } catch (err2) {
    const stopped = job.signal.aborted || isAbortError(err2);
    outcome = {
      status: stopped ? "stopped" : "error",
      text: "",
      errorText: stopped ? void 0 : describeProviderError(err2),
      warnings: [...job.snapshot.warnings],
      persisted: false
    };
  }
  (_d = deps.setActivity) == null ? void 0 : _d.call(
    deps,
    outcome.status === "error" ? "error" : outcome.status === "stopped" ? "idle" : "done",
    label
  );
  return outcome;
}
async function runTurn(deps, job, req) {
  var _a, _b, _c;
  const { app, settings, store } = deps;
  const signal = job.signal;
  const session = store.getSession(req.sessionId);
  if (!session)
    throw new Error("This chat no longer exists.");
  const runtime = turnRuntime(settings, sessionSkill(session, deps.getSkills()));
  const { skill, mode, warnings } = resolveTurnMode(session, deps.getSkills(), runtime.provider);
  warnings.forEach((w) => job.warn(w));
  const activePath = (_b = (_a = app.workspace.getActiveFile()) == null ? void 0 : _a.path) != null ? _b : null;
  const contextFile = contextFileFor(app, session, activePath);
  const wantedPath = contextPathFor(session, activePath);
  if (wantedPath && !contextFile) {
    job.warn(`The note this chat is about (${wantedPath}) was not found, so it is answered without that note.`);
  }
  const history = replayMessages(session);
  const window2 = modelWindowFor(runtime.provider, runtime.model);
  const outReserve = outputReserveFor(window2, runtime.maxOutputTokens);
  const baseTokens = estimateTokens(basePromptFor(skill) + ASK_PROTOCOL_PROMPT);
  const windowRoom = window2 - outReserve - baseTokens - historyTokens(history.slice(-2)) - WINDOW_SAFETY_TOKENS;
  const live = liveEditorState(app, contextFile);
  const prompt = await buildTurnPrompt({
    app,
    settings,
    sessionId: session.id,
    skill,
    contextFile,
    liveText: live.text,
    selection: live.selection,
    includeBacklinks: !!req.includeBacklinks,
    includeTags: !!req.includeTags,
    includeFolderSiblings: !!req.includeFolderSiblings,
    mentionedPaths: (_c = session.mentionedPaths) != null ? _c : [],
    windowRoom,
    signal
  });
  prompt.warnings.forEach((w) => job.warn(w));
  const report = buildContextReport(prompt.context, prompt.mentions, {
    preview: false,
    liveText: live.text !== void 0,
    backlinks: !!req.includeBacklinks
  });
  rememberContextReport(session.id, report);
  job.update({ context: report });
  if (prompt.mentions && prompt.mentions.skipped.length > 0) {
    job.warn(`Some mentioned notes didn't fit the token budget: ${prompt.mentions.skipped.join(", ")}`);
  }
  const historyBudget = window2 - outReserve - estimateTokens(prompt.systemPrompt) - WINDOW_SAFETY_TOKENS;
  const fit = fitHistoryToBudget(history, historyBudget);
  if (fit.dropped > 0) {
    job.warn(`${EARLIER_OMITTED_MARKER(fit.dropped)} Use Compact to summarize them.`);
  }
  if (signal.aborted)
    return finish(deps, job, req.sessionId, { kind: "stopped", text: "" });
  job.update({ phase: "streaming", agent: mode === "agent-loop" });
  const result = mode === "agent-loop" ? await streamAgent(deps, job, runtime, skill, prompt.systemPrompt, fit.messages, req.kickoff) : await streamChat(deps, job, runtime, skill, prompt.systemPrompt, fit.messages);
  const outcome = await finish(deps, job, req.sessionId, result);
  return { ...outcome, provider: runtime.provider, model: runtime.model || "default" };
}
async function streamChat(deps, job, runtime, skill, systemPrompt, messages) {
  const { app, settings } = deps;
  const signal = job.signal;
  let text = "";
  let stop = null;
  try {
    const provider = runtime.overridden ? getProviderFor(settings, { provider: runtime.provider, model: skill == null ? void 0 : skill.model }, vaultBasePath(app)) : getProvider(settings, vaultBasePath(app));
    const stream = provider.stream({
      systemPrompt,
      messages: toLLMMessages(messages),
      signal,
      maxOutputTokens: runtime.maxOutputTokens,
      onStop: (info) => {
        stop = info;
      },
      onUsage: (u) => {
        job.update({ usage: { ...u } });
      }
    });
    for await (const token of stream) {
      if (signal.aborted)
        break;
      text += token;
      job.update({ text });
    }
  } catch (err2) {
    if (signal.aborted)
      return { kind: "stopped", text };
    if (isAbortError(err2))
      return { kind: text.trim() ? "partial" : "failed", text, errorText: "The request was cancelled before it finished." };
    return { kind: text.trim() ? "partial" : "failed", text, errorText: describeProviderError(err2) };
  }
  if (signal.aborted)
    return { kind: "stopped", text };
  return classifyStream(text, stop);
}
async function streamAgent(deps, job, runtime, skill, systemPrompt, messages, kickoff) {
  var _a, _b, _c;
  const { app, settings } = deps;
  const signal = job.signal;
  const { prior, userMessage } = toAgentInput(messages);
  const calls = [];
  let text = "";
  let done = false;
  let rounds;
  let usage = null;
  let maxTokens = false;
  let capHit = false;
  let totalTokens;
  let errorText;
  try {
    const events = runAgent({
      app,
      provider: runtime.provider,
      apiKey: runtime.apiKey,
      ollamaHost: runtime.ollamaHost,
      model: runtime.model,
      systemPrompt,
      userMessage: kickoff != null ? kickoff : kickoffFor(skill, userMessage),
      priorMessages: prior,
      allowedTools: skill.allowedTools,
      signal,
      allowWrites: settings.allowAgentWrites,
      maxRounds: skill.maxRounds,
      excludeFolders: settings.excludeFolders,
      excludeFrontmatterKey: settings.excludeFrontmatterKey,
      allowedWriteFolders: settings.allowedWriteFolders,
      maxOutputTokens: runtime.maxOutputTokens,
      maxRunTokens: runtime.maxRunTokens,
      confirmWrite: deps.confirmWrite ? (info) => deps.confirmWrite(info, signal) : void 0
    });
    for await (const evt of events) {
      if (signal.aborted)
        break;
      if (evt.type === "text_delta") {
        text += evt.text;
        job.update({ text });
      } else if (evt.type === "tool_call") {
        calls.push({ id: evt.id, name: evt.name, input: evt.input, output: "", isError: false, done: false });
        job.update({ toolCalls: [...calls] });
      } else if (evt.type === "tool_result") {
        const c = calls.find((x) => x.id === evt.id && !x.done);
        if (c) {
          c.output = evt.output;
          c.isError = evt.isError;
          c.done = true;
          c.round = evt.round;
          c.durationMs = evt.durationMs;
          rememberToolMeta(c.id, { round: evt.round, durationMs: evt.durationMs });
          job.update({ toolCalls: [...calls] });
        }
      } else if (evt.type === "warning") {
        if (evt.code === "max_tokens")
          maxTokens = true;
        job.warn(evt.message);
      } else if (evt.type === "error") {
        errorText = evt.message;
        if (evt.code === "run_cap") {
          capHit = true;
          if (evt.usage) {
            usage = (_a = addUsage2(usage, evt.usage)) != null ? _a : usage;
            job.update({ usage: usage ? { ...usage } : null });
            const spent = ((_b = evt.usage.inputTokens) != null ? _b : 0) + ((_c = evt.usage.outputTokens) != null ? _c : 0);
            if (spent > 0)
              totalTokens = spent;
          }
        } else if (evt.code === "unsupported_provider") {
          errorText = `${runtime.provider} can't run agent tools in ogstack. Use a plain chat, or switch to Claude, OpenAI, Gemini, Grok or Ollama.`;
        }
      } else if (evt.type === "usage") {
        usage = addUsage2(usage, evt.usage);
        job.update({ usage });
      } else if (evt.type === "done") {
        done = true;
        rounds = evt.rounds;
        if (evt.totalTokens !== void 0)
          totalTokens = evt.totalTokens;
        if (evt.usage && Object.keys(evt.usage).length > 0)
          job.update({ usage: { ...evt.usage } });
      }
    }
  } catch (err2) {
    if (!signal.aborted)
      errorText = describeProviderError(err2);
  }
  const toolCalls = calls.map(({ done: _d, round: _r, durationMs: _ms, ...c }) => c);
  const content = text.trim() ? text : toolCalls.length > 0 ? AGENT_NO_TEXT : "";
  const has = !!content;
  if (signal.aborted)
    return { kind: "stopped", text: content, toolCalls, totalTokens };
  if (errorText)
    return { kind: has ? "partial" : "failed", text: content, errorText, toolCalls, totalTokens, capHit };
  if (!done) {
    return {
      kind: has ? "partial" : "failed",
      text: content,
      errorText: "The agent stopped before finishing; the reply may be incomplete.",
      toolCalls,
      totalTokens
    };
  }
  if (maxTokens)
    return { kind: has ? "partial" : "failed", text: content, errorText: MAX_TOKENS_NOTE, toolCalls, totalTokens };
  if (!has)
    return { kind: "failed", text: "", errorText: "The model returned an empty reply." };
  return { kind: "ok", text: content, toolCalls, rounds, totalTokens };
}
async function finish(deps, job, sessionId, r) {
  var _a, _b;
  const warnings = [...job.snapshot.warnings];
  let status;
  let stored;
  if (r.kind === "stopped") {
    status = "stopped";
    const errorText2 = job.stopReason === "unload" ? UNLOAD_NOTE : void 0;
    stored = r.text.trim() ? { content: r.text, status: "stopped", errorText: errorText2 } : null;
  } else if (r.kind === "failed") {
    status = "error";
    stored = { content: "", status: "error", errorText: r.errorText };
  } else if (r.kind === "partial") {
    status = "partial";
    stored = { content: r.text, status: "partial", errorText: r.errorText };
  } else {
    status = "ok";
    stored = { content: r.text, status: "ok" };
  }
  let persisted = false;
  let errorText = r.errorText;
  if (stored) {
    try {
      await appendAssistantMessage(deps.store, sessionId, { ...stored, toolCalls: r.toolCalls });
      persisted = true;
    } catch (err2) {
      errorText = `Couldn't save the reply: ${(_a = err2 == null ? void 0 : err2.message) != null ? _a : "unknown error"}`;
      status = "error";
    }
  }
  return {
    status,
    text: r.text,
    errorText,
    warnings,
    persisted,
    usage: (_b = job.snapshot.usage) != null ? _b : null,
    context: job.snapshot.context,
    rounds: r.rounds,
    totalTokens: r.totalTokens,
    capHit: r.capHit
  };
}
async function previewTurnContext(deps, session, opts = {}) {
  var _a, _b, _c;
  const { app, settings } = deps;
  const runtime = turnRuntime(settings, sessionSkill(session, deps.getSkills()));
  const { skill } = resolveTurnMode(session, deps.getSkills(), runtime.provider);
  const activePath = (_b = (_a = app.workspace.getActiveFile()) == null ? void 0 : _a.path) != null ? _b : null;
  const contextFile = contextFileFor(app, session, activePath);
  const history = replayMessages(session);
  const window2 = modelWindowFor(runtime.provider, runtime.model);
  const outReserve = outputReserveFor(window2, runtime.maxOutputTokens);
  const baseTokens = estimateTokens(basePromptFor(skill) + ASK_PROTOCOL_PROMPT);
  const windowRoom = window2 - outReserve - baseTokens - historyTokens(history.slice(-2)) - WINDOW_SAFETY_TOKENS;
  const live = liveEditorState(app, contextFile);
  const prompt = await buildTurnPrompt({
    app,
    settings,
    sessionId: session.id,
    skill,
    contextFile,
    liveText: live.text,
    selection: live.selection,
    includeBacklinks: !!opts.includeBacklinks,
    includeTags: !!opts.includeTags,
    includeFolderSiblings: !!opts.includeFolderSiblings,
    mentionedPaths: (_c = session.mentionedPaths) != null ? _c : [],
    windowRoom,
    signal: opts.signal,
    useScout: false
  });
  return buildContextReport(prompt.context, prompt.mentions, {
    preview: true,
    liveText: live.text !== void 0,
    backlinks: !!opts.includeBacklinks
  });
}

// src/chat/compaction.ts
var COMPACT_HEADER = "**[Earlier conversation, compacted]**";
var MIN_SUMMARY_CHARS = 40;
var PER_MESSAGE_CHARS = 4e3;
var TOTAL_INPUT_CHARS = 48e3;
var SUMMARY_OUTPUT_TOKENS = 2048;
function splitForCompaction(messages) {
  if (messages.length < 4)
    return null;
  let start = messages.length - 2;
  if (messages[start].role !== "assistant" && start - 1 >= 2 && messages[start - 1].role === "assistant")
    start -= 1;
  return { older: messages.slice(0, start), recent: messages.slice(start) };
}
function clip2(s, n) {
  return s.length <= n ? s : `${s.slice(0, n)} [\u2026${s.length - n} more chars]`;
}
function buildCompactionInput(messages) {
  const blocks = messages.map((m, i) => {
    var _a;
    const tag = `turn-${i + 1} ${m.role}`;
    const toolLines = ((_a = m.toolCalls) != null ? _a : []).map((t) => {
      var _a2, _b;
      return `  [tool: ${t.name}(${clip2(JSON.stringify((_a2 = t.input) != null ? _a2 : {}), 120)}) \u2192 ${t.isError ? "ERROR" : clip2((_b = t.output) != null ? _b : "", 200)}]`;
    }).join("\n");
    const body = clip2(m.content, PER_MESSAGE_CHARS);
    return `[${tag}]
${toolLines ? `${toolLines}
` : ""}${body}
[/${tag}]`;
  });
  const kept = [];
  let total = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (total + blocks[i].length > TOTAL_INPUT_CHARS && kept.length > 0) {
      kept.unshift(`[${i + 1} earliest turn(s) left out for length]`);
      break;
    }
    kept.unshift(blocks[i]);
    total += blocks[i].length;
  }
  return kept.join("\n\n");
}
function validateSummary(summary) {
  const t = summary.trim();
  if (!t)
    return "the summary came back empty";
  if (t.length < MIN_SUMMARY_CHARS)
    return "the summary was too short to trust";
  return null;
}
function compactedMessages(summary, recent) {
  return [{ role: "user", content: `${COMPACT_HEADER}

${summary.trim()}`, timestamp: Date.now() }, ...recent];
}
async function compactSession(deps, job, sessionId) {
  var _a, _b;
  const { store, settings, app } = deps;
  const session = store.getSession(sessionId);
  if (!session)
    return { ok: false, reason: "this chat no longer exists" };
  const split = splitForCompaction(session.messages);
  if (!split || split.older.length < 2)
    return { ok: false, reason: "there isn't enough earlier conversation to compact yet" };
  const before = { length: session.messages.length, last: (_a = session.messages[session.messages.length - 1]) == null ? void 0 : _a.timestamp };
  let backupPath = null;
  try {
    backupPath = await store.backupSession(sessionId);
  } catch (e) {
    backupPath = null;
  }
  if (!backupPath)
    return { ok: false, reason: "a backup of the chat couldn't be made, so nothing was changed" };
  const prompt = "Summarize the following conversation into a compact set of key points. Preserve all decisions, facts the user shared, conclusions reached, AND every distinct vault note already explored or modified by agent tools (so the agent doesn't re-read them later). Be brief.\n\n" + buildCompactionInput(split.older);
  let summary = "";
  try {
    const provider = getProvider(settings, vaultBasePath(app));
    const stream = provider.stream({
      systemPrompt: "You compress conversations losslessly into concise bullet points.",
      userMessage: prompt,
      signal: job.signal,
      maxOutputTokens: SUMMARY_OUTPUT_TOKENS
    });
    for await (const token of stream) {
      if (job.signal.aborted)
        break;
      summary += token;
    }
  } catch (err2) {
    if (job.signal.aborted)
      return { ok: false, reason: "compaction was stopped" };
    return { ok: false, reason: describeProviderError(err2) };
  }
  if (job.signal.aborted)
    return { ok: false, reason: "compaction was stopped" };
  const bad = validateSummary(summary);
  if (bad)
    return { ok: false, reason: `${bad}; the chat was left unchanged` };
  const now = store.getSession(sessionId);
  if (!now)
    return { ok: false, reason: "this chat no longer exists" };
  if (now.messages.length !== before.length || ((_b = now.messages[now.messages.length - 1]) == null ? void 0 : _b.timestamp) !== before.last) {
    return { ok: false, reason: "the chat changed while it was being summarized; try again" };
  }
  await store.replaceSessionMessages(sessionId, compactedMessages(summary, split.recent));
  return { ok: true, backupPath, removed: split.older.length };
}

// src/chat/turn-registry.ts
var TurnJob = class {
  constructor(sessionId, label) {
    this.controller = new AbortController();
    this.stopReason = null;
    this.ended = false;
    this.listeners = /* @__PURE__ */ new Set();
    this.snapshot = { sessionId, label, phase: "preparing", text: "", toolCalls: [], warnings: [], agent: false };
  }
  get signal() {
    return this.controller.signal;
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  update(patch) {
    Object.assign(this.snapshot, patch);
    for (const l of this.listeners) {
      try {
        l(this.snapshot);
      } catch (e) {
      }
    }
  }
  warn(message) {
    if (!this.snapshot.warnings.includes(message))
      this.update({ warnings: [...this.snapshot.warnings, message] });
  }
  stop(reason = "user") {
    if (this.ended)
      return;
    if (!this.stopReason)
      this.stopReason = reason;
    this.controller.abort();
  }
};
var TurnRegistry = class {
  constructor() {
    this.jobs = /* @__PURE__ */ new Map();
    this.listeners = /* @__PURE__ */ new Set();
  }
  /** Take the session's lock. Returns null when a turn is already running for it. */
  begin(sessionId, label) {
    if (this.jobs.has(sessionId))
      return null;
    const job = new TurnJob(sessionId, label);
    this.jobs.set(sessionId, job);
    this.emit(sessionId);
    return job;
  }
  /** Release the lock. Idempotent. */
  end(job) {
    if (job.ended)
      return;
    job.ended = true;
    if (this.jobs.get(job.snapshot.sessionId) === job)
      this.jobs.delete(job.snapshot.sessionId);
    this.emit(job.snapshot.sessionId);
  }
  get(sessionId) {
    return sessionId ? this.jobs.get(sessionId) : void 0;
  }
  isBusy(sessionId) {
    return !!sessionId && this.jobs.has(sessionId);
  }
  activeCount() {
    return this.jobs.size;
  }
  onChange(fn) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  /** Plugin unload: stop every running turn (each persists what it has as "stopped"). */
  stopAll(reason = "unload") {
    for (const job of [...this.jobs.values()])
      job.stop(reason);
  }
  emit(sessionId) {
    for (const l of this.listeners) {
      try {
        l(sessionId);
      } catch (e) {
      }
    }
  }
};
var registries = /* @__PURE__ */ new WeakMap();
function turnRegistryFor(store) {
  let r = registries.get(store);
  if (!r) {
    r = new TurnRegistry();
    registries.set(store, r);
  }
  return r;
}

// src/chat/write-approval.ts
var import_obsidian10 = require("obsidian");
var MAX_DIFF_CELLS = 4e6;
function lineDiff(before, after) {
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start])
    start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head = a.slice(0, start).map((text) => ({ kind: "same", text }));
  const tail = a.slice(endA).map((text) => ({ kind: "same", text }));
  const ma = a.slice(start, endA);
  const mb = b.slice(start, endB);
  let mid;
  if (ma.length * mb.length > MAX_DIFF_CELLS) {
    mid = [...ma.map((text) => ({ kind: "del", text })), ...mb.map((text) => ({ kind: "add", text }))];
  } else {
    const n = ma.length;
    const m = mb.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i2 = n - 1; i2 >= 0; i2--) {
      for (let j2 = m - 1; j2 >= 0; j2--) {
        dp[i2][j2] = ma[i2] === mb[j2] ? dp[i2 + 1][j2 + 1] + 1 : Math.max(dp[i2 + 1][j2], dp[i2][j2 + 1]);
      }
    }
    mid = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (ma[i] === mb[j]) {
        mid.push({ kind: "same", text: ma[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        mid.push({ kind: "del", text: ma[i++] });
      } else {
        mid.push({ kind: "add", text: mb[j++] });
      }
    }
    while (i < n)
      mid.push({ kind: "del", text: ma[i++] });
    while (j < m)
      mid.push({ kind: "add", text: mb[j++] });
  }
  return [...head, ...mid, ...tail];
}
function diffStats(ops) {
  let added = 0;
  let removed = 0;
  for (const o of ops) {
    if (o.kind === "add")
      added++;
    else if (o.kind === "del")
      removed++;
  }
  return { added, removed };
}
var CONTEXT_LINES = 3;
var MAX_SHOWN_LINES = 400;
function collapseDiff(ops) {
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, i) => {
    if (o.kind === "same")
      return;
    for (let k = Math.max(0, i - CONTEXT_LINES); k <= Math.min(ops.length - 1, i + CONTEXT_LINES); k++)
      keep[k] = true;
  });
  const out = [];
  let gap = 0;
  ops.forEach((o, i) => {
    if (keep[i]) {
      if (gap > 0)
        out.push({ kind: "gap", count: gap });
      gap = 0;
      out.push(o);
    } else
      gap++;
  });
  if (gap > 0)
    out.push({ kind: "gap", count: gap });
  return out;
}
function describeWrite(info) {
  if (info.before === null)
    return `Create ${info.path}`;
  return info.mode === "append" ? `Append to ${info.path}` : `Overwrite ${info.path}`;
}
function renderWriteApproval(el, info, decide) {
  var _a;
  el.empty();
  el.addClass("gstack-write-approval");
  el.createEl("h2", { text: "Allow this agent write?" });
  const meta = el.createDiv({ cls: "gstack-write-approval-meta" });
  meta.createDiv({ cls: "gstack-write-approval-action", text: describeWrite(info) });
  const ops = lineDiff((_a = info.before) != null ? _a : "", info.after);
  const stats = diffStats(ops);
  meta.createDiv({
    cls: "gstack-write-approval-stats",
    text: `+${stats.added} / \u2212${stats.removed} lines` + (info.before !== null ? " \xB7 the current version is saved to the snapshot folder first" : " \xB7 new note")
  });
  const diff = el.createDiv({ cls: "gstack-write-approval-diff" });
  diff.setAttribute("role", "region");
  diff.setAttribute("aria-label", `Changes to ${info.path}`);
  diff.tabIndex = 0;
  let shown = 0;
  for (const row of collapseDiff(ops)) {
    if (shown >= MAX_SHOWN_LINES) {
      diff.createDiv({ cls: "gstack-write-approval-gap", text: "\u2026 more changes not shown" });
      break;
    }
    if (row.kind === "gap") {
      diff.createDiv({ cls: "gstack-write-approval-gap", text: `\u2026 ${row.count} unchanged line${row.count === 1 ? "" : "s"}` });
      continue;
    }
    const sign = row.kind === "add" ? "+" : row.kind === "del" ? "\u2212" : " ";
    diff.createDiv({ cls: `gstack-write-approval-line gstack-write-approval-${row.kind}`, text: `${sign} ${row.text}` });
    shown++;
  }
  if (ops.length === 0)
    diff.createDiv({ cls: "gstack-write-approval-gap", text: "(empty note)" });
  const buttons = el.createDiv({ cls: "gstack-write-approval-buttons" });
  const deny = buttons.createEl("button", { cls: "gstack-write-approval-deny", text: "Deny" });
  const allow = buttons.createEl("button", { cls: "gstack-write-approval-allow mod-cta", text: "Allow write" });
  deny.addEventListener("click", () => decide(false));
  allow.addEventListener("click", () => decide(true));
  setTimeout(() => deny.focus(), 0);
}
var WriteApprovalModal = class extends import_obsidian10.Modal {
  constructor(app, info, resolve) {
    super(app);
    this.info = info;
    this.resolve = resolve;
    this.decided = false;
  }
  onOpen() {
    renderWriteApproval(this.contentEl, this.info, (allow) => this.finish(allow));
  }
  onClose() {
    var _a, _b;
    this.finish(false);
    (_b = (_a = this.contentEl).empty) == null ? void 0 : _b.call(_a);
  }
  finish(allow) {
    if (this.decided)
      return;
    this.decided = true;
    this.resolve(allow);
    this.close();
  }
};
function modalWriteConfirmer(app, signal) {
  return (info) => new Promise((resolve) => {
    if (signal == null ? void 0 : signal.aborted)
      return resolve(false);
    const modal = new WriteApprovalModal(app, info, resolve);
    signal == null ? void 0 : signal.addEventListener("abort", () => modal.close(), { once: true });
    modal.open();
  });
}

// src/chat/note-writer.ts
var import_obsidian11 = require("obsidian");
function noteName(path) {
  var _a, _b;
  return (_b = (_a = path.split("/").pop()) == null ? void 0 : _a.replace(/\.md$/, "")) != null ? _b : path;
}
function findOpenEditor(app, path) {
  var _a, _b, _c, _d, _e;
  const active = app.workspace.getActiveViewOfType(import_obsidian11.MarkdownView);
  if (active && ((_a = active.file) == null ? void 0 : _a.path) === path)
    return active.editor;
  const leaves = (_d = (_c = (_b = app.workspace).getLeavesOfType) == null ? void 0 : _c.call(_b, "markdown")) != null ? _d : [];
  for (const leaf of leaves) {
    const view = leaf.view;
    if (view && ((_e = view.file) == null ? void 0 : _e.path) === path && view.editor)
      return view.editor;
  }
  return null;
}
function joinForAppend(existing, content) {
  if (existing === "")
    return content;
  const sep = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  return existing + sep + content;
}
function editorWrite(editor, content, mode) {
  if (mode === "cursor") {
    editor.replaceRange(content, editor.getCursor());
    return;
  }
  const ed = editor;
  const lastLine = typeof ed.lastLine === "function" ? ed.lastLine() : Math.max(0, editor.lineCount() - 1);
  const lastLen = editor.getLine(lastLine).length;
  editor.replaceRange((lastLen > 0 ? "\n\n" : "") + content, { line: lastLine, ch: lastLen });
}
async function copyToClipboard(content) {
  try {
    await navigator.clipboard.writeText(content);
    return true;
  } catch (e) {
    return false;
  }
}
async function writeReplyToNote(app, targetPath, content, mode) {
  var _a, _b;
  if (targetPath) {
    const file = app.vault.getAbstractFileByPath(targetPath);
    if (file instanceof import_obsidian11.TFile) {
      const editor = findOpenEditor(app, targetPath);
      const name = noteName(targetPath);
      if (editor) {
        editorWrite(editor, content, mode);
        return {
          ok: true,
          via: "editor",
          path: targetPath,
          message: `${mode === "cursor" ? "Inserted into" : "Appended to"} ${name}. Undo with Ctrl/Cmd+Z in that note.`
        };
      }
      try {
        const before = await app.vault.read(file);
        const after = joinForAppend(before, content);
        await app.vault.modify(file, after);
        return {
          ok: true,
          via: "vault",
          path: targetPath,
          appendedInstead: mode === "cursor",
          message: mode === "cursor" ? `${name} isn't open, so the reply was added at the end.` : `Appended to ${name}.`,
          undo: async () => {
            const f = app.vault.getAbstractFileByPath(targetPath);
            if (!(f instanceof import_obsidian11.TFile))
              return false;
            const now = await app.vault.read(f);
            if (now !== after)
              return false;
            await app.vault.modify(f, before);
            return true;
          }
        };
      } catch (err2) {
        return { ok: false, via: "none", path: targetPath, message: `Couldn't write to ${name}: ${(_a = err2 == null ? void 0 : err2.message) != null ? _a : "unknown error"}` };
      }
    }
  }
  const active = app.workspace.getActiveViewOfType(import_obsidian11.MarkdownView);
  if (active == null ? void 0 : active.editor) {
    editorWrite(active.editor, content, mode);
    const where = active.file ? noteName(active.file.path) : "the open note";
    return { ok: true, via: "editor", path: (_b = active.file) == null ? void 0 : _b.path, message: `${mode === "cursor" ? "Inserted into" : "Appended to"} ${where}. Undo with Ctrl/Cmd+Z.` };
  }
  const copied = await copyToClipboard(content);
  return copied ? { ok: true, via: "clipboard", message: "No note to write to \u2014 the reply was copied to the clipboard." } : { ok: false, via: "none", message: "No note to write to, and the clipboard is unavailable." };
}

// src/chat/geometry.ts
var VIEWPORT_MARGIN = 8;
var MIN_CARD_WIDTH = 280;
var MIN_CARD_HEIGHT = 160;
function clampSize(width, height, vw, vh) {
  const maxW = Math.max(0, vw - 2 * VIEWPORT_MARGIN);
  const maxH = Math.max(0, vh - 2 * VIEWPORT_MARGIN);
  return {
    width: Math.min(Math.max(width, Math.min(MIN_CARD_WIDTH, maxW)), maxW),
    height: Math.min(Math.max(height, Math.min(MIN_CARD_HEIGHT, maxH)), maxH)
  };
}
function clampBox(box, vw, vh) {
  const { width, height } = clampSize(box.width, box.height, vw, vh);
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - height - VIEWPORT_MARGIN);
  return {
    left: Math.min(Math.max(box.left, VIEWPORT_MARGIN), maxLeft),
    top: Math.min(Math.max(box.top, VIEWPORT_MARGIN), maxTop),
    width,
    height
  };
}

// src/chat/session-menu.ts
var MAX_FOR_NOTE = 10;
var MAX_RECENT = 8;
function relativeTime(ts, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1e3));
  if (s < 60)
    return "just now";
  const m = Math.round(s / 60);
  if (m < 60)
    return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24)
    return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30)
    return `${d} d ago`;
  return new Date(ts).toLocaleDateString();
}
function entry(store, s, currentId, now, withNote) {
  var _a;
  const count = s.messages.length;
  const parts = [relativeTime((_a = s.updatedAt) != null ? _a : s.createdAt, now), `${count} message${count === 1 ? "" : "s"}`];
  if (withNote)
    parts.unshift(s.noteTitle || "Scratch");
  return { id: s.id, title: store.getDisplayTitle(s), meta: parts.join(" \xB7 "), current: s.id === currentId };
}
function buildSessionMenuModel(store, binding, now = Date.now()) {
  const byRecent = (a, b) => {
    var _a, _b;
    return ((_a = b.updatedAt) != null ? _a : 0) - ((_b = a.updatedAt) != null ? _b : 0);
  };
  const forNote = [...store.getSessionsForNote(binding.notePath)].sort(byRecent).slice(0, MAX_FOR_NOTE);
  const seen = new Set(forNote.map((s) => s.id));
  const recent = [...store.getSessions()].filter((s) => !seen.has(s.id) && s.messages.length > 0).sort(byRecent).slice(0, MAX_RECENT);
  return {
    noteLabel: binding.noteTitle || "this note",
    forNote: forNote.map((s) => entry(store, s, binding.sessionId, now, false)),
    recent: recent.map((s) => entry(store, s, binding.sessionId, now, true))
  };
}
function renderSessionMenu(menu, model, h) {
  menu.empty();
  const items = [];
  const add = (parent, text, cls, onClick, meta, current = false) => {
    const b = parent.createEl("button", { cls: `gstack-bar2-session-item ${cls}` });
    b.setAttribute("role", "menuitem");
    b.tabIndex = -1;
    b.createSpan({ cls: "gstack-bar2-session-title", text });
    if (meta)
      b.createSpan({ cls: "gstack-bar2-session-meta", text: meta });
    if (current) {
      b.classList.add("is-current");
      b.setAttribute("aria-current", "true");
    }
    b.addEventListener("click", onClick);
    items.push(b);
    return b;
  };
  const section = (label) => {
    const g = menu.createDiv({ cls: "gstack-bar2-session-group" });
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", label);
    g.createDiv({ cls: "gstack-bar2-session-heading", text: label });
    return g;
  };
  add(menu, "\uFF0B New chat", "gstack-bar2-session-new", h.onNew);
  if (h.onPromote)
    add(menu, "Continue this chat in the sidebar", "gstack-bar2-session-promote", h.onPromote);
  const noteGroup = section(`Chats for ${model.noteLabel}`);
  if (model.forNote.length === 0)
    noteGroup.createDiv({ cls: "gstack-bar2-session-empty", text: "No saved chats for this note yet." });
  for (const e of model.forNote)
    add(noteGroup, e.title, "", () => h.onPick(e.id), e.meta, e.current);
  if (model.recent.length > 0) {
    const g = section("Recent chats");
    for (const e of model.recent)
      add(g, e.title, "", () => h.onPick(e.id), e.meta, e.current);
  }
  menu.addEventListener("keydown", (e) => {
    var _a;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End")
      return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement);
    let next = 0;
    if (e.key === "ArrowDown")
      next = i < 0 ? 0 : (i + 1) % items.length;
    else if (e.key === "ArrowUp")
      next = i <= 0 ? items.length - 1 : i - 1;
    else if (e.key === "End")
      next = items.length - 1;
    (_a = items[next]) == null ? void 0 : _a.focus();
  });
  return items;
}

// src/bar-chat.ts
var COMPACT_LABEL = "compacting";
var SIDEBAR_VIEW_TYPE = "ogstack-sidebar";
var STICK_THRESHOLD_PX = 48;
var PREVIEW_DELAY_MS = 250;
var LIVE_RENDER_MS = 250;
var barSeq = 0;
var BarChat = class extends import_obsidian12.Component {
  constructor(config) {
    var _a;
    super();
    this.uid = `gstack-bar-${++barSeq}`;
    this.sessionMenu = null;
    this.streamingEl = null;
    this.live = null;
    // Binding (A1/A57): an explicit session id, or a draft that becomes a session
    // on its first message.
    this.currentSessionId = null;
    this.draft = null;
    // Window-local busy flag for the awaits before a turn holds the session lock.
    this.sending = false;
    this.destroyed = false;
    this.lastBusy = false;
    this.reporterState = null;
    this.turnNotes = null;
    this.lastOutcome = null;
    this.mentionWarnings = null;
    this.pendingEdit = null;
    // Context chip (A31): window-local backlinks toggle and the last preview.
    this.includeBacklinks = false;
    this.includeTags = false;
    this.includeFolderSiblings = false;
    this.preview = null;
    this.previewTimer = null;
    this.previewSeq = 0;
    this.contextOpen = false;
    this.liveContext = null;
    // Incremental conversation rendering (A38)
    this.rendered = { sessionId: null, msgs: [] };
    this.stick = true;
    // Suggestions
    this.filteredEntries = [];
    this.selectedSuggestIdx = -1;
    this.triggerPos = -1;
    this.suggestDebounceTimer = null;
    this.storeUnsubscribe = null;
    this.registryUnsubscribe = null;
    this.jobUnsubscribe = null;
    this.activeLeafUnregister = null;
    this.renderSig = "";
    // ── Drag-to-reposition + resize persistence (floating mode only, A79) ──
    this.resizeObserver = null;
    this.dragCleanup = null;
    this.jobSeen = /* @__PURE__ */ new WeakMap();
    // ── Render ───────────────────────────────────────────────────────
    // Render coalescing: at most one render in flight; later requests mark the
    // render dirty and it runs once more when the in-flight one finishes.
    this.renderInFlight = false;
    this.renderDirty = false;
    // ── Session picker (floating bar) ────────────────────────────────
    this.menuCleanup = null;
    this.scrollPending = false;
    this.config = config;
    this.embedded = !!config.host;
    this.followLeaf = config.followActiveLeaf !== false;
    this.registry = turnRegistryFor(config.chatStore);
    this.container = document.createElement("div");
    this.container.className = "gstack-bar2-container" + (this.embedded ? " embedded" : "");
    this.suggestPopup = document.createElement("div");
    this.suggestPopup.className = "gstack-bar2-popup";
    this.suggestPopup.id = `${this.uid}-suggest`;
    this.suggestPopup.style.display = "none";
    this.suggestPopup.setAttribute("role", "listbox");
    this.suggestPopup.setAttribute("aria-label", "Skill and note suggestions");
    this.card = document.createElement("div");
    this.card.className = "gstack-bar2-card" + (this.embedded ? " embedded" : "");
    this.toolbar = document.createElement("div");
    this.toolbar.className = "gstack-bar2-toolbar";
    this.buildToolbar();
    this.card.appendChild(this.toolbar);
    this.chipsEl = this.card.createDiv({ cls: "gstack-bar2-chips" });
    this.contextPanel = this.card.createDiv({ cls: "gstack-bar2-context-panel" });
    this.contextPanel.id = `${this.uid}-context`;
    this.contextPanel.style.display = "none";
    this.conversationWrap = this.card.createDiv({ cls: "gstack-bar2-conversation-wrap" });
    this.conversationEl = this.conversationWrap.createDiv({ cls: "gstack-bar2-conversation" });
    this.conversationEl.setAttribute("role", "log");
    this.conversationEl.setAttribute("aria-live", "polite");
    this.conversationEl.setAttribute("aria-relevant", "additions");
    this.conversationEl.setAttribute("aria-label", "Conversation");
    this.conversationEl.addEventListener("scroll", () => this.onConversationScroll());
    this.jumpPill = this.conversationWrap.createEl("button", { cls: "gstack-bar2-jump-latest", text: "Jump to latest \u2193" });
    this.jumpPill.style.display = "none";
    this.jumpPill.addEventListener("click", () => {
      this.stick = true;
      this.scrollToBottom(true);
    });
    this.editBanner = this.card.createDiv({ cls: "gstack-bar2-edit-banner" });
    this.editBanner.style.display = "none";
    this.inputRow = document.createElement("div");
    this.inputRow.className = "gstack-bar2-input-row";
    this.buildInputRow();
    this.inputRow.appendChild(this.suggestPopup);
    this.card.appendChild(this.inputRow);
    this.container.appendChild(this.card);
    ((_a = config.host) != null ? _a : document.body).appendChild(this.container);
    this.container.addEventListener("keydown", (e) => this.onContainerKeydown(e));
    if (this.embedded)
      this.container.classList.add("visible");
    else
      this.setHiddenState(true);
    this.load();
    if (!this.embedded) {
      this.installDragHandle();
      this.installResizePersistence();
      this.restoreGeometry();
      this.registerDomEvent(window, "resize", () => this.clampToViewport());
    }
    this.storeUnsubscribe = this.config.chatStore.onChange(() => this.onStoreChange());
    this.registryUnsubscribe = this.registry.onChange((sessionId) => this.onRegistryChange(sessionId));
    if (this.followLeaf) {
      const ref = this.config.app.workspace.on("active-leaf-change", () => this.onActiveLeafChange());
      this.activeLeafUnregister = () => {
        var _a2, _b;
        (_b = (_a2 = this.config.app.workspace).offref) == null ? void 0 : _b.call(_a2, ref);
      };
    }
    this.renderChips();
    this.applyState();
  }
  onunload() {
    this.destroy();
  }
  // ── Public API ───────────────────────────────────────────────────
  show() {
    this.setHiddenState(false);
    if (!this.embedded) {
      if (!this.config.settings.barGeometry && this.hasCustomGeometry())
        this.resetGeometry();
      this.clampToViewport();
    }
    if (this.followLeaf)
      void this.syncToActiveNote();
    else
      void this.renderConversation();
    this.schedulePreview();
  }
  hide() {
    if (this.embedded)
      return;
    this.setHiddenState(true);
    this.hideSuggestPopup();
    this.closeSessionMenu(false);
  }
  focusInput() {
    this.show();
    setTimeout(() => this.inputEl.focus(), 50);
  }
  isVisible() {
    return this.container.classList.contains("visible");
  }
  /** Bind this window to a stored session (sidebar list, reload, chat picker). */
  async setSession(sessionId) {
    if (!this.config.chatStore.getSession(sessionId))
      return;
    this.bindTo(sessionId, null);
    await this.renderConversation();
  }
  /** Bind this window to an unsaved chat; the session is created on the first message (A57). */
  async startDraft(notePath, noteTitle2) {
    var _a;
    const draft = notePath !== void 0 && !isScratchPath(notePath) ? { notePath, noteTitle: noteTitle2 || ((_a = notePath.split("/").pop()) == null ? void 0 : _a.replace(/\.md$/, "")) || "Chat" } : notePath !== void 0 ? { notePath: SCRATCH_NOTE_PATH, noteTitle: "Scratch" } : this.draftForActiveNote();
    this.bindTo(null, draft);
    await this.renderConversation();
  }
  getCurrentSessionId() {
    return this.currentSessionId;
  }
  updateSettings(settings) {
    this.config.settings = settings;
    if (!this.embedded && !settings.barGeometry && this.hasCustomGeometry())
      this.resetGeometry();
    this.sendBtn.title = settings.sendKey === "mod-enter" ? "Send (Ctrl/Cmd+Enter)" : "Send (Enter)";
    this.renderChips();
  }
  /** True while a reply (or compaction) runs for the bound session, or a send is being prepared. */
  isBusy() {
    return this.sending || this.registry.isBusy(this.currentSessionId);
  }
  destroy() {
    var _a, _b, _c, _d, _e, _f;
    if (this.destroyed)
      return;
    this.destroyed = true;
    (_a = this.jobUnsubscribe) == null ? void 0 : _a.call(this);
    (_b = this.storeUnsubscribe) == null ? void 0 : _b.call(this);
    (_c = this.registryUnsubscribe) == null ? void 0 : _c.call(this);
    (_d = this.activeLeafUnregister) == null ? void 0 : _d.call(this);
    if (this.suggestDebounceTimer)
      clearTimeout(this.suggestDebounceTimer);
    if (this.previewTimer)
      clearTimeout(this.previewTimer);
    this.dropLive();
    (_e = this.resizeObserver) == null ? void 0 : _e.disconnect();
    (_f = this.dragCleanup) == null ? void 0 : _f.call(this);
    this.closeSessionMenu(false);
    this.clearRendered();
    this.container.remove();
    if (!this.embedded)
      this.registry.stopAll("unload");
    this.unload();
  }
  // ── Visibility (A41) ─────────────────────────────────────────────
  setHiddenState(hidden) {
    this.container.classList.toggle("visible", !hidden);
    if (this.embedded)
      return;
    if (hidden) {
      this.container.setAttribute("inert", "");
      this.container.setAttribute("aria-hidden", "true");
    } else {
      this.container.removeAttribute("inert");
      this.container.removeAttribute("aria-hidden");
    }
    this.container.inert = hidden;
  }
  installDragHandle() {
    let dragStart = null;
    const onPointerDown = (e) => {
      var _a, _b;
      const target = e.target;
      if (!target)
        return;
      if (target.closest("button, input, textarea, .gstack-bar2-toolbar-btn"))
        return;
      if (e.button !== 0)
        return;
      const rect = this.container.getBoundingClientRect();
      dragStart = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
      this.container.classList.add("dragging");
      this.pinPosition(rect.left, rect.top);
      (_b = (_a = this.toolbar).setPointerCapture) == null ? void 0 : _b.call(_a, e.pointerId);
      e.preventDefault();
    };
    const onPointerMove = (e) => {
      if (!dragStart)
        return;
      const cardRect = this.card.getBoundingClientRect();
      const box = clampBox(
        { left: dragStart.left + e.clientX - dragStart.x, top: dragStart.top + e.clientY - dragStart.y, width: cardRect.width, height: cardRect.height },
        window.innerWidth,
        window.innerHeight
      );
      this.container.style.left = `${box.left}px`;
      this.container.style.top = `${box.top}px`;
    };
    const onPointerUp = (e) => {
      var _a, _b;
      if (!dragStart)
        return;
      dragStart = null;
      this.container.classList.remove("dragging");
      try {
        (_b = (_a = this.toolbar).releasePointerCapture) == null ? void 0 : _b.call(_a, e.pointerId);
      } catch (e2) {
      }
      this.persistGeometry();
    };
    this.toolbar.addEventListener("pointerdown", onPointerDown);
    this.toolbar.addEventListener("pointermove", onPointerMove);
    this.toolbar.addEventListener("pointerup", onPointerUp);
    this.toolbar.addEventListener("pointercancel", onPointerUp);
    this.dragCleanup = () => {
      this.toolbar.removeEventListener("pointerdown", onPointerDown);
      this.toolbar.removeEventListener("pointermove", onPointerMove);
      this.toolbar.removeEventListener("pointerup", onPointerUp);
      this.toolbar.removeEventListener("pointercancel", onPointerUp);
    };
  }
  installResizePersistence() {
    if (typeof ResizeObserver === "undefined")
      return;
    let persistTimer = null;
    this.resizeObserver = new ResizeObserver(() => {
      if (!this.card.style.width && !this.card.style.height)
        return;
      this.container.style.width = `${this.card.getBoundingClientRect().width}px`;
      if (persistTimer)
        clearTimeout(persistTimer);
      persistTimer = setTimeout(() => this.persistGeometry(), 200);
    });
    this.resizeObserver.observe(this.card);
    this.register(() => {
      if (persistTimer)
        clearTimeout(persistTimer);
    });
  }
  pinPosition(left, top) {
    this.container.style.left = `${left}px`;
    this.container.style.top = `${top}px`;
    this.container.style.bottom = "auto";
    this.container.style.transform = "none";
  }
  hasCustomGeometry() {
    return !!(this.container.style.left || this.card.style.width || this.card.style.height);
  }
  /** Back to the CSS default place and size (settings "Reset bar position"). */
  resetGeometry() {
    for (const p of ["left", "top", "bottom", "transform", "width"])
      this.container.style[p] = "";
    this.card.style.width = "";
    this.card.style.height = "";
  }
  persistGeometry() {
    var _a, _b;
    const rect = this.container.getBoundingClientRect();
    const cardRect = this.card.getBoundingClientRect();
    (_b = (_a = this.config).onSaveGeometry) == null ? void 0 : _b.call(_a, {
      left: rect.left,
      top: rect.top,
      width: cardRect.width,
      height: cardRect.height,
      vw: window.innerWidth,
      vh: window.innerHeight
    });
  }
  restoreGeometry() {
    const geom = this.config.initialGeometry;
    if (!geom)
      return;
    const box = clampBox(geom, window.innerWidth, window.innerHeight);
    this.pinPosition(box.left, box.top);
    if (geom.width > 200 && geom.height > 120) {
      this.card.style.width = `${box.width}px`;
      this.card.style.height = `${box.height}px`;
      this.container.style.width = `${box.width}px`;
    }
  }
  /** Keep the floating bar fully on screen (window resize, show) (A79). */
  clampToViewport() {
    if (this.embedded || !this.hasCustomGeometry())
      return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardRect = this.card.getBoundingClientRect();
    const width = parseFloat(this.card.style.width) || cardRect.width;
    const height = parseFloat(this.card.style.height) || cardRect.height;
    if (this.card.style.width || this.card.style.height) {
      const sized = clampBox({ left: 0, top: 0, width, height }, vw, vh);
      if (this.card.style.width) {
        this.card.style.width = `${sized.width}px`;
        this.container.style.width = `${sized.width}px`;
      }
      if (this.card.style.height)
        this.card.style.height = `${sized.height}px`;
    }
    if (this.container.style.left) {
      const rect = this.container.getBoundingClientRect();
      const left = parseFloat(this.container.style.left);
      const top = parseFloat(this.container.style.top);
      const box = clampBox(
        { left: Number.isFinite(left) ? left : rect.left, top: Number.isFinite(top) ? top : rect.top, width: cardRect.width || width, height: cardRect.height || height },
        vw,
        vh
      );
      this.pinPosition(box.left, box.top);
    }
  }
  // ── ProgressReporter (legacy auto-insert skill runner) ───────────
  // Status lines only: these never lock the input (A28).
  setRunning(message) {
    this.show();
    this.reporterState = "streaming";
    this.appendStatusMessage(message);
    this.applyState();
  }
  setDone(message) {
    this.show();
    this.reporterState = "done";
    if (message)
      this.appendStatusMessage(message);
    this.applyState();
  }
  setError(message) {
    this.show();
    this.reporterState = "error";
    this.appendStatusMessage(`\u2715 ${message}`, true);
    this.applyState();
  }
  // ── Skill execution ──────────────────────────────────────────────
  /**
   * Run a skill in the bound chat. The skill (and its agent stickiness and
   * context note) is stored on the session before the turn (A2). Returns true
   * when the run's user message was saved.
   */
  async runSkill(skill, typed) {
    var _a, _b, _c, _d;
    this.setHiddenState(false);
    if (this.followLeaf)
      await this.syncToActiveNote();
    if (this.isBusy()) {
      new import_obsidian12.Notice("ogstack: a reply is still being written in this chat \u2014 wait for it or press Stop.");
      return false;
    }
    const activePath = (_b = (_a = this.config.app.workspace.getActiveFile()) == null ? void 0 : _a.path) != null ? _b : null;
    const session = this.currentSession();
    const boundPath = session ? contextPathFor(session, activePath) : this.draft && !isScratchPath(this.draft.notePath) ? this.draft.notePath : null;
    const contextPath = boundPath != null ? boundPath : activePath;
    if (!contextPath) {
      this.appendStatusMessage("Open a note first.", true);
      return false;
    }
    const store = this.config.chatStore;
    const ok = await this.submitUserText((typed == null ? void 0 : typed.trim()) || `/${skill.name}`, {
      skill,
      label: `/${skill.name}`,
      fromInput: typed !== void 0,
      prepare: (id) => setSessionSkill(store, id, skill, boundPath ? void 0 : contextPath)
    });
    if (ok && skill.autoInsert && ((_c = this.lastOutcome) == null ? void 0 : _c.status) === "ok" && !this.destroyed) {
      const lastMsg = (_d = this.currentSession()) == null ? void 0 : _d.messages.slice(-1)[0];
      if ((lastMsg == null ? void 0 : lastMsg.role) === "assistant" && extractAsks(lastMsg.content).length === 0) {
        await this.insertIntoNote(stripAsks(lastMsg.content), "cursor");
      }
    }
    return ok;
  }
  // ── Binding ──────────────────────────────────────────────────────
  bindTo(sessionId, draft) {
    var _a;
    const changed = sessionId !== this.currentSessionId || !sessionId && (draft == null ? void 0 : draft.notePath) !== ((_a = this.draft) == null ? void 0 : _a.notePath);
    this.currentSessionId = sessionId;
    this.draft = sessionId ? null : draft;
    this.reporterState = null;
    if (this.turnNotes && this.turnNotes.sessionId !== sessionId)
      this.turnNotes = null;
    if (this.pendingEdit && this.pendingEdit.sessionId !== sessionId)
      this.cancelEdit();
    this.renderSig = "";
    this.attachJob();
    this.updateTitle();
    if (changed) {
      this.stick = true;
      this.renderChips();
      this.schedulePreview();
    }
  }
  draftForActiveNote() {
    const f = this.config.app.workspace.getActiveFile();
    return f ? { notePath: f.path, noteTitle: f.basename } : { notePath: SCRATCH_NOTE_PATH, noteTitle: "Scratch" };
  }
  // Follow-the-note mode (floating bar): show the active note's latest chat,
  // or a draft for it. Never switches while a turn is being prepared or runs.
  async syncToActiveNote() {
    var _a, _b;
    if (this.isBusy()) {
      await this.renderConversation();
      return;
    }
    const f = this.config.app.workspace.getActiveFile();
    const notePath = (_a = f == null ? void 0 : f.path) != null ? _a : SCRATCH_NOTE_PATH;
    const current = this.currentSession();
    const same = current ? current.notePath === notePath : !!this.draft && this.draft.notePath === notePath;
    if (!same) {
      const existing = this.config.chatStore.getSessionsForNote(notePath)[0];
      if (existing)
        this.bindTo(existing.id, null);
      else
        this.bindTo(null, { notePath, noteTitle: (_b = f == null ? void 0 : f.basename) != null ? _b : "Scratch" });
    }
    await this.renderConversation();
  }
  onActiveLeafChange() {
    if (!this.isVisible())
      return;
    void this.syncToActiveNote();
    this.schedulePreview();
  }
  async createBoundSession() {
    var _a, _b, _c;
    const d = (_a = this.draft) != null ? _a : this.draftForActiveNote();
    const s = await this.config.chatStore.createSession(d.notePath, d.noteTitle);
    this.bindTo(s.id, null);
    (_c = (_b = this.config).onSessionBound) == null ? void 0 : _c.call(_b, s.id);
    return s;
  }
  onStoreChange() {
    var _a;
    if (this.destroyed)
      return;
    if (this.currentSessionId && !this.config.chatStore.getSession(this.currentSessionId) && !this.isBusy()) {
      this.bindTo(null, this.followLeaf ? this.draftForActiveNote() : (_a = this.draft) != null ? _a : this.draftForActiveNote());
    }
    this.renderChips();
    if (this.signature() === this.renderSig) {
      this.updateTitle();
      return;
    }
    void this.renderConversation();
  }
  onRegistryChange(sessionId) {
    if (this.destroyed || sessionId !== this.currentSessionId)
      return;
    this.attachJob();
    if (this.followLeaf && !this.isBusy() && this.isVisible()) {
      void this.syncToActiveNote();
      return;
    }
    void this.renderConversation();
  }
  attachJob() {
    var _a;
    (_a = this.jobUnsubscribe) == null ? void 0 : _a.call(this);
    this.jobUnsubscribe = null;
    const job = this.registry.get(this.currentSessionId);
    if (!job)
      return;
    this.jobSeenAt(job);
    this.jobUnsubscribe = job.subscribe((s) => this.renderLiveTurn(s));
  }
  /** When this window first saw `job` (messages saved after it belong to it). */
  jobSeenAt(job) {
    let t = this.jobSeen.get(job);
    if (t === void 0) {
      t = Date.now();
      this.jobSeen.set(job, t);
    }
    return t;
  }
  currentSession() {
    if (!this.currentSessionId)
      return void 0;
    return this.config.chatStore.getSession(this.currentSessionId);
  }
  bindingNote() {
    const s = this.currentSession();
    if (s)
      return { notePath: s.notePath, noteTitle: s.noteTitle };
    if (this.draft)
      return this.draft;
    return this.draftForActiveNote();
  }
  // ── Send pipeline (one dispatcher for typed text, skills and ASK answers) ──
  async handleSend() {
    const raw = this.inputEl.value;
    const text = raw.trim();
    if (!text || this.isBusy())
      return;
    if (text.startsWith("/")) {
      const skillName = text.slice(1).split(/\s/)[0];
      const skill = this.config.getSkills().get(skillName);
      if (skill) {
        this.clearInput();
        const ok2 = await this.runSkill(skill, text);
        if (!ok2)
          this.restoreInput(raw);
        return;
      }
    }
    this.clearInput();
    const ok = await this.submitUserText(text, { fromInput: true });
    if (!ok)
      this.restoreInput(raw);
  }
  clearInput() {
    this.inputEl.value = "";
    this.autoResize();
    this.hideSuggestPopup();
  }
  // A29: a message that was not saved comes back into the input.
  restoreInput(raw) {
    if (this.destroyed || this.inputEl.value.trim())
      return;
    this.inputEl.value = raw;
    this.autoResize();
  }
  sessionLabel() {
    var _a;
    const s = this.currentSession();
    const name = (_a = s == null ? void 0 : s.agentSkillName) != null ? _a : s == null ? void 0 : s.skillName;
    return name ? `/${name}` : "thinking";
  }
  turnDeps() {
    var _a;
    const plugin = this.config.plugin;
    const app = this.config.app;
    return {
      app,
      settings: this.config.settings,
      store: this.config.chatStore,
      getSkills: this.config.getSkills,
      setActivity: (plugin == null ? void 0 : plugin.setActivity) ? (s, l) => {
        var _a2;
        return (_a2 = plugin.setActivity) == null ? void 0 : _a2.call(plugin, s, l);
      } : void 0,
      confirmWrite: (_a = this.config.confirmWrite) != null ? _a : (info, signal) => modalWriteConfirmer(app, signal)(info)
    };
  }
  /**
   * Provider, model, key and caps the next turn uses: the skill's frontmatter
   * overrides (the skill being started, else the session's skill) over the
   * settings (A26). Null (with a Notice) when the skill names an unknown provider.
   */
  runtimeFor(skill) {
    try {
      const s = this.currentSession();
      return turnRuntime(this.config.settings, skill !== void 0 ? skill : s ? sessionSkill(s, this.config.getSkills()) : null);
    } catch (err2) {
      new import_obsidian12.Notice(`ogstack: ${err2.message}`);
      return null;
    }
  }
  /** Same as runtimeFor, but quiet: for chips and tooltips. */
  chipRuntime() {
    try {
      const s = this.currentSession();
      const rt = turnRuntime(this.config.settings, s ? sessionSkill(s, this.config.getSkills()) : null);
      return { provider: rt.provider, model: rt.model, overridden: rt.overridden };
    } catch (e) {
      const p = this.config.settings.provider;
      return { provider: p, model: "", overridden: false };
    }
  }
  // The cloud notice names the provider this turn really uses (a skill may
  // switch provider); the "accepted" flag still lands on the real settings.
  async ensureDisclosure(runtime) {
    var _a;
    const settings = this.config.settings;
    const plugin = (_a = this.config.plugin) != null ? _a : {
      app: this.config.app,
      settings,
      saveSettings: async () => void 0
    };
    if (runtime.provider === settings.provider)
      return ensureCloudDisclosure(plugin);
    const host = {
      app: plugin.app,
      saveSettings: () => plugin.saveSettings(),
      settings: new Proxy(plugin.settings, {
        get: (t, k, r) => k === "provider" ? runtime.provider : Reflect.get(t, k, r)
      })
    };
    return ensureCloudDisclosure(host);
  }
  checkReady(runtime) {
    if (!hasCredentials(this.config.settings, runtime.provider)) {
      new import_obsidian12.Notice(`ogstack: add your ${runtime.provider} API key in Settings \u2192 ogstack`);
      return false;
    }
    return true;
  }
  turnOptions() {
    return { includeBacklinks: this.includeBacklinks, includeTags: this.includeTags, includeFolderSiblings: this.includeFolderSiblings };
  }
  /**
   * Save `text` as the user's turn in the bound chat and run the reply. The
   * session lock is taken synchronously before any await when the chat exists
   * (A9: double send). Returns true when the user message was saved.
   */
  async submitUserText(text, opts = {}) {
    var _a;
    if (this.destroyed || this.sending)
      return false;
    const label = (_a = opts.label) != null ? _a : this.sessionLabel();
    const existing = this.currentSession();
    let job = null;
    if (existing) {
      job = this.registry.begin(existing.id, label);
      if (!job) {
        new import_obsidian12.Notice("ogstack: a reply is still being written in this chat \u2014 wait for it or press Stop.");
        return false;
      }
    }
    this.sending = true;
    this.turnNotes = null;
    this.reporterState = null;
    this.stick = true;
    this.applyState();
    let persisted = false;
    try {
      const runtime = this.runtimeFor(opts.skill);
      if (!runtime || !this.checkReady(runtime))
        return false;
      if (!await this.ensureDisclosure(runtime)) {
        new import_obsidian12.Notice("ogstack: not sent \u2014 notes are only sent to a cloud provider after you accept the notice.");
        return false;
      }
      const session = existing != null ? existing : await this.createBoundSession();
      if (!job) {
        job = this.registry.begin(session.id, label);
        if (!job)
          return false;
      }
      if (this.currentSessionId === session.id)
        this.attachJob();
      if (opts.prepare)
        await opts.prepare(session.id);
      if (opts.fromInput)
        await this.applyPendingEdit(session.id);
      await this.rememberMentionsIn(session.id, text);
      await this.config.chatStore.addMessage(session.id, "user", text);
      persisted = true;
      this.sending = false;
      const outcome = await executeTurn(this.turnDeps(), job, { sessionId: session.id, ...this.turnOptions() });
      this.afterTurn(session.id, outcome);
      return true;
    } catch (err2) {
      new import_obsidian12.Notice(
        persisted ? `ogstack: the reply failed \u2014 ${describeProviderError(err2)}` : `ogstack: your message wasn't sent \u2014 ${describeProviderError(err2)}`
      );
      return persisted;
    } finally {
      this.sending = false;
      if (job)
        this.registry.end(job);
      if (!this.destroyed)
        this.applyState();
    }
  }
  // Retry (failed / unanswered last turn) and Regenerate (last reply): drop the
  // trailing assistant message and run the turn again from the stored user turn.
  async rerunLastTurn() {
    const session = this.currentSession();
    if (!session || this.isBusy())
      return;
    const job = this.registry.begin(session.id, this.sessionLabel());
    if (!job)
      return;
    this.turnNotes = null;
    this.stick = true;
    try {
      const runtime = this.runtimeFor();
      if (!runtime || !this.checkReady(runtime))
        return;
      if (!await this.ensureDisclosure(runtime))
        return;
      await dropTrailingAssistant(this.config.chatStore, session.id);
      const outcome = await executeTurn(this.turnDeps(), job, { sessionId: session.id, ...this.turnOptions() });
      this.afterTurn(session.id, outcome);
    } catch (err2) {
      new import_obsidian12.Notice(`ogstack: retry failed \u2014 ${describeProviderError(err2)}`);
    } finally {
      this.registry.end(job);
      if (!this.destroyed)
        this.applyState();
    }
  }
  afterTurn(sessionId, outcome) {
    this.lastOutcome = outcome;
    if (this.destroyed)
      return;
    const lines = outcome.warnings.filter((w) => w !== outcome.errorText);
    if (outcome.status === "error" && !outcome.persisted && outcome.errorText)
      lines.push(`\u2715 ${outcome.errorText}`);
    if (outcome.status === "stopped" && !outcome.persisted)
      lines.push("Stopped before any reply arrived.");
    this.turnNotes = lines.length > 0 ? { sessionId, lines } : null;
    this.renderSig = "";
    this.renderChips();
    void this.renderConversation().then(() => this.maybeAutoInsert(sessionId, outcome));
    if (outcome.status === "ok" || outcome.status === "partial")
      this.maybePromptCompaction();
    if (sessionId === this.currentSessionId)
      this.refocusInput();
  }
  /**
   * settings.autoInsertReplies: append a finished, successful reply to the
   * chat's own note without opening it (A78 writer, with its undo). Never for
   * error / partial / stopped replies, ASK questions or tool-only placeholders,
   * scratch chats, skills that already auto-insert at the cursor, or a note
   * excluded by the privacy settings.
   */
  async maybeAutoInsert(sessionId, outcome) {
    var _a, _b;
    const settings = this.config.settings;
    if (!settings.autoInsertReplies || this.destroyed)
      return;
    if (outcome.status !== "ok" || !outcome.persisted)
      return;
    const session = this.config.chatStore.getSession(sessionId);
    if (!session)
      return;
    const last = session.messages[session.messages.length - 1];
    if (!last || last.role !== "assistant" || last.status && last.status !== "ok")
      return;
    if (extractAsks(last.content).length > 0)
      return;
    if ((_a = sessionSkill(session, this.config.getSkills())) == null ? void 0 : _a.autoInsert)
      return;
    const target = (_b = session.boundNotePath) != null ? _b : session.notePath;
    if (isScratchPath(target))
      return;
    const file = this.config.app.vault.getAbstractFileByPath(target);
    if (!(file instanceof import_obsidian12.TFile) || isExcluded(this.config.app, file, settings))
      return;
    const content = stripAsks(last.content).trim();
    if (!content || content === AGENT_NO_TEXT)
      return;
    await this.insertIntoNote(content, "end", "Auto-inserted: ");
  }
  // A39: give the keyboard back after a reply, unless the user moved on.
  refocusInput() {
    if (!this.isVisible())
      return;
    const active = document.activeElement;
    if (!active || active === document.body || this.container.contains(active)) {
      if (!(active instanceof HTMLElement && active.closest(".gstack-bar2-ask")))
        this.inputEl.focus();
    }
  }
  // A5/A24: remember every resolved [[mention]] on the session (re-injected
  // every turn), and show the ones that failed as warning chips.
  async rememberMentionsIn(sessionId, text) {
    var _a, _b, _c;
    if (!text.includes("[["))
      return;
    const session = this.config.chatStore.getSession(sessionId);
    if (!session)
      return;
    const activePath = (_b = (_a = this.config.app.workspace.getActiveFile()) == null ? void 0 : _a.path) != null ? _b : null;
    const settings = this.config.settings;
    const r = await resolveMentionsDetailed(text, this.config.app, {
      excludeFolders: settings.excludeFolders,
      excludeFrontmatterKey: settings.excludeFrontmatterKey,
      sourcePath: (_c = contextPathFor(session, activePath)) != null ? _c : "",
      tokenBudget: 1e6
    });
    await rememberMentions(this.config.chatStore, sessionId, r.resolved.map((m) => m.path));
    const lines = mentionProblems({ unresolvedMentions: r.unresolved, excludedMentions: r.excluded, skippedMentions: r.skipped });
    this.mentionWarnings = lines.length > 0 ? { sessionId, lines } : null;
    this.renderChips();
  }
  stopStream() {
    var _a;
    (_a = this.registry.get(this.currentSessionId)) == null ? void 0 : _a.stop("user");
  }
  // ── Edit last message ────────────────────────────────────────────
  lastUserIndex(session) {
    if (!session)
      return -1;
    for (let i = session.messages.length - 1; i >= 0; i--)
      if (session.messages[i].role === "user")
        return i;
    return -1;
  }
  startEdit() {
    const session = this.currentSession();
    const idx = this.lastUserIndex(session);
    if (!session || idx < 0 || this.isBusy())
      return;
    const original = session.messages[idx].content;
    this.pendingEdit = { sessionId: session.id, index: idx, original };
    this.inputEl.value = original;
    this.autoResize();
    this.editBanner.empty();
    this.editBanner.createSpan({ text: "Editing your last message. Sending replaces it and the reply after it." });
    const cancel = this.editBanner.createEl("button", { cls: "gstack-bar2-action-btn", text: "Cancel" });
    cancel.addEventListener("click", () => this.cancelEdit(true));
    this.editBanner.style.display = "";
    this.inputEl.focus();
  }
  cancelEdit(clear = false) {
    if (!this.pendingEdit)
      return;
    const original = this.pendingEdit.original;
    this.pendingEdit = null;
    this.editBanner.style.display = "none";
    this.editBanner.empty();
    if (clear && this.inputEl.value === original)
      this.clearInput();
  }
  // Edit-last-message: drop the edited user turn and what followed it (the
  // earlier turns, including partial/failed ones, are kept) right before the
  // new text is saved. Skipped when the chat changed since Edit was pressed.
  async applyPendingEdit(sessionId) {
    const edit = this.pendingEdit;
    if (!edit)
      return;
    this.cancelEdit();
    if (edit.sessionId !== sessionId)
      return;
    const session = this.config.chatStore.getSession(sessionId);
    if (!session || this.lastUserIndex(session) !== edit.index || session.messages[edit.index].content !== edit.original)
      return;
    await this.config.chatStore.replaceSessionMessages(sessionId, session.messages.slice(0, edit.index));
  }
  signature() {
    var _a, _b, _c, _d, _e;
    const s = this.currentSession();
    return [
      (_c = this.currentSessionId) != null ? _c : `draft:${(_b = (_a = this.draft) == null ? void 0 : _a.notePath) != null ? _b : ""}`,
      (_d = s == null ? void 0 : s.messages.length) != null ? _d : 0,
      (_e = s == null ? void 0 : s.updatedAt) != null ? _e : 0,
      this.registry.isBusy(this.currentSessionId) ? 1 : 0,
      this.sending ? 1 : 0
    ].join("|");
  }
  async renderConversation() {
    if (this.destroyed)
      return;
    if (this.renderInFlight) {
      this.renderDirty = true;
      return;
    }
    this.renderInFlight = true;
    try {
      await this.doRenderConversation();
      while (this.renderDirty && !this.destroyed) {
        this.renderDirty = false;
        await this.doRenderConversation();
      }
    } finally {
      this.renderInFlight = false;
    }
  }
  clearRendered() {
    for (const r of this.rendered.msgs)
      this.removeChild(r.comp);
    this.rendered = { sessionId: null, msgs: [] };
  }
  // A38: reconcile instead of rebuilding. Unchanged leading messages are kept,
  // changed/removed ones are dropped, new ones are appended, and a reply that
  // just finished is rendered into its streaming bubble in place.
  async doRenderConversation() {
    var _a, _b, _c, _d;
    if (this.destroyed)
      return;
    this.renderSig = this.signature();
    const session = this.currentSession();
    const sid = (_a = session == null ? void 0 : session.id) != null ? _a : null;
    const msgs = (_b = session == null ? void 0 : session.messages) != null ? _b : [];
    const keys = msgs.map(messageKey);
    this.updateTitle();
    let rebuilt = false;
    if (this.rendered.sessionId !== sid || !sid) {
      this.clearRendered();
      this.conversationEl.empty();
      this.streamingEl = null;
      this.dropLive();
      this.rendered.sessionId = sid;
      rebuilt = true;
    }
    let keep = 0;
    while (keep < keys.length && keep < this.rendered.msgs.length && this.rendered.msgs[keep].key === keys[keep])
      keep++;
    for (const r of this.rendered.msgs.splice(keep)) {
      r.el.remove();
      this.removeChild(r.comp);
    }
    this.conversationEl.querySelectorAll(".gstack-bar2-transient, .gstack-bar2-msg-tail").forEach((el) => el.remove());
    const job = this.registry.get(this.currentSessionId);
    const lastMsg = msgs[msgs.length - 1];
    const replySaved = !!job && job.snapshot.label !== COMPACT_LABEL && (lastMsg == null ? void 0 : lastMsg.role) === "assistant" && lastMsg.timestamp > this.jobSeenAt(job);
    const liveActive = !!job && !replySaved;
    if (session) {
      for (let i = keep; i < msgs.length; i++) {
        const msg = msgs[i];
        const comp = this.addChild(new import_obsidian12.Component());
        let el;
        const finishing = !liveActive && msg.role === "assistant" && i === msgs.length - 1 && ((_c = this.streamingEl) == null ? void 0 : _c.isConnected);
        if (finishing && this.streamingEl) {
          el = this.streamingEl;
          el.empty();
          el.className = "gstack-bar2-msg gstack-bar2-msg-assistant";
          this.streamingEl = null;
          this.dropLive();
        } else {
          el = document.createElement("div");
          if ((_d = this.streamingEl) == null ? void 0 : _d.isConnected)
            this.conversationEl.insertBefore(el, this.streamingEl);
          else
            this.conversationEl.appendChild(el);
        }
        this.rendered.msgs.push({ key: keys[i], el, comp });
        await this.renderMessageBody(session, msg, el, comp);
        if (this.destroyed || this.rendered.sessionId !== sid)
          return;
      }
      this.renderTails(session, this.isBusy());
    }
    if (job && liveActive)
      this.renderLiveTurn(job.snapshot, true);
    else if (this.streamingEl) {
      this.streamingEl.remove();
      this.streamingEl = null;
      this.dropLive();
    }
    if (this.turnNotes && this.turnNotes.sessionId === this.currentSessionId && !job) {
      for (const line of this.turnNotes.lines) {
        this.conversationEl.createDiv({ cls: "gstack-bar2-msg gstack-bar2-msg-status gstack-bar2-msg-warning gstack-bar2-transient", text: line });
      }
    }
    this.applyState();
    this.scrollToBottom(rebuilt);
  }
  sourcePathFor(session) {
    var _a;
    const p = (_a = session.boundNotePath) != null ? _a : session.notePath;
    return isScratchPath(p) ? "" : p;
  }
  /** A49 + A77: defang, render with a loaded child Component and a real sourcePath, neutralize, add copy buttons. */
  async renderSafeMarkdown(markdown, el, sourcePath, comp) {
    await import_obsidian12.MarkdownRenderer.render(this.config.app, defangMarkdown(markdown), el, sourcePath, comp);
    const pass = () => {
      neutralizeRendered(el);
      addCodeCopyButtons(el);
    };
    pass();
    if (typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => pass());
      obs.observe(el, { childList: true, subtree: true });
      comp.register(() => obs.disconnect());
    }
  }
  async renderMessageBody(session, msg, el, comp) {
    var _a;
    if (msg.role === "user") {
      el.className = "gstack-bar2-msg gstack-bar2-msg-user";
      el.textContent = msg.content;
      return;
    }
    const tools = ((_a = msg.toolCalls) != null ? _a : []).map((t) => ({ ...t, done: true }));
    if (msg.status === "error") {
      el.className = "gstack-bar2-msg gstack-bar2-msg-assistant gstack-bar2-msg-failed";
      if (tools.length > 0)
        renderToolCallDetails(el, tools);
      el.createSpan({ cls: "gstack-bar2-msg-error", text: `\u2715 ${msg.errorText || "The reply failed."}` });
      return;
    }
    el.className = "gstack-bar2-msg gstack-bar2-msg-assistant";
    if (tools.length > 0)
      renderToolCallDetails(el, tools);
    const visible = stripAsks(msg.content);
    const contentEl = el.createDiv({ cls: "gstack-bar2-msg-content" });
    if (visible)
      await this.renderSafeMarkdown(visible, contentEl, this.sourcePathFor(session), comp);
    if (msg.status === "partial" || msg.status === "stopped") {
      el.createDiv({
        cls: "gstack-bar2-msg-status gstack-bar2-msg-warning",
        text: msg.errorText || (msg.status === "stopped" ? "(stopped)" : "(incomplete)")
      });
    }
  }
  // Per-turn controls live in a "tail" that is rebuilt on every render, so
  // only the newest turn carries them (A78): Retry/Edit on the last user turn,
  // Insert/Append/Copy/Regenerate on the latest reply, and the ASK form.
  renderTails(session, busy) {
    const msgs = session.messages;
    if (busy || msgs.length === 0)
      return;
    const lastIdx = msgs.length - 1;
    const last = msgs[lastIdx];
    const tails = /* @__PURE__ */ new Map();
    const tailOf = (i) => {
      let t = tails.get(i);
      if (!t) {
        const r = this.rendered.msgs[i];
        if (!r)
          return null;
        t = r.el.createDiv({ cls: "gstack-bar2-msg-tail" });
        tails.set(i, t);
      }
      return t;
    };
    const lastUser = this.lastUserIndex(session);
    const userTail = lastUser >= 0 ? tailOf(lastUser) : null;
    if (userTail) {
      const actions = userTail.createDiv({ cls: "gstack-bar2-msg-actions" });
      if (lastUser === lastIdx)
        this.retryButton(actions, "Retry");
      const edit = actions.createEl("button", { cls: "gstack-bar2-action-btn gstack-bar2-edit-btn", text: "Edit" });
      edit.setAttribute("aria-label", "Edit your last message and resend it");
      edit.addEventListener("click", () => this.startEdit());
    }
    if (last.role === "assistant") {
      const tail2 = tailOf(lastIdx);
      if (tail2 && last.status === "error")
        this.retryButton(tail2.createDiv({ cls: "gstack-bar2-msg-actions" }), "Retry");
      else if (tail2 && !stripAsks(last.content))
        this.retryButton(tail2.createDiv({ cls: "gstack-bar2-msg-actions" }), "Regenerate");
    }
    for (let i = lastIdx; i >= 0; i--) {
      const m = msgs[i];
      if (m.role !== "assistant" || m.status === "error")
        continue;
      const visible = stripAsks(m.content);
      if (!visible)
        continue;
      const tail2 = tailOf(i);
      if (tail2)
        this.renderActionButtons(tail2, visible, i === lastIdx);
      break;
    }
    const asks = last.role === "assistant" ? pendingAsks(last) : [];
    const tail = asks.length > 0 ? tailOf(lastIdx) : null;
    if (tail) {
      renderAskForm(tail, asks, {
        app: this.config.app,
        component: this.rendered.msgs[lastIdx].comp,
        sourcePath: this.sourcePathFor(session),
        onSubmit: (answer) => this.submitUserText(answer)
      });
    }
  }
  // Live bubble for the bound session's running turn (also after re-mounting
  // a window while the turn kept running in the background). Updated in place:
  // text is appended, tools/warnings re-drawn only when they change (A38).
  renderLiveTurn(s, fromRender = false) {
    var _a;
    if (this.destroyed || s.sessionId !== this.currentSessionId)
      return;
    if (this.renderInFlight && !fromRender)
      return;
    if (!this.streamingEl || !this.streamingEl.isConnected || !this.live) {
      (_a = this.streamingEl) == null ? void 0 : _a.remove();
      this.dropLive();
      this.streamingEl = this.conversationEl.createDiv({
        cls: "gstack-bar2-msg gstack-bar2-msg-assistant gstack-bar2-msg-streaming"
      });
      const el = this.streamingEl;
      const text = el.createDiv({ cls: "gstack-bar2-msg-content gstack-bar2-live-text" });
      this.live = {
        warnings: el.createDiv({ cls: "gstack-bar2-live-warnings" }),
        tools: el.createDiv({ cls: "gstack-bar2-live-tools" }),
        status: el.createSpan({ cls: "gstack-bar2-msg-status" }),
        text,
        body: text.createDiv({ cls: "gstack-bar2-live-body" }),
        tail: text.createSpan({ cls: "gstack-bar2-live-tail" }),
        shown: "",
        renderedText: "",
        toolSig: "",
        warnCount: 0,
        lastRenderAt: 0,
        timer: null,
        rendering: false,
        comp: null,
        observer: null
      };
    } else if (this.streamingEl.nextSibling) {
      this.conversationEl.appendChild(this.streamingEl);
    }
    const live = this.live;
    if (s.warnings.length !== live.warnCount) {
      live.warnings.empty();
      for (const w of s.warnings)
        live.warnings.createDiv({ cls: "gstack-bar2-msg-status gstack-bar2-msg-warning", text: `\u26A0 ${w}` });
      live.warnCount = s.warnings.length;
    }
    const toolSig = s.toolCalls.map((t) => `${t.id}:${t.done ? 1 : 0}`).join(",");
    if (toolSig !== live.toolSig) {
      live.tools.empty();
      if (s.toolCalls.length > 0)
        renderToolCallDetails(live.tools, s.toolCalls);
      live.toolSig = toolSig;
    }
    const visible = stripAsksForStreaming(s.text);
    live.text.classList.toggle("gstack-bar2-agent-text", s.agent);
    if (s.label === COMPACT_LABEL)
      live.status.textContent = "Compacting older messages\u2026";
    else if (s.phase === "preparing" && !visible)
      live.status.textContent = s.label.startsWith("/") ? `Preparing ${s.label}\u2026` : "Gathering note context\u2026";
    else
      live.status.textContent = "";
    live.status.style.display = live.status.textContent ? "" : "none";
    if (visible !== live.shown) {
      live.shown = visible;
      this.syncLiveTail(live);
      this.scheduleLiveMarkdown(live);
    }
    if (s.context && s.context !== this.liveContext) {
      this.liveContext = s.context;
      this.preview = null;
      this.renderChips();
    }
    this.scrollToBottom();
  }
  /** Release the streaming bubble's timer, observer and render component. */
  dropLive() {
    var _a;
    const live = this.live;
    this.live = null;
    if (!live)
      return;
    if (live.timer)
      clearTimeout(live.timer);
    live.timer = null;
    (_a = live.observer) == null ? void 0 : _a.disconnect();
    live.observer = null;
    if (live.comp)
      this.removeChild(live.comp);
    live.comp = null;
  }
  // Between markdown renders, text that arrived since the last render shows as
  // plain text in the tail, so streaming never stalls (A38).
  syncLiveTail(live) {
    if (live.renderedText && !live.shown.startsWith(live.renderedText)) {
      live.body.empty();
      live.renderedText = "";
    }
    live.tail.textContent = live.shown.slice(live.renderedText.length);
  }
  // Leading + trailing throttle: render now when the last render was at least
  // LIVE_RENDER_MS ago, else once at the end of the window. Only this bubble is
  // re-rendered; earlier messages are never touched.
  scheduleLiveMarkdown(live) {
    if (live.timer || live.rendering || live.shown === live.renderedText)
      return;
    const wait = Math.max(0, live.lastRenderAt + LIVE_RENDER_MS - Date.now());
    if (wait === 0) {
      void this.renderLiveMarkdown(live);
      return;
    }
    live.timer = setTimeout(() => {
      live.timer = null;
      void this.renderLiveMarkdown(live);
    }, wait);
  }
  async renderLiveMarkdown(live) {
    if (this.destroyed || this.live !== live || live.rendering)
      return;
    const text = live.shown;
    if (!text.trim() || text === live.renderedText)
      return;
    const session = this.currentSession();
    live.rendering = true;
    live.lastRenderAt = Date.now();
    const comp = this.addChild(new import_obsidian12.Component());
    const scratch = document.createElement("div");
    try {
      await import_obsidian12.MarkdownRenderer.render(this.config.app, defangMarkdown(text), scratch, session ? this.sourcePathFor(session) : "", comp);
      neutralizeRendered(scratch);
      addCodeCopyButtons(scratch);
    } catch (e) {
    }
    live.rendering = false;
    if (this.destroyed || this.live !== live) {
      this.removeChild(comp);
      return;
    }
    if (scratch.childNodes.length > 0) {
      live.body.replaceChildren(...Array.from(scratch.childNodes));
      live.renderedText = text;
      if (live.comp)
        this.removeChild(live.comp);
      live.comp = comp;
      if (!live.observer && typeof MutationObserver !== "undefined") {
        live.observer = new MutationObserver(() => {
          neutralizeRendered(live.body);
          addCodeCopyButtons(live.body);
        });
        live.observer.observe(live.body, { childList: true, subtree: true });
      }
      neutralizeRendered(live.body);
      this.syncLiveTail(live);
    } else {
      this.removeChild(comp);
    }
    if (live.shown !== live.renderedText)
      this.scheduleLiveMarkdown(live);
    this.scrollToBottom();
  }
  retryButton(actions, label) {
    const btn = actions.createEl("button", { cls: "gstack-bar2-action-btn gstack-bar2-retry-btn", text: label });
    btn.addEventListener("click", () => void this.rerunLastTurn());
  }
  renderActionButtons(parent, content, withRegenerate) {
    const actions = parent.createDiv({ cls: "gstack-bar2-msg-actions" });
    const insertBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Insert at cursor" });
    insertBtn.addEventListener("click", () => void this.insertIntoNote(content, "cursor"));
    const appendBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Append" });
    appendBtn.addEventListener("click", () => void this.insertIntoNote(content, "end"));
    const copyBtn = actions.createEl("button", { cls: "gstack-bar2-action-btn", text: "Copy" });
    copyBtn.addEventListener("click", () => void copyWithFeedback(copyBtn, content, "Copy"));
    if (withRegenerate)
      this.retryButton(actions, "Regenerate");
  }
  // ── Toolbar / chips / input ──────────────────────────────────────
  toolbarButton(icon, label, title2, onClick, extraCls = "") {
    const b = this.toolbar.createEl("button", { cls: `gstack-bar2-toolbar-btn ${extraCls}`.trim() });
    b.createSpan({ cls: "gstack-bar2-toolbar-icon", text: icon }).setAttribute("aria-hidden", "true");
    b.createSpan({ cls: "gstack-bar2-toolbar-label", text: label });
    b.title = title2;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", onClick);
    return b;
  }
  buildToolbar() {
    if (this.embedded && this.config.onClose) {
      const backBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn gstack-bar2-toolbar-back", text: "\u2190" });
      backBtn.title = "Back to chats (a running reply keeps going)";
      backBtn.setAttribute("aria-label", "Back to chats");
      backBtn.addEventListener("click", () => {
        var _a, _b;
        return (_b = (_a = this.config).onClose) == null ? void 0 : _b.call(_a);
      });
    }
    this.titleEl = this.toolbar.createDiv({ cls: "gstack-bar2-toolbar-title", text: "ogstack" });
    if (!this.embedded) {
      this.sessionBtn = this.toolbarButton("\u2630", "Chats", "Switch to another chat for this note, or a recent one", () => this.toggleSessionMenu(), "gstack-bar2-session-btn");
      this.sessionBtn.setAttribute("aria-haspopup", "menu");
      this.sessionBtn.setAttribute("aria-expanded", "false");
    }
    this.toolbarButton("\uFF0B", "New chat", "Start a new conversation for the active note", () => void this.startNewChat());
    this.toolbarButton("\u21E1", "Compact", "Summarize older messages to save tokens (a backup is kept)", () => void this.compactConversation());
    this.toolbarButton("\u2913", "Save to note", "Append the whole conversation as a markdown transcript to the chat's note", () => void this.exportTranscript());
    if (!this.embedded) {
      this.toolbarButton("\u21E5", "Open in sidebar", "Continue this chat in the right sidebar", () => void this.openInSidebar());
      const closeBtn = this.toolbar.createEl("button", { cls: "gstack-bar2-toolbar-btn gstack-bar2-toolbar-close", text: "\xD7" });
      closeBtn.title = "Hide";
      closeBtn.setAttribute("aria-label", "Close chat");
      closeBtn.addEventListener("click", () => this.hide());
    }
  }
  updateTitle() {
    var _a, _b;
    if (!this.titleEl)
      return;
    const session = this.currentSession();
    const baseTitle = session ? session.title || session.noteTitle : (_b = (_a = this.draft) == null ? void 0 : _a.noteTitle) != null ? _b : "ogstack";
    const scratch = session ? isScratchPath(session.notePath) : !!this.draft && isScratchPath(this.draft.notePath);
    const display = scratch && (baseTitle === "Scratch" || !baseTitle) ? "Scratch chat" : baseTitle || "ogstack";
    if (this.titleEl.textContent === display)
      return;
    this.titleEl.empty();
    this.titleEl.createSpan({ text: display });
    this.titleEl.title = display;
  }
  /** The report the chip shows: the newer of the last sent one and the last preview for this binding. */
  chipReport() {
    const sent = contextReportFor(this.currentSessionId);
    const prev = this.preview && this.preview.key === this.previewKey() ? this.preview.report : null;
    if (sent && prev)
      return prev.computedAt > sent.computedAt ? prev : sent;
    return sent != null ? sent : prev;
  }
  previewKey() {
    var _a, _b, _c;
    return (_c = this.currentSessionId) != null ? _c : `draft:${(_b = (_a = this.draft) == null ? void 0 : _a.notePath) != null ? _b : ""}`;
  }
  // A31/A32/A24: context, model, skill, mention warnings and last-run chips.
  renderChips() {
    if (this.destroyed || !this.chipsEl)
      return;
    const el = this.chipsEl;
    el.empty();
    const report = this.chipReport();
    const binding = this.bindingNote();
    const ctx = el.createEl("button", { cls: "gstack-bar2-chip gstack-bar2-context-chip" });
    ctx.textContent = contextChipLabel(report, isScratchPath(binding.notePath) ? null : binding.notePath);
    ctx.title = (report == null ? void 0 : report.preview) === false ? "What the last message sent \u2014 click for the list" : "What the next message sends \u2014 click for the list";
    ctx.setAttribute("aria-expanded", String(this.contextOpen));
    ctx.setAttribute("aria-controls", this.contextPanel.id);
    ctx.addEventListener("click", () => this.toggleContextPanel());
    const refresh = el.createEl("button", { cls: "gstack-bar2-chip gstack-bar2-chip-btn", text: "\u21BB" });
    refresh.title = "Refresh: preview what the next message would send";
    refresh.setAttribute("aria-label", "Refresh context preview");
    refresh.addEventListener("click", () => void this.refreshPreview());
    const rt = this.chipRuntime();
    const model = rt.model || "default model";
    el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-model-chip", text: `${rt.provider} \xB7 ${model}` }).title = `Provider and model for the next message${rt.overridden ? " (set by the skill)" : ""}
${priceTooltip(rt.provider, rt.model)}`;
    const session = this.currentSession();
    if (session == null ? void 0 : session.agentSkillName)
      el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-skill-chip", text: `agent /${session.agentSkillName}` });
    else if (session == null ? void 0 : session.skillName)
      el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-skill-chip", text: `/${session.skillName}` });
    const warnings = /* @__PURE__ */ new Set();
    if (this.mentionWarnings && this.mentionWarnings.sessionId === this.currentSessionId)
      this.mentionWarnings.lines.forEach((l) => warnings.add(l));
    if (report)
      mentionProblems(report).forEach((l) => warnings.add(l));
    for (const w of warnings) {
      const chip = el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-chip-warning", text: `\u26A0 ${w}` });
      chip.setAttribute("role", "status");
    }
    const run = runInfoFor(this.currentSessionId);
    if (run) {
      el.createSpan({ cls: "gstack-bar2-chip gstack-bar2-run-chip", text: `Last run: ${runInfoLabel(run)}` }).title = `${run.provider} \xB7 ${run.model}
${priceTooltip(run.provider, run.model)}`;
    }
    if (this.contextOpen)
      this.renderContextPanelBody(report);
  }
  toggleContextPanel() {
    this.contextOpen = !this.contextOpen;
    this.contextPanel.style.display = this.contextOpen ? "" : "none";
    if (this.contextOpen && !this.chipReport())
      void this.refreshPreview();
    this.renderChips();
  }
  renderContextPanelBody(report) {
    const panel = this.contextPanel;
    panel.empty();
    const opts = panel.createDiv({ cls: "gstack-bar2-context-options" });
    const toggle = (cls, text, get, set) => {
      const label = opts.createEl("label", { cls: `gstack-bar2-backlinks-toggle ${cls}` });
      const box = label.createEl("input");
      box.type = "checkbox";
      box.checked = get();
      label.createSpan({ text: ` ${text}` });
      box.addEventListener("change", () => {
        set(box.checked);
        void this.refreshPreview();
      });
    };
    toggle("gstack-bar2-toggle-backlinks", "Include notes that link here (backlinks)", () => this.includeBacklinks, (v) => this.includeBacklinks = v);
    toggle("gstack-bar2-toggle-tags", "Tag-related notes", () => this.includeTags, (v) => this.includeTags = v);
    toggle("gstack-bar2-toggle-folder", "Same-folder notes", () => this.includeFolderSiblings, (v) => this.includeFolderSiblings = v);
    const list = panel.createDiv({ cls: "gstack-bar2-context-body" });
    renderContextPanel(list, report, (path) => void this.openNote(path));
  }
  async openNote(path) {
    const f = this.config.app.vault.getAbstractFileByPath(path);
    if (!(f instanceof import_obsidian12.TFile))
      return;
    await this.config.app.workspace.getLeaf("tab").openFile(f);
  }
  schedulePreview() {
    if (this.destroyed)
      return;
    if (this.previewTimer)
      clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      if (this.isVisible() && !this.isBusy())
        void this.refreshPreview();
    }, PREVIEW_DELAY_MS);
  }
  /** Dry-run the context the next message would send (no model call). */
  async refreshPreview() {
    var _a;
    if (this.destroyed)
      return;
    const seq = ++this.previewSeq;
    const key = this.previewKey();
    const session = (_a = this.currentSession()) != null ? _a : this.draftStandIn();
    try {
      const report = await previewTurnContext(
        { app: this.config.app, settings: this.config.settings, getSkills: this.config.getSkills },
        session,
        this.turnOptions()
      );
      if (this.destroyed || seq !== this.previewSeq || key !== this.previewKey())
        return;
      this.preview = { key, report };
      this.renderChips();
    } catch (e) {
    }
  }
  draftStandIn() {
    var _a;
    const d = (_a = this.draft) != null ? _a : this.draftForActiveNote();
    return { id: `draft:${d.notePath}`, notePath: d.notePath, noteTitle: d.noteTitle, createdAt: 0, updatedAt: 0, messages: [] };
  }
  async startNewChat() {
    this.closeSessionMenu(false);
    this.bindTo(null, this.draftForActiveNote());
    await this.renderConversation();
    this.inputEl.focus();
  }
  toggleSessionMenu() {
    if (this.sessionMenu)
      this.closeSessionMenu(true);
    else
      this.openSessionMenu();
  }
  openSessionMenu() {
    var _a, _b;
    if (this.embedded || this.sessionMenu)
      return;
    const menu = this.card.createDiv({ cls: "gstack-bar2-session-menu" });
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Chats");
    this.sessionMenu = menu;
    const binding = this.bindingNote();
    const model = buildSessionMenuModel(this.config.chatStore, { sessionId: this.currentSessionId, ...binding });
    const items = renderSessionMenu(menu, model, {
      onPick: (id) => void this.pickSession(id),
      onNew: () => void this.startNewChat(),
      onPromote: () => {
        this.closeSessionMenu(false);
        void this.openInSidebar();
      }
    });
    menu.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.closeSessionMenu(true);
      }
    });
    const onDocDown = (e) => {
      const t = e.target;
      if (t && (menu.contains(t) || this.sessionBtn.contains(t)))
        return;
      this.closeSessionMenu(false);
    };
    document.addEventListener("mousedown", onDocDown, true);
    this.menuCleanup = () => document.removeEventListener("mousedown", onDocDown, true);
    this.sessionBtn.setAttribute("aria-expanded", "true");
    (_b = (_a = items.find((b) => b.classList.contains("is-current"))) != null ? _a : items[0]) == null ? void 0 : _b.focus();
  }
  closeSessionMenu(returnFocus) {
    var _a, _b, _c;
    if (!this.sessionMenu)
      return;
    this.sessionMenu.remove();
    this.sessionMenu = null;
    (_a = this.menuCleanup) == null ? void 0 : _a.call(this);
    this.menuCleanup = null;
    (_b = this.sessionBtn) == null ? void 0 : _b.setAttribute("aria-expanded", "false");
    if (returnFocus)
      (_c = this.sessionBtn) == null ? void 0 : _c.focus();
  }
  async pickSession(id) {
    this.closeSessionMenu(false);
    if (this.sending)
      return;
    await this.setSession(id);
    this.inputEl.focus();
  }
  // A44: open THIS chat in the sidebar (reusing its leaf) and hide the bar.
  async openInSidebar() {
    var _a;
    const id = (_a = this.currentSessionId) != null ? _a : void 0;
    if (this.config.openSidebar) {
      await this.config.openSidebar(id);
      this.hide();
      return;
    }
    const workspace = this.config.app.workspace;
    let leaf = workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0];
    if (!leaf) {
      const right = workspace.getRightLeaf(false);
      if (!right)
        return;
      await right.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
      leaf = right;
    }
    workspace.revealLeaf(leaf);
    const view = leaf.view;
    if (id && typeof (view == null ? void 0 : view.openSession) === "function")
      await view.openSession(id);
    this.hide();
  }
  buildInputRow() {
    this.inputEl = this.inputRow.createEl("textarea", { cls: "gstack-bar2-input" });
    this.inputEl.placeholder = "Ask, /skill, or @[[note]]\u2026";
    this.inputEl.rows = 1;
    this.inputEl.setAttribute("aria-label", "Chat message input");
    this.inputEl.setAttribute("role", "combobox");
    this.inputEl.setAttribute("aria-autocomplete", "list");
    this.inputEl.setAttribute("aria-controls", `${this.uid}-suggest`);
    this.inputEl.setAttribute("aria-expanded", "false");
    this.inputEl.addEventListener("input", () => {
      this.autoResize();
      if (this.suggestDebounceTimer)
        clearTimeout(this.suggestDebounceTimer);
      this.suggestDebounceTimer = setTimeout(() => this.handleInputForSuggest(), 70);
    });
    this.inputEl.addEventListener("keydown", (e) => this.handleKeydown(e));
    this.sendBtn = this.inputRow.createEl("button", { cls: "gstack-bar2-send", text: "\u2191" });
    this.sendBtn.title = this.config.settings.sendKey === "mod-enter" ? "Send (Ctrl/Cmd+Enter)" : "Send (Enter)";
    this.sendBtn.setAttribute("aria-label", "Send message");
    this.sendBtn.addEventListener("click", () => void this.handleSend());
    this.stopBtn = this.inputRow.createEl("button", { cls: "gstack-bar2-stop", text: "\u25A0" });
    this.stopBtn.title = "Stop (Esc)";
    this.stopBtn.setAttribute("aria-label", "Stop generation");
    this.stopBtn.style.display = "none";
    this.stopBtn.addEventListener("click", () => this.stopStream());
  }
  autoResize() {
    this.inputEl.style.height = "auto";
    this.inputEl.style.height = Math.min(this.inputEl.scrollHeight, 120) + "px";
  }
  // ── Keyboard ─────────────────────────────────────────────────────
  isSendChord(e) {
    if (this.config.settings.sendKey === "mod-enter")
      return (e.metaKey || e.ctrlKey) && !e.shiftKey;
    return !e.shiftKey;
  }
  handleKeydown(e) {
    if (e.key === "Enter" && (e.isComposing || e.keyCode === 229))
      return;
    if (this.filteredEntries.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        this.selectedSuggestIdx = this.selectedSuggestIdx < 0 ? 0 : Math.min(this.selectedSuggestIdx + 1, this.filteredEntries.length - 1);
        this.updateSuggestSelection();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.selectedSuggestIdx = this.selectedSuggestIdx < 0 ? this.filteredEntries.length - 1 : Math.max(this.selectedSuggestIdx - 1, 0);
        this.updateSuggestSelection();
        return;
      }
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        this.applySuggestEntry(this.filteredEntries[Math.max(0, this.selectedSuggestIdx)]);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && this.selectedSuggestIdx >= 0) {
        e.preventDefault();
        this.applySuggestEntry(this.filteredEntries[this.selectedSuggestIdx]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.hideSuggestPopup();
        return;
      }
    }
    if (e.key === "Enter" && this.isSendChord(e)) {
      e.preventDefault();
      void this.handleSend();
    }
  }
  // A39: Escape anywhere in the window: close the open menu/panel, stop a
  // running reply, cancel an edit, or hide the floating bar.
  onContainerKeydown(e) {
    if (e.key !== "Escape" || e.defaultPrevented)
      return;
    if (this.sessionMenu) {
      e.preventDefault();
      this.closeSessionMenu(true);
      return;
    }
    if (this.isBusy()) {
      e.preventDefault();
      this.stopStream();
      return;
    }
    if (this.pendingEdit) {
      e.preventDefault();
      this.cancelEdit(true);
      return;
    }
    if (this.contextOpen) {
      e.preventDefault();
      this.toggleContextPanel();
      return;
    }
    if (!this.embedded) {
      e.preventDefault();
      this.hide();
    }
  }
  handleInputForSuggest() {
    var _a;
    const cursor = (_a = this.inputEl.selectionStart) != null ? _a : 0;
    const text = this.inputEl.value.slice(0, cursor);
    const slashMatch = text.match(/(?:^|\n)\/([^\s]*)$/);
    if (slashMatch) {
      this.triggerPos = cursor - 1 - slashMatch[1].length;
      const q = slashMatch[1].toLowerCase();
      const entries = [...this.config.getSkills().values()].filter((s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)).slice(0, 8).map((s) => ({ kind: "skill", skill: s }));
      this.renderSuggestPopup(entries);
      return;
    }
    const atMatch = text.match(/(?:^|[\s\n])@([^\s\n@]*)$/);
    if (atMatch) {
      this.triggerPos = cursor - 1 - atMatch[1].length;
      const q = atMatch[1].toLowerCase();
      const entries = this.config.app.vault.getFiles().filter((f) => f.extension === "md" && f.basename.toLowerCase().includes(q)).slice(0, 8).map((f) => ({ kind: "note", file: f }));
      this.renderSuggestPopup(entries);
      return;
    }
    this.hideSuggestPopup();
  }
  renderSuggestPopup(entries) {
    this.filteredEntries = entries;
    this.selectedSuggestIdx = -1;
    this.suggestPopup.empty();
    if (entries.length === 0) {
      this.hideSuggestPopup();
      return;
    }
    this.suggestPopup.style.display = "";
    this.inputEl.setAttribute("aria-expanded", "true");
    entries.forEach((entry2, i) => {
      const item = this.suggestPopup.createDiv({ cls: "gstack-bar2-popup-item" });
      item.id = `${this.uid}-opt-${i}`;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", "false");
      if (entry2.kind === "skill") {
        item.createEl("span", { text: `/${entry2.skill.name}`, cls: "gstack-bar2-popup-name" });
        item.createEl("span", { text: entry2.skill.description, cls: "gstack-bar2-popup-desc" });
      } else {
        item.createEl("span", { text: `@${entry2.file.basename}`, cls: "gstack-bar2-popup-name gstack-bar2-popup-note" });
        item.createEl("span", { text: entry2.file.path, cls: "gstack-bar2-popup-desc" });
      }
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.applySuggestEntry(entry2);
      });
    });
    this.updateSuggestSelection();
  }
  updateSuggestSelection() {
    this.suggestPopup.querySelectorAll(".gstack-bar2-popup-item").forEach((el, i) => {
      var _a;
      const isSel = i === this.selectedSuggestIdx;
      el.classList.toggle("selected", isSel);
      el.setAttribute("aria-selected", String(isSel));
      if (isSel)
        (_a = el.scrollIntoView) == null ? void 0 : _a.call(el, { block: "nearest" });
    });
    if (this.selectedSuggestIdx >= 0)
      this.inputEl.setAttribute("aria-activedescendant", `${this.uid}-opt-${this.selectedSuggestIdx}`);
    else
      this.inputEl.removeAttribute("aria-activedescendant");
  }
  applySuggestEntry(entry2) {
    var _a;
    if (!entry2)
      return;
    const before = this.inputEl.value.slice(0, this.triggerPos);
    const after = this.inputEl.value.slice((_a = this.inputEl.selectionStart) != null ? _a : this.inputEl.value.length);
    if (entry2.kind === "skill") {
      this.inputEl.value = before + `/${entry2.skill.name} ` + after;
    } else {
      this.inputEl.value = before + `[[${entry2.file.basename}]]` + after;
    }
    this.hideSuggestPopup();
    this.inputEl.focus();
    this.autoResize();
  }
  hideSuggestPopup() {
    var _a, _b;
    this.suggestPopup.style.display = "none";
    this.filteredEntries = [];
    this.selectedSuggestIdx = -1;
    (_a = this.inputEl) == null ? void 0 : _a.setAttribute("aria-expanded", "false");
    (_b = this.inputEl) == null ? void 0 : _b.removeAttribute("aria-activedescendant");
  }
  // ── State (derived, A28) ─────────────────────────────────────────
  computeState() {
    if (this.isBusy())
      return "streaming";
    const session = this.currentSession();
    if (isAwaitingAnswer(session))
      return "waiting-ask";
    const last = session == null ? void 0 : session.messages[session.messages.length - 1];
    if ((last == null ? void 0 : last.role) === "assistant" && last.status === "error")
      return "error";
    if (this.reporterState)
      return this.reporterState;
    return last ? "done" : "idle";
  }
  applyState() {
    var _a, _b, _c, _d;
    if (this.destroyed)
      return;
    const state = this.computeState();
    const busy = this.isBusy();
    this.card.dataset.state = state;
    this.stopBtn.style.display = busy ? "" : "none";
    this.sendBtn.style.display = busy ? "none" : "";
    this.conversationEl.setAttribute("aria-busy", String(busy));
    const session = this.currentSession();
    const hasConvo = !!session && session.messages.length > 0;
    this.card.classList.toggle("has-conversation", hasConvo);
    if (busy !== this.lastBusy) {
      this.lastBusy = busy;
      (_d = (_c = this.config).onStreamingChange) == null ? void 0 : _d.call(_c, busy, (_b = (_a = this.registry.get(this.currentSessionId)) == null ? void 0 : _a.snapshot.label) != null ? _b : this.sessionLabel());
    }
  }
  // ── Scrolling (A38) ──────────────────────────────────────────────
  onConversationScroll() {
    const el = this.conversationEl;
    this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_THRESHOLD_PX;
    if (this.stick)
      this.jumpPill.style.display = "none";
  }
  /** Follow new content only while the user is at the bottom; otherwise offer "Jump to latest". */
  scrollToBottom(force = false) {
    if (force)
      this.stick = true;
    if (!this.stick) {
      this.jumpPill.style.display = "";
      return;
    }
    this.jumpPill.style.display = "none";
    if (this.scrollPending)
      return;
    this.scrollPending = true;
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb) => setTimeout(cb, 0);
    raf(() => {
      this.scrollPending = false;
      if (this.stick)
        this.conversationEl.scrollTop = this.conversationEl.scrollHeight;
    });
  }
  appendStatusMessage(text, isError = false) {
    const el = this.conversationEl.createDiv({
      cls: "gstack-bar2-msg gstack-bar2-msg-status gstack-bar2-transient" + (isError ? " gstack-bar2-msg-error" : ""),
      text
    });
    el.setAttribute("role", isError ? "alert" : "status");
    this.scrollToBottom();
    return el;
  }
  async exportTranscript() {
    var _a;
    const session = this.currentSession();
    if (!session || session.messages.length === 0) {
      new import_obsidian12.Notice("ogstack: nothing to save \u2014 this chat is empty");
      return;
    }
    const title2 = session.title || session.noteTitle || "Chat";
    const stamp = new Date((_a = session.updatedAt) != null ? _a : Date.now()).toLocaleString();
    const lines = [`## ogstack chat \u2014 ${title2}`, `*${stamp}*`, ""];
    for (const msg of session.messages) {
      if (msg.role === "user") {
        lines.push("**You:**", "", msg.content.trim(), "");
        continue;
      }
      if (msg.status === "error")
        continue;
      lines.push("**Assistant:**", "");
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        lines.push("```text");
        for (const t of msg.toolCalls) {
          lines.push(`${t.isError ? "\u2715" : "\u2713"} ${t.name}(${formatToolInputForLog(t.input)})`);
        }
        lines.push("```", "");
      }
      const visible = stripAsks(msg.content).trim();
      if (visible)
        lines.push(visible, "");
      if (msg.status === "partial" || msg.status === "stopped")
        lines.push(`*(${msg.errorText || msg.status})*`, "");
    }
    await this.insertIntoNote(lines.join("\n").trimEnd() + "\n", "end");
  }
  // A78: write to the chat's note (boundNotePath ?? notePath) without opening
  // it or changing the active leaf; report inline with an Undo when possible.
  async insertIntoNote(content, mode, prefix = "") {
    var _a, _b;
    const session = this.currentSession();
    const target = session ? (_a = session.boundNotePath) != null ? _a : session.notePath : (_b = this.draft) == null ? void 0 : _b.notePath;
    const result = await writeReplyToNote(this.config.app, isScratchPath(target) ? null : target != null ? target : null, content, mode);
    if (this.destroyed)
      return;
    const line = this.appendStatusMessage(prefix + result.message, !result.ok);
    line.classList.add("gstack-bar2-undo");
    if (result.undo) {
      const undo = result.undo;
      const btn = line.createEl("button", { cls: "gstack-bar2-action-btn", text: "Undo" });
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const ok = await undo();
        btn.remove();
        line.appendChild(document.createTextNode(ok ? " Undone." : " Couldn't undo: the note changed since."));
      });
    }
  }
  // ── Compaction (A7/A15) ──────────────────────────────────────────
  maybePromptCompaction() {
    const tokens = sessionTokens(this.currentSession());
    if (tokens < this.config.settings.compactionThreshold)
      return;
    if (this.toolbar.querySelector(".gstack-bar2-compact-prompt"))
      return;
    const prompt = this.toolbar.createDiv({ cls: "gstack-bar2-compact-prompt" });
    prompt.createSpan({ text: `Chat is getting long (~${tokens} tokens).` });
    const yes = prompt.createEl("button", { cls: "gstack-bar2-toolbar-btn mod-cta", text: "Compact" });
    yes.addEventListener("click", async () => {
      prompt.remove();
      await this.compactConversation();
    });
    const dismiss = prompt.createEl("button", { cls: "gstack-bar2-toolbar-btn", text: "Dismiss" });
    dismiss.addEventListener("click", () => prompt.remove());
  }
  async compactConversation() {
    const session = this.currentSession();
    if (!session || !splitForCompaction(session.messages)) {
      new import_obsidian12.Notice("ogstack: nothing to compact yet \u2014 a chat needs at least 4 messages.");
      return;
    }
    if (this.isBusy()) {
      new import_obsidian12.Notice("ogstack: wait for the current reply to finish before compacting.");
      return;
    }
    const job = this.registry.begin(session.id, COMPACT_LABEL);
    if (!job)
      return;
    try {
      const main = this.runtimeFor(null);
      if (!main || !this.checkReady(main))
        return;
      if (!await this.ensureDisclosure(main))
        return;
      const result = await compactSession(
        { app: this.config.app, settings: this.config.settings, store: this.config.chatStore },
        job,
        session.id
      );
      new import_obsidian12.Notice(
        result.ok ? `ogstack: compacted ${result.removed} older messages (backup: ${result.backupPath})` : `ogstack: chat not compacted \u2014 ${result.reason}`
      );
    } catch (err2) {
      new import_obsidian12.Notice(`ogstack: chat not compacted \u2014 ${describeProviderError(err2)}`);
    } finally {
      this.registry.end(job);
      if (!this.destroyed) {
        this.renderSig = "";
        void this.renderConversation();
      }
    }
  }
};
function hashString(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++)
    h = (h << 5) + h + s.charCodeAt(i) | 0;
  return (h >>> 0).toString(36);
}
function messageKey(m) {
  var _a, _b, _c, _d;
  return [m.role, m.timestamp, (_a = m.status) != null ? _a : "", (_b = m.errorText) != null ? _b : "", m.content.length, hashString(m.content), (_d = (_c = m.toolCalls) == null ? void 0 : _c.length) != null ? _d : 0].join("|");
}
async function copyWithFeedback(btn, text, label) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (e) {
    ok = false;
  }
  btn.textContent = ok ? "Copied" : "Copy failed";
  btn.setAttribute("aria-live", "polite");
  setTimeout(() => {
    btn.textContent = label;
  }, 1500);
  return ok;
}
function addCodeCopyButtons(root) {
  root.querySelectorAll("pre").forEach((pre) => {
    var _a;
    if (pre.querySelector(".copy-code-button, .gstack-bar2-code-copy"))
      return;
    const code = (_a = pre.querySelector("code")) != null ? _a : pre;
    const btn = document.createElement("button");
    btn.className = "gstack-bar2-code-copy";
    btn.type = "button";
    btn.textContent = "Copy";
    btn.setAttribute("aria-label", "Copy code");
    btn.addEventListener("click", (e) => {
      var _a2;
      e.preventDefault();
      void copyWithFeedback(btn, (_a2 = code.textContent) != null ? _a2 : "", "Copy");
    });
    pre.appendChild(btn);
  });
}
function formatToolInputForLog(input) {
  const keys = Object.keys(input);
  if (keys.length === 0)
    return "";
  return keys.map((k) => {
    const v = input[k];
    const s = typeof v === "string" ? truncateForLog(v, 40) : JSON.stringify(v);
    return `${k}=${s}`;
  }).join(", ");
}
function truncateForLog(s, n) {
  if (s.length <= n)
    return s;
  return s.slice(0, n - 1) + "\u2026";
}

// src/settings.ts
var import_obsidian15 = require("obsidian");

// src/providers/health.ts
function mainModelChoice(settings) {
  const provider = settings.provider;
  const own = getModel(settings, provider).trim();
  return { provider, model: own || DEFAULT_MODELS[provider], isDefault: own === "" };
}
function describeScoutChoice(settings) {
  if (!settings.scoutEnabled)
    return "Note ranking is off, so no ranking model is used.";
  const t = resolveScoutTarget(settings);
  if (!t)
    return "The ranking provider is not recognised. Pick one in Settings \u2192 ogstack.";
  const model = t.model ? `\u201C${t.model}\u201D` : "the provider's own default model";
  return `Note ranking will use ${model} on ${t.provider}${t.inherited ? " (same provider as your main one)" : ""}.`;
}
var TOOL_DEFS_TOKENS = estimateTokens(JSON.stringify(Object.values(VAULT_TOOLS)));
function fmt(n) {
  return n.toLocaleString("en-US");
}
function estimatePrompt(settings, activeNoteText = "") {
  const { provider, model } = mainModelChoice(settings);
  const active = activeNoteText ? estimateTokens(activeNoteText) : 0;
  const promptTokens = Math.max(0, settings.maxTokens) + active + TOOL_DEFS_TOKENS;
  const outputTokens = Math.max(0, settings.maxOutputTokens);
  const windowTokens = contextWindowTokens(provider, model);
  const parts = `about ${fmt(promptTokens)} tokens (note budget ${fmt(settings.maxTokens)}${active ? `, open note ${fmt(active)}` : ""}, tool definitions ${fmt(TOOL_DEFS_TOKENS)}) plus up to ${fmt(outputTokens)} for the reply`;
  if (windowTokens === null) {
    return { promptTokens, outputTokens, windowTokens, percent: null, level: "ok", text: `A request is ${parts}. The context window for \u201C${model}\u201D is unknown.` };
  }
  const percent = Math.round((promptTokens + outputTokens) / windowTokens * 100);
  const level = percent > 100 ? "err" : percent > 80 ? "warn" : "ok";
  const verdict = level === "err" ? "That is more than the model can take. Lower the token budget or pick a larger-window model." : level === "warn" ? "That is close to the limit; long notes may be cut off." : "That fits comfortably.";
  return {
    promptTokens,
    outputTokens,
    windowTokens,
    percent,
    level,
    text: `A request is ${parts}: ${percent}% of the ~${fmt(windowTokens)}-token window for \u201C${model}\u201D. ${verdict}`
  };
}

// src/skill-runner.ts
var import_obsidian14 = require("obsidian");

// src/floating-input.ts
var FloatingInput = class {
  constructor(_config = { mode: "progress" }) {
    this.hideTimer = null;
    this.wrap = document.createElement("div");
    this.wrap.className = "gstack-fi-progress-wrap";
    this.panel = document.createElement("div");
    this.panel.className = "gstack-fi-panel";
    this.wrap.appendChild(this.panel);
    this.statusEl = document.createElement("div");
    this.statusEl.className = "gstack-fi-status";
    this.statusEl.style.display = "none";
    this.panel.appendChild(this.statusEl);
    document.body.appendChild(this.wrap);
  }
  render(cls, iconClass, icon, message) {
    this.statusEl.className = cls;
    this.statusEl.replaceChildren();
    if (iconClass !== null) {
      const el = document.createElement("span");
      el.className = iconClass;
      if (icon)
        el.textContent = icon;
      this.statusEl.appendChild(el);
    }
    const text = document.createElement("span");
    text.textContent = message;
    this.statusEl.appendChild(text);
  }
  setRunning(message) {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.statusEl.style.display = "flex";
    this.statusEl.className = "gstack-fi-status loading";
    this.statusEl.replaceChildren();
    const spinner = document.createElement("div");
    spinner.className = "gstack-fi-spinner";
    const text = document.createElement("span");
    text.textContent = message;
    this.statusEl.append(spinner, text);
  }
  setDone(message = "done \u2713") {
    this.render("gstack-fi-status done", "gstack-fi-check", "\u2713", message);
    this.hideTimer = setTimeout(() => this.destroy(), 2e3);
  }
  setError(message) {
    this.render("gstack-fi-status error", "gstack-fi-x", "\u2715", message);
    this.wrap.addEventListener("click", () => this.destroy(), { once: true });
    this.hideTimer = setTimeout(() => this.destroy(), 5e3);
  }
  destroy() {
    if (this.hideTimer)
      clearTimeout(this.hideTimer);
    this.wrap.remove();
  }
};

// src/output-router.ts
var import_obsidian13 = require("obsidian");
function advance(cursor, token) {
  const lines = token.split("\n");
  if (lines.length === 1)
    return { line: cursor.line, ch: cursor.ch + token.length };
  return { line: cursor.line + lines.length - 1, ch: lines[lines.length - 1].length };
}
async function routeOutput(tokens, ctx, app, getEditor, options = {}) {
  if (ctx.outputMode === "inline") {
    return routeInline(tokens, ctx, app, getEditor, options);
  }
  return routeNewNote(tokens, ctx, app, options);
}
async function routeInline(tokens, ctx, app, getEditor, options) {
  var _a, _b, _c;
  const editor = getEditor();
  if (!editor) {
    new import_obsidian13.Notice("ogstack: open a note first");
    await ((_a = tokens.return) == null ? void 0 : _a.call(tokens, void 0));
    return "stopped";
  }
  let cursor = editor.getCursor();
  let received = 0;
  for await (const token of tokens) {
    if ((_b = options.signal) == null ? void 0 : _b.aborted)
      return "stopped";
    received++;
    const current = app.workspace.getActiveFile();
    if ((current == null ? void 0 : current.path) !== ctx.activeNotePath) {
      new import_obsidian13.Notice("ogstack: reply stopped \u2014 you switched to another note");
      return "stopped";
    }
    try {
      editor.replaceRange(token, cursor);
    } catch (e) {
      new import_obsidian13.Notice("ogstack: reply stopped \u2014 the note was closed");
      return "stopped";
    }
    cursor = advance(cursor, token);
  }
  if ((_c = options.signal) == null ? void 0 : _c.aborted)
    return "stopped";
  if (received === 0)
    new import_obsidian13.Notice("ogstack: the model returned no text");
  return "completed";
}
async function routeNewNote(tokens, ctx, app, options) {
  var _a, _b;
  let editor = null;
  let cursor = { line: 0, ch: 0 };
  let received = 0;
  for await (const token of tokens) {
    if ((_a = options.signal) == null ? void 0 : _a.aborted)
      return "stopped";
    received++;
    if (!editor) {
      const opened = await createOutputNote(ctx, app);
      if (!opened)
        return "stopped";
      editor = opened;
      cursor = editor.getCursor();
    }
    try {
      editor.replaceRange(token, cursor);
    } catch (e) {
      new import_obsidian13.Notice("ogstack: reply stopped \u2014 the output note was closed");
      return "stopped";
    }
    cursor = advance(cursor, token);
  }
  if ((_b = options.signal) == null ? void 0 : _b.aborted)
    return "stopped";
  if (received === 0)
    new import_obsidian13.Notice("ogstack: the model returned no text");
  return "completed";
}
async function createOutputNote(ctx, app) {
  var _a, _b, _c;
  const now = /* @__PURE__ */ new Date();
  const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const folderPath = ctx.activeNotePath.includes("/") ? ctx.activeNotePath.slice(0, ctx.activeNotePath.lastIndexOf("/")) : "";
  const baseName = `${ctx.activeNoteBasename} \u2014 ${capitalize(ctx.skill.name)}`;
  const primaryPath = folderPath ? `${folderPath}/${baseName}.md` : `${baseName}.md`;
  const finalPath = await app.vault.adapter.exists(primaryPath) ? folderPath ? `${folderPath}/${baseName} ${timestamp}.md` : `${baseName} ${timestamp}.md` : primaryPath;
  let file;
  try {
    file = await app.vault.create(finalPath, "");
  } catch (err2) {
    const msg = err2 instanceof Error ? err2.message : String(err2);
    new import_obsidian13.Notice(`ogstack: could not create output note \u2014 ${msg}`);
    return null;
  }
  const leaf = app.workspace.getLeaf("split");
  const typedLeaf = leaf;
  await typedLeaf.openFile(file);
  const editor = (_c = (_a = typedLeaf.view) == null ? void 0 : _a.editor) != null ? _c : (_b = app.workspace.getActiveViewOfType(import_obsidian13.MarkdownView)) == null ? void 0 : _b.editor;
  if (!editor) {
    new import_obsidian13.Notice("ogstack: could not open the output note editor");
    return null;
  }
  return editor;
}
function pad(n) {
  return String(n).padStart(2, "0");
}
function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// src/skill-runner.ts
var inlineMutex = /* @__PURE__ */ new Map();
var scoutFailureNotified = false;
var MAX_DETAIL = 160;
function extractErrorDetail(body) {
  if (typeof body !== "string" || !body.trim())
    return "";
  const text = body.trim();
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const j = JSON.parse(text);
      const pick = (o) => {
        if (typeof o === "string")
          return o;
        if (o && typeof o === "object") {
          const r = o;
          if (typeof r.message === "string")
            return r.message;
          if (r.error !== void 0)
            return pick(r.error);
          if (typeof r.detail === "string")
            return r.detail;
        }
        return "";
      };
      const found = pick(Array.isArray(j) ? j[0] : j);
      return found ? clip3(found) : "";
    } catch (e) {
      return "";
    }
  }
  return clip3(text.split("\n")[0]);
}
function clip3(s) {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > MAX_DETAIL ? `${one.slice(0, MAX_DETAIL - 1)}\u2026` : one;
}
function describeProviderError2(err2, settings, opts = {}) {
  const e = err2 != null ? err2 : {};
  const provider = settings.provider;
  if (opts.timedOut || e.name === "TimeoutError") {
    return "the provider took too long to respond \u2014 try again, or lower the token budget";
  }
  if (e.name === "AbortError")
    return "the request was cancelled";
  const status = typeof e.status === "number" ? e.status : void 0;
  const detail = extractErrorDetail(e.body) || extractErrorDetail(e.message);
  if (status === 401 || status === 403) {
    return `the API key for ${provider} was rejected \u2014 check it in Settings \u2192 ogstack`;
  }
  if (status === 429)
    return "the provider is rate limiting requests \u2014 wait a moment and try again";
  if (status !== void 0 && status >= 500) {
    return `the provider is having trouble right now (HTTP ${status}) \u2014 try again shortly`;
  }
  if (status !== void 0 && status >= 400) {
    return detail ? `the provider rejected the request (HTTP ${status}): ${detail}` : `the provider rejected the request (HTTP ${status})`;
  }
  if (provider === "ollama" && (status === 0 || status === void 0)) {
    return `Ollama is not reachable at ${settings.ollamaHost}`;
  }
  if (detail)
    return detail;
  return `could not reach ${provider}`;
}
function stopNotice(info) {
  if (info.reason === "max_tokens") {
    return "ogstack: the reply was cut off at the output limit \u2014 raise \u201CMax output tokens\u201D in Settings \u2192 ogstack";
  }
  if (info.reason === "error") {
    const detail = extractErrorDetail(info.message);
    return `ogstack: the provider stopped with an error${detail ? `: ${detail}` : ""}`;
  }
  return null;
}
async function runSkill(skill, app, settings, reporter, options = {}) {
  var _a, _b, _c, _d;
  const activeFile = app.workspace.getActiveFile();
  if (!activeFile) {
    new import_obsidian14.Notice("ogstack: open a note first");
    return;
  }
  const outputMode = (_a = skill.output) != null ? _a : settings.outputMode;
  let runtime;
  try {
    runtime = resolveSkillRuntime(settings, skill);
  } catch (err2) {
    new import_obsidian14.Notice(`ogstack: ${err2.message}`);
    return;
  }
  const runSettings = runtime.provider === settings.provider ? settings : { ...settings, provider: runtime.provider };
  if (!hasCredentials(settings, runtime.provider)) {
    new import_obsidian14.Notice(`ogstack: add your ${runtime.provider} API key in Settings \u2192 ogstack to run skills`);
    return;
  }
  const disclosurePlugin = (_b = options.plugin) != null ? _b : {
    app,
    settings,
    saveSettings: async () => {
    }
  };
  const disclosureHost = runtime.provider === settings.provider ? disclosurePlugin : {
    app: disclosurePlugin.app,
    saveSettings: () => disclosurePlugin.saveSettings(),
    settings: new Proxy(disclosurePlugin.settings, {
      get: (t, k, r) => k === "provider" ? runtime.provider : Reflect.get(t, k, r)
    })
  };
  if (!await ensureCloudDisclosure(disclosureHost)) {
    new import_obsidian14.Notice("ogstack: skill not run \u2014 notes were not sent to the cloud provider");
    return;
  }
  if (outputMode === "inline") {
    if (inlineMutex.get(activeFile.path)) {
      new import_obsidian14.Notice(`ogstack: ${skill.name} is already running on this note`);
      return;
    }
    inlineMutex.set(activeFile.path, true);
  }
  const bar = reporter != null ? reporter : new FloatingInput({ mode: "progress" });
  const controller = new AbortController();
  const external = options.signal;
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted)
      controller.abort();
    else
      external.addEventListener("abort", onExternalAbort, { once: true });
  }
  const signal = controller.signal;
  const setActivity = (_c = options.plugin) == null ? void 0 : _c.setActivity;
  let stopNote = null;
  try {
    let getEditor2 = function() {
      var _a2;
      const view = app.workspace.getActiveViewOfType(import_obsidian14.MarkdownView);
      return (_a2 = view == null ? void 0 : view.editor) != null ? _a2 : null;
    };
    var getEditor = getEditor2;
    setActivity == null ? void 0 : setActivity("streaming");
    bar.setRunning("ogstack: building context\u2026");
    const liveView = app.workspace.getActiveViewOfType(import_obsidian14.MarkdownView);
    const liveEditor = liveView == null ? void 0 : liveView.editor;
    const viewsActiveNote = !(liveView == null ? void 0 : liveView.file) || liveView.file.path === activeFile.path;
    const contextOptions = { signal };
    if (liveEditor && viewsActiveNote) {
      const liveText = typeof liveEditor.getValue === "function" ? liveEditor.getValue() : void 0;
      if (typeof liveText === "string")
        contextOptions.liveText = liveText;
      const selection = typeof liveEditor.getSelection === "function" ? liveEditor.getSelection() : void 0;
      if (typeof selection === "string" && selection.trim())
        contextOptions.selection = selection;
    }
    const ctx = await buildVaultContext(
      app,
      activeFile,
      settings,
      skill.maxDepth,
      (_d = skill.maxTokens) != null ? _d : settings.maxTokens,
      contextOptions
    );
    if (!ctx) {
      bar.destroy();
      setActivity == null ? void 0 : setActivity("idle");
      return;
    }
    let finalCtx = ctx;
    if (settings.scoutEnabled && ctx.candidates.length > 0 && !signal.aborted) {
      bar.setRunning("ogstack: ranking linked notes\u2026");
      const scoutResults = await scoutContext(ctx.candidates, ctx, app, settings, {
        signal,
        onFailure: (reason) => {
          if (scoutFailureNotified)
            return;
          scoutFailureNotified = true;
          new import_obsidian14.Notice(
            `ogstack: smart note ranking is unavailable (${clip3(String(reason))}) \u2014 using plain link order. Check \u201CRanking model\u201D in Settings \u2192 ogstack.`
          );
        }
      });
      if (scoutResults && scoutResults.length > 0) {
        finalCtx = await refillWithScoutResults(ctx, scoutResults, app, 0.5, { signal });
      }
    }
    bar.setRunning(`ogstack: running ${skill.name}\u2026`);
    const systemPrompt = injectVaultContext(skill.systemPrompt, formatVaultContext(finalCtx));
    const adapter = app.vault.adapter;
    const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
    const provider = getProviderFor(settings, { provider: runtime.provider, model: skill.model }, cwd);
    const tokenStream = provider.stream({
      systemPrompt,
      userMessage: "Execute this skill now.",
      signal,
      maxOutputTokens: runtime.maxOutputTokens,
      onStop: (info) => {
        stopNote = stopNotice(info);
      }
    });
    const activeNotePath = activeFile.path;
    const activeNoteBasename = activeFile.basename;
    const result = await routeOutput(
      tokenStream,
      { activeNotePath, activeNoteBasename, skill, outputMode },
      app,
      getEditor2,
      { signal }
    );
    if (stopNote)
      new import_obsidian14.Notice(stopNote);
    if (result === "stopped") {
      bar.setError("ogstack: stopped before the reply finished");
      setActivity == null ? void 0 : setActivity("error");
    } else {
      bar.setDone("ogstack: done \u2713");
      setActivity == null ? void 0 : setActivity("done");
    }
  } catch (err2) {
    if (signal.aborted) {
      bar.setError("ogstack: stopped");
      setActivity == null ? void 0 : setActivity("idle");
    } else {
      bar.setError(`ogstack: ${describeProviderError2(err2, runSettings)}`);
      setActivity == null ? void 0 : setActivity("error");
    }
  } finally {
    external == null ? void 0 : external.removeEventListener("abort", onExternalAbort);
    if (outputMode === "inline") {
      inlineMutex.delete(activeFile.path);
    }
  }
}

// src/settings.ts
var DEFAULT_SETTINGS = {
  provider: "claude",
  apiKey: "",
  model: "",
  ollamaHost: "http://localhost:11434",
  maxTokens: 6e3,
  outputMode: "inline",
  scoutEnabled: true,
  // Empty = use the cheap default model of the scout provider (chosen by the providers).
  scoutModel: "",
  scoutProvider: "inherit",
  scoutApiKey: "",
  scoutCliPath: "",
  scoutOllamaHost: "http://localhost:11434",
  contextDecayDays: 14,
  compactionThreshold: 8e3,
  cliPath: "",
  allowAgentWrites: false,
  apiKeys: {},
  models: {},
  excludeFolders: [],
  excludeFrontmatterKey: "private",
  allowedWriteFolders: [],
  maxOutputTokens: 8192,
  agentMaxRunTokens: 0,
  hasSeenWelcome: false,
  gstackSkillsWritten: false,
  cloudDisclosureAccepted: false,
  sendKey: "enter",
  autoInsertReplies: false,
  disabledSkills: [],
  keysInSecretStorage: false
};
function stringMap(v) {
  const out = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === "string")
        out[k] = val;
    }
  }
  return out;
}
function migrateSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const merged = { ...DEFAULT_SETTINGS, ...src };
  merged.apiKeys = stringMap(src.apiKeys);
  merged.models = stringMap(src.models);
  merged.excludeFolders = Array.isArray(src.excludeFolders) ? [...src.excludeFolders] : [];
  merged.allowedWriteFolders = Array.isArray(src.allowedWriteFolders) ? [...src.allowedWriteFolders] : [];
  merged.disabledSkills = Array.isArray(src.disabledSkills) ? [...src.disabledSkills] : [];
  merged.keysInSecretStorage = src.keysInSecretStorage === true;
  const cap = Number(merged.agentMaxRunTokens);
  merged.agentMaxRunTokens = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 0;
  const provider = merged.provider;
  if (merged.apiKeys[provider] === void 0 && typeof merged.apiKey === "string" && merged.apiKey) {
    merged.apiKeys[provider] = merged.apiKey;
  }
  if (merged.models[provider] === void 0 && typeof merged.model === "string" && merged.model) {
    merged.models[provider] = merged.model;
  }
  return merged;
}
var LEGACY_SCOUT_MODEL2 = "gemini-2.0-flash-lite";
function normalizeLegacyScout(settings) {
  if (settings.scoutModel !== LEGACY_SCOUT_MODEL2)
    return settings;
  const effective = settings.scoutProvider === "inherit" || !settings.scoutProvider ? settings.provider : settings.scoutProvider;
  if (effective !== "gemini" && effective !== "gemini-cli")
    settings.scoutModel = "";
  return settings;
}
var PROVIDER_LABELS = {
  claude: "Claude (API key)",
  openai: "OpenAI (API key)",
  gemini: "Gemini (API key)",
  grok: "Grok / xAI (API key)",
  ollama: "Ollama (local)",
  "claude-cli": "Claude Code CLI (subscription)",
  "codex-cli": "Codex CLI (subscription)",
  "gemini-cli": "Gemini CLI (subscription)"
};
var API_KEY_LINKS = {
  claude: "Get your key at anthropic.com/api",
  openai: "Get your key at platform.openai.com/api-keys",
  gemini: "Get your key at aistudio.google.com",
  grok: "Get your key at x.ai (xAI console)",
  ollama: "No API key needed for local models.",
  "claude-cli": "Uses your Claude Code CLI auth (run `claude login` in terminal first).",
  "codex-cli": "Uses your Codex CLI auth (run `codex login` in terminal first).",
  "gemini-cli": "Uses your Gemini CLI auth (run `gemini auth` in terminal first)."
};
var CLI_PLACEHOLDERS = {
  "claude-cli": "sonnet",
  "codex-cli": "gpt-5",
  "gemini-cli": "gemini-2.5-pro"
};
function modelPlaceholder(provider) {
  return DEFAULT_MODELS[provider] || CLI_PLACEHOLDERS[provider] || "";
}
function scoutModelHint(provider) {
  if (provider === "ollama")
    return "a small local model such as llama3.2";
  return defaultScoutModel(provider);
}
var FAMILY_LABELS = {
  claude: "Claude",
  openai: "OpenAI",
  gemini: "Gemini",
  grok: "Grok"
};
function modelFamily(model) {
  const m = model.trim().toLowerCase();
  if (!m)
    return null;
  if (m.startsWith("claude"))
    return "claude";
  if (/^(gpt-|chatgpt|codex|o[1-9](-|$))/.test(m))
    return "openai";
  if (m.startsWith("gemini"))
    return "gemini";
  if (m.startsWith("grok"))
    return "grok";
  return null;
}
function providerFamily(provider) {
  switch (provider) {
    case "claude":
    case "claude-cli":
      return "claude";
    case "openai":
    case "codex-cli":
      return "openai";
    case "gemini":
    case "gemini-cli":
      return "gemini";
    case "grok":
      return "grok";
    default:
      return null;
  }
}
function modelMismatchWarning(provider, model) {
  const fam = modelFamily(model);
  if (!fam)
    return null;
  const own = providerFamily(provider);
  if (own === fam)
    return null;
  const name = model.trim();
  if (own === null) {
    return `\u201C${name}\u201D looks like a ${FAMILY_LABELS[fam]} cloud model, but ${PROVIDER_LABELS[provider]} runs local models. Pick a model you have pulled, or clear the field.`;
  }
  return `\u201C${name}\u201D looks like a ${FAMILY_LABELS[fam]} model, but the provider is ${PROVIDER_LABELS[provider]}. Pick one of that provider's models, or clear the field to use its default.`;
}
function isLoopbackHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h);
}
var DEFAULT_OLLAMA_HOST = "http://localhost:11434";
function validateOllamaHost(raw) {
  const v = raw.trim();
  if (!v)
    return { ok: true, value: DEFAULT_OLLAMA_HOST };
  if (!/^https?:\/\//i.test(v)) {
    return { ok: false, value: v, message: "Host must start with http:// or https://" };
  }
  let url;
  try {
    url = new URL(v);
  } catch (e) {
    return { ok: false, value: v, message: "That does not look like a valid URL, e.g. http://localhost:11434" };
  }
  const value = v.replace(/\/+$/, "");
  if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    return {
      ok: true,
      value,
      warning: "Plain http to another machine sends your notes unencrypted over the network. Use https or a network you trust."
    };
  }
  return { ok: true, value };
}
function parseFolderList(text) {
  const out = [];
  for (const part of text.split(/[,\n]/)) {
    const f = part.trim().replace(/^\/+|\/+$/g, "");
    if (f && !out.includes(f))
      out.push(f);
  }
  return out;
}
function formatFolderList(list) {
  return list.join(", ");
}
var TEST_TIMEOUT_MS = 15e3;
async function pingProvider(makeProvider, describeAs, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
    }, timeoutMs);
  });
  const run = (async () => {
    const stream = makeProvider().stream({
      systemPrompt: "Reply with only the word 'pong'.",
      userMessage: "ping",
      signal: controller.signal,
      maxOutputTokens: 16
    });
    let sawAnything = false;
    for await (const _token of stream) {
      sawAnything = true;
      break;
    }
    return sawAnything ? { ok: true, level: "ok", message: "responded." } : { ok: false, level: "warn", message: "connected, but no text came back. Check the model name." };
  })();
  try {
    return await Promise.race([run, timeout]);
  } catch (err2) {
    return { ok: false, level: "err", message: describeProviderError2(err2, describeAs, { timedOut }) };
  } finally {
    if (timer)
      clearTimeout(timer);
    controller.abort();
    void run.catch(() => void 0);
  }
}
async function testScoutConnection(settings, cwd, timeoutMs = TEST_TIMEOUT_MS) {
  const inherit = settings.scoutProvider === "inherit" || !settings.scoutProvider;
  const scoutId = inherit ? settings.provider : settings.scoutProvider;
  const scoutHost = inherit ? settings.ollamaHost : settings.scoutOllamaHost || settings.ollamaHost;
  const scoutHasKey = inherit ? hasCredentials(settings) : !isCloudProvider(scoutId) || settings.scoutApiKey.trim() !== "" || getApiKey(settings, scoutId).trim() !== "";
  if (!scoutHasKey) {
    return { ok: false, level: "err", message: "Note ranking: no API key set for the ranking provider." };
  }
  const r = await pingProvider(() => getScoutProvider(settings, cwd), { provider: scoutId, ollamaHost: scoutHost }, timeoutMs);
  return { ...r, message: `Note ranking: ${r.message}` };
}
async function testProviderConnection(settings, provider, cwd, timeoutMs = TEST_TIMEOUT_MS) {
  if (isCliProvider(provider) && !isDesktop()) {
    return { ok: false, level: "err", message: "needs Obsidian Desktop; command-line providers cannot run on mobile." };
  }
  if (!hasCredentials(settings, provider)) {
    return { ok: false, level: "err", message: `no API key set for ${PROVIDER_LABELS[provider]} \u2014 paste one in its settings first.` };
  }
  return pingProvider(() => getProviderFor(settings, { provider }, cwd), { provider, ollamaHost: settings.ollamaHost }, timeoutMs);
}
async function testConnection(settings, cwd, timeoutMs = TEST_TIMEOUT_MS) {
  const results = [];
  if (!hasCredentials(settings)) {
    results.push({
      ok: false,
      level: "err",
      message: `no API key set for ${PROVIDER_LABELS[settings.provider]} \u2014 paste one above first.`
    });
  } else {
    const r = await pingProvider(() => getProvider(settings, cwd), settings, timeoutMs);
    results.push({ ...r, message: `Main provider: ${r.message}` });
  }
  if (settings.scoutEnabled)
    results.push(await testScoutConnection(settings, cwd, timeoutMs));
  return results;
}
var CLI_DESKTOP_NOTE = "Command-line providers (Claude Code, Codex, Gemini CLI) run a program on your computer, so they only work in Obsidian Desktop. On mobile, pick an API provider (Claude, OpenAI, Gemini, Grok) or a reachable Ollama server.";
function providerChoices(current, withInherit = false) {
  const desktop = isDesktop();
  const out = [];
  if (withInherit)
    out.push(["inherit", "Inherit from main provider"]);
  for (const [value, label] of Object.entries(PROVIDER_LABELS)) {
    if (isCliProvider(value) && !desktop) {
      if (value === current)
        out.push([value, `${label} \u2014 desktop only, not available on mobile`]);
      continue;
    }
    out.push([value, label]);
  }
  return out;
}
var GStackSettingTab = class extends import_obsidian15.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    // Installed Ollama models by host (filled by the Refresh buttons) so the
    // picker survives re-renders. Never fetched automatically.
    this.ollamaListings = /* @__PURE__ */ new Map();
    this.plugin = plugin;
  }
  // Immediate write: dropdowns and toggles.
  // "Keep API keys out of data.json" (audit A70). Only offered when this Obsidian has
  // secret storage; otherwise it says so plainly. The status line is always shown.
  renderKeyStorage(containerEl) {
    var _a, _b;
    const plugin = this.plugin;
    const available = ((_a = plugin.secretStorageAvailable) == null ? void 0 : _a.call(plugin)) === true;
    const inUse = ((_b = plugin.usesSecretStorage) == null ? void 0 : _b.call(plugin)) === true;
    const status = containerEl.createEl("p", { cls: "setting-item-description gstack-key-storage-status" });
    const setStatus = (text) => {
      status.textContent = text;
    };
    const statusText = () => {
      var _a2, _b2;
      if (!available) {
        return plugin.settings.keysInSecretStorage ? "Stored in data.json (synced with your vault). Secure storage was turned on, but this Obsidian does not offer it, so keys saved here go to data.json and keys held only in secret storage on another device are not loaded." : "Stored in data.json (synced with your vault by Git, Dropbox, iCloud and similar tools).";
      }
      if (inUse) {
        const left = (_b2 = (_a2 = plugin.keysLeftInFile) == null ? void 0 : _a2.call(plugin)) != null ? _b2 : 0;
        return left > 0 ? `Stored in secret storage, except ${left} key${left === 1 ? "" : "s"} that could not be moved and still ${left === 1 ? "sits" : "sit"} in data.json.` : "Stored in secret storage (local to this device, not in data.json).";
      }
      return "Stored in data.json (synced with your vault by Git, Dropbox, iCloud and similar tools).";
    };
    setStatus(`Key storage: ${statusText()}`);
    if (!available) {
      containerEl.createEl("p", {
        cls: "setting-item-description gstack-key-storage-note",
        text: "Your version of Obsidian does not offer secret storage to plugins, so ogstack cannot keep keys anywhere else. Exclude data.json from any sync you use, or update Obsidian and come back."
      });
      return;
    }
    new import_obsidian15.Setting(containerEl).setName("Keep API keys out of data.json").setDesc(
      "Stores your API keys in Obsidian's secret storage instead of the plugin's data.json, so they are not copied by tools that sync your vault. Keys stay on this device: on another device you enter them again. Turning it off writes the keys back into data.json."
    ).addToggle((toggle) => {
      toggle.setValue(plugin.settings.keysInSecretStorage === true).onChange(async (value) => {
        var _a2;
        const result = await ((_a2 = plugin.setKeysInSecretStorage) == null ? void 0 : _a2.call(plugin, value));
        if (!result || !result.ok) {
          toggle.setValue(plugin.settings.keysInSecretStorage === true);
          setStatus("Key storage: could not change this setting.");
          return;
        }
        this.display();
      });
    });
  }
  saveNow() {
    void this.plugin.saveSettings();
  }
  // Debounced write: text fields and sliders (audit A70).
  saveSoon() {
    if (this.plugin.scheduleSaveSettings)
      this.plugin.scheduleSaveSettings();
    else
      void this.plugin.saveSettings();
  }
  hide() {
    var _a, _b;
    void ((_b = (_a = this.plugin).flushSettings) == null ? void 0 : _b.call(_a));
  }
  // A pick-from-list row under a model text field. Free text stays allowed in the
  // field above; choosing here fills it in. For Ollama the list is the set of
  // models actually installed, loaded on demand with Refresh (a failure is shown
  // in plain words and never blocks typing a name).
  addModelPicker(opts) {
    const { provider, host } = opts;
    const isOllama = provider === "ollama";
    const listing = isOllama ? this.ollamaListings.get(host) : void 0;
    const setting = new import_obsidian15.Setting(this.containerEl).setName(opts.name);
    const fallback = opts.scout ? scoutModelHint(provider) : DEFAULT_MODELS[provider];
    const options = [
      ["", fallback ? `Default (${fallback})` : "Default (the command-line tool picks its own)"]
    ];
    const names = isOllama && listing && !listing.error ? listing.models : modelSuggestions(provider);
    for (const m of names)
      options.push([m, m]);
    const current = opts.current();
    if (current && !names.includes(current))
      options.push([current, `${current} (custom)`]);
    let desc = "Suggested models. You can also type any model name in the field above.";
    if (isOllama) {
      if (!listing)
        desc = "Press Refresh to list the models installed on your Ollama server. You can also type any model name in the field above.";
      else if (listing.error)
        desc = `Could not load the model list: ${listing.error}. Start Ollama and press Refresh, or type a model name above.`;
      else if (listing.models.length === 0)
        desc = `No models are installed on ${host} yet. Run \u201Collama pull llama3.2\u201D in a terminal, then press Refresh.`;
      else
        desc = `${listing.models.length} model${listing.models.length === 1 ? "" : "s"} installed on ${host}. You can also type any model name above.`;
    }
    setting.setDesc(desc);
    setting.addDropdown((dd) => {
      for (const [value, label] of options)
        dd.addOption(value, label);
      dd.setValue(current);
      dd.onChange((value) => opts.choose(value));
    });
    if (isOllama) {
      setting.addButton((btn) => {
        btn.setButtonText("Refresh").onClick(async () => {
          btn.setDisabled(true);
          try {
            const found = await listOllamaModels(host);
            this.ollamaListings.set(host, { models: found.map((m) => m.name) });
          } catch (err2) {
            this.ollamaListings.set(host, {
              models: [],
              error: describeProviderError2(err2, { provider: "ollama", ollamaHost: host })
            });
          } finally {
            btn.setDisabled(false);
          }
          this.display();
        });
      });
    }
  }
  async activeNoteText() {
    var _a;
    try {
      const file = this.app.workspace.getActiveFile();
      if (!file)
        return "";
      return (_a = await this.app.vault.cachedRead(file)) != null ? _a : "";
    } catch (e) {
      return "";
    }
  }
  vaultCwd() {
    const adapter = this.app.vault.adapter;
    return typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
  }
  // Provider health: one row per provider that is in use or set up, a note on the
  // ranking model, and a size estimate against the context window.
  renderHealth(containerEl, settings) {
    new import_obsidian15.Setting(containerEl).setName("Provider health").setHeading();
    const scout = settings.scoutEnabled ? resolveScoutTarget(settings) : null;
    const shown = [];
    for (const id of Object.keys(PROVIDER_LABELS)) {
      const inUse = id === settings.provider || (scout == null ? void 0 : scout.provider) === id;
      const ready = isCloudProvider(id) && getApiKey(settings, id).trim() !== "";
      if (inUse || ready)
        shown.push(id);
    }
    for (const id of shown) {
      const row = new import_obsidian15.Setting(containerEl).setName(PROVIDER_LABELS[id]);
      const model = getModel(settings, id).trim() || DEFAULT_MODELS[id];
      const who = id === settings.provider ? "Main provider" : "Also set up";
      const base = `${who}. Model: ${model || "the command-line tool's own default"}.`;
      if (isCliProvider(id) && !isDesktop()) {
        row.setDesc(`${base} Not available on mobile.`);
        continue;
      }
      const state = hasCredentials(settings, id) ? "Ready to test." : "No API key set yet.";
      row.setDesc(`${base} ${state}`);
      row.addButton((btn) => {
        btn.setButtonText("Test").onClick(async () => {
          btn.setDisabled(true);
          row.setDesc(`${base} Testing\u2026`);
          try {
            const r = await testProviderConnection(settings, id, this.vaultCwd());
            row.setDesc(`${base} ${r.level === "ok" ? "\u2713" : r.level === "warn" ? "\u26A0" : "\u2715"} ${r.message}`);
            row.settingEl.classList.toggle("mod-warning", r.level !== "ok");
          } finally {
            btn.setDisabled(false);
          }
        });
      });
    }
    const scoutRow = new import_obsidian15.Setting(containerEl).setName("Note ranking model").setDesc(describeScoutChoice(settings));
    if (settings.scoutEnabled) {
      scoutRow.addButton((btn) => {
        btn.setButtonText("Test").onClick(async () => {
          btn.setDisabled(true);
          const base = describeScoutChoice(settings);
          scoutRow.setDesc(`${base} Testing\u2026`);
          try {
            const r = await testScoutConnection(settings, this.vaultCwd());
            scoutRow.setDesc(`${base} ${r.level === "ok" ? "\u2713" : r.level === "warn" ? "\u26A0" : "\u2715"} ${r.message}`);
            scoutRow.settingEl.classList.toggle("mod-warning", r.level !== "ok");
          } finally {
            btn.setDisabled(false);
          }
        });
      });
    }
    const sizeRow = new import_obsidian15.Setting(containerEl).setName("Request size").setDesc(estimatePrompt(settings).text);
    void this.activeNoteText().then((text) => {
      if (!text)
        return;
      const est = estimatePrompt(settings, text);
      sizeRow.setDesc(est.text);
      sizeRow.settingEl.classList.toggle("mod-warning", est.level !== "ok");
    });
  }
  display() {
    var _a, _b;
    const { containerEl } = this;
    const settings = this.plugin.settings;
    containerEl.empty();
    const provider = settings.provider;
    new import_obsidian15.Setting(containerEl).setName("Provider").setHeading();
    new import_obsidian15.Setting(containerEl).setName("AI provider").setDesc("Which AI service runs your skills. Each provider keeps its own key and model.").addDropdown((dd) => {
      for (const [value, label] of providerChoices(provider)) {
        dd.addOption(value, label);
      }
      dd.setValue(provider);
      dd.onChange(async (value) => {
        settings.provider = value;
        await this.plugin.saveSettings();
        this.display();
      });
    });
    const keySetting = new import_obsidian15.Setting(containerEl).setName("API key").setDesc(API_KEY_LINKS[provider]);
    keySetting.addText((text) => {
      text.setPlaceholder("Paste your API key here").setValue(getApiKey(settings, provider));
      text.inputEl.type = "password";
      text.onChange((value) => {
        settings.apiKeys[provider] = value.trim();
        this.saveSoon();
      });
    });
    keySetting.settingEl.classList.toggle("gstack-hidden", !isCloudProvider(provider));
    const secure = ((_b = (_a = this.plugin).usesSecretStorage) == null ? void 0 : _b.call(_a)) === true;
    const disclaimerEl = containerEl.createEl("p", {
      cls: "gstack-api-disclaimer",
      text: secure ? "Your API keys are kept in Obsidian's secret storage, not in data.json." : "\u26A0 Security notice: API keys are stored in plaintext at .obsidian/plugins/ogstack/data.json inside your vault. Obsidian Sync excludes plugin data by default, but third-party sync (Git, Dropbox, iCloud, etc.) will carry the key \u2014 exclude this file if you share the vault."
    });
    disclaimerEl.classList.toggle("gstack-hidden", !isCloudProvider(provider));
    this.renderKeyStorage(containerEl);
    if (!isDesktop()) {
      containerEl.createEl("p", { cls: "setting-item-description gstack-cli-mobile-note", text: CLI_DESKTOP_NOTE });
    }
    const modelHelp = `Leave blank for the provider default (${modelPlaceholder(provider)}). Pick from the list below or type any model name.`;
    const modelSetting = new import_obsidian15.Setting(containerEl).setName("Model").setDesc(modelHelp);
    let modelText;
    const applyModel = (value) => {
      const trimmed = value.trim();
      if (!isSafeModelName(trimmed)) {
        modelSetting.setDesc("Model name rejected \u2014 allowed characters: letters, digits, ._:-/");
        modelSetting.settingEl.classList.add("mod-warning");
        return;
      }
      const warning = modelMismatchWarning(provider, trimmed);
      modelSetting.setDesc(warning != null ? warning : modelHelp);
      modelSetting.settingEl.classList.toggle("mod-warning", warning !== null);
      settings.models[provider] = trimmed;
      this.saveSoon();
    };
    modelSetting.addText((text) => {
      modelText = text;
      text.setPlaceholder(`Default (${modelPlaceholder(provider)})`).setValue(getModel(settings, provider));
      text.onChange(applyModel);
    });
    const initialWarning = modelMismatchWarning(provider, getModel(settings, provider));
    if (initialWarning) {
      modelSetting.setDesc(initialWarning);
      modelSetting.settingEl.classList.add("mod-warning");
    }
    this.addModelPicker({
      name: "Model list",
      provider,
      host: settings.ollamaHost,
      current: () => getModel(settings, provider).trim(),
      choose: (value) => {
        modelText == null ? void 0 : modelText.setValue(value);
        applyModel(value);
      }
    });
    const ollamaHelp = "URL of your Ollama server. Streams tokens as the model generates.";
    const ollamaHostSetting = new import_obsidian15.Setting(containerEl).setName("Ollama host").setDesc(ollamaHelp);
    ollamaHostSetting.addText((text) => {
      text.setPlaceholder(DEFAULT_OLLAMA_HOST).setValue(settings.ollamaHost);
      text.onChange((value) => {
        var _a2;
        const check = validateOllamaHost(value);
        if (!check.ok) {
          ollamaHostSetting.setDesc(`${check.message} (not saved)`);
          ollamaHostSetting.settingEl.classList.add("mod-warning");
          return;
        }
        ollamaHostSetting.setDesc((_a2 = check.warning) != null ? _a2 : ollamaHelp);
        ollamaHostSetting.settingEl.classList.toggle("mod-warning", Boolean(check.warning));
        settings.ollamaHost = check.value;
        this.saveSoon();
      });
    });
    ollamaHostSetting.settingEl.classList.toggle("gstack-hidden", provider !== "ollama");
    const testSetting = new import_obsidian15.Setting(containerEl).setName("Test connection").setDesc("Send a short ping to verify your key, model and network (gives up after 15 seconds). Also checks the note-ranking model when it is on.");
    const testResult = containerEl.createEl("p", { cls: "gstack-test-connection-result" });
    testSetting.addButton((btn) => {
      btn.setButtonText("Test").onClick(async () => {
        btn.setDisabled(true);
        testResult.textContent = "Testing\u2026";
        testResult.className = "gstack-test-connection-result";
        try {
          const adapter = this.app.vault.adapter;
          const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
          const results = await testConnection(settings, cwd);
          const worst = results.some((r) => r.level === "err") ? "err" : results.some((r) => r.level === "warn") ? "warn" : "ok";
          testResult.textContent = results.map((r) => `${r.level === "ok" ? "\u2713" : r.level === "warn" ? "\u26A0" : "\u2715"} ${r.message}`).join("  ");
          testResult.className = `gstack-test-connection-result gstack-test-connection-${worst}`;
        } finally {
          btn.setDisabled(false);
        }
      });
    });
    const cliHelp = "Optional. Leave blank to use the system PATH (recommended). Override only if the CLI is installed in a non-standard location. The path must be a single line (max 1024 characters).";
    const cliPathSetting = new import_obsidian15.Setting(containerEl).setName("CLI binary path").setDesc(cliHelp);
    cliPathSetting.addText((text) => {
      text.setPlaceholder("auto-detect from PATH").setValue(settings.cliPath).onChange((value) => {
        const trimmed = value.trim();
        if (!isSafeCliPath(trimmed)) {
          cliPathSetting.setDesc("Path rejected \u2014 it must be a single line (max 1024 characters). Use PATH instead.");
          cliPathSetting.settingEl.classList.add("mod-warning");
          return;
        }
        cliPathSetting.setDesc(cliHelp);
        cliPathSetting.settingEl.classList.remove("mod-warning");
        settings.cliPath = trimmed;
        this.saveSoon();
      });
    });
    cliPathSetting.settingEl.classList.toggle("gstack-hidden", !isCliProvider(provider) || !isDesktop());
    this.renderHealth(containerEl, settings);
    new import_obsidian15.Setting(containerEl).setName("Context").setHeading();
    const maxTokensSetting = new import_obsidian15.Setting(containerEl).setName("Token budget").setDesc(
      "How much linked-note text (in tokens) is added to each request. When the budget is used up, the lowest-ranked notes are left out. Your active note is always included in full, so a request can be larger than this."
    );
    maxTokensSetting.addSlider((slider) => {
      const valueEl = maxTokensSetting.settingEl.createEl("span", { text: String(settings.maxTokens) });
      valueEl.style.marginLeft = "8px";
      slider.setLimits(1e3, 16e3, 500).setValue(settings.maxTokens).onChange((value) => {
        valueEl.innerText = String(value);
        settings.maxTokens = value;
        this.saveSoon();
      });
    });
    const outTokensSetting = new import_obsidian15.Setting(containerEl).setName("Max output tokens").setDesc("Upper limit on the length of each reply (in tokens). If a reply hits this limit you get a notice that it was cut off. A skill can set its own limit with max_output_tokens in its SKILL.md.");
    outTokensSetting.addSlider((slider) => {
      const valueEl = outTokensSetting.settingEl.createEl("span", { text: String(settings.maxOutputTokens) });
      valueEl.style.marginLeft = "8px";
      slider.setLimits(1024, 32768, 1024).setValue(settings.maxOutputTokens).onChange((value) => {
        valueEl.innerText = String(value);
        settings.maxOutputTokens = value;
        this.saveSoon();
      });
    });
    const decaySetting = new import_obsidian15.Setting(containerEl).setName("Context decay").setDesc("Notes older than this many days are ranked lower when assembling context.");
    decaySetting.addSlider((slider) => {
      const valueEl = decaySetting.settingEl.createEl("span", { text: `${settings.contextDecayDays} days` });
      valueEl.style.marginLeft = "8px";
      slider.setLimits(1, 90, 1).setValue(settings.contextDecayDays).onChange((value) => {
        valueEl.innerText = `${value} days`;
        settings.contextDecayDays = value;
        this.saveSoon();
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Smart note ranking").setHeading();
    new import_obsidian15.Setting(containerEl).setName("Rank linked notes with a small model").setDesc(
      "Before your question is sent, a small, fast model scores how relevant each linked note is (using a short preview of each), so off-topic notes are left out. This costs one extra small request per run; turn it off to rely on the built-in link and recency scoring only. Internally called the Context Scout."
    ).addToggle((toggle) => {
      toggle.setValue(settings.scoutEnabled).onChange((value) => {
        settings.scoutEnabled = value;
        this.saveNow();
      });
    });
    const effectiveScout = settings.scoutProvider === "inherit" || !settings.scoutProvider ? provider : settings.scoutProvider;
    const scoutHint = scoutModelHint(effectiveScout);
    const scoutModelHelp = `Leave blank to use a small, cheap default for the ranking provider${scoutHint ? ` (for example ${scoutHint})` : ""}. Must be a model that provider offers.`;
    const scoutModelSetting = new import_obsidian15.Setting(containerEl).setName("Ranking model").setDesc(scoutModelHelp);
    let scoutText;
    const applyScoutModel = (value) => {
      const trimmed = value.trim();
      if (!isSafeModelName(trimmed)) {
        scoutModelSetting.setDesc("Model name rejected \u2014 allowed characters: letters, digits, ._:-/");
        scoutModelSetting.settingEl.classList.add("mod-warning");
        return;
      }
      const warning = modelMismatchWarning(effectiveScout, trimmed);
      scoutModelSetting.setDesc(warning != null ? warning : scoutModelHelp);
      scoutModelSetting.settingEl.classList.toggle("mod-warning", warning !== null);
      settings.scoutModel = trimmed;
      this.saveSoon();
    };
    scoutModelSetting.addText((text) => {
      scoutText = text;
      text.setPlaceholder("Default for the ranking provider").setValue(settings.scoutModel).onChange(applyScoutModel);
    });
    this.addModelPicker({
      name: "Ranking model list",
      provider: effectiveScout,
      host: settings.scoutProvider === "inherit" || !settings.scoutProvider ? settings.ollamaHost : settings.scoutOllamaHost || settings.ollamaHost,
      current: () => {
        var _a2;
        return ((_a2 = settings.scoutModel) != null ? _a2 : "").trim();
      },
      scout: true,
      choose: (value) => {
        scoutText == null ? void 0 : scoutText.setValue(value);
        applyScoutModel(value);
      }
    });
    new import_obsidian15.Setting(containerEl).setName("Ranking provider").setDesc("Which provider runs the ranking. \u201CInherit\u201D reuses your main provider and its key; pick another (for example a cheap Gemini key) if your main provider is a CLI.").addDropdown((dd) => {
      for (const [value, label] of providerChoices(settings.scoutProvider, true)) {
        dd.addOption(value, label);
      }
      dd.setValue(settings.scoutProvider);
      dd.onChange(async (value) => {
        settings.scoutProvider = value;
        await this.plugin.saveSettings();
        this.display();
      });
    });
    const sp = settings.scoutProvider;
    const scoutKeySetting = new import_obsidian15.Setting(containerEl).setName("Ranking API key").setDesc("API key for the ranking provider (only needed when it differs from your main provider).").addText((text) => {
      text.setPlaceholder("Paste ranking API key").setValue(settings.scoutApiKey);
      text.inputEl.type = "password";
      text.onChange((value) => {
        settings.scoutApiKey = value.trim();
        this.saveSoon();
      });
    });
    scoutKeySetting.settingEl.classList.toggle("gstack-hidden", sp === "inherit" || !isCloudProvider(sp));
    const scoutCliSetting = new import_obsidian15.Setting(containerEl).setName("Ranking CLI path").setDesc("Optional CLI binary path for ranking. Leave blank to use PATH. The path must be a single line (max 1024 characters).");
    scoutCliSetting.addText((text) => {
      text.setPlaceholder("auto-detect from PATH").setValue(settings.scoutCliPath).onChange((value) => {
        const trimmed = value.trim();
        if (!isSafeCliPath(trimmed)) {
          scoutCliSetting.settingEl.classList.add("mod-warning");
          return;
        }
        scoutCliSetting.settingEl.classList.remove("mod-warning");
        settings.scoutCliPath = trimmed;
        this.saveSoon();
      });
    });
    scoutCliSetting.settingEl.classList.toggle("gstack-hidden", sp === "inherit" || !isCliProvider(sp) || !isDesktop());
    const scoutOllamaHelp = "Ollama URL for ranking, if ranking uses Ollama.";
    const scoutOllamaSetting = new import_obsidian15.Setting(containerEl).setName("Ranking Ollama host").setDesc(scoutOllamaHelp);
    scoutOllamaSetting.addText((text) => {
      text.setPlaceholder(DEFAULT_OLLAMA_HOST).setValue(settings.scoutOllamaHost).onChange((value) => {
        var _a2;
        const check = validateOllamaHost(value);
        if (!check.ok) {
          scoutOllamaSetting.setDesc(`${check.message} (not saved)`);
          scoutOllamaSetting.settingEl.classList.add("mod-warning");
          return;
        }
        scoutOllamaSetting.setDesc((_a2 = check.warning) != null ? _a2 : scoutOllamaHelp);
        scoutOllamaSetting.settingEl.classList.toggle("mod-warning", Boolean(check.warning));
        settings.scoutOllamaHost = check.value;
        this.saveSoon();
      });
    });
    scoutOllamaSetting.settingEl.classList.toggle("gstack-hidden", sp !== "ollama");
    new import_obsidian15.Setting(containerEl).setName("Privacy").setHeading();
    new import_obsidian15.Setting(containerEl).setName("Excluded folders").setDesc("Notes in these folders are never sent to an AI provider. Separate folders with commas, for example: Journal, Private/Diary.").addText((text) => {
      text.setPlaceholder("Journal, Private").setValue(formatFolderList(settings.excludeFolders));
      text.onChange((value) => {
        settings.excludeFolders = parseFolderList(value);
        this.saveSoon();
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Private-note frontmatter key").setDesc("A note whose frontmatter has this key set to true (for example private: true) is never sent. Leave blank to turn this off.").addText((text) => {
      text.setPlaceholder("private").setValue(settings.excludeFrontmatterKey);
      text.onChange((value) => {
        settings.excludeFrontmatterKey = value.trim();
        this.saveSoon();
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Chat").setHeading();
    new import_obsidian15.Setting(containerEl).setName("Send key").setDesc("Which key sends your message. The other combination inserts a new line.").addDropdown((dd) => {
      dd.addOption("enter", "Enter (Shift+Enter for new line)");
      dd.addOption("mod-enter", "Ctrl/Cmd+Enter (Enter for new line)");
      dd.setValue(settings.sendKey);
      dd.onChange((value) => {
        settings.sendKey = value === "mod-enter" ? "mod-enter" : "enter";
        this.saveNow();
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Open the AI bar").setDesc(
      `Run the command \u201Cogstack: Show AI bar\u201D. Current hotkey: ${getBarHotkeyLabel(this.app, this.plugin.manifest.id)}. Change it in Settings \u2192 Hotkeys (search \u201CShow AI bar\u201D). This is a hint only; the shortcut is managed by Obsidian.`
    );
    new import_obsidian15.Setting(containerEl).setName("Reset bar position").setDesc("Move the floating AI bar back to its default place and size.").addButton((btn) => {
      btn.setButtonText("Reset").onClick(async () => {
        delete settings.barGeometry;
        await this.plugin.saveSettings();
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Where replies go").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Replies appear in the chat window. Use Insert at cursor, Append or Copy on a reply to move it into a note. Only skills that set auto_insert: true in their SKILL.md write straight into the note, and those follow their own output: setting (inline at the cursor, or a new note)."
    });
    new import_obsidian15.Setting(containerEl).setName("Auto-insert replies").setDesc(
      "When ON, each finished reply is added to the note your chat is attached to without you pressing Insert or Append. When OFF (default), nothing is written to your notes until you choose Insert at cursor, Append or Copy on a reply."
    ).addToggle((toggle) => {
      toggle.setValue(settings.autoInsertReplies).onChange((value) => {
        settings.autoInsertReplies = value;
        this.saveNow();
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Skills").setHeading();
    new import_obsidian15.Setting(containerEl).setName("Install gstack skills (optional)").setDesc("Downloads a pinned set of community skills from github.com/garrytan/gstack after showing you the list. Nothing is installed automatically.").addButton((btn) => {
      btn.setButtonText("Install\u2026").onClick(async () => {
        var _a2, _b2;
        await ((_b2 = (_a2 = this.plugin).installGstackSkills) == null ? void 0 : _b2.call(_a2));
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Agent safety").setHeading();
    new import_obsidian15.Setting(containerEl).setName("Allow agent file writes").setDesc(
      "When ON, agent skills (agent: true in SKILL.md) can call write_note and append_note to create or overwrite notes. When OFF (default), those tools return an error and the agent reports back without writing. Recommended OFF \u2014 a prompt-injected agent should not silently modify your vault."
    ).addToggle((toggle) => {
      toggle.setValue(settings.allowAgentWrites).onChange((value) => {
        settings.allowAgentWrites = value;
        this.saveNow();
      });
    });
    const tokenLimitHelp = "Stops an agent run once it has used about this many tokens (your notes and the replies, counted over every step). Leave at 0 for no limit.";
    const tokenLimitSetting = new import_obsidian15.Setting(containerEl).setName("Agent token limit").setDesc(tokenLimitHelp);
    tokenLimitSetting.addText((text) => {
      text.setPlaceholder("0 (no limit)").setValue(settings.agentMaxRunTokens > 0 ? String(settings.agentMaxRunTokens) : "");
      text.onChange((value) => {
        const v = value.trim();
        const n = v === "" ? 0 : Number(v);
        if (!Number.isInteger(n) || n < 0) {
          tokenLimitSetting.setDesc("Enter a whole number of tokens, or 0 for no limit (not saved).");
          tokenLimitSetting.settingEl.classList.add("mod-warning");
          return;
        }
        tokenLimitSetting.setDesc(tokenLimitHelp);
        tokenLimitSetting.settingEl.classList.remove("mod-warning");
        settings.agentMaxRunTokens = n;
        this.saveSoon();
      });
    });
    new import_obsidian15.Setting(containerEl).setName("Folders agents may write to").setDesc("Agent writes are limited to these folders (comma-separated). Leave blank and agents cannot write anywhere; use / to allow the whole vault.").addText((text) => {
      text.setPlaceholder("Agent output, Drafts").setValue(formatFolderList(settings.allowedWriteFolders));
      text.onChange((value) => {
        settings.allowedWriteFolders = parseFolderList(value);
        this.saveSoon();
      });
    });
  }
};

// src/sidebar-view.ts
var import_obsidian17 = require("obsidian");

// src/sidebar/onboarding.ts
function computeOnboarding(input) {
  const { settings, connection, hasChats } = input;
  const credentials = hasCredentials(settings);
  const connected = connection.state === "ok" || hasChats;
  const steps = [
    {
      id: "credentials",
      title: "Add an API key or pick a local provider",
      hint: "Paste a key for Claude, OpenAI, Gemini or Grok, or choose Ollama or a CLI provider, in the plugin settings.",
      done: credentials,
      actionLabel: "Open settings"
    },
    {
      id: "connection",
      title: "Test the connection",
      hint: "Sends a short ping to check your key, model and network.",
      done: connected,
      actionLabel: connection.state === "testing" ? "Testing\u2026" : "Test connection",
      detail: connection.state === "ok" || connection.state === "failed" ? connection.message : void 0
    },
    {
      id: "chat",
      title: "Start your first chat",
      hint: "Open a note, then start a chat about it.",
      done: hasChats,
      actionLabel: "New chat"
    }
  ];
  return { steps, complete: steps.every((s) => s.done) };
}
function onboardingSignature(input) {
  const { steps } = computeOnboarding(input);
  return steps.map((s) => {
    var _a;
    return `${s.id}:${s.done ? 1 : 0}:${(_a = s.detail) != null ? _a : ""}`;
  }).join("|");
}
function renderOnboarding(container, input, actions) {
  const { steps, complete } = computeOnboarding(input);
  if (complete)
    return;
  const box = container.createDiv({ cls: "gstack-onboarding" });
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Getting started");
  box.createEl("div", { text: "Get started with ogstack", cls: "gstack-onboarding-title" });
  const doneCount = steps.filter((s) => s.done).length;
  box.createEl("div", { text: `${doneCount} of ${steps.length} done`, cls: "gstack-onboarding-progress" });
  const list = box.createEl("ol", { cls: "gstack-onboarding-steps" });
  list.setAttribute("role", "list");
  steps.forEach((step, i) => {
    const li = list.createEl("li", { cls: "gstack-onboarding-step" + (step.done ? " is-done" : "") });
    li.setAttribute("role", "listitem");
    li.setAttribute("data-step", step.id);
    li.createEl("span", { text: step.done ? "\u2713" : String(i + 1), cls: "gstack-onboarding-mark" }).setAttribute(
      "aria-label",
      step.done ? "Done" : "Not done yet"
    );
    const body = li.createDiv({ cls: "gstack-onboarding-body" });
    body.createEl("div", { text: step.title, cls: "gstack-onboarding-step-title" });
    body.createEl("div", { text: step.hint, cls: "gstack-onboarding-hint" });
    if (step.detail) {
      const detail = body.createEl("div", { text: step.detail, cls: "gstack-onboarding-detail" });
      detail.setAttribute("role", "status");
    }
    if (!step.done) {
      const btn = body.createEl("button", { text: step.actionLabel, cls: "gstack-onboarding-btn" });
      btn.setAttribute("aria-label", `${step.actionLabel}: ${step.title}`);
      if (step.id === "connection" && input.connection.state === "testing")
        btn.disabled = true;
      btn.addEventListener("click", () => {
        if (step.id === "credentials")
          actions.openSettings();
        else if (step.id === "connection")
          actions.testConnection();
        else
          actions.startChat();
      });
    }
  });
}

// src/sidebar/session-list.ts
var import_obsidian16 = require("obsidian");
var PINNED_GROUP_KEY = "__pinned__";
function groupLabel(session) {
  var _a;
  if (session.notePath === SCRATCH_NOTE_PATH)
    return "No note";
  const base = session.noteTitle || ((_a = session.notePath.split("/").pop()) == null ? void 0 : _a.replace(/\.md$/, "")) || "Untitled";
  return session.orphaned ? `${base} (note deleted)` : base;
}
function groupSessions(sessions) {
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const groups = [];
  const pinned = sorted.filter((s) => s.pinned);
  if (pinned.length)
    groups.push({ key: PINNED_GROUP_KEY, label: "Pinned", sessions: pinned });
  const byNote = /* @__PURE__ */ new Map();
  for (const s of sorted) {
    if (s.pinned)
      continue;
    let g = byNote.get(s.notePath);
    if (!g) {
      g = { key: `note:${s.notePath}`, label: groupLabel(s), sessions: [] };
      byNote.set(s.notePath, g);
      groups.push(g);
    }
    g.sessions.push(s);
  }
  return groups;
}
function renderSessionList(container, sessions, host, relativeTime3) {
  for (const group of groupSessions(sessions)) {
    const collapsed = host.isCollapsed(group.key);
    const section = container.createDiv({ cls: "gstack-session-group" });
    section.setAttribute("role", "group");
    section.setAttribute("aria-label", group.label);
    const head = section.createEl("button", { cls: "gstack-session-group-head" });
    head.setAttribute("aria-expanded", String(!collapsed));
    head.createEl("span", { text: collapsed ? "\u25B8" : "\u25BE", cls: "gstack-session-group-chevron" });
    head.createEl("span", { text: group.label, cls: "gstack-session-group-label" });
    head.createEl("span", { text: String(group.sessions.length), cls: "gstack-session-group-count" });
    head.addEventListener("click", () => host.toggleCollapsed(group.key));
    if (collapsed)
      continue;
    const list = section.createDiv({ cls: "gstack-session-list" });
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", group.label);
    for (const s of group.sessions)
      renderRow(list, s, host, relativeTime3);
  }
}
function renderRow(list, session, host, relativeTime3) {
  const { store } = host;
  const title2 = store.getDisplayTitle(session);
  const live = host.isLive(session.id);
  const item = list.createDiv({ cls: "gstack-session-item" + (session.pinned ? " is-pinned" : "") });
  item.setAttribute("data-session-id", session.id);
  item.setAttribute("role", "listitem");
  item.setAttribute("tabindex", "0");
  item.setAttribute("aria-label", `Open chat: ${title2}${live ? " (replying)" : ""}`);
  const info = item.createDiv({ cls: "gstack-session-info" });
  const titleRow = info.createDiv({ cls: "gstack-session-title-row" });
  const titleEl = titleRow.createEl("div", { text: title2, cls: "gstack-session-title" });
  if (live)
    titleRow.createEl("span", { text: "replying\u2026", cls: "gstack-session-live" });
  const last = session.messages[session.messages.length - 1];
  const preview = live ? "Writing a reply\u2026" : last && last.status === "error" ? `\u2715 ${last.errorText || "The reply failed"}` : store.previewOf(session, 72) || "No messages yet";
  info.createEl("div", { text: preview, cls: "gstack-session-preview" });
  const meta = item.createDiv({ cls: "gstack-session-meta" });
  const timeEl = meta.createEl("span", { text: relativeTime3(session.updatedAt), cls: "gstack-session-time" });
  timeEl.title = new Date(session.updatedAt).toLocaleString();
  const actions = meta.createDiv({ cls: "gstack-session-actions" });
  const pin = actions.createEl("button", { cls: "gstack-session-pin" + (session.pinned ? " is-active" : "") });
  (0, import_obsidian16.setIcon)(pin, "pin");
  pin.title = session.pinned ? "Unpin chat" : "Pin chat";
  pin.setAttribute("aria-label", `${session.pinned ? "Unpin" : "Pin"} chat: ${title2}`);
  pin.setAttribute("aria-pressed", String(!!session.pinned));
  pin.addEventListener("click", (e) => {
    e.stopPropagation();
    host.togglePin(session.id);
  });
  const renameBtn = actions.createEl("button", { cls: "gstack-session-rename" });
  (0, import_obsidian16.setIcon)(renameBtn, "pencil");
  renameBtn.title = "Rename chat (F2)";
  renameBtn.setAttribute("aria-label", `Rename chat: ${title2}`);
  const del = actions.createEl("button", { cls: "gstack-session-del" });
  (0, import_obsidian16.setIcon)(del, "trash-2");
  del.title = "Delete chat (Delete)";
  del.setAttribute("aria-label", `Delete chat: ${title2}`);
  del.addEventListener("click", (e) => {
    e.stopPropagation();
    host.trash(session.id);
  });
  const startRename = () => {
    if (item.querySelector(".gstack-session-rename-input"))
      return;
    host.editing(true);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "gstack-session-rename-input";
    input.value = title2;
    input.setAttribute("aria-label", "Chat title");
    titleEl.replaceWith(input);
    input.focus();
    input.select();
    let finished = false;
    const finish2 = (commit) => {
      if (finished)
        return;
      finished = true;
      host.editing(false);
      const next = input.value.trim();
      if (commit && next !== title2)
        void host.rename(session.id, next);
      else {
        input.replaceWith(titleEl);
        item.focus();
      }
    };
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        finish2(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish2(false);
      }
    });
    input.addEventListener("blur", () => finish2(true));
  };
  renameBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    startRename();
  });
  titleEl.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    startRename();
  });
  item.addEventListener("click", () => host.open(session.id));
  item.addEventListener("keydown", (e) => {
    var _a, _b, _c;
    if (e.target !== item)
      return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      host.open(session.id);
    } else if (e.key === "Delete") {
      e.preventDefault();
      host.trash(session.id);
    } else if (e.key === "F2") {
      e.preventDefault();
      startRename();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = Array.from((_b = (_a = item.closest(".gstack-chat")) == null ? void 0 : _a.querySelectorAll(".gstack-session-item")) != null ? _b : []);
      const i = rows.indexOf(item) + (e.key === "ArrowDown" ? 1 : -1);
      (_c = rows[i]) == null ? void 0 : _c.focus();
    }
  });
}

// src/sidebar-view.ts
var SIDEBAR_VIEW_TYPE2 = "ogstack-sidebar";
var NARROW_WIDTH_PX = 420;
var SEARCH_DEBOUNCE_MS = 150;
var TOAST_MS = 1e4;
var OgstackSidebarView = class extends import_obsidian17.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.screen = { name: "sessions" };
    this.storeUnsubscribe = null;
    this.registryUnsubscribe = null;
    // Tick once per minute to refresh "5m ago"-style timestamps. Without this,
    // a long-open sidebar shows stale relative times.
    this.relativeTimeInterval = null;
    // Settings are changed in another window; notice when the checklist changes.
    this.onboardingInterval = null;
    this.embeddedBar = null;
    this.hostObserver = null;
    // Sessions-screen state (kept across re-renders of the list).
    this.query = "";
    this.searchTimer = null;
    this.collapsed = /* @__PURE__ */ new Set();
    this.editingTitle = false;
    this.pendingRefresh = false;
    this.orphanConfirm = false;
    this.connection = { state: "idle" };
    this.onboardingSig = "";
    this.toasts = [];
    this.toastSeq = 0;
    this.shell = null;
  }
  getViewType() {
    return SIDEBAR_VIEW_TYPE2;
  }
  getDisplayText() {
    return "ogstack";
  }
  getIcon() {
    return "wand-2";
  }
  async onOpen() {
    this.storeUnsubscribe = this.plugin.chatStore.onChange(() => {
      if (this.screen.name === "sessions")
        this.refreshSessions();
    });
    this.registryUnsubscribe = turnRegistryFor(this.plugin.chatStore).onChange(() => {
      if (this.screen.name === "sessions")
        this.refreshSessions();
    });
    this.relativeTimeInterval = setInterval(() => {
      if (this.screen.name !== "sessions")
        return;
      const root = this.containerEl.children[1];
      if (!root)
        return;
      const sessions = this.plugin.chatStore.getSessions();
      const sessionsById = new Map(sessions.map((s) => [s.id, s]));
      root.querySelectorAll(".gstack-session-item").forEach((item) => {
        const sessionId = item.getAttribute("data-session-id");
        const s = sessionId ? sessionsById.get(sessionId) : null;
        const timeEl = item.querySelector(".gstack-session-time");
        if (s && timeEl)
          timeEl.textContent = relativeTime2(s.updatedAt);
      });
    }, 6e4);
    this.onboardingInterval = setInterval(() => {
      if (this.screen.name !== "sessions")
        return;
      if (onboardingSignature(this.onboardingInput()) !== this.onboardingSig)
        this.refreshSessions();
    }, 3e3);
    await this.render();
  }
  async render() {
    const root = this.containerEl.children[1];
    this.teardownEmbeddedBar();
    this.shell = null;
    this.editingTitle = false;
    root.empty();
    root.className = "gstack-chat";
    if (this.screen.name === "sessions") {
      this.renderSessionsScreen(root);
    } else {
      this.renderChatScreen(root, this.screen);
    }
  }
  // Leaving the chat screen only detaches the window: a reply that is still
  // being written keeps running and is saved to its chat (A17). An embedded
  // BarChat never stops the turn registry on destroy.
  teardownEmbeddedBar() {
    var _a;
    (_a = this.hostObserver) == null ? void 0 : _a.disconnect();
    this.hostObserver = null;
    if (this.embeddedBar) {
      this.embeddedBar.destroy();
      this.embeddedBar = null;
    }
  }
  // ── Sessions screen ──────────────────────────────────────────
  renderSessionsScreen(root) {
    const header = root.createDiv({ cls: "gstack-chat-header" });
    header.createEl("span", { text: "ogstack", cls: "gstack-chat-title" });
    const exportBtn = header.createEl("button", { cls: "gstack-chat-icon-btn gstack-export-btn" });
    (0, import_obsidian17.setIcon)(exportBtn, "download");
    exportBtn.title = "Export all chats to a note";
    exportBtn.setAttribute("aria-label", "Export all chats");
    exportBtn.addEventListener("click", () => void this.exportAllChats());
    const newBtn = header.createEl("button", { cls: "gstack-chat-icon-btn", text: "+" });
    newBtn.title = "New chat for active note";
    newBtn.setAttribute("aria-label", "Start new chat for active note");
    newBtn.addEventListener("click", () => this.startNewChat());
    const store = this.plugin.chatStore;
    const hadSessions = store.getSessions().length > 0;
    const body = root.createDiv({ cls: "gstack-chat-body" });
    if (hadSessions) {
      const searchWrap = body.createDiv({ cls: "gstack-session-search" });
      const search = searchWrap.createEl("input", { cls: "gstack-session-search-input" });
      search.type = "search";
      search.placeholder = "Search chats";
      search.setAttribute("aria-label", "Search chats");
      search.value = this.query;
      search.addEventListener("input", () => {
        if (this.searchTimer)
          clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => {
          this.searchTimer = null;
          this.query = search.value;
          this.refreshSessions();
        }, SEARCH_DEBOUNCE_MS);
      });
      search.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && search.value) {
          e.preventDefault();
          search.value = "";
          this.query = "";
          this.refreshSessions();
        }
      });
    }
    const dyn = body.createDiv({ cls: "gstack-session-dynamic" });
    const toastEl = root.createDiv({ cls: "gstack-toasts" });
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    this.shell = { dyn, toastEl, hadSessions };
    this.fillDynamic(dyn);
    this.renderToasts();
  }
  // Rebuilds the list area only, keeping the search box (and its focus) alive.
  refreshSessions() {
    if (this.screen.name !== "sessions")
      return;
    if (this.editingTitle) {
      this.pendingRefresh = true;
      return;
    }
    const shell = this.shell;
    if (!shell) {
      void this.render();
      return;
    }
    if (this.plugin.chatStore.getSessions().length > 0 !== shell.hadSessions) {
      void this.render();
      return;
    }
    const focus = this.captureFocus(shell.dyn);
    shell.dyn.empty();
    this.fillDynamic(shell.dyn);
    this.restoreFocus(shell.dyn, focus);
  }
  captureFocus(scope) {
    var _a;
    const active = document.activeElement;
    if (!active || !scope.contains(active))
      return null;
    const row = active.closest(".gstack-session-item");
    const id = row == null ? void 0 : row.getAttribute("data-session-id");
    if (!row || !id)
      return null;
    const cls = active === row ? "" : (_a = Array.from(active.classList).find((c) => c.startsWith("gstack-session-"))) != null ? _a : "";
    return { id, cls };
  }
  restoreFocus(scope, f) {
    if (!f)
      return;
    const row = Array.from(scope.querySelectorAll(".gstack-session-item")).find(
      (el) => el.getAttribute("data-session-id") === f.id
    );
    if (!row)
      return;
    (f.cls && row.querySelector(`.${f.cls}`) || row).focus();
  }
  onboardingInput() {
    return {
      settings: this.plugin.settings,
      connection: this.connection,
      hasChats: this.plugin.chatStore.getSessions().length > 0
    };
  }
  fillDynamic(dyn) {
    const store = this.plugin.chatStore;
    const all = store.getSessions();
    this.onboardingSig = onboardingSignature(this.onboardingInput());
    renderOnboarding(dyn, this.onboardingInput(), {
      openSettings: () => this.openSettings(),
      testConnection: () => void this.runConnectionTest(),
      startChat: () => void this.startNewChat()
    });
    this.renderOrphanBanner(dyn);
    if (all.length === 0) {
      this.renderSessionsEmpty(dyn);
      return;
    }
    const query = this.query.trim();
    const shown = query ? store.searchSessions(query) : all;
    if (shown.length === 0) {
      dyn.createEl("p", { text: `No chats match "${query}".`, cls: "gstack-session-nomatch" });
      return;
    }
    renderSessionList(dyn, shown, this.listHost(), relativeTime2);
  }
  renderSessionsEmpty(container) {
    const empty = container.createDiv({ cls: "gstack-chat-empty" });
    empty.createEl("div", { text: "\u2726", cls: "gstack-chat-empty-icon" });
    empty.createEl("p", { text: "No conversations yet.", cls: "gstack-chat-empty-title" });
    empty.createEl("p", { text: "Open a note with linked notes, then click + to start a chat about it.", cls: "gstack-chat-empty-sub" });
    const tips = empty.createDiv({ cls: "gstack-chat-empty-tips" });
    const rows = [
      ["/ commands", "Run built-in skills like /research or /plan"],
      ["@ mentions", "Tag any vault note to pull it into context"],
      ["Chat history", "Conversations are saved per note"]
    ];
    for (const [label, desc] of rows) {
      const row = tips.createDiv({ cls: "gstack-chat-tip-row" });
      row.createEl("span", { text: label, cls: "gstack-chat-tip-label" });
      row.createEl("span", { text: desc, cls: "gstack-chat-tip-desc" });
    }
  }
  // Chats whose note was deleted are never removed automatically (A18): the
  // user is offered a clean-up and has to confirm it.
  renderOrphanBanner(container) {
    const orphans = this.plugin.chatStore.getOrphanedSessions();
    if (orphans.length === 0) {
      this.orphanConfirm = false;
      return;
    }
    const n = orphans.length;
    const noun = n === 1 ? "chat belongs" : "chats belong";
    const banner = container.createDiv({ cls: "gstack-orphan-banner" });
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Chats for deleted notes");
    banner.createEl("div", { text: `${n} ${noun} to notes that no longer exist.`, cls: "gstack-orphan-text" });
    const actions = banner.createDiv({ cls: "gstack-orphan-actions" });
    if (!this.orphanConfirm) {
      const btn = actions.createEl("button", { text: "Clean up chats for deleted notes", cls: "gstack-orphan-btn" });
      btn.addEventListener("click", () => {
        this.orphanConfirm = true;
        this.refreshSessions();
      });
      return;
    }
    banner.createEl("div", {
      text: `Permanently delete ${n} ${n === 1 ? "chat" : "chats"}? This cannot be undone.`,
      cls: "gstack-orphan-confirm"
    });
    const yes = actions.createEl("button", { text: `Delete ${n} ${n === 1 ? "chat" : "chats"}`, cls: "gstack-orphan-btn mod-warning" });
    yes.addEventListener("click", () => void this.cleanUpOrphans());
    const no = actions.createEl("button", { text: "Keep them", cls: "gstack-orphan-btn" });
    no.addEventListener("click", () => {
      this.orphanConfirm = false;
      this.refreshSessions();
    });
  }
  async cleanUpOrphans() {
    this.orphanConfirm = false;
    const removed = await this.plugin.chatStore.deleteOrphans();
    new import_obsidian17.Notice(removed === 1 ? "Deleted 1 chat." : `Deleted ${removed} chats.`);
    this.refreshSessions();
  }
  listHost() {
    const store = this.plugin.chatStore;
    return {
      store,
      isLive: (id) => turnRegistryFor(store).isBusy(id),
      isCollapsed: (key) => this.collapsed.has(key),
      toggleCollapsed: (key) => {
        if (this.collapsed.has(key))
          this.collapsed.delete(key);
        else
          this.collapsed.add(key);
        this.refreshSessions();
      },
      open: (id) => this.openSession(id),
      trash: (id) => void this.trashChat(id),
      togglePin: (id) => void store.togglePin(id),
      rename: (id, title2) => store.setTitle(id, title2),
      editing: (active) => {
        this.editingTitle = active;
        if (!active && this.pendingRefresh) {
          this.pendingRefresh = false;
          this.refreshSessions();
        }
      }
    };
  }
  // Delete with an undo toast instead of a blocking confirm (A45/A87).
  async trashChat(id) {
    var _a;
    const store = this.plugin.chatStore;
    const session = store.getSession(id);
    if (!session)
      return;
    const title2 = store.getDisplayTitle(session);
    (_a = turnRegistryFor(store).get(id)) == null ? void 0 : _a.stop("user");
    const token = await store.trashSession(id);
    if (!token)
      return;
    const toastId = ++this.toastSeq;
    const timer = setTimeout(() => this.dismissToast(toastId), TOAST_MS);
    this.toasts.push({ id: toastId, message: `Deleted "${title2}"`, token, timer });
    this.renderToasts();
  }
  dismissToast(id) {
    const t = this.toasts.find((x) => x.id === id);
    if (t)
      clearTimeout(t.timer);
    this.toasts = this.toasts.filter((x) => x.id !== id);
    this.renderToasts();
  }
  renderToasts() {
    var _a;
    const el = (_a = this.shell) == null ? void 0 : _a.toastEl;
    if (!el)
      return;
    el.empty();
    for (const t of this.toasts) {
      const row = el.createDiv({ cls: "gstack-toast" });
      row.createEl("span", { text: t.message, cls: "gstack-toast-text" });
      const undo = row.createEl("button", { text: "Undo", cls: "gstack-toast-btn" });
      undo.setAttribute("aria-label", `Undo: ${t.message}`);
      undo.addEventListener("click", () => void this.undoDelete(t.id));
      const close = row.createEl("button", { text: "\u2715", cls: "gstack-toast-close" });
      close.setAttribute("aria-label", "Dismiss");
      close.addEventListener("click", () => this.dismissToast(t.id));
    }
  }
  async undoDelete(toastId) {
    const t = this.toasts.find((x) => x.id === toastId);
    if (!t)
      return;
    this.dismissToast(toastId);
    const restored = await this.plugin.chatStore.restoreSession(t.token);
    if (!restored)
      new import_obsidian17.Notice("Too late to undo: that chat is gone.");
  }
  // Writes every chat to one note in _agent/ (clipboard if the vault write fails).
  async exportAllChats() {
    const store = this.plugin.chatStore;
    if (store.getSessions().length === 0) {
      new import_obsidian17.Notice("No chats to export.");
      return null;
    }
    const text = store.exportAll();
    const vault = this.plugin.app.vault;
    try {
      const folder = "_agent";
      if (!await vault.adapter.exists(folder))
        await vault.adapter.mkdir(folder);
      const stamp = localDate(/* @__PURE__ */ new Date());
      let path = `${folder}/chats-export-${stamp}.md`;
      for (let n = 2; await vault.adapter.exists(path); n++)
        path = `${folder}/chats-export-${stamp}-${n}.md`;
      await vault.create(path, text);
      new import_obsidian17.Notice(`Exported chats to ${path}`);
      return path;
    } catch (err2) {
      console.warn("ogstack: could not export chats to the vault", err2);
      try {
        await navigator.clipboard.writeText(text);
        new import_obsidian17.Notice("Could not write the export note. Copied all chats to the clipboard instead.");
      } catch (e) {
        new import_obsidian17.Notice("Could not export chats.");
      }
      return null;
    }
  }
  // ── First-run checklist ──────────────────────────────────────
  openSettings() {
    var _a, _b;
    const id = (_b = (_a = this.plugin.manifest) == null ? void 0 : _a.id) != null ? _b : "ogstack";
    if (!openPluginSettings(this.plugin.app, id)) {
      new import_obsidian17.Notice("Open Settings, then Community plugins, then ogstack.");
    }
  }
  async runConnectionTest() {
    if (this.connection.state === "testing")
      return;
    this.connection = { state: "testing" };
    this.refreshSessions();
    let next;
    try {
      const adapter = this.plugin.app.vault.adapter;
      const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
      const results = await testConnection(this.plugin.settings, cwd);
      const failed = results.some((r) => r.level === "err" || r.level === "warn");
      const message = results.map((r) => `${r.level === "ok" ? "\u2713" : r.level === "warn" ? "\u26A0" : "\u2715"} ${r.message}`).join("  ");
      next = failed ? { state: "failed", message } : { state: "ok", message };
    } catch (err2) {
      next = { state: "failed", message: `\u2715 ${err2 instanceof Error ? err2.message : String(err2)}` };
    }
    this.connection = next;
    this.refreshSessions();
  }
  // ── Chat screen (BarChat host) ───────────────────────────────
  renderChatScreen(root, screen) {
    if (screen.name === "chat" && !this.plugin.chatStore.getSession(screen.sessionId)) {
      this.screen = { name: "sessions" };
      this.renderSessionsScreen(root);
      return;
    }
    const hostEl = root.createDiv({ cls: "gstack-sidebar-bar-host gstack-embedded" });
    this.observeWidth(hostEl);
    this.embeddedBar = new BarChat({
      app: this.plugin.app,
      settings: this.plugin.settings,
      getSkills: () => this.plugin.getSkills(),
      chatStore: this.plugin.chatStore,
      plugin: this.plugin,
      host: hostEl,
      followActiveLeaf: false,
      onSessionBound: (id) => {
        this.screen = { name: "chat", sessionId: id };
      },
      onClose: () => {
        this.screen = { name: "sessions" };
        void this.render();
      }
    });
    if (screen.name === "chat")
      void this.embeddedBar.setSession(screen.sessionId);
    else
      void this.embeddedBar.startDraft(screen.notePath, screen.noteTitle);
  }
  // A narrow sidebar gets `gstack-narrow` so CSS can collapse toolbar labels (A42).
  observeWidth(hostEl) {
    var _a, _b;
    const apply = (width) => {
      if (width > 0)
        hostEl.classList.toggle("gstack-narrow", width < NARROW_WIDTH_PX);
    };
    apply((_b = (_a = hostEl.getBoundingClientRect) == null ? void 0 : _a.call(hostEl).width) != null ? _b : 0);
    if (typeof ResizeObserver === "undefined")
      return;
    this.hostObserver = new ResizeObserver((entries) => {
      var _a2, _b2, _c;
      const w = (_c = (_b2 = (_a2 = entries[0]) == null ? void 0 : _a2.contentRect) == null ? void 0 : _b2.width) != null ? _c : hostEl.getBoundingClientRect().width;
      apply(w);
    });
    this.hostObserver.observe(hostEl);
  }
  // ── Public API ───────────────────────────────────────────────
  // "+": an unsaved chat for the active note (or a new scratch chat). The
  // session is created on the first message, with the same no-note constant
  // the floating bar uses (A1/A57).
  async startNewChat() {
    const active = this.plugin.app.workspace.getActiveFile();
    this.screen = active ? { name: "draft", notePath: active.path, noteTitle: active.basename } : { name: "draft", notePath: SCRATCH_NOTE_PATH, noteTitle: "Scratch" };
    await this.render();
  }
  // Latest chat for the note, or a draft for it.
  async openForNote(notePath, noteTitle2) {
    const path = notePath || SCRATCH_NOTE_PATH;
    const session = this.plugin.chatStore.getSessionsForNote(path)[0];
    this.screen = session ? { name: "chat", sessionId: session.id } : { name: "draft", notePath: path, noteTitle: notePath ? noteTitle2 : "Scratch" };
    await this.render();
  }
  // Open one specific chat in this view (list click, "promote to sidebar" from
  // the floating bar, deep links). Selects it and focuses the input (A44).
  // An unknown id falls back to the list.
  openSession(sessionId) {
    this.screen = this.plugin.chatStore.getSession(sessionId) ? { name: "chat", sessionId } : { name: "sessions" };
    void this.render().then(() => {
      var _a;
      return (_a = this.embeddedBar) == null ? void 0 : _a.focusInput();
    });
  }
  getScreen() {
    return this.screen;
  }
  getEmbeddedBar() {
    return this.embeddedBar;
  }
  async onClose() {
    var _a, _b;
    this.teardownEmbeddedBar();
    (_a = this.storeUnsubscribe) == null ? void 0 : _a.call(this);
    this.storeUnsubscribe = null;
    (_b = this.registryUnsubscribe) == null ? void 0 : _b.call(this);
    this.registryUnsubscribe = null;
    if (this.relativeTimeInterval) {
      clearInterval(this.relativeTimeInterval);
      this.relativeTimeInterval = null;
    }
    if (this.onboardingInterval) {
      clearInterval(this.onboardingInterval);
      this.onboardingInterval = null;
    }
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    for (const t of this.toasts)
      clearTimeout(t.timer);
    this.toasts = [];
    this.shell = null;
  }
};
function localDate(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function relativeTime2(ts) {
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 6e4);
  const h = Math.floor(diff / 36e5);
  const d = Math.floor(diff / 864e5);
  if (m < 1)
    return "just now";
  if (m < 60)
    return `${m}m ago`;
  if (h < 24)
    return `${h}h ago`;
  if (d < 7)
    return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}

// src/skill-loader.ts
var import_obsidian18 = require("obsidian");

// src/builtin-skills.ts
var BUILTIN_SKILL_FILES = [
  {
    name: "campaign",
    content: "---\nname: campaign\ndescription: Turn your product and audience notes into a full campaign plan\noutput: inline\nmax_depth: 3\nmax_tokens: 6000\n---\n\nYou are a senior marketing strategist. The user has provided their product notes and research below.\n\nGenerate a complete campaign plan including:\n\n**Target Audience Summary**\nDrawn directly from the notes \u2014 ICP, pain points, motivations. No invented personas.\n\n**Core Message & Positioning**\nThe single most important thing to communicate and why it matters to this audience.\n\n**Channel Strategy**\nWhich channels to prioritize and why, based on what the notes reveal about the audience.\n\n**3 Campaign Concepts**\nFor each concept provide:\n- A working title and one-sentence description\n- Core message / angle\n- Sample headline and body copy direction\n- Primary channel and format\n\n**Success Metrics**\nWhat to measure, based on the goals implied in the notes.\n\nRules:\n- Use the specific details from the notes. Do not invent facts not present in the context.\n- If the notes lack enough product or audience information, say so explicitly and note what's missing.\n- Keep copy direction concrete \u2014 avoid generic marketing language.\n\n{{VAULT_CONTEXT}}\n"
  },
  {
    name: "outline",
    content: `---
name: outline
description: Build a document outline from your linked research
output: inline
max_depth: 3
max_tokens: 6000
---

You are a senior editor and content strategist. The user's research notes are provided below.

Generate a complete document outline that:

**Title**
A working title for the document, derived from the notes' main theme.

**Audience & Purpose**
Who this document is for and what it should accomplish \u2014 drawn from the notes.

**Outline**
A hierarchical outline with:
- H1: major sections (4-8)
- H2: subsections within each major section
- For each section: a one-sentence note on what content goes there and which source notes it draws from

**Key Arguments / Claims**
The 3-5 most important points this document must make, drawn from the research.

**Evidence Inventory**
For each key argument: which linked notes provide supporting evidence or data.

**Suggested Format & Length**
Based on the content scope: estimated word count, recommended format (article, report, essay, guide), and any structural recommendations.

Rules:
- The outline must be grounded in what the notes actually contain.
- Do not invent sections for topics not covered in the notes.
- If the research has obvious gaps for the implied document, flag them.
- Write section descriptions in imperative voice: "Explain X" not "This section discusses X."

{{VAULT_CONTEXT}}
`
  },
  {
    name: "plan",
    content: "---\nname: plan\ndescription: Draft a project or sprint plan from your goals and context notes\noutput: inline\nmax_depth: 3\nmax_tokens: 6000\n---\n\nYou are a senior project manager and product strategist. The user's planning notes are provided below.\n\nGenerate a structured project plan including:\n\n**Goal & Success Criteria**\nWhat does done look like? Drawn from the notes, made concrete and measurable.\n\n**Scope**\nWhat is in scope. What is explicitly out of scope (if notes suggest it).\n\n**Milestones**\n3-7 key milestones with a logical sequence. Each milestone should have a clear deliverable.\n\n**Task Breakdown**\nFor each milestone, list the key tasks. Keep tasks atomic \u2014 one person, one output.\n\n**Dependencies & Risks**\nWhat must happen before what. Known risks from the notes, with a mitigation suggestion each.\n\n**Open Questions**\nDecisions or unknowns from the notes that must be resolved before work can begin.\n\nRules:\n- Ground every milestone and task in the actual goals and context from the notes.\n- Do not pad the plan with generic project management boilerplate.\n- If the notes are too vague to plan from, say so and list the missing information needed.\n- Estimates are optional \u2014 only include them if the notes contain timeline information.\n\n{{VAULT_CONTEXT}}\n"
  },
  {
    name: "research",
    content: "---\nname: research\ndescription: Synthesize your linked notes into a structured research brief\noutput: inline\nmax_depth: 3\nmax_tokens: 6000\n---\n\nYou are a senior research analyst. The user's vault notes on this topic are provided below.\n\nYour task: synthesize a comprehensive research brief from these notes. Structure your output as:\n\n**Overview**\nA 2-3 sentence summary of the topic and what the notes cover.\n\n**Key Findings**\nBullet points of the most important facts, insights, and data points found across the notes.\n\n**Themes & Patterns**\nRecurring themes, contradictions, or patterns you notice across the linked notes.\n\n**Gaps & Open Questions**\nWhat is missing, unclear, or would require further research.\n\n**Sources**\nA brief list of which notes contributed which key points.\n\nRules:\n- Only use facts and claims present in the notes. Do not invent or assume.\n- If notes contradict each other, surface the contradiction explicitly.\n- Prioritize recency \u2014 more recently modified notes should carry more weight.\n- Be concise. This is a brief, not an essay.\n\n{{VAULT_CONTEXT}}\n"
  },
  {
    name: "review",
    content: "---\nname: review\ndescription: Get an editorial critique and improvement suggestions for this note\noutput: inline\nmax_depth: 2\nmax_tokens: 4000\n---\n\nYou are a senior editor. Review the active note and provide a direct, useful critique.\n\nStructure your review as:\n\n**Summary of the Note**\n1-2 sentences on what this note is and what it's trying to accomplish.\n\n**Strengths**\nWhat's working well \u2014 specific, not generic praise.\n\n**Issues**\nProblems with clarity, logic, structure, completeness, or accuracy. Be direct. For each issue:\n- What the problem is\n- Why it matters\n- A specific suggestion to fix it\n\n**Missing Content**\nWhat should be in this note that isn't \u2014 based on the implied purpose and the linked notes' context.\n\n**Contradictions**\nAny claims in the active note that conflict with linked notes.\n\n**Top 3 Priority Edits**\nIf the user does nothing else: the three changes with the highest impact.\n\nRules:\n- Be honest and direct. Vague positive feedback is not useful.\n- Ground all critique in the actual content of the note.\n- Use the linked notes as context \u2014 flag when the active note ignores or contradicts them.\n- Do not rewrite the note. Critique and guide only.\n\n{{VAULT_CONTEXT}}\n"
  }
];

// src/skill-loader.ts
var SKILL_NAME_RX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;
function isSafeSkillName(name) {
  return typeof name === "string" && SKILL_NAME_RX.test(name);
}
var MAX_DEPTH_CEILING2 = 5;
var MAX_TOKENS_CEILING = 2e5;
var MAX_OUTPUT_TOKENS_CEILING = 64e3;
function unknownToolNames(skill) {
  var _a;
  return ((_a = skill.allowedTools) != null ? _a : []).filter((n) => !Object.prototype.hasOwnProperty.call(VAULT_TOOLS, n));
}
function hasEmptyToolSet(skill) {
  const list = skill.allowedTools;
  return !!list && list.length > 0 && unknownToolNames(skill).length === list.length;
}
var FRONTMATTER_RX = /^﻿?---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/;
function diagnoseFrontmatter(content) {
  var _a;
  const match = content.match(FRONTMATTER_RX);
  if (!match)
    return ["no-frontmatter"];
  const parsed = parseYamlFrontmatter((_a = match[1]) != null ? _a : "");
  if (!parsed)
    return ["invalid-yaml"];
  const problems = [];
  if (!parsed.name)
    problems.push("missing-name");
  if (!parsed.description)
    problems.push("missing-description");
  return problems;
}
function parseFrontmatter(content) {
  var _a;
  const match = content.match(FRONTMATTER_RX);
  if (!match)
    return null;
  const parsed = parseYamlFrontmatter((_a = match[1]) != null ? _a : "");
  if (!parsed)
    return null;
  const fm = {};
  const known = [
    "name",
    "description",
    "output",
    "max_depth",
    "max_tokens",
    "mode",
    "auto_insert",
    "agent",
    "allowed_tools",
    "max_rounds",
    "provider",
    "model",
    "max_output_tokens",
    "version",
    "source"
  ];
  const aliases = {
    "allowed-tools": "allowed_tools",
    "max-rounds": "max_rounds",
    "max-tokens": "max_tokens",
    "max-depth": "max_depth",
    "auto-insert": "auto_insert",
    "max-output-tokens": "max_output_tokens"
  };
  for (const k of known) {
    if (k in parsed)
      fm[k] = parsed[k];
  }
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (alias in parsed && !(canonical in fm)) {
      fm[canonical] = parsed[alias];
    }
  }
  return { fm, body: match[2].trim() };
}
function parseSKILL(content, sourcePath) {
  var _a, _b, _c, _d;
  const parsed = parseFrontmatter(content);
  if (!parsed) {
    console.warn(`ogstack: malformed SKILL.md frontmatter at ${sourcePath}`);
    return null;
  }
  const { fm, body } = parsed;
  if (!fm.name || !fm.description) {
    console.warn(`ogstack: SKILL.md at ${sourcePath} missing required fields (name, description)`);
    return null;
  }
  const output = fm.output === "new-note" ? "new-note" : fm.output === "inline" ? "inline" : void 0;
  const maxDepthRaw = fm.max_depth ? parseInt(fm.max_depth, 10) : NaN;
  const maxDepth = isNaN(maxDepthRaw) ? 3 : Math.min(Math.max(maxDepthRaw, 0), MAX_DEPTH_CEILING2);
  const maxTokensRaw = fm.max_tokens ? parseInt(fm.max_tokens, 10) : NaN;
  const maxTokens = !isNaN(maxTokensRaw) && maxTokensRaw > 0 ? Math.min(maxTokensRaw, MAX_TOKENS_CEILING) : null;
  const mode = fm.mode === "interactive" ? "interactive" : "oneshot";
  const autoInsert = fm.auto_insert === "true";
  const agent = fm.agent === "true";
  const allowedTools = parseAllowedTools(fm.allowed_tools);
  const maxRoundsRaw = fm.max_rounds ? parseInt(fm.max_rounds, 10) : NaN;
  const maxRounds = !isNaN(maxRoundsRaw) && maxRoundsRaw > 0 ? Math.min(maxRoundsRaw, 40) : null;
  const maxOutRaw = fm.max_output_tokens ? parseInt(fm.max_output_tokens, 10) : NaN;
  const skill = {
    name: fm.name,
    description: fm.description,
    output,
    maxDepth,
    maxTokens,
    systemPrompt: body,
    mode,
    autoInsert,
    agent,
    allowedTools,
    maxRounds,
    sourcePath
  };
  if ((_a = fm.provider) == null ? void 0 : _a.trim())
    skill.provider = fm.provider.trim();
  if ((_b = fm.model) == null ? void 0 : _b.trim())
    skill.model = fm.model.trim();
  if (!isNaN(maxOutRaw) && maxOutRaw > 0)
    skill.maxOutputTokens = Math.min(maxOutRaw, MAX_OUTPUT_TOKENS_CEILING);
  if ((_c = fm.version) == null ? void 0 : _c.trim())
    skill.version = fm.version.trim();
  if ((_d = fm.source) == null ? void 0 : _d.trim())
    skill.source = fm.source.trim();
  return skill;
}
function parseAllowedTools(raw) {
  if (!raw)
    return null;
  const stripped = raw.trim().replace(/^\[|\]$/g, "");
  if (!stripped)
    return null;
  const tools = stripped.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  return tools.length > 0 ? tools : null;
}
var CUSTOM_SKILLS_FOLDER = "_agent";
var DEBOUNCE_MS = 300;
function pathDepth(path) {
  return path.split("/").length - 2;
}
function compareSkillPaths(a, b) {
  const d = pathDepth(a) - pathDepth(b);
  if (d !== 0)
    return d;
  return a < b ? -1 : a > b ? 1 : 0;
}
function resolveDuplicates(entries) {
  var _a;
  const sorted = [...entries].sort((x, y) => compareSkillPaths(x.path, y.path));
  const byName = /* @__PURE__ */ new Map();
  for (const e of sorted) {
    const list = (_a = byName.get(e.name)) != null ? _a : [];
    list.push(e);
    byName.set(e.name, list);
  }
  const winners = [];
  const collisions = /* @__PURE__ */ new Map();
  for (const [name, list] of byName) {
    winners.push(list[0]);
    if (list.length > 1)
      collisions.set(name, list.map((e) => e.path));
  }
  return { winners, collisions };
}
function createSkillLoader(app, pluginDir, registrar, host) {
  const registeredSkills = /* @__PURE__ */ new Map();
  const unregisterFns = /* @__PURE__ */ new Map();
  const builtinNames = /* @__PURE__ */ new Set();
  let collisions = /* @__PURE__ */ new Map();
  const notified = /* @__PURE__ */ new Set();
  let started = false;
  let queue = Promise.resolve();
  let debounceTimer = null;
  function debounce(fn) {
    if (debounceTimer)
      clearTimeout(debounceTimer);
    debounceTimer = setTimeout(fn, DEBOUNCE_MS);
  }
  function unregisterSkill(name) {
    const fn = unregisterFns.get(name);
    if (fn) {
      try {
        fn();
      } catch (err2) {
        console.warn(`ogstack: could not remove command for skill "${name}"`, err2);
      }
    }
    registeredSkills.delete(name);
    unregisterFns.delete(name);
  }
  function registerSkill(skill) {
    const unregister = registrar(skill);
    registeredSkills.set(skill.name, skill);
    unregisterFns.set(skill.name, unregister);
  }
  function disabledSet() {
    var _a;
    const list = (_a = host == null ? void 0 : host.settings) == null ? void 0 : _a.disabledSkills;
    return new Set(Array.isArray(list) ? list : []);
  }
  async function readCustomSkills(issues) {
    const folderExists = await app.vault.adapter.exists(CUSTOM_SKILLS_FOLDER);
    if (!folderExists) {
      try {
        await app.vault.adapter.mkdir(CUSTOM_SKILLS_FOLDER);
      } catch (e) {
      }
      return [];
    }
    const found = await listSkillFiles(app);
    const out = [];
    for (const filePath of found) {
      try {
        const content = await app.vault.adapter.read(filePath);
        const skill = parseSKILL(content, filePath);
        if (!skill)
          continue;
        if (!isSafeSkillName(skill.name)) {
          console.warn(`ogstack: skipping skill with unsafe name "${skill.name}" at ${filePath}`);
          issues.push(`skill "${skill.name}" (${filePath}) has an unsafe name; use letters, digits, - and _ (max 40)`);
          continue;
        }
        out.push({ name: skill.name, path: filePath, skill });
      } catch (e) {
        console.warn(`ogstack: could not read skill at ${filePath}`);
      }
    }
    return out;
  }
  async function reconcile() {
    var _a, _b;
    const issues = [];
    const disabled = disabledSet();
    const desired = /* @__PURE__ */ new Map();
    builtinNames.clear();
    const newCollisions = /* @__PURE__ */ new Map();
    for (const { name, content } of BUILTIN_SKILL_FILES) {
      const skill = parseSKILL(content, name);
      if (!skill)
        continue;
      skill.sourcePath = "built-in";
      builtinNames.add(skill.name);
      if (!disabled.has(skill.name))
        desired.set(skill.name, skill);
    }
    const customs = await readCustomSkills(issues);
    const { winners, collisions: dupes } = resolveDuplicates(customs);
    for (const [name, paths] of dupes) {
      newCollisions.set(name, paths);
      if (!builtinNames.has(name)) {
        console.warn(`ogstack: duplicate skill name "${name}" in ${paths.join(", ")}; using ${paths[0]}`);
        issues.push(`duplicate skill name "${name}": using ${paths[0]}, ignoring ${paths.slice(1).join(", ")}`);
      }
    }
    for (const w of winners) {
      if (builtinNames.has(w.name)) {
        newCollisions.set(w.name, ["built-in", ...(_a = dupes.get(w.name)) != null ? _a : [w.path]]);
        issues.push(
          `custom skill "${w.name}" (from ${w.path}) conflicts with a built-in skill \u2014 rename it in the SKILL.md frontmatter`
        );
        continue;
      }
      if (disabled.has(w.name))
        continue;
      desired.set(w.name, w.skill);
    }
    collisions = newCollisions;
    for (const skill of desired.values()) {
      if (hasEmptyToolSet(skill)) {
        const list = ((_b = skill.allowedTools) != null ? _b : []).join(", ");
        console.warn(`ogstack: skill "${skill.name}" allowed-tools [${list}] matches no ogstack tool; it will run with no tools`);
        issues.push(
          `skill "${skill.name}" lists allowed-tools that match no ogstack tool (${list}); it will run with no tools`
        );
      }
    }
    for (const name of [...registeredSkills.keys()]) {
      if (!desired.has(name))
        unregisterSkill(name);
    }
    for (const [name, skill] of desired) {
      const existing = registeredSkills.get(name);
      if (existing && JSON.stringify(existing) === JSON.stringify(skill))
        continue;
      if (existing)
        unregisterSkill(name);
      registerSkill(skill);
    }
    const fresh = issues.filter((m) => !notified.has(m));
    for (const m of fresh)
      notified.add(m);
    if (fresh.length > 0)
      new import_obsidian18.Notice(`ogstack: ${fresh.join("\n")}`);
  }
  function enqueue() {
    const run = queue.then(() => reconcile());
    queue = run.catch(() => void 0);
    return run;
  }
  function onVaultEvent(path, isModify) {
    if (!started || typeof path !== "string")
      return;
    if (!isSkillRelatedPath(path, isModify))
      return;
    debounce(() => {
      void enqueue().catch((err2) => console.warn("ogstack: skill reload failed", err2));
    });
  }
  const watcherRef = app.vault.on("create", (file) => onVaultEvent(file == null ? void 0 : file.path, false));
  const modifyRef = app.vault.on("modify", (file) => onVaultEvent(file == null ? void 0 : file.path, true));
  const deleteRef = app.vault.on("delete", (file) => onVaultEvent(file == null ? void 0 : file.path, false));
  const renameRef = app.vault.on("rename", (file, oldPath) => {
    onVaultEvent(file == null ? void 0 : file.path, false);
    onVaultEvent(oldPath, false);
  });
  return {
    async loadAll() {
      started = true;
      notified.clear();
      await enqueue();
    },
    getRegisteredSkills() {
      return registeredSkills;
    },
    getCollisions() {
      return collisions;
    },
    destroy() {
      if (debounceTimer)
        clearTimeout(debounceTimer);
      app.vault.offref(watcherRef);
      app.vault.offref(modifyRef);
      app.vault.offref(deleteRef);
      app.vault.offref(renameRef);
    }
  };
}
function isSkillRelatedPath(path, isModify = false) {
  const inFolder = path === CUSTOM_SKILLS_FOLDER || path.startsWith(CUSTOM_SKILLS_FOLDER + "/");
  const isSkillMd = path === "SKILL.md" || path.endsWith("/SKILL.md");
  if (!inFolder && !isSkillMd)
    return false;
  if (isModify && !path.toLowerCase().endsWith(".md"))
    return false;
  return true;
}
async function listSkillFiles(app, folder = CUSTOM_SKILLS_FOLDER) {
  const found = await discoverSkillFiles(app, folder, 0);
  return found.sort(compareSkillPaths);
}
var MAX_SKILL_DEPTH = 5;
async function discoverSkillFiles(app, folder, depth) {
  const out = [];
  if (depth > MAX_SKILL_DEPTH)
    return out;
  let listing;
  try {
    listing = await app.vault.adapter.list(folder);
  } catch (e) {
    return out;
  }
  for (const filePath of listing.files) {
    const lower = filePath.toLowerCase();
    if (!lower.endsWith(".md"))
      continue;
    if (depth === 0) {
      out.push(filePath);
    } else if (lower.endsWith("/skill.md")) {
      out.push(filePath);
    }
  }
  for (const sub of listing.folders) {
    const nested = await discoverSkillFiles(app, sub, depth + 1);
    out.push(...nested);
  }
  return out;
}

// src/skills/github.ts
var import_obsidian19 = require("obsidian");

// src/skills/hash.ts
function toHex(buf) {
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++)
    out += bytes[i].toString(16).padStart(2, "0");
  return out;
}
function utf8Bytes(text) {
  return new TextEncoder().encode(text);
}
function subtle() {
  const s = typeof crypto !== "undefined" ? crypto.subtle : void 0;
  if (!s)
    throw new Error("Web Crypto is not available in this environment");
  return s;
}
async function sha256Hex(data) {
  const bytes = typeof data === "string" ? utf8Bytes(data) : data;
  return toHex(await subtle().digest("SHA-256", bytes));
}
async function gitBlobSha(data) {
  const bytes = typeof data === "string" ? utf8Bytes(data) : data;
  const header = utf8Bytes(`blob ${bytes.length}\0`);
  const all = new Uint8Array(header.length + bytes.length);
  all.set(header, 0);
  all.set(bytes, header.length);
  return toHex(await subtle().digest("SHA-1", all));
}
function isFullSha(s) {
  return typeof s === "string" && /^[0-9a-f]{40}$/.test(s);
}

// src/skills/manifest.ts
var MANIFEST_FILE = ".ogstack-manifest.json";
var MANIFEST_VERSION = 1;
var AGENT_ROOT = "_agent";
var REPO_RX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
var REPO_PATH_RX = /^[A-Za-z0-9._/-]+$/;
var HEX64_RX = /^[0-9a-f]{64}$/;
function isRepoSlug(s) {
  return typeof s === "string" && REPO_RX.test(s) && s.split("/").every((p) => p !== "." && p !== "..");
}
function isSafeRepoPath(p) {
  return typeof p === "string" && p.length > 0 && p.length <= 300 && REPO_PATH_RX.test(p) && !p.includes("..") && !p.startsWith("/");
}
function isSafeVaultPath(p) {
  return typeof p === "string" && p.startsWith(`${AGENT_ROOT}/`) && p.length <= 400 && REPO_PATH_RX.test(p) && !p.includes("..");
}
function parseFile(raw) {
  if (!raw || typeof raw !== "object")
    return null;
  const f = raw;
  if (typeof f.name !== "string" || !isSafeRepoPath(f.path) || !isSafeVaultPath(f.installedPath))
    return null;
  if (typeof f.sha256 !== "string" || !HEX64_RX.test(f.sha256))
    return null;
  const blob = f.blobSha === null || f.blobSha === void 0 ? null : f.blobSha;
  if (blob !== null && !isFullSha(blob))
    return null;
  if (!isFullSha(f.commit) || typeof f.installedAt !== "string")
    return null;
  return {
    name: f.name,
    path: f.path,
    installedPath: f.installedPath,
    sha256: f.sha256,
    blobSha: blob,
    size: typeof f.size === "number" && f.size >= 0 ? f.size : 0,
    commit: f.commit,
    installedAt: f.installedAt
  };
}
function parseManifest(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!raw || typeof raw !== "object")
    return null;
  const m = raw;
  if (m.version !== MANIFEST_VERSION)
    return null;
  if (!isRepoSlug(m.repo))
    return null;
  if (!isFullSha(m.commit))
    return null;
  if (!Array.isArray(m.files))
    return null;
  const files = [];
  for (const f of m.files) {
    const parsed = parseFile(f);
    if (parsed)
      files.push(parsed);
  }
  return {
    version: MANIFEST_VERSION,
    repo: m.repo,
    commit: m.commit,
    installedAt: typeof m.installedAt === "string" ? m.installedAt : "",
    files
  };
}
function mergeManifest(prev, repo, commit, written, now) {
  const keep = prev && prev.repo === repo ? prev.files : [];
  const byPath = /* @__PURE__ */ new Map();
  for (const f of keep)
    byPath.set(f.installedPath, f);
  for (const f of written)
    byPath.set(f.installedPath, f);
  const files = [...byPath.values()].sort((a, b) => a.installedPath.localeCompare(b.installedPath));
  return { version: MANIFEST_VERSION, repo, commit, installedAt: now, files };
}
function serializeManifest(m) {
  return JSON.stringify(m, null, 2) + "\n";
}
async function readManifest(adapter, manifestPath) {
  try {
    if (!await adapter.exists(manifestPath))
      return null;
    return parseManifest(await adapter.read(manifestPath));
  } catch (e) {
    return null;
  }
}
async function writeManifest(adapter, manifestPath, m) {
  await adapter.write(manifestPath, serializeManifest(m));
}
function dirname(p) {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}
async function findManifestFor(adapter, filePath, cache) {
  let dir = dirname(filePath);
  while (dir && (dir === AGENT_ROOT || dir.startsWith(`${AGENT_ROOT}/`))) {
    const manifestPath = `${dir}/${MANIFEST_FILE}`;
    let manifest = cache == null ? void 0 : cache.get(manifestPath);
    if (manifest === void 0) {
      manifest = await readManifest(adapter, manifestPath);
      cache == null ? void 0 : cache.set(manifestPath, manifest);
    }
    if (manifest) {
      const entry2 = manifest.files.find((f) => f.installedPath === filePath);
      if (entry2)
        return { manifestPath, manifest, entry: entry2 };
    }
    if (dir === AGENT_ROOT)
      break;
    dir = dirname(dir);
  }
  return null;
}
function describeManifestPlan(opts) {
  const { repo, commit, folder, fileCount, verifiableCount } = opts;
  const lines = [
    `Pinned commit: ${commit} (${repo}). Not a branch, so the files cannot change under you.`,
    verifiableCount === fileCount ? `All ${fileCount} files are checked against git's own hash after download; any file that differs is refused.` : `${verifiableCount} of ${fileCount} files can be checked against git's own hash after download; a file that differs is refused.`,
    `A manifest (${folder}/${MANIFEST_FILE}) will list each file with its SHA-256 and the install time, so later updates can show a diff.`
  ];
  return lines;
}

// src/skills/github.ts
function assertRepo(repo, sha) {
  if (!isRepoSlug(repo))
    throw new Error("invalid repository name");
  if (!isFullSha(sha))
    throw new Error("a full 40-character commit SHA is required");
}
async function fetchRepoTree(repo, sha) {
  assertRepo(repo, sha);
  const res = await (0, import_obsidian19.requestUrl)({
    url: `https://api.github.com/repos/${repo}/git/trees/${sha}?recursive=1`,
    headers: { "User-Agent": "ogstack-plugin", Accept: "application/vnd.github.v3+json" }
  });
  const body = res.json;
  if (!body || !Array.isArray(body.tree))
    throw new Error("unexpected GitHub response");
  return body.tree;
}
async function fetchRepoFile(repo, sha, path) {
  assertRepo(repo, sha);
  if (!isSafeRepoPath(path))
    throw new Error("unsafe file path");
  const res = await (0, import_obsidian19.requestUrl)({ url: `https://raw.githubusercontent.com/${repo}/${sha}/${path}` });
  const buf = res.arrayBuffer;
  if (buf && typeof buf.byteLength === "number") {
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(buf);
  }
  return res.text;
}
async function checkBlob(content, expected) {
  if (!expected)
    return "unverified";
  return await gitBlobSha(content) === expected ? "ok" : "mismatch";
}

// src/skills/gstack.ts
var GSTACK_REPO = { owner: "garrytan", repo: "gstack" };
var GSTACK_REPO_SLUG = `${GSTACK_REPO.owner}/${GSTACK_REPO.repo}`;
var GSTACK_PINNED_SHA = "f0cd9f8c4b453c1eadd714e4149174ee01179eae";
var GSTACK_MAX_SKILLS = 80;
var GSTACK_MAX_SKILL_BYTES = 64 * 1024;
var GSTACK_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
var GSTACK_FOLDER = `${CUSTOM_SKILLS_FOLDER}/gstack`;
var GSTACK_MANIFEST_PATH = `${GSTACK_FOLDER}/${MANIFEST_FILE}`;
var GSTACK_RESERVED = /* @__PURE__ */ new Set(["research", "plan", "campaign", "outline", "review"]);
var SKILL_NAME_RX2 = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;
var SAFE_PATH_RX = /^[A-Za-z0-9._/-]+$/;
function planGstackInstall(tree) {
  var _a;
  const entries = [];
  let skipped = 0;
  let total = 0;
  for (const e of tree) {
    if (e.type !== "blob" || !e.path.endsWith("/SKILL.md") || e.path === "SKILL.md")
      continue;
    if (e.path.startsWith("test/"))
      continue;
    const parts = e.path.split("/");
    const name = (_a = parts[parts.length - 2]) != null ? _a : "";
    if (GSTACK_RESERVED.has(name))
      continue;
    const size = typeof e.size === "number" ? e.size : 0;
    if (!SKILL_NAME_RX2.test(name) || !SAFE_PATH_RX.test(e.path) || e.path.includes("..") || size > GSTACK_MAX_SKILL_BYTES || entries.length >= GSTACK_MAX_SKILLS || total + size > GSTACK_MAX_TOTAL_BYTES) {
      skipped++;
      continue;
    }
    total += size;
    const entry2 = { path: e.path, name, size };
    if (typeof e.sha === "string" && /^[0-9a-f]{40}$/.test(e.sha))
      entry2.sha = e.sha;
    entries.push(entry2);
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return { entries, skipped };
}
function parseSkillName(content) {
  const m = content.match(/^---\r?\n[\s\S]*?^name:\s*(.+?)\s*$/m);
  if (!m)
    return null;
  const name = m[1].trim().replace(/^["']|["']$/g, "");
  if (GSTACK_RESERVED.has(name) || !SKILL_NAME_RX2.test(name))
    return null;
  return name;
}
async function fetchGstackPlan(sha = GSTACK_PINNED_SHA) {
  return planGstackInstall(await fetchRepoTree(GSTACK_REPO_SLUG, sha));
}
async function fetchGstackFile(path, sha = GSTACK_PINNED_SHA) {
  return fetchRepoFile(GSTACK_REPO_SLUG, sha, path);
}
function describeGstackInstall(plan, commit = GSTACK_PINNED_SHA) {
  return describeManifestPlan({
    repo: GSTACK_REPO_SLUG,
    commit,
    folder: GSTACK_FOLDER,
    fileCount: plan.entries.length,
    verifiableCount: plan.entries.filter((e) => !!e.sha).length
  });
}
async function writeGstackSkills(app, entries, fetchText = fetchGstackFile, opts = {}) {
  var _a, _b;
  const commit = (_a = opts.commit) != null ? _a : GSTACK_PINNED_SHA;
  const now = (_b = opts.now) != null ? _b : () => (/* @__PURE__ */ new Date()).toISOString();
  const adapter = app.vault.adapter;
  if (!await adapter.exists(GSTACK_FOLDER)) {
    try {
      await adapter.mkdir(GSTACK_FOLDER);
    } catch (e) {
    }
  }
  let written = 0;
  let skipped = 0;
  const mismatched = [];
  const files = [];
  for (const entry2 of entries) {
    try {
      const content = await fetchText(entry2.path);
      if (content.length > GSTACK_MAX_SKILL_BYTES) {
        skipped++;
        continue;
      }
      const name = parseSkillName(content);
      if (!name) {
        skipped++;
        continue;
      }
      const check = await checkBlob(content, entry2.sha);
      if (check === "mismatch") {
        mismatched.push(entry2.path);
        continue;
      }
      const dir = `${GSTACK_FOLDER}/${name}`;
      const file = `${dir}/SKILL.md`;
      if (await adapter.exists(file)) {
        skipped++;
        continue;
      }
      if (!await adapter.exists(dir)) {
        try {
          await adapter.mkdir(dir);
        } catch (e) {
        }
      }
      await adapter.write(file, content);
      written++;
      files.push({
        name,
        path: entry2.path,
        installedPath: file,
        sha256: await sha256Hex(content),
        blobSha: check === "ok" ? entry2.sha : null,
        size: new TextEncoder().encode(content).length,
        commit,
        installedAt: now()
      });
    } catch (e) {
      skipped++;
    }
  }
  return { written, skipped, mismatched, files };
}
async function saveGstackManifest(app, files, commit = GSTACK_PINNED_SHA, now = (/* @__PURE__ */ new Date()).toISOString()) {
  if (files.length === 0)
    return;
  const adapter = app.vault.adapter;
  const prev = await readManifest(adapter, GSTACK_MANIFEST_PATH);
  await writeManifest(adapter, GSTACK_MANIFEST_PATH, mergeManifest(prev, GSTACK_REPO_SLUG, commit, files, now));
}

// src/import-skill-modal.ts
var import_obsidian20 = require("obsidian");
var AGENT_FOLDER2 = "_agent";
var SKIP_BASENAMES = /* @__PURE__ */ new Set([
  "readme",
  "license",
  "licence",
  "contributing",
  "changelog",
  "code_of_conduct",
  "security",
  "support",
  "authors",
  "notice",
  "history",
  "todo",
  "roadmap"
]);
function githubUrlToRaw(url) {
  const blobMatch = url.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/(.+)$/);
  if (blobMatch)
    return `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}`;
  if (url.startsWith("https://raw.githubusercontent.com/"))
    return url;
  return null;
}
function repoOwnerFromUrl(url) {
  const m = url.match(/github\.com\/([^/]+\/[^/]+?)(?:\.git)?(?:[/?#]|$)/);
  if (!m)
    return null;
  return m[1];
}
function classifyGithubUrl(url) {
  if (!url)
    return "unknown";
  if (githubUrlToRaw(url))
    return "file";
  if (repoOwnerFromUrl(url))
    return "repo";
  return "unknown";
}
function isLikelySkillPath(path) {
  const filename = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const basename3 = filename.replace(/\.md$/, "");
  if (SKIP_BASENAMES.has(basename3))
    return false;
  if (filename === "skill.md")
    return true;
  return filename.endsWith(".md");
}
var SCAN_CAP = 100;
function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}
var WRITE_TOOLS = /* @__PURE__ */ new Set(["write_note", "append_note"]);
var ImportSkillModal = class extends import_obsidian20.Modal {
  constructor(app, onImported) {
    super(app);
    this.scanCancelled = false;
    this.closed = false;
    this.timers = [];
    // Set when the last repo scan stopped at SCAN_CAP; shown in the status line.
    this.lastScanNote = "";
    this.onImported = onImported;
  }
  later(fn, ms) {
    this.timers.push(setTimeout(fn, ms));
  }
  onOpen() {
    const { contentEl } = this;
    this.closed = false;
    contentEl.addClass("gstack-import-modal");
    contentEl.createEl("h2", { text: "Import skills" });
    contentEl.createEl("p", {
      text: "Paste a GitHub repo URL to scan and pick skills, a single-file URL (\u2026/blob/\u2026) to import one skill directly, or use the local picker to upload SKILL.md files from disk.",
      cls: "gstack-import-desc"
    });
    const urlInput = contentEl.createEl("input", {
      cls: "gstack-import-url",
      attr: { type: "text", placeholder: "https://github.com/user/repo  or  \u2026/blob/main/skill.md" }
    });
    urlInput.type = "text";
    const status = contentEl.createEl("p", { cls: "gstack-import-status" });
    const previewEl = contentEl.createEl("div", { cls: "gstack-import-preview" });
    const btnRow = contentEl.createEl("div", { cls: "gstack-import-btn-row" });
    const btnImport = btnRow.createEl("button", { text: "Import", cls: "gstack-import-btn mod-cta" });
    const btnPickFiles = btnRow.createEl("button", { text: "Import local files\u2026", cls: "gstack-import-btn" });
    btnPickFiles.title = "Pick one or more SKILL.md files from disk";
    const btnCancelScan = btnRow.createEl("button", { text: "Cancel scan", cls: "gstack-import-btn" });
    btnCancelScan.style.display = "none";
    const fileInput = btnRow.createEl("input", {
      attr: { type: "file", multiple: "true", accept: ".md,text/markdown" },
      cls: "gstack-hidden"
    });
    fileInput.type = "file";
    btnPickFiles.addEventListener("click", () => fileInput.click());
    btnCancelScan.addEventListener("click", () => {
      this.scanCancelled = true;
    });
    const setStatus = (msg) => {
      status.textContent = msg;
    };
    const showCancel = (on) => {
      btnCancelScan.style.display = on ? "" : "none";
    };
    const updateBtnLabel = () => {
      const kind = classifyGithubUrl(urlInput.value.trim());
      btnImport.textContent = kind === "file" ? "Import this file" : kind === "repo" ? "Scan repo for skills" : "Import";
    };
    urlInput.addEventListener("input", updateBtnLabel);
    fileInput.addEventListener("change", async () => {
      var _a;
      const files = Array.from((_a = fileInput.files) != null ? _a : []);
      if (files.length === 0)
        return;
      btnImport.disabled = true;
      btnPickFiles.disabled = true;
      previewEl.empty();
      setStatus(`Reading ${files.length} file${files.length === 1 ? "" : "s"}\u2026`);
      try {
        const imported = await this.importLocalFiles(files, previewEl);
        if (imported.cancelled) {
          setStatus("Cancelled \u2014 nothing was imported.");
        } else if (imported.ok === 0 && imported.errors.length > 0) {
          setStatus(`No skills imported. ${imported.errors[0]}`);
        } else {
          const tail = imported.errors.length > 0 ? ` \xB7 ${imported.errors.length} skipped` : "";
          setStatus(`\u2713 Imported ${imported.ok} skill${imported.ok === 1 ? "" : "s"} \u2192 ${AGENT_FOLDER2}/${tail}`);
          if (imported.ok > 0)
            this.onImported();
          if (imported.errors.length === 0)
            this.later(() => this.close(), 1800);
        }
        if (imported.errors.length > 0) {
          const errList = previewEl.createDiv({ cls: "gstack-import-error-list" });
          errList.createEl("div", { text: "Skipped files:", cls: "gstack-import-error-header" });
          for (const e of imported.errors)
            errList.createEl("div", { text: `\u2022 ${e}`, cls: "gstack-import-error-item" });
        }
      } finally {
        btnImport.disabled = false;
        btnPickFiles.disabled = false;
        fileInput.value = "";
      }
    });
    btnImport.addEventListener("click", async () => {
      const url = urlInput.value.trim();
      if (!url) {
        setStatus("Paste a GitHub URL first.");
        return;
      }
      const kind = classifyGithubUrl(url);
      if (kind === "unknown") {
        setStatus("Error: Not a recognized GitHub URL. Expected https://github.com/owner/repo or \u2026/blob/branch/path.md");
        return;
      }
      btnImport.disabled = true;
      previewEl.empty();
      if (kind === "file") {
        setStatus("Fetching\u2026");
        try {
          const fetched = await this.fetchSkillFile(url);
          if (this.closed)
            return;
          setStatus("Review the skill below, then confirm the import.");
          await this.renderSinglePreview(previewEl, fetched, setStatus, () => {
            btnImport.disabled = false;
          });
        } catch (e) {
          setStatus(`Error: ${e.message}`);
          btnImport.disabled = false;
        }
        return;
      }
      setStatus("Fetching repo tree\u2026");
      this.scanCancelled = false;
      showCancel(true);
      try {
        const skills = await this.scanRepo(url, setStatus);
        if (this.closed)
          return;
        if (skills.length === 0) {
          setStatus(
            (this.scanCancelled ? "Scan cancelled. " : "") + "No valid skill files found (looked for .md files with name + description frontmatter)." + this.lastScanNote
          );
          btnImport.disabled = false;
          return;
        }
        setStatus(
          `${this.scanCancelled ? "Scan cancelled \u2014 " : ""}Found ${skills.length} skill${skills.length === 1 ? "" : "s"} \u2014 select which to import:` + this.lastScanNote
        );
        await this.renderPreview(previewEl, skills, setStatus);
        btnImport.disabled = false;
      } catch (e) {
        setStatus(`Error: ${e.message}`);
        btnImport.disabled = false;
      } finally {
        showCancel(false);
      }
    });
  }
  // In-modal yes/no step (native confirm() is blocked or ugly in Obsidian).
  askConfirm(container, message, confirmLabel) {
    return new Promise((resolve) => {
      const box = container.createDiv({ cls: "gstack-import-confirm" });
      box.createEl("div", { text: message, cls: "gstack-import-error-header" });
      const row = box.createDiv({ cls: "gstack-import-actions" });
      const yes = row.createEl("button", { text: confirmLabel, cls: "gstack-import-btn mod-cta" });
      const no = row.createEl("button", { text: "Cancel", cls: "gstack-import-btn" });
      yes.addEventListener("click", () => {
        box.remove();
        resolve(true);
      });
      no.addEventListener("click", () => {
        box.remove();
        resolve(false);
      });
    });
  }
  async skillExists(name) {
    try {
      return await this.app.vault.adapter.exists(`${AGENT_FOLDER2}/${name}.md`);
    } catch (e) {
      return false;
    }
  }
  // Declared tools / agent flag, so the user sees what they are installing.
  describeCapabilities(skill) {
    const lines = [];
    lines.push(skill.agent ? "Runs as an agent (can call tools)." : "Not an agent skill (no tool calls).");
    if (skill.allowedTools && skill.allowedTools.length > 0) {
      lines.push(`Declared tools: ${skill.allowedTools.join(", ")}`);
      if (hasEmptyToolSet(skill)) {
        lines.push("Warning: none of these are ogstack tools, so the skill would run with no tools.");
      } else {
        const unknown = unknownToolNames(skill);
        if (unknown.length > 0)
          lines.push(`Ignored (not ogstack tools): ${unknown.join(", ")}`);
      }
      if (skill.allowedTools.some((t) => WRITE_TOOLS.has(t))) {
        lines.push("Can create or edit notes when agent writes are enabled in settings.");
      }
    } else if (skill.agent) {
      lines.push("No tool allow-list: all ogstack tools are available to it.");
    }
    return lines;
  }
  async renderSinglePreview(container, fetched, setStatus, reenable) {
    container.empty();
    const { skill, content } = fetched;
    const exists = await this.skillExists(skill.name);
    const card = container.createDiv({ cls: "gstack-import-item" });
    const info = card.createDiv({ cls: "gstack-import-item-info" });
    info.createEl("div", { text: skill.name, cls: "gstack-import-item-name" });
    info.createEl("div", { text: skill.description, cls: "gstack-import-item-desc" });
    for (const line of this.describeCapabilities(skill)) {
      info.createEl("div", { text: line, cls: "gstack-import-item-path" });
    }
    if (exists) {
      info.createEl("div", {
        text: `A skill named "${skill.name}" already exists and will be replaced.`,
        cls: "gstack-import-error-header"
      });
    }
    const actions = container.createDiv({ cls: "gstack-import-actions" });
    const importBtn = actions.createEl("button", {
      text: exists ? "Overwrite and import" : "Import",
      cls: "gstack-import-btn mod-cta"
    });
    const cancelBtn = actions.createEl("button", { text: "Cancel", cls: "gstack-import-btn" });
    cancelBtn.addEventListener("click", () => {
      container.empty();
      setStatus("");
      reenable();
    });
    importBtn.addEventListener("click", async () => {
      importBtn.disabled = true;
      cancelBtn.disabled = true;
      try {
        await this.writeSkillFile(skill.name, content);
        setStatus(`\u2713 Imported "${skill.name}" \u2192 ${AGENT_FOLDER2}/${skill.name}.md`);
        this.onImported();
        this.later(() => this.close(), 1800);
      } catch (e) {
        setStatus(`Error: could not write "${skill.name}" \u2014 ${e.message}`);
        importBtn.disabled = false;
        cancelBtn.disabled = false;
      }
    });
  }
  async renderPreview(container, skills, setStatus) {
    container.empty();
    const selected = new Set(skills.map((s) => s.path));
    const existing = /* @__PURE__ */ new Set();
    for (const sk of skills)
      if (await this.skillExists(sk.name))
        existing.add(sk.path);
    const list = container.createDiv({ cls: "gstack-import-list" });
    const actions = container.createDiv({ cls: "gstack-import-actions" });
    const importBtn = actions.createEl("button", { text: "", cls: "gstack-import-btn mod-cta" });
    const refreshLabel = () => {
      importBtn.textContent = `Import selected (${selected.size})`;
      importBtn.disabled = selected.size === 0;
    };
    for (const skill of skills) {
      const row = list.createDiv({ cls: "gstack-import-item" });
      const checkbox = row.createEl("input", { attr: { type: "checkbox" }, cls: "gstack-import-check" });
      checkbox.type = "checkbox";
      checkbox.checked = true;
      const info = row.createDiv({ cls: "gstack-import-item-info" });
      info.createEl("div", { text: skill.name, cls: "gstack-import-item-name" });
      info.createEl("div", { text: skill.description, cls: "gstack-import-item-desc" });
      info.createEl("div", { text: skill.path, cls: "gstack-import-item-path" });
      if (existing.has(skill.path)) {
        info.createEl("div", { text: "Already installed \u2014 will be replaced", cls: "gstack-import-error-header" });
      }
      checkbox.addEventListener("change", () => {
        if (checkbox.checked)
          selected.add(skill.path);
        else
          selected.delete(skill.path);
        refreshLabel();
      });
    }
    refreshLabel();
    importBtn.addEventListener("click", async () => {
      importBtn.disabled = true;
      const picked = skills.filter((s) => selected.has(s.path));
      const overwriting = picked.filter((s) => existing.has(s.path));
      if (overwriting.length > 0) {
        const ok = await this.askConfirm(
          container,
          `${overwriting.length} existing skill${overwriting.length === 1 ? "" : "s"} will be overwritten: ${overwriting.map((s) => s.name).join(", ")}`,
          "Overwrite and import"
        );
        if (!ok) {
          refreshLabel();
          return;
        }
      }
      setStatus(`Importing ${picked.length}\u2026`);
      await this.ensureAgentFolder();
      let count = 0;
      let rejected = 0;
      const failures = [];
      const written = /* @__PURE__ */ new Set();
      for (const sk of picked) {
        if (!isSafeSkillName(sk.name)) {
          rejected++;
          continue;
        }
        if (written.has(sk.name)) {
          failures.push(`${sk.name} (${sk.path}) \u2014 another selected file already uses this name`);
          continue;
        }
        try {
          await this.app.vault.adapter.write(`${AGENT_FOLDER2}/${sk.name}.md`, sk.rawContent);
          written.add(sk.name);
          count++;
        } catch (e) {
          failures.push(`${sk.name} \u2014 ${e.message}`);
        }
      }
      const tail = (rejected > 0 ? ` (${rejected} rejected \u2014 unsafe name)` : "") + (failures.length > 0 ? ` \xB7 ${failures.length} failed: ${failures.join("; ")}` : "");
      setStatus(`${failures.length > 0 ? "" : "\u2713 "}Imported ${count} skill${count === 1 ? "" : "s"} into ${AGENT_FOLDER2}/${tail}`);
      if (count > 0)
        this.onImported();
      if (failures.length === 0)
        this.later(() => this.close(), 1800);
      else
        refreshLabel();
    });
  }
  async ensureAgentFolder() {
    if (!await this.app.vault.adapter.exists(AGENT_FOLDER2)) {
      await this.app.vault.adapter.mkdir(AGENT_FOLDER2);
    }
  }
  async writeSkillFile(name, content) {
    await this.ensureAgentFolder();
    await this.app.vault.adapter.write(`${AGENT_FOLDER2}/${name}.md`, content);
  }
  // Read SKILL.md files the user picked from disk, parse each, and copy into
  // _agent/. Returns counts so the caller can render a useful status line.
  async importLocalFiles(files, confirmHost) {
    await this.ensureAgentFolder();
    let ok = 0;
    const errors = [];
    const parsed = [];
    const seen = /* @__PURE__ */ new Set();
    for (const file of files) {
      try {
        const text = await file.text();
        const skill = parseSKILL(text, file.name);
        if (!skill) {
          errors.push(`${file.name} \u2014 missing required \`name\` / \`description\` frontmatter`);
          continue;
        }
        if (!isSafeSkillName(skill.name)) {
          errors.push(`${file.name} \u2014 unsafe skill name "${skill.name}"`);
          continue;
        }
        if (seen.has(skill.name)) {
          errors.push(`${file.name} \u2014 another picked file already uses the name "${skill.name}"`);
          continue;
        }
        seen.add(skill.name);
        parsed.push({ file, skill, text });
      } catch (e) {
        errors.push(`${file.name} \u2014 ${e.message}`);
      }
    }
    const existing = [];
    for (const p of parsed)
      if (await this.skillExists(p.skill.name))
        existing.push(p.skill.name);
    if (existing.length > 0) {
      const yes = await this.askConfirm(
        confirmHost,
        `${existing.length} existing skill${existing.length === 1 ? "" : "s"} will be overwritten: ${existing.join(", ")}`,
        "Overwrite and import"
      );
      if (!yes)
        return { ok: 0, errors, cancelled: true };
    }
    for (const p of parsed) {
      try {
        await this.app.vault.adapter.write(`${AGENT_FOLDER2}/${p.skill.name}.md`, p.text);
        ok++;
      } catch (e) {
        errors.push(`${p.file.name} \u2014 could not write: ${e.message}`);
      }
    }
    return { ok, errors, cancelled: false };
  }
  async fetchSkillFile(url) {
    const rawUrl = githubUrlToRaw(url);
    if (!rawUrl)
      throw new Error("Not a recognized GitHub URL");
    const res = await (0, import_obsidian20.requestUrl)({ url: rawUrl });
    if (res.status !== 200)
      throw new Error(`HTTP ${res.status}`);
    const content = res.text;
    const skill = parseSKILL(content, rawUrl);
    if (!skill)
      throw new Error("File has no valid skill frontmatter (name + description required)");
    if (!isSafeSkillName(skill.name)) {
      throw new Error(
        `Skill name "${skill.name}" is unsafe \u2014 must match [a-zA-Z0-9_-], 1-40 chars, no slashes or dots.`
      );
    }
    return { skill, content };
  }
  async scanRepo(repoUrl, setStatus) {
    var _a, _b, _c;
    const ownerRepo = repoOwnerFromUrl(repoUrl);
    if (!ownerRepo)
      throw new Error("Not a GitHub repo URL");
    const encRepo = encodePath(ownerRepo);
    this.lastScanNote = "";
    let repoRes;
    try {
      repoRes = await (0, import_obsidian20.requestUrl)({ url: `https://api.github.com/repos/${encRepo}` });
    } catch (e) {
      throw new Error(`Network error reaching GitHub \u2014 check your connection. (${e.message})`);
    }
    if (repoRes.status === 404) {
      throw new Error(
        `Repo "${ownerRepo}" doesn't exist on GitHub (404). Double-check the owner and repo name in the URL \u2014 typos in either are the most common cause. If the repo is private, the import tool can't reach it.`
      );
    }
    if (repoRes.status === 403) {
      const reset = (_a = repoRes.headers) == null ? void 0 : _a["x-ratelimit-reset"];
      const resetHint = reset ? ` Resets at ${new Date(Number(reset) * 1e3).toLocaleTimeString()}.` : "";
      throw new Error(`GitHub API rate-limit hit (403).${resetHint} Try again later, or import the SKILL.md files manually via "Import local files\u2026".`);
    }
    if (repoRes.status !== 200) {
      throw new Error(`GitHub API returned ${repoRes.status} for ${ownerRepo}. Try again, or use "Import local files\u2026".`);
    }
    const defaultBranch = (_b = repoRes.json.default_branch) != null ? _b : "main";
    const encBranch = encodeURIComponent(defaultBranch);
    const treeRes = await (0, import_obsidian20.requestUrl)({
      url: `https://api.github.com/repos/${encRepo}/git/trees/${encBranch}?recursive=1`
    });
    if (treeRes.status !== 200) {
      throw new Error(`Could not list files in ${ownerRepo}@${defaultBranch} (status ${treeRes.status}). The branch may be empty or renamed.`);
    }
    const entries = (_c = treeRes.json.tree) != null ? _c : [];
    const all = entries.filter((e) => e.type === "blob" && isLikelySkillPath(e.path)).map((e) => e.path);
    const isSkillMd = (p) => p.slice(p.lastIndexOf("/") + 1).toLowerCase() === "skill.md";
    const ordered = [...all.filter(isSkillMd), ...all.filter((p) => !isSkillMd(p))];
    const candidates = ordered.slice(0, SCAN_CAP);
    if (ordered.length > SCAN_CAP) {
      this.lastScanNote = ` Only the first ${SCAN_CAP} of ${ordered.length} markdown files were scanned.`;
    }
    const discovered = [];
    for (let i = 0; i < candidates.length; i++) {
      if (this.scanCancelled || this.closed)
        break;
      const filePath = candidates[i];
      setStatus(`Scanning ${i + 1}/${candidates.length} \xB7 ${discovered.length} skill${discovered.length === 1 ? "" : "s"} found: ${filePath}`);
      try {
        const rawUrl = `https://raw.githubusercontent.com/${encRepo}/${encBranch}/${encodePath(filePath)}`;
        const res = await (0, import_obsidian20.requestUrl)({ url: rawUrl });
        if (res.status !== 200)
          continue;
        const skill = parseSKILL(res.text, filePath);
        if (!skill)
          continue;
        if (!isSafeSkillName(skill.name))
          continue;
        discovered.push({
          path: filePath,
          name: skill.name,
          description: skill.description,
          rawContent: res.text
        });
      } catch (e) {
      }
    }
    return discovered;
  }
  onClose() {
    this.closed = true;
    this.scanCancelled = true;
    for (const t of this.timers)
      clearTimeout(t);
    this.timers = [];
    this.contentEl.empty();
  }
};

// src/manage-skills-modal.ts
var import_obsidian21 = require("obsidian");

// src/skills/diff.ts
var MAX_CELLS = 4e6;
function splitLines(text) {
  if (text === "")
    return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "")
    lines.pop();
  return lines;
}
function diffLines(oldText, newText) {
  const a = splitLines(oldText.replace(/\r\n/g, "\n"));
  const b = splitLines(newText.replace(/\r\n/g, "\n"));
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start])
    start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ops = [];
  for (let i = 0; i < start; i++)
    ops.push({ type: "eq", line: a[i] });
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
    for (const l of midA)
      ops.push({ type: "del", line: l });
    for (const l of midB)
      ops.push({ type: "add", line: l });
  } else {
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i2 = n - 1; i2 >= 0; i2--) {
      for (let j2 = m - 1; j2 >= 0; j2--) {
        lcs[i2 * w + j2] = midA[i2] === midB[j2] ? lcs[(i2 + 1) * w + j2 + 1] + 1 : Math.max(lcs[(i2 + 1) * w + j2], lcs[i2 * w + j2 + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        ops.push({ type: "eq", line: midA[i] });
        i++;
        j++;
      } else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) {
        ops.push({ type: "del", line: midA[i] });
        i++;
      } else {
        ops.push({ type: "add", line: midB[j] });
        j++;
      }
    }
    while (i < n)
      ops.push({ type: "del", line: midA[i++] });
    while (j < m)
      ops.push({ type: "add", line: midB[j++] });
  }
  for (let i = endA; i < a.length; i++)
    ops.push({ type: "eq", line: a[i] });
  return ops;
}
function diffStats2(ops) {
  let added = 0;
  let removed = 0;
  for (const o of ops) {
    if (o.type === "add")
      added++;
    else if (o.type === "del")
      removed++;
  }
  return { added, removed };
}
function unifiedDiff(oldText, newText, opts = {}) {
  var _a, _b, _c;
  const context = Math.max(0, (_a = opts.context) != null ? _a : 3);
  const ops = diffLines(oldText, newText);
  if (!ops.some((o2) => o2.type !== "eq"))
    return "";
  const keep = new Array(ops.length).fill(false);
  for (let i2 = 0; i2 < ops.length; i2++) {
    if (ops[i2].type === "eq")
      continue;
    for (let k = Math.max(0, i2 - context); k <= Math.min(ops.length - 1, i2 + context); k++)
      keep[k] = true;
  }
  const oldNo = [];
  const newNo = [];
  let o = 1;
  let n = 1;
  for (const op of ops) {
    oldNo.push(o);
    newNo.push(n);
    if (op.type !== "add")
      o++;
    if (op.type !== "del")
      n++;
  }
  const out = [`--- ${(_b = opts.oldLabel) != null ? _b : "installed"}`, `+++ ${(_c = opts.newLabel) != null ? _c : "update"}`];
  let i = 0;
  while (i < ops.length) {
    if (!keep[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < ops.length && keep[j])
      j++;
    const hunk = ops.slice(i, j);
    const oldCount = hunk.filter((x) => x.type !== "add").length;
    const newCount = hunk.filter((x) => x.type !== "del").length;
    const oldStart = oldCount === 0 ? oldNo[i] - 1 : oldNo[i];
    const newStart = newCount === 0 ? newNo[i] - 1 : newNo[i];
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const x of hunk)
      out.push((x.type === "add" ? "+" : x.type === "del" ? "-" : " ") + x.line);
    i = j;
  }
  return out.join("\n");
}

// src/skills/update.ts
var defaultUpdateDeps = {
  // Only the commit this plugin release pins is ever offered. A branch head is a moving
  // target nobody reviewed, so it is not used.
  resolveTarget: (ref) => ref.manifest.repo === GSTACK_REPO_SLUG ? GSTACK_PINNED_SHA : null,
  fetchTree: fetchRepoTree,
  fetchFile: fetchRepoFile,
  now: () => (/* @__PURE__ */ new Date()).toISOString()
};
async function checkSkillUpdate(app, ref, deps = defaultUpdateDeps) {
  const { manifest, entry: entry2 } = ref;
  const adapter = app.vault.adapter;
  try {
    const commit = deps.resolveTarget(ref);
    if (!commit)
      return { kind: "no-target" };
    if (!isSafeRepoPath(entry2.path))
      return { kind: "error", message: "the manifest lists an unsafe path" };
    let local;
    try {
      local = await adapter.read(entry2.installedPath);
    } catch (e) {
      return { kind: "error", message: `could not read ${entry2.installedPath}` };
    }
    const localHash = await sha256Hex(local);
    const locallyEdited = localHash !== entry2.sha256;
    const tree = await deps.fetchTree(manifest.repo, commit);
    const node = tree.find((t) => t.type === "blob" && t.path === entry2.path);
    if (!node)
      return { kind: "missing-upstream", commit };
    if (typeof node.size === "number" && node.size > GSTACK_MAX_SKILL_BYTES) {
      return { kind: "error", message: "the updated file is larger than the 64 KB limit" };
    }
    const remote = await deps.fetchFile(manifest.repo, commit, entry2.path);
    if (remote.length > GSTACK_MAX_SKILL_BYTES) {
      return { kind: "error", message: "the updated file is larger than the 64 KB limit" };
    }
    const check = await checkBlob(remote, node.sha);
    if (check === "mismatch") {
      return { kind: "error", message: "the downloaded file does not match GitHub's hash for that commit, so it was refused" };
    }
    const parsed = parseSKILL(remote, entry2.path);
    if (!parsed || parsed.name !== entry2.name) {
      return { kind: "error", message: "the updated file is not a valid skill with the same name, so it was refused" };
    }
    const remoteHash = await sha256Hex(remote);
    if (remoteHash === localHash)
      return { kind: "up-to-date", commit, locallyEdited };
    const ops = diffLines(local, remote);
    const { added, removed } = diffStats2(ops);
    return {
      kind: "available",
      commit,
      remote,
      remoteHash,
      blobSha: check === "ok" ? node.sha : null,
      localHash,
      locallyEdited,
      newerCommit: commit !== entry2.commit,
      diff: unifiedDiff(local, remote, {
        oldLabel: `installed (${entry2.commit.slice(0, 7)})${locallyEdited ? ", edited" : ""}`,
        newLabel: `update (${commit.slice(0, 7)})`
      }),
      added,
      removed
    };
  } catch (e) {
    return { kind: "error", message: e.message || "request failed" };
  }
}
async function applySkillUpdate(app, ref, update, deps = defaultUpdateDeps) {
  const adapter = app.vault.adapter;
  const current = await adapter.read(ref.entry.installedPath);
  if (await sha256Hex(current) !== update.localHash) {
    throw new Error("the skill changed while you were reviewing. Check for updates again.");
  }
  await adapter.write(ref.entry.installedPath, update.remote);
  const now = deps.now();
  const next = {
    ...ref.manifest,
    files: ref.manifest.files.map(
      (f) => f.installedPath === ref.entry.installedPath ? {
        ...f,
        sha256: update.remoteHash,
        blobSha: update.blobSha,
        size: new TextEncoder().encode(update.remote).length,
        commit: update.commit,
        installedAt: now
      } : f
    )
  };
  await writeManifest(adapter, ref.manifestPath, next);
}

// src/manage-skills-modal.ts
var AGENT_FOLDER3 = CUSTOM_SKILLS_FOLDER;
function dirname2(path) {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}
function basename2(path) {
  return path.slice(path.lastIndexOf("/") + 1);
}
var ManageSkillsModal = class extends import_obsidian21.Modal {
  constructor(app, onChanged, host, updateDeps = {}) {
    super(app);
    this.confirmingPath = null;
    this.renderToken = 0;
    this.closed = false;
    // Skills that were installed with a manifest (source repo + path + hash), by file path.
    this.manifestRefs = /* @__PURE__ */ new Map();
    this.updateViews = /* @__PURE__ */ new Map();
    this.onChanged = onChanged;
    this.host = host;
    this.updateDeps = { ...defaultUpdateDeps, ...updateDeps };
  }
  async onOpen() {
    this.closed = false;
    this.confirmingPath = null;
    this.updateViews.clear();
    await this.render();
  }
  // The only place the modal draws. Every state change (delete, enable/disable,
  // confirm prompts) updates state and calls this again.
  async render() {
    var _a, _b;
    const token = ++this.renderToken;
    const skills = await this.scan();
    const refs = await this.loadManifestRefs(skills);
    if (token !== this.renderToken)
      return;
    this.manifestRefs = refs;
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("gstack-manage-skills-modal");
    contentEl.createEl("h2", { text: "Installed skills" });
    contentEl.createEl("p", {
      text: `Custom skills under ${AGENT_FOLDER3}/. Built-in skills (research, plan, etc.) aren't listed \u2014 they're embedded in the plugin.`,
      cls: "gstack-manage-skills-desc"
    });
    const status = contentEl.createEl("p", { cls: "gstack-manage-skills-status" });
    const listEl = contentEl.createDiv({ cls: "gstack-manage-skills-list" });
    if (skills.length === 0) {
      status.textContent = `No custom skills installed. Drop a SKILL.md into ${AGENT_FOLDER3}/ or import one via "ogstack: Import skill from GitHub".`;
      return;
    }
    const disabled = this.disabledSet();
    const offCount = skills.filter((s) => disabled.has(s.name)).length;
    status.textContent = `${skills.length} skill${skills.length === 1 ? "" : "s"}` + (offCount > 0 ? ` \xB7 ${offCount} disabled` : "");
    const groups = /* @__PURE__ */ new Map();
    for (const s of skills) {
      const list = (_a = groups.get(s.group)) != null ? _a : [];
      list.push(s);
      groups.set(s.group, list);
    }
    const groupNames = [...groups.keys()].sort((a, b) => {
      if (a === AGENT_FOLDER3)
        return -1;
      if (b === AGENT_FOLDER3)
        return 1;
      return a.localeCompare(b);
    });
    for (const g of groupNames) {
      const label = g === AGENT_FOLDER3 ? `${AGENT_FOLDER3}/` : `${g}/`;
      listEl.createEl("h4", { text: label, cls: "gstack-manage-skills-group" });
      for (const skill of (_b = groups.get(g)) != null ? _b : [])
        this.renderRow(listEl, skill, disabled.has(skill.name));
    }
  }
  renderRow(parent, skill, isDisabled) {
    var _a;
    const row = parent.createDiv({ cls: "gstack-manage-skills-item" });
    const info = row.createDiv({ cls: "gstack-manage-skills-info" });
    const nameEl = info.createDiv({ cls: "gstack-manage-skills-name" });
    nameEl.createSpan({ text: skill.name });
    if (skill.agent)
      nameEl.createSpan({ text: " agent", cls: "gstack-manage-skills-tag" });
    if (skill.version)
      nameEl.createSpan({ text: ` v${skill.version}`, cls: "gstack-manage-skills-tag" });
    if (isDisabled)
      nameEl.createSpan({ text: " disabled", cls: "gstack-manage-skills-tag" });
    if (skill.shadowed) {
      nameEl.createSpan({ text: " not loaded", cls: "gstack-manage-skills-tag" });
    } else if (skill.duplicates.length > 0) {
      nameEl.createSpan({ text: " duplicate name", cls: "gstack-manage-skills-tag" });
    }
    info.createEl("div", { text: skill.description, cls: "gstack-manage-skills-desc-line" });
    info.createEl("div", { text: skill.filePath, cls: "gstack-manage-skills-path" });
    if (skill.source) {
      info.createEl("div", { text: `Source: ${skill.source}`, cls: "gstack-manage-skills-path" });
    }
    if (skill.shadowed && skill.shadowedBy) {
      info.createEl("div", {
        text: `Ignored: the name "${skill.name}" is already used by ${skill.shadowedBy}. Rename it in the frontmatter to load both.`,
        cls: "gstack-manage-skills-path"
      });
    } else if (skill.duplicates.length > 0) {
      info.createEl("div", {
        text: `Also declared by: ${skill.duplicates.join(", ")}`,
        cls: "gstack-manage-skills-path"
      });
    }
    const ref = this.manifestRefs.get(skill.filePath);
    const view = this.updateViews.get(skill.filePath);
    if (ref && view && this.confirmingPath !== skill.filePath) {
      this.renderUpdatePanel(row, info, skill, ref, view);
      return;
    }
    if (this.confirmingPath === skill.filePath) {
      const target = (_a = skill.folderPath) != null ? _a : skill.filePath;
      info.createEl("div", {
        text: `Delete "${skill.name}"? This removes ${target} from your vault and can't be undone from inside ogstack.`,
        cls: "gstack-manage-skills-desc-line"
      });
      const actions2 = row.createDiv({ cls: "gstack-manage-skills-actions" });
      const yes = actions2.createEl("button", { text: "Confirm delete", cls: "gstack-manage-skills-btn mod-warning" });
      yes.setAttribute("aria-label", `Confirm delete ${skill.name}`);
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        await this.deleteSkill(skill);
        this.confirmingPath = null;
        await this.render();
      });
      const no = actions2.createEl("button", { text: "Cancel", cls: "gstack-manage-skills-btn" });
      no.addEventListener("click", async () => {
        this.confirmingPath = null;
        await this.render();
      });
      return;
    }
    const actions = row.createDiv({ cls: "gstack-manage-skills-actions" });
    if (this.host) {
      const toggleBtn = actions.createEl("button", {
        text: isDisabled ? "Enable" : "Disable",
        cls: "gstack-manage-skills-btn"
      });
      toggleBtn.setAttribute("aria-label", `${isDisabled ? "Enable" : "Disable"} ${skill.name}`);
      toggleBtn.addEventListener("click", async () => {
        toggleBtn.disabled = true;
        await this.setDisabled(skill.name, !isDisabled);
        await this.render();
      });
    }
    if (ref) {
      const checkBtn = actions.createEl("button", { text: "Check for updates", cls: "gstack-manage-skills-btn" });
      checkBtn.setAttribute("aria-label", `Check for updates to ${skill.name}`);
      checkBtn.addEventListener("click", async () => {
        await this.runCheck(skill, ref);
      });
    }
    const openBtn = actions.createEl("button", { text: "Open", cls: "gstack-manage-skills-btn" });
    openBtn.setAttribute("aria-label", `Open ${skill.name} SKILL.md`);
    openBtn.addEventListener("click", () => {
      this.app.workspace.openLinkText(skill.filePath, "", true);
      this.close();
    });
    const delBtn = actions.createEl("button", { text: "Delete", cls: "gstack-manage-skills-btn mod-warning" });
    delBtn.setAttribute("aria-label", `Delete ${skill.name}`);
    delBtn.addEventListener("click", async () => {
      this.confirmingPath = skill.filePath;
      await this.render();
    });
  }
  // Which skills have a manifest entry. Manifests are read once per folder per render.
  async loadManifestRefs(skills) {
    const out = /* @__PURE__ */ new Map();
    const cache = /* @__PURE__ */ new Map();
    for (const s of skills) {
      try {
        const ref = await findManifestFor(this.app.vault.adapter, s.filePath, cache);
        if (ref)
          out.set(s.filePath, ref);
      } catch (e) {
      }
    }
    return out;
  }
  async runCheck(skill, ref) {
    this.updateViews.set(skill.filePath, { kind: "checking" });
    await this.render();
    const result = await checkSkillUpdate(this.app, ref, this.updateDeps);
    if (this.closed)
      return;
    this.updateViews.set(skill.filePath, { kind: "result", result });
    await this.render();
  }
  async runApply(skill, ref, update) {
    this.updateViews.set(skill.filePath, { kind: "applying" });
    await this.render();
    try {
      await applySkillUpdate(this.app, ref, update, this.updateDeps);
      if (this.closed)
        return;
      this.updateViews.set(skill.filePath, {
        kind: "done",
        message: `Updated to commit ${update.commit.slice(0, 7)}.`
      });
      this.onChanged();
    } catch (err2) {
      if (this.closed)
        return;
      this.updateViews.set(skill.filePath, {
        kind: "result",
        result: { kind: "error", message: `could not update: ${err2.message}` }
      });
    }
    await this.render();
  }
  renderUpdatePanel(row, info, skill, ref, view) {
    const panel = info.createDiv({ cls: "gstack-manage-skills-update" });
    const actions = row.createDiv({ cls: "gstack-manage-skills-actions" });
    const close = (label) => {
      const b = actions.createEl("button", { text: label, cls: "gstack-manage-skills-btn" });
      b.addEventListener("click", async () => {
        this.updateViews.delete(skill.filePath);
        await this.render();
      });
    };
    if (view.kind === "checking") {
      panel.createEl("div", { text: "Checking GitHub\u2026", cls: "gstack-manage-skills-desc-line" });
      return;
    }
    if (view.kind === "applying") {
      panel.createEl("div", { text: "Updating\u2026", cls: "gstack-manage-skills-desc-line" });
      return;
    }
    if (view.kind === "done") {
      panel.createEl("div", { text: view.message, cls: "gstack-manage-skills-desc-line" });
      close("Done");
      return;
    }
    const r = view.result;
    if (r.kind === "available") {
      panel.createEl("div", {
        text: `Update available: commit ${ref.entry.commit.slice(0, 7)} to ${r.commit.slice(0, 7)} (+${r.added} -${r.removed} lines). Review the changes; nothing is written until you confirm.`,
        cls: "gstack-manage-skills-desc-line"
      });
      if (r.locallyEdited) {
        panel.createEl("div", {
          text: "Warning: you have edited this skill since it was installed. Updating replaces your edits with the downloaded version.",
          cls: "gstack-manage-skills-warning"
        });
      }
      const pre = panel.createEl("pre", { cls: "gstack-manage-skills-diff" });
      for (const line of r.diff.split("\n")) {
        const kind = line.startsWith("@@") ? "hunk" : line.startsWith("+++") || line.startsWith("---") ? "meta" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "ctx";
        pre.createEl("div", { text: line, cls: `gstack-diff-line gstack-diff-${kind}` });
      }
      const apply = actions.createEl("button", {
        text: r.locallyEdited ? "Overwrite my edits and update" : "Apply update",
        cls: r.locallyEdited ? "gstack-manage-skills-btn mod-warning" : "gstack-manage-skills-btn mod-cta"
      });
      apply.setAttribute("aria-label", `Apply update to ${skill.name}`);
      apply.addEventListener("click", async () => {
        apply.disabled = true;
        await this.runApply(skill, ref, r);
      });
      close("Cancel");
      return;
    }
    let msg;
    if (r.kind === "up-to-date") {
      msg = `Up to date with commit ${r.commit.slice(0, 7)}.` + (r.locallyEdited ? " (Your copy has been edited, but it matches that version.)" : "");
    } else if (r.kind === "no-target") {
      msg = "This skill's source has no pinned version to compare against, so there is nothing to update to.";
    } else if (r.kind === "missing-upstream") {
      msg = `The skill no longer exists at commit ${r.commit.slice(0, 7)} upstream. Your copy was left alone.`;
    } else {
      msg = `Could not check: ${r.message}`;
    }
    panel.createEl("div", { text: msg, cls: "gstack-manage-skills-desc-line" });
    close("Close");
  }
  disabledSet() {
    var _a, _b;
    const list = (_b = (_a = this.host) == null ? void 0 : _a.settings) == null ? void 0 : _b.disabledSkills;
    return new Set(Array.isArray(list) ? list : []);
  }
  async setDisabled(name, off) {
    var _a, _b;
    if (!this.host)
      return;
    const next = this.disabledSet();
    if (off)
      next.add(name);
    else
      next.delete(name);
    this.host.settings.disabledSkills = [...next].sort();
    try {
      await ((_b = (_a = this.host).saveSettings) == null ? void 0 : _b.call(_a));
    } catch (err2) {
      new import_obsidian21.Notice(`ogstack: could not save the skill setting \u2014 ${err2.message}`);
    }
    this.onChanged();
  }
  // Lists every skill the loader would see: nested bundles included, to the loader's depth.
  async scan() {
    var _a;
    const adapter = this.app.vault.adapter;
    if (!await adapter.exists(AGENT_FOLDER3))
      return [];
    const paths = await listSkillFiles(this.app);
    const parsed = [];
    for (const filePath of paths) {
      try {
        const content = await adapter.read(filePath);
        const skill = parseSKILL(content, filePath);
        if (!skill)
          continue;
        parsed.push({
          path: filePath,
          name: skill.name,
          description: skill.description,
          agent: skill.agent,
          version: skill.version,
          source: skill.source
        });
      } catch (e) {
      }
    }
    const { collisions } = resolveDuplicates(parsed);
    const builtinNames = /* @__PURE__ */ new Set();
    for (const b of BUILTIN_SKILL_FILES) {
      const s = parseSKILL(b.content, b.name);
      if (s)
        builtinNames.add(s.name);
    }
    const out = [];
    for (const p of parsed) {
      const paths2 = (_a = collisions.get(p.name)) != null ? _a : [];
      const winner = paths2[0];
      const conflictsBuiltin = builtinNames.has(p.name);
      const shadowed = conflictsBuiltin || paths2.length > 1 && winner !== p.path;
      const shadowedBy = conflictsBuiltin ? "a built-in skill" : shadowed ? winner : null;
      let folderPath = null;
      if (basename2(p.path).toLowerCase() === "skill.md") {
        const dir = dirname2(p.path);
        const sharesFolder = parsed.some((o) => o.path !== p.path && o.path.startsWith(dir + "/"));
        if (dir !== AGENT_FOLDER3 && dir.startsWith(AGENT_FOLDER3 + "/") && !sharesFolder)
          folderPath = dir;
      }
      const container = dirname2(folderPath != null ? folderPath : p.path);
      out.push({
        filePath: p.path,
        folderPath,
        name: p.name,
        description: p.description,
        agent: p.agent,
        version: p.version,
        source: p.source,
        group: container,
        duplicates: paths2.filter((x) => x !== p.path),
        shadowed,
        shadowedBy
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name) || a.filePath.localeCompare(b.filePath));
    return out;
  }
  async deleteSkill(skill) {
    const adapter = this.app.vault.adapter;
    try {
      if (skill.folderPath) {
        await adapter.rmdir(skill.folderPath, true);
      } else {
        await adapter.remove(skill.filePath);
      }
      new import_obsidian21.Notice(`ogstack: deleted ${skill.name}`);
      this.onChanged();
    } catch (err2) {
      new import_obsidian21.Notice(`ogstack: could not delete ${skill.name} \u2014 ${err2.message}`);
    }
  }
  onClose() {
    this.closed = true;
    this.renderToken++;
    this.contentEl.empty();
  }
};

// src/skill-lint.ts
var import_obsidian22 = require("obsidian");
var PROBLEM_MESSAGES = {
  "no-frontmatter": {
    code: "no-frontmatter",
    message: "No frontmatter block: the file must start with a --- line and close it with another ---."
  },
  "invalid-yaml": {
    code: "invalid-yaml",
    message: "The frontmatter is not valid YAML (bad key, unterminated quote, unclosed list or duplicate key)."
  },
  "missing-name": { code: "missing-name", message: "Frontmatter is missing the required `name`." },
  "missing-description": { code: "missing-description", message: "Frontmatter is missing the required `description`." }
};
function resolveApp(target) {
  return "app" in target && target.app ? target.app : target;
}
async function lintSkills(target) {
  var _a;
  const app = resolveApp(target);
  const issues = [];
  if (!await app.vault.adapter.exists(CUSTOM_SKILLS_FOLDER))
    return issues;
  const builtinNames = /* @__PURE__ */ new Set();
  for (const b of BUILTIN_SKILL_FILES) {
    const s = parseSKILL(b.content, b.name);
    if (s)
      builtinNames.add(s.name);
  }
  const parsed = [];
  for (const path of await listSkillFiles(app)) {
    let content;
    try {
      content = await app.vault.adapter.read(path);
    } catch (e) {
      issues.push({ path, severity: "error", code: "unreadable", message: `Could not read the file: ${e.message}` });
      continue;
    }
    const problems = diagnoseFrontmatter(content);
    for (const p of problems) {
      const { code, message } = PROBLEM_MESSAGES[p];
      issues.push({ path, severity: "error", code, message });
    }
    if (problems.length > 0)
      continue;
    const skill = parseSKILL(content, path);
    if (!skill)
      continue;
    parsed.push({ name: skill.name, path });
    if (!isSafeSkillName(skill.name)) {
      issues.push({
        path,
        skill: skill.name,
        severity: "error",
        code: "unsafe-name",
        message: `The name "${skill.name}" is not a safe command id (letters, digits, - and _, max 40, starting with a letter or digit); the skill will not load.`
      });
    }
    if (!skill.systemPrompt.includes("{{VAULT_CONTEXT}}")) {
      issues.push({
        path,
        skill: skill.name,
        severity: "info",
        code: "missing-vault-context",
        message: "No {{VAULT_CONTEXT}} placeholder: note context is appended after the prompt instead of placed where you want it."
      });
    }
    if (hasEmptyToolSet(skill)) {
      issues.push({
        path,
        skill: skill.name,
        severity: "error",
        code: "empty-tool-set",
        message: `allowed-tools (${((_a = skill.allowedTools) != null ? _a : []).join(", ")}) match no ogstack tool, so the skill runs with no tools.`
      });
    } else {
      const unknown = unknownToolNames(skill);
      if (unknown.length > 0) {
        issues.push({
          path,
          skill: skill.name,
          severity: "warning",
          code: "unknown-tools",
          message: `allowed-tools has names that are not ogstack tools and are ignored: ${unknown.join(", ")}.`
        });
      }
    }
  }
  const { collisions } = resolveDuplicates(parsed);
  for (const [name, paths] of collisions) {
    for (const path of paths.slice(1)) {
      issues.push({
        path,
        skill: name,
        severity: "error",
        code: "duplicate-name",
        message: `The name "${name}" is also used by ${paths[0]}, which wins; this file is ignored.`
      });
    }
  }
  for (const p of parsed) {
    if (builtinNames.has(p.name)) {
      issues.push({
        path: p.path,
        skill: p.name,
        severity: "error",
        code: "builtin-conflict",
        message: `The name "${p.name}" is used by a built-in skill; this file is ignored. Rename it in the frontmatter.`
      });
    }
  }
  const rank = { error: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.path.localeCompare(b.path));
}
function formatLintReport(issues) {
  if (issues.length === 0)
    return "ogstack: no skill problems found.";
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  const head = `ogstack skill lint: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}, ${issues.length - errors - warnings} note${issues.length - errors - warnings === 1 ? "" : "s"}`;
  return [head, ...issues.map((i) => `${i.severity.toUpperCase()} ${i.path}: ${i.message}`)].join("\n");
}
var SkillLintModal = class extends import_obsidian22.Modal {
  constructor(app, issues) {
    super(app);
    this.issues = issues;
  }
  onOpen() {
    var _a;
    const { contentEl } = this;
    contentEl.addClass("gstack-manage-skills-modal");
    contentEl.createEl("h2", { text: "Skill check" });
    if (this.issues.length === 0) {
      contentEl.createEl("p", { text: "No skill problems found.", cls: "gstack-manage-skills-status" });
      return;
    }
    contentEl.createEl("p", {
      text: formatLintReport(this.issues).split("\n")[0],
      cls: "gstack-manage-skills-status"
    });
    const list = contentEl.createDiv({ cls: "gstack-manage-skills-list" });
    for (const issue of this.issues) {
      const row = list.createDiv({ cls: "gstack-manage-skills-item" });
      const info = row.createDiv({ cls: "gstack-manage-skills-info" });
      const nameEl = info.createDiv({ cls: "gstack-manage-skills-name" });
      nameEl.createSpan({ text: (_a = issue.skill) != null ? _a : issue.path });
      nameEl.createSpan({ text: ` ${issue.severity}`, cls: "gstack-manage-skills-tag" });
      info.createEl("div", { text: issue.message, cls: "gstack-manage-skills-desc-line" });
      info.createEl("div", { text: issue.path, cls: "gstack-manage-skills-path" });
    }
  }
  onClose() {
    this.contentEl.empty();
  }
};
async function runSkillLint(target) {
  const app = resolveApp(target);
  const issues = await lintSkills(app);
  try {
    new SkillLintModal(app, issues).open();
  } catch (e) {
    new import_obsidian22.Notice(formatLintReport(issues), 15e3);
  }
  return issues;
}

// src/main.ts
var SECRET_PREFIX = "ogstack-key-";
var SAVE_DEBOUNCE_MS = 500;
var STATUS_FLASH_MS = { done: 2500, error: 4e3 };
var GStackPlugin = class extends import_obsidian23.Plugin {
  constructor() {
    super(...arguments);
    this.settings = { ...DEFAULT_SETTINGS };
    this.chatStore = new ChatStore(this);
    this.skillLoader = null;
    this.bar = null;
    this.statusIndicator = null;
    this.activityState = "idle";
    this.activityTimer = null;
    // Single serialized writer for data.json (audit A33).
    this.saveChain = Promise.resolve();
    this.saveTimer = null;
    this.rawSaveData = async () => void 0;
    // Old versions kept chat sessions in data.json; ChatStore migrates them out of it.
    // Until it has, every write keeps them so nothing is lost.
    this.legacyChatSessions = null;
    this.secretCache = /* @__PURE__ */ new Map();
    this.secretBacked = /* @__PURE__ */ new Set();
  }
  async onload() {
    var _a, _b, _c;
    this.installSaveGuard();
    await this.loadSettings();
    this.addSettingTab(new GStackSettingTab(this.app, this));
    this.registerView(SIDEBAR_VIEW_TYPE2, (leaf) => new OgstackSidebarView(leaf, this));
    this.addRibbonIcon("wand-2", "ogstack", () => this.toggleSidebar());
    const pluginDir = (_a = this.manifest.dir) != null ? _a : `.obsidian/plugins/${this.manifest.id}`;
    this.skillLoader = createSkillLoader(
      this.app,
      pluginDir,
      (skill) => {
        const commandId = skill.name;
        this.addCommand({
          id: commandId,
          name: `gs: ${titleCase(skill.name)}`,
          callback: () => this.runSkillFromCommand(skill)
        });
        return () => {
          this.app.commands.removeCommand(`${this.manifest.id}:${commandId}`);
        };
      },
      this
    );
    this.statusIndicator = this.addStatusBarItem();
    this.statusIndicator.style.display = "none";
    this.statusIndicator.addClass("gstack-statusbar-clickable");
    (_c = (_b = this.statusIndicator).setAttribute) == null ? void 0 : _c.call(_b, "aria-label", "Open the ogstack chat");
    this.registerDomEvent(this.statusIndicator, "click", () => {
      void this.openSidebar();
    });
    this.bar = new BarChat({
      app: this.app,
      plugin: this,
      settings: this.settings,
      getSkills: () => this.getSkills(),
      chatStore: this.chatStore,
      onStreamingChange: (streaming, label) => {
        if (streaming && this.bar && !this.bar.isVisible()) {
          this.setActivity("streaming", label);
        } else if (!streaming && this.activityState === "streaming") {
          this.setActivity("idle");
        }
      },
      openSidebar: async (id) => {
        var _a2, _b2, _c2;
        await this.openSidebar();
        const v = (_a2 = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE2)[0]) == null ? void 0 : _a2.view;
        if (!v)
          return;
        if (id) {
          await v.openSession(id);
        } else {
          const f = this.app.workspace.getActiveFile();
          await v.openForNote((_b2 = f == null ? void 0 : f.path) != null ? _b2 : "", (_c2 = f == null ? void 0 : f.basename) != null ? _c2 : "Chat");
        }
      },
      initialGeometry: this.settings.barGeometry,
      onSaveGeometry: (geom) => {
        this.settings.barGeometry = geom;
        this.scheduleSaveSettings();
      }
    });
    this.addCommand({
      id: "show-ai-bar",
      name: "Show AI bar",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "Space" }],
      callback: () => {
        var _a2;
        return (_a2 = this.bar) == null ? void 0 : _a2.focusInput();
      }
    });
    this.addCommand({
      id: "import-skill",
      name: "Import skill from GitHub",
      callback: () => {
        new ImportSkillModal(this.app, () => {
          var _a2;
          (_a2 = this.skillLoader) == null ? void 0 : _a2.loadAll();
        }).open();
      }
    });
    this.addCommand({
      id: "manage-skills",
      name: "Manage installed skills",
      callback: () => {
        new ManageSkillsModal(this.app, () => {
          var _a2;
          (_a2 = this.skillLoader) == null ? void 0 : _a2.loadAll();
        }, this).open();
      }
    });
    this.addCommand({
      id: "lint-skills",
      name: "Check skills for problems",
      callback: () => {
        void runSkillLint(this);
      }
    });
    this.addCommand({
      id: "install-gstack-skills",
      name: "Install gstack skills (optional)",
      callback: () => {
        void this.installGstackSkills();
      }
    });
    this.app.workspace.onLayoutReady(() => {
      void this.onStartupReady();
    });
  }
  async onStartupReady() {
    var _a;
    try {
      await this.chatStore.load();
    } catch (err2) {
      console.warn("ogstack: could not load chat history", err2);
    }
    registerChatStoreEvents(this);
    try {
      await ((_a = this.skillLoader) == null ? void 0 : _a.loadAll());
    } catch (err2) {
      console.warn("ogstack: could not load skills", err2);
    }
    if (!this.settings.hasSeenWelcome) {
      await this.createGettingStartedNote();
      new WelcomeModal(this.app, this).open();
    }
  }
  // Write `Welcome to ogstack.md` at the vault root the first time the plugin
  // loads. Idempotent — if the file already exists (re-installed, user kept
  // their old vault) we don't overwrite their copy. After write, opens the
  // note in the active leaf so the user immediately sees something useful.
  async createGettingStartedNote() {
    const fileName = "Welcome to ogstack.md";
    const exists = await this.app.vault.adapter.exists(fileName);
    if (exists)
      return;
    try {
      await this.app.vault.create(fileName, GETTING_STARTED_NOTE);
      const file = this.app.vault.getAbstractFileByPath(fileName);
      if (file && "extension" in file) {
        await this.app.workspace.getLeaf(false).openFile(file);
      }
    } catch (e) {
    }
  }
  // Opt-in install of the pinned gstack skills: fetch the file list, show it, and
  // install only after the user confirms.
  async installGstackSkills() {
    let plan;
    try {
      plan = await fetchGstackPlan();
    } catch (e) {
      new import_obsidian23.Notice("ogstack: could not reach GitHub to list the gstack skills. Check your connection and try again.");
      return;
    }
    if (plan.entries.length === 0) {
      new import_obsidian23.Notice("ogstack: no installable gstack skills were found.");
      return;
    }
    const summary = describeGstackInstall(plan);
    const preview = {
      source: `github.com/${GSTACK_REPO.owner}/${GSTACK_REPO.repo} @ ${GSTACK_PINNED_SHA.slice(0, 7)} (pinned commit; every file is checked against its hash and refused if it differs; a manifest of SHA-256 hashes is saved beside the skills)`,
      folder: GSTACK_FOLDER,
      names: plan.entries.map((e) => e.name),
      skippedCount: plan.skipped,
      summary
    };
    new InstallSkillsModal(this.app, preview, (confirmed) => {
      if (confirmed)
        void this.runGstackInstall(plan);
    }).open();
  }
  async runGstackInstall(plan) {
    var _a;
    new import_obsidian23.Notice(`ogstack: installing ${plan.entries.length} skills\u2026`);
    const { written, skipped, mismatched, files } = await writeGstackSkills(this.app, plan.entries);
    let manifestFailed = false;
    try {
      await saveGstackManifest(this.app, files);
    } catch (e) {
      manifestFailed = true;
    }
    this.settings.gstackSkillsWritten = true;
    await this.saveSettings();
    await ((_a = this.skillLoader) == null ? void 0 : _a.loadAll());
    new import_obsidian23.Notice(
      `ogstack: ${written} gstack skill${written === 1 ? "" : "s"} installed to ${GSTACK_FOLDER}/` + (skipped > 0 ? ` (${skipped} skipped: already present or failed validation)` : "")
    );
    if (mismatched.length > 0) {
      const many = mismatched.length === 1;
      new import_obsidian23.Notice(
        `ogstack: ${mismatched.length} file${many ? "" : "s"} did not match the expected hash and ${many ? "was" : "were"} not installed: ${mismatched.slice(0, 3).join(", ")}${mismatched.length > 3 ? "\u2026" : ""}`
      );
    }
    if (manifestFailed) {
      new import_obsidian23.Notice("ogstack: skills were installed but the manifest could not be written, so update checks will not be offered for them.");
    }
  }
  onunload() {
    var _a, _b;
    if (this.activityTimer)
      clearTimeout(this.activityTimer);
    void this.flushSettings();
    (_a = this.skillLoader) == null ? void 0 : _a.destroy();
    (_b = this.bar) == null ? void 0 : _b.destroy();
  }
  getSkills() {
    var _a, _b;
    return (_b = (_a = this.skillLoader) == null ? void 0 : _a.getRegisteredSkills()) != null ? _b : /* @__PURE__ */ new Map();
  }
  async runSkillFromCommand(skill) {
    var _a;
    if (skill.autoInsert && skill.mode !== "interactive") {
      await runSkill(skill, this.app, this.settings, (_a = this.bar) != null ? _a : void 0, { plugin: this });
      return;
    }
    if (this.bar) {
      await this.bar.runSkill(skill);
    }
  }
  // ── Status bar activity (audit A86) ──────────────────────────────
  // Chat windows call this: "streaming" while a reply is in flight, "done"/"error"
  // flash briefly, "idle" hides the indicator.
  setActivity(state, label) {
    if (this.activityTimer) {
      clearTimeout(this.activityTimer);
      this.activityTimer = null;
    }
    this.activityState = state;
    if (state === "idle") {
      this.hideIndicator();
      return;
    }
    if (state === "streaming") {
      this.showStreamingIndicator(label != null ? label : "Thinking\u2026");
      return;
    }
    this.showFlash(state === "done" ? "\u2713 ogstack: reply ready" : "\u2715 ogstack: something went wrong", state);
    this.activityTimer = setTimeout(() => {
      this.activityTimer = null;
      if (this.activityState === state)
        this.setActivity("idle");
    }, STATUS_FLASH_MS[state]);
  }
  getActivity() {
    return this.activityState;
  }
  showStreamingIndicator(label) {
    if (!this.statusIndicator)
      return;
    this.statusIndicator.style.display = "";
    this.statusIndicator.empty();
    const wrap = this.statusIndicator.createSpan({ cls: "gstack-statusbar-streaming" });
    wrap.createSpan({ cls: "dot" });
    wrap.createSpan({ cls: "dot" });
    wrap.createSpan({ cls: "dot" });
    wrap.createSpan({ text: ` ${label}` });
  }
  hideStreamingIndicator() {
    this.setActivity("idle");
  }
  showFlash(text, state) {
    if (!this.statusIndicator)
      return;
    this.statusIndicator.style.display = "";
    this.statusIndicator.empty();
    this.statusIndicator.createSpan({ cls: `gstack-statusbar-${state}`, text });
  }
  hideIndicator() {
    if (!this.statusIndicator)
      return;
    this.statusIndicator.style.display = "none";
    this.statusIndicator.empty();
  }
  async openSidebar() {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE2);
    if (existing.length > 0) {
      this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (leaf) {
      await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE2, active: true });
      this.app.workspace.revealLeaf(leaf);
    }
  }
  async toggleSidebar() {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE2);
    if (existing.length > 0) {
      existing[0].detach();
      return;
    }
    await this.openSidebar();
  }
  // ── Settings persistence (audit A33, A70) ────────────────────────
  async loadSettings() {
    const raw = await this.loadData();
    this.legacyChatSessions = raw && Array.isArray(raw.chatSessions) && raw.chatSessions.length > 0 ? raw.chatSessions : null;
    this.settings = normalizeLegacyScout(migrateSettings(raw));
    delete this.settings.chatSessions;
    if (raw && raw.keysInSecretStorage === void 0 && this.anySecretStored()) {
      this.settings.keysInSecretStorage = true;
    }
    if (this.hydrateSecrets())
      void this.saveSettings();
  }
  anySecretStored() {
    const store = this.secretStorage();
    if (!store)
      return false;
    return this.secretSlots().some((slot) => {
      try {
        const v = store.getSecret(slot.id);
        return typeof v === "string" && v !== "";
      } catch (e) {
        return false;
      }
    });
  }
  // Obsidian's secret storage, when this runtime has it. Absent on older versions.
  secretStorage() {
    const s = this.app.secretStorage;
    return s && typeof s.getSecret === "function" && typeof s.setSecret === "function" ? s : null;
  }
  // True when this Obsidian offers secret storage to plugins at all.
  secretStorageAvailable() {
    return this.secretStorage() !== null;
  }
  // True when keys are actually kept in secret storage: the user switched it on and the
  // runtime has it. Otherwise keys are saved in data.json.
  usesSecretStorage() {
    return this.settings.keysInSecretStorage === true && this.secretStorage() !== null;
  }
  // With the switch on: how many keys could not be stored and so remain in data.json.
  keysLeftInFile() {
    if (!this.usesSecretStorage())
      return 0;
    return this.secretSlots().filter((slot) => slot.get() !== "" && !this.secretBacked.has(slot.id)).length;
  }
  // Turn secure key storage on or off, moving the keys both ways. Nothing is deleted
  // before the other side holds it: on, keys go into storage first and data.json is
  // rewritten without them; off, data.json is rewritten with the keys first and the
  // stored copies are cleared after.
  async setKeysInSecretStorage(on) {
    const store = this.secretStorage();
    if (on) {
      if (!store)
        return { ok: false, failed: 0 };
      this.settings.keysInSecretStorage = true;
      this.hydrateSecrets(true);
      await this.saveSettings();
      return { ok: true, failed: this.keysLeftInFile() };
    }
    this.settings.keysInSecretStorage = false;
    await this.saveSettings();
    let failed = 0;
    if (store) {
      for (const slot of this.secretSlots()) {
        if (!this.secretBacked.has(slot.id) && !this.secretCache.has(slot.id))
          continue;
        try {
          store.setSecret(slot.id, "");
        } catch (e) {
          failed++;
        }
      }
    }
    this.secretBacked.clear();
    this.secretCache.clear();
    return { ok: true, failed };
  }
  secretSlots() {
    const s = this.settings;
    const slots = PROVIDER_IDS.map((p) => ({
      id: `${SECRET_PREFIX}${p}`,
      get: () => {
        var _a;
        return (_a = s.apiKeys[p]) != null ? _a : "";
      },
      set: (v) => {
        s.apiKeys[p] = v;
      }
    }));
    slots.push({
      id: `${SECRET_PREFIX}scout`,
      get: () => {
        var _a;
        return (_a = s.scoutApiKey) != null ? _a : "";
      },
      set: (v) => {
        s.scoutApiKey = v;
      }
    });
    return slots;
  }
  // Fill in-memory keys from secret storage. Returns true when keys found in
  // data.json were moved into storage, so the caller should save to scrub the file.
  // `preferMemory` (switching the mode on): a key already in memory wins over an older
  // stored copy.
  hydrateSecrets(preferMemory = false) {
    const store = this.usesSecretStorage() ? this.secretStorage() : null;
    if (!store)
      return false;
    let migrated = false;
    for (const slot of this.secretSlots()) {
      try {
        const stored = store.getSecret(slot.id);
        if (typeof stored === "string" && stored !== "" && !(preferMemory && slot.get() !== "" && slot.get() !== stored)) {
          slot.set(stored);
          this.secretCache.set(slot.id, stored);
          this.secretBacked.add(slot.id);
        } else if (slot.get() !== "") {
          store.setSecret(slot.id, slot.get());
          this.secretCache.set(slot.id, slot.get());
          this.secretBacked.add(slot.id);
          migrated = true;
        }
      } catch (e) {
      }
    }
    return migrated;
  }
  // What actually goes to disk: current settings, minus legacy fields and minus any
  // key that lives in secret storage.
  diskSnapshot() {
    const out = { ...this.settings, apiKey: "", model: "" };
    const store = this.usesSecretStorage() ? this.secretStorage() : null;
    const apiKeys = { ...this.settings.apiKeys };
    let scoutApiKey = this.settings.scoutApiKey;
    if (store) {
      for (const slot of this.secretSlots()) {
        const value = slot.get();
        try {
          if (this.secretCache.get(slot.id) !== value) {
            if (value !== "" || this.secretCache.has(slot.id))
              store.setSecret(slot.id, value);
            this.secretCache.set(slot.id, value);
          }
          this.secretBacked.add(slot.id);
        } catch (e) {
          this.secretBacked.delete(slot.id);
        }
      }
      for (const p of PROVIDER_IDS) {
        if (this.secretBacked.has(`${SECRET_PREFIX}${p}`) && apiKeys[p] !== void 0)
          apiKeys[p] = "";
      }
      if (this.secretBacked.has(`${SECRET_PREFIX}scout`))
        scoutApiKey = "";
    }
    out.apiKeys = apiKeys;
    out.scoutApiKey = scoutApiKey;
    if (this.legacyChatSessions)
      out.chatSessions = this.legacyChatSessions;
    return out;
  }
  enqueue(task) {
    const run = this.saveChain.then(task);
    this.saveChain = run.catch(() => void 0);
    return run;
  }
  // data.json has exactly one writer. Anything that calls this.saveData (for example
  // ChatStore clearing migrated sessions) goes through the same queue, and the
  // in-memory settings always win over whatever the caller passed.
  installSaveGuard() {
    const raw = this.saveData.bind(this);
    this.rawSaveData = raw;
    this.saveData = (data) => this.enqueue(async () => {
      const external = data && typeof data === "object" ? data : {};
      if (!("chatSessions" in external))
        this.legacyChatSessions = null;
      await raw({ ...external, ...this.diskSnapshot() });
    });
  }
  saveSettings() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    return this.enqueue(async () => {
      var _a;
      await this.rawSaveData(this.diskSnapshot());
      (_a = this.bar) == null ? void 0 : _a.updateSettings(this.settings);
    });
  }
  // Typing and slider drags: apply to the bar now, write to disk after a pause.
  scheduleSaveSettings() {
    var _a;
    (_a = this.bar) == null ? void 0 : _a.updateSettings(this.settings);
    if (this.saveTimer)
      clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveSettings();
    }, SAVE_DEBOUNCE_MS);
  }
  async flushSettings() {
    if (this.saveTimer) {
      await this.saveSettings();
      return;
    }
    await this.saveChain;
  }
};
function titleCase(s) {
  return s.split(/[-_\s]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
