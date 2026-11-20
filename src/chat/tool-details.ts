import type { ToolCall } from "../chat-store";
import type { CliActivity } from "../providers/cli/types";

// Expandable tool-call inspector (audit A31, "full tool-call inspector"): one
// <details> per call with the full input, the full output (as stored; outputs
// over MAX_STORED_TOOL_OUTPUT are cut by the store), the round, the duration
// and, for writes, where the previous version was saved.

export interface ToolMeta {
  round?: number;
  durationMs?: number;
}

export type ToolCallView = ToolCall & { done: boolean } & ToolMeta;

// Round/duration are not part of the chat file; they are kept in memory for
// calls seen in this session of Obsidian, keyed by tool_use id.
const metaById = new Map<string, ToolMeta>();
const MAX_META = 500;

export function rememberToolMeta(id: string | undefined, meta: ToolMeta): void {
  if (!id) return;
  if (metaById.size >= MAX_META) {
    const first = metaById.keys().next().value;
    if (first !== undefined) metaById.delete(first);
  }
  metaById.set(id, meta);
}

export function toolMetaFor(id: string | undefined): ToolMeta | undefined {
  return id ? metaById.get(id) : undefined;
}

/** "previous version saved to X" in a write result → X. */
export function snapshotPathOf(output: string): string | null {
  const m = output.match(/previous version saved to ([^)\n]+)\)?/);
  return m ? m[1].trim() : null;
}

function short(v: unknown, n: number): string {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

export function toolSummary(t: { name: string; input: Record<string, unknown> }): string {
  const args = Object.keys(t.input)
    .map((k) => `${k}=${short(t.input[k], 60)}`)
    .join(", ");
  return `${t.name}(${args})`;
}

export function renderToolCallDetails(parent: HTMLElement, calls: ToolCallView[]): HTMLElement {
  const toolsEl = parent.createDiv({ cls: "gstack-bar2-agent-tools" });
  for (const t of calls) {
    const meta: ToolMeta = { round: t.round, durationMs: t.durationMs, ...(t.round === undefined ? toolMetaFor(t.id) : {}) };
    const details = toolsEl.createEl("details", {
      cls: "gstack-bar2-agent-tool-call" + (t.isError ? " gstack-bar2-agent-tool-error" : "") + (t.done ? "" : " is-running"),
    });
    const summary = details.createEl("summary", { cls: "gstack-bar2-agent-tool-summary" });
    const mark = t.done ? (t.isError ? " ✕" : " ✓") : " …";
    summary.textContent = `🔧 ${toolSummary(t)}${mark}`;
    const body = details.createDiv({ cls: "gstack-bar2-agent-tool-body" });
    const facts: string[] = [];
    if (meta.round !== undefined) facts.push(`round ${meta.round + 1}`);
    if (meta.durationMs !== undefined) facts.push(`${meta.durationMs} ms`);
    if (!t.done) facts.push("running…");
    if (facts.length) body.createDiv({ cls: "gstack-bar2-agent-tool-facts", text: facts.join(" · ") });
    body.createDiv({ cls: "gstack-bar2-agent-tool-label", text: "Input" });
    body.createEl("pre", { cls: "gstack-bar2-agent-tool-pre", text: JSON.stringify(t.input, null, 2) });
    if (t.done) {
      body.createDiv({ cls: "gstack-bar2-agent-tool-label", text: t.isError ? "Error" : "Output" });
      body.createEl("pre", { cls: "gstack-bar2-agent-tool-pre", text: t.output || "(empty)" });
      const snap = snapshotPathOf(t.output);
      if (snap) body.createDiv({ cls: "gstack-bar2-agent-tool-snapshot", text: `Previous version saved to ${snap}` });
    }
  }
  return toolsEl;
}

// ── CLI activity rows (audit A14, A10) ───────────────────────────────
// Agent CLIs run their own tools. What they report (tool calls, refused
// actions, API retries…) is shown as read-only rows: live while the turn runs,
// and under the finished reply for the rest of this Obsidian session. Rows are
// never written to the chat file. All text goes in through textContent.

const ACTIVITY_ICON: Record<CliActivity["type"], string> = {
  tool: "🔧",
  denied: "⛔",
  retry: "↻",
  command: "▸",
  file: "📄",
  thinking: "💭",
};

/** Row text for one activity item. Refused actions say so. */
export function activityLabel(a: CliActivity): string {
  const label = a.label.replace(/\s+/g, " ").trim() || a.type;
  return a.type === "denied" ? `Refused: ${label}` : label;
}

export function renderActivityRows(parent: HTMLElement, activity: readonly CliActivity[]): HTMLElement | null {
  if (activity.length === 0) return null;
  const list = parent.createDiv({ cls: "gstack-bar2-agent-tools gstack-bar2-cli-activity" });
  list.setAttribute("aria-label", "What the CLI did");
  for (const a of activity) {
    // Same look as tool-call lines; refused actions use the error colours.
    const cls =
      `gstack-bar2-agent-tool-call gstack-bar2-activity-row gstack-bar2-activity-${a.type}` +
      (a.type === "denied" ? " gstack-bar2-agent-tool-error" : "");
    const text = `${ACTIVITY_ICON[a.type] ?? "•"} ${activityLabel(a)}`;
    if (a.detail && a.detail.trim()) {
      const details = list.createEl("details", { cls });
      details.createEl("summary", { cls: "gstack-bar2-agent-tool-summary", text });
      const body = details.createDiv({ cls: "gstack-bar2-agent-tool-body" });
      body.createEl("pre", { cls: "gstack-bar2-agent-tool-pre", text: a.detail });
    } else {
      list.createDiv({ cls, text });
    }
  }
  return list;
}

// Finished turns: activity kept in memory per (session, message time).
const activityByMessage = new Map<string, CliActivity[]>();
const MAX_ACTIVITY_MESSAGES = 200;

function messageKey(sessionId: string, timestamp: number): string {
  return `${sessionId}@${timestamp}`;
}

export function rememberMessageActivity(sessionId: string, timestamp: number, activity: readonly CliActivity[]): void {
  if (activity.length === 0) return;
  if (activityByMessage.size >= MAX_ACTIVITY_MESSAGES) {
    const first = activityByMessage.keys().next().value;
    if (first !== undefined) activityByMessage.delete(first);
  }
  activityByMessage.set(messageKey(sessionId, timestamp), [...activity]);
}

export function messageActivityFor(sessionId: string, timestamp: number): CliActivity[] {
  return activityByMessage.get(messageKey(sessionId, timestamp)) ?? [];
}

/** Status-line text for an API retry. */
export function retryStatus(attempt: number): string {
  return `Retrying… (attempt ${attempt})`;
}
