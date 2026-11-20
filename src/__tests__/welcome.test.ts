import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const fakes = await import("./obsidian-fakes");
  return { ...actual, Modal: fakes.FakeModal };
});

import {
  CloudDisclosureModal,
  InstallSkillsModal,
  WelcomeModal,
  ensureCloudDisclosure,
  formatHotkey,
  getBarHotkeyLabel,
  openPluginSettings,
} from "../welcome-modal";
import { migrateSettings, GStackSettings } from "../settings";
import { FakeModal } from "./obsidian-fakes";
import { setLocale } from "../i18n";

function plugin(over: Partial<GStackSettings> = {}) {
  return {
    app: {} as never,
    settings: migrateSettings(over),
    manifest: { id: "ogstack" },
    saveSettings: vi.fn().mockResolvedValue(undefined),
    installGstackSkills: vi.fn().mockResolvedValue(undefined),
  };
}

beforeEach(() => {
  FakeModal.instances.length = 0;
});

describe("WelcomeModal (A82, A33, A48)", () => {
  it("uses accurate copy: real command names, a hotkey, the wand icon", () => {
    const p = plugin();
    const m = new WelcomeModal(p.app, p as never);
    m.open();
    const text = (m as unknown as FakeModal).contentEl.textContent ?? "";
    expect(text).toContain("ogstack: Show AI bar");
    expect(text).toContain("Settings → Hotkeys");
    expect(text).toContain("ogstack: gs:");
    expect(text).toContain("wand icon");
    expect(text).not.toContain("bar at the bottom");
    expect(text).not.toContain("✦ wand");
  });

  it("offers Settings and optional install buttons", () => {
    const p = plugin();
    const m = new WelcomeModal(p.app, p as never) as unknown as FakeModal;
    m.open();
    expect(() => m.button("Open settings")).not.toThrow();
    m.button("Install gstack skills (optional)").click();
    expect(p.installGstackSkills).toHaveBeenCalledTimes(1);
  });

  it("opens the plugin's settings tab", () => {
    const open = vi.fn();
    const openTabById = vi.fn();
    const p = plugin();
    p.app = { setting: { open, openTabById } } as never;
    const m = new WelcomeModal(p.app, p as never) as unknown as FakeModal;
    m.open();
    m.button("Open settings").click();
    expect(open).toHaveBeenCalled();
    expect(openTabById).toHaveBeenCalledWith("ogstack");
  });

  it("marks the welcome as seen however it is closed (Esc, X, button)", () => {
    const viaClose = plugin();
    const m1 = new WelcomeModal(viaClose.app, viaClose as never) as unknown as FakeModal;
    m1.open();
    expect(viaClose.settings.hasSeenWelcome).toBe(false);
    m1.close(); // what Esc / the X do
    expect(viaClose.settings.hasSeenWelcome).toBe(true);
    expect(viaClose.saveSettings).toHaveBeenCalledTimes(1);

    const viaButton = plugin();
    const m2 = new WelcomeModal(viaButton.app, viaButton as never) as unknown as FakeModal;
    m2.open();
    m2.button("Get started").click();
    expect(viaButton.settings.hasSeenWelcome).toBe(true);
  });

  it("does not install anything just by opening", () => {
    const p = plugin();
    new WelcomeModal(p.app, p as never).open();
    expect(p.installGstackSkills).not.toHaveBeenCalled();
  });
});

describe("hotkey helpers (A81, A82)", () => {
  it("falls back to the documented default without a hotkey manager", () => {
    expect(getBarHotkeyLabel({} as never, "ogstack")).toBe("Ctrl/Cmd+Shift+Space");
  });

  it("reads the user's binding from Obsidian when available", () => {
    const app = {
      hotkeyManager: {
        getHotkeys: (id: string) => (id === "ogstack:show-ai-bar" ? [{ modifiers: ["Alt"], key: "K" }] : undefined),
        getDefaultHotkeys: () => [{ modifiers: ["Mod", "Shift"], key: " " }],
      },
    };
    expect(getBarHotkeyLabel(app as never, "ogstack")).toMatch(/(Alt|Option)\+K/);
  });

  it("says so when the hotkey was removed", () => {
    const app = { hotkeyManager: { getHotkeys: () => [] } };
    expect(getBarHotkeyLabel(app as never, "ogstack")).toContain("not set");
  });

  it("formats modifiers and the space key", () => {
    expect(formatHotkey({ modifiers: ["Shift"], key: " " })).toBe("Shift+Space");
  });

  it("reports when the settings window API is missing", () => {
    expect(openPluginSettings({} as never, "ogstack")).toBe(false);
  });
});

describe("ensureCloudDisclosure (A32)", () => {
  it("needs no dialog for Ollama", async () => {
    const p = plugin({ provider: "ollama", scoutEnabled: false });
    await expect(ensureCloudDisclosure(p)).resolves.toBe(true);
    expect(FakeModal.instances).toHaveLength(0);
  });

  it("asks for CLI providers too, naming the company that receives the notes (A8)", async () => {
    const vendors: Array<["claude-cli" | "codex-cli" | "gemini-cli", string]> = [
      ["claude-cli", "Anthropic"],
      ["codex-cli", "OpenAI"],
      ["gemini-cli", "Google"],
    ];
    for (const [provider, vendor] of vendors) {
      FakeModal.instances.length = 0;
      const p = plugin({ provider, scoutEnabled: false });
      const pending = ensureCloudDisclosure(p);
      expect(FakeModal.instances).toHaveLength(1);
      const text = FakeModal.instances[0].contentEl.textContent ?? "";
      expect(text).toContain(vendor);
      expect(text).toContain("installed on your computer");
      expect(text).toContain("terms and usage limits");
      expect(text).not.toContain("using your own API key");
      FakeModal.instances[0].button("I understand, continue").click();
      await expect(pending).resolves.toBe(true);
    }
  });

  it("explains what privacy exclusions can and cannot do per CLI", async () => {
    const textFor = async (provider: "claude-cli" | "codex-cli" | "gemini-cli"): Promise<string> => {
      FakeModal.instances.length = 0;
      const pending = ensureCloudDisclosure(plugin({ provider, scoutEnabled: false }));
      const t = FakeModal.instances[0].contentEl.textContent ?? "";
      FakeModal.instances[0].button("Cancel").click();
      await pending;
      return t;
    };
    expect(await textFor("claude-cli")).toContain("Claude Code is blocked from reading them itself");
    const codex = await textFor("codex-cli");
    expect(codex).toContain("can't stop it reading any file in your vault");
    expect(codex).toContain("Codex can also read outside it");
    expect(await textFor("gemini-cli")).not.toContain("outside it");
  });

  it("asks when only the ranking provider is a CLI", async () => {
    const p = plugin({ provider: "ollama", scoutEnabled: true, scoutProvider: "gemini-cli" });
    const pending = ensureCloudDisclosure(p);
    expect(FakeModal.instances).toHaveLength(1);
    expect(FakeModal.instances[0].contentEl.textContent).toContain("Google");
    FakeModal.instances[0].button("Cancel").click();
    await pending;
  });

  it("needs no dialog once accepted", async () => {
    const p = plugin({ provider: "claude", cloudDisclosureAccepted: true });
    await expect(ensureCloudDisclosure(p)).resolves.toBe(true);
    expect(FakeModal.instances).toHaveLength(0);
  });

  it("asks once for a cloud provider and remembers an accept", async () => {
    const p = plugin({ provider: "openai" });
    const pending = ensureCloudDisclosure(p);
    expect(FakeModal.instances).toHaveLength(1);
    const modal = FakeModal.instances[0];
    expect(modal).toBeInstanceOf(CloudDisclosureModal);
    expect(modal.contentEl.textContent).toContain("OpenAI");
    expect(modal.contentEl.textContent).toContain("using your own API key");
    modal.button("I understand, continue").click();
    await expect(pending).resolves.toBe(true);
    expect(p.settings.cloudDisclosureAccepted).toBe(true);
    expect(p.saveSettings).toHaveBeenCalled();
    expect(modal.closed).toBe(true);
  });

  it("returns false and remembers nothing when the user declines", async () => {
    const p = plugin({ provider: "claude" });
    const pending = ensureCloudDisclosure(p);
    FakeModal.instances[0].button("Cancel").click();
    await expect(pending).resolves.toBe(false);
    expect(p.settings.cloudDisclosureAccepted).toBe(false);
    expect(p.saveSettings).not.toHaveBeenCalled();
  });

  it("treats closing the dialog without a choice as a decline", async () => {
    const p = plugin({ provider: "claude" });
    const pending = ensureCloudDisclosure(p);
    FakeModal.instances[0].close(); // Esc
    await expect(pending).resolves.toBe(false);
    expect(p.settings.cloudDisclosureAccepted).toBe(false);
  });

  it("shares one dialog between concurrent callers, and asks again after a decline", async () => {
    const p = plugin({ provider: "gemini" });
    const a = ensureCloudDisclosure(p);
    const b = ensureCloudDisclosure(p);
    expect(FakeModal.instances).toHaveLength(1);
    FakeModal.instances[0].button("Cancel").click();
    await expect(Promise.all([a, b])).resolves.toEqual([false, false]);

    const c = ensureCloudDisclosure(p);
    expect(FakeModal.instances).toHaveLength(2);
    FakeModal.instances[1].button("I understand, continue").click();
    await expect(c).resolves.toBe(true);
  });

  it("also asks when only the ranking provider is a cloud API", async () => {
    const p = plugin({ provider: "ollama", scoutEnabled: true, scoutProvider: "gemini" });
    const pending = ensureCloudDisclosure(p);
    expect(FakeModal.instances).toHaveLength(1);
    FakeModal.instances[0].button("Cancel").click();
    await pending;
  });
});

describe("InstallSkillsModal (A48)", () => {
  const preview = { source: "github.com/o/r @ abc1234", folder: "_agent/gstack", names: ["ship", "qa"], skippedCount: 2 };

  it("lists what will be installed and where from", () => {
    const m = new InstallSkillsModal({} as never, preview, () => undefined) as unknown as FakeModal;
    m.open();
    const text = m.contentEl.textContent ?? "";
    expect(text).toContain("abc1234");
    expect(text).toContain("_agent/gstack/");
    expect(text).toContain("ship");
    expect(text).toContain("qa");
    expect(text).toContain("2 entries were left out");
  });

  it("confirms only on Install; Cancel and close are declines, and it decides once", () => {
    const results: boolean[] = [];
    const confirm = new InstallSkillsModal({} as never, preview, (ok) => results.push(ok)) as unknown as FakeModal;
    confirm.open();
    confirm.button("Install").click();
    confirm.close();
    expect(results).toEqual([true]);

    const cancel = new InstallSkillsModal({} as never, preview, (ok) => results.push(ok)) as unknown as FakeModal;
    cancel.open();
    cancel.button("Cancel").click();
    expect(results).toEqual([true, false]);

    const esc = new InstallSkillsModal({} as never, preview, (ok) => results.push(ok)) as unknown as FakeModal;
    esc.open();
    esc.close();
    expect(results).toEqual([true, false, false]);
  });
});

describe("German text", () => {
  beforeEach(() => setLocale("de"));
  afterEach(() => setLocale("en"));

  it("shows the welcome screen in German with working buttons and the real hotkey", () => {
    const p = plugin();
    const m = new WelcomeModal(p.app, p as never) as unknown as FakeModal;
    m.open();
    const text = m.contentEl.textContent ?? "";
    expect(text).toContain("Willkommen bei ogstack");
    expect(text).toContain("Ctrl/Cmd+Shift+Space");
    expect(text).toContain("ogstack: Show AI bar");
    expect(text).not.toContain("Welcome to ogstack");
    m.button("gstack-Skills installieren (optional)").click();
    expect(p.installGstackSkills).toHaveBeenCalledTimes(1);
    m.button("Einstellungen öffnen");
    m.button("Los geht’s").click();
    expect(p.settings.hasSeenWelcome).toBe(true);
  });

  it("translates the hotkey hint and keeps product names", () => {
    const app = { hotkeyManager: { getHotkeys: () => [] } };
    expect(getBarHotkeyLabel(app as never, "ogstack")).toContain("nicht belegt");
  });

  it("translates the install confirmation, including singular and plural", () => {
    const m = new InstallSkillsModal(
      {} as never,
      { source: "garrytan/gstack @ f0cd9f8", folder: "_agent/gstack", names: ["a", "b"], skippedCount: 1 },
      () => undefined,
    ) as unknown as FakeModal;
    m.open();
    expect(m.contentEl.textContent).toContain("Lädt 2 Skill-Datei(en) von garrytan/gstack @ f0cd9f8 nach _agent/gstack/ herunter");
    expect(m.contentEl.textContent).toContain("1 Eintrag wurde ausgelassen");
    m.button("Abbrechen");
    m.button("Installieren");

    const many = new InstallSkillsModal(
      {} as never,
      { source: "x", folder: "y", names: ["a"], skippedCount: 3 },
      () => undefined,
    ) as unknown as FakeModal;
    many.open();
    expect(many.contentEl.textContent).toContain("3 Einträge wurden ausgelassen");
  });

  it("translates the cloud disclosure and still names the vendor", async () => {
    const pending = ensureCloudDisclosure(plugin({ provider: "codex-cli", scoutEnabled: false }));
    const modal = FakeModal.instances[0];
    const text = modal.contentEl.textContent ?? "";
    expect(text).toContain("Notizen werden an einen Cloud-Anbieter gesendet");
    expect(text).toContain("OpenAI");
    expect(text).toContain("Codex CLI");
    expect(text).toContain("Codex kann auch außerhalb lesen");
    modal.button("Verstanden, weiter").click();
    await expect(pending).resolves.toBe(true);

    FakeModal.instances.length = 0;
    const api = ensureCloudDisclosure(plugin({ provider: "openai" }));
    expect(FakeModal.instances[0].contentEl.textContent).toContain("mit dem eigenen API-Schlüssel an OpenAI");
    FakeModal.instances[0].button("Abbrechen").click();
    await expect(api).resolves.toBe(false);
  });
});
