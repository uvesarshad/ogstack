// The composer's image control (jsdom): file button, paste, drop, preview
// chips with remove, and the 5 MB / 4 images / PNG-JPEG-GIF-WebP limits.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountAttachControl, renderSentAttachments } from "../../chat/attachments-ui";
import { MAX_IMAGE_BYTES } from "../../chat/attachments";
import { installDom } from "./harness";

installDom();

function file(name: string, type: string, size = 4): File {
  return new File([new Uint8Array(size)], name, { type });
}

/** A File that claims `size` bytes without allocating them. */
function bigFile(name: string, type: string, size: number): File {
  const f = file(name, type, 1);
  Object.defineProperty(f, "size", { value: size });
  return f;
}

function setup() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const textarea = host.createEl("textarea");
  const notify = vi.fn();
  const onChange = vi.fn();
  const control = mountAttachControl(host, { pasteTarget: textarea, notify, onChange });
  const chips = () => Array.from(host.querySelectorAll(".gstack-attach-chip"));
  return { host, textarea, notify, onChange, control, chips };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe("mountAttachControl", () => {
  it("renders an accessible button and a hidden file input limited to the four image types", () => {
    const { host } = setup();
    const btn = host.querySelector<HTMLButtonElement>(".gstack-attach-btn")!;
    expect(btn.getAttribute("aria-label")).toBe("Attach image");
    expect(btn.type).toBe("button");
    const input = host.querySelector<HTMLInputElement>(".gstack-attach-input")!;
    expect(input.type).toBe("file");
    expect(input.accept).toBe("image/png,image/jpeg,image/gif,image/webp");
    expect(input.multiple).toBe(true);
    expect(input.classList.contains("gstack-hidden")).toBe(true);
    expect(host.querySelector(".gstack-attach-chips")!.classList.contains("gstack-hidden")).toBe(true);
  });

  it("adds valid images as chips and reads their bytes", async () => {
    const { control, chips, onChange, host } = setup();
    await control.addFiles([file("cat.png", "image/png", 3), file("dog.webp", "image/webp", 5)]);
    expect(control.count()).toBe(2);
    expect(chips().map((c) => c.querySelector(".gstack-attach-name")!.textContent)).toEqual(["cat.png", "dog.webp"]);
    expect(control.images()[0]).toMatchObject({ name: "cat.png", mediaType: "image/png" });
    expect(control.images()[0].bytes.byteLength).toBe(3);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".gstack-attach-chips")!.classList.contains("gstack-hidden")).toBe(false);
    expect(host.querySelector(".gstack-attach-chips")!.getAttribute("role")).toBe("list");
  });

  it("refuses other types and files over 5 MB with a plain message", async () => {
    const { control, notify } = setup();
    await control.addFiles([
      file("doc.pdf", "application/pdf"),
      file("pic.bmp", "image/bmp"),
      bigFile("huge.jpg", "image/jpeg", MAX_IMAGE_BYTES + 1),
      file("ok.gif", "image/gif"),
    ]);
    expect(control.images().map((i) => i.name)).toEqual(["ok.gif"]);
    expect(notify.mock.calls.map((c) => c[0])).toEqual([
      "doc.pdf isn't a PNG, JPEG, GIF or WebP image.",
      "pic.bmp isn't a PNG, JPEG, GIF or WebP image.",
      "huge.jpg is over 5 MB. Use a smaller image.",
    ]);
  });

  it("allows at most 4 images per message", async () => {
    const { control, notify } = setup();
    await control.addFiles([1, 2, 3].map((n) => file(`${n}.png`, "image/png")));
    await control.addFiles([4, 5, 6].map((n) => file(`${n}.png`, "image/png")));
    expect(control.count()).toBe(4);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith("Up to 4 images per message.");
  });

  it("removes one image with its chip button, and clear() empties the list", async () => {
    const { control, chips } = setup();
    await control.addFiles([file("a.png", "image/png"), file("b.png", "image/png"), file("c.png", "image/png")]);
    const remove = chips()[1].querySelector<HTMLButtonElement>(".gstack-attach-remove")!;
    expect(remove.getAttribute("aria-label")).toBe("Remove b.png");
    remove.click();
    expect(control.images().map((i) => i.name)).toEqual(["a.png", "c.png"]);
    expect(chips()).toHaveLength(2);
    control.clear();
    expect(control.count()).toBe(0);
    expect(chips()).toHaveLength(0);
  });

  it("takes images from a paste and leaves a text paste alone", async () => {
    const { control, textarea } = setup();
    const textPaste = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(textPaste, "clipboardData", { value: { files: [] } });
    textarea.dispatchEvent(textPaste);
    expect(textPaste.defaultPrevented).toBe(false);

    const imgPaste = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(imgPaste, "clipboardData", { value: { files: [file("shot.png", "image/png")] } });
    textarea.dispatchEvent(imgPaste);
    expect(imgPaste.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(control.count()).toBe(1));
  });

  it("takes dropped image files", async () => {
    const { control, host } = setup();
    const root = host.querySelector(".gstack-attach")!;
    const over = new Event("dragover", { cancelable: true }) as DragEvent;
    Object.defineProperty(over, "dataTransfer", { value: { types: ["Files"], files: [] } });
    root.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(root.classList.contains("gstack-attach-dragover")).toBe(true);

    const drop = new Event("drop", { cancelable: true }) as DragEvent;
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files: [file("d.jpg", "image/jpeg")] } });
    root.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(root.classList.contains("gstack-attach-dragover")).toBe(false);
    await vi.waitFor(() => expect(control.count()).toBe(1));
  });

  it("ignores paste and drop while disabled, and destroy() removes the control", async () => {
    const { control, textarea, host } = setup();
    control.setDisabled(true);
    expect(host.querySelector<HTMLButtonElement>(".gstack-attach-btn")!.disabled).toBe(true);
    const paste = new Event("paste", { cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, "clipboardData", { value: { files: [file("x.png", "image/png")] } });
    textarea.dispatchEvent(paste);
    await control.addFiles([file("y.png", "image/png")]);
    expect(control.count()).toBe(0);
    control.destroy();
    expect(host.querySelector(".gstack-attach")).toBeNull();
  });

  it("can put the chips in a separate container", async () => {
    const host = document.createElement("div");
    const above = document.createElement("div");
    const control = mountAttachControl(host, { chipsContainer: above, notify: vi.fn() });
    await control.addFiles([file("a.png", "image/png")]);
    expect(above.querySelectorAll(".gstack-attach-chip")).toHaveLength(1);
    expect(host.querySelector(".gstack-attach-chip")).toBeNull();
  });
});

describe("renderSentAttachments", () => {
  it("lists sent images by number and size, or renders nothing", () => {
    const host = document.createElement("div");
    expect(renderSentAttachments(host, undefined)).toBeNull();
    const row = renderSentAttachments(host, [
      { path: "_agent/attachments/s/1-1.png", mediaType: "image/png", bytes: 2048 },
      { path: "_agent/attachments/s/1-2.jpg", mediaType: "image/jpeg", bytes: 10 },
    ])!;
    expect(Array.from(row.querySelectorAll(".gstack-attach-sent-item")).map((e) => e.textContent)).toEqual([
      "Image 1 · 2 KB",
      "Image 2 · 1 KB",
    ]);
    expect(row.getAttribute("aria-label")).toBe("2 images attached");
  });
});
