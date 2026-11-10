// Vitest setup: Obsidian exposes detached-element factories as globals
// (createEl, createDiv, createSpan, createFragment). jsdom does not, so
// source that uses them (as eslint-plugin-obsidianmd requires) needs these.
interface DomInfo {
  text?: string;
  cls?: string | string[];
  attr?: Record<string, string | number | boolean | null>;
  title?: string;
  placeholder?: string;
  value?: string;
  type?: string;
  href?: string;
}

function make(tag: string, info?: DomInfo | string, callback?: (el: HTMLElement) => void): HTMLElement {
  const o: DomInfo = typeof info === "string" ? { cls: info } : (info ?? {});
  const el = document.createElement(tag);
  if (o.text) el.textContent = o.text;
  if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
  if (o.attr) {
    for (const [k, v] of Object.entries(o.attr)) if (v !== null) el.setAttribute(k, String(v));
  }
  if (o.title) el.title = o.title;
  if (o.type) el.setAttribute("type", o.type);
  if (o.placeholder) el.setAttribute("placeholder", o.placeholder);
  if (o.href) el.setAttribute("href", o.href);
  if (o.value !== undefined) (el as HTMLInputElement).value = o.value;
  callback?.(el);
  return el;
}

const g = globalThis as unknown as Record<string, unknown>;
g.createEl = make;
g.createDiv = (info?: DomInfo | string, cb?: (el: HTMLElement) => void) => make("div", info, cb);
g.createSpan = (info?: DomInfo | string, cb?: (el: HTMLElement) => void) => make("span", info, cb);
g.createFragment = (cb?: (f: DocumentFragment) => void) => {
  const f = document.createDocumentFragment();
  cb?.(f);
  return f;
};

// Popout-window helpers: in tests there is only one window.
g.activeDocument = document;
g.activeWindow = window;

// Obsidian's cross-window safe type check (Node.instanceOf).
const nodeProto = Node.prototype as unknown as Record<string, unknown>;
if (!nodeProto.instanceOf) {
  nodeProto.instanceOf = function (this: Node, type: new () => Node) {
    return this instanceof type;
  };
}
