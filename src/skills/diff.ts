// Small pure line diff with unified-diff output. No dependencies.
// Used by the skill manager to show what an update would change before anything is
// overwritten. Output is stable: same inputs, same text.

export type DiffOp = { type: "eq" | "add" | "del"; line: string };

// Above this many cells the quadratic table is skipped and the whole middle is shown
// as removed then added. Skill files are capped at 64 KB, so this is only a guard.
const MAX_CELLS = 4_000_000;

function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  // A trailing newline is not an extra empty line.
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function diffLines(oldText: string, newText: string): DiffOp[] {
  const a = splitLines(oldText.replace(/\r\n/g, "\n"));
  const b = splitLines(newText.replace(/\r\n/g, "\n"));

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }

  const ops: DiffOp[] = [];
  for (let i = 0; i < start; i++) ops.push({ type: "eq", line: a[i] });

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;

  if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
    for (const l of midA) ops.push({ type: "del", line: l });
    for (const l of midB) ops.push({ type: "add", line: l });
  } else {
    // lcs[i][j] = length of the longest common subsequence of midA[i..] and midB[j..]
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] =
          midA[i] === midB[j]
            ? lcs[(i + 1) * w + j + 1] + 1
            : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) { ops.push({ type: "eq", line: midA[i] }); i++; j++; }
      else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) { ops.push({ type: "del", line: midA[i] }); i++; }
      else { ops.push({ type: "add", line: midB[j] }); j++; }
    }
    while (i < n) ops.push({ type: "del", line: midA[i++] });
    while (j < m) ops.push({ type: "add", line: midB[j++] });
  }

  for (let i = endA; i < a.length; i++) ops.push({ type: "eq", line: a[i] });
  return ops;
}

export interface DiffStats { added: number; removed: number }

export function diffStats(ops: DiffOp[]): DiffStats {
  let added = 0;
  let removed = 0;
  for (const o of ops) {
    if (o.type === "add") added++;
    else if (o.type === "del") removed++;
  }
  return { added, removed };
}

export interface UnifiedOptions {
  context?: number;
  oldLabel?: string;
  newLabel?: string;
}

// Unified diff text ("--- a", "+++ b", "@@ -1,3 +1,4 @@" hunks). Empty string when the
// two texts have the same lines.
export function unifiedDiff(oldText: string, newText: string, opts: UnifiedOptions = {}): string {
  const context = Math.max(0, opts.context ?? 3);
  const ops = diffLines(oldText, newText);
  if (!ops.some((o) => o.type !== "eq")) return "";

  // Mark which op indexes belong to a hunk: changes plus `context` lines around them.
  const keep = new Array<boolean>(ops.length).fill(false);
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].type === "eq") continue;
    for (let k = Math.max(0, i - context); k <= Math.min(ops.length - 1, i + context); k++) keep[k] = true;
  }

  // Running line numbers (1-based) at the start of each op.
  const oldNo: number[] = [];
  const newNo: number[] = [];
  let o = 1;
  let n = 1;
  for (const op of ops) {
    oldNo.push(o);
    newNo.push(n);
    if (op.type !== "add") o++;
    if (op.type !== "del") n++;
  }

  const out: string[] = [`--- ${opts.oldLabel ?? "installed"}`, `+++ ${opts.newLabel ?? "update"}`];
  let i = 0;
  while (i < ops.length) {
    if (!keep[i]) { i++; continue; }
    let j = i;
    while (j < ops.length && keep[j]) j++;
    const hunk = ops.slice(i, j);
    const oldCount = hunk.filter((x) => x.type !== "add").length;
    const newCount = hunk.filter((x) => x.type !== "del").length;
    const oldStart = oldCount === 0 ? oldNo[i] - 1 : oldNo[i];
    const newStart = newCount === 0 ? newNo[i] - 1 : newNo[i];
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const x of hunk) out.push((x.type === "add" ? "+" : x.type === "del" ? "-" : " ") + x.line);
    i = j;
  }
  return out.join("\n");
}
