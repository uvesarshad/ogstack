// Throttled markdown while streaming (A38 remainder), auto-insert of finished
// replies (settings.autoInsertReplies) and the context chip's tag / same-folder
// toggles. jsdom + mocks only.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../../providers/provider-interface";

const h = vi.hoisted(() => ({
  notices: [] as string[],
  calls: [] as LLMRequest[],
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
  renders: [] as string[],
  buildOpts: [] as Array<Record<string, unknown>>,
}));

// Tiny markdown stand-in so the safety passes see real elements.
function toHtml(md: string): string {
  const blocks: string[] = [];
  let out = md.replace(/```[^\n]*\n([\s\S]*?)```/g, (_m, code: string) => {
    blocks.push(`<pre><code>${code.replace(/</g, "&lt;")}</code></pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2">');
  return `<p>${out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => blocks[Number(i)])}</p>`;
}

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  class Notice {
    constructor(public message: string) {
      h.notices.push(message);
    }
    hide(): void {}
    setMessage(): void {}
  }
  const MarkdownRenderer = {
    render: vi.fn(async (_app: unknown, md: string, el: HTMLElement) => {
      h.renders.push(md);
      el.innerHTML = toHtml(md);
    }),
  };
  return { ...actual, Notice, MarkdownRenderer };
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
    getProviderFor: vi.fn(() => ({
      stream: (req: LLMRequest) => {
        h.calls.push(req);
        return h.script(req);
      },
    })),
  };
});

vi.mock("../../context-builder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../context-builder")>();
  return {
    ...actual,
    buildVaultContext: vi.fn((...args: Parameters<typeof actual.buildVaultContext>) => {
      h.buildOpts.push({ ...(args[5] ?? {}) });
      return actual.buildVaultContext(...args);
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

function mount(embedded = false) {
  const host = embedded ? document.body.appendChild(document.createElement("div")) : undefined;
  const bar = new BarChat({ app: vault.app, settings, getSkills: () => skills, chatStore: store, host, followActiveLeaf: !embedded });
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
    q: <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T | null,
  };
}

async function settle(bar: BarChat): Promise<void> {
  await until(() => !bar.isBusy());
  await flush();
}

function wireVaultWrites(): void {
  vault.app.vault.read = vi.fn(async (f: { path: string }) => vault.contents.get(f.path) ?? "") as never;
  vault.app.vault.modify = vi.fn(async (f: { path: string }, text: string) => {
    vault.contents.set(f.path, text);
  }) as never;
}

beforeEach(() => {
  document.body.replaceChildren();
  h.notices.length = 0;
  h.calls.length = 0;
  h.renders.length = 0;
  h.buildOpts.length = 0;
  h.script = reply("Hello there, this is a reply.");
  vault = makeVault({ "A.md": "Alpha note body v1", "Private/P.md": "secret", "Secret.md": "hidden" });
  vault.setActive("A.md");
  wireVaultWrites();
  store = makeStore(vault.app);
  settings = makeSettings();
  skills = new Map();
  clearScoutCache();
});

afterEach(() => {
  while (bars.length) bars.pop()!.destroy();
  vi.useRealTimers();
});

// A script the test feeds chunk by chunk.
function controlled() {
  const queue: string[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  return {
    push(t: string) {
      queue.push(t);
      wake?.();
      wake = null;
    },
    end() {
      ended = true;
      wake?.();
      wake = null;
    },
    script: async function* (req: LLMRequest) {
      for (;;) {
        if (queue.length > 0) {
          yield queue.shift()!;
          continue;
        }
        if (ended) break;
        await new Promise<void>((r) => (wake = r));
      }
      req.onStop?.({ reason: "complete" });
    },
  };
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe("throttled markdown while streaming (A38)", () => {
  async function startStream() {
    vi.useFakeTimers();
    const feed = controlled();
    h.script = feed.script;
    const m = mount();
    m.bar.show();
    m.send("q");
    await tick();
    await tick();
    return { feed, m };
  }

  it("renders markdown at most every 250 ms, shows newer text as a plain tail meanwhile, and never re-renders earlier messages", async () => {
    const { feed, m } = await startStream();
    const userBubble = m.q(".gstack-bar2-msg-user")!;
    feed.push("Hello ");
    await tick();
    expect(h.renders).toEqual(["Hello"]); // first text renders right away
    const bubble = m.q(".gstack-bar2-msg-streaming")!;
    expect(m.q(".gstack-bar2-live-body")!.innerHTML).toContain("<p>Hello</p>");

    for (const t of ["wor", "ld ", "again"]) {
      feed.push(t);
      await tick(10);
    }
    expect(h.renders).toHaveLength(1); // throttled
    expect(m.q(".gstack-bar2-live-tail")!.textContent).toBe(" world again"); // plain text keeps flowing

    await tick(250);
    expect(h.renders).toHaveLength(2);
    expect(h.renders[1]).toBe("Hello world again");
    expect(m.q(".gstack-bar2-live-body")!.textContent).toBe("Hello world again");
    expect(m.q(".gstack-bar2-live-tail")!.textContent).toBe("");

    // Same bubble and the same earlier message the whole time.
    expect(m.q(".gstack-bar2-msg-streaming")).toBe(bubble);
    expect(m.q(".gstack-bar2-msg-user")).toBe(userBubble);
    feed.end();
    await tick(300);
  });

  it("a long burst renders once per window, not once per token", async () => {
    const { feed, m } = await startStream();
    feed.push("a");
    await tick();
    for (let i = 0; i < 40; i++) {
      feed.push("x");
      await tick(5); // 200 ms of tokens
    }
    expect(h.renders.length).toBeLessThanOrEqual(2);
    await tick(260);
    expect(h.renders.length).toBeLessThanOrEqual(3);
    expect(m.q(".gstack-bar2-live-body")!.textContent).toBe("a" + "x".repeat(40));
    feed.end();
    await tick(300);
  });

  it("applies the safe-render rules to the streaming bubble (remote image neutralized, code gets a Copy button)", async () => {
    const { feed, m } = await startStream();
    feed.push("Look ![x](https://evil.example/a.png)\n\n```js\nlet a = 1;\n```\n");
    await tick();
    const body = m.q(".gstack-bar2-live-body")!;
    expect(body.querySelector("img")).toBeNull();
    expect(body.textContent).toContain("Blocked remote image"); // defanged to a link before rendering
    expect(h.renders[0]).not.toMatch(/!\[/);
    expect(body.querySelector("pre .gstack-bar2-code-copy")).not.toBeNull();
    feed.end();
    await tick(300);
  });

  it("hides half-written ASK tags in the rendered text", async () => {
    const { feed, m } = await startStream();
    feed.push('Plan. <ASK>{"question": "Whi');
    await tick();
    expect(m.q(".gstack-bar2-live-text")!.textContent).toContain("Plan.");
    expect(m.q(".gstack-bar2-live-text")!.textContent).not.toContain("<ASK");
    feed.end();
    await tick(300);
  });

  it("keeps stick-to-bottom: scrolled-up users get the Jump to latest pill and no forced scroll", async () => {
    const { feed, m } = await startStream();
    feed.push("one");
    await tick();
    const conv = m.q(".gstack-bar2-conversation")!;
    Object.defineProperty(conv, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(conv, "clientHeight", { configurable: true, value: 200 });
    conv.scrollTop = 100;
    conv.dispatchEvent(new Event("scroll"));
    feed.push(" two");
    await tick(300);
    expect(h.renders.length).toBeGreaterThanOrEqual(2);
    expect(m.q<HTMLButtonElement>(".gstack-bar2-jump-latest")!.classList.contains("gstack-hidden")).toBe(false);
    expect(conv.scrollTop).toBe(100);
    feed.end();
    await tick(300);
  });

  it("finalizes in place: the streaming bubble becomes the saved message, with no stray timers or duplicates", async () => {
    const { feed, m } = await startStream();
    feed.push("Final answer");
    await tick();
    const bubble = m.q(".gstack-bar2-msg-streaming")!;
    await tick(300); // fake time must move on so the saved reply is newer than the job
    feed.end();
    await tick(400);
    await tick(400);
    expect(m.q(".gstack-bar2-msg-streaming")).toBeNull();
    const assistants = [...m.root.querySelectorAll(".gstack-bar2-msg-assistant")];
    expect(assistants).toHaveLength(1);
    expect(assistants[0]).toBe(bubble);
    expect(assistants[0].textContent).toContain("Final answer");
    expect(assistants[0].querySelector(".gstack-bar2-live-body")).toBeNull();
    const rendersAfter = h.renders.length;
    await tick(1000);
    expect(h.renders.length).toBe(rendersAfter); // nothing keeps re-rendering after the reply is saved
  });
});

describe("auto-insert replies (settings.autoInsertReplies)", () => {
  async function send(text = "q", embedded = false) {
    const m = mount(embedded);
    m.bar.show();
    m.send(text);
    await settle(m.bar);
    return m;
  }

  it("is off by default: nothing is written to the note", async () => {
    await send();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
  });

  it("appends a finished reply to the bound note without opening it, with a status line and undo", async () => {
    settings.autoInsertReplies = true;
    const m = await send();
    expect(vault.contents.get("A.md")).toBe("Alpha note body v1\n\nHello there, this is a reply.");
    expect(vault.app.workspace.getLeaf).not.toHaveBeenCalled(); // never takes the view
    const line = m.q(".gstack-bar2-undo")!;
    expect(line.textContent).toMatch(/Auto-inserted: Appended to A/);
    (line.querySelector("button") as HTMLButtonElement).click();
    await flush();
    expect(vault.contents.get("A.md")).toBe("Alpha note body v1");
    expect(line.textContent).toMatch(/Undone/);
  });

  it("says how to undo when the note is open in an editor", async () => {
    settings.autoInsertReplies = true;
    const { MarkdownView } = await import("obsidian");
    const view = new MarkdownView();
    view.file = vault.files.get("A.md")!;
    (view.editor.getLine as ReturnType<typeof vi.fn>).mockReturnValue("last line");
    (view.editor.lineCount as ReturnType<typeof vi.fn>).mockReturnValue(1);
    vault.app.workspace.getActiveViewOfType = vi.fn(() => view) as never;
    const m = await send();
    expect(view.editor.replaceRange).toHaveBeenCalled();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
    expect(m.q(".gstack-bar2-undo")!.textContent).toMatch(/Auto-inserted: Appended to A\. Undo with Ctrl\/Cmd\+Z/);
  });

  it("never inserts a partial (cut-off) reply", async () => {
    settings.autoInsertReplies = true;
    h.script = async function* (req) {
      yield "cut off mid";
      req.onStop?.({ reason: "max_tokens" });
    };
    await send();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
  });

  it("never inserts a failed reply", async () => {
    settings.autoInsertReplies = true;
    h.script = async function* () {
      yield* [] as string[];
      throw new Error("boom");
    };
    await send();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
  });

  it("never inserts a stopped reply", async () => {
    settings.autoInsertReplies = true;
    h.script = async function* (req) {
      yield "partial";
      await new Promise<void>((_r, rej) => {
        req.signal?.addEventListener("abort", () => {
          const e = new Error("aborted");
          e.name = "AbortError";
          rej(e);
        });
      });
    };
    const m = mount();
    m.bar.show();
    m.send("q");
    await until(() => h.calls.length === 1);
    (m.root.querySelector(".gstack-bar2-stop") as HTMLButtonElement).click();
    await settle(m.bar);
    expect(store.getSessionsForNote("A.md")[0].messages[1]).toMatchObject({ status: "stopped" });
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
  });

  it("never inserts a reply that asks a question (ASK form)", async () => {
    settings.autoInsertReplies = true;
    h.script = reply("Sure. <ASK>Which year?</ASK>");
    await send();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
  });

  it("never writes into a note in an excluded folder", async () => {
    settings.autoInsertReplies = true;
    settings.excludeFolders = ["Private"];
    vault.setActive("Private/P.md");
    await send();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
    expect(vault.contents.get("Private/P.md")).toBe("secret");
  });

  it("never writes into a note marked private in its frontmatter", async () => {
    settings.autoInsertReplies = true;
    vault.app.metadataCache.getFileCache = vi.fn((f: { path: string }) => (f.path === "Secret.md" ? { frontmatter: { private: true } } : null)) as never;
    vault.setActive("Secret.md");
    await send();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
  });

  it("does nothing for a scratch chat (no bound note): no editor writes, no clipboard", async () => {
    settings.autoInsertReplies = true;
    vault.setActive(null);
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await send();
    expect(vault.app.vault.modify).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("a skill that already auto-inserts at the cursor is not inserted twice", async () => {
    settings.autoInsertReplies = true;
    skills.set("research", makeSkill({ autoInsert: true }));
    await send("/research");
    // Skill-level autoInsert (cursor mode) writes once; the setting must not add a second copy.
    const writes = (vault.app.vault.modify as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(writes).toBe(1);
  });
});

describe("context chip: tag and same-folder toggles", () => {
  async function openPanel() {
    const m = mount();
    m.bar.show();
    (m.q(".gstack-bar2-context-chip") as HTMLButtonElement).click();
    await flush();
    return m;
  }

  function toggle(m: ReturnType<typeof mount>, cls: string, on: boolean): void {
    const box = m.q(`.${cls} input`) as HTMLInputElement;
    box.checked = on;
    box.dispatchEvent(new Event("change"));
  }

  it("offers all three toggles next to each other, off by default", async () => {
    const m = await openPanel();
    const labels = [...m.root.querySelectorAll(".gstack-bar2-context-options label")].map((l) => l.textContent?.trim());
    expect(labels).toEqual(["Include notes that link here (backlinks)", "Tag-related notes", "Same-folder notes"]);
    for (const cls of ["gstack-bar2-toggle-backlinks", "gstack-bar2-toggle-tags", "gstack-bar2-toggle-folder"]) {
      expect((m.q(`.${cls} input`) as HTMLInputElement).checked).toBe(false);
    }
  });

  it("the preview and the sent turn pass includeTags / includeFolderSiblings to the context builder", async () => {
    const m = await openPanel();
    toggle(m, "gstack-bar2-toggle-tags", true);
    await flush();
    expect(h.buildOpts[h.buildOpts.length - 1]).toMatchObject({ includeTags: true, includeFolderSiblings: false, includeBacklinks: false });
    toggle(m, "gstack-bar2-toggle-folder", true);
    toggle(m, "gstack-bar2-toggle-backlinks", true);
    await flush();
    expect(h.buildOpts[h.buildOpts.length - 1]).toMatchObject({ includeTags: true, includeFolderSiblings: true, includeBacklinks: true });

    h.buildOpts.length = 0;
    m.send("hello");
    await settle(m.bar);
    expect(h.buildOpts.some((o) => o.includeTags === true && o.includeFolderSiblings === true && o.includeBacklinks === true)).toBe(true);
  });

  it("toggles persist across re-renders of the panel (window state)", async () => {
    const m = await openPanel();
    toggle(m, "gstack-bar2-toggle-folder", true);
    await flush();
    (m.q(".gstack-bar2-context-chip") as HTMLButtonElement).click(); // close
    (m.q(".gstack-bar2-context-chip") as HTMLButtonElement).click(); // reopen
    await flush();
    expect((m.q(".gstack-bar2-toggle-folder input") as HTMLInputElement).checked).toBe(true);
  });
});
