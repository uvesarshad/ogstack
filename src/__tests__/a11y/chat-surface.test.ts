// Automated accessibility checks (audit A23) for the chat surface (BarChat), run
// with axe-core in jsdom: the floating bar and the embedded (sidebar) window, empty,
// with a conversation, and with the slash-suggestion list open. Serious/critical
// violations fail. Built on the same fakes as src/__tests__/chat/ui.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../../providers/provider-interface";

const h = vi.hoisted(() => ({
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
}));

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  class Notice {
    hide(): void {}
    setMessage(): void {}
  }
  const MarkdownRenderer = {
    // Stand-in for Obsidian's renderer: plain paragraph HTML, so the safety passes see real elements.
    render: vi.fn(async (_app: unknown, md: string, el: HTMLElement) => {
      el.innerHTML = `<p>${md.replace(/</g, "&lt;")}</p>`;
    }),
  };
  return { ...actual, Notice, MarkdownRenderer };
});

vi.mock("../../providers/provider-interface", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getProvider: vi.fn(() => ({ stream: (req: LLMRequest) => h.script(req) })),
    getProviderFor: vi.fn(() => ({ stream: (req: LLMRequest) => h.script(req) })),
  };
});

import { BarChat } from "../../bar-chat";
import type { ChatStore } from "../../chat-store";
import { clearScoutCache } from "../../chat/prompt-builder";
import type { GStackSettings } from "../../settings";
import type { Skill } from "../../skill-loader";
import { flush, installDom, makeSettings, makeSkill, makeStore, makeVault, reply, until, FakeVault } from "../chat/harness";
import { expectAccessible } from "./axe-helper";

installDom();

let vault: FakeVault;
let store: ChatStore;
let settings: GStackSettings;
let skills: Map<string, Skill>;
const bars: BarChat[] = [];

function mount(embedded: boolean): { bar: BarChat; root: HTMLElement; input: HTMLTextAreaElement; send: (t: string) => void } {
  const host = embedded ? document.body.appendChild(document.createElement("div")) : undefined;
  const bar = new BarChat({
    app: vault.app,
    settings,
    getSkills: () => skills,
    chatStore: store,
    host,
    followActiveLeaf: !embedded,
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

beforeEach(() => {
  document.body.replaceChildren();
  h.script = reply("Hello there, this is a reply.");
  vault = makeVault({ "A.md": "Alpha note body", "B.md": "Bravo note body" });
  vault.setActive("A.md");
  store = makeStore(vault.app);
  settings = makeSettings();
  skills = new Map([["research", makeSkill()]]);
  clearScoutCache();
});

afterEach(() => {
  while (bars.length) bars.pop()!.destroy();
});

describe("chat surface accessibility", () => {
  it("floating bar, empty: no serious or critical violations", async () => {
    const m = mount(false);
    m.bar.show();
    await flush();
    await expectAccessible(m.root);
  });

  it("embedded window with a finished conversation: no serious or critical violations", async () => {
    const m = mount(true);
    m.send("Say hello");
    await until(() => !m.bar.isBusy());
    await flush();
    expect(m.root.textContent).toContain("Hello there, this is a reply.");
    await expectAccessible(m.root);
  });

  it("slash-suggestion list open: no serious or critical violations", async () => {
    const m = mount(false);
    m.bar.show();
    m.input.value = "/res";
    m.input.selectionStart = m.input.selectionEnd = 4;
    m.input.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 90)); // the suggestion list is debounced
    const popup = m.root.querySelector(".gstack-bar2-popup") as HTMLElement;
    expect(popup.classList.contains("gstack-hidden")).toBe(false);
    await expectAccessible(m.root);
  });
});
