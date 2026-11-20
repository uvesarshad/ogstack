// Opt-in smoke test: one read-only turn through the REAL CliProvider and the REAL
// claude / codex / gemini programs installed on this machine (audit A11, A13).
// It spends a few subscription requests, so it is skipped unless OGSTACK_SMOKE=1.
// Run it with `npm run smoke:cli` (scripts/smoke-cli.mjs), never in CI.
//
// Per installed CLI it checks: the flags are accepted (a reply arrives), the run
// info reports a version and how the turn is billed (warns loudly when it is not
// the subscription), and the kill path works (a second run is aborted mid-stream).
// Environment overrides: OGSTACK_SMOKE_MODEL_CLAUDE / _CODEX / _GEMINI pick the model
// (Claude defaults to the cheap `haiku` alias, the others to the CLI's own default);
// OGSTACK_SMOKE_REPORT is a file path the results are written to as JSON.
import { describe, it, expect } from "vitest";
import {
  CliProvider,
  BINARY_NAMES,
  CLI_LABELS,
  type ChildProcessModule,
  type CliKind,
  type CliRunInfo,
  getCliStatus,
} from "../../providers/cli";
import { DEFAULT_SETTINGS } from "../../settings";
import type { LLMRequest, StopInfo } from "../../providers/provider-interface";

const ENABLED = typeof process !== "undefined" && process.env.OGSTACK_SMOKE === "1";

/** Oldest versions this plugin has been checked against. Re-test and raise on each new CLI release. */
const MIN_VERSIONS: Partial<Record<CliKind, string>> = { "claude-cli": "2.1.329", "codex-cli": "0.169.0" };
const KINDS: CliKind[] = ["claude-cli", "codex-cli", "gemini-cli"];
const DEFAULT_MODELS: Record<CliKind, string> = { "claude-cli": "haiku", "codex-cli": "", "gemini-cli": "" };

interface Row {
  cli: string;
  installed: boolean;
  version: string;
  model: string;
  billing: string;
  flags: string;
  reply: string;
  kill: string;
  warnings: string[];
}

const NOTE = "# Smoke note\n\nThe secret word is PINEAPPLE-42.\n";

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

async function loadNode() {
  try {
    const [cp, fs, os, path] = await Promise.all([
      import("node:child_process"),
      import("node:fs"),
      import("node:os"),
      import("node:path"),
    ]);
    return { cp, fs, os, path };
  } catch {
    return null;
  }
}

const node = ENABLED ? await loadNode() : null;

/** Find an executable on PATH (adds PATHEXT on Windows). Returns null when not installed. */
function which(name: string): string | null {
  if (!node) return null;
  const win = process.platform === "win32";
  const exts = win ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const dir of (process.env.PATH ?? process.env.Path ?? "").split(node.path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = node.path.join(dir, name + ext);
      try {
        if (node.fs.statSync(candidate).isFile()) return candidate;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

function probeVersion(bin: string): string | null {
  if (!node) return null;
  const shim = /\.(cmd|bat)$/i.test(bin);
  // A .cmd shim needs a shell; the command line is built from a path found on PATH plus a constant.
  const r = shim
    ? node.cp.spawnSync(`"${bin}" --version`, { shell: true, encoding: "utf8", timeout: 20_000 })
    : node.cp.spawnSync(bin, ["--version"], { encoding: "utf8", timeout: 20_000 });
  if (r.status !== 0) return null;
  const m = /(\d+\.\d+\.\d+)/.exec(String(r.stdout));
  return m ? m[1] : String(r.stdout).trim().slice(0, 40) || null;
}

const found = KINDS.map((kind) => {
  const bin = ENABLED ? which(BINARY_NAMES[kind]) : null;
  return { kind, bin, version: bin ? probeVersion(bin) : null };
});

const rows: Row[] = [];

function writeReport(current: Row): void {
  for (const w of current.warnings) console.warn(`!! ${current.cli}: ${w}`);
  const out = process.env.OGSTACK_SMOKE_REPORT;
  if (out && node) {
    // scripts/smoke-cli.mjs reads this file and prints the table after vitest exits.
    try { node.fs.writeFileSync(out, JSON.stringify(rows, null, 2)); } catch { /* warnings above are enough */ }
    return;
  }
  const table = rows
    .map((r) => `${r.cli.padEnd(16)} ${r.version.padEnd(9)} ${r.billing.padEnd(13)} flags:${r.flags.padEnd(5)} reply:${r.reply.padEnd(5)} kill:${r.kill}`)
    .join("\n");
  console.log(`\nogstack CLI smoke results\n${table}\n`);
}

describe.skipIf(!ENABLED || !node)("CLI smoke (real CLIs, opt-in: OGSTACK_SMOKE=1)", () => {
  const N = node!;

  for (const { kind, bin, version } of found) {
    it.skipIf(!bin)(`${CLI_LABELS[kind]}: flags, billing, reply and kill path`, async () => {
      const row: Row = {
        cli: CLI_LABELS[kind], installed: true, version: version ?? "?", model: "", billing: "?",
        flags: "FAIL", reply: "FAIL", kill: "FAIL", warnings: [],
      };
      rows.push(row);

      const min = MIN_VERSIONS[kind];
      if (min && version && /^\d/.test(version) && compareVersions(version, min) < 0) {
        row.warnings.push(`installed ${version} is older than the minimum tested version ${min}`);
      }

      const vault = N.fs.mkdtempSync(N.path.join(N.os.tmpdir(), "ogstack-smoke-"));
      try {
        N.fs.writeFileSync(N.path.join(vault, "note.md"), NOTE);
        const model = process.env[`OGSTACK_SMOKE_MODEL_${kind.split("-")[0].toUpperCase()}`] ?? DEFAULT_MODELS[kind];
        const provider = (): CliProvider =>
          new CliProvider(kind, model, bin!, vault, { purpose: "chat" }, {
            childProcess: N.cp as unknown as ChildProcessModule,
            resolveBinary: (n) => n,
            binaryExists: () => true,
            idleTimeoutMs: 120_000,
            totalTimeoutMs: 240_000,
          });

        // 1) One read-only turn.
        const infos: CliRunInfo[] = [];
        const stops: StopInfo[] = [];
        const req: LLMRequest = {
          systemPrompt: "You are a terse assistant. Answer in one short line.",
          userMessage: "Read note.md in the current folder and reply with only the secret word it contains.",
          onRunInfo: (i) => infos.push(i),
          onStop: (s) => stops.push(s),
        };
        let reply = "";
        let failure = "";
        try {
          for await (const c of provider().stream(req)) reply += c;
          row.flags = "ok";
        } catch (e) {
          failure = (e as Error).message;
          row.warnings.push(`turn failed: ${failure.split("\n")[0]}`);
          if (/too old|unknown option|unrecognized|unexpected argument/i.test(failure)) {
            row.warnings.push("a flag was rejected: check the CLI version and docs/api/cli-providers.md");
          }
        }
        row.reply = reply.trim() ? "ok" : "FAIL";
        if (reply.trim() && !reply.includes("PINEAPPLE-42")) {
          row.warnings.push(`reply did not contain the note's secret word (got: ${reply.trim().slice(0, 60)})`);
        }

        // 2) What the CLI said about the run.
        const merged: Partial<CliRunInfo> = Object.assign({}, ...infos);
        if (merged.version) row.version = merged.version;
        row.model = merged.model ?? model;
        row.billing = merged.billing ?? "unknown";
        let billingSource = "run";
        if (row.billing === "unknown") {
          // Codex and Gemini don't say in their event stream which account a run
          // bills; ask the free login-status check instead (same as the settings card).
          const st = await getCliStatus(kind, { ...DEFAULT_SETTINGS, cliPaths: { [kind]: bin as string } }, { childProcess: N.cp as unknown as ChildProcessModule });
          if (st.billing !== "unknown") { row.billing = st.billing; billingSource = "status"; }
        }
        if (!merged.version && !version) row.warnings.push("no version reported");
        if (row.billing !== "subscription") {
          row.warnings.push(
            `BILLING IS NOT THE SUBSCRIPTION (reported by ${billingSource}: ${row.billing}${merged.apiKeySource ? `, source ${merged.apiKeySource}` : ""}). ` +
            `Turns would be charged to an API account. Check for an API key in the environment.`
          );
        }

        // 3) Kill path: abort a long second run once its first output arrives.
        const ac = new AbortController();
        const longReq: LLMRequest = {
          systemPrompt: "You are a terse assistant.",
          userMessage: "Count from 1 to 300, one number per line, with no other text.",
          signal: ac.signal,
        };
        const t0 = Date.now();
        let aborted = false;
        let abortedAt = 0;
        try {
          for await (const c of provider().stream(longReq)) {
            if (c && !aborted) {
              aborted = true;
              abortedAt = Date.now();
              ac.abort();
            }
          }
          row.warnings.push(aborted ? "run finished instead of being aborted" : "second run produced no output");
        } catch (e) {
          const isAbort = (e as Error).name === "AbortError";
          const tookMs = Date.now() - (abortedAt || t0);
          if (aborted && isAbort && tookMs < 15_000) row.kill = "ok";
          else row.warnings.push(`kill path: ${isAbort ? `ended ${tookMs} ms after abort` : (e as Error).message.split("\n")[0]}`);
        }

        expect(failure, "the turn must succeed: the flags ogstack passes were rejected or the CLI is not signed in").toBe("");
        expect(row.reply, "a reply must arrive").toBe("ok");
        expect(row.kill, "aborting a run must stop it quickly").toBe("ok");
      } finally {
        try { N.fs.rmSync(vault, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* temp dir */ }
        writeReport(row);
      }
    }, 600_000);
  }

  it("prints which CLIs were found", () => {
    const missing = found.filter((f) => !f.bin).map((f) => CLI_LABELS[f.kind]);
    if (missing.length) console.log(`Not installed (skipped): ${missing.join(", ")}`);
    expect(found.some((f) => f.bin), "none of claude, codex or gemini is installed: nothing was smoke-tested").toBe(true);
  });
});
