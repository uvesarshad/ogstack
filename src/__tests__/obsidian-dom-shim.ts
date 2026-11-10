// Test helper: gives jsdom elements the Obsidian DOM helpers (createEl, createDiv,
// createSpan, addClass, empty) so modals can run onOpen against real elements.
type ElOpts = { text?: string; cls?: string | string[] };

export interface ObsidianEl extends HTMLElement {
  createEl(tag: string, opts?: ElOpts): ObsidianEl;
  createDiv(opts?: ElOpts): ObsidianEl;
  createSpan(opts?: ElOpts): ObsidianEl;
  addClass(c: string): void;
  empty(): void;
}

export function installObsidianDom(): void {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  if (proto.createEl) return;
  proto.createEl = function (this: HTMLElement, tag: string, opts: ElOpts = {}) {
    const el = document.createElement(tag);
    if (opts.text) el.textContent = opts.text;
    if (opts.cls) el.className = Array.isArray(opts.cls) ? opts.cls.join(" ") : opts.cls;
    this.appendChild(el);
    return el;
  };
  proto.createDiv = function (this: ObsidianEl, opts?: ElOpts) {
    return this.createEl("div", opts);
  };
  proto.createSpan = function (this: ObsidianEl, opts?: ElOpts) {
    return this.createEl("span", opts);
  };
  proto.addClass = function (this: HTMLElement, c: string) {
    this.classList.add(c);
  };
  proto.empty = function (this: HTMLElement) {
    this.replaceChildren();
  };
}

export function makeEl(): ObsidianEl {
  installObsidianDom();
  return document.createElement("div") as ObsidianEl;
}
