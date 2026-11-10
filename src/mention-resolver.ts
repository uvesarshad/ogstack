import { App, TFile } from "obsidian";
import {
  escapeAttr,
  escapeForFraming,
  estimateTokens,
  extractSubpath,
  isContextFile,
  noteTitle,
  readNoteText,
  truncateToTokens,
} from "./context-builder";
import { isExcluded } from "./privacy";

// Match [[Wiki Link]], [[Wiki Link|alias]], [[folder/Note#Heading]] and
// [[Note#^block]] in user text. Group 1 is everything left of `|`.
const WIKI_LINK_RX = /\[\[([^\]|]+?)(?:\|[^\]]+?)?\]\]/g;

const DEFAULT_MENTION_BUDGET = 4000; // tokens, shared by all mentions in one message
const MIN_MENTION_TOKENS = 60;
const MAX_MENTION_BYTES = 1_000_000;

export interface MentionOptions {
  excludeFolders?: string[];
  excludeFrontmatterKey?: string;
  /** Total tokens all mentions may use (default 4000). */
  tokenBudget?: number;
  /** Path of the note the message is written in; resolves relative links and `[[#Heading]]`. */
  sourcePath?: string;
}

export interface ResolvedMention {
  path: string;
  title: string;
  tokens: number;
  truncated: boolean;
}

export interface MentionResult {
  block: string;
  resolved: ResolvedMention[];
  /** Link texts that matched no readable note. */
  unresolved: string[];
  /** Link texts that matched a note withheld by the privacy settings. */
  excluded: string[];
  /** Link texts that matched a note but didn't fit the token budget at all. */
  skipped: string[];
}

interface Target {
  raw: string; // as typed, for reporting
  linkpath: string;
  subpath: string; // "" | "Heading" | "^block"
}

function parseTarget(inner: string): Target {
  const raw = inner.trim();
  const hash = raw.indexOf("#");
  return {
    raw,
    linkpath: (hash >= 0 ? raw.slice(0, hash) : raw).trim(),
    subpath: hash >= 0 ? raw.slice(hash + 1).trim() : "",
  };
}

// Resolver for environments where metadataCache.getFirstLinkpathDest is missing
// (tests/legacy mocks). Builds one basename/path index per call, never per mention.
function makeFallbackResolver(app: App): (linkpath: string) => TFile | null {
  let index: Map<string, TFile> | null = null;
  return (linkpath: string) => {
    if (!index) {
      index = new Map();
      for (const f of app.vault.getFiles()) {
        const withoutExt = f.path.replace(/\.[^.]+$/, "").toLowerCase();
        if (!index.has(withoutExt)) index.set(withoutExt, f);
        const base = f.basename.toLowerCase();
        if (!index.has(base)) index.set(base, f);
      }
    }
    const key = linkpath.replace(/\.md$/i, "").toLowerCase();
    return index.get(key) ?? null;
  };
}

// Resolve [[mentions]] in a message to <mentioned-note> blocks plus structured
// feedback (what resolved, what didn't). Uses Obsidian's own link resolution so
// duplicate basenames, folder paths and relative links behave as in the editor.
export async function resolveMentionsDetailed(
  text: string,
  app: App,
  opts: MentionOptions = {}
): Promise<MentionResult> {
  const result: MentionResult = { block: "", resolved: [], unresolved: [], excluded: [], skipped: [] };
  const targets = [...text.matchAll(WIKI_LINK_RX)].map((m) => parseTarget(m[1])).filter((t) => t.raw);
  if (targets.length === 0) return result;

  const sourcePath = opts.sourcePath ?? "";
  const cache = app.metadataCache;
  const fallback = typeof cache.getFirstLinkpathDest === "function" ? null : makeFallbackResolver(app);
  const resolveLink = (t: Target): TFile | null => {
    if (!t.linkpath) {
      // [[#Heading]] refers to the note the message was written in
      const self = sourcePath ? app.vault.getAbstractFileByPath(sourcePath) : null;
      return self instanceof TFile ? self : null;
    }
    return fallback ? fallback(t.linkpath) : cache.getFirstLinkpathDest(t.linkpath, sourcePath);
  };

  let budget = Math.max(0, Math.floor(opts.tokenBudget ?? DEFAULT_MENTION_BUDGET));
  const seen = new Set<string>();
  const unique: Array<{ t: Target; file: TFile }> = [];

  for (const t of targets) {
    let file: TFile | null = null;
    try {
      file = resolveLink(t);
    } catch {
      file = null;
    }
    if (!file || !isContextFile(file)) {
      if (!result.unresolved.includes(t.raw)) result.unresolved.push(t.raw);
      continue;
    }
    if (isExcluded(app, file, opts)) {
      if (!result.excluded.includes(t.raw)) result.excluded.push(t.raw);
      continue;
    }
    // Dedupe: the same note + section is dumped into context only once.
    const key = `${file.path}#${t.subpath.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ t, file });
  }

  const snippets: string[] = [];
  for (let i = 0; i < unique.length; i++) {
    const { t, file } = unique[i];
    if (budget < MIN_MENTION_TOKENS) {
      result.skipped.push(t.raw);
      continue;
    }
    if ((file.stat?.size ?? 0) > MAX_MENTION_BYTES) {
      result.skipped.push(t.raw);
      continue;
    }
    let content: string;
    try {
      content = await readNoteText(app, file);
    } catch {
      if (!result.unresolved.includes(t.raw)) result.unresolved.push(t.raw);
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

    // Fair share of what is left; unused share flows to later mentions.
    const share = Math.max(MIN_MENTION_TOKENS, Math.floor(budget / (unique.length - i)));
    const cut = truncateToTokens(content, Math.min(budget, share));
    budget -= Math.min(budget, cut.tokens);

    const attrs =
      `title="${escapeAttr(noteTitle(file.path))}" path="${escapeAttr(file.path)}"` +
      (section ? ` section="${escapeAttr(section)}"` : "") +
      (cut.truncated ? ` truncated="true"` : "");
    snippets.push(`<mentioned-note ${attrs}>\n${escapeForFraming(cut.text)}\n</mentioned-note>`);
    result.resolved.push({
      path: file.path,
      title: noteTitle(file.path),
      tokens: cut.tokens || estimateTokens(cut.text),
      truncated: cut.truncated,
    });
  }

  result.block = snippets.join("\n\n");
  return result;
}

// Extract [[Note]] references from message text and return their vault contents
// wrapped in <mentioned-note> blocks for inclusion in a system prompt. Both
// bar-chat and sidebar paths use this so behavior stays consistent.
export async function resolveMentions(text: string, app: App, opts?: MentionOptions): Promise<string> {
  return (await resolveMentionsDetailed(text, app, opts)).block;
}
