import type { Editor, MarkdownFileInfo, MarkdownView, Plugin } from "obsidian";
import type { CloudDisclosurePlugin } from "../welcome-modal";
import { runInlineEdit } from "./run";
import { defaultInlineEditUi } from "./ui";

// Registers "Rewrite selection with AI…" as an editor command (only offered while text
// is selected) and as an item in the editor context menu.
// AGENT SEE: docs/modules/inline-edit.md.

export const INLINE_EDIT_COMMAND_ID = "rewrite-selection";
export const INLINE_EDIT_TITLE = "Rewrite selection with AI…";

type InlineEditHost = Plugin & CloudDisclosurePlugin;

export function registerInlineEdit(plugin: InlineEditHost): void {
  const start = (editor: Editor, info: MarkdownView | MarkdownFileInfo | null | undefined): void => {
    void runInlineEdit(plugin, editor, info?.file ?? null, defaultInlineEditUi);
  };

  plugin.addCommand({
    id: INLINE_EDIT_COMMAND_ID,
    name: INLINE_EDIT_TITLE,
    editorCheckCallback: (checking, editor, ctx) => {
      if (!editor.getSelection()) return false;
      if (!checking) start(editor, ctx);
      return true;
    },
  });

  plugin.registerEvent(
    plugin.app.workspace.on("editor-menu", (menu, editor, info) => {
      if (!editor.getSelection()) return;
      menu.addItem((item) => {
        item.setTitle(INLINE_EDIT_TITLE).setIcon("wand-2").onClick(() => start(editor, info));
      });
    })
  );
}
