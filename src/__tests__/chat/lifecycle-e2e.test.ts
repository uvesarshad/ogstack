// End-to-end chat lifecycle with a REAL disk round trip (A90 / "chat-lifecycle tests"):
// real BarChat + real ChatStore over an in-memory adapter + a scripted provider stream.
// Everything a user can do across a reload: failed/empty/stopped turns, note switches while a
// reply streams, compaction, skills and mentions, edits between turns. Complements lifecycle.test.ts
// (which keeps sessions in memory only).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../../providers/provider-interface";

const h = vi.hoisted(() => ({
  notices: [] as string[],
  calls: [] as LLMRequest[],
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
}));

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  class Notice {
    constructor(public message: string) {
      h.notices.push(message);
    }
    hide(): void {}
    setMessage(): void {}
  }
  return { ...actual, Notice };
});

vi.mock("../../providers/provider-interface", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const make = () => ({
    stream: (req: LLMRequest) => {
      h.calls.push(req);
      return h.script(req);
    },
  });
  return { ...actual, getProvider: vi.fn(make), getProviderFor: vi.fn(make) };
});

import { BarChat } from "../../bar-chat";
import { ChatStore, SCRATCH_NOTE_PATH } from "../../chat-store";
import { ProviderHttpError } from "../../providers/errors";
import { clearScoutCache } from "../../chat/prompt-builder";
import type { GStackSettings } from "../../settings";
import type { Skill } from "../../skill-loader";
import { flush, held, installDom, makeSettings, makeSkill, makeVault, reply, until, FakeVault } from "./harness";

installDom();

class Adapter {
  files = new Map<string, string>();
  mtimes = new Map<string, number>();
  folders = new Set<string>();
  clock = 1000;
  private tick(p: string) { this.mtimes.set(p, ++this.clock); }
  exists = vi.fn(async (p: string) => this.files.has(p) || this.folders.has(p));
  mkdir = vi.fn(async (p: string) => { this.folders.add(p); });
  write = vi.fn(async (p: string, c: string) => { this.files.set(p, c); this.tick(p); });
  read = vi.fn(async (p: string) => {
    if (!this.files.has(p)) throw new Error(`ENOENT: ${p}`);
    return this.files.get(p)!;
  });
  remove = vi.fn(async (p: string) => { this.files.delete(p); this.mtimes.delete(p); });
  stat = vi.fn(async (p: string) => (this.files.has(p) ? { mtime: this.mtimes.get(p) ?? 0 } : null));
  list = vi.fn(async (folder: string) => {
    const prefix = folder + "/";
    const files = [...this.files.keys()].filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes("/"));
    const folders = [...this.folders].filter((d) => d.startsWith(prefix) && !d.slice(prefix.length).includes("/"));
    return { files, folders };
  });
}

let vault: FakeVault;
let adapter: Adapter;
let store: ChatStore;
let settings: GStackSettings;
let skills: Map<string, Skill>;
const bars: BarChat[] = [];

async function openStore(): Promise<ChatStore> {
  const plugin = { app: vault.app, loadData: vi.fn(async () => ({})), saveData: vi.fn(async () => undefined), registerEvent: vi.fn() };
  const s = new ChatStore(plugin as never);
  await s.load();
  return s;
}

function mount(chatStore: ChatStore, opts: { embedded?: boolean } = {}) {
  const host = opts.embedded ? document.body.appendChild(document.createElement("div")) : undefined;
  const bar = new BarChat({
    app: vault.app,
    settings,
    getSkills: () => skills,
    chatStore,
    host,
    followActiveLeaf: !opts.embedded,
  });
  bars.push(bar);
  const root = (host ?? document.body.lastElementChild) as HTMLElement;
  const input = root.querySelector(".gstack-bar2-input") as HTMLTextAreaElement;
  const sendBtn = root.querySelector(".gstack-bar2-send") as HTMLButtonElement;
  return {
    bar,
    root,
    input,
    send(text: string) {
      input.value = text;
      sendBtn.click();
    },
  };
}

async function settle(bar: BarChat): Promise<void> {
  await until(() => !bar.isBusy());
  await flush();
}

const roles = (req: LLMRequest) => (req.messages ?? []).map((m) => m.role);

/** Every request must be a valid chat: starts with user, alternates, ends with user, no blank turns. */
function expectWellFormed(req: LLMRequest): void {
  const msgs = req.messages ?? [];
  expect(msgs.length).toBeGreaterThan(0);
  expect(msgs[0].role).toBe("user");
  expect(msgs[msgs.length - 1].role).toBe("user");
  msgs.forEach((m, i) => {
    expect(m.content.trim()).not.toBe("");
    if (i > 0) expect(m.role).not.toBe(msgs[i - 1].role);
  });
}

beforeEach(() => {
  document.body.replaceChildren();
  h.notices.length = 0;
  h.calls.length = 0;
  h.script = reply("Hello there, this is a reply.");
  vault = makeVault({ "A.md": "Alpha note body v1", "B.md": "Bravo note body", "Pricing.md": "Tier two costs 20" });
  vault.setActive("A.md");
  adapter = new Adapter();
  vault.app.vault.adapter = adapter as unknown as typeof vault.app.vault.adapter;
  settings = makeSettings();
  skills = new Map();
  clearScoutCache();
});

afterEach(() => {
  while (bars.length) bars.pop()!.destroy();
});

describe("reload round trip", () => {
  beforeEach(async () => {
    store = await openStore();
  });

  it("an empty reply and a failed turn are stored, survive a reload, and are never replayed to the provider", async () => {
    const m = mount(store);
    m.bar.show();
    h.script = reply("");
    m.send("hello?");
    await settle(m.bar);
    h.script = async function* () {
      throw new ProviderHttpError(500, "boom");
    };
    m.send("anyone?");
    await settle(m.bar);
    h.script = reply("a real answer");
    m.send("third try");
    await settle(m.bar);
    const id = store.getSessionsForNote("A.md")[0].id;
    m.bar.destroy();

    const store2 = await openStore();
    const stored = store2.getSession(id)!.messages;
    expect(stored.some((x) => x.status === "error")).toBe(true);
    const m2 = mount(store2, { embedded: true });
    await m2.bar.setSession(id);
    h.calls.length = 0;
    m2.send("after reload");
    await settle(m2.bar);
    expect(h.calls).toHaveLength(1);
    expectWellFormed(h.calls[0]);
    const flat = h.calls[0].messages!.map((x) => x.content).join("\n");
    expect(flat).toContain("a real answer");
    expect(flat).toContain("after reload");
  });

  it("stop mid-reply: the partial text and its 'stopped' mark are on disk; after a reload the next turn is still well formed", async () => {
    const gate = held("partial words");
    h.script = gate.script;
    const m = mount(store);
    m.bar.show();
    m.send("first");
    await until(() => h.calls.length === 1);
    await flush();
    (m.root.querySelector(".gstack-bar2-stop") as HTMLButtonElement).click();
    await settle(m.bar);
    const id = store.getSessionsForNote("A.md")[0].id;
    m.bar.destroy();

    const store2 = await openStore();
    expect(store2.getSession(id)!.messages.map((x) => [x.role, x.content, x.status])).toEqual([
      ["user", "first", undefined],
      ["assistant", "partial words", "stopped"],
    ]);
    h.script = reply("fresh answer");
    h.calls.length = 0;
    const m2 = mount(store2, { embedded: true });
    await m2.bar.setSession(id);
    m2.send("second");
    await settle(m2.bar);
    expectWellFormed(h.calls[0]);
    expect(store2.getSession(id)!.messages.at(-1)).toMatchObject({ role: "assistant", content: "fresh answer" });
  });

  it("a skill and its mentions persist: after a reload the next turn rebuilds the skill prompt and re-reads the mentioned note", async () => {
    skills.set("research", makeSkill());
    const m = mount(store);
    m.bar.show();
    m.send("/research compare [[Pricing]]");
    await settle(m.bar);
    const id = store.getSessionsForNote("A.md")[0].id;
    m.bar.destroy();

    vault.edit("Pricing.md", "Tier two costs 99 (edited while closed)");
    const store2 = await openStore();
    const reloaded = store2.getSession(id)!;
    expect(reloaded.skillName).toBe("research");
    expect(reloaded.mentionedPaths).toEqual(["Pricing.md"]);
    const m2 = mount(store2, { embedded: true });
    await m2.bar.setSession(id);
    h.calls.length = 0;
    m2.send("go deeper");
    await settle(m2.bar);
    const prompt = h.calls[0].systemPrompt;
    expect(prompt).toContain("SKILL-PROMPT research.");
    expect(prompt).toContain("Alpha note body");
    expect(prompt).toContain("Tier two costs 99");
    expect(prompt).not.toContain("costs 20");
  });

  it("editing the note between a reload and the next turn is picked up (no stale context cache)", async () => {
    const m = mount(store);
    m.bar.show();
    m.send("one");
    await settle(m.bar);
    const id = store.getSessionsForNote("A.md")[0].id;
    m.bar.destroy();
    vault.edit("A.md", "Alpha note body v2 EDITED");
    const store2 = await openStore();
    const m2 = mount(store2, { embedded: true });
    await m2.bar.setSession(id);
    h.calls.length = 0;
    m2.send("two");
    await settle(m2.bar);
    expect(h.calls[0].systemPrompt).toContain("v2 EDITED");
    expect(h.calls[0].systemPrompt).not.toContain("body v1");
  });

  it("compaction that fails (provider error) keeps the history on disk, releases the lock, and the next send works", async () => {
    const m = mount(store);
    m.bar.show();
    for (const q of ["q0", "q1", "q2"]) {
      m.send(q);
      await settle(m.bar);
    }
    const id = store.getSessionsForNote("A.md")[0].id;
    const before = JSON.stringify(store.getSession(id)!.messages);
    h.script = async function* () {
      throw new ProviderHttpError(529, "overloaded");
    };
    await m.bar.compactConversation();
    expect(JSON.stringify(store.getSession(id)!.messages)).toBe(before);
    expect(m.bar.isBusy()).toBe(false);
    expect(h.notices.some((n) => /not compacted/i.test(n))).toBe(true);

    h.script = reply("still works");
    m.send("q3");
    await settle(m.bar);
    const store2 = await openStore();
    expect(store2.getSession(id)!.messages.at(-1)).toMatchObject({ role: "assistant", content: "still works" });
    expect(store2.getSession(id)!.messages).toHaveLength(8);
  });

  it("compaction that succeeds is durable: reloaded history starts with the summary and later turns stay well formed", async () => {
    const m = mount(store);
    m.bar.show();
    for (const q of ["q0", "q1", "q2"]) {
      m.send(q);
      await settle(m.bar);
    }
    const id = store.getSessionsForNote("A.md")[0].id;
    h.script = reply("- the user asked three questions about A and got three replies");
    await m.bar.compactConversation();
    m.bar.destroy();

    const store2 = await openStore();
    const msgs = store2.getSession(id)!.messages;
    expect(msgs[0]).toMatchObject({ role: "user" });
    expect(msgs[0].content).toContain("compacted");
    expect(msgs.length).toBeLessThan(6);
    expect([...adapter.files.keys()].some((p) => p.includes("backup") || p.includes("bak"))).toBe(true);
    h.script = reply("post-compaction reply");
    h.calls.length = 0;
    const m2 = mount(store2, { embedded: true });
    await m2.bar.setSession(id);
    m2.send("what did we cover?");
    await settle(m2.bar);
    expectWellFormed(h.calls[0]);
    expect(h.calls[0].messages![0].content).toContain("compacted");
  });
});

describe("note switches and free chats", () => {
  beforeEach(async () => {
    store = await openStore();
  });

  it("switching notes while a reply streams: the reply lands in the ORIGINAL note's chat, the new note starts clean", async () => {
    const gate = held("Alpha reply start");
    h.script = gate.script;
    const m = mount(store);
    m.bar.show();
    m.send("about A");
    await until(() => h.calls.length === 1);
    await flush();

    vault.setActive("B.md");
    vault.fireLeafChange();
    await flush();
    gate.release();
    await until(() => store.getSessionsForNote("A.md")[0]?.messages.length === 2);
    await settle(m.bar);

    const a = store.getSessionsForNote("A.md")[0];
    expect(a.messages.map((x) => x.content)).toEqual(["about A", "Alpha reply start done"]);
    expect(store.getSessionsForNote("B.md")).toHaveLength(0);
  });

  // BUG: syncToActiveNote ignores the leaf change while a turn runs and nothing re-syncs when the
  // turn ends, so the bar keeps showing (and sending into) note A's chat while note B is open.
  it.fails("after a reply that streamed across a note switch finishes, the bar follows the note that is now open", async () => {
    const gate = held("Alpha reply start");
    h.script = gate.script;
    const m = mount(store);
    m.bar.show();
    m.send("about A");
    await until(() => h.calls.length === 1);
    await flush();
    vault.setActive("B.md");
    vault.fireLeafChange();
    await flush();
    gate.release();
    await settle(m.bar);

    h.script = reply("Bravo reply");
    h.calls.length = 0;
    m.send("about B");
    await settle(m.bar);
    const b = store.getSessionsForNote("B.md")[0];
    expect(b.messages.map((x) => x.content)).toEqual(["about B", "Bravo reply"]);
    expect(h.calls[0].systemPrompt).toContain("Bravo note body");
    expect(h.calls[0].systemPrompt).not.toContain("Alpha note body");
    expect(h.calls[0].messages!.map((x) => x.content)).toEqual(["about B"]);
    expect(store.getSessionsForNote("A.md")[0].messages).toHaveLength(2);
  });

  it("a free (scratch) chat never gains note context, even when a note is opened later, and survives a reload", async () => {
    vault.setActive(null);
    const m = mount(store, { embedded: true });
    await m.bar.startDraft(SCRATCH_NOTE_PATH, "Scratch");
    m.send("free question");
    await settle(m.bar);
    expect(h.calls[0].systemPrompt).toContain("(No active note open.)");

    vault.setActive("A.md");
    vault.fireLeafChange();
    await flush();
    m.send("and now?");
    await settle(m.bar);
    expect(h.calls[1].systemPrompt).not.toContain("Alpha note body");
    expect(h.calls[1].messages!.map((x) => x.role)).toEqual(["user", "assistant", "user"]);

    const id = store.getSessionsForNote(SCRATCH_NOTE_PATH)[0].id;
    m.bar.destroy();
    const store2 = await openStore();
    expect(store2.getSession(id)!.messages).toHaveLength(4);
    expect(store2.getSession(id)!.notePath).toBe(SCRATCH_NOTE_PATH);
  });

  it("sidebar: selecting an older session, sending, then selecting another and sending never mixes histories", async () => {
    const s1 = await store.createSession("A.md", "A");
    await store.addMessage(s1.id, "user", "s1 question");
    await store.addMessage(s1.id, "assistant", "s1 answer");
    const s2 = await store.createSession("B.md", "B");
    await store.addMessage(s2.id, "user", "s2 question");
    await store.addMessage(s2.id, "assistant", "s2 answer");

    const m = mount(store, { embedded: true });
    await m.bar.setSession(s1.id);
    m.send("to s1");
    await settle(m.bar);
    await m.bar.setSession(s2.id);
    m.send("to s2");
    await settle(m.bar);

    const texts = (i: number) => h.calls[i].messages!.map((x) => x.content).join("|");
    expect(texts(0)).toContain("s1 answer");
    expect(texts(0)).not.toContain("s2");
    expect(texts(1)).toContain("s2 answer");
    expect(texts(1)).not.toContain("s1");
    expect(h.calls[1].systemPrompt).toContain("Bravo note body");
    expect(store.getSession(s1.id)!.messages).toHaveLength(4);
    expect(store.getSession(s2.id)!.messages).toHaveLength(4);
  });

  it("double send while a reply is streaming creates exactly one turn on disk", async () => {
    const gate = held("x");
    h.script = gate.script;
    const m = mount(store);
    m.bar.show();
    m.send("one");
    m.send("two");
    m.send("three");
    await until(() => h.calls.length === 1);
    gate.release();
    await settle(m.bar);
    expect(h.calls).toHaveLength(1);
    const id = store.getSessionsForNote("A.md")[0].id;
    const store2 = await openStore();
    expect(store2.getSession(id)!.messages.map((x) => x.role)).toEqual(["user", "assistant"]);
  });
});
