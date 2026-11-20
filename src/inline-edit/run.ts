import type { App, TFile } from "obsidian";
import { hasCredentials, isCliProvider } from "../credentials";
import { isExcluded } from "../privacy";
import { describeProviderError, isAbortError } from "../providers/errors";
import type { LLMProvider, StopInfo } from "../providers/provider-interface";
import type { GStackSettings } from "../settings";
import type { CloudDisclosurePlugin } from "../welcome-modal";
import { buildInlineEditPrompt, cleanRewrite, InlineEditor, MAX_SELECTION_CHARS, surroundingText } from "./prompt";

// "Rewrite selection with AI": the user selects text, gives an instruction, sees a
// diff and accepts or rejects it. Nothing in the note changes without Accept.
// Order of checks: selection, note, privacy, provider kind, credentials, size, then
// the instruction, the cloud notice, the request, the diff, and last a stale check
// before the one editor.replaceRange call (so Undo reverses it).
// AGENT SEE: docs/modules/inline-edit.md, docs/modules/context-engine.md (privacy gate).

export type ReviewChoice = "accept" | "reject" | "retry";

export interface InlineReview {
  path: string;
  instruction: string;
  original: string;
  rewritten: string;
  /** Shown above the diff when the reply may be incomplete. */
  warning?: string;
}

/** Everything that touches the screen, the clipboard or a provider; tests swap it. */
export interface InlineEditUi {
  /** The instruction the user typed, or null if they cancelled. */
  askInstruction(app: App): Promise<string | null>;
  /** Shows a waiting dialog; `onCancel` is called if the user cancels it. */
  showProgress(app: App, onCancel: () => void): { close(): void };
  review(app: App, review: InlineReview): Promise<ReviewChoice>;
  /** The note changed under the rewrite: tell the user and offer the new text to copy. */
  showStale(app: App, newText: string): void;
  notice(message: string): void;
  ensureDisclosure(host: CloudDisclosurePlugin): Promise<boolean>;
  providerFor(settings: GStackSettings): LLMProvider;
}

export type InlineEditOutcome =
  | "applied"
  | "rejected"
  | "cancelled"
  | "stale"
  | "refused"
  | "failed";

export const CLI_REFUSAL =
  "ogstack: rewriting a selection works with an API provider (Claude, OpenAI, Gemini, Grok or Ollama), not a command-line tool. Pick one in Settings → ogstack.";
export const EXCLUDED_REFUSAL =
  "ogstack: this note is excluded from AI (an excluded folder or the private marker), so nothing was sent.";

/** Tokens allowed for the reply: about the selection's size plus headroom, never above the user's cap. */
function outputCap(settings: GStackSettings, selectionChars: number): number {
  const userCap = settings.maxOutputTokens > 0 ? settings.maxOutputTokens : 8192;
  return Math.min(userCap, selectionChars + 1024);
}

async function requestRewrite(
  ui: InlineEditUi,
  app: App,
  settings: GStackSettings,
  prompt: { systemPrompt: string; userMessage: string },
  selectionChars: number
): Promise<{ text: string; stop?: StopInfo } | "cancelled" | { error: string }> {
  const controller = new AbortController();
  const progress = ui.showProgress(app, () => controller.abort());
  let stop: StopInfo | undefined;
  try {
    const provider = ui.providerFor(settings);
    let text = "";
    for await (const chunk of provider.stream({
      systemPrompt: prompt.systemPrompt,
      userMessage: prompt.userMessage,
      signal: controller.signal,
      maxOutputTokens: outputCap(settings, selectionChars),
      onStop: (info) => {
        stop = info;
      },
    })) {
      if (controller.signal.aborted) break;
      text += chunk;
    }
    if (controller.signal.aborted) return "cancelled";
    return { text, stop };
  } catch (err) {
    if (controller.signal.aborted || isAbortError(err)) return "cancelled";
    return { error: describeProviderError(err) };
  } finally {
    progress.close();
  }
}

export async function runInlineEdit(
  host: CloudDisclosurePlugin,
  editor: InlineEditor,
  file: TFile | null | undefined,
  ui: InlineEditUi
): Promise<InlineEditOutcome> {
  const { app, settings } = host;
  if (!editor.getSelection()) {
    ui.notice("ogstack: select some text first.");
    return "refused";
  }
  if (!file) {
    ui.notice("ogstack: open a note first.");
    return "refused";
  }
  // Privacy first: an excluded note never reaches a provider, and no dialog opens.
  if (isExcluded(app, file, settings)) {
    ui.notice(EXCLUDED_REFUSAL);
    return "refused";
  }
  const provider = settings.provider;
  if (isCliProvider(provider)) {
    ui.notice(CLI_REFUSAL);
    return "refused";
  }
  if (!hasCredentials(settings, provider)) {
    ui.notice(`ogstack: add your ${provider} API key in Settings → ogstack`);
    return "refused";
  }

  // The range and its text, fixed now. Accept replaces exactly this range, and only
  // while the note still holds exactly this text there.
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  const original = editor.getRange(from, to);
  if (original.trim() === "") {
    ui.notice("ogstack: select some text first.");
    return "refused";
  }
  if (original.length > MAX_SELECTION_CHARS) {
    ui.notice(`ogstack: that selection is too long to rewrite in one go (over ${MAX_SELECTION_CHARS.toLocaleString("en-US")} characters). Select a smaller part.`);
    return "refused";
  }
  const around = surroundingText(editor, from, to);

  const instruction = (await ui.askInstruction(app))?.trim();
  if (!instruction) return "cancelled";

  if (!(await ui.ensureDisclosure(host))) {
    ui.notice("ogstack: not sent — notes are only sent to a cloud provider after you accept the notice.");
    return "cancelled";
  }

  const prompt = buildInlineEditPrompt({ selection: original, instruction, before: around.before, after: around.after });

  for (;;) {
    const result = await requestRewrite(ui, app, settings, prompt, original.length);
    if (result === "cancelled") {
      ui.notice("ogstack: rewrite cancelled. Your note was not changed.");
      return "cancelled";
    }
    if ("error" in result) {
      ui.notice(`ogstack: the rewrite failed — ${result.error}`);
      return "failed";
    }
    const reason = result.stop?.reason;
    if (reason === "max_tokens" || reason === "error") {
      ui.notice("ogstack: the reply was cut off, so it was not used. Select less text, or raise “Max output tokens” in Settings → ogstack.");
      return "failed";
    }
    const rewritten = cleanRewrite(result.text, original);
    if (rewritten.trim() === "") {
      ui.notice("ogstack: the model returned nothing. Try again, or word the instruction differently.");
      return "failed";
    }
    if (rewritten === original) {
      ui.notice("ogstack: the model suggested no change.");
      return "rejected";
    }

    const choice = await ui.review(app, {
      path: file.path,
      instruction,
      original,
      rewritten,
      warning: reason === "unknown" ? "The reply may have been cut off. Check the end of the new text before accepting." : undefined,
    });
    if (choice === "reject") return "rejected";
    if (choice === "retry") continue;

    // Accept: the note may have changed while the request and the dialog were open.
    if (editor.getRange(from, to) !== original) {
      ui.showStale(app, rewritten);
      return "stale";
    }
    editor.replaceRange(rewritten, from, to);
    ui.notice("ogstack: selection rewritten. Press Ctrl/Cmd+Z to undo.");
    return "applied";
  }
}
