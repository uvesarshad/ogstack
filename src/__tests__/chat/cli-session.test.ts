// Claude CLI chat pipeline (T4: audit A1, A2, A7, A10, A14, A17, A22):
// purpose per call site, resumable CLI sessions stored in the chat file,
// context updates on resume, CLI activity rows, retry status and the billing
// badge / change notice. Driven through executeTurn and the real BarChat with a
// real ChatStore and a scripted provider.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../../providers/provider-interface";
import type { CliActivity, CliRunInfo } from "../../providers/cli/types";

const h = vi.hoisted(() => ({
  calls: [] as LLMRequest[],
  overrides: [] as Array<Record<string, unknown>>,
  configDirs: [] as unknown[],
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
}));

vi.mock("../../providers/provider-interface", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const make = () => ({
    stream: (req: LLMRequest) => {
      h.calls.push(req);
      return h.script(req);
    },
  });
  return {
    ...actual,
    getProvider: vi.fn(make),
    getProviderFor: vi.fn((_s: unknown, override: Record<string, unknown>, _cwd: unknown, configDir: unknown) => {
      h.overrides.push(override ?? {});
      h.configDirs.push(configDir);
      return make();
    }),
  };
});

import { BarChat } from "../../bar-chat";
import type { ChatStore } from "../../chat-store";
import { executeTurn, TurnDeps } from "../../chat/turn-runner";
import { TurnJob } from "../../chat/turn-registry";
import { compactSession } from "../../chat/compaction";
import { dropTrailingAssistant, updateSessionMeta } from "../../chat/session-ops";
import { clearScoutCache } from "../../chat/prompt-builder";
import {
  billingNotice,
  hashMessages,
  nextCliSession,
  planCliSession,
  sessionHash,
  withContextUpdate,
} from "../../chat/cli-session";
import { messageActivityFor, renderActivityRows, retryStatus } from "../../chat/tool-details";
import type { GStackSettings } from "../../settings";
import type { Skill } from "../../skill-loader";
import { held, installDom, makeSettings, makeSkill, makeStore, makeVault, reply, until, flush, FakeVault, Script } from "./harness";

installDom();

let vault: FakeVault;
let store: ChatStore;
let settings: GStackSettings;
let skills: Map<string, Skill>;
let saveSettings: ReturnType<typeof vi.fn>;

function cliReply(text: string, info?: Partial<CliRunInfo>, activity: CliActivity[] = []): Script {
  return async function* (req) {
    if (info) req.onRunInfo?.({ kind: "claude-cli", ...info });
    for (const a of activity) req.onActivity?.(a);
    for (const ch of text.match(/.{1,4}/gs) ?? []) yield ch;
    req.onStop?.({ reason: "complete" });
  };
}

function failing(): Script {
  return async function* (req) {
    req.onStop?.({ reason: "error", message: "boom" });
  };
}

function deps(): TurnDeps {
  return { app: vault.app, settings, store, getSkills: () => skills, saveSettings };
}

async function newChat(): Promise<string> {
  const s = await store.createSession("A.md", "A");
  return s.id;
}

async function turn(id: string, userText?: string): Promise<LLMRequest> {
  if (userText !== undefined) await store.addMessage(id, "user", userText);
  const job = new TurnJob(id, "x");
  const before = h.calls.length;
  await executeTurn(deps(), job, { sessionId: id });
  lastJob = job;
  return h.calls[before];
}
let lastJob: TurnJob | null = null;

beforeEach(() => {
  document.body.replaceChildren();
  h.calls.length = 0;
  h.overrides.length = 0;
  h.configDirs.length = 0;
  h.script = cliReply("Reply text.");
  vault = makeVault({ "A.md": "Alpha note body v1" });
  vault.setActive("A.md");
  store = makeStore(vault.app);
  settings = makeSettings({ provider: "claude-cli", cliLastBilling: {} });
  skills = new Map();
  saveSettings = vi.fn();
  clearScoutCache();
  lastJob = null;
});

// ── Pure decisions ───────────────────────────────────────────────────

describe("planCliSession (A7)", () => {
  const u = (content: string) => ({ role: "user" as const, content, timestamp: 1 });
  const a = (content: string) => ({ role: "assistant" as const, content, timestamp: 2 });
  const id = () => "new-id";

  it("resumes when kind, count and hash all match", () => {
    const prior = [u("hi"), a("hello")];
    const stored = { kind: "claude-cli" as const, id: "S1", count: 2, hash: sessionHash("k", prior), ctxHash: "c" };
    const plan = planCliSession(stored, "claude-cli", [...prior, u("next")], "CTX", "k", id)!;
    expect(plan.request).toEqual({ id: "S1", resume: true });
    expect(plan.user.content).toBe("next");
  });

  it("starts fresh on a count mismatch, a hash mismatch, another kind or another prompt key", () => {
    const prior = [u("hi"), a("hello")];
    const good = { kind: "claude-cli" as const, id: "S1", count: 2, hash: sessionHash("k", prior) };
    const hist = [...prior, u("next")];
    expect(planCliSession({ ...good, count: 4 }, "claude-cli", hist, "", "k", id)!.request).toEqual({ id: "new-id", resume: false });
    expect(planCliSession({ ...good, hash: "x" }, "claude-cli", hist, "", "k", id)!.request.resume).toBe(false);
    expect(planCliSession({ ...good, kind: "codex-cli" }, "claude-cli", hist, "", "k", id)!.request.resume).toBe(false);
    expect(planCliSession(good, "claude-cli", hist, "", "other-skill", id)!.request.resume).toBe(false);
    expect(planCliSession(undefined, "claude-cli", hist, "", "k", id)!.request).toEqual({ id: "new-id", resume: false });
  });

  it("flags a context change only when the context hash differs", () => {
    const prior = [u("hi"), a("hello")];
    const first = planCliSession(undefined, "claude-cli", [u("hi")], "CTX", "k", id)!;
    const stored = nextCliSession(first, "hello");
    expect(stored).toMatchObject({ kind: "claude-cli", id: "new-id", count: 2, hash: sessionHash("k", prior) });
    expect(planCliSession(stored, "claude-cli", [...prior, u("q")], "CTX", "k", id)!.contextChanged).toBe(false);
    expect(planCliSession(stored, "claude-cli", [...prior, u("q")], "CTX2", "k", id)!.contextChanged).toBe(true);
  });

  it("returns null when the history does not end with a user message", () => {
    expect(planCliSession(undefined, "claude-cli", [u("hi"), a("x")], "", "k", id)).toBeNull();
  });

  it("hashes roles and content only", () => {
    expect(hashMessages([u("a")])).toBe(hashMessages([{ role: "user", content: "a", timestamp: 99 }]));
    expect(hashMessages([u("a")])).not.toBe(hashMessages([a("a")]));
    expect(hashMessages([u("ab")])).not.toBe(hashMessages([u("a"), u("b")]));
  });

  it("wraps changed context in a context_update block", () => {
    const t = withContextUpdate("question", "<vault>new</vault>");
    expect(t.startsWith("<context_update>")).toBe(true);
    expect(t).toContain("<vault>new</vault>");
    expect(t.endsWith("question")).toBe(true);
  });
});

// ── Turns ────────────────────────────────────────────────────────────

describe("resumable Claude CLI sessions in executeTurn (A7, A17)", () => {
  it("first turn starts a session with the full prompt and stores it in the chat", async () => {
    const id = await newChat();
    const req = await turn(id, "hello");
    expect(req.cliSession?.resume).toBe(false);
    expect(req.cliSession?.id).toMatch(/[0-9a-f-]{36}/);
    expect(req.messages).toEqual([{ role: "user", content: "hello" }]);
    expect(req.systemPrompt).toContain("Alpha note body v1");
    const stored = store.getSession(id)!.cliSession!;
    expect(stored).toMatchObject({ kind: "claude-cli", id: req.cliSession!.id, count: 2 });
    expect(stored.ctxHash).toBeTruthy();
  });

  it("keeps the session id the CLI reports", async () => {
    const id = await newChat();
    h.script = cliReply("Reply.", { sessionId: "cli-own-id" });
    await turn(id, "hello");
    expect(store.getSession(id)!.cliSession!.id).toBe("cli-own-id");
  });

  it("the next turn resumes (full history kept for a lost-session replay; the provider sends only the last message), without a context block when nothing changed", async () => {
    const id = await newChat();
    const first = await turn(id, "hello");
    const second = await turn(id, "and then?");
    expect(second.cliSession).toEqual({ id: first.cliSession!.id, resume: true });
    expect(second.messages).toEqual([
      { role: "user", content: "hello" },
      { role: "assistant", content: "Reply text." },
      { role: "user", content: "and then?" },
    ]);
    expect(store.getSession(id)!.cliSession!.count).toBe(4);
  });

  it("a resumed turn carries a context_update when the note changed", async () => {
    const id = await newChat();
    await turn(id, "hello");
    vault.edit("A.md", "Alpha note body v2");
    const req = await turn(id, "what changed?");
    expect(req.cliSession?.resume).toBe(true);
    expect(req.messages).toHaveLength(3);
    const content = req.messages![2].content;
    expect(content.startsWith("<context_update>")).toBe(true);
    expect(content).toContain("Alpha note body v2");
    expect(content.endsWith("what changed?")).toBe(true);
    // The stored message stays the user's own text.
    const msgs = store.getSession(id)!.messages;
    expect(msgs[msgs.length - 2].content).toBe("what changed?");
    // Same context again: no block.
    const again = await turn(id, "ok");
    expect(again.messages![again.messages!.length - 1].content).toBe("ok");
  });

  it("does not re-budget or warn about history it does not send (A17)", async () => {
    const id = await newChat();
    await turn(id, "hello");
    const req = await turn(id, "next");
    expect(req.cliSession?.resume).toBe(true);
    expect(lastJob!.snapshot.warnings.some((w) => /left out/.test(w))).toBe(false);
  });

  it("Regenerate starts a fresh session with a full replay", async () => {
    const id = await newChat();
    const first = await turn(id, "hello");
    await turn(id, "second");
    await dropTrailingAssistant(store, id);
    const req = await turn(id);
    expect(req.cliSession?.resume).toBe(false);
    expect(req.cliSession?.id).not.toBe(first.cliSession!.id);
    expect(req.messages!.map((m) => m.content)).toEqual(["hello", "Reply text.", "second"]);
  });

  it("an edited earlier history (same length) starts fresh: hash mismatch", async () => {
    const id = await newChat();
    await turn(id, "hello");
    const s = store.getSession(id)!;
    await store.replaceSessionMessages(id, [{ ...s.messages[0], content: "hello, edited" }, s.messages[1]]);
    const req = await turn(id, "next");
    expect(req.cliSession?.resume).toBe(false);
    expect(req.messages).toHaveLength(3);
  });

  it("Compact starts fresh", async () => {
    const id = await newChat();
    await turn(id, "one");
    await turn(id, "two");
    await turn(id, "three");
    vi.spyOn(store, "backupSession").mockResolvedValue("_agent/chats/backups/x.bak.md");
    h.script = reply("Summary of the earlier conversation with enough words to pass the check.");
    const res = await compactSession({ app: vault.app, settings, store }, new TurnJob(id, "compacting"), id);
    expect(res.ok).toBe(true);
    h.script = cliReply("After compact.");
    const req = await turn(id, "four");
    expect(req.cliSession?.resume).toBe(false);
  });

  it("an error clears the stored session; the next turn starts fresh", async () => {
    const id = await newChat();
    await turn(id, "hello");
    h.script = failing();
    await turn(id, "breaks");
    expect(store.getSession(id)!.cliSession).toBeUndefined();
    h.script = cliReply("ok");
    const req = await turn(id, "again");
    expect(req.cliSession?.resume).toBe(false);
  });

  it("a stop mid-stream with no text clears the stored session", async () => {
    const id = await newChat();
    await turn(id, "hello");
    expect(store.getSession(id)!.cliSession).toBeDefined();
    await store.addMessage(id, "user", "stop me");
    h.script = held("").script;
    const job = new TurnJob(id, "x");
    const before = h.calls.length;
    const running = executeTurn(deps(), job, { sessionId: id });
    await until(() => h.calls.length > before);
    job.stop();
    const outcome = await running;
    expect(outcome.status).toBe("stopped");
    expect(store.getSession(id)!.cliSession).toBeUndefined();
  });

  it("switching the chat to an API provider runs without a CLI session and clears the stored one", async () => {
    const id = await newChat();
    await turn(id, "hello");
    settings.provider = "openai";
    const req = await turn(id, "now api");
    expect(req.cliSession).toBeUndefined();
    expect(store.getSession(id)!.cliSession).toBeUndefined();
  });

  it("other CLIs do not use sessions", async () => {
    settings.provider = "codex-cli";
    const id = await newChat();
    const req = await turn(id, "hello");
    expect(req.cliSession).toBeUndefined();
    expect(store.getSession(id)!.cliSession).toBeUndefined();
  });
});

describe("purpose per call site (A1)", () => {
  it("plain chat passes purpose chat and the vault config folder", async () => {
    (vault.app.vault as unknown as { configDir: string }).configDir = ".cfg";
    const id = await newChat();
    await turn(id, "hello");
    expect(h.overrides[0]).toEqual({ purpose: "chat" });
    expect(h.configDirs[0]).toBe(".cfg");
  });

  it("an agent skill on the Claude CLI passes purpose agent", async () => {
    skills.set("digger", makeSkill({ name: "digger", agent: true }));
    const id = await newChat();
    await updateSessionMeta(store, id, { skillName: "digger" });
    await store.setAgentSkill(id, "digger");
    await turn(id, "/digger");
    expect(h.overrides[0]).toMatchObject({ purpose: "agent" });
  });

  it("a non-agent skill passes purpose chat", async () => {
    skills.set("research", makeSkill());
    const id = await newChat();
    await updateSessionMeta(store, id, { skillName: "research" });
    await turn(id, "/research");
    expect(h.overrides[0]).toMatchObject({ purpose: "chat" });
  });

  it("compaction is a side call", async () => {
    const id = await newChat();
    for (const t of ["one", "two", "three"]) await turn(id, t);
    h.overrides.length = 0;
    vi.spyOn(store, "backupSession").mockResolvedValue("_agent/chats/backups/x.bak.md");
    h.script = reply("Summary of the earlier conversation with enough words to pass the check.");
    await compactSession({ app: vault.app, settings, store }, new TurnJob(id, "compacting"), id);
    expect(h.overrides[0]).toEqual({ purpose: "side" });
  });
});

describe("CLI activity and retries (A14, A10)", () => {
  const act = (type: CliActivity["type"], label: string, detail?: string): CliActivity => ({ type, label, detail, time: Date.now() });

  it("collects activity on the turn and keeps it for the finished reply (not in the chat file)", async () => {
    h.script = cliReply("Done.", undefined, [act("tool", "Read A.md"), act("denied", "Write .obsidian/x.js")]);
    const id = await newChat();
    await turn(id, "hello");
    expect(lastJob!.snapshot.activity.map((a) => a.type)).toEqual(["tool", "denied"]);
    const reply = store.getSession(id)!.messages[1];
    expect(messageActivityFor(id, reply.timestamp)).toHaveLength(2);
    const written = vi.mocked(vault.app.vault.adapter.write).mock.calls.map((c) => String(c[1])).join("\n");
    expect(written).not.toContain("Read A.md");
  });

  it("caps activity at 50 rows and counts retries", () => {
    const job = new TurnJob("s", "x");
    for (let i = 0; i < 60; i++) job.addActivity(act("tool", `t${i}`));
    expect(job.snapshot.activity).toHaveLength(50);
    expect(job.snapshot.activity[0].label).toBe("t10");
    job.addActivity(act("retry", "API retry"));
    job.addActivity(act("retry", "API retry"));
    expect(job.snapshot.retry).toEqual({ attempt: 2, textLength: 0 });
    expect(retryStatus(2)).toBe("Retrying… (attempt 2)");
  });

  it("renders rows read-only with text only; refusals are marked", () => {
    const host = document.createElement("div");
    renderActivityRows(host, [act("tool", "Read <b>x</b>.md"), act("denied", "Edit secret.md", "rule: deny"), act("retry", "overloaded")]);
    const rows = host.querySelectorAll(".gstack-bar2-activity-row");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Read <b>x</b>.md");
    expect(host.querySelector("b")).toBeNull();
    expect(rows[1].textContent).toContain("Refused: Edit secret.md");
    expect(rows[1].classList.contains("gstack-bar2-agent-tool-error")).toBe(true);
    expect(rows[1].tagName).toBe("DETAILS");
    expect(renderActivityRows(host, [])).toBeNull();
  });
});

describe("billing memory and notice (A2)", () => {
  it("stores the first subscription silently through the settings writer", async () => {
    h.script = cliReply("Hi.", { billing: "subscription" });
    const id = await newChat();
    await turn(id, "hello");
    expect(settings.cliLastBilling["claude-cli"]).toBe("subscription");
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(lastJob!.snapshot.warnings.some((w) => /billed/.test(w))).toBe(false);
  });

  it("a change to an API key shows a notice and is stored", async () => {
    settings.cliLastBilling = { "claude-cli": "subscription" };
    h.script = cliReply("Hi.", { billing: "api-key" });
    const id = await newChat();
    await turn(id, "hello");
    expect(lastJob!.snapshot.warnings.some((w) => w.startsWith("This reply was billed to an API key, not your CLI login"))).toBe(true);
    expect(settings.cliLastBilling["claude-cli"]).toBe("api-key");
    expect(saveSettings).toHaveBeenCalled();
  });

  it("the first value being an API key is not silent", () => {
    expect(billingNotice(undefined, "api-key")).toMatch(/API key/);
    expect(billingNotice(undefined, "subscription")).toBeNull();
    expect(billingNotice("api-key", "subscription")).toBe("This reply was billed to your CLI login (subscription), not an API key.");
    expect(billingNotice("subscription", "subscription")).toBeNull();
    expect(billingNotice("subscription", "unknown")).toBeNull();
  });

  it("an unchanged or unknown billing writes nothing", async () => {
    settings.cliLastBilling = { "claude-cli": "subscription" };
    h.script = cliReply("Hi.", { billing: "subscription" });
    const id = await newChat();
    await turn(id, "hello");
    h.script = cliReply("Hi.", { billing: "unknown" });
    await turn(id, "again");
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

describe("last reported model (cliLastModel)", () => {
  it("stores a new model name through the settings writer", async () => {
    settings.cliLastModel = {};
    h.script = cliReply("Hi.", { model: "claude-sonnet-4-5" });
    const id = await newChat();
    await turn(id, "hello");
    expect(settings.cliLastModel["claude-cli"]).toBe("claude-sonnet-4-5");
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("does not save when the model is unchanged, blank or not a usable name", async () => {
    settings.cliLastModel = { "claude-cli": "claude-sonnet-4-5" };
    const id = await newChat();
    h.script = cliReply("Hi.", { model: "claude-sonnet-4-5" });
    await turn(id, "one");
    h.script = cliReply("Hi.", { model: "" });
    await turn(id, "two");
    h.script = cliReply("Hi.", { model: "not a model name" });
    await turn(id, "three");
    expect(settings.cliLastModel["claude-cli"]).toBe("claude-sonnet-4-5");
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("a billing change and a model change in one turn save once, without touching the defaults", async () => {
    const before = { ...settings.cliLastModel };
    settings.cliLastBilling = { "claude-cli": "subscription" };
    h.script = cliReply("Hi.", { billing: "api-key", model: "claude-opus-4-1" });
    const id = await newChat();
    await turn(id, "hello");
    expect(settings.cliLastBilling["claude-cli"]).toBe("api-key");
    expect(settings.cliLastModel["claude-cli"]).toBe("claude-opus-4-1");
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(makeSettings().cliLastModel).toEqual(before);
  });

  it("API providers never touch it", async () => {
    settings.provider = "openai";
    settings.cliLastModel = {};
    h.script = cliReply("Hi.", { model: "gpt-x" });
    const id = await newChat();
    await turn(id, "hello");
    expect(settings.cliLastModel).toEqual({});
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

// ── Window ───────────────────────────────────────────────────────────

describe("BarChat: model chip, billing badge and activity rows (A22, A14)", () => {
  const bars: BarChat[] = [];
  afterEach(() => {
    while (bars.length) bars.pop()!.destroy();
  });

  function mount(plugin?: Record<string, unknown>): { bar: BarChat; root: HTMLElement; send(t: string): void } {
    const bar = new BarChat({ app: vault.app, settings, getSkills: () => skills, chatStore: store, plugin: plugin as never });
    bars.push(bar);
    const root = document.body.lastElementChild as HTMLElement;
    const input = root.querySelector(".gstack-bar2-input") as HTMLTextAreaElement;
    const sendBtn = root.querySelector(".gstack-bar2-send") as HTMLButtonElement;
    return {
      bar,
      root,
      send(t: string) {
        input.value = t;
        sendBtn.click();
      },
    };
  }

  it("shows the model the CLI used, a subscription badge, and the reply's activity rows", async () => {
    h.script = cliReply("Answer.", { model: "claude-sonnet-4-5", billing: "subscription" }, [
      { type: "tool", label: "Grep plan", time: 1 },
    ]);
    const plugin = { app: vault.app, settings, saveSettings: vi.fn(async () => undefined), scheduleSaveSettings: vi.fn() };
    const m = mount(plugin);
    m.bar.show();
    m.send("hello");
    await until(() => !m.bar.isBusy());
    await flush();
    const chip = m.root.querySelector(".gstack-bar2-model-chip")!;
    expect(chip.textContent).toContain("claude-cli · claude-sonnet-4-5");
    expect(chip.querySelector(".gstack-bar2-billing-badge")!.textContent).toBe("subscription");
    expect(plugin.scheduleSaveSettings).toHaveBeenCalled();
    const reply = m.root.querySelector(".gstack-bar2-msg-assistant:not(.gstack-bar2-msg-streaming)")!;
    expect(reply.querySelector(".gstack-bar2-activity-row")!.textContent).toContain("Grep plan");
  });

  it("an API-key run shows the API key badge and the notice line", async () => {
    settings.cliLastBilling = { "claude-cli": "subscription" };
    h.script = cliReply("Answer.", { billing: "api-key" });
    const m = mount({ app: vault.app, settings, saveSettings: vi.fn(async () => undefined) });
    m.bar.show();
    m.send("hello");
    await until(() => !m.bar.isBusy());
    await flush();
    expect(m.root.querySelector(".gstack-bar2-billing-badge")!.textContent).toBe("API key");
    expect(m.root.textContent).toContain("This reply was billed to an API key, not your CLI login");
  });

  it("API providers show no badge", async () => {
    settings.provider = "openai";
    h.script = reply("Answer.");
    const m = mount();
    m.bar.show();
    m.send("hello");
    await until(() => !m.bar.isBusy());
    await flush();
    expect(m.root.querySelector(".gstack-bar2-billing-badge")).toBeNull();
  });

  it("a retry shows in the live status line until text arrives", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    h.script = async function* (req) {
      req.onActivity?.({ type: "retry", label: "API retry (overloaded)", time: 1 });
      await gate;
      yield "late text";
      req.onStop?.({ reason: "complete" });
    };
    const m = mount();
    m.bar.show();
    m.send("hello");
    await until(() => m.root.querySelector(".gstack-bar2-msg-streaming > .gstack-bar2-msg-status")?.textContent === "Retrying… (attempt 1)");
    release();
    await until(() => !m.bar.isBusy());
  });
});
