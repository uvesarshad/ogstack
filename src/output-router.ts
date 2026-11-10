import { App, Editor, MarkdownView, Notice } from "obsidian";
import { Skill } from "./skill-loader";

export interface OutputContext {
  activeNotePath: string;
  activeNoteBasename: string;
  skill: Skill;
  outputMode: "inline" | "new-note";
}

export interface RouteOptions {
  // Stops writing (without an error) as soon as it is aborted.
  signal?: AbortSignal;
}

// "completed": the stream ended normally (it may have produced no text).
// "stopped": routing ended early (target note changed or closed, user stop, no editor).
export type RouteResult = "completed" | "stopped";

type Cursor = { line: number; ch: number };

// cursor advancement math is the same for any chunk size — single char or 2000-char Ollama yield
function advance(cursor: Cursor, token: string): Cursor {
  const lines = token.split("\n");
  if (lines.length === 1) return { line: cursor.line, ch: cursor.ch + token.length };
  return { line: cursor.line + lines.length - 1, ch: lines[lines.length - 1].length };
}

// Provider and network errors thrown by the token stream are NOT caught here: they
// propagate to the caller (audit A36). Only a failing editor write is treated as
// "the note is gone".
export async function routeOutput(
  tokens: AsyncGenerator<string, void, unknown>,
  ctx: OutputContext,
  app: App,
  getEditor: () => Editor | null,
  options: RouteOptions = {}
): Promise<RouteResult> {
  if (ctx.outputMode === "inline") {
    return routeInline(tokens, ctx, app, getEditor, options);
  }
  return routeNewNote(tokens, ctx, app, options);
}

async function routeInline(
  tokens: AsyncGenerator<string, void, unknown>,
  ctx: OutputContext,
  app: App,
  getEditor: () => Editor | null,
  options: RouteOptions
): Promise<RouteResult> {
  // Capture the target editor and cursor ONCE (audit A35). Later tokens never
  // re-resolve the "currently active" editor.
  const editor = getEditor();
  if (!editor) {
    new Notice("ogstack: open a note first");
    await tokens.return?.(undefined);
    return "stopped";
  }

  let cursor = editor.getCursor();
  let received = 0;

  for await (const token of tokens) {
    if (options.signal?.aborted) return "stopped";
    received++;

    // Stop if the user moved to another note while the reply streams in.
    const current = app.workspace.getActiveFile();
    if (current?.path !== ctx.activeNotePath) {
      new Notice("ogstack: reply stopped — you switched to another note");
      return "stopped";
    }

    try {
      editor.replaceRange(token, cursor);
    } catch {
      new Notice("ogstack: reply stopped — the note was closed");
      return "stopped";
    }
    cursor = advance(cursor, token);
  }
  if (options.signal?.aborted) return "stopped";
  if (received === 0) new Notice("ogstack: the model returned no text");
  return "completed";
}

async function routeNewNote(
  tokens: AsyncGenerator<string, void, unknown>,
  ctx: OutputContext,
  app: App,
  options: RouteOptions
): Promise<RouteResult> {
  let editor: Editor | null = null;
  let cursor: Cursor = { line: 0, ch: 0 };
  let received = 0;

  for await (const token of tokens) {
    if (options.signal?.aborted) return "stopped";
    received++;

    // Create the note only once the first token arrives (audit A36), so a failed
    // request leaves no empty note behind.
    if (!editor) {
      const opened = await createOutputNote(ctx, app);
      if (!opened) return "stopped";
      editor = opened;
      cursor = editor.getCursor();
    }

    try {
      editor.replaceRange(token, cursor);
    } catch {
      new Notice("ogstack: reply stopped — the output note was closed");
      return "stopped";
    }
    cursor = advance(cursor, token);
  }
  if (options.signal?.aborted) return "stopped";
  if (received === 0) new Notice("ogstack: the model returned no text");
  return "completed";
}

async function createOutputNote(ctx: OutputContext, app: App): Promise<Editor | null> {
  const now = new Date();
  const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const folderPath = ctx.activeNotePath.includes("/")
    ? ctx.activeNotePath.slice(0, ctx.activeNotePath.lastIndexOf("/"))
    : "";

  const baseName = `${ctx.activeNoteBasename} — ${capitalize(ctx.skill.name)}`;
  const primaryPath = folderPath ? `${folderPath}/${baseName}.md` : `${baseName}.md`;
  const finalPath = (await app.vault.adapter.exists(primaryPath))
    ? (folderPath ? `${folderPath}/${baseName} ${timestamp}.md` : `${baseName} ${timestamp}.md`)
    : primaryPath;

  let file: { path: string };
  try {
    file = await app.vault.create(finalPath, "");
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    new Notice(`ogstack: could not create output note — ${msg}`);
    return null;
  }

  const leaf = app.workspace.getLeaf("split");
  const typedLeaf = leaf as unknown as {
    openFile(f: { path: string }): Promise<void>;
    view: { editor?: Editor };
  };
  await typedLeaf.openFile(file);

  const editor = typedLeaf.view?.editor ?? app.workspace.getActiveViewOfType(MarkdownView)?.editor;
  if (!editor) {
    new Notice("ogstack: could not open the output note editor");
    return null;
  }
  return editor;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
