import { App, Modal, Platform } from "obsidian";
import { cloudVendorFor, isCliProvider, isCloudProvider } from "./credentials";
import { CLI_LABELS } from "./providers/cli/binary";
import type { CliKind } from "./providers/cli/types";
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
    if (list && list.length === 0) return "not set — assign one in Settings → Hotkeys";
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
    contentEl.createEl("h2", { text: "Welcome to ogstack" });
    contentEl.createEl("p", {
      text: "Vault-aware AI skills for Obsidian. Your linked notes become the context automatically.",
      cls: "gstack-welcome-sub",
    });

    const sections: Array<{ heading: string; items: string[] }> = [
      {
        heading: "Getting started",
        items: [
          "Open Settings → ogstack, pick a provider and paste its API key. Ollama needs no key. A CLI provider (Claude Code, Codex, Gemini) uses the program you already installed and its own sign-in: click Check there to see if it is ready.",
          `Open any note, then run the command “ogstack: Show AI bar” (hotkey: ${hotkey}; change it in Settings → Hotkeys).`,
          "Type / to pick a skill, or ask anything in free text.",
        ],
      },
      {
        heading: "Skills",
        items: [
          "Built-in skills: /research, /plan, /campaign, /outline and /review.",
          "In the command palette, skills appear as “ogstack: gs: <name>”. Type gs: to list them.",
          "Optional: install a pinned set of community gstack skills with the button below.",
        ],
      },
      {
        heading: "Chat sidebar",
        items: [
          "Click the wand icon in the left ribbon to open the chat panel.",
          "Type @ to reference a specific note and pull its content into context.",
          "Chat history is saved per note — come back anytime.",
        ],
      },
      {
        heading: "Custom skills",
        items: [
          "Drop a SKILL.md file into _agent/your-skill/ inside your vault (or use the flat form _agent/your-skill.md).",
          "It registers as a live command within 2 seconds — no restart needed.",
          "Or import skills from a GitHub repo via the command “ogstack: Import skill from GitHub”.",
        ],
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

    const settingsBtn = footer.createEl("button", { text: "Open settings", cls: "gstack-welcome-btn" });
    settingsBtn.addEventListener("click", () => {
      openPluginSettings(this.app, this.plugin.manifest.id);
    });

    const installBtn = footer.createEl("button", {
      text: "Install gstack skills (optional)",
      cls: "gstack-welcome-btn",
    });
    installBtn.addEventListener("click", () => {
      void this.plugin.installGstackSkills();
    });

    const btn = footer.createEl("button", { text: "Get started", cls: "gstack-welcome-btn mod-cta" });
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
    contentEl.createEl("h2", { text: "Install gstack skills?" });
    contentEl.createEl("p", {
      text: `This downloads ${this.preview.names.length} skill file(s) from ${this.preview.source} into ${this.preview.folder}/. Skills are prompts written by a third party: read them before you run them, and note that skills which opt in to agent tools can act on your vault.`,
    });
    if (this.preview.skippedCount > 0) {
      contentEl.createEl("p", {
        text: `${this.preview.skippedCount} entr${this.preview.skippedCount === 1 ? "y was" : "ies were"} left out (too large or over the limit).`,
      });
    }
    const ul = contentEl.createEl("ul", { cls: "gstack-welcome-list" });
    for (const n of this.preview.names) ul.createEl("li", { text: n });

    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });
    const cancel = footer.createEl("button", { text: "Cancel", cls: "gstack-welcome-btn" });
    cancel.addEventListener("click", () => this.decide(false));
    const ok = footer.createEl("button", { text: "Install", cls: "gstack-welcome-btn mod-cta" });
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
  if (kind === "claude-cli") {
    return "Notes in excluded folders are never sent by ogstack, and Claude Code is blocked from reading them itself. The per-note private marker can't be enforced inside the CLI.";
  }
  return `Notes in excluded folders are never sent by ogstack, but ${CLI_LABELS[kind]} has its own file tools: ogstack can't stop it reading any file in your vault${kind === "codex-cli" ? " (Codex can also read outside it)" : ""}.`;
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
    contentEl.createEl("h2", { text: "Your notes are sent to a cloud provider" });
    const vendor = cloudVendorFor(this.providerName) ?? this.providerName;
    if (isCliProvider(this.providerName)) {
      const label = CLI_LABELS[this.providerName as CliKind];
      contentEl.createEl("p", {
        text: `To answer, ogstack passes the text of your open note, the notes it links to, and short previews used for ranking to the ${label} installed on your computer. The CLI sends them to ${vendor}, using the account it is signed in to. This leaves your computer, and the CLI's own terms and usage limits apply.`,
      });
      contentEl.createEl("p", { text: cliPrivacyNote(this.providerName as CliKind) });
      contentEl.createEl("p", { text: "Ollama does not send notes to a cloud service." });
    } else {
      contentEl.createEl("p", {
        text: `To answer, ogstack sends the text of your open note, the notes it links to, and short previews used for ranking to ${vendor}, using your own API key. This leaves your computer.`,
      });
      contentEl.createEl("p", {
        text: "Notes in excluded folders, or marked private in their frontmatter, are never sent. Set both under Settings → ogstack → Privacy. Ollama does not use these cloud APIs.",
      });
    }
    const footer = contentEl.createDiv({ cls: "gstack-welcome-footer" });
    const cancel = footer.createEl("button", { text: "Cancel", cls: "gstack-welcome-btn" });
    cancel.addEventListener("click", () => this.decide(false));
    const ok = footer.createEl("button", { text: "I understand, continue", cls: "gstack-welcome-btn mod-cta" });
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
