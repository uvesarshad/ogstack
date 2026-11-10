import { App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { getApiKey, getModel, hasCredentials, isCliProvider, isCloudProvider } from "./credentials";
import { isSafeCliPath, isSafeModelName } from "./providers/cli";
import { getProvider, getScoutProvider } from "./providers/provider-interface";
import { describeProviderError } from "./skill-runner";
import { getBarHotkeyLabel } from "./welcome-modal";

export type ProviderId =
  | "claude"
  | "openai"
  | "gemini"
  | "ollama"
  | "grok"
  | "claude-cli"
  | "codex-cli"
  | "gemini-cli";

export interface GStackSettings {
  provider: ProviderId;
  /** @deprecated Read-only migration source. Use `apiKeys` via getApiKey() in credentials.ts. */
  apiKey: string;
  /** @deprecated Read-only migration source. Use `models` via getModel() in credentials.ts. */
  model: string;
  // Per-provider credentials and model overrides (A34). Keys are provider ids.
  apiKeys: Partial<Record<ProviderId, string>>;
  models: Partial<Record<ProviderId, string>>;
  // Folders whose notes are never sent to a provider, and a frontmatter key
  // (e.g. `private: true`) that excludes a single note (A32).
  excludeFolders: string[];
  excludeFrontmatterKey: string;
  // Agent write tools may only touch these vault folders. Empty = writes refused
  // (fail closed). "/" means the whole vault.
  allowedWriteFolders: string[];
  // Output token cap sent to providers that support one (A30).
  maxOutputTokens: number;
  hasSeenWelcome: boolean;
  // True once the bundled gstack skills were written; stops re-seeding (A33).
  gstackSkillsWritten: boolean;
  // True once the user accepted the "notes are sent to a cloud provider" notice (A32).
  cloudDisclosureAccepted: boolean;
  // Which key sends a message in the bar/sidebar input.
  sendKey: "enter" | "mod-enter";
  // Names of skills the user switched off.
  disabledSkills: string[];
  ollamaHost: string;
  maxTokens: number;
  outputMode: "inline" | "new-note";
  scoutEnabled: boolean;
  scoutModel: string;
  // Scout can run on a different provider than the main one — e.g. main = claude-cli,
  // scout = gemini API. "inherit" means reuse main provider's credentials.
  scoutProvider: ProviderId | "inherit";
  scoutApiKey: string;
  scoutCliPath: string;
  scoutOllamaHost: string;
  contextDecayDays: number;
  compactionThreshold: number;
  cliPath: string;
  // Agent skills (mode: agent in SKILL.md) can be granted write_note / append_note
  // tools. Off by default — a prompt-injected agent should not silently overwrite
  // vault files. When off, write tools return an error the agent reports back.
  allowAgentWrites: boolean;
  // Persisted floating-bar geometry (position + size). Not shown in settings UI.
  barGeometry?: { left: number; top: number; width: number; height: number; vw?: number; vh?: number };
}

export const DEFAULT_SETTINGS: GStackSettings = {
  provider: "claude",
  apiKey: "",
  model: "",
  ollamaHost: "http://localhost:11434",
  maxTokens: 6000,
  outputMode: "inline",
  scoutEnabled: true,
  // Empty = use the cheap default model of the scout provider (chosen by the providers).
  scoutModel: "",
  scoutProvider: "inherit",
  scoutApiKey: "",
  scoutCliPath: "",
  scoutOllamaHost: "http://localhost:11434",
  contextDecayDays: 14,
  compactionThreshold: 8000,
  cliPath: "",
  allowAgentWrites: false,
  apiKeys: {},
  models: {},
  excludeFolders: [],
  excludeFrontmatterKey: "private",
  allowedWriteFolders: [],
  maxOutputTokens: 8192,
  hasSeenWelcome: false,
  gstackSkillsWritten: false,
  cloudDisclosureAccepted: false,
  sendKey: "enter",
  disabledSkills: [],
};

function stringMap(v: unknown): Partial<Record<ProviderId, string>> {
  const out: Partial<Record<ProviderId, string>> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val === "string") out[k as ProviderId] = val;
    }
  }
  return out;
}

// Merge saved data over DEFAULT_SETTINGS and seed the per-provider maps from the
// legacy single apiKey/model. The legacy value only ever seeds the saved
// `provider`; it is never copied to another provider. Idempotent.
export function migrateSettings(raw: Partial<GStackSettings> | null | undefined): GStackSettings {
  const src = (raw && typeof raw === "object" ? raw : {}) as Partial<GStackSettings>;
  const merged: GStackSettings = { ...DEFAULT_SETTINGS, ...src };
  merged.apiKeys = stringMap(src.apiKeys);
  merged.models = stringMap(src.models);
  merged.excludeFolders = Array.isArray(src.excludeFolders) ? [...src.excludeFolders] : [];
  merged.allowedWriteFolders = Array.isArray(src.allowedWriteFolders) ? [...src.allowedWriteFolders] : [];
  merged.disabledSkills = Array.isArray(src.disabledSkills) ? [...src.disabledSkills] : [];

  const provider = merged.provider;
  if (merged.apiKeys[provider] === undefined && typeof merged.apiKey === "string" && merged.apiKey) {
    merged.apiKeys[provider] = merged.apiKey;
  }
  if (merged.models[provider] === undefined && typeof merged.model === "string" && merged.model) {
    merged.models[provider] = merged.model;
  }
  return merged;
}

// Scout used to default to this Gemini model for everyone, which fails on every other
// provider (audit A20). Saved copies of that old default are cleared on load.
export const LEGACY_SCOUT_MODEL = "gemini-2.0-flash-lite";

export function normalizeLegacyScout(settings: GStackSettings): GStackSettings {
  if (settings.scoutModel !== LEGACY_SCOUT_MODEL) return settings;
  const effective = settings.scoutProvider === "inherit" || !settings.scoutProvider ? settings.provider : settings.scoutProvider;
  if (effective !== "gemini" && effective !== "gemini-cli") settings.scoutModel = "";
  return settings;
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  claude: "Claude (API key)",
  openai: "OpenAI (API key)",
  gemini: "Gemini (API key)",
  grok: "Grok / xAI (API key)",
  ollama: "Ollama (local)",
  "claude-cli": "Claude Code CLI (subscription)",
  "codex-cli": "Codex CLI (subscription)",
  "gemini-cli": "Gemini CLI (subscription)",
};

const API_KEY_LINKS: Record<ProviderId, string> = {
  claude: "Get your key at anthropic.com/api",
  openai: "Get your key at platform.openai.com/api-keys",
  gemini: "Get your key at aistudio.google.com",
  grok: "Get your key at x.ai (xAI console)",
  ollama: "No API key needed for local models.",
  "claude-cli": "Uses your Claude Code CLI auth (run `claude login` in terminal first).",
  "codex-cli": "Uses your Codex CLI auth (run `codex login` in terminal first).",
  "gemini-cli": "Uses your Gemini CLI auth (run `gemini auth` in terminal first).",
};

// Local display hints only. The providers area exports DEFAULT_MODELS /
// defaultScoutModel(); switch to those once they land.
const MODEL_PLACEHOLDERS: Record<ProviderId, string> = {
  claude: "claude-sonnet-4-6",
  openai: "gpt-4o",
  gemini: "gemini-2.0-flash",
  grok: "grok-2-latest",
  ollama: "llama3.2",
  "claude-cli": "sonnet",
  "codex-cli": "gpt-5",
  "gemini-cli": "gemini-2.5-pro",
};

const SCOUT_MODEL_HINTS: Partial<Record<ProviderId, string>> = {
  claude: "claude-haiku-4-5",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.0-flash-lite",
  grok: "grok-2-latest",
  ollama: "a small local model such as llama3.2",
};

// ── Validation helpers (audit A34, A81) ───────────────────────────

type ModelFamily = "claude" | "openai" | "gemini" | "grok";

const FAMILY_LABELS: Record<ModelFamily, string> = {
  claude: "Claude",
  openai: "OpenAI",
  gemini: "Gemini",
  grok: "Grok",
};

function modelFamily(model: string): ModelFamily | null {
  const m = model.trim().toLowerCase();
  if (!m) return null;
  if (m.startsWith("claude")) return "claude";
  if (/^(gpt-|chatgpt|codex|o[1-9](-|$))/.test(m)) return "openai";
  if (m.startsWith("gemini")) return "gemini";
  if (m.startsWith("grok")) return "grok";
  return null;
}

function providerFamily(provider: ProviderId): ModelFamily | null {
  switch (provider) {
    case "claude":
    case "claude-cli":
      return "claude";
    case "openai":
    case "codex-cli":
      return "openai";
    case "gemini":
    case "gemini-cli":
      return "gemini";
    case "grok":
      return "grok";
    default:
      return null;
  }
}

// A warning when the model name obviously belongs to another vendor (for example a
// claude-… model while OpenAI is selected). Returns null when the name looks fine or
// is not recognisable.
export function modelMismatchWarning(provider: ProviderId, model: string): string | null {
  const fam = modelFamily(model);
  if (!fam) return null;
  const own = providerFamily(provider);
  if (own === fam) return null;
  const name = model.trim();
  if (own === null) {
    // Ollama: cloud vendor model names do not exist locally.
    return `“${name}” looks like a ${FAMILY_LABELS[fam]} cloud model, but ${PROVIDER_LABELS[provider]} runs local models. Pick a model you have pulled, or clear the field.`;
  }
  return `“${name}” looks like a ${FAMILY_LABELS[fam]} model, but the provider is ${PROVIDER_LABELS[provider]}. Pick one of that provider's models, or clear the field to use its default.`;
}

export interface HostCheck {
  ok: boolean;
  value: string; // normalised host to store when ok
  message?: string; // error shown when !ok
  warning?: string; // shown when ok but risky
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h);
}

export const DEFAULT_OLLAMA_HOST = "http://localhost:11434";

export function validateOllamaHost(raw: string): HostCheck {
  const v = raw.trim();
  if (!v) return { ok: true, value: DEFAULT_OLLAMA_HOST };
  if (!/^https?:\/\//i.test(v)) {
    return { ok: false, value: v, message: "Host must start with http:// or https://" };
  }
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return { ok: false, value: v, message: "That does not look like a valid URL, e.g. http://localhost:11434" };
  }
  const value = v.replace(/\/+$/, "");
  if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    return {
      ok: true,
      value,
      warning:
        "Plain http to another machine sends your notes unencrypted over the network. Use https or a network you trust.",
    };
  }
  return { ok: true, value };
}

// "Journal, Private/Diary" or one folder per line -> ["Journal", "Private/Diary"].
export function parseFolderList(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const f = part.trim().replace(/^\/+|\/+$/g, "");
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
}

export function formatFolderList(list: string[]): string {
  return list.join(", ");
}

export interface ConnectionResult {
  ok: boolean;
  level: "ok" | "warn" | "err";
  message: string;
}

const TEST_TIMEOUT_MS = 15_000;

async function pingProvider(
  makeProvider: () => ReturnType<typeof getProvider>,
  describeAs: Pick<GStackSettings, "provider" | "ollamaHost">,
  timeoutMs: number
): Promise<ConnectionResult> {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(Object.assign(new Error("timeout"), { name: "TimeoutError" }));
    }, timeoutMs);
  });
  const run = (async (): Promise<ConnectionResult> => {
    const stream = makeProvider().stream({
      systemPrompt: "Reply with only the word 'pong'.",
      userMessage: "ping",
      signal: controller.signal,
      maxOutputTokens: 16,
    });
    let sawAnything = false;
    for await (const _token of stream) {
      sawAnything = true;
      break; // the first token proves the round trip
    }
    return sawAnything
      ? { ok: true, level: "ok", message: "responded." }
      : { ok: false, level: "warn", message: "connected, but no text came back. Check the model name." };
  })();
  try {
    return await Promise.race([run, timeout]);
  } catch (err: unknown) {
    return { ok: false, level: "err", message: describeProviderError(err, describeAs, { timedOut }) };
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
    void run.catch(() => undefined);
  }
}

// Pings the main provider and, when it is on, the ranking (Scout) provider.
export async function testConnection(
  settings: GStackSettings,
  cwd: string | undefined,
  timeoutMs: number = TEST_TIMEOUT_MS
): Promise<ConnectionResult[]> {
  const results: ConnectionResult[] = [];

  if (!hasCredentials(settings)) {
    results.push({
      ok: false,
      level: "err",
      message: `no API key set for ${PROVIDER_LABELS[settings.provider]} — paste one above first.`,
    });
  } else {
    const r = await pingProvider(() => getProvider(settings, cwd), settings, timeoutMs);
    results.push({ ...r, message: `Main provider: ${r.message}` });
  }

  if (settings.scoutEnabled) {
    const inherit = settings.scoutProvider === "inherit" || !settings.scoutProvider;
    const scoutId = (inherit ? settings.provider : settings.scoutProvider) as ProviderId;
    const scoutHost = inherit ? settings.ollamaHost : settings.scoutOllamaHost || settings.ollamaHost;
    const scoutHasKey = inherit
      ? hasCredentials(settings)
      : !isCloudProvider(scoutId) || settings.scoutApiKey.trim() !== "" || getApiKey(settings, scoutId).trim() !== "";
    if (!scoutHasKey) {
      results.push({ ok: false, level: "err", message: "Note ranking: no API key set for the ranking provider." });
    } else {
      const r = await pingProvider(
        () => getScoutProvider(settings, cwd),
        { provider: scoutId, ollamaHost: scoutHost },
        timeoutMs
      );
      results.push({ ...r, message: `Note ranking: ${r.message}` });
    }
  }
  return results;
}

interface PluginWithSettings extends Plugin {
  settings: GStackSettings;
  saveSettings(): Promise<void>;
  // Debounced write (typing, sliders) and a flush for when the tab closes.
  scheduleSaveSettings?(): void;
  flushSettings?(): Promise<void>;
  // True when API keys live in Obsidian's secret storage instead of data.json.
  usesSecretStorage?(): boolean;
  installGstackSkills?(): Promise<void>;
}

export class GStackSettingTab extends PluginSettingTab {
  plugin: PluginWithSettings;

  constructor(app: App, plugin: PluginWithSettings) {
    super(app, plugin);
    this.plugin = plugin;
  }

  // Immediate write: dropdowns and toggles.
  private saveNow(): void {
    void this.plugin.saveSettings();
  }

  // Debounced write: text fields and sliders (audit A70).
  private saveSoon(): void {
    if (this.plugin.scheduleSaveSettings) this.plugin.scheduleSaveSettings();
    else void this.plugin.saveSettings();
  }

  hide(): void {
    void this.plugin.flushSettings?.();
  }

  display(): void {
    const { containerEl } = this;
    const settings = this.plugin.settings;
    containerEl.empty();

    const provider = settings.provider;

    // --- Provider ---
    new Setting(containerEl).setName("Provider").setHeading();

    new Setting(containerEl)
      .setName("AI provider")
      .setDesc("Which AI service runs your skills. Each provider keeps its own key and model.")
      .addDropdown((dd) => {
        for (const [value, label] of Object.entries(PROVIDER_LABELS)) {
          dd.addOption(value, label);
        }
        dd.setValue(provider);
        dd.onChange(async (value) => {
          settings.provider = value as ProviderId;
          await this.plugin.saveSettings();
          this.display(); // re-render so the key and model fields show this provider's values
        });
      });

    const keySetting = new Setting(containerEl).setName("API key").setDesc(API_KEY_LINKS[provider]);
    keySetting.addText((text) => {
      text.setPlaceholder("Paste your API key here").setValue(getApiKey(settings, provider));
      text.inputEl.type = "password";
      text.onChange((value) => {
        settings.apiKeys[provider] = value.trim();
        this.saveSoon();
      });
    });
    keySetting.settingEl.classList.toggle("gstack-hidden", !isCloudProvider(provider));

    const secure = this.plugin.usesSecretStorage?.() === true;
    const disclaimerEl = containerEl.createEl("p", {
      cls: "gstack-api-disclaimer",
      text: secure
        ? "Your API keys are kept in Obsidian's secret storage, not in data.json."
        : "⚠ Security notice: API keys are stored in plaintext at .obsidian/plugins/ogstack/data.json inside your vault. Obsidian Sync excludes plugin data by default, but third-party sync (Git, Dropbox, iCloud, etc.) will carry the key — exclude this file if you share the vault.",
    });
    disclaimerEl.classList.toggle("gstack-hidden", !isCloudProvider(provider));

    const modelHelp = `Leave blank for the provider default (${MODEL_PLACEHOLDERS[provider]}).`;
    const modelSetting = new Setting(containerEl).setName("Model").setDesc(modelHelp);
    modelSetting.addText((text) => {
      text.setPlaceholder(`Default (${MODEL_PLACEHOLDERS[provider]})`).setValue(getModel(settings, provider));
      text.onChange((value) => {
        const trimmed = value.trim();
        if (!isSafeModelName(trimmed)) {
          modelSetting.setDesc("Model name rejected — allowed characters: letters, digits, ._:-/");
          modelSetting.settingEl.classList.add("mod-warning");
          return;
        }
        const warning = modelMismatchWarning(provider, trimmed);
        modelSetting.setDesc(warning ?? modelHelp);
        modelSetting.settingEl.classList.toggle("mod-warning", warning !== null);
        settings.models[provider] = trimmed;
        this.saveSoon();
      });
    });
    const initialWarning = modelMismatchWarning(provider, getModel(settings, provider));
    if (initialWarning) {
      modelSetting.setDesc(initialWarning);
      modelSetting.settingEl.classList.add("mod-warning");
    }

    const ollamaHelp = "URL of your Ollama server. Streams tokens as the model generates.";
    const ollamaHostSetting = new Setting(containerEl).setName("Ollama host").setDesc(ollamaHelp);
    ollamaHostSetting.addText((text) => {
      text.setPlaceholder(DEFAULT_OLLAMA_HOST).setValue(settings.ollamaHost);
      text.onChange((value) => {
        const check = validateOllamaHost(value);
        if (!check.ok) {
          ollamaHostSetting.setDesc(`${check.message} (not saved)`);
          ollamaHostSetting.settingEl.classList.add("mod-warning");
          return;
        }
        ollamaHostSetting.setDesc(check.warning ?? ollamaHelp);
        ollamaHostSetting.settingEl.classList.toggle("mod-warning", Boolean(check.warning));
        settings.ollamaHost = check.value;
        this.saveSoon();
      });
    });
    ollamaHostSetting.settingEl.classList.toggle("gstack-hidden", provider !== "ollama");

    // Test connection: pings the main provider and, when on, the ranking model.
    const testSetting = new Setting(containerEl)
      .setName("Test connection")
      .setDesc("Send a short ping to verify your key, model and network (gives up after 15 seconds). Also checks the note-ranking model when it is on.");
    const testResult = containerEl.createEl("p", { cls: "gstack-test-connection-result" });
    testSetting.addButton((btn) => {
      btn.setButtonText("Test").onClick(async () => {
        btn.setDisabled(true);
        testResult.textContent = "Testing…";
        testResult.className = "gstack-test-connection-result";
        try {
          const adapter = this.app.vault.adapter as { getBasePath?: () => string; basePath?: string };
          const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
          const results = await testConnection(settings, cwd);
          const worst = results.some((r) => r.level === "err") ? "err" : results.some((r) => r.level === "warn") ? "warn" : "ok";
          testResult.textContent = results.map((r) => `${r.level === "ok" ? "✓" : r.level === "warn" ? "⚠" : "✕"} ${r.message}`).join("  ");
          testResult.className = `gstack-test-connection-result gstack-test-connection-${worst}`;
        } finally {
          btn.setDisabled(false);
        }
      });
    });

    const cliHelp =
      "Optional. Leave blank to use the system PATH (recommended). Override only if the CLI is installed in a non-standard location. The path must be a single line (max 1024 characters).";
    const cliPathSetting = new Setting(containerEl).setName("CLI binary path").setDesc(cliHelp);
    cliPathSetting.addText((text) => {
      text.setPlaceholder("auto-detect from PATH").setValue(settings.cliPath).onChange((value) => {
        const trimmed = value.trim();
        if (!isSafeCliPath(trimmed)) {
          cliPathSetting.setDesc("Path rejected — it must be a single line (max 1024 characters). Use PATH instead.");
          cliPathSetting.settingEl.classList.add("mod-warning");
          return;
        }
        cliPathSetting.setDesc(cliHelp);
        cliPathSetting.settingEl.classList.remove("mod-warning");
        settings.cliPath = trimmed;
        this.saveSoon();
      });
    });
    cliPathSetting.settingEl.classList.toggle("gstack-hidden", !isCliProvider(provider));

    // --- Context ---
    new Setting(containerEl).setName("Context").setHeading();

    const maxTokensSetting = new Setting(containerEl)
      .setName("Token budget")
      .setDesc(
        "How much linked-note text (in tokens) is added to each request. When the budget is used up, the lowest-ranked notes are left out. Your active note is always included in full, so a request can be larger than this."
      );
    maxTokensSetting.addSlider((slider) => {
      const valueEl = maxTokensSetting.settingEl.createEl("span", { text: String(settings.maxTokens) });
      valueEl.style.marginLeft = "8px";
      slider.setLimits(1000, 16000, 500).setValue(settings.maxTokens).onChange((value) => {
        valueEl.innerText = String(value);
        settings.maxTokens = value;
        this.saveSoon();
      });
    });

    const outTokensSetting = new Setting(containerEl)
      .setName("Max output tokens")
      .setDesc("Upper limit on the length of each reply. If a reply hits this limit you get a notice that it was cut off.");
    outTokensSetting.addSlider((slider) => {
      const valueEl = outTokensSetting.settingEl.createEl("span", { text: String(settings.maxOutputTokens) });
      valueEl.style.marginLeft = "8px";
      slider.setLimits(1024, 32768, 1024).setValue(settings.maxOutputTokens).onChange((value) => {
        valueEl.innerText = String(value);
        settings.maxOutputTokens = value;
        this.saveSoon();
      });
    });

    const decaySetting = new Setting(containerEl)
      .setName("Context decay")
      .setDesc("Notes older than this many days are ranked lower when assembling context.");
    decaySetting.addSlider((slider) => {
      const valueEl = decaySetting.settingEl.createEl("span", { text: `${settings.contextDecayDays} days` });
      valueEl.style.marginLeft = "8px";
      slider.setLimits(1, 90, 1).setValue(settings.contextDecayDays).onChange((value) => {
        valueEl.innerText = `${value} days`;
        settings.contextDecayDays = value;
        this.saveSoon();
      });
    });

    // --- Note ranking (Scout) ---
    new Setting(containerEl).setName("Smart note ranking").setHeading();

    new Setting(containerEl)
      .setName("Rank linked notes with a small model")
      .setDesc(
        "Before your question is sent, a small, fast model scores how relevant each linked note is (using a short preview of each), so off-topic notes are left out. This costs one extra small request per run; turn it off to rely on the built-in link and recency scoring only. Internally called the Context Scout."
      )
      .addToggle((toggle) => {
        toggle.setValue(settings.scoutEnabled).onChange((value) => {
          settings.scoutEnabled = value;
          this.saveNow();
        });
      });

    const effectiveScout = (settings.scoutProvider === "inherit" || !settings.scoutProvider ? provider : settings.scoutProvider) as ProviderId;
    const scoutHint = SCOUT_MODEL_HINTS[effectiveScout];
    const scoutModelHelp = `Leave blank to use a small, cheap default for the ranking provider${scoutHint ? ` (for example ${scoutHint})` : ""}. Must be a model that provider offers.`;
    const scoutModelSetting = new Setting(containerEl).setName("Ranking model").setDesc(scoutModelHelp);
    scoutModelSetting.addText((text) => {
      text.setPlaceholder("Default for the ranking provider").setValue(settings.scoutModel).onChange((value) => {
        const trimmed = value.trim();
        if (!isSafeModelName(trimmed)) {
          scoutModelSetting.setDesc("Model name rejected — allowed characters: letters, digits, ._:-/");
          scoutModelSetting.settingEl.classList.add("mod-warning");
          return;
        }
        const warning = modelMismatchWarning(effectiveScout, trimmed);
        scoutModelSetting.setDesc(warning ?? scoutModelHelp);
        scoutModelSetting.settingEl.classList.toggle("mod-warning", warning !== null);
        settings.scoutModel = trimmed;
        this.saveSoon();
      });
    });

    new Setting(containerEl)
      .setName("Ranking provider")
      .setDesc("Which provider runs the ranking. “Inherit” reuses your main provider and its key; pick another (for example a cheap Gemini key) if your main provider is a CLI.")
      .addDropdown((dd) => {
        dd.addOption("inherit", "Inherit from main provider");
        for (const [value, label] of Object.entries(PROVIDER_LABELS)) {
          dd.addOption(value, label);
        }
        dd.setValue(settings.scoutProvider);
        dd.onChange(async (value) => {
          settings.scoutProvider = value as ProviderId | "inherit";
          await this.plugin.saveSettings();
          this.display();
        });
      });

    const sp = settings.scoutProvider;
    const scoutKeySetting = new Setting(containerEl)
      .setName("Ranking API key")
      .setDesc("API key for the ranking provider (only needed when it differs from your main provider).")
      .addText((text) => {
        text.setPlaceholder("Paste ranking API key").setValue(settings.scoutApiKey);
        text.inputEl.type = "password";
        text.onChange((value) => {
          settings.scoutApiKey = value.trim();
          this.saveSoon();
        });
      });
    scoutKeySetting.settingEl.classList.toggle("gstack-hidden", sp === "inherit" || !isCloudProvider(sp));

    const scoutCliSetting = new Setting(containerEl)
      .setName("Ranking CLI path")
      .setDesc("Optional CLI binary path for ranking. Leave blank to use PATH. The path must be a single line (max 1024 characters).");
    scoutCliSetting.addText((text) => {
      text.setPlaceholder("auto-detect from PATH").setValue(settings.scoutCliPath).onChange((value) => {
        const trimmed = value.trim();
        if (!isSafeCliPath(trimmed)) {
          scoutCliSetting.settingEl.classList.add("mod-warning");
          return;
        }
        scoutCliSetting.settingEl.classList.remove("mod-warning");
        settings.scoutCliPath = trimmed;
        this.saveSoon();
      });
    });
    scoutCliSetting.settingEl.classList.toggle("gstack-hidden", sp === "inherit" || !isCliProvider(sp));

    const scoutOllamaHelp = "Ollama URL for ranking, if ranking uses Ollama.";
    const scoutOllamaSetting = new Setting(containerEl).setName("Ranking Ollama host").setDesc(scoutOllamaHelp);
    scoutOllamaSetting.addText((text) => {
      text.setPlaceholder(DEFAULT_OLLAMA_HOST).setValue(settings.scoutOllamaHost).onChange((value) => {
        const check = validateOllamaHost(value);
        if (!check.ok) {
          scoutOllamaSetting.setDesc(`${check.message} (not saved)`);
          scoutOllamaSetting.settingEl.classList.add("mod-warning");
          return;
        }
        scoutOllamaSetting.setDesc(check.warning ?? scoutOllamaHelp);
        scoutOllamaSetting.settingEl.classList.toggle("mod-warning", Boolean(check.warning));
        settings.scoutOllamaHost = check.value;
        this.saveSoon();
      });
    });
    scoutOllamaSetting.settingEl.classList.toggle("gstack-hidden", sp !== "ollama");

    // --- Privacy ---
    new Setting(containerEl).setName("Privacy").setHeading();

    new Setting(containerEl)
      .setName("Excluded folders")
      .setDesc("Notes in these folders are never sent to an AI provider. Separate folders with commas, for example: Journal, Private/Diary.")
      .addText((text) => {
        text.setPlaceholder("Journal, Private").setValue(formatFolderList(settings.excludeFolders));
        text.onChange((value) => {
          settings.excludeFolders = parseFolderList(value);
          this.saveSoon();
        });
      });

    new Setting(containerEl)
      .setName("Private-note frontmatter key")
      .setDesc("A note whose frontmatter has this key set to true (for example private: true) is never sent. Leave blank to turn this off.")
      .addText((text) => {
        text.setPlaceholder("private").setValue(settings.excludeFrontmatterKey);
        text.onChange((value) => {
          settings.excludeFrontmatterKey = value.trim();
          this.saveSoon();
        });
      });

    // --- Chat ---
    new Setting(containerEl).setName("Chat").setHeading();

    new Setting(containerEl)
      .setName("Send key")
      .setDesc("Which key sends your message. The other combination inserts a new line.")
      .addDropdown((dd) => {
        dd.addOption("enter", "Enter (Shift+Enter for new line)");
        dd.addOption("mod-enter", "Ctrl/Cmd+Enter (Enter for new line)");
        dd.setValue(settings.sendKey);
        dd.onChange((value) => {
          settings.sendKey = value === "mod-enter" ? "mod-enter" : "enter";
          this.saveNow();
        });
      });

    new Setting(containerEl)
      .setName("Open the AI bar")
      .setDesc(
        `Run the command “ogstack: Show AI bar”. Current hotkey: ${getBarHotkeyLabel(this.app, this.plugin.manifest.id)}. Change it in Settings → Hotkeys (search “Show AI bar”). This is a hint only; the shortcut is managed by Obsidian.`
      );

    new Setting(containerEl)
      .setName("Reset bar position")
      .setDesc("Move the floating AI bar back to its default place and size.")
      .addButton((btn) => {
        btn.setButtonText("Reset").onClick(async () => {
          delete settings.barGeometry;
          await this.plugin.saveSettings();
        });
      });

    // --- Output ---
    new Setting(containerEl).setName("Where replies go").setHeading();

    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "Replies appear in the chat window. Use Insert at cursor, Append or Copy on a reply to move it into a note. Only skills that set auto_insert: true in their SKILL.md write straight into the note, and those follow their own output: setting (inline at the cursor, or a new note).",
    });

    // --- Skills ---
    new Setting(containerEl).setName("Skills").setHeading();

    new Setting(containerEl)
      .setName("Install gstack skills (optional)")
      .setDesc("Downloads a pinned set of community skills from github.com/garrytan/gstack after showing you the list. Nothing is installed automatically.")
      .addButton((btn) => {
        btn.setButtonText("Install…").onClick(async () => {
          await this.plugin.installGstackSkills?.();
        });
      });

    // --- Agent safety ---
    new Setting(containerEl).setName("Agent safety").setHeading();

    new Setting(containerEl)
      .setName("Allow agent file writes")
      .setDesc(
        "When ON, agent skills (agent: true in SKILL.md) can call write_note and append_note to create or overwrite notes. When OFF (default), those tools return an error and the agent reports back without writing. Recommended OFF — a prompt-injected agent should not silently modify your vault."
      )
      .addToggle((toggle) => {
        toggle.setValue(settings.allowAgentWrites).onChange((value) => {
          settings.allowAgentWrites = value;
          this.saveNow();
        });
      });

    new Setting(containerEl)
      .setName("Folders agents may write to")
      .setDesc("Agent writes are limited to these folders (comma-separated). Leave blank and agents cannot write anywhere; use / to allow the whole vault.")
      .addText((text) => {
        text.setPlaceholder("Agent output, Drafts").setValue(formatFolderList(settings.allowedWriteFolders));
        text.onChange((value) => {
          settings.allowedWriteFolders = parseFolderList(value);
          this.saveSoon();
        });
      });
  }
}
