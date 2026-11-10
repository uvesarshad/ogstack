import { App } from "obsidian";
import { GStackSettings } from "./settings";
import {
  FRAME_OVERHEAD_TOKENS,
  FillItem,
  LinkedNote,
  NoteRef,
  ScoredFile,
  VaultContext,
  escapeForFraming,
  estimateTokens,
  fillLinkedNotes,
  isContextFile,
  noteTitle,
  readNoteText,
  sortCandidates,
} from "./context-builder";
import { LLMProvider, getScoutProvider } from "./providers/provider-interface";
import { isCliProvider } from "./credentials";

export interface ScoutResult {
  path: string;
  score: number;
  annotation: string;
}

const SCOUT_CANDIDATE_CAP = 50;
const SCOUT_PREVIEW_CHARS = 200;
const SCOUT_TIMEOUT_MS = 8_000;
const MAX_PREVIEW_BYTES = 1_000_000;

// Wave-1 contract (audit A20): callers may pass a cancel signal and a failure
// callback so a failing Scout surfaces once instead of being swallowed.
export interface ScoutOptions {
  signal?: AbortSignal;
  onFailure?: (reason: string) => void;
}

// Scores are matched on a normalised path so "./A/b.md", "a\\B.md" and "a/b.md"
// from the model all hit the same candidate.
export function normaliseScoutPath(p: string): string {
  return p
    .normalize("NFC")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .toLowerCase();
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

// Skip YAML frontmatter so previews show the body (a note whose first 200 chars
// are frontmatter would otherwise score as empty), then flatten and defang.
function previewOf(content: string): string {
  const body = content.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  return escapeForFraming(body.replace(/\s+/g, " ").trim().slice(0, SCOUT_PREVIEW_CHARS));
}

async function previewFor(c: ScoredFile, ctx: VaultContext, app: App): Promise<string> {
  const included = ctx.linkedNotes.find((n) => n.path === c.file.path && !n.summaryOnly);
  if (included) return previewOf(included.content);
  if (!isContextFile(c.file) || (c.file.stat?.size ?? 0) > MAX_PREVIEW_BYTES) return "";
  try {
    return previewOf(await readNoteText(app, c.file));
  } catch {
    return "";
  }
}

export async function scoutContext(
  candidates: ScoredFile[],
  ctx: VaultContext,
  app: App,
  settings: GStackSettings,
  options?: ScoutOptions
): Promise<ScoutResult[] | null> {
  const topCandidates = candidates.slice(0, SCOUT_CANDIDATE_CAP);
  if (topCandidates.length === 0) return null;
  // Never send an excluded open note (or anything derived from it) to the scout.
  if (ctx.activeNote.excluded) return null;
  if (options?.signal?.aborted) return null;

  let failed = false;
  const fail = (reason: string): null => {
    if (!failed) {
      failed = true;
      try {
        options?.onFailure?.(reason);
      } catch {
        // a failing callback must never break context building
      }
    }
    return null;
  };

  const adapter = app.vault.adapter as { getBasePath?: () => string; basePath?: string };
  const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
  // CLI providers would spawn an extra process per run for ranking: only scout
  // on a CLI when the user explicitly configured a scout model or provider.
  const scoutProviderId = !settings.scoutProvider || settings.scoutProvider === "inherit" ? settings.provider : settings.scoutProvider;
  if (isCliProvider(scoutProviderId) && !(settings.scoutModel ?? "").trim()) return null;
  let provider: LLMProvider | null | undefined;
  try {
    provider = getScoutProvider(settings, cwd) as LLMProvider | null | undefined;
  } catch (err: unknown) {
    return fail(`scout provider unavailable: ${(err as Error)?.message ?? String(err)}`);
  }
  // No usable scout model (e.g. CLI provider without a default): skip silently.
  if (!provider) return null;

  const activeTitle = noteTitle(ctx.activeNote.path);
  const activePreview = previewOf(ctx.activeNote.content);

  const previews = await Promise.all(topCandidates.map((c) => previewFor(c, ctx, app)));
  if (options?.signal?.aborted) return null;

  const candidateList = topCandidates
    .map((c, i) => `${i + 1}. "${noteTitle(c.file.path)}" — ${previews[i] || "[no preview]"}`)
    .join("\n");

  const systemPrompt = `You are a relevance scorer. The user is working on a note titled "${activeTitle}".
Active note preview: ${activePreview}

Below are candidate linked notes. Score each for relevance to the active note on a scale of 0.0 to 1.0 and provide a one-line annotation.

Return ONLY a JSON array with this exact structure:
[{"path": "<exact path>", "score": <0.0-1.0>, "annotation": "<one line>"}]

Candidate notes:
${candidateList}

Paths for reference:
${topCandidates.map((c, i) => `${i + 1}. ${c.file.path}`).join("\n")}`;

  // One controller covers both the 8 s timeout and the caller's own signal, and
  // is handed to the provider so the in-flight request is actually cancelled.
  const ac = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => ac.abort();
  options?.signal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    ac.abort();
  }, SCOUT_TIMEOUT_MS);

  const stop: { reason?: string; message?: string } = {};
  const collecting = collectStream(provider, systemPrompt, ac.signal, stop);
  collecting.catch(() => undefined); // a late rejection after abort must stay handled
  const aborted = new Promise<"aborted">((resolve) => {
    if (ac.signal.aborted) resolve("aborted");
    else ac.signal.addEventListener("abort", () => resolve("aborted"), { once: true });
  });

  let output: string | "aborted";
  try {
    output = await Promise.race([collecting, aborted]);
  } catch (err: unknown) {
    return fail(`scout request failed: ${(err as Error)?.message ?? String(err)}`);
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener("abort", onExternalAbort);
  }

  if (output === "aborted") {
    // Caller cancelled: not a failure. Timeout: report once.
    return timedOut ? fail(`scout timed out after ${SCOUT_TIMEOUT_MS / 1000}s`) : null;
  }
  if (!output.trim()) {
    return fail(stop.reason === "error" ? `scout request failed: ${stop.message ?? "provider error"}` : "scout returned an empty response");
  }

  try {
    const jsonMatch = output.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return fail("scout response had no JSON array");
    const parsed: unknown = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed)) return fail("scout response was not a JSON array");
    const results: ScoutResult[] = [];
    for (const r of parsed as Array<Record<string, unknown>>) {
      if (!r || typeof r.path !== "string") continue;
      const score = typeof r.score === "string" ? Number(r.score) : r.score;
      if (typeof score !== "number" || !Number.isFinite(score)) continue;
      const annotation = typeof r.annotation === "string" ? r.annotation.replace(/\s+/g, " ").trim().slice(0, 240) : "";
      results.push({ path: r.path, score: clamp01(score), annotation });
    }
    return results;
  } catch {
    return fail("scout response was not valid JSON");
  }
}

async function collectStream(
  provider: LLMProvider,
  systemPrompt: string,
  signal: AbortSignal,
  stop: { reason?: string; message?: string }
): Promise<string> {
  let result = "";
  for await (const chunk of provider.stream({
    systemPrompt,
    userMessage: "Score the candidate notes now.",
    signal,
    onStop: (info) => {
      stop.reason = info.reason;
      stop.message = info.message;
    },
  })) {
    if (signal.aborted) break;
    if (typeof chunk === "string") result += chunk;
  }
  return result;
}

function scoreMapOf(results: ScoutResult[]): Map<string, ScoutResult> {
  return new Map(results.map((r) => [normaliseScoutPath(r.path), { ...r, score: clamp01(r.score) }]));
}

// Synchronous re-scoring of the notes already in context. For contexts built by
// buildVaultContext (they carry a budget) nothing is hidden here: every note
// already fits, and hiding content would free nothing. Use
// refillWithScoutResults to let high Scout scores pull in notes that were left out.
// Legacy contexts without a budget keep the old behaviour (below-threshold notes
// become one-line summaries).
export function applyScoutResults(
  ctx: VaultContext,
  scoutResults: ScoutResult[],
  highScoreThreshold = 0.5
): VaultContext {
  const scoreMap = scoreMapOf(scoutResults);
  const hide = ctx.budget === undefined;

  const updatedNotes: LinkedNote[] = ctx.linkedNotes.map((note) => {
    const scout = scoreMap.get(normaliseScoutPath(note.path));
    if (!scout) return note;
    return {
      ...note,
      score: scout.score,
      annotation: `Scout: ${scout.annotation}`,
      summaryOnly: hide ? scout.score < highScoreThreshold : note.summaryOnly,
    };
  });

  updatedNotes.sort((a, b) => b.score - a.score);
  return { ...ctx, linkedNotes: updatedNotes };
}

// Re-fill the budget by FINAL score (Scout score where present, else the metadata
// score). Notes scoring below the threshold are low priority: they keep full
// content when it fits and only collapse to their one-line annotation (or drop)
// when the budget requires it. Notes the first pass left out can now come in.
export async function refillWithScoutResults(
  ctx: VaultContext,
  scoutResults: ScoutResult[],
  app: App,
  highScoreThreshold = 0.5,
  options?: { signal?: AbortSignal }
): Promise<VaultContext> {
  if (ctx.budget === undefined || ctx.linkedBudget === undefined || ctx.candidates.length === 0) {
    return applyScoutResults(ctx, scoutResults, highScoreThreshold);
  }
  const scoreMap = scoreMapOf(scoutResults);

  const items: FillItem[] = ctx.candidates.map((c) => {
    const scout = scoreMap.get(normaliseScoutPath(c.file.path));
    return {
      file: c.file,
      score: scout ? scout.score : c.score,
      depth: c.depth,
      backlink: c.backlink,
      via: c.via,
      sections: c.sections,
      annotation: scout ? `Scout: ${scout.annotation}` : undefined,
      lowPriority: scout ? scout.score < highScoreThreshold : false,
    };
  });
  items.sort(
    (a, b) =>
      Number(!!a.lowPriority) - Number(!!b.lowPriority) ||
      b.score - a.score ||
      (a.file.path < b.file.path ? -1 : 1)
  );

  const fill = await fillLinkedNotes(app, items, ctx.linkedBudget, options?.signal);

  const oldLinkedUsed = ctx.linkedNotes.reduce(
    (sum, n) => sum + (n.tokens ?? estimateTokens(n.content)) + FRAME_OVERHEAD_TOKENS,
    0
  );
  const used = Math.max(0, ctx.budget.used - oldLinkedUsed + fill.used);
  const activeTruncated: NoteRef[] = (ctx.truncated ?? []).filter((t) => t.path === ctx.activeNote.path);

  const candidates: ScoredFile[] = items.map((i) => {
    const orig = ctx.candidates.find((c) => c.file.path === i.file.path)!;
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
    budget: { limit: ctx.budget.limit, used, remaining: Math.max(0, ctx.budget.limit - used) },
  };
}
