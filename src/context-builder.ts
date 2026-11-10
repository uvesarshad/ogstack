import { App, Notice, TFile } from "obsidian";
import { GStackSettings } from "./settings";
import { isExcluded } from "./privacy";

/** Why a note became a context candidate. */
export type NoteVia = "link" | "backlink" | "tag" | "folder";

export interface ScoredFile {
  file: TFile;
  score: number;
  depth: number;
  // Optional discovery metadata (set by buildVaultContext, used when the budget
  // is re-filled after Scout scoring).
  backlink?: boolean;
  /** Why this note is a candidate (additive; `backlink` is kept for old callers). */
  via?: NoteVia;
  /** Number of tags shared with the open note (via "tag" only). */
  sharedTags?: number;
  /** Heading / block subpaths the open note links to, e.g. ["Risks", "^abc"]. */
  sections?: string[];
  linkCount?: number;
}

/** A note that was included, truncated, dropped or omitted, with the reason. */
export interface NoteRef {
  path: string;
  title: string;
  tokens: number;
  reason: string;
  /** Why the note was a candidate (additive). */
  via?: NoteVia;
}

export interface LinkedNote {
  path: string;
  content: string;
  score: number;
  depth: number;
  annotation?: string;
  summaryOnly?: boolean;
  truncated?: boolean;
  tokens?: number;
  backlink?: boolean;
  /** Why the note was a candidate: link, backlink, tag or folder (additive). */
  via?: NoteVia;
  /** Set when only the linked heading/block of the note is included. */
  section?: string;
}

export interface VaultContext {
  activeNote: { path: string; content: string; truncated?: boolean; excluded?: boolean };
  linkedNotes: LinkedNote[];
  tokenCount: number;
  candidates: ScoredFile[];
  /** Selected editor text, emitted as a <selection> block. */
  selection?: string;
  included?: NoteRef[];
  /** Left out because the token budget ran out. */
  dropped?: NoteRef[];
  /** Included, but cut short with a visible marker. */
  truncated?: NoteRef[];
  /** Left out for another reason (too large, unreadable). */
  omitted?: NoteRef[];
  budget?: { limit: number; used: number; remaining: number };
  /** Tokens that were available to linked notes at build time (for re-filling). */
  linkedBudget?: number;
  /** Number of linked notes withheld by privacy settings (never listed by path). */
  excludedCount?: number;
  /** True when link traversal hit the node cap and real candidates were dropped. */
  capped?: boolean;
  staleKey?: string;
}

export interface BuildContextOptions {
  /** Current editor text of the open note; preferred over the saved file. */
  liveText?: string;
  /** Selected text in the editor; emitted as a <selection> block. */
  selection?: string;
  /** Also consider notes that link TO the open note (depth 1). */
  includeBacklinks?: boolean;
  /** Also consider notes sharing at least one tag (frontmatter or inline) with the open note (depth 1, `via: "tag"`). */
  includeTags?: boolean;
  /** Also consider markdown notes in the same folder as the open note (depth 1, lower weight, `via: "folder"`). */
  includeFolderSiblings?: boolean;
  /** Tokens the caller needs elsewhere (system prompt, history); subtracted from the budget. */
  reservedTokens?: number;
  signal?: AbortSignal;
  /** Clock override for deterministic scoring (tests). */
  now?: number;
}

// ---------------------------------------------------------------------------
// Token estimate (A64)
// ---------------------------------------------------------------------------

// Cost per UTF-16 unit in quarter-tokens. ASCII stays at 1/4 token per char (the
// old behaviour); other scripts and CJK cost more; emoji/astral pairs cost ~2.
function unitCost(c: number): number {
  if (c < 0x80) return 1;
  if (c >= 0xd800 && c <= 0xdbff) return 8; // high surrogate: whole pair ≈ 2 tokens
  if (c >= 0xdc00 && c <= 0xdfff) return 0; // low surrogate counted with its pair
  if (
    (c >= 0x2e80 && c <= 0x9fff) || // CJK radicals, kana, ideographs
    (c >= 0xac00 && c <= 0xd7af) || // Hangul
    (c >= 0xf900 && c <= 0xfaff) || // CJK compatibility
    (c >= 0xff00 && c <= 0xffef) // full-width forms
  ) {
    return 4;
  }
  return 2; // Latin-ext, Cyrillic, Arabic, symbols, ...
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let q = 0;
  for (let i = 0; i < text.length; i++) q += unitCost(text.charCodeAt(i));
  return Math.ceil(q / 4);
}

// Longest prefix costing <= maxTokens, preferring to end on a line break when
// one sits in the last 15% of the prefix.
function sliceToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return "";
  const maxQ = maxTokens * 4;
  let q = 0;
  let i = 0;
  for (; i < text.length; i++) {
    q += unitCost(text.charCodeAt(i));
    if (q > maxQ) break;
  }
  if (i >= text.length) return text;
  // never split a surrogate pair
  const prev = text.charCodeAt(i - 1);
  if (prev >= 0xd800 && prev <= 0xdbff) i -= 1;
  let cut = i;
  const nl = text.lastIndexOf("\n", i - 1);
  if (nl > i * 0.85) cut = nl;
  return text.slice(0, cut);
}

export interface TruncResult {
  text: string;
  truncated: boolean;
  tokens: number;
}

// Cut `text` to fit maxTokens, appending a visible marker (A3).
export function truncateToTokens(text: string, maxTokens: number): TruncResult {
  const total = estimateTokens(text);
  if (total <= maxTokens) return { text, truncated: false, tokens: total };
  const probe = `\n\n[… truncated: ~${total} of ~${total} tokens shown …]`;
  const markerTokens = estimateTokens(probe);
  const body = sliceToTokens(text, Math.max(0, maxTokens - markerTokens));
  const shown = estimateTokens(body);
  const out = `${body}\n\n[… truncated: ~${shown} of ~${total} tokens shown …]`;
  return { text: out, truncated: true, tokens: estimateTokens(out) };
}

// ---------------------------------------------------------------------------
// Scoring (A62)
// ---------------------------------------------------------------------------

export const SCORE_WEIGHTS = { depth: 0.55, links: 0.2, recency: 0.25 } as const;

export interface ScoreInput {
  depth: number;
  /** Times the note is linked from the traversed set (>=1). */
  linkCount: number;
  mtime: number;
  decayDays: number;
  now: number;
}

// Deterministic score in [0,1]:
//   0.55 * (1/depth)                       closer notes matter most
// + 0.20 * min(1, ln(1+links)/ln(6))       more links into the note = more central
// + 0.25 * exp(-ageDays/decayDays)         recent edits (weakly weighted)
// Recency is the weakest signal on purpose: sync tools and git reset mtime, so a
// missing/invalid mtime scores a neutral 0.3 and future mtimes count as fresh.
// With these weights a depth-1 note edited long ago still outranks a depth-2 note
// edited today.
export function scoreCandidate(i: ScoreInput): number {
  const depth = Math.max(1, i.depth);
  const links = Math.max(1, i.linkCount);
  const decay = i.decayDays > 0 ? i.decayDays : 14;
  const recency =
    Number.isFinite(i.mtime) && i.mtime > 0
      ? Math.exp(-Math.max(0, i.now - i.mtime) / 86_400_000 / decay)
      : 0.3;
  const linkScore = Math.min(1, Math.log(1 + links) / Math.log(6));
  const s = SCORE_WEIGHTS.depth / depth + SCORE_WEIGHTS.links * linkScore + SCORE_WEIGHTS.recency * recency;
  return Math.min(1, Math.max(0, s));
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BFS_NODE_CAP = 200;
const MAX_DEPTH_CEILING = 5;
const MAX_NOTE_BYTES = 1_000_000; // never read bigger files into context
export const FRAME_OVERHEAD_TOKENS = 30; // <context ...> wrapper cost per note
const MIN_NOTE_TOKENS = 60; // below this a truncated note isn't worth including
const ACTIVE_SHARE = 0.6; // open note's share of the budget when links exist
const PER_NOTE_SHARE = 0.4; // one linked note's max share when truncating
const SELECTION_SHARE = 0.25;
const OMITTED_LIST_MAX = 20;
const ALLOWED_EXTENSIONS = new Set(["md", "txt"]);
const CACHE_MAX_ENTRIES = 400;
// Folder siblings are only weakly related: score them as if one hop further away
// than a linked note so a real link always outranks a mere neighbour.
const SIBLING_DEPTH_EQUIVALENT = 2;
const MAX_SHARED_TAG_WEIGHT = 5; // shared tags beyond this add nothing (score saturates anyway)

export const EXCLUDED_ACTIVE_PLACEHOLDER =
  "[This note is excluded from AI context by the user's privacy settings (excluded folder or private frontmatter). Its content was not shared.]";

export function noteTitle(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.(md|txt)$/i, "");
}

export function isContextFile(file: TFile): boolean {
  return ALLOWED_EXTENSIONS.has((file.extension ?? "").toLowerCase());
}

function abortError(): Error {
  const e = new Error("Context build aborted");
  e.name = "AbortError";
  return e;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

// ---------------------------------------------------------------------------
// Cheap file reads (A4/A25): per-App cache keyed by mtime + size
// ---------------------------------------------------------------------------

const readCaches = new WeakMap<App, Map<string, { mtime: number; size: number; text: string }>>();

export async function readNoteText(app: App, file: TFile): Promise<string> {
  let cache = readCaches.get(app);
  if (!cache) {
    cache = new Map();
    readCaches.set(app, cache);
  }
  const mtime = file.stat?.mtime ?? 0;
  const size = file.stat?.size ?? 0;
  const hit = cache.get(file.path);
  // mtime 0 means "unknown stat": never trust the cache then.
  if (hit && mtime > 0 && hit.mtime === mtime && hit.size === size) {
    cache.delete(file.path);
    cache.set(file.path, hit); // refresh LRU position
    return hit.text;
  }
  const text = await app.vault.cachedRead(file);
  if (mtime > 0) {
    cache.delete(file.path);
    cache.set(file.path, { mtime, size, text });
    if (cache.size > CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  return text;
}

export function clearContextCache(app: App): void {
  readCaches.delete(app);
}

// ---------------------------------------------------------------------------
// Staleness key (A4)
// ---------------------------------------------------------------------------

function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

// Cheap key: changes when the open note is edited, its links change, or a
// directly linked note is edited. Does not read any file. Callers that pass
// `liveText` should additionally compare the editor text themselves.
export function contextStalenessKey(app: App, file: TFile): string {
  const links = app.metadataCache.resolvedLinks?.[file.path] ?? {};
  const parts = Object.keys(links)
    .sort()
    .map((p) => {
      const f = app.vault.getAbstractFileByPath(p);
      const m = f instanceof TFile ? f.stat?.mtime ?? 0 : 0;
      return `${p}:${links[p]}:${m}`;
    });
  return `${file.path}|${file.stat?.mtime ?? 0}|${file.stat?.size ?? 0}|${fnv1a(parts.join(","))}`;
}

// ---------------------------------------------------------------------------
// Heading / block extraction (A24/A60)
// ---------------------------------------------------------------------------

function normHeading(s: string): string {
  return s
    .replace(/\[\[|\]\]|[*_`~]/g, "")
    .replace(/[:#|^[\]%]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

interface Heading {
  line: number;
  level: number;
  text: string;
}

function parseHeadings(lines: string[]): Heading[] {
  const out: Heading[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s*(```|~~~)/.exec(l);
    if (f) {
      if (fence === null) fence = f[1];
      else if (fence === f[1]) fence = null;
      continue;
    }
    if (fence) continue;
    const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (m) out.push({ line: i, level: m[1].length, text: normHeading(m[2]) });
  }
  return out;
}

function extractHeading(lines: string[], parts: string[]): string | null {
  const headings = parseHeadings(lines);
  let start = 0;
  let end = lines.length;
  let found: Heading | null = null;
  for (const raw of parts) {
    const want = normHeading(raw);
    const idx = headings.findIndex((h) => h.line >= start && h.line < end && h.text === want);
    if (idx < 0) return null;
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
  if (!found) return null;
  return lines.slice(start, end).join("\n").trim();
}

function extractBlock(lines: string[], id: string): string | null {
  const rx = new RegExp(`(^|\\s)\\^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
  const at = lines.findIndex((l) => rx.test(l));
  if (at < 0) return null;
  const listItem = /^(\s*)([-*+]|\d+[.)])\s/.exec(lines[at]);
  if (listItem) {
    const indent = listItem[1].length;
    let end = at + 1;
    while (end < lines.length && lines[end].trim() !== "" && /^(\s*)/.exec(lines[end])![1].length > indent) end++;
    return lines.slice(at, end).join("\n").trim();
  }
  let s = at;
  let e = at + 1;
  while (s > 0 && lines[s - 1].trim() !== "") s--;
  while (e < lines.length && lines[e].trim() !== "") e++;
  return lines.slice(s, e).join("\n").trim();
}

// Return only the linked section (`Heading`, `Heading#Sub`) or block (`^id`) of a
// note, or null when it can't be found (callers then fall back to the whole note).
export function extractSubpath(text: string, subpath: string): string | null {
  const sp = subpath.trim().replace(/^#+/, "").trim();
  if (!sp) return null;
  const lines = text.split(/\r?\n/);
  if (sp.startsWith("^")) return extractBlock(lines, sp.slice(1));
  return extractHeading(
    lines,
    sp.split("#").map((s) => s.trim()).filter(Boolean)
  );
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

interface Discovery {
  candidates: ScoredFile[];
  excludedCount: number;
  capped: boolean;
}

type LinkRecord = Record<string, Record<string, number>>;

// Subpaths ("Heading", "^block") the open note links to, per resolved path. A plain
// whole-note link anywhere cancels scoping for that note.
function collectSectionScopes(app: App, active: TFile): Map<string, string[] | "whole"> {
  const out = new Map<string, string[] | "whole">();
  const cache = app.metadataCache.getFileCache?.(active) as
    | { links?: Array<{ link: string }>; embeds?: Array<{ link: string }> }
    | null
    | undefined;
  const mc = app.metadataCache;
  if (!cache || typeof mc.getFirstLinkpathDest !== "function") return out;
  const resolve = (linkpath: string, from: string) => mc.getFirstLinkpathDest(linkpath, from);
  for (const l of [...(cache.links ?? []), ...(cache.embeds ?? [])]) {
    if (!l?.link) continue;
    const hash = l.link.indexOf("#");
    const linkpath = (hash >= 0 ? l.link.slice(0, hash) : l.link).trim();
    if (!linkpath) continue; // [[#Heading]] points at the open note itself
    const dest = resolve(linkpath, active.path);
    if (!dest) continue;
    const sub = hash >= 0 ? l.link.slice(hash + 1).trim() : "";
    const prev = out.get(dest.path);
    if (!sub || prev === "whole") out.set(dest.path, "whole");
    else out.set(dest.path, [...(prev ?? []), sub]);
  }
  return out;
}

// Tags of a note, lowercased and without the leading "#": frontmatter `tags`
// (list, or one string split on commas/whitespace) plus inline `#tags` from the
// metadata cache. Exact matches only (no parent-tag expansion).
function noteTags(app: App, file: TFile): Set<string> {
  const out = new Set<string>();
  const cache = app.metadataCache.getFileCache?.(file) as
    | { tags?: Array<{ tag?: string }>; frontmatter?: Record<string, unknown> }
    | null
    | undefined;
  if (!cache) return out;
  const add = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const t = raw.trim().replace(/^#+/, "").toLowerCase();
    if (t) out.add(t);
  };
  for (const t of cache.tags ?? []) add(t?.tag);
  const fm = cache.frontmatter;
  if (fm) {
    for (const key of ["tags", "tag"]) {
      const v = fm[key];
      if (Array.isArray(v)) v.forEach(add);
      else if (typeof v === "string") v.split(/[\s,]+/).forEach(add);
    }
  }
  return out;
}

function listMarkdownFiles(app: App): TFile[] {
  const files = app.vault.getMarkdownFiles?.();
  return Array.isArray(files) ? files : [];
}

// Notes sharing at least one tag with the open note, most shared tags first.
function findTagRelated(app: App, active: TFile): Array<{ file: TFile; sharedTags: number }> {
  const mine = noteTags(app, active);
  if (mine.size === 0) return [];
  const out: Array<{ file: TFile; sharedTags: number }> = [];
  for (const f of listMarkdownFiles(app)) {
    if (f.path === active.path) continue;
    let shared = 0;
    for (const t of noteTags(app, f)) if (mine.has(t)) shared++;
    if (shared > 0) out.push({ file: f, sharedTags: shared });
  }
  out.sort(
    (a, b) =>
      b.sharedTags - a.sharedTags ||
      (b.file.stat?.mtime ?? 0) - (a.file.stat?.mtime ?? 0) ||
      (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0)
  );
  return out;
}

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

// Markdown notes in the same folder as the open note (not subfolders), newest first.
function findFolderSiblings(app: App, active: TFile): Array<{ file: TFile }> {
  const dir = dirOf(active.path);
  return listMarkdownFiles(app)
    .filter((f) => f.path !== active.path && dirOf(f.path) === dir && (f.extension ?? "").toLowerCase() === "md")
    .sort(
      (a, b) =>
        (b.stat?.mtime ?? 0) - (a.stat?.mtime ?? 0) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
    )
    .map((file) => ({ file }));
}

function discover(
  app: App,
  active: TFile,
  settings: GStackSettings,
  maxDepth: number,
  includeBacklinks: boolean,
  now: number,
  extras: { tags?: boolean; folder?: boolean } = {}
): Discovery {
  const resolved: LinkRecord = app.metadataCache.resolvedLinks ?? {};
  const visited = new Set<string>([active.path]);
  const found = new Map<
    string,
    { file: TFile; depth: number; backlink: boolean; via: NoteVia; sharedTags?: number; scoreDepth?: number }
  >();
  let excludedCount = 0;
  let capped = false;

  // Returns the file when it may be a candidate; counts exclusions; null otherwise.
  const acceptFile = (f: TFile): TFile | null => {
    visited.add(f.path);
    if (!isContextFile(f)) return null; // images, PDFs, ... (A23)
    if (isExcluded(app, f, settings)) {
      excludedCount++;
      return null;
    }
    return f;
  };
  const accept = (path: string): TFile | null => {
    if (visited.has(path)) return null;
    const f = app.vault.getAbstractFileByPath(path);
    if (!f || !(f instanceof TFile)) {
      visited.add(path);
      return null;
    }
    return acceptFile(f);
  };

  let frontier: Array<{ path: string; depth: number }> = [];
  for (const p of Object.keys(resolved[active.path] ?? {})) frontier.push({ path: p, depth: 1 });

  if (includeBacklinks) {
    for (const [src, targets] of Object.entries(resolved)) {
      if (src !== active.path && targets && targets[active.path]) {
        frontier.push({ path: src, depth: -1 }); // -1 marks a backlink (depth 1)
      }
    }
  }

  while (frontier.length > 0 && !capped) {
    const next: Array<{ path: string; depth: number }> = [];
    for (const item of frontier) {
      const backlink = item.depth === -1;
      const depth = backlink ? 1 : item.depth;
      const file = accept(item.path);
      if (!file) continue;
      if (found.size >= BFS_NODE_CAP) {
        capped = true; // a real candidate exists beyond the cap
        break;
      }
      found.set(file.path, { file, depth, backlink, via: backlink ? "backlink" : "link" });
      if (depth < maxDepth) {
        for (const p of Object.keys(resolved[file.path] ?? {})) {
          if (!visited.has(p)) next.push({ path: p, depth: depth + 1 });
        }
      }
    }
    frontier = next;
  }

  // Tag and folder-sibling candidates (opt-in). They join the same pipeline as
  // backlinks: depth-1 pseudo-candidates, privacy-gated, counted against the node
  // cap, and never duplicating a note the link walk already found.
  if (extras.tags || extras.folder) {
    const addExtras = (list: Array<{ file: TFile; sharedTags?: number }>, via: "tag" | "folder") => {
      for (const item of list) {
        if (capped) return;
        if (visited.has(item.file.path)) continue; // already found (or already excluded/counted)
        const file = acceptFile(item.file);
        if (!file) continue;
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
          scoreDepth: via === "folder" ? SIBLING_DEPTH_EQUIVALENT : undefined,
        });
      }
    };
    if (extras.tags) addExtras(findTagRelated(app, active), "tag");
    if (extras.folder) addExtras(findFolderSiblings(app, active), "folder");
  }

  // Link counts: how many times the traversed set links to each candidate.
  const sources = new Set<string>([active.path, ...found.keys()]);
  const inbound = new Map<string, number>();
  for (const src of sources) {
    const targets = resolved[src] ?? {};
    for (const [t, n] of Object.entries(targets)) {
      if (found.has(t)) inbound.set(t, (inbound.get(t) ?? 0) + Math.min(3, Math.max(1, n || 1)));
    }
  }
  for (const [path, info] of found) {
    if (info.backlink && !inbound.has(path)) inbound.set(path, 1);
  }
  // Tag candidates: weight by how many tags they share instead of link counts.
  for (const [path, info] of found) {
    if (info.via === "tag") inbound.set(path, Math.min(MAX_SHARED_TAG_WEIGHT, Math.max(1, info.sharedTags ?? 1)));
  }

  const scopes = collectSectionScopes(app, active);
  const candidates: ScoredFile[] = [];
  for (const [path, info] of found) {
    const linkCount = inbound.get(path) ?? 1;
    const scope = scopes.get(path);
    candidates.push({
      file: info.file,
      depth: info.depth,
      backlink: info.backlink || undefined,
      via: info.via,
      sharedTags: info.via === "tag" ? info.sharedTags : undefined,
      linkCount,
      sections: info.depth === 1 && info.via !== "tag" && info.via !== "folder" && Array.isArray(scope) ? scope : undefined,
      score: scoreCandidate({
        depth: info.scoreDepth ?? info.depth,
        linkCount,
        mtime: info.file.stat?.mtime ?? 0,
        decayDays: settings.contextDecayDays,
        now,
      }),
    });
  }
  sortCandidates(candidates);
  return { candidates, excludedCount, capped };
}

export function sortCandidates(c: ScoredFile[]): void {
  c.sort((a, b) => b.score - a.score || (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Budget fill (A3/A21/A25)
// ---------------------------------------------------------------------------

export interface FillItem {
  file: TFile;
  score: number;
  depth: number;
  annotation?: string;
  backlink?: boolean;
  via?: NoteVia;
  sections?: string[];
  /** Low-priority: only gets content if it fits whole; else a one-line summary. */
  lowPriority?: boolean;
}

export interface FillResult {
  linked: LinkedNote[];
  included: NoteRef[];
  dropped: NoteRef[];
  truncated: NoteRef[];
  omitted: NoteRef[];
  used: number;
}

// Tag and folder candidates carry their origin in dropped/omitted reasons so the
// model (and the context report) can tell why a note was a candidate.
function withVia(reason: string, via?: NoteVia): string {
  return via === "tag" || via === "folder" ? `${reason}; via ${via}` : reason;
}

// Fill `available` tokens from `items` (already in final priority order). Reads
// lazily, stops once the budget is spent, truncates (never silently drops) a
// note that doesn't fit, and records everything that was left out.
export async function fillLinkedNotes(
  app: App,
  items: FillItem[],
  available: number,
  signal?: AbortSignal
): Promise<FillResult> {
  const res: FillResult = { linked: [], included: [], dropped: [], truncated: [], omitted: [], used: 0 };
  let remaining = Math.max(0, available);

  const pushSummary = (item: FillItem): boolean => {
    if (!item.annotation) return false;
    const tokens = estimateTokens(item.annotation);
    if (tokens + FRAME_OVERHEAD_TOKENS > remaining) return false;
    const path = item.file.path;
    res.linked.push({
      path,
      content: item.annotation,
      score: item.score,
      depth: item.depth,
      annotation: item.annotation,
      summaryOnly: true,
      tokens,
      backlink: item.backlink || undefined,
      via: item.via,
    });
    res.included.push({ path, title: noteTitle(path), tokens, reason: "summary only (budget)", via: item.via });
    remaining -= tokens + FRAME_OVERHEAD_TOKENS;
    return true;
  };

  for (const item of items) {
    throwIfAborted(signal);
    const path = item.file.path;
    const title = noteTitle(path);
    const size = item.file.stat?.size ?? 0;
    const lowerBound = Math.ceil(size / 4); // bytes/4 never exceeds the real estimate
    const budgetDrop = (tokens: number) =>
      res.dropped.push({ path, title, tokens, reason: withVia("token budget exhausted", item.via), via: item.via });

    if (size > MAX_NOTE_BYTES) {
      res.omitted.push({
        path,
        title,
        tokens: lowerBound,
        reason: withVia(`file too large (${Math.round(size / 1024)} KB)`, item.via),
        via: item.via,
      });
      continue;
    }
    if (remaining < FRAME_OVERHEAD_TOKENS + MIN_NOTE_TOKENS) {
      // Too little left for content, but a one-line summary may still fit.
      if (!(item.lowPriority && pushSummary(item))) budgetDrop(lowerBound);
      continue;
    }
    if (item.lowPriority && lowerBound + FRAME_OVERHEAD_TOKENS > remaining) {
      if (!pushSummary(item)) budgetDrop(lowerBound);
      continue;
    }

    let text: string;
    try {
      text = await readNoteText(app, item.file);
    } catch {
      res.omitted.push({
        path,
        title,
        tokens: lowerBound,
        reason: withVia("could not be read", item.via),
        via: item.via,
      });
      continue;
    }
    throwIfAborted(signal);

    let section: string | undefined;
    if (item.sections && item.sections.length > 0) {
      const parts: string[] = [];
      const names: string[] = [];
      for (const sp of item.sections) {
        const part = extractSubpath(text, sp);
        if (part) {
          parts.push(part);
          names.push(sp);
        }
      }
      if (parts.length > 0) {
        text = parts.join("\n\n[…]\n\n");
        section = names.join(", ");
      }
    }

    const tokens = estimateTokens(text);
    const base = {
      path,
      score: item.score,
      depth: item.depth,
      annotation: item.annotation,
      backlink: item.backlink || undefined,
      via: item.via,
      section,
    };

    if (tokens + FRAME_OVERHEAD_TOKENS <= remaining) {
      res.linked.push({ ...base, content: text, tokens });
      res.included.push({ path, title, tokens, reason: "included", via: item.via });
      remaining -= tokens + FRAME_OVERHEAD_TOKENS;
      continue;
    }

    if (item.lowPriority) {
      if (!pushSummary(item)) budgetDrop(tokens);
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
    res.included.push({ path, title, tokens: cut.tokens, reason: "truncated to fit budget", via: item.via });
    res.truncated.push({ path, title, tokens: cut.tokens, reason: `truncated from ~${tokens} tokens`, via: item.via });
    remaining -= cut.tokens + FRAME_OVERHEAD_TOKENS;
  }

  res.used = Math.max(0, available) - remaining;
  return res;
}

// ---------------------------------------------------------------------------
// buildVaultContext
// ---------------------------------------------------------------------------

const cappedNoticeShown = new Set<string>();

export async function buildVaultContext(
  app: App,
  activeFile: TFile,
  settings: GStackSettings,
  maxDepthOverride = 3,
  maxTokensOverride?: number,
  options?: BuildContextOptions
): Promise<VaultContext | null> {
  if (!activeFile) {
    new Notice("ogstack: open a note first");
    return null;
  }
  const opts = options ?? {};
  throwIfAborted(opts.signal);

  const now = opts.now ?? Date.now();
  const maxDepth = Math.max(0, Math.min(Math.floor(maxDepthOverride), MAX_DEPTH_CEILING));
  // The budget is whatever the caller passes (or the setting): no hidden clamp or
  // safety factor. Callers subtract what they need elsewhere via reservedTokens.
  const limit = Math.max(0, Math.floor(maxTokensOverride ?? settings.maxTokens));
  const available = Math.max(0, limit - Math.max(0, Math.floor(opts.reservedTokens ?? 0)));
  const staleKey = contextStalenessKey(app, activeFile);

  // Privacy: an excluded open note is never read.
  if (isExcluded(app, activeFile, settings)) {
    const used = estimateTokens(EXCLUDED_ACTIVE_PLACEHOLDER);
    return {
      activeNote: { path: activeFile.path, content: EXCLUDED_ACTIVE_PLACEHOLDER, excluded: true },
      linkedNotes: [],
      tokenCount: used,
      candidates: [],
      included: [],
      dropped: [],
      truncated: [],
      omitted: [],
      excludedCount: 0,
      budget: { limit, used, remaining: Math.max(0, limit - used) },
      linkedBudget: 0,
      staleKey,
    };
  }

  const activeText = opts.liveText ?? (await app.vault.cachedRead(activeFile));
  throwIfAborted(opts.signal);

  const discovery: Discovery =
    maxDepth >= 1
      ? discover(app, activeFile, settings, maxDepth, !!opts.includeBacklinks, now, {
          tags: !!opts.includeTags,
          folder: !!opts.includeFolderSiblings,
        })
      : { candidates: [], excludedCount: 0, capped: false };
  const { candidates } = discovery;

  if (discovery.capped && !cappedNoticeShown.has(activeFile.path)) {
    // Context is rebuilt every chat turn; tell the user once per note, not per message.
    cappedNoticeShown.add(activeFile.path);
    new Notice(`ogstack: large vault — context capped at ${BFS_NODE_CAP} notes`);
  }

  // Selection block
  let selection: string | undefined;
  let selectionTokens = 0;
  const rawSel = opts.selection?.trim();
  if (rawSel) {
    const cut = truncateToTokens(rawSel, Math.max(MIN_NOTE_TOKENS, Math.floor(available * SELECTION_SHARE)));
    selection = cut.text;
    selectionTokens = cut.tokens + FRAME_OVERHEAD_TOKENS;
  }

  const omittedReserve = candidates.length > 0 ? Math.min(200, Math.floor(available * 0.05)) : 0;
  const afterSelection = Math.max(0, available - selectionTokens - omittedReserve);

  // Open note: capped to a share of the budget when there are links to fit.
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
      sections: c.sections,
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
      reason: "open note truncated to its share of the budget",
    });
  }

  return {
    activeNote: { path: activeFile.path, content: activeCut.text, truncated: activeCut.truncated || undefined },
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
    capped: discovery.capped || undefined,
    staleKey,
  };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatVaultContext(ctx: VaultContext): string {
  const a = ctx.activeNote;
  const activeAttrs =
    `title="${escapeAttr(noteTitle(a.path))}" path="${escapeAttr(a.path)}"` +
    (a.truncated ? ` truncated="true"` : "") +
    (a.excluded ? ` excluded="true"` : "");
  const parts: string[] = [`<active-note ${activeAttrs}>\n${escapeForFraming(a.content)}\n</active-note>`];

  if (ctx.selection && ctx.selection.trim()) {
    parts.push(`<selection>\n${escapeForFraming(ctx.selection)}\n</selection>`);
  }

  for (const note of ctx.linkedNotes) {
    const title = noteTitle(note.path);
    const score = note.score.toFixed(2);
    const annotation = note.annotation ?? "";
    const common =
      `title="${escapeAttr(title)}" path="${escapeAttr(note.path)}" score="${score}" depth="${note.depth}"` +
      (note.backlink ? ` backlink="true"` : "") +
      (note.via === "tag" || note.via === "folder" ? ` via="${note.via}"` : "") +
      (note.section ? ` section="${escapeAttr(note.section)}"` : "") +
      (note.truncated ? ` truncated="true"` : "");

    if (note.summaryOnly && annotation) {
      parts.push(
        `<context ${common} annotation="${escapeAttr(annotation)}" summary-only="true">${escapeForFraming(annotation)}</context>`
      );
    } else {
      const annotationAttr = annotation ? ` annotation="${escapeAttr(annotation)}"` : "";
      parts.push(`<context ${common}${annotationAttr}>\n${escapeForFraming(note.content)}\n</context>`);
    }
  }

  const omitted = formatOmittedNotes(ctx);
  if (omitted) parts.push(omitted);

  return parts.join("\n\n");
}

function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, " ");
}

function formatOmittedNotes(ctx: VaultContext): string {
  const entries = [...(ctx.dropped ?? []), ...(ctx.omitted ?? [])];
  const excluded = ctx.excludedCount ?? 0;
  if (entries.length === 0 && excluded === 0 && !ctx.capped) return "";
  const lines: string[] = [
    "These notes are linked to, or related to (shared tag or same folder), the open note but are NOT in your context. If the user asks about them, say you don't have them instead of guessing.",
  ];
  for (const e of entries.slice(0, OMITTED_LIST_MAX)) {
    lines.push(`- ${escapeForFraming(oneLine(e.path))} — ${escapeForFraming(oneLine(e.reason))}`);
  }
  if (entries.length > OMITTED_LIST_MAX) lines.push(`- … and ${entries.length - OMITTED_LIST_MAX} more`);
  if (excluded > 0) lines.push(`- ${excluded} linked note(s) withheld by the user's privacy settings`);
  if (ctx.capped) lines.push(`- link traversal stopped at ${BFS_NODE_CAP} notes; further linked notes were not considered`);
  return `<omitted-notes>\n${lines.join("\n")}\n</omitted-notes>`;
}

export function escapeAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\r\n]+/g, " ");
}

// Defang only the framing tags so a malicious note can't break out of its
// <context>/<active-note> block. We deliberately don't escape all `<`/`>`
// (that would mangle legitimate markdown with HTML embeds like <details> or
// <br>). The model still sees the original characters in everything else.
// Tolerates whitespace / zero-width characters between `<`, `/` and the name
// (`< /context>`, `</ context>`) and is case-insensitive (`<ASK>`).
const FRAMING_TAGS = "context|active-note|mentioned-note|selection|omitted-notes|ask";
const GAP = "[\\s\\u200b-\\u200d\\u2060\\ufeff]*";
const FRAMING_RX = new RegExp(`<${GAP}\\/?${GAP}(?:${FRAMING_TAGS})(?![\\w])`, "gi");
export function escapeForFraming(content: string): string {
  return content.replace(FRAMING_RX, (m) => "&lt;" + m.slice(1));
}

export const VAULT_CONTEXT_PLACEHOLDER = "{{VAULT_CONTEXT}}";

// Put note context into a skill's system prompt. Replaces EVERY placeholder
// using a function replacer (so `$$`, `$&`, `$'` in notes are literal, audit
// A22). When the skill has no placeholder, the context block is appended so the
// model still sees the notes (audit A11). Empty context leaves the prompt as-is
// minus any placeholder.
export function injectVaultContext(systemPrompt: string, vaultContext: string): string {
  if (systemPrompt.includes(VAULT_CONTEXT_PLACEHOLDER)) {
    return systemPrompt.split(VAULT_CONTEXT_PLACEHOLDER).join(vaultContext);
  }
  if (!vaultContext.trim()) return systemPrompt;
  return `${systemPrompt}\n\n${vaultContext}`;
}
