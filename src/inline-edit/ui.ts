import { App, Modal, Notice } from "obsidian";
import { collapseDiff, diffStats, lineDiff } from "../chat/write-approval";
import { getProviderFor } from "../providers/provider-interface";
import { ensureCloudDisclosure } from "../welcome-modal";
import type { InlineEditUi, InlineReview, ReviewChoice } from "./run";

// Dialogs for "Rewrite selection with AI". The diff view reuses the write-approval
// helpers (lineDiff, collapseDiff, diffStats) and its CSS classes. Model text is only
// ever set with `text:` / textContent, never as HTML.
// AGENT SEE: docs/modules/inline-edit.md, docs/ui/theming.md.

const MAX_SHOWN_LINES = 400;
const FOCUS_DELAY_MS = 0;

/** Asks what to change. Resolves with the trimmed instruction, or null on Cancel / Escape. */
export class InstructionModal extends Modal {
  private decided = false;
  private input: HTMLTextAreaElement | null = null;

  constructor(app: App, private resolve: (instruction: string | null) => void) {
    super(app);
  }

  onOpen(): void {
    const el = this.contentEl;
    el.empty();
    el.addClass("gstack-write-approval");
    el.addClass("gstack-inline-edit");
    el.createEl("h2", { text: "Rewrite selection with AI" });
    el.createEl("p", {
      cls: "gstack-inline-edit-hint",
      text: "Say what to change, for example “make it shorter”. Only the selected text and a few lines around it are sent. Nothing changes until you accept.",
    });
    const input = el.createEl("textarea", { cls: "gstack-inline-edit-input" });
    input.rows = 3;
    input.placeholder = "Make it shorter";
    input.setAttribute("aria-label", "What should change?");
    this.input = input;
    input.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.submit();
      }
    });
    const buttons = el.createDiv({ cls: "gstack-write-approval-buttons" });
    const cancel = buttons.createEl("button", { text: "Cancel" });
    const go = buttons.createEl("button", { cls: "mod-cta", text: "Rewrite" });
    cancel.addEventListener("click", () => this.finish(null));
    go.addEventListener("click", () => this.submit());
    window.setTimeout(() => input.focus(), FOCUS_DELAY_MS);
  }

  private submit(): void {
    const value = this.input?.value.trim() ?? "";
    if (!value) {
      this.input?.focus();
      return;
    }
    this.finish(value);
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty?.();
  }

  private finish(value: string | null): void {
    if (this.decided) return;
    this.decided = true;
    this.resolve(value);
    this.close();
  }
}

/** Shown while the model works. Cancel (or Escape) aborts the request. */
export class ProgressModal extends Modal {
  private finished = false;

  constructor(app: App, private onCancel: () => void) {
    super(app);
  }

  onOpen(): void {
    const el = this.contentEl;
    el.empty();
    el.addClass("gstack-write-approval");
    el.createEl("h2", { text: "Rewriting…" });
    el.createEl("p", { text: "Waiting for the model. Your note is not changed." });
    const buttons = el.createDiv({ cls: "gstack-write-approval-buttons" });
    const cancel = buttons.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.cancel());
    window.setTimeout(() => cancel.focus(), FOCUS_DELAY_MS);
  }

  /** Close without cancelling: the request finished. */
  finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.close();
  }

  private cancel(): void {
    if (this.finished) return;
    this.finished = true;
    this.onCancel();
    this.close();
  }

  onClose(): void {
    if (!this.finished) {
      this.finished = true;
      this.onCancel(); // Escape / × = cancel
    }
    this.contentEl.empty?.();
  }
}

/** Builds the review dialog body; `decide` is called with the user's choice. */
export function renderInlineReview(el: HTMLElement, review: InlineReview, decide: (choice: ReviewChoice) => void): void {
  el.empty();
  el.addClass("gstack-write-approval");
  el.addClass("gstack-inline-edit");
  el.createEl("h2", { text: "Review the rewrite" });
  const meta = el.createDiv({ cls: "gstack-write-approval-meta" });
  meta.createDiv({ cls: "gstack-write-approval-action", text: `Rewrite in ${review.path}` });
  const ops = lineDiff(review.original, review.rewritten);
  const stats = diffStats(ops);
  meta.createDiv({
    cls: "gstack-write-approval-stats",
    text: `Instruction: ${review.instruction} · +${stats.added} / −${stats.removed} lines · your note changes only if you accept`,
  });
  if (review.warning) meta.createDiv({ cls: "gstack-write-approval-stats", text: review.warning });

  const diff = el.createDiv({ cls: "gstack-write-approval-diff" });
  diff.setAttribute("role", "region");
  diff.setAttribute("aria-label", "Changes to your selection");
  diff.tabIndex = 0;
  let shown = 0;
  for (const row of collapseDiff(ops)) {
    if (shown >= MAX_SHOWN_LINES) {
      diff.createDiv({ cls: "gstack-write-approval-gap", text: "… more changes not shown" });
      break;
    }
    if (row.kind === "gap") {
      diff.createDiv({ cls: "gstack-write-approval-gap", text: `… ${row.count} unchanged line${row.count === 1 ? "" : "s"}` });
      continue;
    }
    const sign = row.kind === "add" ? "+" : row.kind === "del" ? "−" : " ";
    diff.createDiv({ cls: `gstack-write-approval-line gstack-write-approval-${row.kind}`, text: `${sign} ${row.text}` });
    shown++;
  }

  const buttons = el.createDiv({ cls: "gstack-write-approval-buttons" });
  const reject = buttons.createEl("button", { cls: "gstack-inline-edit-reject", text: "Reject" });
  const retry = buttons.createEl("button", { cls: "gstack-inline-edit-retry", text: "Try again" });
  const accept = buttons.createEl("button", { cls: "gstack-inline-edit-accept mod-cta", text: "Accept" });
  reject.addEventListener("click", () => decide("reject"));
  retry.addEventListener("click", () => decide("retry"));
  accept.addEventListener("click", () => decide("accept"));
  window.setTimeout(() => reject.focus(), FOCUS_DELAY_MS);
}

export class InlineReviewModal extends Modal {
  private decided = false;

  constructor(app: App, private review: InlineReview, private resolve: (choice: ReviewChoice) => void) {
    super(app);
  }

  onOpen(): void {
    renderInlineReview(this.contentEl, this.review, (choice) => this.finish(choice));
  }

  onClose(): void {
    this.finish("reject"); // Escape / × / click outside = refuse
    this.contentEl.empty?.();
  }

  private finish(choice: ReviewChoice): void {
    if (this.decided) return;
    this.decided = true;
    this.resolve(choice);
    this.close();
  }
}

/** The note changed under the rewrite, so nothing was replaced. Offers the new text to copy. */
export class StaleEditModal extends Modal {
  constructor(app: App, private newText: string) {
    super(app);
  }

  onOpen(): void {
    const el = this.contentEl;
    el.empty();
    el.addClass("gstack-write-approval");
    el.addClass("gstack-inline-edit");
    el.createEl("h2", { text: "Nothing was replaced" });
    el.createEl("p", { text: "The selected text changed while the rewrite was open, so ogstack left your note alone. You can copy the new text and paste it where you want it." });
    const box = el.createEl("textarea", { cls: "gstack-inline-edit-input" });
    box.rows = 6;
    box.readOnly = true;
    box.value = this.newText;
    box.setAttribute("aria-label", "The rewritten text");
    const buttons = el.createDiv({ cls: "gstack-write-approval-buttons" });
    const close = buttons.createEl("button", { text: "Close" });
    const copy = buttons.createEl("button", { cls: "mod-cta", text: "Copy new text" });
    close.addEventListener("click", () => this.close());
    copy.addEventListener("click", () => {
      void this.copy();
    });
    window.setTimeout(() => copy.focus(), FOCUS_DELAY_MS);
  }

  private async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.newText);
      new Notice("ogstack: new text copied.");
    } catch {
      new Notice("ogstack: could not copy. Select the text in the box and copy it by hand.");
    }
  }

  onClose(): void {
    this.contentEl.empty?.();
  }
}

/** The real dialogs and provider for runInlineEdit. */
export const defaultInlineEditUi: InlineEditUi = {
  askInstruction: (app) => new Promise<string | null>((resolve) => new InstructionModal(app, resolve).open()),
  showProgress: (app, onCancel) => {
    const modal = new ProgressModal(app, onCancel);
    modal.open();
    return { close: () => modal.finish() };
  },
  review: (app, review) => new Promise<ReviewChoice>((resolve) => new InlineReviewModal(app, review, resolve).open()),
  showStale: (app, newText) => new StaleEditModal(app, newText).open(),
  notice: (message) => {
    new Notice(message);
  },
  ensureDisclosure: (host) => ensureCloudDisclosure(host),
  providerFor: (settings) => getProviderFor(settings, { purpose: "chat" }),
};
