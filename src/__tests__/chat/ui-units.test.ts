// Pure pieces of the chat window: write approval diff (A50), context report
// (A31/A24), geometry clamping (A79), chat picker model, note writer (A78)
// and the tool-call inspector.
import { describe, it, expect, vi } from "vitest";

// The shared mock's Modal builds an infinitely nested fake element; use a
// minimal one with real DOM nodes.
vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  class Modal {
    app: unknown;
    contentEl: HTMLElement = document.createElement("div");
    modalEl: HTMLElement = document.createElement("div");
    constructor(app: unknown) {
      this.app = app;
    }
    open = vi.fn();
    close = vi.fn();
  }
  return { ...actual, Modal };
});

import { App, TFile, MarkdownView } from "obsidian";
import { makeEl } from "../obsidian-dom-shim";
import { collapseDiff, describeWrite, diffStats, lineDiff, renderWriteApproval, WriteApprovalModal } from "../../chat/write-approval";
import {
  addUsage,
  buildContextReport,
  contextChipLabel,
  mentionProblems,
  renderContextPanel,
  runInfoLabel,
} from "../../chat/context-report";
import { clampBox, clampSize, VIEWPORT_MARGIN } from "../../chat/geometry";
import { buildSessionMenuModel, relativeTime, renderSessionMenu } from "../../chat/session-menu";
import { joinForAppend, writeReplyToNote } from "../../chat/note-writer";
import { renderToolCallDetails, rememberToolMeta, snapshotPathOf } from "../../chat/tool-details";
import type { VaultContext } from "../../context-builder";
import type { ChatSession } from "../../chat-store";

describe("write approval (A50)", () => {
  it("diffs line by line and counts changes", () => {
    const ops = lineDiff("a\nb\nc", "a\nB\nc\nd");
    expect(ops).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "B" },
      { kind: "same", text: "c" },
      { kind: "add", text: "d" },
    ]);
    expect(diffStats(ops)).toEqual({ added: 2, removed: 1 });
  });

  it("collapses long unchanged runs", () => {
    const before = Array.from({ length: 30 }, (_, i) => `l${i}`).join("\n");
    const after = before.replace("l15", "CHANGED");
    const rows = collapseDiff(lineDiff(before, after));
    expect(rows.some((r) => r.kind === "gap")).toBe(true);
    expect(rows.filter((r) => r.kind !== "gap").length).toBeLessThan(12);
  });

  it("describes create / overwrite / append", () => {
    expect(describeWrite({ path: "a.md", before: null, after: "x", mode: "write" })).toBe("Create a.md");
    expect(describeWrite({ path: "a.md", before: "o", after: "x", mode: "write" })).toBe("Overwrite a.md");
    expect(describeWrite({ path: "a.md", before: "o", after: "ox", mode: "append" })).toBe("Append to a.md");
  });

  it("shows path, mode and diff; Allow and Deny decide", () => {
    const el = makeEl();
    const decide = vi.fn();
    renderWriteApproval(el, { path: "Drafts/x.md", before: "old line", after: "new line", mode: "write" }, decide);
    expect(el.textContent).toContain("Overwrite Drafts/x.md");
    expect(el.querySelector(".gstack-write-approval-del")?.textContent).toContain("old line");
    expect(el.querySelector(".gstack-write-approval-add")?.textContent).toContain("new line");
    (el.querySelector(".gstack-write-approval-deny") as HTMLButtonElement).click();
    expect(decide).toHaveBeenLastCalledWith(false);
    (el.querySelector(".gstack-write-approval-allow") as HTMLButtonElement).click();
    expect(decide).toHaveBeenLastCalledWith(true);
  });

  it("the modal refuses when closed without a choice, and decides only once", () => {
    const resolve = vi.fn();
    const modal = new WriteApprovalModal(new App(), { path: "a.md", before: null, after: "x", mode: "write" }, resolve);
    modal.contentEl = makeEl();
    modal.onOpen();
    modal.onClose();
    expect(resolve).toHaveBeenCalledWith(false);
    (modal.contentEl.querySelector(".gstack-write-approval-allow") as HTMLButtonElement | null)?.click();
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});

function ctx(over: Partial<VaultContext> = {}): VaultContext {
  return {
    activeNote: { path: "Notes/A.md", content: "x", truncated: false },
    linkedNotes: [
      { path: "B.md", content: "b", score: 1, depth: 1, tokens: 120 },
      { path: "C.md", content: "c", score: 1, depth: 1, tokens: 80, truncated: true },
    ],
    tokenCount: 300,
    candidates: [],
    dropped: [{ path: "D.md", title: "D", tokens: 900, reason: "token budget exhausted" }],
    truncated: [{ path: "C.md", title: "C", tokens: 80, reason: "truncated from ~400 tokens" }],
    omitted: [],
    budget: { limit: 1000, used: 300, remaining: 700 },
    selection: "picked",
    ...over,
  };
}

describe("context report (A31, A24, A61)", () => {
  const mentions = {
    block: "",
    resolved: [{ path: "Pricing.md", title: "Pricing", tokens: 40, truncated: false }],
    unresolved: ["Spec#Risks"],
    excluded: ["Diary"],
    skipped: [],
  };

  it("summarises what was sent in the chip label", () => {
    const r = buildContextReport(ctx(), mentions, { preview: false, liveText: true, backlinks: false });
    expect(contextChipLabel(r)).toBe("Context: A + 2 linked, 1 dropped, 1 truncated, 1 mention, selection");
    expect(r.activeNote).toMatchObject({ path: "Notes/A.md", live: true });
    expect(r.selectionChars).toBe(6);
  });

  it("lists failed mentions as warnings", () => {
    const r = buildContextReport(null, mentions, { preview: true, liveText: false, backlinks: false });
    expect(mentionProblems(r)).toEqual(["[[Spec#Risks]] wasn't found", "[[Diary]] is excluded by your privacy settings"]);
    expect(contextChipLabel(r)).toContain("no note");
  });

  it("renders the expandable list with truncated/dropped markers and the remaining budget", () => {
    const el = makeEl();
    const open = vi.fn();
    renderContextPanel(el, buildContextReport(ctx(), mentions, { preview: false, liveText: false, backlinks: true }), open);
    expect(el.textContent).toContain("Sent with the last message");
    expect(el.querySelector(".is-truncated")?.textContent).toContain("truncated");
    expect(el.querySelector(".is-dropped")?.textContent).toContain("not sent");
    expect(el.querySelector(".gstack-bar2-context-budget")?.textContent).toContain("700");
    expect(el.textContent).toContain("Selection: 6 characters");
    (el.querySelector(".is-linked .gstack-bar2-context-note") as HTMLButtonElement).click();
    expect(open).toHaveBeenCalledWith("B.md");
  });

  it("formats usage and sums it", () => {
    expect(runInfoLabel({ provider: "claude", model: "m", usage: { inputTokens: 1234, outputTokens: 340 }, durationMs: 3100 })).toBe(
      "1.2k in · 340 out tokens · 3.1 s"
    );
    expect(runInfoLabel({ provider: "ollama", model: "m", usage: null, durationMs: 500 })).toContain("not reported");
    expect(addUsage({ inputTokens: 1 }, { inputTokens: 2, outputTokens: 3 })).toEqual({
      inputTokens: 3,
      outputTokens: 3,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    });
  });
});

describe("geometry (A79)", () => {
  it("pulls an off-screen box back inside the viewport", () => {
    const b = clampBox({ left: 5000, top: -40, width: 600, height: 400 }, 1200, 800);
    expect(b.left).toBe(1200 - 600 - VIEWPORT_MARGIN);
    expect(b.top).toBe(VIEWPORT_MARGIN);
  });

  it("shrinks a card larger than the window", () => {
    expect(clampSize(3000, 2000, 1000, 700)).toEqual({ width: 1000 - 2 * VIEWPORT_MARGIN, height: 700 - 2 * VIEWPORT_MARGIN });
  });
});

function session(id: string, notePath: string, updatedAt: number, n = 2): ChatSession {
  return {
    id,
    notePath,
    noteTitle: notePath.replace(/\.md$/, ""),
    createdAt: 0,
    updatedAt,
    messages: Array.from({ length: n }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}`, timestamp: i })) as ChatSession["messages"],
  };
}

describe("chat picker", () => {
  const all = [session("a1", "A.md", 10), session("a2", "A.md", 30), session("b1", "B.md", 20), session("e", "C.md", 5, 0)];
  const store = {
    getSessions: () => all,
    getSessionsForNote: (p: string) => all.filter((s) => s.notePath === p),
    getDisplayTitle: (s: ChatSession) => `T-${s.id}`,
  };

  it("lists this note's chats newest first, then recent non-empty chats elsewhere", () => {
    const m = buildSessionMenuModel(store, { sessionId: "a1", notePath: "A.md", noteTitle: "A" }, 100_000);
    expect(m.forNote.map((e) => e.id)).toEqual(["a2", "a1"]);
    expect(m.forNote[1].current).toBe(true);
    expect(m.recent.map((e) => e.id)).toEqual(["b1"]);
    expect(m.forNote[0].title).toBe("T-a2");
  });

  it("renders menu items that pick, start new and promote", () => {
    const el = makeEl();
    const h = { onPick: vi.fn(), onNew: vi.fn(), onPromote: vi.fn() };
    const items = renderSessionMenu(el, buildSessionMenuModel(store, { sessionId: null, notePath: "A.md", noteTitle: "A" }), h);
    expect(items.every((b) => b.getAttribute("role") === "menuitem")).toBe(true);
    items[0].click();
    expect(h.onNew).toHaveBeenCalled();
    items[1].click();
    expect(h.onPromote).toHaveBeenCalled();
    items[2].click();
    expect(h.onPick).toHaveBeenCalledWith("a2");
  });

  it("formats relative times", () => {
    expect(relativeTime(0, 30_000)).toBe("just now");
    expect(relativeTime(0, 5 * 60_000)).toBe("5 min ago");
  });
});

describe("note writer (A78)", () => {
  function setup(open: "active" | "background" | "none") {
    const app = new App();
    const file = new TFile("Notes/Target.md");
    let text = "existing";
    app.vault.getAbstractFileByPath = vi.fn((p: string) => (p === file.path ? file : null)) as never;
    app.vault.read = vi.fn(async () => text) as never;
    app.vault.modify = vi.fn(async (_f: TFile, t: string) => {
      text = t;
    }) as never;
    const view = new MarkdownView();
    view.file = file;
    if (open === "active") app.workspace.getActiveViewOfType = vi.fn(() => view) as never;
    if (open === "background") app.workspace.getLeavesOfType = vi.fn(() => [{ view }]) as never;
    return { app, view, file, get text() { return text; }, set text(v: string) { text = v; } };
  }

  it("writes into an open (even background) leaf without opening or focusing anything", async () => {
    const t = setup("background");
    const r = await writeReplyToNote(t.app, "Notes/Target.md", "reply", "cursor");
    expect(r).toMatchObject({ ok: true, via: "editor" });
    expect(t.view.editor.replaceRange).toHaveBeenCalledWith("reply", { line: 0, ch: 0 });
    expect(t.app.workspace.getLeaf).not.toHaveBeenCalled();
  });

  it("a note that isn't open is written through the vault, with an undo", async () => {
    const t = setup("none");
    const r = await writeReplyToNote(t.app, "Notes/Target.md", "reply", "end");
    expect(r.via).toBe("vault");
    expect(t.text).toBe("existing\n\nreply");
    expect(t.app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(await r.undo!()).toBe(true);
    expect(t.text).toBe("existing");
  });

  it("undo refuses when the note changed after the write", async () => {
    const t = setup("none");
    const r = await writeReplyToNote(t.app, "Notes/Target.md", "reply", "cursor");
    expect(r.appendedInstead).toBe(true);
    t.text = "someone edited";
    expect(await r.undo!()).toBe(false);
    expect(t.text).toBe("someone edited");
  });

  it("no note and no editor: clipboard, and a clear message when that fails too", async () => {
    const app = new App();
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.assign(navigator, { clipboard: { writeText } });
    const r = await writeReplyToNote(app, null, "x", "end");
    expect(r).toMatchObject({ ok: false, via: "none" });
    expect(r.message).toMatch(/clipboard is unavailable/);
  });

  it("joins appended text with one blank line", () => {
    expect(joinForAppend("a", "b")).toBe("a\n\nb");
    expect(joinForAppend("a\n", "b")).toBe("a\n\nb");
    expect(joinForAppend("", "b")).toBe("b");
  });
});

describe("tool-call inspector (A31)", () => {
  it("shows full input/output, round, duration and the snapshot path", () => {
    const el = makeEl();
    rememberToolMeta("t1", { round: 1, durationMs: 42 });
    const long = "x".repeat(500);
    renderToolCallDetails(el, [
      {
        id: "t1",
        name: "append_note",
        input: { path: "Drafts/a.md", content: long },
        output: "appended to Drafts/a.md (+500 chars; previous version saved to _agent/snapshots/a.snapshot.md)",
        isError: false,
        done: true,
      },
    ]);
    const details = el.querySelector("details")!;
    expect(details.querySelector("summary")!.textContent).toContain("append_note(");
    expect(details.textContent).toContain(long);
    expect(details.textContent).toContain("round 2 · 42 ms");
    expect(details.querySelector(".gstack-bar2-agent-tool-snapshot")!.textContent).toContain("_agent/snapshots/a.snapshot.md");
    expect(snapshotPathOf("wrote x (1 chars, overwritten; previous version saved to s/x.md)")).toBe("s/x.md");
  });
});
