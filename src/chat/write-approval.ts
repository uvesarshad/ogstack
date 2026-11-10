import { App, Modal } from "obsidian";
import type { WriteConfirmInfo } from "../tools/vault-tools";

// Approval for agent writes (audit A50, "Approval UX for agent writes"). The
// write gate (src/tools/write-gate.ts) calls confirmWrite after its path and
// folder checks; this shows the path, the mode and a line diff of before/after
// and resolves true only on an explicit "Allow". Closing the dialog any other
// way (Escape, ×, Deny) refuses the write.
// AGENT SEE: docs/modules/agent-tools.md (write gate order, snapshots).

export type DiffOp = { kind: "same" | "add" | "del"; text: string };

const MAX_DIFF_CELLS = 4_000_000; // lines(before) × lines(after) above this → coarse diff

/** Line diff (LCS). Falls back to "all removed, all added" for very large inputs. */
export function lineDiff(before: string, after: string): DiffOp[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  // Trim the common prefix/suffix first; agent edits are usually local.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head: DiffOp[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  const tail: DiffOp[] = a.slice(endA).map((text) => ({ kind: "same", text }));
  const ma = a.slice(start, endA);
  const mb = b.slice(start, endB);
  let mid: DiffOp[];
  if (ma.length * mb.length > MAX_DIFF_CELLS) {
    mid = [...ma.map((text) => ({ kind: "del" as const, text })), ...mb.map((text) => ({ kind: "add" as const, text }))];
  } else {
    const n = ma.length;
    const m = mb.length;
    const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = ma[i] === mb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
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
    while (i < n) mid.push({ kind: "del", text: ma[i++] });
    while (j < m) mid.push({ kind: "add", text: mb[j++] });
  }
  return [...head, ...mid, ...tail];
}

export function diffStats(ops: DiffOp[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const o of ops) {
    if (o.kind === "add") added++;
    else if (o.kind === "del") removed++;
  }
  return { added, removed };
}

const CONTEXT_LINES = 3;
const MAX_SHOWN_LINES = 400;

/** Collapse long unchanged runs to CONTEXT_LINES around changes. */
export function collapseDiff(ops: DiffOp[]): Array<DiffOp | { kind: "gap"; count: number }> {
  const keep = new Array<boolean>(ops.length).fill(false);
  ops.forEach((o, i) => {
    if (o.kind === "same") return;
    for (let k = Math.max(0, i - CONTEXT_LINES); k <= Math.min(ops.length - 1, i + CONTEXT_LINES); k++) keep[k] = true;
  });
  const out: Array<DiffOp | { kind: "gap"; count: number }> = [];
  let gap = 0;
  ops.forEach((o, i) => {
    if (keep[i]) {
      if (gap > 0) out.push({ kind: "gap", count: gap });
      gap = 0;
      out.push(o);
    } else gap++;
  });
  if (gap > 0) out.push({ kind: "gap", count: gap });
  return out;
}

export function describeWrite(info: WriteConfirmInfo): string {
  if (info.before === null) return `Create ${info.path}`;
  return info.mode === "append" ? `Append to ${info.path}` : `Overwrite ${info.path}`;
}

/** Builds the approval dialog body into `el`; `decide` is called once with the user's choice. */
export function renderWriteApproval(el: HTMLElement, info: WriteConfirmInfo, decide: (allow: boolean) => void): void {
  el.empty();
  el.addClass("gstack-write-approval");
  el.createEl("h2", { text: "Allow this agent write?" });
  const meta = el.createDiv({ cls: "gstack-write-approval-meta" });
  meta.createDiv({ cls: "gstack-write-approval-action", text: describeWrite(info) });
  const ops = lineDiff(info.before ?? "", info.after);
  const stats = diffStats(ops);
  meta.createDiv({
    cls: "gstack-write-approval-stats",
    text:
      `+${stats.added} / −${stats.removed} lines` +
      (info.before !== null ? " · the current version is saved to the snapshot folder first" : " · new note"),
  });

  const diff = el.createDiv({ cls: "gstack-write-approval-diff" });
  diff.setAttribute("role", "region");
  diff.setAttribute("aria-label", `Changes to ${info.path}`);
  diff.tabIndex = 0;
  let shown = 0;
  for (const row of collapseDiff(ops)) {
    if (shown >= MAX_SHOWN_LINES) {
      diff.createDiv({ cls: "gstack-write-approval-gap", text: "… more changes not shown" });
      break;
    }
    if (row.kind === "gap") {
      diff.createDiv({ cls: "gstack-write-approval-gap", text: `… ${row.count} unchanged line${row.count === 1 ? "" : "s"}` });
      continue;
    }
    const sign = row.kind === "add" ? "+" : row.kind === "del" ? "−" : " ";
    diff.createDiv({ cls: `gstack-write-approval-line gstack-write-approval-${row.kind}`, text: `${sign} ${row.text}` });
    shown++;
  }
  if (ops.length === 0) diff.createDiv({ cls: "gstack-write-approval-gap", text: "(empty note)" });

  const buttons = el.createDiv({ cls: "gstack-write-approval-buttons" });
  const deny = buttons.createEl("button", { cls: "gstack-write-approval-deny", text: "Deny" }) as HTMLButtonElement;
  const allow = buttons.createEl("button", { cls: "gstack-write-approval-allow mod-cta", text: "Allow write" }) as HTMLButtonElement;
  deny.addEventListener("click", () => decide(false));
  allow.addEventListener("click", () => decide(true));
  window.setTimeout(() => deny.focus(), 0);
}

export class WriteApprovalModal extends Modal {
  private decided = false;
  constructor(app: App, private info: WriteConfirmInfo, private resolve: (allow: boolean) => void) {
    super(app);
  }

  onOpen(): void {
    renderWriteApproval(this.contentEl, this.info, (allow) => this.finish(allow));
  }

  onClose(): void {
    this.finish(false); // Escape / × / click outside = refuse
    this.contentEl.empty?.();
  }

  private finish(allow: boolean): void {
    if (this.decided) return;
    this.decided = true;
    this.resolve(allow);
    this.close();
  }
}

/** A confirmWrite callback for the agent loop that asks with WriteApprovalModal. Refuses if aborted. */
export function modalWriteConfirmer(app: App, signal?: AbortSignal): (info: WriteConfirmInfo) => Promise<boolean> {
  return (info) =>
    new Promise<boolean>((resolve) => {
      if (signal?.aborted) return resolve(false);
      const modal = new WriteApprovalModal(app, info, resolve);
      signal?.addEventListener("abort", () => modal.close(), { once: true });
      modal.open();
    });
}
