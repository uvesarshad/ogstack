// Test helper: small working fakes for Obsidian's Modal, PluginSettingTab and Setting.
// The shared mock's versions cannot be constructed (their mockEl helper recurses
// forever) and cannot fire onChange callbacks, so settings/welcome tests install these
// with vi.mock("obsidian", ...).
import { makeEl, ObsidianEl } from "./obsidian-dom-shim";

export class FakeText {
  inputEl = document.createElement("input");
  placeholder = "";
  changeCb: ((v: string) => unknown) | null = null;
  setValue(v: string): this { this.inputEl.value = v; return this; }
  setPlaceholder(p: string): this { this.placeholder = p; return this; }
  onChange(cb: (v: string) => unknown): this { this.changeCb = cb; return this; }
  async type(v: string): Promise<void> { this.inputEl.value = v; await this.changeCb?.(v); }
}

export class FakeDropdown {
  options: Record<string, string> = {};
  value = "";
  changeCb: ((v: string) => unknown) | null = null;
  addOption(v: string, label: string): this { this.options[v] = label; return this; }
  setValue(v: string): this { this.value = v; return this; }
  onChange(cb: (v: string) => unknown): this { this.changeCb = cb; return this; }
  async choose(v: string): Promise<void> { this.value = v; await this.changeCb?.(v); }
}

export class FakeToggle {
  value = false;
  changeCb: ((v: boolean) => unknown) | null = null;
  setValue(v: boolean): this { this.value = v; return this; }
  onChange(cb: (v: boolean) => unknown): this { this.changeCb = cb; return this; }
  async flip(v: boolean): Promise<void> { this.value = v; await this.changeCb?.(v); }
}

export class FakeSlider {
  value = 0;
  changeCb: ((v: number) => unknown) | null = null;
  setLimits(): this { return this; }
  setValue(v: number): this { this.value = v; return this; }
  onChange(cb: (v: number) => unknown): this { this.changeCb = cb; return this; }
  async drag(v: number): Promise<void> { this.value = v; await this.changeCb?.(v); }
}

export class FakeButton {
  text = "";
  disabled = false;
  clickCb: (() => unknown) | null = null;
  setButtonText(t: string): this { this.text = t; return this; }
  setCta(): this { return this; }
  setDisabled(d: boolean): this { this.disabled = d; return this; }
  onClick(cb: () => unknown): this { this.clickCb = cb; return this; }
  async click(): Promise<void> { await this.clickCb?.(); }
}

export class FakeSetting {
  static all: FakeSetting[] = [];
  static reset(): void { FakeSetting.all = []; }
  static byName(name: string): FakeSetting {
    const s = FakeSetting.all.find((x) => x.name === name);
    if (!s) throw new Error(`no setting named "${name}"; have: ${FakeSetting.all.map((x) => x.name).join(", ")}`);
    return s;
  }

  settingEl = document.createElement("div");
  name = "";
  desc = "";
  heading = false;
  text: FakeText[] = [];
  dropdowns: FakeDropdown[] = [];
  toggles: FakeToggle[] = [];
  sliders: FakeSlider[] = [];
  buttons: FakeButton[] = [];

  constructor(_container: HTMLElement) { FakeSetting.all.push(this); }
  setName(n: string): this { this.name = n; return this; }
  setDesc(d: string): this { this.desc = d; return this; }
  setHeading(): this { this.heading = true; return this; }
  addText(cb: (t: FakeText) => void): this { const t = new FakeText(); this.text.push(t); cb(t); return this; }
  addDropdown(cb: (d: FakeDropdown) => void): this { const d = new FakeDropdown(); this.dropdowns.push(d); cb(d); return this; }
  addToggle(cb: (t: FakeToggle) => void): this { const t = new FakeToggle(); this.toggles.push(t); cb(t); return this; }
  addSlider(cb: (s: FakeSlider) => void): this { const s = new FakeSlider(); this.sliders.push(s); cb(s); return this; }
  addButton(cb: (b: FakeButton) => void): this { const b = new FakeButton(); this.buttons.push(b); cb(b); return this; }
}

export class FakePluginSettingTab {
  containerEl: ObsidianEl = makeEl();
  constructor(public app: unknown, public plugin: unknown) {}
  display(): void {}
  hide(): void {}
}

export class FakeModal {
  static instances: FakeModal[] = [];
  contentEl: ObsidianEl = makeEl();
  opened = false;
  closed = false;
  constructor(public app: unknown) { FakeModal.instances.push(this); }
  button(text: string): HTMLButtonElement {
    const b = Array.from(this.contentEl.querySelectorAll("button")).find((x) => x.textContent === text);
    if (!b) throw new Error(`no button "${text}"`);
    return b;
  }
  open(): void { this.opened = true; this.onOpen(); }
  close(): void { this.closed = true; this.onClose(); }
  onOpen(): void {}
  onClose(): void {}
}
