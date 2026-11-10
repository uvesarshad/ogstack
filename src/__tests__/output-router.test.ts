import { describe, it, expect, vi } from "vitest";
import { App, Editor, MarkdownView, TFile } from "obsidian";
import { routeOutput } from "../output-router";
import { Skill } from "../skill-loader";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    name: "test",
    description: "Test skill",
    output: "inline",
    maxDepth: 3,
    maxTokens: 6000,
    systemPrompt: "Do things. {{VAULT_CONTEXT}}",
    ...overrides,
  };
}

async function* fakeTokens(tokens: string[]): AsyncGenerator<string, void, unknown> {
  for (const t of tokens) yield t;
}

function appWithActive(path: string): App {
  const app = new App();
  app.workspace.getActiveFile = vi.fn().mockReturnValue(new TFile(path));
  return app;
}

const baseCtx = {
  activeNotePath: "notes/active.md",
  activeNoteBasename: "active",
  outputMode: "inline" as const,
};

describe("routeOutput — inline mode", () => {
  it("calls replaceRange for each token", async () => {
    const editor = new Editor();
    editor.getCursor = vi.fn().mockReturnValue({ line: 0, ch: 0 });

    const result = await routeOutput(
      fakeTokens(["Hello", " world"]),
      { ...baseCtx, skill: makeSkill() },
      appWithActive("notes/active.md"),
      () => editor
    );

    expect(result).toBe("completed");
    expect(editor.replaceRange).toHaveBeenCalledTimes(2);
    expect(editor.replaceRange).toHaveBeenNthCalledWith(1, "Hello", { line: 0, ch: 0 });
    expect(editor.replaceRange).toHaveBeenNthCalledWith(2, " world", { line: 0, ch: 5 });
  });

  it("advances cursor correctly for multiline tokens", async () => {
    const editor = new Editor();
    editor.getCursor = vi.fn().mockReturnValue({ line: 0, ch: 0 });

    await routeOutput(
      fakeTokens(["line1\nline2", "X"]),
      { ...baseCtx, skill: makeSkill() },
      appWithActive("notes/active.md"),
      () => editor
    );

    expect(editor.replaceRange).toHaveBeenNthCalledWith(1, "line1\nline2", { line: 0, ch: 0 });
    // After the multiline token the cursor is on line 1 at ch 5 (length of "line2")
    expect(editor.replaceRange).toHaveBeenNthCalledWith(2, "X", { line: 1, ch: 5 });
  });

  it("captures the editor once and never re-resolves it per token", async () => {
    const editor = new Editor();
    const getEditor = vi.fn().mockReturnValue(editor);

    await routeOutput(
      fakeTokens(["a", "b", "c"]),
      { ...baseCtx, skill: makeSkill() },
      appWithActive("notes/active.md"),
      getEditor
    );

    expect(getEditor).toHaveBeenCalledTimes(1);
    expect(editor.replaceRange).toHaveBeenCalledTimes(3);
  });

  it("stops and writes nothing more when the active note changes", async () => {
    const editor = new Editor();
    const app = new App();
    let call = 0;
    app.workspace.getActiveFile = vi.fn().mockImplementation(() => {
      call++;
      return new TFile(call <= 1 ? "notes/active.md" : "notes/other.md");
    });

    const result = await routeOutput(
      fakeTokens(["first", "second", "third"]),
      { ...baseCtx, skill: makeSkill() },
      app,
      () => editor
    );

    expect(result).toBe("stopped");
    expect(editor.replaceRange).toHaveBeenCalledTimes(1);
    expect(editor.replaceRange).toHaveBeenCalledWith("first", { line: 0, ch: 0 });
  });

  it("stops when the editor write throws (note closed)", async () => {
    const editor = new Editor();
    editor.replaceRange = vi.fn().mockImplementation(() => {
      throw new Error("editor destroyed");
    });

    const result = await routeOutput(
      fakeTokens(["x", "y"]),
      { ...baseCtx, skill: makeSkill() },
      appWithActive("notes/active.md"),
      () => editor
    );

    expect(result).toBe("stopped");
    expect(editor.replaceRange).toHaveBeenCalledTimes(1);
  });

  it("rethrows provider errors instead of reporting the note as closed", async () => {
    const editor = new Editor();
    async function* failing(): AsyncGenerator<string, void, unknown> {
      yield "partial";
      throw { status: 401, body: "bad key" };
    }

    await expect(
      routeOutput(failing(), { ...baseCtx, skill: makeSkill() }, appWithActive("notes/active.md"), () => editor)
    ).rejects.toMatchObject({ status: 401 });
    expect(editor.replaceRange).toHaveBeenCalledWith("partial", { line: 0, ch: 0 });
  });

  it("stops quietly when the signal is aborted", async () => {
    const editor = new Editor();
    const controller = new AbortController();
    async function* slow(): AsyncGenerator<string, void, unknown> {
      yield "one";
      controller.abort();
      yield "two";
    }

    const result = await routeOutput(
      slow(),
      { ...baseCtx, skill: makeSkill() },
      appWithActive("notes/active.md"),
      () => editor,
      { signal: controller.signal }
    );

    expect(result).toBe("stopped");
    expect(editor.replaceRange).toHaveBeenCalledTimes(1);
  });

  it("returns stopped without reading the stream when no editor is available", async () => {
    await expect(
      routeOutput(fakeTokens(["token"]), { ...baseCtx, skill: makeSkill() }, new App(), () => null)
    ).resolves.toBe("stopped");
  });
});

describe("routeOutput — new-note mode", () => {
  const newNoteCtx = { ...baseCtx, outputMode: "new-note" as const };

  function appWithEditor(): { app: App; editor: Editor } {
    const app = new App();
    app.vault.adapter.exists = vi.fn().mockResolvedValue(false);
    app.vault.create = vi.fn().mockResolvedValue({ path: "notes/active — Test.md" });
    const view = new MarkdownView();
    const editor = new Editor();
    editor.getCursor = vi.fn().mockReturnValue({ line: 0, ch: 0 });
    view.editor = editor;
    app.workspace.getActiveViewOfType = vi.fn().mockReturnValue(view);
    app.workspace.getLeaf = vi.fn().mockReturnValue({ openFile: vi.fn().mockResolvedValue(undefined) });
    return { app, editor };
  }

  it("creates a note in the same folder as the active note", async () => {
    const { app } = appWithEditor();

    await routeOutput(fakeTokens(["output text"]), { ...newNoteCtx, skill: makeSkill({ name: "test" }) }, app, () => null);

    expect(app.vault.create).toHaveBeenCalled();
    const createdPath = (app.vault.create as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(createdPath).toContain("notes/");
    expect(createdPath).toContain("active");
    expect(createdPath).toContain("Test");
  });

  it("appends timestamp when note name already exists", async () => {
    const { app } = appWithEditor();
    app.vault.adapter.exists = vi.fn().mockResolvedValue(true); // name collision

    await routeOutput(fakeTokens(["output"]), { ...newNoteCtx, skill: makeSkill({ name: "test" }) }, app, () => null);

    const createdPath = (app.vault.create as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    // Path should include a timestamp (pattern: YYYY-MM-DD HH-MM)
    expect(createdPath).toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("stops without writing when vault.create fails", async () => {
    const { app, editor } = appWithEditor();
    app.vault.create = vi.fn().mockRejectedValue(new Error("Permission denied"));

    const result = await routeOutput(fakeTokens(["output"]), { ...newNoteCtx, skill: makeSkill() }, app, () => null);

    expect(result).toBe("stopped");
    expect(app.vault.create).toHaveBeenCalled();
    expect(editor.replaceRange).not.toHaveBeenCalled();
  });

  it("does not create a note when the provider fails before the first token", async () => {
    const { app } = appWithEditor();
    async function* failing(): AsyncGenerator<string, void, unknown> {
      throw { status: 401, body: "bad key" };
      yield "never";
    }

    await expect(
      routeOutput(failing(), { ...newNoteCtx, skill: makeSkill() }, app, () => null)
    ).rejects.toMatchObject({ status: 401 });
    expect(app.vault.create).not.toHaveBeenCalled();
  });

  it("creates the note once, on the first token, and writes every token to it", async () => {
    const { app, editor } = appWithEditor();

    const result = await routeOutput(fakeTokens(["a", "b"]), { ...newNoteCtx, skill: makeSkill() }, app, () => null);

    expect(result).toBe("completed");
    expect(app.vault.create).toHaveBeenCalledTimes(1);
    expect(editor.replaceRange).toHaveBeenCalledTimes(2);
  });
});
