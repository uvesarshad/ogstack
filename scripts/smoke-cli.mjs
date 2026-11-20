#!/usr/bin/env node
// Opt-in smoke test for the CLI providers: `npm run smoke:cli`.
//
// Runs one short read-only turn through the real CliProvider against each CLI
// installed on this machine (claude, codex, gemini), then aborts a second run to
// check the kill path, and prints a short table. It spends a few subscription
// requests and is never run in CI. Re-run it on every new CLI release
// (see RELEASING.md and docs/infra/testing.md).
//
// Options (environment):
//   OGSTACK_SMOKE_MODEL_CLAUDE / _CODEX / _GEMINI   model to use (Claude defaults to `haiku`)
// Extra arguments are passed to vitest, e.g. `npm run smoke:cli -- -t "Claude"`.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "ogstack-smoke-report-"));
const report = join(dir, "report.json");

console.log("ogstack CLI smoke test: runs the installed claude / codex / gemini once each (uses a few requests of your own accounts).\n");

const win = process.platform === "win32";
const res = spawnSync(
  win ? "npx.cmd" : "npx",
  ["vitest", "run", "src/__tests__/smoke/cli-smoke.test.ts", ...process.argv.slice(2)],
  {
    cwd: root,
    stdio: "inherit",
    shell: win, // npx is a .cmd shim on Windows; every argument here is a constant or the user's own
    env: { ...process.env, OGSTACK_SMOKE: "1", OGSTACK_SMOKE_REPORT: report },
  }
);

let rows = [];
try {
  if (existsSync(report)) rows = JSON.parse(readFileSync(report, "utf8"));
} catch {
  /* vitest's own output above is enough */
}
rmSync(dir, { recursive: true, force: true });

if (rows.length === 0) {
  console.log("\nNo CLI was smoke-tested (none installed, or the run stopped early).");
} else {
  const pad = (v, n) => String(v ?? "").padEnd(n);
  console.log("\nCLI            version   model         billing       flags reply kill");
  for (const r of rows) {
    console.log(`${pad(r.cli, 14)} ${pad(r.version, 9)} ${pad(r.model || "(default)", 13)} ${pad(r.billing, 13)} ${pad(r.flags, 5)} ${pad(r.reply, 5)} ${r.kill}`);
  }
  const warnings = rows.flatMap((r) => r.warnings.map((w) => `${r.cli}: ${w}`));
  if (warnings.length) {
    console.log("\n!!! WARNINGS !!!");
    for (const w of warnings) console.log(`  - ${w}`);
  }
  if (rows.some((r) => r.billing !== "subscription")) {
    console.log("\n!!! At least one CLI did not report subscription billing. Do not ship until you know why. !!!");
  }
}
process.exit(res.status ?? 1);
