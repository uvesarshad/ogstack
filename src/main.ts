import { Notice, Plugin, TFile } from "obsidian";
import { getGettingStartedNote } from "./getting-started";
import { detectLocale, setLocale } from "./i18n";
import { BarChat } from "./bar-chat";
import { ChatStore, registerChatStoreEvents } from "./chat-store";
import { PROVIDER_IDS, isCliProvider } from "./credentials";
import type { CliKind } from "./providers/cli/types";
import { DEFAULT_SETTINGS, GStackSettings, GStackSettingTab, migrateSettings, normalizeLegacyScout } from "./settings";
import { OgstackSidebarView, SIDEBAR_VIEW_TYPE } from "./sidebar-view";
import { createSkillLoader, Skill, SkillLoader } from "./skill-loader";
import {
  describeGstackInstall,
  fetchGstackPlan,
  GSTACK_FOLDER,
  GSTACK_PINNED_SHA,
  GSTACK_REPO,
  GstackPlan,
  saveGstackManifest,
  writeGstackSkills,
} from "./skills/gstack";
import { runSkill } from "./skill-runner";
import { InstallPreview, InstallSkillsModal, WelcomeModal } from "./welcome-modal";
import { ImportSkillModal } from "./import-skill-modal";
import { ManageSkillsModal } from "./manage-skills-modal";
import { runSkillLint } from "./skill-lint";
import { registerInlineEdit } from "./inline-edit";

export type ActivityState = "idle" | "streaming" | "done" | "error";

// ── Optional gstack skill install (audit A48) ─────────────────────
// The plan, download, verification and manifest logic lives in src/skills/gstack.ts.
// Nothing runs on startup. The install is started only by the "Install gstack skills
// (optional)" command, the welcome-modal button, or the settings button, and always
// shows the file list first.

export {
  GSTACK_MAX_SKILLS,
  GSTACK_MAX_SKILL_BYTES,
  GSTACK_MAX_TOTAL_BYTES,
  GSTACK_PINNED_SHA,
  GSTACK_REPO,
  fetchGstackFile,
  fetchGstackPlan,
  parseSkillName,
  planGstackInstall,
  writeGstackSkills,
} from "./skills/gstack";
export type { GstackPlan, GstackPlanEntry, TreeEntry } from "./skills/gstack";

// ── Secret storage (audit A70) ────────────────────────────────────

interface SecretStorageLike {
  getSecret(id: string): string | null | undefined;
  setSecret(id: string, value: string): void;
}

const SECRET_PREFIX = "ogstack-key-";
// Per-CLI environment lines (cliEnv) can hold tokens, so with secret storage on they live only there.
const CLI_ENV_SECRET_PREFIX = "ogstack-cli-env-";
const CLI_ENV_KINDS = PROVIDER_IDS.filter(isCliProvider) as CliKind[];
const SAVE_DEBOUNCE_MS = 500;
const STATUS_FLASH_MS: Record<"done" | "error", number> = { done: 2500, error: 4000 };

export default class GStackPlugin extends Plugin {
  settings: GStackSettings = { ...DEFAULT_SETTINGS };
  chatStore: ChatStore = new ChatStore(this);
  private skillLoader: SkillLoader | null = null;
  bar: BarChat | null = null;
  private statusIndicator: HTMLElement | null = null;
  private activityState: ActivityState = "idle";
  private activityTimer: number | null = null;

  // Single serialized writer for data.json (audit A33).
  private saveChain: Promise<void> = Promise.resolve();
  private saveTimer: number | null = null;
  private rawSaveData: (data: unknown) => Promise<void> = async () => undefined;
  // Old versions kept chat sessions in data.json; ChatStore migrates them out of it.
  // Until it has, every write keeps them so nothing is lost.
  private legacyChatSessions: unknown[] | null = null;
  private secretCache = new Map<string, string>();
  private secretBacked = new Set<string>();

  async onload(): Promise<void> {
    setLocale(detectLocale());
    this.installSaveGuard();
    await this.loadSettings();

    this.addSettingTab(new GStackSettingTab(this.app, this));
    this.registerView(SIDEBAR_VIEW_TYPE, (leaf) => new OgstackSidebarView(leaf, this));
    this.addRibbonIcon("wand-2", "ogstack", () => this.toggleSidebar());

    const pluginDir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;

    this.skillLoader = createSkillLoader(
      this.app,
      pluginDir,
      (skill: Skill) => {
        const commandId = skill.name;
        this.addCommand({
          id: commandId,
          name: `gs: ${titleCase(skill.name)}`,
          callback: () => this.runSkillFromCommand(skill),
        });
        return () => {
          (this.app as unknown as { commands: { removeCommand(id: string): void } })
            .commands.removeCommand(`${this.manifest.id}:${commandId}`);
        };
      },
      this
    );

    // Status bar indicator: streaming pulse, brief done/error flash, click opens the sidebar.
    this.statusIndicator = this.addStatusBarItem();
    this.statusIndicator.classList.add("gstack-hidden");
    this.statusIndicator.addClass("gstack-statusbar-clickable");
    this.statusIndicator.setAttribute?.("aria-label", "Open the ogstack chat");
    this.registerDomEvent(this.statusIndicator, "click", () => { void this.openSidebar(); });

    // New conversation bar
    this.bar = new BarChat({
      app: this.app,
      plugin: this,
      settings: this.settings,
      getSkills: () => this.getSkills(),
      chatStore: this.chatStore,
      onStreamingChange: (streaming, label) => {
        if (streaming && this.bar && !this.bar.isVisible()) {
          this.setActivity("streaming", label);
        } else if (!streaming && this.activityState === "streaming") {
          this.setActivity("idle");
        }
      },
      openSidebar: async (id?: string) => {
        await this.openSidebar();
        const v = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0]?.view as OgstackSidebarView | undefined;
        if (!v) return;
        if (id) {
          v.openSession(id);
        } else {
          const f = this.app.workspace.getActiveFile();
          await v.openForNote(f?.path ?? "", f?.basename ?? "Chat");
        }
      },
      initialGeometry: this.settings.barGeometry,
      onSaveGeometry: (geom) => {
        this.settings.barGeometry = geom;
        this.scheduleSaveSettings();
      },
    });

    // The hotkey is Obsidian's command hotkey only; there is no window-level key
    // handler, so user rebinding and open dialogs behave normally (audit A80).
    this.addCommand({
      id: "show-ai-bar",
      name: "Show AI bar",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "Space" }],
      callback: () => this.bar?.focusInput(),
    });

    this.addCommand({
      id: "import-skill",
      name: "Import skill from GitHub",
      callback: () => {
        new ImportSkillModal(this.app, () => {
          void this.skillLoader?.loadAll();
        }).open();
      },
    });

    this.addCommand({
      id: "manage-skills",
      name: "Manage installed skills",
      callback: () => {
        new ManageSkillsModal(this.app, () => {
          void this.skillLoader?.loadAll();
        }, this).open();
      },
    });

    this.addCommand({
      id: "lint-skills",
      name: "Check skills for problems",
      callback: () => { void runSkillLint(this); },
    });

    // "Rewrite selection with AI…": editor command + context-menu item (src/inline-edit).
    registerInlineEdit(this);

    this.addCommand({
      id: "install-gstack-skills",
      name: "Install gstack skills (optional)",
      callback: () => { void this.installGstackSkills(); },
    });

    // Heavy startup work waits for the workspace (audit A74): chat file scan, skill
    // load and the first-run welcome.
    this.app.workspace.onLayoutReady(() => { void this.onStartupReady(); });
  }

  private async onStartupReady(): Promise<void> {
    try {
      await this.chatStore.load();
      // Restore the sidebar tabs now that history is loaded (load does not notify listeners).
      for (const l of this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)) {
        if (l.view instanceof OgstackSidebarView) l.view.refreshFromStore();
      }
    } catch (err) {
      console.warn("ogstack: could not load chat history", err);
    }
    // Watch _agent/chats and note rename/delete only after the initial scan, so
    // startup file-create events do not flood the store (audit A18/A19).
    registerChatStoreEvents(this);
    try {
      await this.skillLoader?.loadAll();
    } catch (err) {
      console.warn("ogstack: could not load skills", err);
    }
    if (!this.settings.hasSeenWelcome) {
      await this.createGettingStartedNote();
      new WelcomeModal(this.app, this).open();
    }
  }

  // Write `Welcome to ogstack.md` at the vault root the first time the plugin
  // loads. Idempotent — if the file already exists (re-installed, user kept
  // their old vault) we don't overwrite their copy. After write, opens the
  // note in the active leaf so the user immediately sees something useful.
  private async createGettingStartedNote(): Promise<void> {
    const fileName = "Welcome to ogstack.md";
    const exists = await this.app.vault.adapter.exists(fileName);
    if (exists) return;
    try {
      await this.app.vault.create(fileName, getGettingStartedNote());
      const file = this.app.vault.getAbstractFileByPath(fileName);
      if (file instanceof TFile) {
        await this.app.workspace.getLeaf(false).openFile(file);
      }
    } catch {
      // If creation fails (read-only vault, name collision via race, …) we
      // skip silently — the welcome modal still surfaces the same info.
    }
  }

  // Opt-in install of the pinned gstack skills: fetch the file list, show it, and
  // install only after the user confirms.
  async installGstackSkills(): Promise<void> {
    let plan: GstackPlan;
    try {
      plan = await fetchGstackPlan();
    } catch {
      new Notice("ogstack: could not reach GitHub to list the gstack skills. Check your connection and try again.");
      return;
    }
    if (plan.entries.length === 0) {
      new Notice("ogstack: no installable gstack skills were found.");
      return;
    }
    // The shared confirmation dialog renders `source`, `folder`, `names` and the skipped
    // count. The manifest and verification summary rides along in `source` so it is
    // always visible, and in `summary` for a dialog that lists it separately.
    const summary = describeGstackInstall(plan);
    const preview: InstallPreview & { summary: string[] } = {
      source:
        `github.com/${GSTACK_REPO.owner}/${GSTACK_REPO.repo} @ ${GSTACK_PINNED_SHA.slice(0, 7)} ` +
        `(pinned commit; every file is checked against its hash and refused if it differs; ` +
        `a manifest of SHA-256 hashes is saved beside the skills)`,
      folder: GSTACK_FOLDER,
      names: plan.entries.map((e) => e.name),
      skippedCount: plan.skipped,
      summary,
    };
    new InstallSkillsModal(this.app, preview, (confirmed) => {
      if (confirmed) void this.runGstackInstall(plan);
    }).open();
  }

  private async runGstackInstall(plan: GstackPlan): Promise<void> {
    new Notice(`ogstack: installing ${plan.entries.length} skills…`);
    const { written, skipped, mismatched, files } = await writeGstackSkills(this.app, plan.entries);
    let manifestFailed = false;
    try {
      await saveGstackManifest(this.app, files);
    } catch {
      manifestFailed = true;
    }
    this.settings.gstackSkillsWritten = true;
    await this.saveSettings();
    await this.skillLoader?.loadAll();
    new Notice(
      `ogstack: ${written} gstack skill${written === 1 ? "" : "s"} installed to ${GSTACK_FOLDER}/` +
        (skipped > 0 ? ` (${skipped} skipped: already present or failed validation)` : "")
    );
    if (mismatched.length > 0) {
      const many = mismatched.length === 1;
      new Notice(
        `ogstack: ${mismatched.length} file${many ? "" : "s"} did not match the expected hash and ${many ? "was" : "were"} not installed: ${mismatched.slice(0, 3).join(", ")}${mismatched.length > 3 ? "…" : ""}`
      );
    }
    if (manifestFailed) {
      new Notice("ogstack: skills were installed but the manifest could not be written, so update checks will not be offered for them.");
    }
  }

  onunload(): void {
    if (this.activityTimer) window.clearTimeout(this.activityTimer);
    void this.flushSettings();
    this.skillLoader?.destroy();
    this.bar?.destroy();
  }

  getSkills(): Map<string, Skill> {
    return this.skillLoader?.getRegisteredSkills() ?? new Map<string, Skill>();
  }

  private async runSkillFromCommand(skill: Skill): Promise<void> {
    // Skills with auto_insert and oneshot mode → also stream into note via legacy runner
    // Default: route to the new bar conversation surface
    if (skill.autoInsert && skill.mode !== "interactive") {
      await runSkill(skill, this.app, this.settings, this.bar ?? undefined, { plugin: this });
      return;
    }
    if (this.bar) {
      await this.bar.runSkill(skill);
    }
  }

  // ── Status bar activity (audit A86) ──────────────────────────────

  // Chat windows call this: "streaming" while a reply is in flight, "done"/"error"
  // flash briefly, "idle" hides the indicator.
  setActivity(state: ActivityState, label?: string): void {
    if (this.activityTimer) {
      window.clearTimeout(this.activityTimer);
      this.activityTimer = null;
    }
    this.activityState = state;
    if (state === "idle") {
      this.hideIndicator();
      return;
    }
    if (state === "streaming") {
      this.showStreamingIndicator(label ?? "Thinking…");
      return;
    }
    this.showFlash(state === "done" ? "✓ ogstack: reply ready" : "✕ ogstack: something went wrong", state);
    this.activityTimer = window.setTimeout(() => {
      this.activityTimer = null;
      if (this.activityState === state) this.setActivity("idle");
    }, STATUS_FLASH_MS[state]);
  }

  getActivity(): ActivityState {
    return this.activityState;
  }

  showStreamingIndicator(label: string): void {
    if (!this.statusIndicator) return;
    this.statusIndicator.classList.remove("gstack-hidden");
    this.statusIndicator.empty();
    const wrap = this.statusIndicator.createSpan({ cls: "gstack-statusbar-streaming" });
    wrap.createSpan({ cls: "dot" });
    wrap.createSpan({ cls: "dot" });
    wrap.createSpan({ cls: "dot" });
    wrap.createSpan({ text: ` ${label}` });
  }

  hideStreamingIndicator(): void {
    this.setActivity("idle");
  }

  private showFlash(text: string, state: "done" | "error"): void {
    if (!this.statusIndicator) return;
    this.statusIndicator.classList.remove("gstack-hidden");
    this.statusIndicator.empty();
    this.statusIndicator.createSpan({ cls: `gstack-statusbar-${state}`, text });
  }

  private hideIndicator(): void {
    if (!this.statusIndicator) return;
    this.statusIndicator.classList.add("gstack-hidden");
    this.statusIndicator.empty();
  }

  private async openSidebar(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
    if (existing.length > 0) {
      void this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (leaf) {
      await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
      void this.app.workspace.revealLeaf(leaf);
    }
  }

  private async toggleSidebar(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
    if (existing.length > 0) {
      existing[0].detach();
      return;
    }
    await this.openSidebar();
  }

  // ── Settings persistence (audit A33, A70) ────────────────────────

  async loadSettings(): Promise<void> {
    const raw = (await this.loadData()) as (Partial<GStackSettings> & { chatSessions?: unknown }) | null;
    this.legacyChatSessions =
      raw && Array.isArray(raw.chatSessions) && raw.chatSessions.length > 0 ? raw.chatSessions : null;
    this.settings = normalizeLegacyScout(migrateSettings(raw));
    // migrateSettings keeps unknown keys; chat sessions must not live on the settings object.
    delete (this.settings as unknown as Record<string, unknown>).chatSessions;
    // Builds before the "keep keys out of data.json" switch moved keys into secret
    // storage on their own. A data file without the switch, in a runtime whose secret
    // storage already holds ogstack keys, keeps using it so those keys are not orphaned.
    if (raw && raw.keysInSecretStorage === undefined && this.anySecretStored()) {
      this.settings.keysInSecretStorage = true;
    }
    if (this.hydrateSecrets()) void this.saveSettings();
  }

  private anySecretStored(): boolean {
    const store = this.secretStorage();
    if (!store) return false;
    return this.allSecretSlots().some((slot) => {
      try {
        const v = store.getSecret(slot.id);
        return typeof v === "string" && v !== "";
      } catch {
        return false;
      }
    });
  }

  // Obsidian's secret storage, when this runtime has it. Absent on older versions.
  private secretStorage(): SecretStorageLike | null {
    const s = (this.app as unknown as { secretStorage?: Partial<SecretStorageLike> }).secretStorage;
    return s && typeof s.getSecret === "function" && typeof s.setSecret === "function"
      ? (s as SecretStorageLike)
      : null;
  }

  // True when this Obsidian offers secret storage to plugins at all.
  secretStorageAvailable(): boolean {
    return this.secretStorage() !== null;
  }

  // True when keys are actually kept in secret storage: the user switched it on and the
  // runtime has it. Otherwise keys are saved in data.json.
  usesSecretStorage(): boolean {
    return this.settings.keysInSecretStorage === true && this.secretStorage() !== null;
  }

  // With the switch on: how many keys could not be stored and so remain in data.json.
  keysLeftInFile(): number {
    if (!this.usesSecretStorage()) return 0;
    return this.allSecretSlots().filter((slot) => slot.get() !== "" && !this.secretBacked.has(slot.id)).length;
  }

  // Turn secure key storage on or off, moving the keys both ways. Nothing is deleted
  // before the other side holds it: on, keys go into storage first and data.json is
  // rewritten without them; off, data.json is rewritten with the keys first and the
  // stored copies are cleared after.
  async setKeysInSecretStorage(on: boolean): Promise<{ ok: boolean; failed: number }> {
    const store = this.secretStorage();
    if (on) {
      if (!store) return { ok: false, failed: 0 };
      this.settings.keysInSecretStorage = true;
      this.hydrateSecrets(true);
      await this.saveSettings();
      return { ok: true, failed: this.keysLeftInFile() };
    }
    this.settings.keysInSecretStorage = false;
    // CLI environment lines have no plaintext home: they stay in secret storage (untouched,
    // restored when it is turned back on) and are dropped from memory so data.json never gets them.
    if (store) this.settings.cliEnv = {};
    await this.saveSettings();
    let failed = 0;
    if (store) {
      for (const slot of this.secretSlots()) {
        if (!this.secretBacked.has(slot.id) && !this.secretCache.has(slot.id)) continue;
        try { store.setSecret(slot.id, ""); } catch { failed++; }
      }
    }
    this.secretBacked.clear();
    this.secretCache.clear();
    return { ok: true, failed };
  }

  private secretSlots(): Array<{ id: string; get(): string; set(v: string): void }> {
    const s = this.settings;
    const slots = PROVIDER_IDS.map((p) => ({
      id: `${SECRET_PREFIX}${p}`,
      get: () => s.apiKeys[p] ?? "",
      set: (v: string) => { s.apiKeys[p] = v; },
    }));
    slots.push({
      id: `${SECRET_PREFIX}scout`,
      get: () => s.scoutApiKey ?? "",
      set: (v: string) => { s.scoutApiKey = v; },
    });
    return slots;
  }

  // The per-CLI environment text (settings.cliEnv) as secret slots.
  private cliEnvSlots(): Array<{ id: string; get(): string; set(v: string): void }> {
    const s = this.settings;
    return CLI_ENV_KINDS.map((kind) => ({
      id: `${CLI_ENV_SECRET_PREFIX}${kind}`,
      get: () => s.cliEnv?.[kind] ?? "",
      set: (v: string) => {
        const next: Partial<Record<CliKind, string>> = { ...(s.cliEnv ?? {}) };
        next[kind] = v;
        s.cliEnv = next;
      },
    }));
  }

  // Every value that may live in secret storage: API keys, the scout key, CLI environment lines.
  private allSecretSlots(): Array<{ id: string; get(): string; set(v: string): void }> {
    return [...this.secretSlots(), ...this.cliEnvSlots()];
  }

  // Fill in-memory keys from secret storage. Returns true when keys found in
  // data.json were moved into storage, so the caller should save to scrub the file.
  // `preferMemory` (switching the mode on): a key already in memory wins over an older
  // stored copy.
  private hydrateSecrets(preferMemory = false): boolean {
    const store = this.usesSecretStorage() ? this.secretStorage() : null;
    if (!store) return false;
    let migrated = false;
    for (const slot of this.allSecretSlots()) {
      try {
        const stored = store.getSecret(slot.id);
        if (typeof stored === "string" && stored !== "" && !(preferMemory && slot.get() !== "" && slot.get() !== stored)) {
          slot.set(stored);
          this.secretCache.set(slot.id, stored);
          this.secretBacked.add(slot.id);
        } else if (slot.get() !== "") {
          store.setSecret(slot.id, slot.get());
          this.secretCache.set(slot.id, slot.get());
          this.secretBacked.add(slot.id);
          migrated = true;
        }
      } catch {
        // storage failed for this key: it stays in data.json
      }
    }
    return migrated;
  }

  // What actually goes to disk: current settings, minus legacy fields and minus any
  // key that lives in secret storage.
  private diskSnapshot(): Record<string, unknown> {
    const out: Record<string, unknown> = { ...this.settings, apiKey: "", model: "" };
    const store = this.usesSecretStorage() ? this.secretStorage() : null;
    const apiKeys: Record<string, string> = { ...this.settings.apiKeys };
    let scoutApiKey = this.settings.scoutApiKey;
    const cliEnv: Record<string, string> = { ...(this.settings.cliEnv ?? {}) };
    if (store) {
      for (const slot of this.allSecretSlots()) {
        const value = slot.get();
        try {
          if (this.secretCache.get(slot.id) !== value) {
            if (value !== "" || this.secretCache.has(slot.id)) store.setSecret(slot.id, value);
            this.secretCache.set(slot.id, value);
          }
          this.secretBacked.add(slot.id);
        } catch {
          this.secretBacked.delete(slot.id);
        }
      }
      for (const p of PROVIDER_IDS) {
        if (this.secretBacked.has(`${SECRET_PREFIX}${p}`) && apiKeys[p] !== undefined) apiKeys[p] = "";
      }
      if (this.secretBacked.has(`${SECRET_PREFIX}scout`)) scoutApiKey = "";
      for (const kind of CLI_ENV_KINDS) {
        if (this.secretBacked.has(`${CLI_ENV_SECRET_PREFIX}${kind}`)) delete cliEnv[kind];
      }
    }
    out.apiKeys = apiKeys;
    out.cliEnv = cliEnv;
    out.scoutApiKey = scoutApiKey;
    if (this.legacyChatSessions) out.chatSessions = this.legacyChatSessions;
    return out;
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.saveChain.then(task);
    this.saveChain = run.catch(() => undefined);
    return run;
  }

  // data.json has exactly one writer. Anything that calls this.saveData (for example
  // ChatStore clearing migrated sessions) goes through the same queue, and the
  // in-memory settings always win over whatever the caller passed.
  private installSaveGuard(): void {
    const raw = (this.saveData as (d: unknown) => Promise<void>).bind(this);
    this.rawSaveData = raw;
    (this as unknown as { saveData: (d: unknown) => Promise<void> }).saveData = (data: unknown) =>
      this.enqueue(async () => {
        const external = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
        if (!("chatSessions" in external)) this.legacyChatSessions = null;
        await raw({ ...external, ...this.diskSnapshot() });
      });
  }

  saveSettings(): Promise<void> {
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    return this.enqueue(async () => {
      await this.rawSaveData(this.diskSnapshot());
      this.bar?.updateSettings(this.settings);
    });
  }

  // Typing and slider drags: apply to the bar now, write to disk after a pause.
  scheduleSaveSettings(): void {
    this.bar?.updateSettings(this.settings);
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveSettings();
    }, SAVE_DEBOUNCE_MS);
  }

  async flushSettings(): Promise<void> {
    if (this.saveTimer) {
      await this.saveSettings();
      return;
    }
    await this.saveChain;
  }
}

function titleCase(s: string): string {
  return s.split(/[-_\s]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
