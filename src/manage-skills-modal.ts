import { App, Modal, Notice } from "obsidian";
import { BUILTIN_SKILL_FILES } from "./builtin-skills";
import {
  CUSTOM_SKILLS_FOLDER,
  listSkillFiles,
  parseSKILL,
  resolveDuplicates,
  SkillSettingsHost,
} from "./skill-loader";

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

export class ManageSkillsModal extends Modal {
  private onChanged: () => void;
  private host: SkillSettingsHost | undefined;
  private confirmingPath: string | null = null;
  private renderToken = 0;

  constructor(app: App, onChanged: () => void, host?: SkillSettingsHost) {
    super(app);
    this.onChanged = onChanged;
    this.host = host;
  }

  async onOpen(): Promise<void> {
    this.confirmingPath = null;
    await this.render();
  }

  // The only place the modal draws. Every state change (delete, enable/disable,
  // confirm prompts) updates state and calls this again.
  private async render(): Promise<void> {
    const token = ++this.renderToken;
    const skills = await this.scan();
    if (token !== this.renderToken) return; // a newer render superseded this one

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
    info.createEl("div", { text: skill.description, cls: "gstack-manage-skills-desc-line" });
    info.createEl("div", { text: skill.filePath, cls: "gstack-manage-skills-path" });
    if (skill.source) {
      info.createEl("div", { text: `Source: ${skill.source}`, cls: "gstack-manage-skills-path" });
    }
    if (skill.shadowed && skill.shadowedBy) {
      info.createEl("div", {
        text: `Ignored: the name "${skill.name}" is already used by ${skill.shadowedBy}. Rename it in the frontmatter to load both.`,
        cls: "gstack-manage-skills-path",
      });
    } else if (skill.duplicates.length > 0) {
      info.createEl("div", {
        text: `Also declared by: ${skill.duplicates.join(", ")}`,
        cls: "gstack-manage-skills-path",
      });
    }

    if (this.confirmingPath === skill.filePath) {
      // In-modal confirm step (replaces the native confirm() dialog).
      const target = skill.folderPath ?? skill.filePath;
      info.createEl("div", {
        text: `Delete "${skill.name}"? This removes ${target} from your vault and can't be undone from inside ogstack.`,
        cls: "gstack-manage-skills-desc-line",
      });
      const actions = row.createDiv({ cls: "gstack-manage-skills-actions" });
      const yes = actions.createEl("button", { text: "Confirm delete", cls: "gstack-manage-skills-btn mod-warning" });
      yes.setAttribute("aria-label", `Confirm delete ${skill.name}`);
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        await this.deleteSkill(skill);
        this.confirmingPath = null;
        await this.render();
      });
      const no = actions.createEl("button", { text: "Cancel", cls: "gstack-manage-skills-btn" });
      no.addEventListener("click", async () => {
        this.confirmingPath = null;
        await this.render();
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
      toggleBtn.addEventListener("click", async () => {
        toggleBtn.disabled = true;
        await this.setDisabled(skill.name, !isDisabled);
        await this.render();
      });
    }

    const openBtn = actions.createEl("button", { text: "Open", cls: "gstack-manage-skills-btn" });
    openBtn.setAttribute("aria-label", `Open ${skill.name} SKILL.md`);
    openBtn.addEventListener("click", () => {
      // openLinkText opens by path relative to vault
      this.app.workspace.openLinkText(skill.filePath, "", true);
      this.close();
    });

    const delBtn = actions.createEl("button", { text: "Delete", cls: "gstack-manage-skills-btn mod-warning" });
    delBtn.setAttribute("aria-label", `Delete ${skill.name}`);
    delBtn.addEventListener("click", async () => {
      this.confirmingPath = skill.filePath;
      await this.render();
    });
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
    this.renderToken++; // drop any in-flight render
    this.contentEl.empty();
  }
}
