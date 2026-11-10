// Provider-agnostic agent chats (A26): sticky agent chats on every provider with
// a native tool adapter, run-cap / unsupported-provider handling, run totals and
// cost readout, and per-skill provider/model/output-cap overrides in chat.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../../providers/provider-interface";

const h = vi.hoisted(() => ({
  notices: [] as string[],
  calls: [] as LLMRequest[],
  overrides: [] as Array<Record<string, unknown>>,
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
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
  const make = () => ({
    stream: (req: LLMRequest) => {
      h.calls.push(req);
      return h.script(req);
    },
  });
  return {
    ...actual,
    getProvider: vi.fn(() => make()),
    getProviderFor: vi.fn((_settings: unknown, override: Record<string, unknown>) => {
      h.overrides.push(override);
      return make();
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
import { clearScoutCache } from "../../chat/prompt-builder";
import type { GStackSettings } from "../../settings";
import type { Skill } from "../../skill-loader";
import { installDom, makeSettings, makeSkill, makeStore, makeVault, reply, until, flush, FakeVault } from "./harness";

installDom();

let vault: FakeVault;
let store: ChatStore;
let settings: GStackSettings;
let skills: Map<string, Skill>;
const bars: BarChat[] = [];

function mount() {
  const bar = new BarChat({ app: vault.app, settings, getSkills: () => skills, chatStore: store, followActiveLeaf: true });
  bars.push(bar);
  const root = document.body.lastElementChild as HTMLElement;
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

function agentSkill(over: Partial<Skill> = {}): Skill {
  return makeSkill({ name: "digger", agent: true, systemPrompt: "AGENT-PROMPT digger.", allowedTools: ["read_note"], ...over });
}

function doneScript(text = "ok", extra: Record<string, unknown> = {}) {
  return async function* () {
    yield { type: "text_delta", text };
    yield { type: "done", stopReason: "end_turn", rounds: 1, usage: {}, toolChars: 0, ...extra };
  };
}

beforeEach(() => {
  document.body.replaceChildren();
  h.notices.length = 0;
  h.calls.length = 0;
  h.overrides.length = 0;
  h.agentCalls.length = 0;
  h.script = reply("Hello there, this is a reply.");
  vault = makeVault({ "A.md": "Alpha note body v1" });
  vault.setActive("A.md");
  store = makeStore(vault.app);
  settings = makeSettings();
  skills = new Map();
  clearScoutCache();
});

afterEach(() => {
  while (bars.length) bars.pop()!.destroy();
});

describe("agent chats on every native-tool provider (A26)", () => {
  it.each(["openai", "gemini", "grok", "ollama"] as const)("sticky agent chat on %s runs the native tool loop", async (provider) => {
    settings.provider = provider;
    settings.apiKeys = { [provider]: `key-${provider}` };
    settings.ollamaHost = "http://box:11434";
    settings.agentMaxRunTokens = 5000;
    skills.set("digger", agentSkill());
    h.agentScript = doneScript("Done via tools.", { usage: { inputTokens: 100, outputTokens: 50 }, totalTokens: 150 });
    const m = mount();
    m.bar.show();
    m.send("/digger");
    await settle(m.bar);
    const args = h.agentCalls[0];
    expect(args.provider).toBe(provider);
    expect(args.apiKey).toBe(`key-${provider}`);
    expect(args.ollamaHost).toBe("http://box:11434");
    expect(args.maxRunTokens).toBe(5000);
    expect(h.calls).toHaveLength(0); // never the plain-chat path
    const s = store.getSessionsForNote("A.md")[0];
    expect(s.agentSkillName).toBe("digger");
    expect(s.messages[1]).toMatchObject({ content: "Done via tools." });
    // A typed follow-up in the same chat stays an agent run.
    m.send("and then?");
    await settle(m.bar);
    expect(h.agentCalls).toHaveLength(2);
    expect(h.agentCalls[1].userMessage).toBe("and then?");
  });

  it("the Claude CLI keeps its own path (plain stream), never runAgent", async () => {
    settings.provider = "claude-cli";
    skills.set("digger", agentSkill());
    const m = mount();
    m.bar.show();
    m.send("/digger");
    await settle(m.bar);
    expect(h.agentCalls).toHaveLength(0);
    expect(h.calls).toHaveLength(1);
  });

  it("the run cap stops the agent: partial reply, spend kept, run chip says so", async () => {
    settings.provider = "openai";
    settings.agentMaxRunTokens = 1000;
    skills.set("digger", agentSkill());
    h.agentScript = async function* () {
      yield { type: "text_delta", text: "Half way" };
      yield { type: "error", code: "run_cap", message: "Stopped: this run used its token budget (1,200 of 1,000).", usage: { inputTokens: 900, outputTokens: 300 } };
    };
    const m = mount();
    m.bar.show();
    m.send("/digger");
    await settle(m.bar);
    const s = store.getSessionsForNote("A.md")[0];
    expect(s.messages[1]).toMatchObject({ status: "partial", content: "Half way" });
    expect(s.messages[1].errorText).toMatch(/token budget/);
    const chip = m.root.querySelector(".gstack-bar2-run-chip")!.textContent ?? "";
    expect(chip).toMatch(/hit the run cap: 1\.2k of 1\.0k/);
    expect(chip).toMatch(/900 in/);
  });

  it("done.totalTokens shows against the cap, with a cost estimate for known models", async () => {
    settings.provider = "openai";
    settings.agentMaxRunTokens = 10000;
    skills.set("digger", agentSkill());
    h.agentScript = async function* () {
      yield { type: "text_delta", text: "ok" };
      yield { type: "usage", usage: { inputTokens: 2000, outputTokens: 500 }, round: 1 };
      yield { type: "done", stopReason: "end_turn", rounds: 2, usage: { inputTokens: 2000, outputTokens: 500 }, toolChars: 0, totalTokens: 2500 };
    };
    const m = mount();
    m.bar.show();
    m.send("/digger");
    await settle(m.bar);
    const chip = m.root.querySelector(".gstack-bar2-run-chip")!;
    expect(chip.textContent).toMatch(/run total 2\.5k of 10k/);
    expect(chip.textContent).toMatch(/~\$0\.010 \(estimate\)/); // gpt-4o: 2000 x $2.5 + 500 x $10 per million
    expect(chip.getAttribute("title")).toMatch(/Estimate only/);
  });

  it("an unsupported_provider event is shown as a plain failed reply, not a crash", async () => {
    settings.provider = "openai";
    skills.set("digger", agentSkill());
    h.agentScript = async function* () {
      yield { type: "error", code: "unsupported_provider", message: "internal wording" };
    };
    const m = mount();
    m.bar.show();
    m.send("/digger");
    await settle(m.bar);
    const msg = store.getSessionsForNote("A.md")[0].messages[1];
    expect(msg.status).toBe("error");
    expect(msg.errorText).toMatch(/can't run agent tools/);
  });
});

describe("cost readout (A31 enhancement)", () => {
  it("plain chat: tokens plus an estimate for a priced model; chip tooltip explains it", async () => {
    settings.provider = "openai";
    h.script = async function* (req) {
      req.onUsage?.({ inputTokens: 2000, outputTokens: 1000 });
      yield "answer";
      req.onStop?.({ reason: "complete" });
    };
    const m = mount();
    m.bar.show();
    m.send("q");
    await settle(m.bar);
    const run = m.root.querySelector(".gstack-bar2-run-chip")!;
    expect(run.textContent).toMatch(/2\.0k in · 1\.0k out tokens · ~\$0\.015 \(estimate\)/);
    expect(m.root.querySelector(".gstack-bar2-model-chip")!.getAttribute("title")).toMatch(/Estimate only: ~\$2\.5\/M input, ~\$10\/M output/);
  });

  it("Ollama shows tokens only, marked free", async () => {
    settings.provider = "ollama";
    h.script = async function* (req) {
      req.onUsage?.({ inputTokens: 500, outputTokens: 100 });
      yield "answer";
      req.onStop?.({ reason: "complete" });
    };
    const m = mount();
    m.bar.show();
    m.send("q");
    await settle(m.bar);
    expect(m.root.querySelector(".gstack-bar2-run-chip")!.textContent).not.toMatch(/\$/);
    expect(m.root.querySelector(".gstack-bar2-model-chip")!.getAttribute("title")).toMatch(/free/);
  });
});

describe("per-skill provider overrides in chat (A26)", () => {
  it("a plain skill run uses the skill's provider, model and output cap, and the chip shows it", async () => {
    settings.provider = "openai";
    settings.apiKeys = { openai: "sk-o", claude: "sk-c" };
    skills.set("research", makeSkill({ provider: "claude", model: "claude-haiku-4-5", maxOutputTokens: 1234 }));
    const m = mount();
    m.bar.show();
    m.send("/research");
    await settle(m.bar);
    expect(h.overrides[0]).toMatchObject({ provider: "claude", model: "claude-haiku-4-5" });
    expect(h.calls[0].maxOutputTokens).toBe(1234);
    expect(m.root.querySelector(".gstack-bar2-model-chip")!.textContent).toBe("claude · claude-haiku-4-5");
    // A typed follow-up in the skill's chat keeps the skill's provider.
    m.send("more");
    await settle(m.bar);
    expect(h.overrides).toHaveLength(2);
  });

  it("an agent skill with an override runs on that provider with that provider's own key", async () => {
    settings.provider = "openai";
    settings.apiKeys = { openai: "sk-o", gemini: "g-key" };
    skills.set("digger", agentSkill({ provider: "gemini", model: "gemini-2.0-flash" }));
    h.agentScript = doneScript();
    const m = mount();
    m.bar.show();
    m.send("/digger");
    await settle(m.bar);
    expect(h.agentCalls[0]).toMatchObject({ provider: "gemini", apiKey: "g-key", model: "gemini-2.0-flash" });
  });

  it("the override provider's key is required; the main provider's key is never borrowed", async () => {
    settings.provider = "openai";
    settings.apiKeys = { openai: "sk-o" };
    skills.set("research", makeSkill({ provider: "claude" }));
    const m = mount();
    m.bar.show();
    m.send("/research");
    await settle(m.bar);
    expect(h.calls).toHaveLength(0);
    expect(store.getSessions()).toHaveLength(0);
    expect(h.notices.some((n) => n.includes("claude API key"))).toBe(true);
    expect(m.input.value).toBe("/research");
  });

  it("the cloud notice is asked for the override provider even when the main one is local", async () => {
    settings.provider = "ollama";
    settings.cloudDisclosureAccepted = false;
    settings.apiKeys = { claude: "sk-c" };
    skills.set("research", makeSkill({ provider: "claude" }));
    const m = mount();
    m.bar.show();
    m.send("/research");
    await flush(); // the notice is open (never answered in the mock)
    expect(h.calls).toHaveLength(0);
    expect(store.getSessions()).toHaveLength(0);
  });

  it("an unknown provider in a skill is reported, nothing is sent", async () => {
    skills.set("research", makeSkill({ provider: "nope" }));
    const m = mount();
    m.bar.show();
    m.send("/research");
    await settle(m.bar);
    expect(h.calls).toHaveLength(0);
    expect(h.notices.some((n) => n.includes('"nope"'))).toBe(true);
  });
});
