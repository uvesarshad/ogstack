import { describe, it, expect, vi } from "vitest";
import { App, TFile } from "obsidian";
import { DEFAULT_SETTINGS, GStackSettings } from "../settings";
import { makeEl } from "./obsidian-dom-shim";
import { ProviderAbortError, ProviderHttpError } from "../providers/errors";
import type { LLMProvider, LLMRequest, StopInfo } from "../providers/provider-interface";
import { CLI_REFUSAL, EXCLUDED_REFUSAL, InlineEditUi, InlineReview, ReviewChoice, runInlineEdit } from "../inline-edit/run";
import { InlineEditor, MAX_SELECTION_CHARS } from "../inline-edit/prompt";
import { defaultInlineEditUi, InlineReviewModal, renderInlineReview } from "../inline-edit/ui";
import { INLINE_EDIT_COMMAND_ID, INLINE_EDIT_TITLE, registerInlineEdit } from "../inline-edit/index";

type Pos = { line: number; ch: number };

/** A tiny in-memory editor: a text buffer and one selection, with the same range semantics as Obsidian's. */
class FakeEditor implements InlineEditor {
  replaceCalls: Array<{ text: string; from: Pos; to?: Pos }> = [];
  constructor(public text: string, public from: Pos, public to: Pos) {}
  private offset(p: Pos): number {
    const lines = this.text.split("\n");
    let n = 0;
    for (let i = 0; i < p.line; i++) n += lines[i].length + 1;
    return n + p.ch;
  }
  getSelection(): string {
    return this.getRange(this.from, this.to);
  }
  getCursor(which: "from" | "to"): Pos {
    return which === "from" ? this.from : this.to;
  }
  getRange(from: Pos, to: Pos): string {
    return this.text.slice(this.offset(from), this.offset(to));
  }
  replaceRange(text: string, from: Pos, to?: Pos): void {
    this.replaceCalls.push({ text, from, to });
    const end = to ?? from;
    this.text = this.text.slice(0, this.offset(from)) + text + this.text.slice(this.offset(end));
  }
  getLine(n: number): string {
    return this.text.split("\n")[n] ?? "";
  }
  lineCount(): number {
    return this.text.split("\n").length;
  }
}

const NOTE = ["alpha", "bravo", "charlie", "delta", "echo FIRST second echo", "foxtrot", "golf", "hotel", "india", "SECRET-FAR-AWAY"].join("\n");
// Selects "FIRST second" on line 4.
function selectionEditor(): FakeEditor {
  return new FakeEditor(NOTE, { line: 4, ch: 5 }, { line: 4, ch: 17 });
}

function settingsWith(over: Partial<GStackSettings> = {}): GStackSettings {
  return { ...DEFAULT_SETTINGS, provider: "claude", apiKeys: { claude: "sk-test" }, excludeFolders: [], ...over };
}

function fileAt(path: string): TFile {
  return new TFile(path);
}

function providerReplying(chunks: string[], stop: StopInfo | null = { reason: "complete" }) {
  const requests: LLMRequest[] = [];
  const provider: LLMProvider = {
    async *stream(request: LLMRequest) {
      requests.push(request);
      if (stop) request.onStop?.(stop);
      for (const c of chunks) yield c;
    },
  };
  return { provider, requests };
}

function makeUi(over: Partial<InlineEditUi> = {}) {
  const ui = {
    askInstruction: vi.fn(async () => "make it shorter" as string | null),
    showProgress: vi.fn((_app: App, _cancel: () => void) => ({ close: vi.fn() })),
    review: vi.fn(async (_app: App, _r: InlineReview): Promise<ReviewChoice> => "accept"),
    showStale: vi.fn(),
    notice: vi.fn(),
    ensureDisclosure: vi.fn(async () => true),
    providerFor: vi.fn((): LLMProvider => providerReplying(["Short."]).provider),
    ...over,
  };
  return ui as typeof ui & InlineEditUi;
}

function hostWith(settings: GStackSettings, app: App = new App()) {
  return { app, settings, saveSettings: vi.fn(async () => undefined) };
}

describe("inline edit: refusals", () => {
  it("refuses a note in an excluded folder, before any dialog or request", async () => {
    const ui = makeUi();
    const editor = selectionEditor();
    const out = await runInlineEdit(hostWith(settingsWith({ excludeFolders: ["Private"] })), editor, fileAt("Private/diary.md"), ui);
    expect(out).toBe("refused");
    expect(ui.notice).toHaveBeenCalledWith(EXCLUDED_REFUSAL);
    expect(ui.askInstruction).not.toHaveBeenCalled();
    expect(ui.providerFor).not.toHaveBeenCalled();
    expect(editor.replaceCalls).toHaveLength(0);
  });

  it("refuses a note whose frontmatter has the private key", async () => {
    const ui = makeUi();
    const app = new App();
    (app.metadataCache.getFileCache as ReturnType<typeof vi.fn>).mockReturnValue({ frontmatter: { secret: true } });
    const out = await runInlineEdit(hostWith(settingsWith({ excludeFrontmatterKey: "secret" }), app), selectionEditor(), fileAt("Notes/a.md"), ui);
    expect(out).toBe("refused");
    expect(ui.notice).toHaveBeenCalledWith(EXCLUDED_REFUSAL);
    expect(ui.providerFor).not.toHaveBeenCalled();
  });

  it.each(["claude-cli", "codex-cli", "gemini-cli"] as const)("explains that %s cannot be used and runs nothing", async (provider) => {
    const ui = makeUi();
    const out = await runInlineEdit(hostWith(settingsWith({ provider })), selectionEditor(), fileAt("Notes/a.md"), ui);
    expect(out).toBe("refused");
    expect(ui.notice).toHaveBeenCalledWith(CLI_REFUSAL);
    expect(CLI_REFUSAL).toContain("Settings");
    expect(ui.askInstruction).not.toHaveBeenCalled();
    expect(ui.providerFor).not.toHaveBeenCalled();
  });

  it("says to add the API key when there is none", async () => {
    const ui = makeUi();
    const out = await runInlineEdit(hostWith(settingsWith({ apiKeys: {} })), selectionEditor(), fileAt("Notes/a.md"), ui);
    expect(out).toBe("refused");
    expect(ui.notice).toHaveBeenCalledWith("ogstack: add your claude API key in Settings → ogstack");
    expect(ui.providerFor).not.toHaveBeenCalled();
  });

  it("refuses with no selection, no note, or a selection that is too long", async () => {
    const ui = makeUi();
    const none = new FakeEditor(NOTE, { line: 0, ch: 0 }, { line: 0, ch: 0 });
    expect(await runInlineEdit(hostWith(settingsWith()), none, fileAt("a.md"), ui)).toBe("refused");
    expect(await runInlineEdit(hostWith(settingsWith()), selectionEditor(), null, ui)).toBe("refused");
    const big = "x".repeat(MAX_SELECTION_CHARS + 1);
    const tooLong = new FakeEditor(big, { line: 0, ch: 0 }, { line: 0, ch: big.length });
    expect(await runInlineEdit(hostWith(settingsWith()), tooLong, fileAt("a.md"), ui)).toBe("refused");
    expect(ui.providerFor).not.toHaveBeenCalled();
  });

  it("stops when the user declines the cloud notice", async () => {
    const ui = makeUi({ ensureDisclosure: vi.fn(async () => false) });
    const out = await runInlineEdit(hostWith(settingsWith()), selectionEditor(), fileAt("a.md"), ui);
    expect(out).toBe("cancelled");
    expect(ui.providerFor).not.toHaveBeenCalled();
  });

  it("does nothing when the instruction dialog is cancelled or empty", async () => {
    for (const answer of [null, "   "]) {
      const ui = makeUi({ askInstruction: vi.fn(async () => answer) });
      expect(await runInlineEdit(hostWith(settingsWith()), selectionEditor(), fileAt("a.md"), ui)).toBe("cancelled");
      expect(ui.providerFor).not.toHaveBeenCalled();
    }
  });
});

describe("inline edit: the request", () => {
  it("sends the instruction, the selection and a few lines around it, never the whole note", async () => {
    const { provider, requests } = providerReplying(["Short."]);
    const ui = makeUi({ providerFor: vi.fn(() => provider) });
    await runInlineEdit(hostWith(settingsWith()), selectionEditor(), fileAt("a.md"), ui);
    expect(requests).toHaveLength(1);
    const msg = requests[0].userMessage ?? "";
    expect(msg).toContain("<instruction>\nmake it shorter\n</instruction>");
    expect(msg).toContain("<selection>\nFIRST second\n</selection>");
    expect(msg).toContain("bravo\ncharlie\ndelta\necho "); // three lines above, plus the start of the line
    expect(msg).toContain(" echo\nfoxtrot\ngolf\nhotel"); // three lines below, plus the end of the line
    expect(msg).not.toContain("alpha");
    expect(msg).not.toContain("india");
    expect(msg).not.toContain("SECRET-FAR-AWAY");
    expect(requests[0].systemPrompt).toContain("rewritten text only");
  });

  it("passes an abort signal and a size cap", async () => {
    const { provider, requests } = providerReplying(["Short."]);
    const providerFor = vi.fn(() => provider);
    const settings = settingsWith({ provider: "openai", apiKeys: { openai: "sk-o" } });
    await runInlineEdit(hostWith(settings), selectionEditor(), fileAt("a.md"), makeUi({ providerFor }));
    expect(providerFor).toHaveBeenCalledWith(settings);
    expect(requests[0].signal).toBeInstanceOf(AbortSignal);
    expect(requests[0].maxOutputTokens).toBe("FIRST second".length + 1024);
  });

  it("the real provider factory builds the main API provider for a chat run", () => {
    const p = defaultInlineEditUi.providerFor(settingsWith());
    expect(typeof p.stream).toBe("function");
    expect(() => defaultInlineEditUi.providerFor(settingsWith({ provider: "nope" as never }))).toThrow(/Unknown provider/);
  });

  it("works for Ollama without a key", async () => {
    const { provider } = providerReplying(["Short."]);
    const ui = makeUi({ providerFor: vi.fn(() => provider) });
    const out = await runInlineEdit(hostWith(settingsWith({ provider: "ollama", apiKeys: {} })), selectionEditor(), fileAt("a.md"), ui);
    expect(out).toBe("applied");
  });

  it("strips a code fence the model added before showing the diff", async () => {
    const { provider } = providerReplying(["```markdown\n", "Short.\n", "```"]);
    const ui = makeUi({ providerFor: vi.fn(() => provider) });
    await runInlineEdit(hostWith(settingsWith()), selectionEditor(), fileAt("Notes/a.md"), ui);
    const review = ui.review.mock.calls[0][1];
    expect(review).toMatchObject({ path: "Notes/a.md", instruction: "make it shorter", original: "FIRST second", rewritten: "Short." });
  });

  it("reports a provider failure in plain words and leaves the note alone", async () => {
    const provider: LLMProvider = {
      async *stream() {
        if (Date.now() > 0) throw new ProviderHttpError(401, "bad key");
        yield "";
      },
    };
    const ui = makeUi({ providerFor: vi.fn(() => provider) });
    const editor = selectionEditor();
    const out = await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    expect(out).toBe("failed");
    expect(ui.notice).toHaveBeenCalledWith(expect.stringContaining("The API key was rejected"));
    expect(ui.review).not.toHaveBeenCalled();
    expect(editor.text).toBe(NOTE);
  });

  it("does not use a reply that was cut off at the output limit", async () => {
    const { provider } = providerReplying(["Half a sent"], { reason: "max_tokens" });
    const ui = makeUi({ providerFor: vi.fn(() => provider) });
    const out = await runInlineEdit(hostWith(settingsWith()), selectionEditor(), fileAt("a.md"), ui);
    expect(out).toBe("failed");
    expect(ui.review).not.toHaveBeenCalled();
  });

  it("warns in the diff when the reply may be incomplete", async () => {
    const { provider } = providerReplying(["Short."], { reason: "unknown" });
    const ui = makeUi({ providerFor: vi.fn(() => provider) });
    await runInlineEdit(hostWith(settingsWith()), selectionEditor(), fileAt("a.md"), ui);
    expect(ui.review.mock.calls[0][1].warning).toContain("cut off");
  });

  it("handles an empty reply and an unchanged reply without opening the diff", async () => {
    for (const reply of ["", "  \n", "FIRST second"]) {
      const { provider } = providerReplying([reply]);
      const ui = makeUi({ providerFor: vi.fn(() => provider) });
      const editor = selectionEditor();
      const out = await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
      expect(out === "failed" || out === "rejected").toBe(true);
      expect(ui.review).not.toHaveBeenCalled();
      expect(editor.replaceCalls).toHaveLength(0);
    }
  });
});

describe("inline edit: accept, reject, retry, stale, cancel", () => {
  it("accept replaces exactly the original range, with one editor call (so Undo reverses it)", async () => {
    const ui = makeUi();
    const editor = selectionEditor();
    const out = await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    expect(out).toBe("applied");
    expect(editor.replaceCalls).toEqual([{ text: "Short.", from: { line: 4, ch: 5 }, to: { line: 4, ch: 17 } }]);
    expect(editor.text).toBe(NOTE.replace("FIRST second", "Short."));
    // Everything outside the range is untouched.
    expect(editor.getLine(3)).toBe("delta");
    expect(editor.getLine(4)).toBe("echo Short. echo");
    expect(editor.getLine(9)).toBe("SECRET-FAR-AWAY");
  });

  it("inserts the reply as plain text, not as HTML", async () => {
    const evil = '<img src=x onerror="alert(1)"> **bold**';
    const { provider } = providerReplying([evil]);
    const ui = makeUi({ providerFor: vi.fn(() => provider) });
    const editor = selectionEditor();
    await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    expect(editor.replaceCalls[0].text).toBe(evil);
  });

  it("reject leaves the note exactly as it was", async () => {
    const ui = makeUi({ review: vi.fn(async () => "reject" as ReviewChoice) });
    const editor = selectionEditor();
    const out = await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    expect(out).toBe("rejected");
    expect(editor.replaceCalls).toHaveLength(0);
    expect(editor.text).toBe(NOTE);
  });

  it("retry asks again with the same instruction, and only an accept changes the note", async () => {
    const { provider, requests } = providerReplying(["Short."]);
    const choices: ReviewChoice[] = ["retry", "retry", "accept"];
    const ui = makeUi({ providerFor: vi.fn(() => provider), review: vi.fn(async () => choices.shift() ?? "reject") });
    const editor = selectionEditor();
    const out = await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    expect(out).toBe("applied");
    expect(requests).toHaveLength(3);
    expect(new Set(requests.map((r) => r.userMessage)).size).toBe(1);
    expect(ui.askInstruction).toHaveBeenCalledTimes(1);
    expect(editor.replaceCalls).toHaveLength(1);
  });

  it("refuses to replace when the text in the range changed meanwhile, and offers the new text", async () => {
    const editor = selectionEditor();
    const ui = makeUi({
      review: vi.fn(async () => {
        // The note is edited while the dialog is open.
        editor.text = editor.text.replace("FIRST second", "FIRST changed");
        return "accept" as ReviewChoice;
      }),
    });
    const out = await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    expect(out).toBe("stale");
    expect(editor.replaceCalls).toHaveLength(0);
    expect(editor.text).toContain("FIRST changed");
    expect(ui.showStale).toHaveBeenCalledWith(expect.anything(), "Short.");
  });

  it("also refuses when lines were inserted above and the range moved", async () => {
    const editor = selectionEditor();
    const ui = makeUi({
      review: vi.fn(async () => {
        editor.text = "new first line\n" + editor.text;
        return "accept" as ReviewChoice;
      }),
    });
    expect(await runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui)).toBe("stale");
    expect(editor.replaceCalls).toHaveLength(0);
  });

  it("cancel aborts the request, shows no diff and changes nothing", async () => {
    let signal: AbortSignal | undefined;
    const provider: LLMProvider = {
      async *stream(request: LLMRequest) {
        signal = request.signal;
        await new Promise<void>((_resolve, reject) => {
          request.signal?.addEventListener("abort", () => reject(new ProviderAbortError()));
        });
        yield "";
      },
    };
    let cancel: (() => void) | undefined;
    const closed = vi.fn();
    const ui = makeUi({
      providerFor: vi.fn(() => provider),
      showProgress: vi.fn((_app: App, onCancel: () => void) => {
        cancel = onCancel;
        return { close: closed };
      }),
    });
    const editor = selectionEditor();
    const run = runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    await vi.waitFor(() => expect(cancel).toBeDefined());
    expect(signal?.aborted).toBe(false);
    cancel?.();
    expect(await run).toBe("cancelled");
    expect(signal?.aborted).toBe(true);
    expect(closed).toHaveBeenCalled();
    expect(ui.review).not.toHaveBeenCalled();
    expect(editor.replaceCalls).toHaveLength(0);
    expect(editor.text).toBe(NOTE);
  });

  it("discards a reply that arrives after Cancel even if the provider ignores the signal", async () => {
    let cancel: (() => void) | undefined;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const provider: LLMProvider = {
      async *stream() {
        await gate; // the reply arrives only after the user pressed Cancel
        yield "Late reply";
      },
    };
    const ui = makeUi({
      providerFor: vi.fn(() => provider),
      showProgress: vi.fn((_app: App, onCancel: () => void) => {
        cancel = () => { onCancel(); release(); };
        return { close: vi.fn() };
      }),
    });
    const editor = selectionEditor();
    const run = runInlineEdit(hostWith(settingsWith()), editor, fileAt("a.md"), ui);
    await vi.waitFor(() => expect(cancel).toBeDefined());
    cancel?.();
    expect(await run).toBe("cancelled");
    expect(ui.review).not.toHaveBeenCalled();
    expect(editor.replaceCalls).toHaveLength(0);
  });
});

describe("inline edit: dialogs", () => {
  const review: InlineReview = {
    path: "Notes/a.md",
    instruction: "shorter",
    original: "one\ntwo",
    rewritten: '<img src=x onerror="alert(1)">\ntwo',
  };

  it("shows the old and new text as a diff and reports the choice", () => {
    const el = makeEl();
    const decide = vi.fn();
    renderInlineReview(el, review, decide);
    expect(el.querySelector(".gstack-write-approval-del")?.textContent).toContain("one");
    expect(el.querySelector(".gstack-write-approval-add")?.textContent).toContain("<img");
    expect(el.textContent).toContain("your note changes only if you accept");
    (el.querySelector(".gstack-inline-edit-reject") as HTMLButtonElement).click();
    expect(decide).toHaveBeenLastCalledWith("reject");
    (el.querySelector(".gstack-inline-edit-retry") as HTMLButtonElement).click();
    expect(decide).toHaveBeenLastCalledWith("retry");
    (el.querySelector(".gstack-inline-edit-accept") as HTMLButtonElement).click();
    expect(decide).toHaveBeenLastCalledWith("accept");
  });

  it("renders model text as text, never as HTML", () => {
    const el = makeEl();
    renderInlineReview(el, review, vi.fn());
    expect(el.querySelector("img")).toBeNull();
  });

  it("the modal counts closing it without a choice as Reject, and decides only once", () => {
    const resolve = vi.fn();
    const modal = new InlineReviewModal(new App(), review, resolve);
    modal.contentEl = makeEl();
    modal.onOpen();
    modal.onClose();
    expect(resolve).toHaveBeenCalledWith("reject");
    (modal.contentEl.querySelector(".gstack-inline-edit-accept") as HTMLButtonElement | null)?.click();
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});

describe("inline edit: registration", () => {
  function fakePlugin() {
    const commands: Array<Record<string, unknown>> = [];
    const menuHandlers: Array<(menu: unknown, editor: unknown, info: unknown) => void> = [];
    const plugin = {
      app: { workspace: { on: vi.fn((name: string, cb: (menu: unknown, editor: unknown, info: unknown) => void) => {
        if (name === "editor-menu") menuHandlers.push(cb);
        return { name };
      }) } },
      settings: settingsWith(),
      saveSettings: vi.fn(async () => undefined),
      addCommand: vi.fn((c: Record<string, unknown>) => { commands.push(c); }),
      registerEvent: vi.fn(),
    };
    return { plugin, commands, menuHandlers };
  }

  it("offers the command and the menu item only while text is selected", () => {
    const { plugin, commands, menuHandlers } = fakePlugin();
    registerInlineEdit(plugin as never);
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ id: INLINE_EDIT_COMMAND_ID, name: INLINE_EDIT_TITLE });
    expect(INLINE_EDIT_TITLE).toBe("Rewrite selection with AI…");
    const check = commands[0].editorCheckCallback as (checking: boolean, editor: unknown, ctx: unknown) => boolean;
    expect(check(true, { getSelection: () => "" }, {})).toBe(false);
    expect(check(true, { getSelection: () => "abc" }, {})).toBe(true);
    expect(plugin.registerEvent).toHaveBeenCalledTimes(1);

    const addItem = vi.fn();
    menuHandlers[0]({ addItem }, { getSelection: () => "" }, {});
    expect(addItem).not.toHaveBeenCalled();
    menuHandlers[0]({ addItem }, { getSelection: () => "abc" }, {});
    expect(addItem).toHaveBeenCalledTimes(1);
    const item = { setTitle: vi.fn().mockReturnThis(), setIcon: vi.fn().mockReturnThis(), onClick: vi.fn().mockReturnThis() };
    addItem.mock.calls[0][0](item);
    expect(item.setTitle).toHaveBeenCalledWith(INLINE_EDIT_TITLE);
  });
});
