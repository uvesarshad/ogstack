import { App, MarkdownView, TFile } from "obsidian";
import type { Editor } from "obsidian";

// Insert / Append a reply into the chat's note without taking the user away
// from what they are reading (audit A78):
//   1. the note is open in some leaf → edit that leaf's editor in place (the
//      editor's own undo works; focus and the active leaf do not change);
//   2. otherwise → write through the vault API; the result carries an undo
//      that restores the previous text if nothing else changed it since.
// Scratch chats (no note) use the active editor, else the clipboard.

export type WriteMode = "cursor" | "end";

export interface NoteWriteResult {
  ok: boolean;
  /** Where it went: "editor" (open leaf), "vault" (background write), "clipboard", or "none". */
  via: "editor" | "vault" | "clipboard" | "none";
  path?: string;
  /** Cursor mode on a note that isn't open has no cursor: the text went to the end. */
  appendedInstead?: boolean;
  message: string;
  undo?: () => Promise<boolean>;
}

function noteName(path: string): string {
  return path.split("/").pop()?.replace(/\.md$/, "") ?? path;
}

/** The editor of a leaf showing `path`, active one first; never opens or focuses anything. */
export function findOpenEditor(app: App, path: string): Editor | null {
  const active = app.workspace.getActiveViewOfType(MarkdownView);
  if (active && active.file?.path === path) return active.editor;
  const leaves = (app.workspace.getLeavesOfType?.("markdown") ?? []) as Array<{ view?: unknown }>;
  for (const leaf of leaves) {
    const view = leaf.view as MarkdownView | undefined;
    if (view && view.file?.path === path && view.editor) return view.editor;
  }
  return null;
}

export function joinForAppend(existing: string, content: string): string {
  if (existing === "") return content;
  const sep = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  return existing + sep + content;
}

function editorWrite(editor: Editor, content: string, mode: WriteMode): void {
  if (mode === "cursor") {
    editor.replaceRange(content, editor.getCursor());
    return;
  }
  const ed = editor as Editor & { lastLine?: () => number };
  const lastLine = typeof ed.lastLine === "function" ? ed.lastLine() : Math.max(0, editor.lineCount() - 1);
  const lastLen = editor.getLine(lastLine).length;
  editor.replaceRange((lastLen > 0 ? "\n\n" : "") + content, { line: lastLine, ch: lastLen });
}

async function copyToClipboard(content: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(content);
    return true;
  } catch {
    return false;
  }
}

export async function writeReplyToNote(app: App, targetPath: string | null, content: string, mode: WriteMode): Promise<NoteWriteResult> {
  if (targetPath) {
    const file = app.vault.getAbstractFileByPath(targetPath);
    if (file instanceof TFile) {
      const editor = findOpenEditor(app, targetPath);
      const name = noteName(targetPath);
      if (editor) {
        editorWrite(editor, content, mode);
        return {
          ok: true,
          via: "editor",
          path: targetPath,
          message: `${mode === "cursor" ? "Inserted into" : "Appended to"} ${name}. Undo with Ctrl/Cmd+Z in that note.`,
        };
      }
      try {
        const before = await app.vault.read(file);
        const after = joinForAppend(before, content);
        await app.vault.modify(file, after);
        return {
          ok: true,
          via: "vault",
          path: targetPath,
          appendedInstead: mode === "cursor",
          message:
            mode === "cursor"
              ? `${name} isn't open, so the reply was added at the end.`
              : `Appended to ${name}.`,
          undo: async () => {
            const f = app.vault.getAbstractFileByPath(targetPath);
            if (!(f instanceof TFile)) return false;
            const now = await app.vault.read(f);
            if (now !== after) return false; // changed since: never clobber
            await app.vault.modify(f, before);
            return true;
          },
        };
      } catch (err) {
        return { ok: false, via: "none", path: targetPath, message: `Couldn't write to ${name}: ${(err as Error)?.message ?? "unknown error"}` };
      }
    }
  }
  // Scratch chat, or the note is gone: active editor, then clipboard.
  const active = app.workspace.getActiveViewOfType(MarkdownView);
  if (active?.editor) {
    editorWrite(active.editor, content, mode);
    const where = active.file ? noteName(active.file.path) : "the open note";
    return { ok: true, via: "editor", path: active.file?.path, message: `${mode === "cursor" ? "Inserted into" : "Appended to"} ${where}. Undo with Ctrl/Cmd+Z.` };
  }
  const copied = await copyToClipboard(content);
  return copied
    ? { ok: true, via: "clipboard", message: "No note to write to — the reply was copied to the clipboard." }
    : { ok: false, via: "none", message: "No note to write to, and the clipboard is unavailable." };
}
