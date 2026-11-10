import { App, Notice, Plugin, requestUrl, TFile } from "obsidian";
import { GETTING_STARTED_NOTE } from "./getting-started";
import { BarChat } from "./bar-chat";
import { ChatStore, registerChatStoreEvents } from "./chat-store";
import { PROVIDER_IDS } from "./credentials";
import { DEFAULT_SETTINGS, GStackSettings, GStackSettingTab, migrateSettings, normalizeLegacyScout } from "./settings";
import { OgstackSidebarView, SIDEBAR_VIEW_TYPE } from "./sidebar-view";
import { createSkillLoader, CUSTOM_SKILLS_FOLDER, Skill, SkillLoader } from "./skill-loader";
import { runSkill } from "./skill-runner";
import { InstallPreview, InstallSkillsModal, WelcomeModal } from "./welcome-modal";
import { ImportSkillModal } from "./import-skill-modal";
import { ManageSkillsModal } from "./manage-skills-modal";
import { runSkillLint } from "./skill-lint";

export type ActivityState = "idle" | "streaming" | "done" | "error";

// ── Optional gstack skill install (audit A48) ─────────────────────
// Nothing here runs on startup. The install is started only by the "Install gstack
// skills (optional)" command, the welcome-modal button, or the settings button, and
// always shows the file list first.

export const GSTACK_REPO = { owner: "garrytan", repo: "gstack" } as const;
// Exact commit the install is pinned to (garrytan/gstack main HEAD resolved on
// 2026-11-11 with `gh api repos/garrytan/gstack/commits/main --jq .sha`). Bump it
// deliberately, after reading the diff upstream; never point it at a branch.
export const GSTACK_PINNED_SHA = "f0cd9f8c4b453c1eadd714e4149174ee01179eae";
export const GSTACK_MAX_SKILLS = 80;
export const GSTACK_MAX_SKILL_BYTES = 64 * 1024;
export const GSTACK_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
const GSTACK_RESERVED = new Set(["research", "plan", "campaign", "outline", "review"]);
const SKILL_NAME_RX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;
const SAFE_PATH_RX = /^[A-Za-z0-9._/-]+$/;
const GSTACK_FOLDER = `${CUSTOM_SKILLS_FOLDER}/gstack`;

export interface TreeEntry {
  type: string;
  path: string;
  size?: number;
}

export interface GstackPlanEntry {
  path: string;
  name: string;
  size: number;
}

export interface GstackPlan {
  entries: GstackPlanEntry[];
  skipped: number;
}

// Pure: pick installable SKILL.md files out of a git tree listing.
export function planGstackInstall(tree: TreeEntry[]): GstackPlan {
  const entries: GstackPlanEntry[] = [];
  let skipped = 0;
  let total = 0;
  for (const e of tree) {
    if (e.type !== "blob" || !e.path.endsWith("/SKILL.md") || e.path === "SKILL.md") continue;
    if (e.path.startsWith("test/")) continue;
    const parts = e.path.split("/");
    const name = parts[parts.length - 2] ?? "";
    if (GSTACK_RESERVED.has(name)) continue;
    const size = typeof e.size === "number" ? e.size : 0;
    if (
      !SKILL_NAME_RX.test(name) ||
      !SAFE_PATH_RX.test(e.path) ||
      e.path.includes("..") ||
      size > GSTACK_MAX_SKILL_BYTES ||
      entries.length >= GSTACK_MAX_SKILLS ||
      total + size > GSTACK_MAX_TOTAL_BYTES
    ) {
      skipped++;
      continue;
    }
    total += size;
    entries.push({ path: e.path, name, size });
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return { entries, skipped };
}

export function parseSkillName(content: string): string | null {
  const m = content.match(/^---\r?\n[\s\S]*?^name:\s*(.+?)\s*$/m);
  if (!m) return null;
  const name = m[1].trim().replace(/^["']|["']$/g, "");
  if (GSTACK_RESERVED.has(name) || !SKILL_NAME_RX.test(name)) return null;
  return name;
}

export async function fetchGstackPlan(sha: string = GSTACK_PINNED_SHA): Promise<GstackPlan> {
  const res = await requestUrl({
    url: `https://api.github.com/repos/${GSTACK_REPO.owner}/${GSTACK_REPO.repo}/git/trees/${sha}?recursive=1`,
    headers: { "User-Agent": "ogstack-plugin", Accept: "application/vnd.github.v3+json" },
  });
  const body = res.json as { tree?: TreeEntry[] };
  if (!body.tree) throw new Error("unexpected GitHub response");
  return planGstackInstall(body.tree);
}

export async function fetchGstackFile(path: string, sha: string = GSTACK_PINNED_SHA): Promise<string> {
  const res = await requestUrl({
    url: `https://raw.githubusercontent.com/${GSTACK_REPO.owner}/${GSTACK_REPO.repo}/${sha}/${path}`,
  });
  return res.text;
}

export async function writeGstackSkills(
  app: App,
  entries: GstackPlanEntry[],
  fetchText: (path: string) => Promise<string> = fetchGstackFile
): Promise<{ written: number; skipped: number }> {
  const adapter = app.vault.adapter;
  if (!(await adapter.exists(GSTACK_FOLDER))) {
    try { await adapter.mkdir(GSTACK_FOLDER); } catch { /* created concurrently */ }
  }
  let written = 0;
  let skipped = 0;
  for (const entry of entries) {
    try {
      const content = await fetchText(entry.path);
      if (content.length > GSTACK_MAX_SKILL_BYTES) { skipped++; continue; }
      const name = parseSkillName(content);
      if (!name) { skipped++; continue; }
      const dir = `${GSTACK_FOLDER}/${name}`;
      if (!(await adapter.exists(dir))) {
        try { await adapter.mkdir(dir); } catch { /* created concurrently */ }
      }
      const file = `${dir}/SKILL.md`;
      if (await adapter.exists(file)) { skipped++; continue; }
      await adapter.write(file, content);
      written++;
    } catch {
      skipped++;
    }
  }
  return { written, skipped };
}

// ── Secret storage (audit A70) ────────────────────────────────────

interface SecretStorageLike {
  getSecret(id: string): string | null | undefined;
  setSecret(id: string, value: string): void;
}

const SECRET_PREFIX = "ogstack-key-";
const SAVE_DEBOUNCE_MS = 500;
const STATUS_FLASH_MS: Record<"done" | "error", number> = { done: 2500, error: 4000 };

export default class GStackPlugin extends Plugin {
  settings: GStackSettings = { ...DEFAULT_SETTINGS };
  chatStore: ChatStore = new ChatStore(this);
  private skillLoader: SkillLoader | null = null;
  bar: BarChat | null = null;
  private statusIndicator: HTMLElement | null = null;
  private activityState: ActivityState = "idle";
  private activityTimer: ReturnType<typeof setTimeout> | null = null;

  // Single serialized writer for data.json (audit A33).
  private saveChain: Promise<void> = Promise.resolve();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private rawSaveData: (data: unknown) => Promise<void> = async () => undefined;
  // Old versions kept chat sessions in data.json; ChatStore migrates them out of it.
  // Until it has, every write keeps them so nothing is lost.
  private legacyChatSessions: unknown[] | null = null;
  private secretCache = new Map<string, string>();
  private secretBacked = new Set<string>();

  async onload(): Promise<void> {
    this.installSaveGuard();
    await this.loadSettings();

    this.addSettingTab(new GStackSettingTab(this.app, this));
    this.registerView(SIDEBAR_VIEW_TYPE, (leaf) => new OgstackSidebarView(leaf, this));
    this.addRibbonIcon("wand-2", "ogstack", () => this.toggleSidebar());

    const pluginDir = this.manifest.dir ?? `.obsidian/plugins/${this.manifest.id}`;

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
    this.statusIndicator.style.display = "none";
    this.statusIndicator.style.cursor = "pointer";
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
          this.skillLoader?.loadAll();
        }).open();
      },
    });

    this.addCommand({
      id: "manage-skills",
      name: "Manage installed skills",
      callback: () => {
        new ManageSkillsModal(this.app, () => {
          this.skillLoader?.loadAll();
        }, this).open();
      },
    });

    this.addCommand({
      id: "lint-skills",
      name: "Check skills for problems",
      callback: () => { void runSkillLint(this); },
    });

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
      await this.app.vault.create(fileName, GETTING_STARTED_NOTE);
      const file = this.app.vault.getAbstractFileByPath(fileName);
      if (file && "extension" in file) {
        await this.app.workspace.getLeaf(false).openFile(file as TFile);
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
    const preview: InstallPreview = {
      source: `github.com/${GSTACK_REPO.owner}/${GSTACK_REPO.repo} @ ${GSTACK_PINNED_SHA.slice(0, 7)}`,
      folder: GSTACK_FOLDER,
      names: plan.entries.map((e) => e.name),
      skippedCount: plan.skipped,
    };
    new InstallSkillsModal(this.app, preview, (confirmed) => {
      if (confirmed) void this.runGstackInstall(plan);
    }).open();
  }

  private async runGstackInstall(plan: GstackPlan): Promise<void> {
    new Notice(`ogstack: installing ${plan.entries.length} skills…`);
    const { written, skipped } = await writeGstackSkills(this.app, plan.entries);
    this.settings.gstackSkillsWritten = true;
    await this.saveSettings();
    await this.skillLoader?.loadAll();
    new Notice(
      `ogstack: ${written} gstack skill${written === 1 ? "" : "s"} installed to ${GSTACK_FOLDER}/` +
        (skipped > 0 ? ` (${skipped} skipped: already present or failed validation)` : "")
    );
  }

  onunload(): void {
    if (this.activityTimer) clearTimeout(this.activityTimer);
    void this.flushSettings();
    this.skillLoader?.destroy();
    this.bar?.destroy();
  }

  getSkills(): Map<string, Skill> {
    return this.skillLoader?.getRegisteredSkills() ?? new Map();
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
      clearTimeout(this.activityTimer);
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
    this.activityTimer = setTimeout(() => {
      this.activityTimer = null;
      if (this.activityState === state) this.setActivity("idle");
    }, STATUS_FLASH_MS[state]);
  }

  getActivity(): ActivityState {
    return this.activityState;
  }

  showStreamingIndicator(label: string): void {
    if (!this.statusIndicator) return;
    this.statusIndicator.style.display = "";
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
    this.statusIndicator.style.display = "";
    this.statusIndicator.empty();
    this.statusIndicator.createSpan({ cls: `gstack-statusbar-${state}`, text });
  }

  private hideIndicator(): void {
    if (!this.statusIndicator) return;
    this.statusIndicator.style.display = "none";
    this.statusIndicator.empty();
  }

  private async openSidebar(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
    if (existing.length > 0) {
      this.app.workspace.revealLeaf(existing[0]);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (leaf) {
      await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
      this.app.workspace.revealLeaf(leaf);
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

  async openChatWithMessage(message: string): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();
    const notePath = activeFile?.path ?? "";
    const noteTitle = activeFile?.basename ?? "Chat";

    let leaves = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
    if (leaves.length === 0) {
      const leaf = this.app.workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
        this.app.workspace.revealLeaf(leaf);
        leaves = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE);
      }
    }

    const view = leaves[0]?.view as OgstackSidebarView | undefined;
    if (view) {
      await view.openForNote(notePath, noteTitle);
    }

    void message;
  }

  // ── Settings persistence (audit A33, A70) ────────────────────────

  async loadSettings(): Promise<void> {
    const raw = (await this.loadData()) as (Partial<GStackSettings> & { chatSessions?: unknown }) | null;
    this.legacyChatSessions =
      raw && Array.isArray(raw.chatSessions) && raw.chatSessions.length > 0 ? raw.chatSessions : null;
    this.settings = normalizeLegacyScout(migrateSettings(raw));
    // migrateSettings keeps unknown keys; chat sessions must not live on the settings object.
    delete (this.settings as unknown as Record<string, unknown>).chatSessions;
    if (this.hydrateSecrets()) void this.saveSettings();
  }

  // Obsidian's secret storage, when this runtime has it. Absent on older versions.
  private secretStorage(): SecretStorageLike | null {
    const s = (this.app as unknown as { secretStorage?: Partial<SecretStorageLike> }).secretStorage;
    return s && typeof s.getSecret === "function" && typeof s.setSecret === "function"
      ? (s as SecretStorageLike)
      : null;
  }

  usesSecretStorage(): boolean {
    return this.secretStorage() !== null;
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

  // Fill in-memory keys from secret storage. Returns true when keys found in
  // data.json were moved into storage, so the caller should save to scrub the file.
  private hydrateSecrets(): boolean {
    const store = this.secretStorage();
    if (!store) return false;
    let migrated = false;
    for (const slot of this.secretSlots()) {
      try {
        const stored = store.getSecret(slot.id);
        if (typeof stored === "string" && stored !== "") {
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
    const store = this.secretStorage();
    const apiKeys: Record<string, string> = { ...this.settings.apiKeys } as Record<string, string>;
    let scoutApiKey = this.settings.scoutApiKey;
    if (store) {
      for (const slot of this.secretSlots()) {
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
    }
    out.apiKeys = apiKeys;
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
      clearTimeout(this.saveTimer);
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
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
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
