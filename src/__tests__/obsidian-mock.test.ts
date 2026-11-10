// The shared obsidian mock (src/__mocks__/obsidian.ts) must be constructible: Modal, Setting and
// PluginSettingTab used to recurse forever through mockEl(), which forced several test files to
// write their own fakes.
import { describe, it, expect } from "vitest";
import { App, Modal, Plugin, PluginSettingTab, Setting } from "obsidian";

describe("shared obsidian mock", () => {
  it("constructs Modal with working element stubs, however deep they are used", () => {
    const m = new Modal(new App());
    const child = m.contentEl.createDiv();
    expect(child.createEl("span").createDiv()).toBeTruthy();
    expect(() => m.open()).not.toThrow();
  });

  it("constructs PluginSettingTab and Setting and chains builder calls", () => {
    const plugin = new Plugin();
    const tab = new PluginSettingTab(plugin.app, plugin);
    expect(tab.containerEl.createDiv()).toBeTruthy();
    const s = new Setting(tab.containerEl).setName("n").setDesc("d");
    expect(s).toBeInstanceOf(Setting);
    expect(() => s.addText((t) => t.setValue("x"))).not.toThrow();
    expect(() => s.addToggle((t) => t.setValue(true))).not.toThrow();
  });

  it("returns a fresh element each time (not one shared object)", () => {
    const m = new Modal(new App());
    expect(m.contentEl.createDiv()).not.toBe(m.contentEl.createDiv());
  });
});
