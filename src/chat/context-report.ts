import type { VaultContext } from "../context-builder";
import type { MentionResult } from "../mention-resolver";
import type { UsageInfo } from "../providers/provider-interface";
import type { CliRunInfo } from "../providers/cli/types";
import { costLabel } from "./pricing";

// What a turn actually sent (audit A31/A32/A24): the open note, the linked
// notes included / truncated / dropped, mentions (and the ones that failed),
// the selection and the remaining budget. Built from the prompt builder's
// result, kept per session in memory (never written to the chat file), and
// shown by the "Context" chip in the chat window.

export interface ReportNote {
  path: string;
  title: string;
  tokens: number;
  note?: string; // "truncated", "summary only", "backlink", "section: X", reason…
}

export interface ContextReport {
  /** True for a dry-run preview (nothing sent yet). */
  preview: boolean;
  computedAt: number;
  activeNote: { path: string; truncated: boolean; excluded: boolean; live: boolean } | null;
  linked: ReportNote[];
  truncated: ReportNote[];
  dropped: ReportNote[];
  omitted: ReportNote[];
  excludedCount: number;
  capped: boolean;
  mentions: ReportNote[];
  unresolvedMentions: string[];
  excludedMentions: string[];
  skippedMentions: string[];
  selectionChars: number;
  backlinks: boolean;
  budget: { limit: number; used: number; remaining: number } | null;
}

export interface RunInfo {
  provider: string;
  model: string;
  usage: UsageInfo | null;
  rounds?: number;
  durationMs: number;
  /** Agent runs: input + output tokens across all rounds (done.totalTokens). */
  totalTokens?: number;
  /** The per-run token cap in force (0 / undefined = none). */
  runCap?: number;
  /** The run stopped because it reached the per-run token cap. */
  capHit?: boolean;
  /** CLI providers: what the CLI reported (model it used, billing, version…). */
  cli?: CliRunInfo;
}

function title(path: string): string {
  return path.split("/").pop()?.replace(/\.md$/, "") ?? path;
}

export function buildContextReport(
  ctx: VaultContext | null,
  mentions: MentionResult | null,
  opts: { preview: boolean; liveText: boolean; backlinks: boolean; now?: number }
): ContextReport {
  const linked: ReportNote[] = (ctx?.linkedNotes ?? []).map((n) => {
    const notes: string[] = [];
    if (n.truncated) notes.push("truncated");
    if (n.summaryOnly) notes.push("summary only");
    if (n.backlink) notes.push("backlink");
    if (n.section) notes.push(`section: ${n.section}`);
    return { path: n.path, title: title(n.path), tokens: n.tokens ?? 0, note: notes.join(", ") || undefined };
  });
  const ref = (r: { path: string; title: string; tokens: number; reason: string }): ReportNote => ({
    path: r.path,
    title: r.title || title(r.path),
    tokens: r.tokens,
    note: r.reason,
  });
  return {
    preview: opts.preview,
    computedAt: opts.now ?? Date.now(),
    activeNote: ctx
      ? {
          path: ctx.activeNote.path,
          truncated: !!ctx.activeNote.truncated,
          excluded: !!ctx.activeNote.excluded,
          live: opts.liveText,
        }
      : null,
    linked,
    truncated: (ctx?.truncated ?? []).map(ref),
    dropped: (ctx?.dropped ?? []).map(ref),
    omitted: (ctx?.omitted ?? []).map(ref),
    excludedCount: ctx?.excludedCount ?? 0,
    capped: !!ctx?.capped,
    mentions: (mentions?.resolved ?? []).map((m) => ({
      path: m.path,
      title: m.title || title(m.path),
      tokens: m.tokens,
      note: m.truncated ? "truncated" : undefined,
    })),
    unresolvedMentions: [...(mentions?.unresolved ?? [])],
    excludedMentions: [...(mentions?.excluded ?? [])],
    skippedMentions: [...(mentions?.skipped ?? [])],
    selectionChars: ctx?.selection?.length ?? 0,
    backlinks: opts.backlinks,
    budget: ctx?.budget ? { ...ctx.budget } : null,
  };
}

/** "Context: A + 3 linked, 1 dropped, 2 mentions" */
export function contextChipLabel(r: ContextReport | null, pendingNote?: string | null): string {
  if (!r) return pendingNote ? `Context: ${title(pendingNote)}` : "Context: none";
  const parts: string[] = [];
  const head = r.activeNote ? (r.activeNote.excluded ? "note excluded" : title(r.activeNote.path)) : "no note";
  let s = `Context: ${head}`;
  if (r.linked.length > 0) s += ` + ${r.linked.length} linked`;
  if (r.dropped.length + r.omitted.length > 0) parts.push(`${r.dropped.length + r.omitted.length} dropped`);
  if (r.truncated.length > 0 || r.activeNote?.truncated) parts.push(`${r.truncated.length + (r.activeNote?.truncated ? 1 : 0)} truncated`);
  if (r.mentions.length > 0) parts.push(`${r.mentions.length} mention${r.mentions.length === 1 ? "" : "s"}`);
  if (r.selectionChars > 0) parts.push("selection");
  if (parts.length > 0) s += `, ${parts.join(", ")}`;
  return s;
}

/** Warning lines for mentions that did not reach the model (A24). */
export function mentionProblems(r: { unresolvedMentions: string[]; excludedMentions: string[]; skippedMentions: string[] }): string[] {
  return [
    ...r.unresolvedMentions.map((u) => `[[${u}]] wasn't found`),
    ...r.excludedMentions.map((u) => `[[${u}]] is excluded by your privacy settings`),
    ...r.skippedMentions.map((u) => `[[${u}]] is too large to include`),
  ];
}

export function formatTokens(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return "?";
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

/** "1.2k in · 340 out tokens · 2 rounds · 3.1 s" */
export function runInfoLabel(info: RunInfo): string {
  const parts: string[] = [];
  const u = info.usage;
  if (u && (u.inputTokens !== undefined || u.outputTokens !== undefined)) {
    let tokens = `${formatTokens(u.inputTokens)} in · ${formatTokens(u.outputTokens)} out tokens`;
    const cached = (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0);
    if (cached > 0) tokens += ` (${formatTokens(u.cacheReadTokens ?? 0)} cache read)`;
    parts.push(tokens);
    const cost = costLabel(info.provider, info.model, u);
    if (cost) parts.push(cost);
  } else {
    parts.push("token usage not reported by this provider");
  }
  if (info.rounds && info.rounds > 1) parts.push(`${info.rounds} rounds`);
  if (info.totalTokens !== undefined && info.runCap && info.runCap > 0) {
    parts.push(`${info.capHit ? "hit the run cap: " : "run total "}${formatTokens(info.totalTokens)} of ${formatTokens(info.runCap)}`);
  }
  parts.push(`${(info.durationMs / 1000).toFixed(1)} s`);
  return parts.join(" · ");
}

export function addUsage(a: UsageInfo | null, b: UsageInfo | null | undefined): UsageInfo | null {
  if (!b) return a;
  if (!a) return { ...b };
  const sum = (x?: number, y?: number) => (x === undefined && y === undefined ? undefined : (x ?? 0) + (y ?? 0));
  return {
    inputTokens: sum(a.inputTokens, b.inputTokens),
    outputTokens: sum(a.outputTokens, b.outputTokens),
    cacheReadTokens: sum(a.cacheReadTokens, b.cacheReadTokens),
    cacheWriteTokens: sum(a.cacheWriteTokens, b.cacheWriteTokens),
  };
}

// ── Per-session memory (shared by every window on the same store) ──

const reports = new Map<string, ContextReport>();
const runs = new Map<string, RunInfo>();

export function rememberContextReport(sessionId: string, r: ContextReport): void {
  reports.set(sessionId, r);
}
export function contextReportFor(sessionId: string | null | undefined): ContextReport | null {
  return sessionId ? reports.get(sessionId) ?? null : null;
}
export function rememberRunInfo(sessionId: string, info: RunInfo): void {
  runs.set(sessionId, info);
}
export function runInfoFor(sessionId: string | null | undefined): RunInfo | null {
  return sessionId ? runs.get(sessionId) ?? null : null;
}

/** Fill `panel` with the expandable list of what was (or would be) sent. */
export function renderContextPanel(panel: HTMLElement, r: ContextReport | null, onOpenNote?: (path: string) => void): void {
  panel.empty();
  if (!r) {
    panel.createDiv({ cls: "gstack-bar2-context-empty", text: "Nothing computed yet. Press Refresh to preview what the next message sends." });
    return;
  }
  panel.createDiv({
    cls: "gstack-bar2-context-when",
    text: r.preview ? "Preview of what the next message sends" : "Sent with the last message",
  });
  const list = panel.createEl("ul", { cls: "gstack-bar2-context-list" });
  const item = (label: string, cls: string, n?: ReportNote | null, path?: string) => {
    const li = list.createEl("li", { cls: `gstack-bar2-context-item ${cls}` });
    const p = path ?? n?.path;
    if (p && onOpenNote) {
      const link = li.createEl("button", { cls: "gstack-bar2-context-note", text: label });
      link.addEventListener("click", () => onOpenNote(p));
    } else {
      li.createSpan({ cls: "gstack-bar2-context-note", text: label });
    }
    const extra: string[] = [];
    if (n?.tokens) extra.push(`~${formatTokens(n.tokens)} tokens`);
    if (n?.note) extra.push(n.note);
    if (extra.length) li.createSpan({ cls: "gstack-bar2-context-meta", text: ` — ${extra.join(", ")}` });
  };
  if (r.activeNote) {
    const a = r.activeNote;
    const flags = [a.excluded ? "excluded by privacy settings, not sent" : "", a.truncated ? "truncated" : "", a.live ? "unsaved editor text" : ""].filter(Boolean);
    item(`${title(a.path)} (open note)`, "is-active", { path: a.path, title: title(a.path), tokens: 0, note: flags.join(", ") || undefined });
  } else {
    list.createEl("li", { cls: "gstack-bar2-context-item", text: "No note (scratch chat)" });
  }
  if (r.selectionChars > 0) list.createEl("li", { cls: "gstack-bar2-context-item is-selection", text: `Selection: ${r.selectionChars} characters` });
  for (const n of r.linked) item(n.title, "is-linked" + (n.note?.includes("truncated") ? " is-truncated" : ""), n);
  for (const n of r.mentions) item(`@${n.title}`, "is-mention", n);
  for (const n of r.dropped) item(n.title, "is-dropped", { ...n, note: `not sent: ${n.note ?? "budget"}` });
  for (const n of r.omitted) item(n.title, "is-dropped", { ...n, note: `not sent: ${n.note ?? "omitted"}` });
  for (const line of mentionProblems(r)) list.createEl("li", { cls: "gstack-bar2-context-item is-warning", text: `⚠ ${line}` });
  if (r.excludedCount > 0) {
    list.createEl("li", {
      cls: "gstack-bar2-context-item is-excluded",
      text: `${r.excludedCount} linked note${r.excludedCount === 1 ? "" : "s"} withheld by privacy settings`,
    });
  }
  if (r.capped) list.createEl("li", { cls: "gstack-bar2-context-item is-warning", text: "⚠ Link traversal hit its note cap; some linked notes were not considered" });
  if (r.budget) {
    panel.createDiv({
      cls: "gstack-bar2-context-budget",
      text: `Budget: ~${formatTokens(r.budget.used)} of ~${formatTokens(r.budget.limit)} tokens used, ~${formatTokens(r.budget.remaining)} left`,
    });
  }
}
