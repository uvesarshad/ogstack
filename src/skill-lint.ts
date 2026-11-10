import { App, Modal, Notice } from "obsidian";
import { BUILTIN_SKILL_FILES } from "./builtin-skills";
import {
  CUSTOM_SKILLS_FOLDER,
  diagnoseFrontmatter,
  FrontmatterProblem,
  hasEmptyToolSet,
  isSafeSkillName,
  listSkillFiles,
  parseSKILL,
  resolveDuplicates,
  unknownToolNames,
} from "./skill-loader";

// AGENT SEE: docs/modules/skill-system.md (Skill lint).

export type LintSeverity = "error" | "warning" | "info";

export type LintCode =
  | "unreadable"
  | "no-frontmatter"
  | "invalid-yaml"
  | "missing-name"
  | "missing-description"
  | "unsafe-name"
  | "missing-vault-context"
  | "unknown-tools"
  | "empty-tool-set"
  | "duplicate-name"
  | "builtin-conflict";

export interface LintIssue {
  path: string;
  skill?: string;
  severity: LintSeverity;
  code: LintCode;
  message: string;
}

const PROBLEM_MESSAGES: Record<FrontmatterProblem, { code: LintCode; message: string }> = {
  "no-frontmatter": {
    code: "no-frontmatter",
    message: "No frontmatter block: the file must start with a --- line and close it with another ---.",
  },
  "invalid-yaml": {
    code: "invalid-yaml",
    message: "The frontmatter is not valid YAML (bad key, unterminated quote, unclosed list or duplicate key).",
  },
  "missing-name": { code: "missing-name", message: "Frontmatter is missing the required `name`." },
  "missing-description": { code: "missing-description", message: "Frontmatter is missing the required `description`." },
};

// Accepts the App or the plugin (anything with an `.app`).
function resolveApp(target: App | { app: App }): App {
  return "app" in target && target.app ? target.app : (target as App);
}

// Check every skill file under _agent/ without loading anything. Returns issues
// ordered errors first, then warnings, then info.
export async function lintSkills(target: App | { app: App }): Promise<LintIssue[]> {
  const app = resolveApp(target);
  const issues: LintIssue[] = [];
  if (!(await app.vault.adapter.exists(CUSTOM_SKILLS_FOLDER))) return issues;

  const builtinNames = new Set<string>();
  for (const b of BUILTIN_SKILL_FILES) {
    const s = parseSKILL(b.content, b.name);
    if (s) builtinNames.add(s.name);
  }

  const parsed: Array<{ name: string; path: string }> = [];
  for (const path of await listSkillFiles(app)) {
    let content: string;
    try {
      content = await app.vault.adapter.read(path);
    } catch (e) {
      issues.push({ path, severity: "error", code: "unreadable", message: `Could not read the file: ${(e as Error).message}` });
      continue;
    }

    const problems = diagnoseFrontmatter(content);
    for (const p of problems) {
      const { code, message } = PROBLEM_MESSAGES[p];
      issues.push({ path, severity: "error", code, message });
    }
    if (problems.length > 0) continue;

    const skill = parseSKILL(content, path);
    if (!skill) continue;
    parsed.push({ name: skill.name, path });

    if (!isSafeSkillName(skill.name)) {
      issues.push({
        path, skill: skill.name, severity: "error", code: "unsafe-name",
        message: `The name "${skill.name}" is not a safe command id (letters, digits, - and _, max 40, starting with a letter or digit); the skill will not load.`,
      });
    }
    if (!skill.systemPrompt.includes("{{VAULT_CONTEXT}}")) {
      issues.push({
        path, skill: skill.name, severity: "info", code: "missing-vault-context",
        message: "No {{VAULT_CONTEXT}} placeholder: note context is appended after the prompt instead of placed where you want it.",
      });
    }
    if (hasEmptyToolSet(skill)) {
      issues.push({
        path, skill: skill.name, severity: "error", code: "empty-tool-set",
        message: `allowed-tools (${(skill.allowedTools ?? []).join(", ")}) match no ogstack tool, so the skill runs with no tools.`,
      });
    } else {
      const unknown = unknownToolNames(skill);
      if (unknown.length > 0) {
        issues.push({
          path, skill: skill.name, severity: "warning", code: "unknown-tools",
          message: `allowed-tools has names that are not ogstack tools and are ignored: ${unknown.join(", ")}.`,
        });
      }
    }
  }

  const { collisions } = resolveDuplicates(parsed);
  for (const [name, paths] of collisions) {
    for (const path of paths.slice(1)) {
      issues.push({
        path, skill: name, severity: "error", code: "duplicate-name",
        message: `The name "${name}" is also used by ${paths[0]}, which wins; this file is ignored.`,
      });
    }
  }
  for (const p of parsed) {
    if (builtinNames.has(p.name)) {
      issues.push({
        path: p.path, skill: p.name, severity: "error", code: "builtin-conflict",
        message: `The name "${p.name}" is used by a built-in skill; this file is ignored. Rename it in the frontmatter.`,
      });
    }
  }

  const rank: Record<LintSeverity, number> = { error: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.path.localeCompare(b.path));
}

export function formatLintReport(issues: LintIssue[]): string {
  if (issues.length === 0) return "ogstack: no skill problems found.";
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  const head = `ogstack skill lint: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}, ${issues.length - errors - warnings} note${issues.length - errors - warnings === 1 ? "" : "s"}`;
  return [head, ...issues.map((i) => `${i.severity.toUpperCase()} ${i.path}: ${i.message}`)].join("\n");
}

export class SkillLintModal extends Modal {
  private issues: LintIssue[];

  constructor(app: App, issues: LintIssue[]) {
    super(app);
    this.issues = issues;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("gstack-manage-skills-modal");
    contentEl.createEl("h2", { text: "Skill check" });
    if (this.issues.length === 0) {
      contentEl.createEl("p", { text: "No skill problems found.", cls: "gstack-manage-skills-status" });
      return;
    }
    contentEl.createEl("p", {
      text: formatLintReport(this.issues).split("\n")[0],
      cls: "gstack-manage-skills-status",
    });
    const list = contentEl.createDiv({ cls: "gstack-manage-skills-list" });
    for (const issue of this.issues) {
      const row = list.createDiv({ cls: "gstack-manage-skills-item" });
      const info = row.createDiv({ cls: "gstack-manage-skills-info" });
      const nameEl = info.createDiv({ cls: "gstack-manage-skills-name" });
      nameEl.createSpan({ text: issue.skill ?? issue.path });
      nameEl.createSpan({ text: ` ${issue.severity}`, cls: "gstack-manage-skills-tag" });
      info.createEl("div", { text: issue.message, cls: "gstack-manage-skills-desc-line" });
      info.createEl("div", { text: issue.path, cls: "gstack-manage-skills-path" });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// Command entry point: lint and show the report. Falls back to a Notice if the modal fails.
export async function runSkillLint(target: App | { app: App }): Promise<LintIssue[]> {
  const app = resolveApp(target);
  const issues = await lintSkills(app);
  try {
    new SkillLintModal(app, issues).open();
  } catch {
    new Notice(formatLintReport(issues), 15000);
  }
  return issues;
}
