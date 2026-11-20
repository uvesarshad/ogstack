import { Notice } from "obsidian";
import type { ChatAttachment } from "../chat-store";
import { checkImageFile, IMAGE_MEDIA_TYPES, MAX_IMAGES_PER_MESSAGE, mediaTypeOf, PendingImage } from "./attachments";

// The composer's image control: a file button, paste and drop, and a row of
// preview chips with remove buttons. Self-contained: the chat window mounts it
// next to its input and reads `images()` when it sends. Limits: 4 images per
// message, 5 MB each, PNG / JPEG / GIF / WebP only.
// AGENT SEE: src/chat/attachments.ts (limits, saving), docs/ui/theming.md (gstack-attach-* classes).

export interface AttachControlOptions {
  /** Element whose paste events may carry images (the message textarea). */
  pasteTarget?: HTMLElement;
  /** Element that accepts dropped image files. Defaults to the control's own root. */
  dropTarget?: HTMLElement;
  /** Where the preview chips go. Defaults to inside the control's root, after the button. */
  chipsContainer?: HTMLElement;
  /** Shows why a file was refused. Default: an Obsidian notice. */
  notify?: (message: string) => void;
  /** Called after the set of images changed. */
  onChange?: (images: PendingImage[]) => void;
}

export interface AttachControl {
  /** The control's root (holds the button and, by default, the chips). */
  readonly el: HTMLElement;
  /** The images waiting to be sent, in order. */
  images(): PendingImage[];
  count(): number;
  /** Validate and add files (picker, paste, drop). Refused files are reported through `notify`. */
  addFiles(files: ArrayLike<File>): Promise<void>;
  remove(index: number): void;
  /** Drop every image (after the message was saved). */
  clear(): void;
  /** While disabled the button is off and paste / drop are ignored. */
  setDisabled(disabled: boolean): void;
  destroy(): void;
}

function readBytes(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("The file could not be read."));
    reader.readAsArrayBuffer(file);
  });
}

function objectUrlFor(img: PendingImage): string | null {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
  try {
    return URL.createObjectURL(new Blob([img.bytes], { type: img.mediaType }));
  } catch {
    return null;
  }
}

function revoke(url: string | null): void {
  if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
}

function hasFiles(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return !!types && Array.from(types).includes("Files");
}

export function mountAttachControl(container: HTMLElement, opts: AttachControlOptions = {}): AttachControl {
  const notify = opts.notify ?? ((message: string) => new Notice(`ogstack: ${message}`));
  const items: Array<{ img: PendingImage; url: string | null }> = [];
  let reserved = 0; // files being read right now (count toward the limit)
  let disabled = false;
  let destroyed = false;

  const root = container.createDiv({ cls: "gstack-attach" });
  const button = root.createEl("button", { cls: "gstack-attach-btn", text: "+" });
  button.type = "button";
  button.setAttribute("aria-label", "Attach image");
  button.title = `Attach an image (PNG, JPEG, GIF or WebP, up to 5 MB, ${MAX_IMAGES_PER_MESSAGE} per message). You can also paste or drop one.`;

  const input = root.createEl("input", { cls: "gstack-attach-input gstack-hidden" });
  input.type = "file";
  input.accept = IMAGE_MEDIA_TYPES.join(",");
  input.multiple = true;
  input.tabIndex = -1;
  input.setAttribute("aria-label", "Choose image files");

  const chips = (opts.chipsContainer ?? root).createDiv({ cls: "gstack-attach-chips gstack-hidden" });
  chips.setAttribute("role", "list");
  chips.setAttribute("aria-label", "Attached images");

  const changed = (): void => {
    render();
    opts.onChange?.(items.map((i) => i.img));
  };

  function render(): void {
    chips.replaceChildren();
    chips.classList.toggle("gstack-hidden", items.length === 0);
    items.forEach((item, index) => {
      const chip = chips.createDiv({ cls: "gstack-attach-chip" });
      chip.setAttribute("role", "listitem");
      chip.title = item.img.name;
      if (item.url) {
        const thumb = chip.createEl("img", { cls: "gstack-attach-thumb" });
        thumb.src = item.url;
        thumb.alt = "";
      }
      chip.createSpan({ cls: "gstack-attach-name", text: item.img.name });
      const remove = chip.createEl("button", { cls: "gstack-attach-remove", text: "×" });
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${item.img.name}`);
      remove.addEventListener("click", () => removeAt(index));
    });
  }

  function removeAt(index: number): void {
    const [gone] = items.splice(index, 1);
    if (!gone) return;
    revoke(gone.url);
    changed();
  }

  async function addFiles(files: ArrayLike<File>): Promise<void> {
    if (destroyed || disabled) return;
    let added = false;
    for (const file of Array.from(files)) {
      const problem = checkImageFile(file, items.length + reserved);
      if (problem) {
        notify(problem);
        if (items.length + reserved >= MAX_IMAGES_PER_MESSAGE) break;
        continue;
      }
      const mediaType = mediaTypeOf(file);
      if (!mediaType) continue;
      reserved++;
      try {
        const bytes = await readBytes(file);
        if (destroyed) return;
        const img: PendingImage = { name: file.name || `image-${items.length + 1}`, mediaType, bytes };
        items.push({ img, url: objectUrlFor(img) });
        added = true;
      } catch {
        notify(`${file.name || "The image"} couldn't be read.`);
      } finally {
        reserved--;
      }
    }
    if (added) changed();
  }

  const onButton = (): void => {
    if (!disabled) input.click();
  };
  const onInput = (): void => {
    const files = input.files ? Array.from(input.files) : [];
    input.value = "";
    void addFiles(files);
  };
  const onPaste = (e: ClipboardEvent): void => {
    if (disabled) return;
    const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/") || mediaTypeOf(f));
    if (files.length === 0) return; // plain text paste goes through untouched
    e.preventDefault();
    void addFiles(files);
  };
  const dropTarget = opts.dropTarget ?? root;
  const onDragOver = (e: DragEvent): void => {
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    dropTarget.classList.add("gstack-attach-dragover");
  };
  const onDragLeave = (): void => {
    dropTarget.classList.remove("gstack-attach-dragover");
  };
  const onDrop = (e: DragEvent): void => {
    dropTarget.classList.remove("gstack-attach-dragover");
    if (disabled) return;
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    void addFiles(files);
  };

  button.addEventListener("click", onButton);
  input.addEventListener("change", onInput);
  opts.pasteTarget?.addEventListener("paste", onPaste);
  dropTarget.addEventListener("dragover", onDragOver);
  dropTarget.addEventListener("dragleave", onDragLeave);
  dropTarget.addEventListener("drop", onDrop);

  const control: AttachControl = {
    el: root,
    images: () => items.map((i) => i.img),
    count: () => items.length,
    addFiles,
    remove: removeAt,
    clear() {
      if (items.length === 0) return;
      for (const i of items.splice(0)) revoke(i.url);
      changed();
    },
    setDisabled(value: boolean) {
      disabled = value;
      button.disabled = value;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const i of items.splice(0)) revoke(i.url);
      button.removeEventListener("click", onButton);
      input.removeEventListener("change", onInput);
      opts.pasteTarget?.removeEventListener("paste", onPaste);
      dropTarget.removeEventListener("dragover", onDragOver);
      dropTarget.removeEventListener("dragleave", onDragLeave);
      dropTarget.removeEventListener("drop", onDrop);
      dropTarget.classList.remove("gstack-attach-dragover");
      chips.remove();
      root.remove();
    },
  };
  return control;
}

/**
 * A small read-only line under a sent user message: "Image 1 · 120 KB", one
 * entry per attachment. Returns null when there are none.
 */
export function renderSentAttachments(container: HTMLElement, attachments: ChatAttachment[] | undefined): HTMLElement | null {
  if (!attachments || attachments.length === 0) return null;
  const row = container.createDiv({ cls: "gstack-attach-sent" });
  row.setAttribute("aria-label", attachments.length === 1 ? "1 image attached" : `${attachments.length} images attached`);
  attachments.forEach((a, i) => {
    const kb = Math.max(1, Math.round(a.bytes / 1024));
    const item = row.createSpan({ cls: "gstack-attach-sent-item", text: `Image ${i + 1} · ${kb} KB` });
    item.title = a.path;
  });
  return row;
}
