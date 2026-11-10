import type { ToolCall } from "../chat-store";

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
