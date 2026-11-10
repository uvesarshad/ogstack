import { App, Modal, Notice } from "obsidian";
import { BUILTIN_SKILL_FILES } from "./builtin-skills";
import {
  CUSTOM_SKILLS_FOLDER,
  listSkillFiles,
  parseSKILL,
  resolveDuplicates,
  SkillSettingsHost,
} from "./skill-loader";
import { applySkillUpdate, checkSkillUpdate, defaultUpdateDeps, UpdateAvailable, UpdateCheck, UpdateDeps } from "./skills/update";
import { findManifestFor, ManifestRef, SkillManifest } from "./skills/manifest";

const AGENT_FOLDER = CUSTOM_SKILLS_FOLDER;

export interface InstalledSkill {
  // Vault path to the SKILL.md (or flat skill .md)
  filePath: string;
  // The skill's own folder, removed on delete. null when deleting must remove only the
  // file: flat skills, a SKILL.md sitting directly in _agent/, or a folder that also
  // holds other skills.
  folderPath: string | null;
  name: string;
  description: string;
  agent: boolean;
  version?: string;
  source?: string;
  // Folder the skill is organised under ("_agent" for top-level skills).
  group: string;
  // Other paths declaring the same name (empty when unique).
  duplicates: string[];
  // True when this file loses to another path (or a built-in) and is not loaded.
  shadowed: boolean;
  shadowedBy: string | null;
}

function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

// What the update panel of one row is showing. Nothing is written until the user presses
// the apply button on a "result" view whose check found an update.
type UpdateView =
  | { kind: "checking" }
  | { kind: "result"; result: UpdateCheck }
  | { kind: "applying" }
  | { kind: "done"; message: string };

export class ManageSkillsModal extends Modal {
  private onChanged: () => void;
  private host: SkillSettingsHost | undefined;
  private updateDeps: UpdateDeps;
  private confirmingPath: string | null = null;
  private renderToken = 0;
  private closed = false;
  // Skills that were installed with a manifest (source repo + path + hash), by file path.
  private manifestRefs = new Map<string, ManifestRef>();
  private updateViews = new Map<string, UpdateView>();

  constructor(app: App, onChanged: () => void, host?: SkillSettingsHost, updateDeps: Partial<UpdateDeps> = {}) {
    super(app);
    this.onChanged = onChanged;
    this.host = host;
    this.updateDeps = { ...defaultUpdateDeps, ...updateDeps };
  }

  async onOpen(): Promise<void> {
    this.closed = false;
    this.confirmingPath = null;
    this.updateViews.clear();
    await this.render();
  }

  // The only place the modal draws. Every state change (delete, enable/disable,
  // confirm prompts) updates state and calls this again.
  private async render(): Promise<void> {
    const token = ++this.renderToken;
    const skills = await this.scan();
    const refs = await this.loadManifestRefs(skills);
    if (token !== this.renderToken) return; // a newer render superseded this one
    this.manifestRefs = refs;

    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("gstack-manage-skills-modal");
    contentEl.createEl("h2", { text: "Installed skills" });
    contentEl.createEl("p", {
      text: `Custom skills under ${AGENT_FOLDER}/. Built-in skills (research, plan, etc.) aren't listed — they're embedded in the plugin.`,
      cls: "gstack-manage-skills-desc",
    });

    const status = contentEl.createEl("p", { cls: "gstack-manage-skills-status" });
    const listEl = contentEl.createDiv({ cls: "gstack-manage-skills-list" });

    if (skills.length === 0) {
      status.textContent = `No custom skills installed. Drop a SKILL.md into ${AGENT_FOLDER}/ or import one via "ogstack: Import skill from GitHub".`;
      return;
    }
    const disabled = this.disabledSet();
    const offCount = skills.filter((s) => disabled.has(s.name)).length;
    status.textContent = `${skills.length} skill${skills.length === 1 ? "" : "s"}` + (offCount > 0 ? ` · ${offCount} disabled` : "");

    // Group by source folder: top-level skills first, then bundles alphabetically.
    const groups = new Map<string, InstalledSkill[]>();
    for (const s of skills) {
      const list = groups.get(s.group) ?? [];
      list.push(s);
      groups.set(s.group, list);
    }
    const groupNames = [...groups.keys()].sort((a, b) => {
      if (a === AGENT_FOLDER) return -1;
      if (b === AGENT_FOLDER) return 1;
      return a.localeCompare(b);
    });
    for (const g of groupNames) {
      const label = g === AGENT_FOLDER ? `${AGENT_FOLDER}/` : `${g}/`;
      listEl.createEl("h4", { text: label, cls: "gstack-manage-skills-group" });
      for (const skill of groups.get(g) ?? []) this.renderRow(listEl, skill, disabled.has(skill.name));
    }
  }

  private renderRow(parent: HTMLElement, skill: InstalledSkill, isDisabled: boolean): void {
    const row = parent.createDiv({ cls: "gstack-manage-skills-item" });
    const info = row.createDiv({ cls: "gstack-manage-skills-info" });
    const nameEl = info.createDiv({ cls: "gstack-manage-skills-name" });
    nameEl.createSpan({ text: skill.name });
    if (skill.agent) nameEl.createSpan({ text: " agent", cls: "gstack-manage-skills-tag" });
    if (skill.version) nameEl.createSpan({ text: ` v${skill.version}`, cls: "gstack-manage-skills-tag" });
    if (isDisabled) nameEl.createSpan({ text: " disabled", cls: "gstack-manage-skills-tag" });
    if (skill.shadowed) {
      nameEl.createSpan({ text: " not loaded", cls: "gstack-manage-skills-tag" });
    } else if (skill.duplicates.length > 0) {
      nameEl.createSpan({ text: " duplicate name", cls: "gstack-manage-skills-tag" });
    }
    info.createDiv({ text: skill.description, cls: "gstack-manage-skills-desc-line" });
    info.createDiv({ text: skill.filePath, cls: "gstack-manage-skills-path" });
    if (skill.source) {
      info.createDiv({ text: `Source: ${skill.source}`, cls: "gstack-manage-skills-path" });
    }
    if (skill.shadowed && skill.shadowedBy) {
      info.createDiv({
        text: `Ignored: the name "${skill.name}" is already used by ${skill.shadowedBy}. Rename it in the frontmatter to load both.`,
        cls: "gstack-manage-skills-path",
      });
    } else if (skill.duplicates.length > 0) {
      info.createDiv({
        text: `Also declared by: ${skill.duplicates.join(", ")}`,
        cls: "gstack-manage-skills-path",
      });
    }

    const ref = this.manifestRefs.get(skill.filePath);
    const view = this.updateViews.get(skill.filePath);
    if (ref && view && this.confirmingPath !== skill.filePath) {
      this.renderUpdatePanel(row, info, skill, ref, view);
      return;
    }

    if (this.confirmingPath === skill.filePath) {
      // In-modal confirm step (replaces the native confirm() dialog).
      const target = skill.folderPath ?? skill.filePath;
      info.createDiv({
        text: `Delete "${skill.name}"? This removes ${target} from your vault and can't be undone from inside ogstack.`,
        cls: "gstack-manage-skills-desc-line",
      });
      const actions = row.createDiv({ cls: "gstack-manage-skills-actions" });
      const yes = actions.createEl("button", { text: "Confirm delete", cls: "gstack-manage-skills-btn mod-warning" });
      yes.setAttribute("aria-label", `Confirm delete ${skill.name}`);
      yes.addEventListener("click", () => {
        void (async () => {
          yes.disabled = true;
          await this.deleteSkill(skill);
          this.confirmingPath = null;
          await this.render();
        })();
      });
      const no = actions.createEl("button", { text: "Cancel", cls: "gstack-manage-skills-btn" });
      no.addEventListener("click", () => {
        void (async () => {
          this.confirmingPath = null;
          await this.render();
        })();
      });
      return;
    }

    const actions = row.createDiv({ cls: "gstack-manage-skills-actions" });

    if (this.host) {
      const toggleBtn = actions.createEl("button", {
        text: isDisabled ? "Enable" : "Disable",
        cls: "gstack-manage-skills-btn",
      });
      toggleBtn.setAttribute("aria-label", `${isDisabled ? "Enable" : "Disable"} ${skill.name}`);
      toggleBtn.addEventListener("click", () => {
        void (async () => {
          toggleBtn.disabled = true;
          await this.setDisabled(skill.name, !isDisabled);
          await this.render();
        })();
      });
    }

    if (ref) {
      const checkBtn = actions.createEl("button", { text: "Check for updates", cls: "gstack-manage-skills-btn" });
      checkBtn.setAttribute("aria-label", `Check for updates to ${skill.name}`);
      checkBtn.addEventListener("click", () => { void this.runCheck(skill, ref); });
    }

    const openBtn = actions.createEl("button", { text: "Open", cls: "gstack-manage-skills-btn" });
    openBtn.setAttribute("aria-label", `Open ${skill.name} SKILL.md`);
    openBtn.addEventListener("click", () => {
      // openLinkText opens by path relative to vault
      void this.app.workspace.openLinkText(skill.filePath, "", true);
      this.close();
    });

    const delBtn = actions.createEl("button", { text: "Delete", cls: "gstack-manage-skills-btn mod-warning" });
    delBtn.setAttribute("aria-label", `Delete ${skill.name}`);
    delBtn.addEventListener("click", () => {
      void (async () => {
        this.confirmingPath = skill.filePath;
        await this.render();
      })();
    });
  }

  // Which skills have a manifest entry. Manifests are read once per folder per render.
  private async loadManifestRefs(skills: InstalledSkill[]): Promise<Map<string, ManifestRef>> {
    const out = new Map<string, ManifestRef>();
    const cache = new Map<string, SkillManifest | null>();
    for (const s of skills) {
      try {
        const ref = await findManifestFor(this.app.vault.adapter, s.filePath, cache);
        if (ref) out.set(s.filePath, ref);
      } catch {
        // a bad manifest just means no update button
      }
    }
    return out;
  }

  private async runCheck(skill: InstalledSkill, ref: ManifestRef): Promise<void> {
    this.updateViews.set(skill.filePath, { kind: "checking" });
    await this.render();
    const result = await checkSkillUpdate(this.app, ref, this.updateDeps);
    if (this.closed) return;
    this.updateViews.set(skill.filePath, { kind: "result", result });
    await this.render();
  }

  private async runApply(skill: InstalledSkill, ref: ManifestRef, update: UpdateAvailable): Promise<void> {
    this.updateViews.set(skill.filePath, { kind: "applying" });
    await this.render();
    try {
      await applySkillUpdate(this.app, ref, update, this.updateDeps);
      if (this.closed) return;
      this.updateViews.set(skill.filePath, {
        kind: "done",
        message: `Updated to commit ${update.commit.slice(0, 7)}.`,
      });
      this.onChanged();
    } catch (err) {
      if (this.closed) return;
      this.updateViews.set(skill.filePath, {
        kind: "result",
        result: { kind: "error", message: `could not update: ${(err as Error).message}` },
      });
    }
    await this.render();
  }

  private renderUpdatePanel(
    row: HTMLElement,
    info: HTMLElement,
    skill: InstalledSkill,
    ref: ManifestRef,
    view: UpdateView
  ): void {
    const panel = info.createDiv({ cls: "gstack-manage-skills-update" });
    const actions = row.createDiv({ cls: "gstack-manage-skills-actions" });
    const close = (label: string): void => {
      const b = actions.createEl("button", { text: label, cls: "gstack-manage-skills-btn" });
      b.addEventListener("click", () => {
        void (async () => {
          this.updateViews.delete(skill.filePath);
          await this.render();
        })();
      });
    };

    if (view.kind === "checking") {
      panel.createDiv({ text: "Checking GitHub…", cls: "gstack-manage-skills-desc-line" });
      return;
    }
    if (view.kind === "applying") {
      panel.createDiv({ text: "Updating…", cls: "gstack-manage-skills-desc-line" });
      return;
    }
    if (view.kind === "done") {
      panel.createDiv({ text: view.message, cls: "gstack-manage-skills-desc-line" });
      close("Done");
      return;
    }

    const r = view.result;
    if (r.kind === "available") {
      panel.createDiv({
        text: `Update available: commit ${ref.entry.commit.slice(0, 7)} to ${r.commit.slice(0, 7)} (+${r.added} -${r.removed} lines). Review the changes; nothing is written until you confirm.`,
        cls: "gstack-manage-skills-desc-line",
      });
      if (r.locallyEdited) {
        panel.createDiv({
          text: "Warning: you have edited this skill since it was installed. Updating replaces your edits with the downloaded version.",
          cls: "gstack-manage-skills-warning",
        });
      }
      const pre = panel.createEl("pre", { cls: "gstack-manage-skills-diff" });
      for (const line of r.diff.split("\n")) {
        const kind = line.startsWith("@@") ? "hunk" : line.startsWith("+++") || line.startsWith("---") ? "meta"
          : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "ctx";
        pre.createDiv({ text: line, cls: `gstack-diff-line gstack-diff-${kind}` });
      }
      const apply = actions.createEl("button", {
        text: r.locallyEdited ? "Overwrite my edits and update" : "Apply update",
        cls: r.locallyEdited ? "gstack-manage-skills-btn mod-warning" : "gstack-manage-skills-btn mod-cta",
      });
      apply.setAttribute("aria-label", `Apply update to ${skill.name}`);
      apply.addEventListener("click", () => {
        void (async () => {
          apply.disabled = true;
          await this.runApply(skill, ref, r);
        })();
      });
      close("Cancel");
      return;
    }

    let msg: string;
    if (r.kind === "up-to-date") {
      msg = `Up to date with commit ${r.commit.slice(0, 7)}.` + (r.locallyEdited ? " (Your copy has been edited, but it matches that version.)" : "");
    } else if (r.kind === "no-target") {
      msg = "This skill's source has no pinned version to compare against, so there is nothing to update to.";
    } else if (r.kind === "missing-upstream") {
      msg = `The skill no longer exists at commit ${r.commit.slice(0, 7)} upstream. Your copy was left alone.`;
    } else {
      msg = `Could not check: ${r.message}`;
    }
    panel.createDiv({ text: msg, cls: "gstack-manage-skills-desc-line" });
    close("Close");
  }

  private disabledSet(): Set<string> {
    const list = this.host?.settings?.disabledSkills;
    return new Set(Array.isArray(list) ? list : []);
  }

  private async setDisabled(name: string, off: boolean): Promise<void> {
    if (!this.host) return;
    const next = this.disabledSet();
    if (off) next.add(name);
    else next.delete(name);
    this.host.settings.disabledSkills = [...next].sort();
    try {
      await this.host.saveSettings?.();
    } catch (err) {
      new Notice(`ogstack: could not save the skill setting — ${(err as Error).message}`);
    }
    this.onChanged();
  }

  // Lists every skill the loader would see: nested bundles included, to the loader's depth.
  async scan(): Promise<InstalledSkill[]> {
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(AGENT_FOLDER))) return [];

    const paths = await listSkillFiles(this.app);
    const parsed: Array<{ path: string; name: string; description: string; agent: boolean; version?: string; source?: string }> = [];
    for (const filePath of paths) {
      try {
        const content = await adapter.read(filePath);
        const skill = parseSKILL(content, filePath);
        if (!skill) continue;
        parsed.push({
          path: filePath,
          name: skill.name,
          description: skill.description,
          agent: skill.agent,
          version: skill.version,
          source: skill.source,
        });
      } catch {
        // unreadable file: skip
      }
    }

    const { collisions } = resolveDuplicates(parsed);
    const builtinNames = new Set<string>();
    for (const b of BUILTIN_SKILL_FILES) {
      const s = parseSKILL(b.content, b.name);
      if (s) builtinNames.add(s.name);
    }

    const out: InstalledSkill[] = [];
    for (const p of parsed) {
      const paths = collisions.get(p.name) ?? [];
      const winner = paths[0];
      const conflictsBuiltin = builtinNames.has(p.name);
      const shadowed = conflictsBuiltin || (paths.length > 1 && winner !== p.path);
      const shadowedBy = conflictsBuiltin ? "a built-in skill" : shadowed ? winner : null;

      // Delete only this skill's own folder, never a shared parent: the folder must sit
      // below _agent/ and must not contain any other skill.
      let folderPath: string | null = null;
      if (basename(p.path).toLowerCase() === "skill.md") {
        const dir = dirname(p.path);
        const sharesFolder = parsed.some((o) => o.path !== p.path && o.path.startsWith(dir + "/"));
        if (dir !== AGENT_FOLDER && dir.startsWith(AGENT_FOLDER + "/") && !sharesFolder) folderPath = dir;
      }
      const container = dirname(folderPath ?? p.path);
      out.push({
        filePath: p.path,
        folderPath,
        name: p.name,
        description: p.description,
        agent: p.agent,
        version: p.version,
        source: p.source,
        group: container,
        duplicates: paths.filter((x) => x !== p.path),
        shadowed,
        shadowedBy,
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name) || a.filePath.localeCompare(b.filePath));
    return out;
  }

  private async deleteSkill(skill: InstalledSkill): Promise<void> {
    const adapter = this.app.vault.adapter;
    try {
      if (skill.folderPath) {
        // Remove the skill's own folder (SKILL.md + any assets) so there is no stray
        // empty directory. scan() only sets folderPath to a folder that holds no other skill.
        await adapter.rmdir(skill.folderPath, true);
      } else {
        await adapter.remove(skill.filePath);
      }
      new Notice(`ogstack: deleted ${skill.name}`);
      this.onChanged();
    } catch (err) {
      new Notice(`ogstack: could not delete ${skill.name} — ${(err as Error).message}`);
    }
  }

  onClose(): void {
    this.closed = true;
    this.renderToken++; // drop any in-flight render
    this.contentEl.empty();
  }
}
