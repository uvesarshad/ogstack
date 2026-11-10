// Chat lifecycle tests (audit A90 partial): session binding, prompt rebuild,
// stop/retry, failed turns, compaction safety and agent follow-ups, driven
// through the real BarChat DOM with a real ChatStore and a scripted provider.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../../providers/provider-interface";

const h = vi.hoisted(() => ({
  notices: [] as string[],
  calls: [] as LLMRequest[],
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
  overrides: [] as Array<Record<string, unknown>>,
  agentCalls: [] as Array<Record<string, unknown>>,
  agentScript: null as unknown as (args: Record<string, unknown>) => AsyncGenerator<Record<string, unknown>, void, unknown>,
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
  return {
    ...actual,
    getProvider: vi.fn(() => ({
      stream: (req: LLMRequest) => {
        h.calls.push(req);
        return h.script(req);
      },
    })),
    getProviderFor: vi.fn((_settings: unknown, override: Record<string, unknown>) => {
      h.overrides.push(override);
      return {
        stream: (req: LLMRequest) => {
          h.calls.push(req);
          return h.script(req);
        },
      };
    }),
  };
});

vi.mock("../../agent/run-agent", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    runAgent: vi.fn((args: Record<string, unknown>) => {
      h.agentCalls.push(args);
      return h.agentScript(args);
    }),
  };
});

import { BarChat } from "../../bar-chat";
import type { ChatStore } from "../../chat-store";
import { SCRATCH_NOTE_PATH } from "../../chat-store";
import { ProviderHttpError, ProviderTimeoutError } from "../../providers/errors";
import { updateSessionMeta } from "../../chat/session-ops";
import { turnRegistryFor } from "../../chat/turn-registry";
import { clearScoutCache } from "../../chat/prompt-builder";
import type { GStackSettings } from "../../settings";
import type { Skill } from "../../skill-loader";
import { held, installDom, makeSettings, makeSkill, makeStore, makeVault, reply, until, flush, FakeVault } from "./harness";

installDom();

interface Mounted {
  bar: BarChat;
  root: HTMLElement;
  input: HTMLTextAreaElement;
  send(text: string): void;
}

let vault: FakeVault;
let store: ChatStore;
let settings: GStackSettings;
let skills: Map<string, Skill>;
const bars: BarChat[] = [];

function mount(opts: { embedded?: boolean; plugin?: Record<string, unknown> } = {}): Mounted {
  const host = opts.embedded ? document.body.appendChild(document.createElement("div")) : undefined;
  const bar = new BarChat({
    app: vault.app,
    settings,
    getSkills: () => skills,
    chatStore: store,
    host,
    followActiveLeaf: !opts.embedded,
    plugin: opts.plugin as never,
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

function systemPrompts(): string[] {
  return h.calls.map((c) => c.systemPrompt);
}

beforeEach(() => {
  document.body.replaceChildren();
  h.notices.length = 0;
  h.calls.length = 0;
  h.overrides.length = 0;
  h.agentCalls.length = 0;
  h.script = reply("Hello there, this is a reply.");
  vault = makeVault({ "A.md": "Alpha note body v1", "B.md": "Bravo note body", "Pricing.md": "Tier two costs 20" });
  vault.setActive("A.md");
  store = makeStore(vault.app);
  settings = makeSettings();
  skills = new Map();
  clearScoutCache();
});

afterEach(() => {
  while (bars.length) bars.pop()!.destroy();
});

describe("session binding (A1, A57)", () => {
  it("creates the session lazily on the first message, not on show", async () => {
    const m = mount();
    m.bar.show();
    await flush();
    expect(store.getSessions()).toHaveLength(0);
    m.send("hi");
    await settle(m.bar);
    expect(store.getSessions()).toHaveLength(1);
    expect(store.getSessions()[0].notePath).toBe("A.md");
  });

  it("note switch: the floating bar follows the note, and each note keeps its own history", async () => {
    const m = mount();
    m.bar.show();
    m.send("about A");
    await settle(m.bar);
    const a = store.getSessionsForNote("A.md")[0];

    vault.setActive("B.md");
    vault.fireLeafChange();
    await flush();
    m.send("about B");
    await settle(m.bar);

    const b = store.getSessionsForNote("B.md")[0];
    expect(b.id).not.toBe(a.id);
    expect(a.messages.map((x) => x.content)).toEqual(["about A", "Hello there, this is a reply."]);
    expect(b.messages[0].content).toBe("about B");
    expect(systemPrompts()[1]).toContain("Bravo note body");
    expect(systemPrompts()[1]).not.toContain("Alpha note body");
  });

  it("re-shown after a note switch while hidden, the bar shows the new note's chat (A1)", async () => {
    const m = mount();
    m.bar.show();
    m.send("about A");
    await settle(m.bar);
    m.bar.hide();
    vault.setActive("B.md");
    vault.fireLeafChange(); // ignored while hidden
    m.bar.show();
    await flush();
    expect(m.bar.getCurrentSessionId()).toBeNull(); // a draft for B
    m.send("follow-up");
    await settle(m.bar);
    expect(store.getSessionsForNote("B.md")[0].messages[0].content).toBe("follow-up");
    expect(store.getSessionsForNote("A.md")[0].messages).toHaveLength(2);
  });

  it("sidebar: a selected older session receives the send, even with another note open and a newer session (A1)", async () => {
    const s1 = await store.createSession("A.md", "A");
    await store.addMessage(s1.id, "user", "old question");
    await store.addMessage(s1.id, "assistant", "old answer");
    const s2 = await store.createSession("A.md", "A");
    await store.addMessage(s2.id, "user", "newer chat");
    vault.setActive("B.md");

    const m = mount({ embedded: true });
    await m.bar.setSession(s1.id);
    m.send("follow-up on old");
    await settle(m.bar);

    expect(store.getSession(s1.id)!.messages.map((x) => x.content)).toEqual([
      "old question",
      "old answer",
      "follow-up on old",
      "Hello there, this is a reply.",
    ]);
    expect(store.getSession(s2.id)!.messages).toHaveLength(1);
    // The provider saw S1's history and A's context, not B's.
    expect(h.calls[0].messages!.map((x) => x.content)).toContain("old answer");
    expect(h.calls[0].systemPrompt).toContain("Alpha note body");
  });

  it("sidebar draft with no note uses the shared scratch constant, and scratch chats can be many", async () => {
    vault.setActive(null);
    const m = mount({ embedded: true });
    await m.bar.startDraft(SCRATCH_NOTE_PATH, "Scratch");
    m.send("first scratch");
    await settle(m.bar);
    await m.bar.startDraft(SCRATCH_NOTE_PATH, "Scratch");
    m.send("second scratch");
    await settle(m.bar);
    const scratch = store.getSessionsForNote(SCRATCH_NOTE_PATH);
    expect(scratch).toHaveLength(2);
    expect(h.calls[0].systemPrompt).toContain("(No active note open.)");
  });
});

describe("prompt rebuilt every turn (A2-A5)", () => {
  it("edit between turns: the second turn sees the edited note (A4)", async () => {
    const m = mount();
    m.bar.show();
    m.send("one");
    await settle(m.bar);
    vault.edit("A.md", "Alpha note body v2 EDITED");
    m.send("two");
    await settle(m.bar);
    expect(systemPrompts()[0]).toContain("v1");
    expect(systemPrompts()[1]).toContain("v2 EDITED");
  });

  it("chat context uses the real token budget, no hidden 4000 clamp (A3)", async () => {
    settings.maxTokens = 12_000;
    vault.edit("A.md", "word ".repeat(30_000)); // ~37k tokens, gets truncated to its share
    const m = mount();
    m.bar.show();
    m.send("hi");
    await settle(m.bar);
    const prompt = systemPrompts()[0];
    // ~0.25 tokens/char: well over the old 4000*0.8 token ceiling (~12.8k chars).
    expect(prompt.length).toBeGreaterThan(20_000);
  });

  it("mentions are remembered and re-injected fresh on later turns (A5)", async () => {
    const m = mount();
    m.bar.show();
    m.send("compare [[Pricing]] with this");
    await settle(m.bar);
    vault.edit("Pricing.md", "Tier two costs 25 now");
    m.send("what about the second tier?");
    await settle(m.bar);
    const session = store.getSessionsForNote("A.md")[0];
    expect(session.mentionedPaths).toEqual(["Pricing.md"]);
    expect(systemPrompts()[0]).toContain("Tier two costs 20");
    expect(systemPrompts()[1]).toContain("Tier two costs 25 now");
  });

  it("reload: a new window on a stored skill session rebuilds the skill prompt and mentions (A2)", async () => {
    skills.set("research", makeSkill());
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "/research");
    await store.addMessage(s.id, "assistant", "Research done.");
    await updateSessionMeta(store, s.id, { skillName: "research", mentionedPaths: ["Pricing.md"] });

    const m = mount({ embedded: true }); // fresh window, nothing in memory
    await m.bar.setSession(s.id);
    m.send("go deeper");
    await settle(m.bar);
    const prompt = systemPrompts()[0];
    expect(prompt).toContain("SKILL-PROMPT research.");
    expect(prompt).toContain("Alpha note body");
    expect(prompt).toContain("Tier two costs 20");
    expect(prompt.trim()).not.toBe("");
  });

  it("a skill run stores the skill on the session before the turn (A2)", async () => {
    skills.set("research", makeSkill());
    const m = mount();
    m.bar.show();
    m.send("/research on pricing");
    await settle(m.bar);
    const s = store.getSessionsForNote("A.md")[0];
    expect(s.skillName).toBe("research");
    expect(s.messages[0].content).toBe("/research on pricing");
    expect(systemPrompts()[0]).toContain("SKILL-PROMPT research.");
  });

  it("a skill without a key does not mark the session (A2 early failure)", async () => {
    settings.apiKeys = {};
    skills.set("research", makeSkill());
    const m = mount();
    m.bar.show();
    m.send("/research");
    await settle(m.bar);
    expect(store.getSessions()).toHaveLength(0);
    expect(m.input.value).toBe("/research"); // restored (A29)
    expect(h.notices.some((n) => n.includes("API key"))).toBe(true);
  });
});

describe("turn state machine (A6, A9, A13, A14, A28)", () => {
  it("stop then resend: stored order stays user/assistant and the stopped text is marked", async () => {
    const gate = held("partial words");
    h.script = gate.script;
    const m = mount();
    m.bar.show();
    m.send("first");
    await until(() => h.calls.length === 1);
    await flush();
    (m.root.querySelector(".gstack-bar2-stop") as HTMLButtonElement).click();
    // Busy until the stream actually exits.
    await settle(m.bar);
    h.script = reply("second answer");
    m.send("second");
    await settle(m.bar);
    const msgs = store.getSessionsForNote("A.md")[0].messages;
    expect(msgs.map((x) => [x.role, x.content, x.status])).toEqual([
      ["user", "first", undefined],
      ["assistant", "partial words", "stopped"],
      ["user", "second", undefined],
      ["assistant", "second answer", undefined],
    ]);
    expect(h.calls[0].signal?.aborted).toBe(true);
  });

  it("double send: a second Enter while preparing does not start a second turn", async () => {
    const gate = held("x");
    h.script = gate.script;
    const m = mount();
    m.bar.show();
    m.send("one");
    m.send("two"); // window busy: ignored, text kept
    expect(m.input.value).toBe("two");
    await until(() => h.calls.length === 1);
    gate.release();
    await settle(m.bar);
    expect(h.calls).toHaveLength(1);
    expect(store.getSessionsForNote("A.md")[0].messages.map((x) => x.content)).toEqual(["one", "x done"]);
  });

  it("two windows on one session: the per-session lock refuses the second send", async () => {
    const s = await store.createSession("A.md", "A");
    const gate = held("x");
    h.script = gate.script;
    const w1 = mount({ embedded: true });
    const w2 = mount({ embedded: true });
    await w1.bar.setSession(s.id);
    await w2.bar.setSession(s.id);
    w1.send("from one");
    await until(() => h.calls.length === 1);
    w2.send("from two");
    await flush();
    expect(w2.input.value).toBe("from two");
    gate.release();
    await settle(w1.bar);
    expect(h.calls).toHaveLength(1);
  });

  it("empty reply is stored as a failed placeholder and never replayed (A6)", async () => {
    h.script = reply("");
    const m = mount();
    m.bar.show();
    m.send("hello?");
    await settle(m.bar);
    const s = store.getSessionsForNote("A.md")[0];
    expect(s.messages[1]).toMatchObject({ role: "assistant", content: "", status: "error" });
    expect(m.root.querySelector(".gstack-bar2-msg-failed")?.textContent).toContain("empty reply");

    h.script = reply("real answer");
    m.send("again");
    await settle(m.bar);
    const replay = h.calls[1].messages!;
    expect(replay.every((x) => x.content.trim() !== "")).toBe(true);
    expect(replay.map((x) => x.role)).toEqual(["user"]); // two user turns merged, no empty assistant
  });

  it("failed turn then Retry: the placeholder is replaced by the new reply (A14)", async () => {
    h.script = async function* () {
      throw new ProviderHttpError(500, "boom");
    };
    const m = mount();
    m.bar.show();
    m.send("question");
    await settle(m.bar);
    let s = store.getSessionsForNote("A.md")[0];
    expect(s.messages[1].status).toBe("error");
    expect(s.messages[1].errorText).toMatch(/server error/i);

    h.script = reply("fixed answer");
    const retry = m.root.querySelector(".gstack-bar2-retry-btn") as HTMLButtonElement;
    expect(retry.textContent).toBe("Retry");
    retry.click();
    await until(() => h.calls.length === 2);
    await settle(m.bar);
    s = store.getSessionsForNote("A.md")[0];
    expect(s.messages.map((x) => [x.role, x.content, x.status])).toEqual([
      ["user", "question", undefined],
      ["assistant", "fixed answer", undefined],
    ]);
  });

  it("timeout keeps the partial text with an error marker (A13)", async () => {
    h.script = async function* () {
      yield "half of the ";
      throw new ProviderTimeoutError("idle", 60_000);
    };
    const m = mount();
    m.bar.show();
    m.send("long one");
    await settle(m.bar);
    const a = store.getSessionsForNote("A.md")[0].messages[1];
    expect(a).toMatchObject({ content: "half of the ", status: "partial" });
    expect(a.errorText).toMatch(/stopped responding/);
    expect(a.errorText).not.toMatch(/120s/);
  });

  it("max_tokens stop is persisted as partial with a visible warning (A30)", async () => {
    h.script = async function* (req) {
      yield "cut";
      req.onStop?.({ reason: "max_tokens" });
    };
    const m = mount();
    m.bar.show();
    m.send("write a lot");
    await settle(m.bar);
    expect(store.getSessionsForNote("A.md")[0].messages[1]).toMatchObject({ status: "partial" });
    expect(m.root.querySelector(".gstack-bar2-msg-warning")?.textContent).toMatch(/output-token limit/);
  });

  it("passes the signal and output cap to the provider (A9/A30) and reports activity (A86)", async () => {
    const plugin = {
      app: vault.app,
      settings,
      saveSettings: vi.fn(async () => undefined),
      setActivity: vi.fn(),
    };
    const m = mount({ plugin });
    m.bar.show();
    m.send("hi");
    await settle(m.bar);
    expect(h.calls[0].signal).toBeInstanceOf(AbortSignal);
    expect(h.calls[0].maxOutputTokens).toBe(settings.maxOutputTokens);
    expect(plugin.setActivity.mock.calls.map((c) => c[0])).toEqual(["streaming", "done"]);
  });

  it("declined cloud disclosure aborts the send and restores the input (A32)", async () => {
    settings.cloudDisclosureAccepted = false;
    const m = mount();
    m.bar.show();
    m.send("secret");
    await flush(); // the disclosure modal is open (never answered in the mock)
    expect(h.calls).toHaveLength(0);
    expect(store.getSessions()).toHaveLength(0);
  });

  it("leaving the sidebar mid-reply lets the reply finish and persist (A17)", async () => {
    const s = await store.createSession("A.md", "A");
    const gate = held("first part");
    h.script = gate.script;
    const m = mount({ embedded: true });
    await m.bar.setSession(s.id);
    m.send("long question");
    await until(() => h.calls.length === 1);
    m.bar.destroy(); // back arrow
    expect(turnRegistryFor(store).isBusy(s.id)).toBe(true);
    gate.release();
    await until(() => !turnRegistryFor(store).isBusy(s.id));
    expect(store.getSession(s.id)!.messages[1]).toMatchObject({ content: "first part done" });
    expect(store.getSession(s.id)!.messages[1].status).toBeUndefined();

    // A new window on the same session sees the finished reply.
    const again = mount({ embedded: true });
    await again.bar.setSession(s.id);
    expect(again.root.textContent).toContain("long question");
  });

  it("a window opened while a turn runs shows the live reply", async () => {
    const s = await store.createSession("A.md", "A");
    const gate = held("streaming text");
    h.script = gate.script;
    const w1 = mount({ embedded: true });
    await w1.bar.setSession(s.id);
    w1.send("q");
    await until(() => h.calls.length === 1);
    await flush();
    const w2 = mount({ embedded: true });
    await w2.bar.setSession(s.id);
    await flush();
    expect(w2.root.querySelector(".gstack-bar2-msg-streaming")?.textContent).toContain("streaming text");
    expect(w2.bar.isBusy()).toBe(true);
    gate.release();
    await settle(w1.bar);
  });

  it("ASK questions in the last stored reply are answerable after a reload (A16)", async () => {
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "plan it");
    await store.addMessage(s.id, "assistant", "Sure. <ASK>Which year?</ASK>");
    const m = mount({ embedded: true });
    await m.bar.setSession(s.id);
    await flush();
    const ta = m.root.querySelector(".gstack-bar2-ask-input") as HTMLTextAreaElement;
    expect(ta).toBeTruthy();
    ta.value = "2027";
    (m.root.querySelector(".gstack-bar2-ask-submit") as HTMLButtonElement).click();
    await until(() => h.calls.length === 1);
    await settle(m.bar);
    expect(store.getSession(s.id)!.messages[2].content).toContain("A: 2027");
  });
});

describe("input handling (A40, sendKey, A16 streaming)", () => {
  function key(input: HTMLTextAreaElement, init: KeyboardEventInit): void {
    input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  }

  it("Enter during IME composition does not send", async () => {
    const m = mount();
    m.bar.show();
    m.input.value = "にほん";
    key(m.input, { key: "Enter", isComposing: true });
    await flush();
    expect(h.calls).toHaveLength(0);
    key(m.input, { key: "Enter" });
    await settle(m.bar);
    expect(h.calls).toHaveLength(1);
  });

  it("with sendKey mod-enter, plain Enter does not send and Ctrl+Enter does", async () => {
    settings.sendKey = "mod-enter";
    const m = mount();
    m.bar.show();
    m.input.value = "hello";
    key(m.input, { key: "Enter" });
    await flush();
    expect(h.calls).toHaveLength(0);
    key(m.input, { key: "Enter", ctrlKey: true });
    await settle(m.bar);
    expect(h.calls).toHaveLength(1);
  });

  it("a half-written ASK tag never shows in the streaming bubble", async () => {
    const gate = held('Here is my plan. <ASK>{"question": "Whi');
    h.script = gate.script;
    const m = mount();
    m.bar.show();
    m.send("plan");
    await until(() => h.calls.length === 1);
    await flush();
    const live = m.root.querySelector(".gstack-bar2-msg-streaming")!.textContent ?? "";
    expect(live).toContain("Here is my plan.");
    expect(live).not.toContain("<ASK");
    m.bar.destroy();
  });
});

describe("compaction safety (A7)", () => {
  async function longSession(): Promise<string> {
    const s = await store.createSession("A.md", "A");
    for (let i = 0; i < 3; i++) {
      await store.addMessage(s.id, "user", `question ${i}`);
      await store.addMessage(s.id, "assistant", `answer ${i}`);
    }
    return s.id;
  }

  it("refuses when the backup fails, leaving history untouched", async () => {
    const id = await longSession();
    const before = JSON.stringify(store.getSession(id)!.messages);
    vi.spyOn(store, "backupSession").mockResolvedValue(null);
    const m = mount({ embedded: true });
    await m.bar.setSession(id);
    await m.bar.compactConversation();
    expect(JSON.stringify(store.getSession(id)!.messages)).toBe(before);
    expect(h.calls).toHaveLength(0);
    expect(h.notices.some((n) => /backup/i.test(n))).toBe(true);
    expect(m.bar.isBusy()).toBe(false);
  });

  it("refuses an empty summary, and a provider error, leaving history untouched", async () => {
    const id = await longSession();
    const before = JSON.stringify(store.getSession(id)!.messages);
    vi.spyOn(store, "backupSession").mockResolvedValue("_agent/chats/backup.md");
    const m = mount({ embedded: true });
    await m.bar.setSession(id);
    h.script = reply("");
    await m.bar.compactConversation();
    expect(JSON.stringify(store.getSession(id)!.messages)).toBe(before);
    h.script = async function* () {
      throw new ProviderHttpError(529, "overloaded");
    };
    await m.bar.compactConversation();
    expect(JSON.stringify(store.getSession(id)!.messages)).toBe(before);
    expect(m.bar.isBusy()).toBe(false);
  });

  it("on success the history starts with a user-role summary", async () => {
    const id = await longSession();
    vi.spyOn(store, "backupSession").mockResolvedValue("_agent/chats/backup.md");
    h.script = reply("- the user asked three questions and got three answers, all about A");
    const m = mount({ embedded: true });
    await m.bar.setSession(id);
    await m.bar.compactConversation();
    const msgs = store.getSession(id)!.messages;
    expect(msgs[0].role).toBe("user");
    expect(msgs[0].content).toContain("compacted");
    expect(msgs.slice(1).map((x) => x.content)).toEqual(["answer 1", "question 2", "answer 2"]);
  });

  it("says so instead of silently doing nothing on a short chat", async () => {
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "q");
    const m = mount({ embedded: true });
    await m.bar.setSession(s.id);
    await m.bar.compactConversation();
    expect(h.notices.some((n) => /nothing to compact/i.test(n))).toBe(true);
  });
});

describe("agent chats (A10, A26, A50, A32)", () => {
  function agentSkill(): Skill {
    return makeSkill({ name: "digger", agent: true, systemPrompt: "AGENT-PROMPT digger.", allowedTools: ["read_note"] });
  }

  it("follow-up passes stored toolCalls, privacy and write settings to the agent loop", async () => {
    settings.provider = "claude";
    settings.excludeFolders = ["Private"];
    settings.allowedWriteFolders = ["Drafts"];
    skills.set("digger", agentSkill());
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "/digger");
    await store.addMessage(s.id, "assistant", "Read it.", [
      { id: "toolu_1", name: "read_note", input: { path: "B.md" }, output: "Bravo note body", isError: false },
    ]);
    await store.setAgentSkill(s.id, "digger");
    await updateSessionMeta(store, s.id, { skillName: "digger" });
    h.agentScript = async function* () {
      yield { type: "text_delta", text: "Note B says Bravo." };
      yield { type: "done", stopReason: "end_turn", rounds: 1, usage: {}, toolChars: 0 };
    };

    const m = mount({ embedded: true });
    await m.bar.setSession(s.id);
    m.send("what did B say? see [[Pricing]]");
    await settle(m.bar);

    const args = h.agentCalls[0];
    expect(args.userMessage).toBe("what did B say? see [[Pricing]]");
    expect((args.priorMessages as Array<{ toolCalls?: unknown[] }>)[1].toolCalls).toHaveLength(1);
    expect(args.excludeFolders).toEqual(["Private"]);
    expect(args.allowedWriteFolders).toEqual(["Drafts"]);
    expect(args.maxOutputTokens).toBe(settings.maxOutputTokens);
    expect(args.signal).toBeInstanceOf(AbortSignal);
    expect(args.systemPrompt as string).toContain("AGENT-PROMPT digger.");
    expect(args.systemPrompt as string).toContain("Tier two costs 20"); // mention on the agent path (A5)
    expect(store.getSession(s.id)!.messages[3]).toMatchObject({ content: "Note B says Bravo." });
  });

  it("agent run without a done event is stored as partial with an error marker (A30)", async () => {
    settings.provider = "claude";
    skills.set("digger", agentSkill());
    h.agentScript = async function* () {
      yield { type: "text_delta", text: "Starting" };
      yield { type: "tool_call", id: "toolu_9", name: "read_note", input: { path: "B.md" } };
      yield { type: "tool_result", id: "toolu_9", name: "read_note", output: "x", isError: false, input: {}, durationMs: 1, round: 0 };
      yield { type: "error", code: "stream_incomplete", message: "The connection ended before Claude finished." };
    };
    const m = mount();
    m.bar.show();
    m.send("/digger");
    await settle(m.bar);
    const s = store.getSessionsForNote("A.md")[0];
    expect(s.agentSkillName).toBe("digger");
    expect(h.agentCalls[0].userMessage).toBe("Run skill: /digger");
    expect(s.messages[1]).toMatchObject({ status: "partial", content: "Starting" });
    expect(s.messages[1].toolCalls?.[0].output).toBe("x");
  });

  it("a provider without tool calling (codex-cli) falls back to plain chat with a notice instead of failing (A26)", async () => {
    settings.provider = "codex-cli";
    skills.set("digger", agentSkill());
    const s = await store.createSession("A.md", "A");
    await store.setAgentSkill(s.id, "digger");
    const m = mount({ embedded: true });
    await m.bar.setSession(s.id);
    m.send("hello agent");
    await settle(m.bar);
    expect(h.agentCalls).toHaveLength(0);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].systemPrompt).toContain("AGENT-PROMPT digger.");
    expect(m.root.textContent).toMatch(/can't run its tools/);
    expect(store.getSession(s.id)!.messages[1].content).toBe("Hello there, this is a reply.");
  });
});
