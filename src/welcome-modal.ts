import { App, Modal, Platform } from "obsidian";
import { cloudVendorFor, isCliProvider, isCloudProvider } from "./credentials";
import { CLI_LABELS } from "./providers/cli/binary";
import type { CliKind } from "./providers/cli/types";
import { t } from "./i18n";
import type GStackPlugin from "./main";
import type { GStackSettings } from "./settings";

const DEFAULT_HOTKEY_LABEL = "Ctrl/Cmd+Shift+Space";
const SHOW_BAR_COMMAND = "show-ai-bar";

interface HotkeyLike {
  modifiers?: string[];
  key?: string;
}

function isMac(): boolean {
  return Platform.isMacOS || Platform.isIosApp;
}

export function formatHotkey(h: HotkeyLike): string {
  const mac = isMac();
  const names: Record<string, string> = mac
    ? { Mod: "Cmd", Ctrl: "Ctrl", Meta: "Cmd", Shift: "Shift", Alt: "Option" }
    : { Mod: "Ctrl", Ctrl: "Ctrl", Meta: "Win", Shift: "Shift", Alt: "Alt" };
  const mods = (h.modifiers ?? []).map((m) => names[m] ?? m);
  const key = h.key === " " ? "Space" : h.key ?? "";
  return [...mods, key].filter(Boolean).join("+");
}

// The hotkey currently bound to "Show AI bar", read from Obsidian when it exposes the
// hotkey manager, otherwise the documented default. Read-only hint, never a binding.
export function getBarHotkeyLabel(app: App, pluginId: string): string {
  try {
    const mgr = (app as unknown as {
      hotkeyManager?: {
        getHotkeys?: (id: string) => HotkeyLike[] | undefined;
        getDefaultHotkeys?: (id: string) => HotkeyLike[] | undefined;
      };
    }).hotkeyManager;
    const id = `${pluginId}:${SHOW_BAR_COMMAND}`;
    const list = mgr?.getHotkeys?.(id) ?? mgr?.getDefaultHotkeys?.(id);
    if (list && list.length > 0) return list.map(formatHotkey).join(" or ");
    if (list && list.length === 0) return t("welcome.hotkeyNotSet");
  } catch {
    // fall through to the default label
  }
  return DEFAULT_HOTKEY_LABEL;
}

// Open Obsidian's settings window on this plugin's tab (feature-detected: the API is not typed).
export function openPluginSettings(app: App, pluginId: string): boolean {
  const setting = (app as unknown as {
    setting?: { open?: () => void; openTabById?: (id: string) => void };
  }).setting;
  if (!setting?.open || !setting.openTabById) return false;
  setting.open();
  setting.openTabById(pluginId);
  return true;
}

// ── Welcome modal ─────────────────────────────────────────────────

export class WelcomeModal extends Modal {
  constructor(app: App, private plugin: GStackPlugin) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("gstack-welcome");
    const hotkey = getBarHotkeyLabel(this.app, this.plugin.manifest.id);

    contentEl.createDiv({ text: "✦", cls: "gstack-welcome-icon" });
    contentEl.createEl("h2", { text: t("welcome.title") });
    contentEl.createEl("p", {
      text: t("welcome.subtitle"),
      cls: "gstack-welcome-sub",
    });

    const sections: Array<{ heading: string; items: string[] }> = [
      {
        heading: t("welcome.gettingStarted.heading"),
        items: [
          t("welcome.gettingStarted.provider"),
          t("welcome.gettingStarted.bar", { hotkey }),
          t("welcome.gettingStarted.skill"),
        ],
      },
      {
        heading: t("welcome.skills.heading"),
        items: [t("welcome.skills.builtin"), t("welcome.skills.palette"), t("welcome.skills.install")],
      },
      {
        heading: t("welcome.sidebar.heading"),
        items: [t("welcome.sidebar.open"), t("welcome.sidebar.mention"), t("welcome.sidebar.history")],
      },
      {
        heading: t("welcome.custom.heading"),
        items: [t("welcome.custom.drop"), t("welcome.custom.live"), t("welcome.custom.import")],
      },
    ];

    for (const { heading, items } of sections) {
      contentEl.createEl("h4", { text: heading, cls: "gstack-welcome-heading" });
      const ul = contentEl.createEl("ul", { cls: "gstack-welcome-list" });
      for (const item of items) {
        ul.createEl("li", { text: item });
      }
    }

    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });

    const settingsBtn = footer.createEl("button", { text: t("common.openSettings"), cls: "gstack-welcome-btn" });
    settingsBtn.addEventListener("click", () => {
      openPluginSettings(this.app, this.plugin.manifest.id);
    });

    const installBtn = footer.createEl("button", {
      text: t("welcome.installSkills"),
      cls: "gstack-welcome-btn",
    });
    installBtn.addEventListener("click", () => {
      void this.plugin.installGstackSkills();
    });

    const btn = footer.createEl("button", { text: t("welcome.getStarted"), cls: "gstack-welcome-btn mod-cta" });
    btn.addEventListener("click", () => this.close());
  }

  // Every way of leaving the modal (button, Esc, X, click outside) counts as "seen" (audit A33).
  onClose(): void {
    this.contentEl.empty();
    this.plugin.settings.hasSeenWelcome = true;
    void this.plugin.saveSettings();
  }
}

// ── Install gstack skills confirmation (audit A48) ────────────────

export interface InstallPreview {
  source: string; // e.g. "garrytan/gstack @ f0cd9f8"
  folder: string; // where files will be written
  names: string[]; // what will be installed
  skippedCount: number; // entries left out (too large, over the cap, ...)
}

export class InstallSkillsModal extends Modal {
  private decided = false;

  constructor(app: App, private preview: InstallPreview, private onDecision: (confirmed: boolean) => void) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("gstack-welcome");
    contentEl.createEl("h2", { text: t("install.title") });
    contentEl.createEl("p", {
      text: t("install.body", { count: this.preview.names.length, source: this.preview.source, folder: this.preview.folder }),
    });
    if (this.preview.skippedCount > 0) {
      contentEl.createEl("p", {
        text: t(this.preview.skippedCount === 1 ? "install.skipped.one" : "install.skipped.other", {
          count: this.preview.skippedCount,
        }),
      });
    }
    const ul = contentEl.createEl("ul", { cls: "gstack-welcome-list" });
    for (const n of this.preview.names) ul.createEl("li", { text: n });

    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });
    const cancel = footer.createEl("button", { text: t("common.cancel"), cls: "gstack-welcome-btn" });
    cancel.addEventListener("click", () => this.decide(false));
    const ok = footer.createEl("button", { text: t("install.confirm"), cls: "gstack-welcome-btn mod-cta" });
    ok.addEventListener("click", () => this.decide(true));
  }

  private decide(confirmed: boolean): void {
    if (this.decided) return;
    this.decided = true;
    this.onDecision(confirmed);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.decided) {
      this.decided = true;
      this.onDecision(false);
    }
  }
}

// ── Cloud disclosure (audit A32, A8) ──────────────────────────────

// What ogstack can and cannot keep out of a CLI's reach (see docs/api/cli-providers.md).
export function cliPrivacyNote(kind: CliKind): string {
  if (kind === "claude-cli") return t("disclosure.cli.privacyClaude");
  return t(kind === "codex-cli" ? "disclosure.cli.privacyCodex" : "disclosure.cli.privacyOther", { label: CLI_LABELS[kind] });
}

export interface CloudDisclosurePlugin {
  app: App;
  settings: GStackSettings;
  saveSettings(): Promise<void>;
}

export class CloudDisclosureModal extends Modal {
  private decided = false;

  constructor(app: App, private providerName: string, private onDecision: (accepted: boolean) => void) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("gstack-welcome");
    contentEl.createEl("h2", { text: t("disclosure.title") });
    const vendor = cloudVendorFor(this.providerName) ?? this.providerName;
    if (isCliProvider(this.providerName)) {
      const label = CLI_LABELS[this.providerName as CliKind];
      contentEl.createEl("p", {
        text: t("disclosure.cli.body", { label, vendor }),
      });
      contentEl.createEl("p", { text: cliPrivacyNote(this.providerName as CliKind) });
      contentEl.createEl("p", { text: t("disclosure.cli.ollama") });
    } else {
      contentEl.createEl("p", {
        text: t("disclosure.api.body", { vendor }),
      });
      contentEl.createEl("p", {
        text: t("disclosure.api.privacy"),
      });
    }
    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });
    const cancel = footer.createEl("button", { text: t("common.cancel"), cls: "gstack-welcome-btn" });
    cancel.addEventListener("click", () => this.decide(false));
    const ok = footer.createEl("button", { text: t("disclosure.continue"), cls: "gstack-welcome-btn mod-cta" });
    ok.addEventListener("click", () => this.decide(true));
  }

  private decide(accepted: boolean): void {
    if (this.decided) return;
    this.decided = true;
    this.onDecision(accepted);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.decided) {
      this.decided = true;
      this.onDecision(false);
    }
  }
}

// The provider whose vendor will receive notes: the main provider, else an
// explicit ranking provider, when it is a cloud API or a CLI (A8). Null for Ollama.
function sendsToCloud(settings: GStackSettings): string | null {
  if (isCloudProvider(settings.provider) || isCliProvider(settings.provider)) return settings.provider;
  if (
    settings.scoutEnabled &&
    settings.scoutProvider !== "inherit" &&
    (isCloudProvider(settings.scoutProvider) || isCliProvider(settings.scoutProvider))
  ) {
    return settings.scoutProvider;
  }
  return null;
}

let pendingDisclosure: Promise<boolean> | null = null;

// Shows the one-time notice before notes are sent to a cloud provider. Resolves true
// when no notice is needed or the user accepted it (remembered in settings), false
// when the user declined. Concurrent callers share one dialog.
export function ensureCloudDisclosure(plugin: CloudDisclosurePlugin): Promise<boolean> {
  const provider = sendsToCloud(plugin.settings);
  if (!provider || plugin.settings.cloudDisclosureAccepted) return Promise.resolve(true);
  if (pendingDisclosure) return pendingDisclosure;

  pendingDisclosure = new Promise<boolean>((resolve) => {
    new CloudDisclosureModal(plugin.app, provider, (accepted) => {
      if (accepted) {
        plugin.settings.cloudDisclosureAccepted = true;
        void plugin.saveSettings();
      }
      pendingDisclosure = null;
      resolve(accepted);
    }).open();
  });
  return pendingDisclosure;
}
