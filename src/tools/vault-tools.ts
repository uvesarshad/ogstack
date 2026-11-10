import { App, TFile } from "obsidian";
import { isExcluded, PrivacySettings } from "../privacy";
import { hasHiddenSegment, isInsideFolder, normaliseVaultPath } from "./tool-paths";
import { gatedWrite, WriteConfirmInfo, WriteGateOptions } from "./write-gate";

export type { WriteConfirmInfo } from "./write-gate";

// AGENT SEE: docs/modules/agent-tools.md for tool list, write gate and caps.

// Tool-use schemas in the Anthropic shape. Each tool has a name, a description
// the model reads to decide when to call it, and a JSON schema for inputs.
// The same schema drives validateToolInput, so bounds declared here are enforced.
export interface ToolProperty {
  type: "string" | "integer";
  description: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, ToolProperty>;
    required: string[];
  };
}

// Hard caps on tool output sizes. The agent only gets so many tokens per round;
// a 50KB read_note dump from one rogue link consumes a chunk of the budget.
// Truncate with a marker so the model knows there's more if it needs to ask.
export const READ_NOTE_CHAR_CAP = 12_000;
export const SEARCH_VAULT_CHAR_CAP = 4_000;
export const GET_ACTIVE_NOTE_CHAR_CAP = 12_000;
export const LINKS_CHAR_CAP = 6_000;
// Upper bound on notes search_vault reads per call (newest first). Reads run in
// parallel chunks and stop as soon as enough matches are found.
export const SEARCH_VAULT_FILE_CAP = 5_000;
const SEARCH_READ_CHUNK = 25;
export const MAX_CONTENT_CHARS = 200_000;

const PATH_PROP: ToolProperty = {
  type: "string",
  description: "Path to the note relative to vault root, including .md extension.",
  minLength: 1,
  maxLength: 512,
};
const OFFSET_PROP: ToolProperty = {
  type: "integer",
  description: "Number of results to skip (for paging). Default 0.",
  minimum: 0,
  maximum: 100_000,
};
const FOLDER_PROP: ToolProperty = {
  type: "string",
  description: "Folder path relative to vault root (case-insensitive). Omit or pass empty string for the entire vault.",
  maxLength: 512,
};

export const VAULT_TOOLS: Record<string, ToolDefinition> = {
  read_note: {
    name: "read_note",
    description: "Read the full contents of a note from the vault. Returns the markdown text.",
    input_schema: { type: "object", properties: { path: PATH_PROP }, required: ["path"] },
  },
  write_note: {
    name: "write_note",
    description:
      "Create a new note or overwrite an existing one with the given content. Only .md notes inside the user's allowed write folders; the previous version is snapshotted and the user may be asked to confirm.",
    input_schema: {
      type: "object",
      properties: {
        path: PATH_PROP,
        content: {
          type: "string",
          description: "The full markdown content of the note.",
          minLength: 1,
          maxLength: MAX_CONTENT_CHARS,
        },
      },
      required: ["path", "content"],
    },
  },
  append_note: {
    name: "append_note",
    description:
      "Append content to the end of a note (creates it if missing). Same folder restrictions as write_note.",
    input_schema: {
      type: "object",
      properties: {
        path: PATH_PROP,
        content: { type: "string", description: "Markdown content to append.", minLength: 1, maxLength: MAX_CONTENT_CHARS },
      },
      required: ["path", "content"],
    },
  },
  list_notes: {
    name: "list_notes",
    description:
      "List markdown notes in a folder (or the whole vault), most recently modified first. Returns relative paths, one per line. Use offset/limit to page.",
    input_schema: {
      type: "object",
      properties: {
        folder: FOLDER_PROP,
        offset: OFFSET_PROP,
        limit: { type: "integer", description: "Max paths to return (1-500). Default 200.", minimum: 1, maximum: 500 },
      },
      required: [],
    },
  },
  search_vault: {
    name: "search_vault",
    description:
      "Search note paths and contents for a case-insensitive substring, newest notes first. Returns 'path: snippet' lines. Use offset/limit to page.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Substring to search for.", minLength: 1, maxLength: 200 },
        folder: FOLDER_PROP,
        offset: OFFSET_PROP,
        limit: { type: "integer", description: "Max matches to return (1-50). Default 20.", minimum: 1, maximum: 50 },
      },
      required: ["query"],
    },
  },
  get_active_note: {
    name: "get_active_note",
    description: "Return the path and contents of the note the user currently has open. Empty if no note is active.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  get_backlinks: {
    name: "get_backlinks",
    description: "List notes that link to the given note, with link counts, most links first.",
    input_schema: { type: "object", properties: { path: PATH_PROP }, required: ["path"] },
  },
  get_outgoing_links: {
    name: "get_outgoing_links",
    description: "List the notes the given note links to (resolved links), plus unresolved link names.",
    input_schema: { type: "object", properties: { path: PATH_PROP }, required: ["path"] },
  },
  get_tags: {
    name: "get_tags",
    description:
      "With a path: list the tags of that note. Without a path: list tags used across the vault with counts, most used first.",
    input_schema: {
      type: "object",
      properties: {
        path: { ...PATH_PROP, description: "Optional note path. Omit for vault-wide tag counts." },
        offset: OFFSET_PROP,
        limit: { type: "integer", description: "Max tags to return (1-500). Default 100.", minimum: 1, maximum: 500 },
      },
      required: [],
    },
  },
};

export const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set(["write_note", "append_note"]);
const ALL_TOOL_NAMES = Object.keys(VAULT_TOOLS);

function truncateWithMarker(content: string, cap: number, label = "note"): string {
  if (content.length <= cap) return content;
  return `${content.slice(0, cap)}\n\n[truncated: ${label} continues — ${content.length - cap} more chars]`;
}

// null / empty allow-list = every tool (existing skill semantics). Unknown
// names are dropped; the agent loop only executes names that survive here.
export function resolveTools(allowed: string[] | null): ToolDefinition[] {
  const names = !allowed || allowed.length === 0 ? ALL_TOOL_NAMES : allowed;
  const seen = new Set<string>();
  const out: ToolDefinition[] = [];
  for (const n of names) {
    const t = VAULT_TOOLS[n];
    if (t && !seen.has(n)) {
      seen.add(n);
      out.push(t);
    }
  }
  return out;
}

/**
 * Validate a tool input against its schema (audit A66). Returns an error
 * message, or null when valid. Unknown extra keys are ignored (never read).
 */
export function validateToolInput(name: string, input: unknown): string | null {
  const def = VAULT_TOOLS[name];
  if (!def) return `unknown tool "${name}"`;
  if (!input || typeof input !== "object" || Array.isArray(input)) return "tool input must be a JSON object";
  const obj = input as Record<string, unknown>;
  for (const req of def.input_schema.required) {
    if (obj[req] === undefined || obj[req] === null) return `missing required field "${req}"`;
  }
  for (const [key, prop] of Object.entries(def.input_schema.properties)) {
    const v = obj[key];
    if (v === undefined || v === null) continue;
    if (prop.type === "string") {
      if (typeof v !== "string") return `field "${key}" must be a string`;
      if (prop.minLength !== undefined && v.length < prop.minLength) return `field "${key}" must not be empty`;
      if (prop.maxLength !== undefined && v.length > prop.maxLength) {
        return `field "${key}" is too long (max ${prop.maxLength} characters)`;
      }
    } else if (prop.type === "integer") {
      if (typeof v !== "number" || !Number.isInteger(v)) return `field "${key}" must be an integer`;
      if (prop.minimum !== undefined && v < prop.minimum) return `field "${key}" must be at least ${prop.minimum}`;
      if (prop.maximum !== undefined && v > prop.maximum) return `field "${key}" must be at most ${prop.maximum}`;
    }
  }
  return null;
}

// ── Executors ────────────────────────────────────────────────────────

export interface ExecuteVaultToolOptions {
  // When false, write_note and append_note refuse to run and return an error
  // the agent surfaces back to the user. See settings.allowAgentWrites.
  allowWrites?: boolean;
  // When set, only these tool names may run (the skill's resolved allow-list).
  allowedToolNames?: string[];
  // Privacy (A32/A49): excluded notes are invisible to every tool.
  excludeFolders?: string[];
  excludeFrontmatterKey?: string;
  // Write gate (A50). Empty / missing = every write refused.
  allowedWriteFolders?: string[];
  confirmWrite?: (info: WriteConfirmInfo) => Promise<boolean>;
  snapshotFolder?: string;
  signal?: AbortSignal;
}

const WRITE_DISABLED_MSG =
  "ERROR: agent file writes are disabled. Enable Settings → ogstack → Agent safety → \"Allow agent file writes\" to grant write access.";

function notAccessible(path: string): string {
  return `ERROR: note not found or not accessible: ${path}`;
}

function optInt(v: unknown, dflt: number): number {
  return typeof v === "number" && Number.isInteger(v) ? v : dflt;
}

export async function executeVaultTool(
  app: App,
  name: string,
  input: Record<string, unknown>,
  options: ExecuteVaultToolOptions = {}
): Promise<string> {
  if (!Object.prototype.hasOwnProperty.call(VAULT_TOOLS, name)) return `ERROR: unknown tool "${name}"`;
  if (options.allowedToolNames && !options.allowedToolNames.includes(name)) {
    return `ERROR: tool "${name}" is not available to this skill`;
  }
  if (WRITE_TOOL_NAMES.has(name) && !(options.allowWrites ?? false)) return WRITE_DISABLED_MSG;
  const invalid = validateToolInput(name, input);
  if (invalid) return `ERROR: invalid input for ${name}: ${invalid}`;

  const privacy: PrivacySettings = {
    excludeFolders: options.excludeFolders,
    excludeFrontmatterKey: options.excludeFrontmatterKey,
  };
  const gate: WriteGateOptions = {
    ...privacy,
    allowedWriteFolders: options.allowedWriteFolders,
    confirmWrite: options.confirmWrite,
    snapshotFolder: options.snapshotFolder,
    signal: options.signal,
  };

  switch (name) {
    case "read_note":
      return await readNote(app, input.path, privacy);
    case "write_note":
      return await gatedWrite(app, "write", input.path, input.content as string, gate);
    case "append_note":
      return await gatedWrite(app, "append", input.path, input.content as string, gate);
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

// A note is visible to tools when it is markdown, not in a hidden folder and
// not excluded by the user's privacy rules.
function isVisible(app: App, file: TFile, privacy: PrivacySettings): boolean {
  if (file.extension !== "md") return false;
  if (hasHiddenSegment(file.path)) return false;
  return !isExcluded(app, file, privacy);
}

// Resolve a model-supplied path to a visible note, or null (callers return the
// neutral notAccessible error so excluded notes are indistinguishable from
// missing ones).
function resolveVisibleNote(app: App, raw: unknown, privacy: PrivacySettings): TFile | null {
  const r = normaliseVaultPath(raw);
  if (!r.ok) return null;
  const file = app.vault.getAbstractFileByPath(r.path);
  if (!(file instanceof TFile)) return null;
  return isVisible(app, file, privacy) ? file : null;
}

function visibleFiles(app: App, privacy: PrivacySettings, folder: string): TFile[] {
  return app.vault
    .getMarkdownFiles()
    .filter((f) => isInsideFolder(f.path, folder) && isVisible(app, f, privacy))
    .sort((a, b) => (b.stat?.mtime ?? 0) - (a.stat?.mtime ?? 0) || a.path.localeCompare(b.path));
}

function folderArg(raw: unknown): { ok: true; folder: string } | { ok: false; error: string } {
  const r = normaliseVaultPath(raw ?? "", { allowEmpty: true });
  return r.ok ? { ok: true, folder: r.path } : { ok: false, error: `ERROR: invalid folder: ${r.reason}` };
}

async function readNote(app: App, raw: unknown, privacy: PrivacySettings): Promise<string> {
  const file = resolveVisibleNote(app, raw, privacy);
  if (!file) return notAccessible(String(raw));
  const content = await app.vault.read(file);
  return truncateWithMarker(content, READ_NOTE_CHAR_CAP, file.path);
}

function listNotes(app: App, input: Record<string, unknown>, privacy: PrivacySettings): string {
  const fa = folderArg(input.folder);
  if (!fa.ok) return fa.error;
  const offset = optInt(input.offset, 0);
  const limit = optInt(input.limit, 200);
  const files = visibleFiles(app, privacy, fa.folder);
  if (files.length === 0) return fa.folder ? `no notes in ${fa.folder}` : "no notes in vault";
  const page = files.slice(offset, offset + limit);
  if (page.length === 0) return `no more notes (total ${files.length})`;
  const lines = page.map((f) => f.path).join("\n");
  const remaining = files.length - (offset + page.length);
  return remaining > 0
    ? `${lines}\n(... ${remaining} more truncated; call list_notes again with offset=${offset + page.length})`
    : lines;
}

async function searchVault(app: App, input: Record<string, unknown>, privacy: PrivacySettings): Promise<string> {
  const query = input.query as string;
  const fa = folderArg(input.folder);
  if (!fa.ok) return fa.error;
  const offset = optInt(input.offset, 0);
  const limit = optInt(input.limit, 20);
  const needle = query.toLowerCase();
  const candidates = visibleFiles(app, privacy, fa.folder);
  const scanLimit = Math.min(candidates.length, SEARCH_VAULT_FILE_CAP);
  const want = offset + limit;

  const matches: string[] = [];
  let scanned = 0;
  // Read in parallel chunks, newest first; stop as soon as one more match than
  // needed has been found (so we know whether another page exists).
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
        const snippet = content.slice(start, end).replace(/\s+/g, " ").trim();
        matches.push(`${f.path}: …${snippet}…`);
      } else if (f.path.toLowerCase().includes(needle)) {
        matches.push(`${f.path}: [matched in path]`);
      }
      if (matches.length > want) break;
    }
  }

  const scanTruncated = scanned < candidates.length && matches.length <= want;
  const page = matches.slice(offset, want);
  if (page.length === 0) {
    const base = offset > 0 && matches.length > 0 ? `no more matches for "${query}"` : `no matches for "${query}"`;
    return scanTruncated
      ? `${base} (note: only the ${scanned} most recent of ${candidates.length} notes were scanned — narrow the query or folder)`
      : base;
  }
  let result = page.join("\n");
  if (matches.length > want) {
    result += `\n[more matches: call search_vault again with offset=${want}]`;
  } else if (scanTruncated) {
    result += `\n[scan truncated: only the ${scanned} most recent of ${candidates.length} notes searched]`;
  }
  return truncateWithMarker(result, SEARCH_VAULT_CHAR_CAP, "results");
}

async function getActiveNote(app: App, privacy: PrivacySettings): Promise<string> {
  const file = app.workspace.getActiveFile();
  if (!file) return "no active note";
  if (!isVisible(app, file, privacy)) return "no active note available to agent tools";
  const content = await app.vault.read(file);
  return truncateWithMarker(`path: ${file.path}\n---\n${content}`, GET_ACTIVE_NOTE_CHAR_CAP, file.path);
}

function getBacklinks(app: App, raw: unknown, privacy: PrivacySettings): string {
  const target = resolveVisibleNote(app, raw, privacy);
  if (!target) return notAccessible(String(raw));
  const resolved = app.metadataCache?.resolvedLinks ?? {};
  const hits: Array<{ path: string; count: number }> = [];
  for (const [src, targets] of Object.entries(resolved)) {
    const count = targets?.[target.path];
    if (!count || src === target.path) continue;
    const f = app.vault.getAbstractFileByPath(src);
    if (!(f instanceof TFile) || !isVisible(app, f, privacy)) continue;
    hits.push({ path: src, count });
  }
  if (hits.length === 0) return `no backlinks to ${target.path}`;
  hits.sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
  const lines = hits.map((h) => `${h.path} (${h.count})`).join("\n");
  return truncateWithMarker(lines, LINKS_CHAR_CAP, "backlinks");
}

function getOutgoingLinks(app: App, raw: unknown, privacy: PrivacySettings): string {
  const source = resolveVisibleNote(app, raw, privacy);
  if (!source) return notAccessible(String(raw));
  const resolved = app.metadataCache?.resolvedLinks?.[source.path] ?? {};
  const lines: string[] = [];
  for (const [dest, count] of Object.entries(resolved)) {
    const f = app.vault.getAbstractFileByPath(dest);
    // Links to excluded notes are dropped entirely: even the name is private.
    if (!(f instanceof TFile) || !isVisible(app, f, privacy)) continue;
    lines.push(`${dest} (${count})`);
  }
  const unresolved = (app.metadataCache as { unresolvedLinks?: Record<string, Record<string, number>> })
    .unresolvedLinks?.[source.path] ?? {};
  for (const name of Object.keys(unresolved)) lines.push(`${name} (unresolved)`);
  if (lines.length === 0) return `no outgoing links from ${source.path}`;
  return truncateWithMarker(lines.join("\n"), LINKS_CHAR_CAP, "links");
}

// Tags from both inline `#tags` and frontmatter `tags:`; normalised to `#tag`.
export function collectTags(app: App, file: TFile): string[] {
  const cache = app.metadataCache?.getFileCache?.(file);
  if (!cache) return [];
  const out = new Set<string>();
  for (const t of cache.tags ?? []) if (typeof t?.tag === "string") out.add(t.tag.startsWith("#") ? t.tag : `#${t.tag}`);
  const fm = cache.frontmatter;
  const raw: unknown = fm?.tags ?? fm?.tag;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s]+/) : [];
  for (const t of list) {
    if (typeof t !== "string") continue;
    const s = t.trim().replace(/^#/, "");
    if (s) out.add(`#${s}`);
  }
  return [...out];
}

function getTags(app: App, input: Record<string, unknown>, privacy: PrivacySettings): string {
  if (input.path !== undefined && input.path !== null && input.path !== "") {
    const file = resolveVisibleNote(app, input.path, privacy);
    if (!file) return notAccessible(typeof input.path === "string" ? input.path : JSON.stringify(input.path));
    const tags = collectTags(app, file);
    return tags.length ? tags.join("\n") : `no tags in ${file.path}`;
  }
  const offset = optInt(input.offset, 0);
  const limit = optInt(input.limit, 100);
  const counts = new Map<string, number>();
  for (const f of visibleFiles(app, privacy, "")) {
    for (const t of collectTags(app, f)) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  if (counts.size === 0) return "no tags in vault";
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const page = sorted.slice(offset, offset + limit);
  if (page.length === 0) return `no more tags (total ${sorted.length})`;
  const remaining = sorted.length - (offset + page.length);
  const lines = page.map(([t, c]) => `${t} (${c})`).join("\n");
  return remaining > 0 ? `${lines}\n(... ${remaining} more; call get_tags again with offset=${offset + page.length})` : lines;
}
