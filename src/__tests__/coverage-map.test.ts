// COVERAGE MAP for audit A90 ("Test coverage misses every P0 path") and the
// "Integration tests" enhancement. Built by checking, for each untested item the audit lists,
// which existing test exercises the CURRENT behaviour (many were added while fixing A1-A7 etc.).
// Paths are relative to src/__tests__/. "NEW" marks files added by this pass.
//
//  1. handleSend          chat/lifecycle.test.ts (input handling, double send, declined disclosure),
//                         chat/ui.test.ts (Enter/IME/slash popup), chat/lifecycle-e2e.test.ts (NEW: persisted)
//  2. ensureSession       lazily-created bound session ("createBoundSession" today): chat/lifecycle.test.ts
//                         (session binding), chat/lifecycle-e2e.test.ts (NEW: round trip)
//  3. session switching   chat/lifecycle.test.ts (note switch, re-show, sidebar select), chat/ui.test.ts (picker),
//                         chat/lifecycle-e2e.test.ts (NEW: switch mid-reply, two sessions in one sidebar)
//  4. buildLLMHistory     chat/units.test.ts (history: replay, budget, alternation), chat/lifecycle.test.ts
//                         (empty reply never replayed), chat/lifecycle-e2e.test.ts (NEW: after reload)
//  5. agent prompt/history path   chat/agent-chat.test.ts, chat/lifecycle.test.ts (agent chats), chat/units.test.ts
//  6. compaction          chat/units.test.ts (helpers), chat/lifecycle.test.ts (compaction safety),
//                         chat/lifecycle-e2e.test.ts (NEW: failure keeps history on disk, success is durable)
//  7. stop/abort          chat/lifecycle.test.ts (stop then resend, A9 lock), chat/ui.test.ts (Esc),
//                         chat/units.test.ts (turn registry), chat/lifecycle-e2e.test.ts (NEW: stop then reload)
//  8. free-chat context lifecycle   chat/lifecycle.test.ts (scratch draft), chat/lifecycle-e2e.test.ts (NEW: stays
//                         free when a note opens later; survives reload)
//  9. `$` replacement     context-builder.test.ts (injectVaultContext, "$ patterns safe"), skill-runner.test.ts
// 10. attachments in BFS  context-builder.test.ts ("never reads images or PDFs"), context-builder-discovery.test.ts
// 11. Scout default config   settings-migration.test.ts (scout model default A20), main.test.ts (DEFAULT_SETTINGS),
//                         providers/provider-factory.test.ts (defaultScoutModel), context-scout.test.ts
// 12. SSE error/max_tokens handling   providers/stream-core.test.ts, providers/claude-stream.test.ts,
//                         providers/http-providers.test.ts, providers/stream-fixtures.test.ts (NEW: every split
//                         offset, in-stream errors, safety, abort cancels the reader, for all five HTTP providers)
// 13. CLI lifecycle       providers/cli.test.ts (spawn, stream, exit, timeouts, abort/kill, Windows shims)
// 14. write-tool path traversal   vault-tools-security.test.ts, security-regressions.test.ts (NEW: generated
//                         corpus, accepted-path invariants, _agent/ and dot-folder refusal, privacy across context,
//                         mentions and every tool, prompt-injection render payloads)
// 15. YAML block indicators       yaml-mini.test.ts (A54: >-, |-, |+, digits, list comments, multi-line lists)
// 16. settings race       main.test.ts (A33 persistence), settings-race.test.ts (NEW: interleavings never lose the key)
//
// Also NEW: obsidian-mock.test.ts (the shared mock's Modal/Setting/PluginSettingTab are constructible).
//
// Known real bugs found by the new tests are pinned with it.fails(...) and a "BUG:" comment:
//   - chat/lifecycle-e2e.test.ts: bar does not re-sync to the open note after a reply that streamed across a note switch
//   - security-regressions.test.ts: isExcludedPath is not Unicode-normalising (NFD path vs NFC exclude folder)
//   - security-regressions.test.ts: defangMarkdown leaves an <img> intact when a backtick sits inside the tag
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(fileURLToPath(import.meta.url), "utf8");
const mapBlock = source.split("\n").filter((l) => l.startsWith("//")).join("\n");

const ITEMS = [
  "handleSend",
  "ensureSession",
  "session switching",
  "buildLLMHistory",
  "agent prompt/history path",
  "compaction",
  "stop/abort",
  "free-chat context lifecycle",
  "`$` replacement",
  "attachments in BFS",
  "Scout default config",
  "SSE error/max_tokens handling",
  "CLI lifecycle",
  "write-tool path traversal",
  "YAML block indicators",
  "settings race",
];

describe("A90 coverage map", () => {
  it.each(ITEMS)("lists %s", (item) => {
    expect(mapBlock).toContain(item);
  });

  it("numbers every item once, in order", () => {
    const numbers = [...mapBlock.matchAll(/^\/\/\s{1,2}(\d{1,2})\. /gm)].map((m) => Number(m[1]));
    expect(numbers).toEqual(ITEMS.map((_, i) => i + 1));
  });

  it("every test file the map cites exists", () => {
    const cited = new Set([...mapBlock.matchAll(/[\w./-]+\.test\.ts/g)].map((m) => m[0]));
    expect(cited.size).toBeGreaterThan(15);
    const missing = [...cited].filter((p) => !existsSync(join(here, p)));
    expect(missing).toEqual([]);
  });
});
