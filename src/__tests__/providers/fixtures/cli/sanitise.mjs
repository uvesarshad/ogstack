// Turn a raw CLI JSONL transcript into a committed parser fixture.
//   node sanitise.mjs <raw.jsonl> <out.jsonl> <absolute-vault-path>
// - the vault path becomes /vault, the home folder /home/user, temp folders /tmp/scratch
// - Claude system/init keeps only the fields the parsers or a reader need
//   (drops the command, skill, plugin, agent and memory lists)
// - hook events keep their structure, never their output
// - request ids, emails, org / account ids and credential expiry are dropped
// - thinking signatures are replaced with "redacted"
// - streamed tool input (input_json_delta) is joined into one delta per
//   content block, because the vault path is split across chunks
import fs from "node:fs";
import os from "node:os";

const [rawPath, outPath, vaultArg] = process.argv.slice(2);
if (!rawPath || !outPath || !vaultArg) {
  console.error("usage: node sanitise.mjs <raw.jsonl> <out.jsonl> <absolute-vault-path>");
  process.exit(2);
}
const vault = vaultArg.replace(/\/+$/, "");
const vaults = [...new Set([vault, vault.replace(/^\/private\/tmp\//, "/tmp/")])].sort((a, b) => b.length - a.length);
const home = os.homedir();

const INIT_KEEP = ["type", "subtype", "cwd", "session_id", "tools", "mcp_servers", "model", "permissionMode",
  "apiKeySource", "claude_code_version", "output_style", "capabilities", "served_by_anthropic", "uuid"];
const HOOK_KEEP = ["type", "subtype", "hook_id", "hook_name", "hook_event", "outcome", "exit_code", "uuid", "session_id"];
const DROP_KEY = /^(request_id|requestId|credential_expires_at|email|.*org_?id|organization.*|account.*|orgName|orgId)$/i;

const fixStr = (s) => {
  for (const v of vaults) s = s.split(v).join("/vault");
  s = s.split(home).join("/home/user");
  return s.replace(/\/(?:private\/)?tmp\/claude-\d+\/[^\s"']*/g, "/tmp/scratch");
};
const clean = (o) => {
  if (Array.isArray(o)) return o.map(clean);
  if (o && typeof o === "object") {
    const r = {};
    for (const [k, v] of Object.entries(o)) if (!DROP_KEY.test(k)) r[k] = clean(v);
    return r;
  }
  return typeof o === "string" ? fixStr(o) : o;
};
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

const events = fs.readFileSync(rawPath, "utf8").split("\n").filter((l) => l.trim()).map((l) => {
  try { return JSON.parse(l); } catch { return l; }
});

// Join input_json_delta per content block.
const result = [];
let pending = new Map(); // block index -> { event, parts }
for (const e of events) {
  if (e && typeof e === "object" && e.type === "stream_event") {
    const ev = e.event ?? {};
    if (ev.type === "message_start") pending = new Map();
    if (ev.type === "content_block_delta" && ev.delta?.type === "input_json_delta") {
      const part = ev.delta.partial_json ?? "";
      const open = pending.get(ev.index);
      if (open) { open.parts.push(part); continue; }
      if (part !== "") pending.set(ev.index, { event: e, parts: [part] });
      result.push(e);
      continue;
    }
    if (ev.type === "content_block_stop" && pending.has(ev.index)) {
      const open = pending.get(ev.index);
      pending.delete(ev.index);
      open.event.event.delta.partial_json = open.parts.join("");
    }
  }
  result.push(e);
}

const lines = result.map((e) => {
  if (typeof e === "string") return fixStr(e);
  let o = e;
  if (o.type === "system" && o.subtype === "init") o = pick(o, INIT_KEEP);
  else if (o.type === "system" && typeof o.subtype === "string" && o.subtype.startsWith("hook_")) o = pick(o, HOOK_KEEP);
  return JSON.stringify(clean(o)).replace(/"signature":"[^"]*"/g, '"signature":"redacted"');
});
fs.writeFileSync(outPath, lines.join("\n") + "\n");
