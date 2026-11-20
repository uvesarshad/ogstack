import { App, Plugin, PluginSettingTab, Setting, type ButtonComponent } from "obsidian";
import { getApiKey, getCliPath, getModel, hasCredentials, isCliProvider, isCloudProvider } from "./credentials";
import { CLI_LABELS, findCliBinary, isPathForOtherCli, isSafeCliPath, isSafeModelName, probeLoginShellPath } from "./providers/cli";
import type { CliBilling, CliKind } from "./providers/cli";
import { clearCliStatusCache, describeCliStatus, getCliStatusCached, type CliStatus } from "./providers/cli/status";
import { DEFAULT_MODELS, defaultScoutModel, modelSuggestions } from "./providers/models";
import { listOllamaModels } from "./providers/ollama";
import { isDesktop } from "./providers/platform";
import { estimatePrompt, describeScoutChoice, providerOrigin } from "./providers/health";
import { getTransportMode, resetTransportCache } from "./providers/transport";
import { resolveScoutTarget } from "./providers/scout-target";
import { getProvider, getProviderFor, getScoutProvider } from "./providers/provider-interface";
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
  /** Legacy single-provider key: a read-only migration source. Use `apiKeys` via getApiKey() in credentials.ts. */
  apiKey: string;
  /** Legacy single-provider model: a read-only migration source. Use `models` via getModel() in credentials.ts. */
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
  // Agent runs stop once input + output tokens across all rounds pass this. 0 = no limit.
  agentMaxRunTokens: number;
  hasSeenWelcome: boolean;
  // True once the bundled gstack skills were written; stops re-seeding (A33).
  gstackSkillsWritten: boolean;
  // True once the user accepted the "notes are sent to a cloud provider" notice (A32).
  cloudDisclosureAccepted: boolean;
  // Which key sends a message in the bar/sidebar input.
  sendKey: "enter" | "mod-enter";
  // When true, a finished chat reply is inserted into the bound note automatically
  // (off by default; the Insert/Append buttons remain). Wave-4 contract.
  autoInsertReplies: boolean;
  // Names of skills the user switched off.
  disabledSkills: string[];
  // When true (and Obsidian offers secret storage) API keys live there and data.json
  // holds blanks for them. Off by default: keys stay in data.json.
  keysInSecretStorage: boolean;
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
  /** Legacy single CLI binary path: a read-only migration source. Use `cliPaths` via getCliPath() in credentials.ts. */
  cliPath: string;
  // Binary path per CLI ("" or missing = look it up on PATH). Seeded once from
  // the legacy `cliPath` by migrateSettings.
  cliPaths: Partial<Record<CliKind, string>>;
  // Let CLI agent runs edit notes themselves (in the allowed write folders only).
  // Off by default; it needs an agent skill, Allowed write folders, and this switch.
  cliDirectEdits: boolean;
  // Run CLIs on their own login only: API keys in the environment
  // are not passed to them. On by default; an absent value migrates to on.
  cliLoginOnly: boolean;
  // Extra environment per CLI, as KEY=VALUE lines (parseCliEnv in credentials.ts).
  cliEnv: Partial<Record<CliKind, string>>;
  // How each CLI was last seen to be paid for (subscription, API key, ...), for the status line.
  cliLastBilling: Partial<Record<CliKind, CliBilling>>;
  // The model each CLI last reported using (system/init or the reply), offered as a model suggestion.
  cliLastModel: Partial<Record<CliKind, string>>;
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
  cliPaths: {},
  cliDirectEdits: false,
  cliLoginOnly: true,
  cliEnv: {},
  cliLastBilling: {},
  cliLastModel: {},
  allowAgentWrites: false,
  apiKeys: {},
  models: {},
  excludeFolders: [],
  excludeFrontmatterKey: "private",
  allowedWriteFolders: [],
  maxOutputTokens: 8192,
  agentMaxRunTokens: 0,
  hasSeenWelcome: false,
  gstackSkillsWritten: false,
  cloudDisclosureAccepted: false,
  sendKey: "enter",
  autoInsertReplies: false,
  disabledSkills: [],
  keysInSecretStorage: false,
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

const CLI_KINDS: readonly CliKind[] = ["claude-cli", "codex-cli", "gemini-cli"];
const CLI_BILLINGS: readonly CliBilling[] = ["subscription", "api-key", "helper", "cloud", "none", "unknown"];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

// String entries of a saved map, keeping only CLI kinds as keys.
function cliStringMap(v: unknown): Partial<Record<CliKind, string>> {
  const out: Partial<Record<CliKind, string>> = {};
  if (!isPlainObject(v)) return out;
  for (const kind of CLI_KINDS) {
    const val = v[kind];
    if (typeof val === "string") out[kind] = val;
  }
  return out;
}

function cliBillingMap(v: unknown): Partial<Record<CliKind, CliBilling>> {
  const out: Partial<Record<CliKind, CliBilling>> = {};
  if (!isPlainObject(v)) return out;
  for (const kind of CLI_KINDS) {
    const val = v[kind];
    if (typeof val === "string" && (CLI_BILLINGS as readonly string[]).includes(val)) out[kind] = val as CliBilling;
  }
  return out;
}

// Which CLI a binary path points at, from its file name (claude, codex, gemini,
// optionally with .exe/.cmd/.bat). Null when the name is something else.
export function cliKindFromPath(path: string): CliKind | null {
  const base = path.trim().split(/[\\/]/).pop() ?? "";
  const name = base.toLowerCase().replace(/\.(exe|cmd|bat)$/, "");
  for (const kind of CLI_KINDS) {
    if (name === kind.replace(/-cli$/, "")) return kind;
  }
  return null;
}

// Merge saved data over DEFAULT_SETTINGS and seed the per-provider maps from the
// legacy single apiKey/model. The legacy value only ever seeds the saved
// `provider`; it is never copied to another provider. Idempotent.
export function migrateSettings(raw: Partial<GStackSettings> | null | undefined): GStackSettings {
  const src = (raw && typeof raw === "object" ? raw : {});
  const merged: GStackSettings = { ...DEFAULT_SETTINGS, ...src };
  merged.apiKeys = stringMap(src.apiKeys);
  merged.models = stringMap(src.models);
  merged.excludeFolders = Array.isArray(src.excludeFolders) ? [...src.excludeFolders] : [];
  merged.allowedWriteFolders = Array.isArray(src.allowedWriteFolders) ? [...src.allowedWriteFolders] : [];
  merged.disabledSkills = Array.isArray(src.disabledSkills) ? [...src.disabledSkills] : [];

  merged.keysInSecretStorage = src.keysInSecretStorage === true;

  merged.cliPaths = cliStringMap(src.cliPaths);
  merged.cliEnv = cliStringMap(src.cliEnv);
  merged.cliLastBilling = cliBillingMap(src.cliLastBilling);
  merged.cliLastModel = cliStringMap(src.cliLastModel);
  for (const kind of CLI_KINDS) {
    const m = merged.cliLastModel[kind];
    if (m !== undefined && !/^[a-zA-Z0-9._:\-/]{1,80}$/.test(m)) delete merged.cliLastModel[kind];
  }
  merged.cliDirectEdits = src.cliDirectEdits === true;
  merged.cliLoginOnly = src.cliLoginOnly !== false;
  // Seed per-CLI paths once from the legacy single cliPath: the saved provider
  // when it is a CLI, else the CLI the file name names, else Claude Code.
  const legacyPath = typeof src.cliPath === "string" ? src.cliPath.trim() : "";
  if (!isPlainObject(src.cliPaths) && legacyPath) {
    const saved = merged.provider as string;
    const kind = (CLI_KINDS as readonly string[]).includes(saved)
      ? (saved as CliKind)
      : cliKindFromPath(legacyPath) ?? "claude-cli";
    merged.cliPaths[kind] = legacyPath;
  }

  const cap = Number(merged.agentMaxRunTokens);
  merged.agentMaxRunTokens = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 0;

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
  "claude-cli": "Claude Code CLI",
  "codex-cli": "Codex CLI",
  "gemini-cli": "Gemini CLI",
};

const API_KEY_LINKS: Record<ProviderId, string> = {
  claude: "Get your key at anthropic.com/api",
  openai: "Get your key at platform.openai.com/api-keys",
  gemini: "Get your key at aistudio.google.com",
  grok: "Get your key at x.ai (xAI console)",
  ollama: "No API key needed for local models.",
  "claude-cli": "Uses your installed Claude Code CLI and the account it is signed in to (run `claude auth login` in a terminal first). The CLI's own terms and usage limits apply.",
  "codex-cli": "Uses your installed Codex CLI and the account it is signed in to (run `codex login` in a terminal first). The CLI's own terms and usage limits apply.",
  "gemini-cli": "Uses your installed Gemini CLI and the account it is signed in to (run `gemini` once in a terminal and sign in). The CLI's own terms and usage limits apply.",
};

// Display hint for the model field. API providers use the shared defaults (so a
// retired default is fixed in one place, A68). The CLI providers pick their own
// model: only Claude Code has a stable alias to show; the others show "CLI default" (A22).
function modelPlaceholder(provider: ProviderId): string {
  return DEFAULT_MODELS[provider] || (provider === "claude-cli" ? "sonnet" : "");
}

function scoutModelHint(provider: ProviderId): string {
  if (provider === "ollama") return "a small local model such as llama3.2";
  return defaultScoutModel(provider);
}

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
// A CLI cold start (plugins, hooks, login check) can take far longer than an API round trip.
export const CLI_TEST_TIMEOUT_MS = 60_000;

// `capOutput: false` asks for no output limit: a CLI may reject a tiny cap (A17).
async function pingProvider(
  makeProvider: () => ReturnType<typeof getProvider>,
  describeAs: Pick<GStackSettings, "provider" | "ollamaHost">,
  timeoutMs: number,
  capOutput = true
): Promise<ConnectionResult> {
  const controller = new AbortController();
  let timedOut = false;
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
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
      ...(capOutput ? { maxOutputTokens: 16 } : {}),
    });
    let sawAnything = false;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- we only need the first token to arrive; break closes the stream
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
    if (timer) window.clearTimeout(timer);
    controller.abort();
    void run.catch(() => undefined);
  }
}

// Pings the ranking (Scout) provider.
export async function testScoutConnection(
  settings: GStackSettings,
  cwd: string | undefined,
  timeoutMs?: number
): Promise<ConnectionResult> {
  const inherit = settings.scoutProvider === "inherit" || !settings.scoutProvider;
  const scoutId = (inherit ? settings.provider : settings.scoutProvider) as ProviderId;
  const scoutHost = inherit ? settings.ollamaHost : settings.scoutOllamaHost || settings.ollamaHost;
  const scoutHasKey = inherit
    ? hasCredentials(settings)
    : !isCloudProvider(scoutId) || settings.scoutApiKey.trim() !== "" || getApiKey(settings, scoutId).trim() !== "";
  if (!scoutHasKey) {
    return { ok: false, level: "err", message: "Note ranking: no API key set for the ranking provider." };
  }
  const viaCli = isCliProvider(scoutId);
  const r = await pingProvider(
    () => getScoutProvider(settings, cwd),
    { provider: scoutId, ollamaHost: scoutHost },
    timeoutMs ?? (viaCli ? CLI_TEST_TIMEOUT_MS : TEST_TIMEOUT_MS),
    !viaCli
  );
  return { ...r, message: `Note ranking: ${r.message}` };
}

// Pings any one provider with its own key and saved model (provider health panel).
// A CLI provider gets a tool-free "side" run with no output cap and a 60 second limit.
export async function testProviderConnection(
  settings: GStackSettings,
  provider: ProviderId,
  cwd: string | undefined,
  timeoutMs?: number
): Promise<ConnectionResult> {
  if (isCliProvider(provider) && !isDesktop()) {
    return { ok: false, level: "err", message: "needs Obsidian Desktop; command-line providers cannot run on mobile." };
  }
  if (!hasCredentials(settings, provider)) {
    return { ok: false, level: "err", message: `no API key set for ${PROVIDER_LABELS[provider]} — paste one in its settings first.` };
  }
  if (isCliProvider(provider)) {
    return pingProvider(
      () => getProviderFor(settings, { provider, purpose: "side" }, cwd),
      { provider, ollamaHost: settings.ollamaHost },
      timeoutMs ?? CLI_TEST_TIMEOUT_MS,
      false
    );
  }
  return pingProvider(() => getProviderFor(settings, { provider }, cwd), { provider, ollamaHost: settings.ollamaHost }, timeoutMs ?? TEST_TIMEOUT_MS);
}

// Pings the main provider and, when it is on, the ranking (Scout) provider.
export async function testConnection(
  settings: GStackSettings,
  cwd: string | undefined,
  timeoutMs?: number
): Promise<ConnectionResult[]> {
  const results: ConnectionResult[] = [];

  if (!hasCredentials(settings)) {
    results.push({
      ok: false,
      level: "err",
      message: `no API key set for ${PROVIDER_LABELS[settings.provider]} — paste one above first.`,
    });
  } else {
    const viaCli = isCliProvider(settings.provider);
    const r = viaCli
      ? await pingProvider(
          () => getProviderFor(settings, { provider: settings.provider, purpose: "side" }, cwd),
          settings,
          timeoutMs ?? CLI_TEST_TIMEOUT_MS,
          false
        )
      : await pingProvider(() => getProvider(settings, cwd), settings, timeoutMs ?? TEST_TIMEOUT_MS);
    results.push({ ...r, message: `Main provider: ${r.message}` });
  }

  if (settings.scoutEnabled) results.push(await testScoutConnection(settings, cwd, timeoutMs));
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
  // True when this Obsidian offers secret storage to plugins at all.
  secretStorageAvailable?(): boolean;
  // Move keys into (true) or out of (false) secret storage. `failed` = keys that could not move.
  setKeysInSecretStorage?(on: boolean): Promise<{ ok: boolean; failed: number }>;
  // With secure storage on: keys that could not be stored and so remain in data.json.
  keysLeftInFile?(): number;
  installGstackSkills?(): Promise<void>;
}

// What ogstack can and cannot keep a CLI away from (A8). Shown under the CLI settings.
export function cliPrivacyWarning(kind: CliKind): string {
  if (kind === "claude-cli") {
    return "Excluded folders, Obsidian's settings folder and ogstack's chat and snapshot folders are blocked from the CLI's read tools; the per-note frontmatter exclusion can't be enforced inside the CLI.";
  }
  return `Private-folder exclusions can't be enforced inside ${CLI_LABELS[kind]}: it can read any file in your vault${kind === "codex-cli" ? " (Codex can also read outside it)" : ""}.`;
}

const CLI_DESKTOP_NOTE =
  "Command-line providers (Claude Code, Codex, Gemini CLI) run a program on your computer, so they only work in Obsidian Desktop. On mobile, pick an API provider (Claude, OpenAI, Gemini, Grok) or a reachable Ollama server.";

// Providers offered in a dropdown. Command-line ones are left out on mobile
// (the one currently saved stays visible, marked, so nothing silently changes).
function providerChoices(current: string, withInherit = false): Array<[string, string]> {
  const desktop = isDesktop();
  const out: Array<[string, string]> = [];
  if (withInherit) out.push(["inherit", "Inherit from main provider"]);
  for (const [value, label] of Object.entries(PROVIDER_LABELS)) {
    if (isCliProvider(value) && !desktop) {
      if (value === current) out.push([value, `${label} — desktop only, not available on mobile`]);
      continue;
    }
    out.push([value, label]);
  }
  return out;
}

interface OllamaListing {
  models: string[];
  error?: string;
}

export class GStackSettingTab extends PluginSettingTab {
  plugin: PluginWithSettings;
  // Installed Ollama models by host (filled by the Refresh buttons) so the
  // picker survives re-renders. Never fetched automatically.
  private ollamaListings = new Map<string, OllamaListing>();
  // Last status check per CLI (free commands, run only on Check) so cards survive re-renders.
  private cliStatuses = new Map<CliKind, CliStatus | "checking">();

  constructor(app: App, plugin: PluginWithSettings) {
    super(app, plugin);
    this.plugin = plugin;
  }

  // Immediate write: dropdowns and toggles.
  // "Keep API keys out of data.json" (audit A70). Only offered when this Obsidian has
  // secret storage; otherwise it says so plainly. The status line is always shown.
  private renderKeyStorage(containerEl: HTMLElement, provider: ProviderId): void {
    const plugin = this.plugin;
    const available = plugin.secretStorageAvailable?.() === true;
    const inUse = plugin.usesSecretStorage?.() === true;
    const status = containerEl.createEl("p", { cls: "setting-item-description gstack-key-storage-status" });
    const setStatus = (text: string): void => { status.textContent = text; };

    const statusText = (): string => {
      if (!available) {
        return plugin.settings.keysInSecretStorage
          ? "Stored in data.json (synced with your vault). Secure storage was turned on, but this Obsidian does not offer it, so keys saved here go to data.json and keys held only in secret storage on another device are not loaded."
          : "Stored in data.json (synced with your vault by Git, Dropbox, iCloud and similar tools).";
      }
      if (inUse) {
        const left = plugin.keysLeftInFile?.() ?? 0;
        return left > 0
          ? `Stored in secret storage, except ${left} key${left === 1 ? "" : "s"} that could not be moved and still ${left === 1 ? "sits" : "sit"} in data.json.`
          : "Stored in secret storage (local to this device, not in data.json).";
      }
      return "Stored in data.json (synced with your vault by Git, Dropbox, iCloud and similar tools).";
    };
    setStatus(`Key storage: ${statusText()}`);

    if (isCliProvider(provider) && isDesktop()) {
      containerEl.createEl("p", {
        cls: "setting-item-description gstack-key-storage-note",
        text: available
          ? "Using a CLI? Secret storage is recommended: environment lines you add for it can hold tokens, so they are only kept there, never in data.json."
          : "Using a CLI? Environment lines for it can only be stored in Obsidian's secret storage, which this Obsidian does not offer, so that box stays off.",
      });
    }

    if (!available) {
      containerEl.createEl("p", {
        cls: "setting-item-description gstack-key-storage-note",
        text: "Your version of Obsidian does not offer secret storage to plugins, so ogstack cannot keep keys anywhere else. Exclude data.json from any sync you use, or update Obsidian and come back.",
      });
      return;
    }

    new Setting(containerEl)
      .setName("Keep API keys out of data.json")
      .setDesc(
        "Stores your API keys in Obsidian's secret storage instead of the plugin's data.json, so they are not copied by tools that sync your vault. Keys stay on this device: on another device you enter them again. Turning it off writes the keys back into data.json."
      )
      .addToggle((toggle) => {
        toggle.setValue(plugin.settings.keysInSecretStorage === true).onChange(async (value) => {
          const result = await plugin.setKeysInSecretStorage?.(value);
          if (!result || !result.ok) {
            toggle.setValue(plugin.settings.keysInSecretStorage === true);
            setStatus("Key storage: could not change this setting.");
            return;
          }
          this.display();
        });
      });
  }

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

  // A pick-from-list row under a model text field. Free text stays allowed in the
  // field above; choosing here fills it in. For Ollama the list is the set of
  // models actually installed, loaded on demand with Refresh (a failure is shown
  // in plain words and never blocks typing a name).
  private addModelPicker(opts: {
    name: string;
    provider: ProviderId;
    host: string;
    current: () => string;
    choose: (value: string) => void;
    scout?: boolean;
  }): void {
    const { provider, host } = opts;
    const isOllama = provider === "ollama";
    const listing = isOllama ? this.ollamaListings.get(host) : undefined;
    const setting = new Setting(this.containerEl).setName(opts.name);

    const fallback = opts.scout ? scoutModelHint(provider) : DEFAULT_MODELS[provider];
    const options: Array<[string, string]> = [
      ["", fallback ? `Default (${fallback})` : "Default (the command-line tool picks its own)"],
    ];
    const names = isOllama && listing && !listing.error ? listing.models : modelSuggestions(provider, settings);
    for (const m of names) options.push([m, m]);
    const current = opts.current();
    if (current && !names.includes(current)) options.push([current, `${current} (custom)`]);

    let desc = "Suggested models. You can also type any model name in the field above.";
    if (isOllama) {
      if (!listing) desc = "Press Refresh to list the models installed on your Ollama server. You can also type any model name in the field above.";
      else if (listing.error) desc = `Could not load the model list: ${listing.error}. Start Ollama and press Refresh, or type a model name above.`;
      else if (listing.models.length === 0) desc = `No models are installed on ${host} yet. Run “ollama pull llama3.2” in a terminal, then press Refresh.`;
      else desc = `${listing.models.length} model${listing.models.length === 1 ? "" : "s"} installed on ${host}. You can also type any model name above.`;
    }
    setting.setDesc(desc);

    setting.addDropdown((dd) => {
      for (const [value, label] of options) dd.addOption(value, label);
      dd.setValue(current);
      dd.onChange((value) => opts.choose(value));
    });

    if (isOllama) {
      setting.addButton((btn) => {
        btn.setButtonText("Refresh").onClick(async () => {
          btn.setDisabled(true);
          try {
            const found = await listOllamaModels(host);
            this.ollamaListings.set(host, { models: found.map((m) => m.name) });
          } catch (err: unknown) {
            this.ollamaListings.set(host, {
              models: [],
              error: describeProviderError(err, { provider: "ollama", ollamaHost: host }),
            });
          } finally {
            btn.setDisabled(false);
          }
          this.display();
        });
      });
    }
  }

  private async activeNoteText(): Promise<string> {
    try {
      const file = this.app.workspace.getActiveFile();
      if (!file) return "";
      return (await this.app.vault.cachedRead(file)) ?? "";
    } catch {
      return "";
    }
  }

  private vaultCwd(): string | undefined {
    const adapter = this.app.vault.adapter as { getBasePath?: () => string; basePath?: string };
    return typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
  }

  // Status card for one CLI inside its health row (A6). Check and Detect cost no
  // usage; "Send a test message" is a separate, explicit step that does.
  private renderCliCard(row: Setting, kind: CliKind, baseDesc: () => string, settings: GStackSettings): void {
    let note = "";
    let noteBad = false;
    let pendingPath: string | null = null;
    let useBtn: ButtonComponent | null = null;

    const statusText = (): string => {
      const st = this.cliStatuses.get(kind);
      if (st === "checking") return "Checking…";
      if (!st) return "Not checked yet. Click Check: it is free and sends nothing to the model.";
      return describeCliStatus(st);
    };
    const paint = (): void => {
      const st = this.cliStatuses.get(kind);
      const statusBad = st !== undefined && st !== "checking" && (!st.installed || st.signedIn === false || st.billing === "api-key");
      row.setDesc([baseDesc(), statusText(), note].filter(Boolean).join(" "));
      row.settingEl.classList.toggle("mod-warning", statusBad || noteBad);
    };
    // The "Use this path" button is created the first time Detect finds something, then reused.
    const offerPath = (path: string | null): void => {
      pendingPath = path;
      if (useBtn) {
        useBtn.setDisabled(path === null);
        return;
      }
      if (path === null) return;
      row.addButton((btn) => {
        useBtn = btn;
        btn.setButtonText("Use this path").onClick(() => {
          if (!pendingPath) return;
          const next: Partial<Record<CliKind, string>> = { ...settings.cliPaths };
          next[kind] = pendingPath;
          settings.cliPaths = next;
          clearCliStatusCache();
          this.cliStatuses.delete(kind);
          this.saveNow();
          this.display();
        });
      });
    };

    paint();

    row.addButton((btn) => {
      btn.setButtonText("Check").onClick(async () => {
        btn.setDisabled(true);
        this.cliStatuses.set(kind, "checking");
        paint();
        try {
          const st = await getCliStatusCached(kind, settings, { force: true });
          this.cliStatuses.set(kind, st);
          if (st.billing !== "unknown") {
            const next: Partial<Record<CliKind, CliBilling>> = { ...settings.cliLastBilling };
            next[kind] = st.billing;
            settings.cliLastBilling = next;
            this.saveSoon();
          }
        } catch {
          this.cliStatuses.delete(kind);
          note = "✕ The check failed. Try again.";
          noteBad = true;
        } finally {
          btn.setDisabled(false);
        }
        paint();
      });
    });

    row.addButton((btn) => {
      btn.setButtonText("Detect").onClick(async () => {
        btn.setDisabled(true);
        offerPath(null);
        noteBad = false;
        note = "Looking through your login shell and the usual install folders…";
        paint();
        try {
          const dirs = await probeLoginShellPath();
          const found = findCliBinary(kind, "");
          if (!found) {
            note = `✕ Not found in ${dirs.length > 0 ? "your login shell's folders or " : ""}the usual install folders. Install ${CLI_LABELS[kind]}, or paste the full path above.`;
            noteBad = true;
          } else if (found.source === "path") {
            note = `Found on your PATH at ${found.path}. Nothing to set.`;
          } else {
            note = `Found at ${found.path}. Click “Use this path” to save it.`;
            offerPath(found.path);
          }
        } catch {
          note = "✕ Detect failed. Paste the full path above instead.";
          noteBad = true;
        } finally {
          btn.setDisabled(false);
        }
        paint();
      });
    });

    row.addButton((btn) => {
      btn.setButtonText("Send a test message").onClick(async () => {
        btn.setDisabled(true);
        noteBad = false;
        note = "Sending a test message… (up to 60 seconds; this uses a little of your CLI account's usage)";
        paint();
        try {
          const r = await testProviderConnection(settings, kind, this.vaultCwd());
          note = `${r.level === "ok" ? "✓" : r.level === "warn" ? "⚠" : "✕"} ${r.message}`;
          noteBad = r.level !== "ok";
        } finally {
          btn.setDisabled(false);
        }
        paint();
      });
    });
  }

  // Settings that only matter for the selected CLI provider (A2, A8, environment box).
  private renderCliOptions(containerEl: HTMLElement, settings: GStackSettings, kind: CliKind): void {
    new Setting(containerEl)
      .setName("Use the CLI's own login only (ignore API keys in the environment)")
      .setDesc(
        "Recommended. If an API key is set in your environment, the CLI would charge that key instead of the account you signed in with; with this on, ogstack hides API-key variables from the CLI."
      )
      .addToggle((toggle) => {
        toggle.setValue(settings.cliLoginOnly !== false).onChange((value) => {
          settings.cliLoginOnly = value;
          clearCliStatusCache();
          this.saveNow();
        });
      });

    containerEl.createEl("p", { cls: "setting-item-description", text: cliPrivacyWarning(kind) });

    const plugin = this.plugin;
    const available = plugin.secretStorageAvailable?.() === true;
    const inUse = plugin.usesSecretStorage?.() === true;
    const reason = !available
      ? "This box is off because your Obsidian does not offer secret storage, and these lines can hold secrets."
      : !inUse
        ? "This box is off until you turn on “Keep API keys out of data.json” above, because these lines can hold secrets."
        : "";
    new Setting(containerEl)
      .setName(`Environment variables for ${CLI_LABELS[kind]} (advanced)`)
      .setDesc(
        `One KEY=VALUE per line, passed to the CLI when it runs (for example HTTPS_PROXY=http://proxy.example:3128). Kept in secret storage only, never in data.json. With the login-only switch on, names that would give the CLI an API key (such as ANTHROPIC_API_KEY) are removed from this box too.${reason ? ` ${reason}` : ""}`
      )
      .addTextArea((ta) => {
        ta.setPlaceholder("HTTPS_PROXY=http://proxy.example:3128").setValue(settings.cliEnv?.[kind] ?? "").setDisabled(!(available && inUse));
        ta.onChange((value) => {
          const next: Partial<Record<CliKind, string>> = { ...settings.cliEnv };
          next[kind] = value;
          settings.cliEnv = next;
          this.saveSoon();
        });
      });
  }

  // Provider health: one row per provider that is in use or set up, a note on the
  // ranking model, and a size estimate against the context window.
  private renderHealth(containerEl: HTMLElement, settings: GStackSettings): void {
    new Setting(containerEl).setName("Provider health").setHeading();

    const scout = settings.scoutEnabled ? resolveScoutTarget(settings) : null;
    const shown: ProviderId[] = [];
    for (const id of Object.keys(PROVIDER_LABELS) as ProviderId[]) {
      const inUse = id === settings.provider || scout?.provider === id;
      const ready = isCloudProvider(id) && getApiKey(settings, id).trim() !== "";
      if (inUse || ready) shown.push(id);
    }

    for (const id of shown) {
      const row = new Setting(containerEl).setName(PROVIDER_LABELS[id]);
      const model = getModel(settings, id).trim() || DEFAULT_MODELS[id];
      const who = id === settings.provider ? "Main provider" : "Also set up";
      const origin = providerOrigin(settings, id);
      // How calls to this provider are sent: streamed, or the non-streaming
      // fallback used when the renderer blocks direct requests (CORS).
      const baseDesc = (): string => {
        const head = `${who}. Model: ${model || "the command-line tool's own default"}.`;
        return origin ? `${head} Connection: ${getTransportMode(origin)}.` : head;
      };
      if (isCliProvider(id) && !isDesktop()) {
        row.setDesc(`${baseDesc()} Not available on mobile.`);
        continue;
      }
      if (isCliProvider(id)) {
        this.renderCliCard(row, id as CliKind, baseDesc, settings);
        continue;
      }
      const state = hasCredentials(settings, id) ? "Ready to test." : "No API key set yet.";
      row.setDesc(`${baseDesc()} ${state}`);
      row.addButton((btn) => {
        btn.setButtonText("Test").onClick(async () => {
          btn.setDisabled(true);
          row.setDesc(`${baseDesc()} Testing…`);
          try {
            const r = await testProviderConnection(settings, id, this.vaultCwd());
            row.setDesc(`${baseDesc()} ${r.level === "ok" ? "✓" : r.level === "warn" ? "⚠" : "✕"} ${r.message}`);
            row.settingEl.classList.toggle("mod-warning", r.level !== "ok");
          } finally {
            btn.setDisabled(false);
          }
        });
      });
      if (origin && getTransportMode(origin) !== "streaming") {
        row.addButton((btn) => {
          btn.setButtonText("Retry streaming").onClick(() => {
            resetTransportCache();
            row.setDesc(`${baseDesc()} ${state}`);
          });
        });
      }
    }

    const scoutRow = new Setting(containerEl).setName("Note ranking model").setDesc(describeScoutChoice(settings));
    if (settings.scoutEnabled) {
      scoutRow.addButton((btn) => {
        btn.setButtonText("Test").onClick(async () => {
          btn.setDisabled(true);
          const base = describeScoutChoice(settings);
          scoutRow.setDesc(`${base} Testing…`);
          try {
            const r = await testScoutConnection(settings, this.vaultCwd());
            scoutRow.setDesc(`${base} ${r.level === "ok" ? "✓" : r.level === "warn" ? "⚠" : "✕"} ${r.message}`);
            scoutRow.settingEl.classList.toggle("mod-warning", r.level !== "ok");
          } finally {
            btn.setDisabled(false);
          }
        });
      });
    }

    const sizeRow = new Setting(containerEl).setName("Request size").setDesc(estimatePrompt(settings).text);
    // Refine with the open note once it is read; never blocks or fails the panel.
    void this.activeNoteText().then((text) => {
      if (!text) return;
      const est = estimatePrompt(settings, text);
      sizeRow.setDesc(est.text);
      sizeRow.settingEl.classList.toggle("mod-warning", est.level !== "ok");
    });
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
        for (const [value, label] of providerChoices(provider)) {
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
        : "⚠ Security notice: API keys are stored in plaintext in the plugin's data.json file inside your vault's config folder. Obsidian Sync excludes plugin data by default, but third-party sync (Git, Dropbox, iCloud, etc.) will carry the key — exclude this file if you share the vault.",
    });
    disclaimerEl.classList.toggle("gstack-hidden", !isCloudProvider(provider));

    this.renderKeyStorage(containerEl, provider);

    if (!isDesktop()) {
      containerEl.createEl("p", { cls: "setting-item-description gstack-cli-mobile-note", text: CLI_DESKTOP_NOTE });
    }

    const modelHelp = modelPlaceholder(provider)
      ? `Leave blank for the provider default (${modelPlaceholder(provider)}). Pick from the list below or type any model name.`
      : "Leave blank to use the CLI's own default model. You can type any model name the CLI accepts.";
    const modelSetting = new Setting(containerEl).setName("Model").setDesc(modelHelp);
    let modelText: { setValue(v: string): unknown } | undefined;
    // Shared by typing and picking, so both get the same validation and warning.
    const applyModel = (value: string) => {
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
    };
    modelSetting.addText((text) => {
      modelText = text;
      text.setPlaceholder(modelPlaceholder(provider) ? `Default (${modelPlaceholder(provider)})` : "CLI default").setValue(getModel(settings, provider));
      text.onChange(applyModel);
    });
    const initialWarning = modelMismatchWarning(provider, getModel(settings, provider));
    if (initialWarning) {
      modelSetting.setDesc(initialWarning);
      modelSetting.settingEl.classList.add("mod-warning");
    }
    this.addModelPicker({
      name: "Model list",
      provider,
      host: settings.ollamaHost,
      current: () => getModel(settings, provider).trim(),
      choose: (value) => {
        modelText?.setValue(value);
        applyModel(value);
      },
    });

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
      .setDesc(
        isCliProvider(provider)
          ? "Sends one short test message through your CLI (gives up after 60 seconds). It uses a little of the account the CLI is signed in to. For a free check that sends nothing, click Check in Provider health below. Also checks the note-ranking model when it is on."
          : "Send a short ping to verify your key, model and network (gives up after 15 seconds). Also checks the note-ranking model when it is on."
      );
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
      "Optional. Leave blank and ogstack looks on your PATH, then in the usual install folders. Paste a full path only if the CLI lives somewhere else, or click Detect in Provider health below. One path per CLI; the path must be a single line (max 1024 characters).";
    const cliPathSetting = new Setting(containerEl).setName("CLI binary path").setDesc(cliHelp);
    const cliKind = isCliProvider(provider) ? (provider as CliKind) : null;
    cliPathSetting.addText((text) => {
      text.setPlaceholder("auto-detect").setValue(cliKind ? getCliPath(settings, cliKind) : "").onChange((value) => {
        if (!cliKind) return;
        const trimmed = value.trim();
        if (!isSafeCliPath(trimmed)) {
          cliPathSetting.setDesc("Path rejected — it must be a single line (max 1024 characters). Leave it blank to auto-detect.");
          cliPathSetting.settingEl.classList.add("mod-warning");
          return;
        }
        if (trimmed && isPathForOtherCli(cliKind, trimmed)) {
          cliPathSetting.setDesc(
            `That looks like a different CLI's program, not ${CLI_LABELS[cliKind]}. Paste the path to the ${CLI_LABELS[cliKind]} program, or leave it blank to auto-detect. (not saved)`
          );
          cliPathSetting.settingEl.classList.add("mod-warning");
          return;
        }
        cliPathSetting.setDesc(cliHelp);
        cliPathSetting.settingEl.classList.remove("mod-warning");
        const next = { ...settings.cliPaths };
        if (trimmed) next[cliKind] = trimmed;
        else delete next[cliKind];
        settings.cliPaths = next;
        clearCliStatusCache();
        this.saveSoon();
      });
    });
    cliPathSetting.settingEl.classList.toggle("gstack-hidden", !cliKind || !isDesktop());

    if (cliKind && isDesktop()) this.renderCliOptions(containerEl, settings, cliKind);

    this.renderHealth(containerEl, settings);

    // --- Context ---
    new Setting(containerEl).setName("Context").setHeading();

    const maxTokensSetting = new Setting(containerEl)
      .setName("Token budget")
      .setDesc(
        "How much linked-note text (in tokens) is added to each request. When the budget is used up, the lowest-ranked notes are left out. Your active note is always included in full, so a request can be larger than this."
      );
    maxTokensSetting.addSlider((slider) => {
      const valueEl = maxTokensSetting.settingEl.createSpan({ text: String(settings.maxTokens) });
      valueEl.classList.add("gstack-setting-slider-value");
      slider.setLimits(1000, 16000, 500).setValue(settings.maxTokens).onChange((value) => {
        valueEl.innerText = String(value);
        settings.maxTokens = value;
        this.saveSoon();
      });
    });

    const outTokensSetting = new Setting(containerEl)
      .setName("Max output tokens")
      .setDesc("Upper limit on the length of each reply (in tokens). If a reply hits this limit you get a notice that it was cut off. A skill can set its own limit with max_output_tokens in its SKILL.md.");
    outTokensSetting.addSlider((slider) => {
      const valueEl = outTokensSetting.settingEl.createSpan({ text: String(settings.maxOutputTokens) });
      valueEl.classList.add("gstack-setting-slider-value");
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
      const valueEl = decaySetting.settingEl.createSpan({ text: `${settings.contextDecayDays} days` });
      valueEl.classList.add("gstack-setting-slider-value");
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

    const effectiveScout = (settings.scoutProvider === "inherit" || !settings.scoutProvider ? provider : settings.scoutProvider);
    const scoutHint = scoutModelHint(effectiveScout);
    const scoutModelHelp = `Leave blank to use a small, cheap default for the ranking provider${scoutHint ? ` (for example ${scoutHint})` : ""}. Must be a model that provider offers.`;
    const scoutModelSetting = new Setting(containerEl).setName("Ranking model").setDesc(scoutModelHelp);
    let scoutText: { setValue(v: string): unknown } | undefined;
    const applyScoutModel = (value: string) => {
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
    };
    scoutModelSetting.addText((text) => {
      scoutText = text;
      text.setPlaceholder("Default for the ranking provider").setValue(settings.scoutModel).onChange(applyScoutModel);
    });
    this.addModelPicker({
      name: "Ranking model list",
      provider: effectiveScout,
      host: settings.scoutProvider === "inherit" || !settings.scoutProvider ? settings.ollamaHost : settings.scoutOllamaHost || settings.ollamaHost,
      current: () => (settings.scoutModel ?? "").trim(),
      scout: true,
      choose: (value) => {
        scoutText?.setValue(value);
        applyScoutModel(value);
      },
    });

    new Setting(containerEl)
      .setName("Ranking provider")
      .setDesc("Which provider runs the ranking. “Inherit” reuses your main provider and its key; pick another (for example a cheap Gemini key) if your main provider is a CLI.")
      .addDropdown((dd) => {
        for (const [value, label] of providerChoices(settings.scoutProvider, true)) {
          dd.addOption(value, label);
        }
        dd.setValue(settings.scoutProvider);
        dd.onChange(async (value) => {
          settings.scoutProvider = value as ProviderId | "inherit";
          // A ranking path saved for another CLI would start the wrong program: drop it.
          if (isCliProvider(value) && settings.scoutCliPath && isPathForOtherCli(value as CliKind, settings.scoutCliPath)) {
            settings.scoutCliPath = "";
          }
          await this.plugin.saveSettings();
          this.display();
        });
      });

    const sp = settings.scoutProvider;
    // A CLI as the ranking provider (chosen, or inherited from a CLI main provider) is slow and spends usage (A15).
    if (settings.scoutEnabled && isDesktop() && isCliProvider(effectiveScout)) {
      containerEl.createEl("p", {
        cls: "setting-item-description",
        text: `Ranking would run through ${CLI_LABELS[effectiveScout as CliKind]}, which starts a full agent for every ranking request: it is slow and uses your CLI account's usage. Pick an API provider (for example a cheap Gemini key) or Ollama as the ranking provider instead.`,
      });
    }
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

    const scoutCliHelp =
      "Optional program path for ranking. Leave blank to use the path set for that CLI above, or auto-detect. The path must be a single line (max 1024 characters).";
    const scoutCliSetting = new Setting(containerEl).setName("Ranking CLI path").setDesc(scoutCliHelp);
    scoutCliSetting.addText((text) => {
      text.setPlaceholder("auto-detect").setValue(settings.scoutCliPath).onChange((value) => {
        const trimmed = value.trim();
        if (!isSafeCliPath(trimmed)) {
          scoutCliSetting.setDesc("Path rejected — it must be a single line (max 1024 characters). (not saved)");
          scoutCliSetting.settingEl.classList.add("mod-warning");
          return;
        }
        if (trimmed && isCliProvider(sp) && isPathForOtherCli(sp as CliKind, trimmed)) {
          scoutCliSetting.setDesc(`That looks like a different CLI's program, not ${CLI_LABELS[sp as CliKind]}. Paste the right path or leave it blank. (not saved)`);
          scoutCliSetting.settingEl.classList.add("mod-warning");
          return;
        }
        scoutCliSetting.setDesc(scoutCliHelp);
        scoutCliSetting.settingEl.classList.remove("mod-warning");
        settings.scoutCliPath = trimmed;
        clearCliStatusCache();
        this.saveSoon();
      });
    });
    scoutCliSetting.settingEl.classList.toggle("gstack-hidden", sp === "inherit" || !isCliProvider(sp) || !isDesktop());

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

    new Setting(containerEl)
      .setName("Auto-insert replies")
      .setDesc(
        "When ON, each finished reply is added to the note your chat is attached to without you pressing Insert or Append. When OFF (default), nothing is written to your notes until you choose Insert at cursor, Append or Copy on a reply."
      )
      .addToggle((toggle) => {
        toggle.setValue(settings.autoInsertReplies).onChange((value) => {
          settings.autoInsertReplies = value;
          this.saveNow();
        });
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

    // Direct CLI edits need this switch, a folder, and their own toggle (A1). The toggle's
    // description says what is still missing, and is refreshed when either input changes.
    const directEditsHelp =
      "Off by default. Only Claude Code can edit files this way, and only inside the folders listed under “Folders agents may write to”; it never edits Obsidian's settings folder, _agent or excluded folders. There is no diff approval and no snapshot, so ogstack cannot undo these edits. Needs “Allow agent file writes” on and at least one allowed folder. Codex CLI and Gemini CLI always stay read-only.";
    let directEdits: Setting | null = null;
    const refreshDirectEdits = (): void => {
      if (!directEdits) return;
      const missing: string[] = [];
      if (!settings.allowAgentWrites) missing.push("turn on “Allow agent file writes”");
      if (settings.allowedWriteFolders.length === 0) missing.push("add at least one folder below");
      const inactive = settings.cliDirectEdits && missing.length > 0;
      directEdits.setDesc(inactive ? `${directEditsHelp} ⚠ Not active yet: ${missing.join(" and ")}.` : directEditsHelp);
      directEdits.settingEl.classList.toggle("mod-warning", inactive);
    };

    new Setting(containerEl)
      .setName("Allow agent file writes")
      .setDesc(
        "Lets agent skills (agent: true in SKILL.md) create and change notes with ogstack's own write tools when you use an API provider or Ollama. Every write needs your approval, stays inside the folders below, and is saved to a snapshot first so you can undo it. Off by default, so a prompt-injected agent cannot silently change your vault. CLI providers use their own tools: see “Let the CLI edit files directly”."
      )
      .addToggle((toggle) => {
        toggle.setValue(settings.allowAgentWrites).onChange((value) => {
          settings.allowAgentWrites = value;
          this.saveNow();
          refreshDirectEdits();
        });
      });

    const tokenLimitHelp =
      "Stops an agent run once it has used about this many tokens (your notes and the replies, counted over every step). Leave at 0 for no limit.";
    const tokenLimitSetting = new Setting(containerEl).setName("Agent token limit").setDesc(tokenLimitHelp);
    tokenLimitSetting.addText((text) => {
      text.setPlaceholder("0 (no limit)").setValue(settings.agentMaxRunTokens > 0 ? String(settings.agentMaxRunTokens) : "");
      text.onChange((value) => {
        const v = value.trim();
        const n = v === "" ? 0 : Number(v);
        if (!Number.isInteger(n) || n < 0) {
          tokenLimitSetting.setDesc("Enter a whole number of tokens, or 0 for no limit (not saved).");
          tokenLimitSetting.settingEl.classList.add("mod-warning");
          return;
        }
        tokenLimitSetting.setDesc(tokenLimitHelp);
        tokenLimitSetting.settingEl.classList.remove("mod-warning");
        settings.agentMaxRunTokens = n;
        this.saveSoon();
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
          refreshDirectEdits();
        });
      });

    if (isDesktop() && (isCliProvider(provider) || settings.cliDirectEdits)) {
      directEdits = new Setting(containerEl)
        .setName("Let the CLI edit files directly (not protected by ogstack's write gate)")
        .setDesc(directEditsHelp);
      directEdits.addToggle((toggle) => {
        toggle.setValue(settings.cliDirectEdits === true).onChange((value) => {
          settings.cliDirectEdits = value;
          this.saveNow();
          refreshDirectEdits();
        });
      });
      refreshDirectEdits();
    }
  }
}
