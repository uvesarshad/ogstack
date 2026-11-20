#!/usr/bin/env node
// A tiny stand-in for the `claude` program, used by the real-process spawn test
// (src/__tests__/providers/cli-spawn.test.ts). It needs no account and no network.
//
// What it does: reads the prompt from stdin, writes a record of what it was given
// (argv, the prompt, environment variable NAMES) to `fake-claude-record.json` in
// its working directory, then prints a minimal Claude `stream-json` run.
//
// Mode: the value after `--model` (`--model fake-hang`), or the FAKE_CLI_MODE
// environment variable, or "normal". The model flag is the reliable marker because
// ogstack's environment scrubbing drops unknown variables.
//   normal     init, text deltas, assistant message, result with usage, exit 0
//   hang       prints a first delta, then never exits; also starts a sleeping child
//   stubborn   like hang, but ignores SIGINT and SIGTERM (only SIGKILL stops it)
//   error      prints an error result and exits 1
//   grandchild finishes normally and exits, but a child it started keeps stdout open
//   (`--version` prints a version; `auth status` prints a login summary, no personal fields.)
//
// Files written into the working directory: fake-claude-record.json,
// fake-claude.pid (this process), fake-claude-child.pid (the child, hang/grandchild).
//
// Never prints values of secret-looking environment variables: only names are
// recorded, plus the values of a short list of harmless variables.

import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
const SAFE_VALUE_NAMES = ["NO_COLOR", "CLAUDE_CODE_MAX_OUTPUT_TOKENS", "TERM", "LANG"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");

if (argv.includes("--version")) {
  process.stdout.write("0.0.0-fake (Fake Claude Code)\n");
  process.exit(0);
}
if (argv[0] === "auth" && argv[1] === "status") {
  process.stdout.write(JSON.stringify({ loggedIn: true, authMethod: "claude.ai" }) + "\n");
  process.exit(0);
}

const modelIdx = argv.indexOf("--model");
const modelArg = modelIdx >= 0 ? argv[modelIdx + 1] ?? "" : "";
const mode = (process.env.FAKE_CLI_MODE || (modelArg.startsWith("fake-") ? modelArg.slice(5) : "normal")) || "normal";

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

// Files the CLI is pointed at by flag (settings, system prompt). They may already
// be gone by the time this runs; that is recorded, not an error.
function readFlagFiles() {
  const out = {};
  for (const flag of ["--settings", "--append-system-prompt-file", "--system-prompt-file"]) {
    const i = argv.indexOf(flag);
    if (i < 0 || !argv[i + 1]) continue;
    try {
      out[flag] = { path: argv[i + 1], content: readFileSync(argv[i + 1], "utf8") };
    } catch (e) {
      out[flag] = { path: argv[i + 1], error: String(e && e.code ? e.code : e) };
    }
  }
  return out;
}

function startChild(holdStdout) {
  const child = spawn(
    process.execPath,
    ["-e", "setInterval(() => {}, 1000); setTimeout(() => process.exit(0), 60000);"],
    { stdio: ["ignore", holdStdout ? "inherit" : "ignore", "ignore"], windowsHide: true }
  );
  child.unref();
  try {
    writeFileSync(join(process.cwd(), "fake-claude-child.pid"), String(child.pid));
  } catch {
    /* best effort */
  }
  return child;
}

const prompt = await readStdin();

const env = {};
for (const name of SAFE_VALUE_NAMES) if (process.env[name] !== undefined) env[name] = process.env[name];
try {
  writeFileSync(join(process.cwd(), "fake-claude.pid"), String(process.pid));
  writeFileSync(
    join(process.cwd(), "fake-claude-record.json"),
    JSON.stringify({
      mode,
      pid: process.pid,
      cwd: process.cwd(),
      argv,
      stdin: prompt,
      envNames: Object.keys(process.env).sort(),
      env,
      flagFiles: readFlagFiles(),
    })
  );
} catch {
  /* a read-only cwd must not break the run */
}

const sessionId = "00000000-0000-4000-8000-000000000000";
// The init event as the real CLI prints it on a subscription login (apiKeySource "none").
emit({
  type: "system",
  subtype: "init",
  apiKeySource: "none",
  claude_code_version: "0.0.0-fake",
  model: modelArg || "fake-model",
  session_id: sessionId,
  permissionMode: "default",
  tools: ["Read", "Grep", "Glob"],
});
// Also echo the record as an event: a debug aid when running the fake by hand.
emit({ type: "system", subtype: "fake_record", mode, argv, envNames: Object.keys(process.env).sort() });

const delta = (text) =>
  emit({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });

if (mode === "error") {
  process.stderr.write("fake-claude: simulated failure\n");
  emit({
    type: "result",
    subtype: "error_during_execution",
    is_error: true,
    result: "simulated failure",
    session_id: sessionId,
    errors: ["simulated failure"],
  });
  process.exitCode = 1;
} else if (mode === "hang" || mode === "stubborn") {
  if (mode === "stubborn") {
    process.on("SIGINT", () => {});
    process.on("SIGTERM", () => {});
  }
  startChild(false);
  emit({ type: "stream_event", event: { type: "message_start", message: { role: "assistant" } } });
  delta("Hanging now");
  setInterval(() => {}, 1000); // keep the event loop alive until killed
  await new Promise(() => {}); // never resolves
} else {
  if (mode === "grandchild") startChild(true); // keeps our stdout open after we exit
  emit({ type: "stream_event", event: { type: "message_start", message: { role: "assistant" } } });
  delta("Hello ");
  await sleep(20);
  delta("from fake claude");
  emit({ type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "end_turn" } } });
  emit({
    type: "assistant",
    message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "Hello from fake claude" }] },
  });
  emit({
    type: "result",
    subtype: "success",
    is_error: false,
    result: "Hello from fake claude",
    session_id: sessionId,
    usage: { input_tokens: 11, output_tokens: 7, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  });
}
