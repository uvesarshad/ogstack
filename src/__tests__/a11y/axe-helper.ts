// Shared helper for the accessibility checks (audit A23): runs axe-core on a piece
// of DOM in jsdom and fails on serious or critical violations.
//
// jsdom has no layout engine and no real stylesheet, so rules that need pixels are
// switched off here. Everything else axe knows runs as normal.
import axe from "axe-core";
import { expect } from "vitest";

/** Rules jsdom cannot evaluate. Each one needs real rendering, so it would only give false results. */
const RULES_JSDOM_CANNOT_EVALUATE = [
  "color-contrast", // needs computed colours from real CSS (and canvas)
  "color-contrast-enhanced",
  "target-size", // needs element geometry (no layout in jsdom)
  "link-in-text-block", // needs computed colours
];

/**
 * Not page-level checks: the surfaces under test are fragments (a modal body, the
 * chat window), not whole pages, so "all content must sit in a landmark" does not apply.
 */
const RULES_FOR_WHOLE_PAGES_ONLY = ["region"];

export interface A11yViolation {
  id: string;
  impact: string;
  help: string;
  nodes: string[];
}

/** Run axe on `root` (which must be attached to the document) and return serious/critical violations. */
export async function seriousViolations(root: HTMLElement): Promise<A11yViolation[]> {
  expect(root.isConnected, "attach the element to document.body before checking it").toBe(true);
  const rules: Record<string, { enabled: boolean }> = {};
  for (const id of [...RULES_JSDOM_CANNOT_EVALUATE, ...RULES_FOR_WHOLE_PAGES_ONLY]) rules[id] = { enabled: false };
  const results = await axe.run(root, { rules, resultTypes: ["violations"] });
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({
      id: v.id,
      impact: String(v.impact),
      help: v.help,
      nodes: v.nodes.map((n) => `${n.target.join(" ")}  ${n.html.slice(0, 120)}`),
    }));
}

/**
 * Fails the test on any serious/critical violation, printing each rule and the
 * elements it hit. `known` lists rule ids that are real violations in code the
 * test does not own: they are reported with console.warn and not failed on, so
 * the owner can fix them later. Keep that list empty unless a fix is pending.
 */
export async function expectAccessible(root: HTMLElement, known: string[] = []): Promise<void> {
  const all = await seriousViolations(root);
  const tolerated = all.filter((v) => known.includes(v.id));
  for (const v of tolerated) console.warn(`[a11y known violation] ${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.join("\n  ")}`);
  const failing = all.filter((v) => !known.includes(v.id));
  const report = failing.map((v) => `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.join("\n    ")}`).join("\n  ");
  expect(failing, `accessibility violations:\n  ${report}`).toEqual([]);
}
