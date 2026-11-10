import { App, Modal, requestUrl } from "obsidian";
import { hasEmptyToolSet, isSafeSkillName, parseSKILL, Skill, unknownToolNames } from "./skill-loader";

const AGENT_FOLDER = "_agent";

// Skill names become path segments under _agent/. isSafeSkillName (shared with the
// folder loader) restricts them to a safe charset so a malicious frontmatter value
// like "../../.obsidian/plugins/ogstack/data" can't overwrite arbitrary files.
export { isSafeSkillName };

// File basenames (case-insensitive) to skip when scanning a repo
const SKIP_BASENAMES = new Set([
  "readme", "license", "licence", "contributing", "changelog",
  "code_of_conduct", "security", "support", "authors", "notice",
  "history", "todo", "roadmap",
]);

function githubUrlToRaw(url: string): string | null {
  const blobMatch = url.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/(.+)$/);
  if (blobMatch) return `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}`;
  if (url.startsWith("https://raw.githubusercontent.com/")) return url;
  return null;
}

function repoOwnerFromUrl(url: string): string | null {
  const m = url.match(/github\.com\/([^/]+\/[^/]+?)(?:\.git)?(?:[/?#]|$)/);
  if (!m) return null;
  return m[1];
}

// Classify the pasted URL so the single "Import" button can route to the
// right path. A repo root URL (no /blob/, optionally with .git) routes to
// scanRepo; a single-file URL routes to the single-file preview.
export type GhUrlKind = "file" | "repo" | "unknown";
export function classifyGithubUrl(url: string): GhUrlKind {
  if (!url) return "unknown";
  if (githubUrlToRaw(url)) return "file";
  if (repoOwnerFromUrl(url)) return "repo";
  return "unknown";
}

function isLikelySkillPath(path: string): boolean {
  const filename = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const basename = filename.replace(/\.md$/, "");
  if (SKIP_BASENAMES.has(basename)) return false;
  if (filename === "skill.md") return true;
  return filename.endsWith(".md");
}

interface TreeEntry { path: string; type: string; }

interface DiscoveredSkill {
  path: string;
  name: string;
  description: string;
  rawContent: string;
}

// Most .md files a repo scan will fetch. Candidates beyond this are skipped (SKILL.md
// files are scanned first) so a large repo cannot keep the dialog busy indefinitely.
export const SCAN_CAP = 100;

// Percent-encode each path segment, keeping the "/" separators.
export function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

// Names of the vault tools a skill may call that can change notes.
const WRITE_TOOLS = new Set(["write_note", "append_note"]);

export class ImportSkillModal extends Modal {
  private onImported: () => void;
  private scanCancelled = false;
  private closed = false;
  private timers: Array<number> = [];
  // Set when the last repo scan stopped at SCAN_CAP; shown in the status line.
  private lastScanNote = "";

  constructor(app: App, onImported: () => void) {
    super(app);
    this.onImported = onImported;
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  onOpen(): void {
    const { contentEl } = this;
    this.closed = false;
    contentEl.addClass("gstack-import-modal");

    contentEl.createEl("h2", { text: "Import skills" });
    contentEl.createEl("p", {
      text: "Paste a GitHub repo URL to scan and pick skills, a single-file URL (…/blob/…) to import one skill directly, or use the local picker to upload SKILL.md files from disk.",
      cls: "gstack-import-desc",
    });

    const urlInput = contentEl.createEl("input", {
      cls: "gstack-import-url",
      attr: { type: "text", placeholder: "https://github.com/user/repo  or  …/blob/main/skill.md" },
    });
    urlInput.type = "text";

    const status = contentEl.createEl("p", { cls: "gstack-import-status" });
    const previewEl = contentEl.createDiv({ cls: "gstack-import-preview" });

    const btnRow = contentEl.createDiv({ cls: "gstack-import-btn-row" });
    const btnImport = btnRow.createEl("button", { text: "Import", cls: "gstack-import-btn mod-cta" });

    // Local file picker — alternative to GitHub for users who already have
    // SKILL.md files on disk (the repo got 404, manual download, vendored, …).
    const btnPickFiles = btnRow.createEl("button", { text: "Import local files…", cls: "gstack-import-btn" });
    btnPickFiles.title = "Pick one or more SKILL.md files from disk";
    const btnCancelScan = btnRow.createEl("button", { text: "Cancel scan", cls: "gstack-import-btn" });
    btnCancelScan.classList.add("gstack-hidden");
    const fileInput = btnRow.createEl("input", {
      attr: { type: "file", multiple: "true", accept: ".md,text/markdown" },
      cls: "gstack-hidden",
    });
    fileInput.type = "file";
    btnPickFiles.addEventListener("click", () => fileInput.click());
    btnCancelScan.addEventListener("click", () => { this.scanCancelled = true; });

    const setStatus = (msg: string): void => { status.textContent = msg; };
    const showCancel = (on: boolean): void => {
      btnCancelScan.classList.toggle("gstack-hidden", !on);
    };

    const updateBtnLabel = (): void => {
      const kind = classifyGithubUrl(urlInput.value.trim());
      btnImport.textContent =
        kind === "file" ? "Import this file" :
        kind === "repo" ? "Scan repo for skills" :
        "Import";
    };
    urlInput.addEventListener("input", updateBtnLabel);

    fileInput.addEventListener("change", () => {
      void (async () => {
        const files = Array.from(fileInput.files ?? []);
        if (files.length === 0) return;
        btnImport.disabled = true;
        btnPickFiles.disabled = true;
        previewEl.empty();
        setStatus(`Reading ${files.length} file${files.length === 1 ? "" : "s"}…`);
        try {
          const imported = await this.importLocalFiles(files, previewEl);
          if (imported.cancelled) {
            setStatus("Cancelled — nothing was imported.");
          } else if (imported.ok === 0 && imported.errors.length > 0) {
            setStatus(`No skills imported. ${imported.errors[0]}`);
          } else {
            const tail = imported.errors.length > 0 ? ` · ${imported.errors.length} skipped` : "";
            setStatus(`✓ Imported ${imported.ok} skill${imported.ok === 1 ? "" : "s"} → ${AGENT_FOLDER}/${tail}`);
            if (imported.ok > 0) this.onImported();
            if (imported.errors.length === 0) this.later(() => this.close(), 1800);
          }
          if (imported.errors.length > 0) {
            // Render the rejected list so the user can see WHY a file didn't import.
            const errList = previewEl.createDiv({ cls: "gstack-import-error-list" });
            errList.createDiv({ text: "Skipped files:", cls: "gstack-import-error-header" });
            for (const e of imported.errors) errList.createDiv({ text: `• ${e}`, cls: "gstack-import-error-item" });
          }
        } finally {
          btnImport.disabled = false;
          btnPickFiles.disabled = false;
          fileInput.value = "";  // allow re-picking the same file after a fix
        }
      })();
    });

    btnImport.addEventListener("click", () => {
      void (async () => {
        const url = urlInput.value.trim();
        if (!url) { setStatus("Paste a GitHub URL first."); return; }

        const kind = classifyGithubUrl(url);
        if (kind === "unknown") {
          setStatus("Error: Not a recognized GitHub URL. Expected https://github.com/owner/repo or …/blob/branch/path.md");
          return;
        }

        btnImport.disabled = true;
        previewEl.empty();

        if (kind === "file") {
          setStatus("Fetching…");
          try {
            const fetched = await this.fetchSkillFile(url);
            if (this.closed) return;
            setStatus("Review the skill below, then confirm the import.");
            await this.renderSinglePreview(previewEl, fetched, setStatus, () => { btnImport.disabled = false; });
          } catch (e: unknown) {
            setStatus(`Error: ${(e as Error).message}`);
            btnImport.disabled = false;
          }
          return;
        }

        // repo
        setStatus("Fetching repo tree…");
        this.scanCancelled = false;
        showCancel(true);
        try {
          const skills = await this.scanRepo(url, setStatus);
          if (this.closed) return;
          if (skills.length === 0) {
            setStatus(
              (this.scanCancelled ? "Scan cancelled. " : "") +
                "No valid skill files found (looked for .md files with name + description frontmatter)." +
                this.lastScanNote
            );
            btnImport.disabled = false;
            return;
          }
          setStatus(
            `${this.scanCancelled ? "Scan cancelled — " : ""}Found ${skills.length} skill${skills.length === 1 ? "" : "s"} — select which to import:` +
              this.lastScanNote
          );
          await this.renderPreview(previewEl, skills, setStatus);
          btnImport.disabled = false;
        } catch (e: unknown) {
          setStatus(`Error: ${(e as Error).message}`);
          btnImport.disabled = false;
        } finally {
          showCancel(false);
        }
      })();
    });
  }

  // In-modal yes/no step (native confirm() is blocked or ugly in Obsidian).
  private askConfirm(container: HTMLElement, message: string, confirmLabel: string): Promise<boolean> {
    return new Promise((resolve) => {
      const box = container.createDiv({ cls: "gstack-import-confirm" });
      box.createDiv({ text: message, cls: "gstack-import-error-header" });
      const row = box.createDiv({ cls: "gstack-import-actions" });
      const yes = row.createEl("button", { text: confirmLabel, cls: "gstack-import-btn mod-cta" });
      const no = row.createEl("button", { text: "Cancel", cls: "gstack-import-btn" });
      yes.addEventListener("click", () => { box.remove(); resolve(true); });
      no.addEventListener("click", () => { box.remove(); resolve(false); });
    });
  }

  private async skillExists(name: string): Promise<boolean> {
    try {
      return await this.app.vault.adapter.exists(`${AGENT_FOLDER}/${name}.md`);
    } catch {
      return false;
    }
  }

  // Declared tools / agent flag, so the user sees what they are installing.
  private describeCapabilities(skill: Skill): string[] {
    const lines: string[] = [];
    lines.push(skill.agent ? "Runs as an agent (can call tools)." : "Not an agent skill (no tool calls).");
    if (skill.allowedTools && skill.allowedTools.length > 0) {
      lines.push(`Declared tools: ${skill.allowedTools.join(", ")}`);
      if (hasEmptyToolSet(skill)) {
        lines.push("Warning: none of these are ogstack tools, so the skill would run with no tools.");
      } else {
        const unknown = unknownToolNames(skill);
        if (unknown.length > 0) lines.push(`Ignored (not ogstack tools): ${unknown.join(", ")}`);
      }
      if (skill.allowedTools.some((t) => WRITE_TOOLS.has(t))) {
        lines.push("Can create or edit notes when agent writes are enabled in settings.");
      }
    } else if (skill.agent) {
      lines.push("No tool allow-list: all ogstack tools are available to it.");
    }
    return lines;
  }

  private async renderSinglePreview(
    container: HTMLElement,
    fetched: { skill: Skill; content: string },
    setStatus: (s: string) => void,
    reenable: () => void
  ): Promise<void> {
    container.empty();
    const { skill, content } = fetched;
    const exists = await this.skillExists(skill.name);
    const card = container.createDiv({ cls: "gstack-import-item" });
    const info = card.createDiv({ cls: "gstack-import-item-info" });
    info.createDiv({ text: skill.name, cls: "gstack-import-item-name" });
    info.createDiv({ text: skill.description, cls: "gstack-import-item-desc" });
    for (const line of this.describeCapabilities(skill)) {
      info.createDiv({ text: line, cls: "gstack-import-item-path" });
    }
    if (exists) {
      info.createDiv({
        text: `A skill named "${skill.name}" already exists and will be replaced.`,
        cls: "gstack-import-error-header",
      });
    }

    const actions = container.createDiv({ cls: "gstack-import-actions" });
    const importBtn = actions.createEl("button", {
      text: exists ? "Overwrite and import" : "Import",
      cls: "gstack-import-btn mod-cta",
    });
    const cancelBtn = actions.createEl("button", { text: "Cancel", cls: "gstack-import-btn" });
    cancelBtn.addEventListener("click", () => {
      container.empty();
      setStatus("");
      reenable();
    });
    importBtn.addEventListener("click", () => {
      void (async () => {
        importBtn.disabled = true;
        cancelBtn.disabled = true;
        try {
          await this.writeSkillFile(skill.name, content);
          setStatus(`✓ Imported "${skill.name}" → ${AGENT_FOLDER}/${skill.name}.md`);
          this.onImported();
          this.later(() => this.close(), 1800);
        } catch (e: unknown) {
          setStatus(`Error: could not write "${skill.name}" — ${(e as Error).message}`);
          importBtn.disabled = false;
          cancelBtn.disabled = false;
        }
      })();
    });
  }

  private async renderPreview(
    container: HTMLElement,
    skills: DiscoveredSkill[],
    setStatus: (s: string) => void
  ): Promise<void> {
    container.empty();
    // Selection is keyed by repo path: two files may declare the same skill name.
    const selected = new Set(skills.map((s) => s.path));
    const existing = new Set<string>();
    for (const sk of skills) if (await this.skillExists(sk.name)) existing.add(sk.path);

    const list = container.createDiv({ cls: "gstack-import-list" });
    const actions = container.createDiv({ cls: "gstack-import-actions" });
    const importBtn = actions.createEl("button", { text: "", cls: "gstack-import-btn mod-cta" });

    const refreshLabel = (): void => {
      importBtn.textContent = `Import selected (${selected.size})`;
      importBtn.disabled = selected.size === 0;
    };

    for (const skill of skills) {
      const row = list.createDiv({ cls: "gstack-import-item" });
      const checkbox = row.createEl("input", { attr: { type: "checkbox" }, cls: "gstack-import-check" });
      checkbox.type = "checkbox";
      checkbox.checked = true;
      const info = row.createDiv({ cls: "gstack-import-item-info" });
      info.createDiv({ text: skill.name, cls: "gstack-import-item-name" });
      info.createDiv({ text: skill.description, cls: "gstack-import-item-desc" });
      info.createDiv({ text: skill.path, cls: "gstack-import-item-path" });
      if (existing.has(skill.path)) {
        info.createDiv({ text: "Already installed — will be replaced", cls: "gstack-import-error-header" });
      }

      checkbox.addEventListener("change", () => {
        if (checkbox.checked) selected.add(skill.path);
        else selected.delete(skill.path);
        refreshLabel();
      });
    }
    refreshLabel();

    importBtn.addEventListener("click", () => {
      void (async () => {
        importBtn.disabled = true;
        const picked = skills.filter((s) => selected.has(s.path));
        const overwriting = picked.filter((s) => existing.has(s.path));
        if (overwriting.length > 0) {
          const ok = await this.askConfirm(
            container,
            `${overwriting.length} existing skill${overwriting.length === 1 ? "" : "s"} will be overwritten: ${overwriting.map((s) => s.name).join(", ")}`,
            "Overwrite and import"
          );
          if (!ok) { refreshLabel(); return; }
        }
        setStatus(`Importing ${picked.length}…`);
        await this.ensureAgentFolder();
        let count = 0;
        let rejected = 0;
        const failures: string[] = [];
        const written = new Set<string>();
        for (const sk of picked) {
          if (!isSafeSkillName(sk.name)) {
            rejected++;
            continue;
          }
          if (written.has(sk.name)) {
            failures.push(`${sk.name} (${sk.path}) — another selected file already uses this name`);
            continue;
          }
          try {
            await this.app.vault.adapter.write(`${AGENT_FOLDER}/${sk.name}.md`, sk.rawContent);
            written.add(sk.name);
            count++;
          } catch (e: unknown) {
            failures.push(`${sk.name} — ${(e as Error).message}`);
          }
        }
        const tail =
          (rejected > 0 ? ` (${rejected} rejected — unsafe name)` : "") +
          (failures.length > 0 ? ` · ${failures.length} failed: ${failures.join("; ")}` : "");
        setStatus(`${failures.length > 0 ? "" : "✓ "}Imported ${count} skill${count === 1 ? "" : "s"} into ${AGENT_FOLDER}/${tail}`);
        if (count > 0) this.onImported();
        if (failures.length === 0) this.later(() => this.close(), 1800);
        else refreshLabel();
      })();
    });
  }

  private async ensureAgentFolder(): Promise<void> {
    if (!(await this.app.vault.adapter.exists(AGENT_FOLDER))) {
      await this.app.vault.adapter.mkdir(AGENT_FOLDER);
    }
  }

  private async writeSkillFile(name: string, content: string): Promise<void> {
    await this.ensureAgentFolder();
    await this.app.vault.adapter.write(`${AGENT_FOLDER}/${name}.md`, content);
  }

  // Read SKILL.md files the user picked from disk, parse each, and copy into
  // _agent/. Returns counts so the caller can render a useful status line.
  private async importLocalFiles(
    files: File[],
    confirmHost: HTMLElement
  ): Promise<{ ok: number; errors: string[]; cancelled: boolean }> {
    await this.ensureAgentFolder();
    let ok = 0;
    const errors: string[] = [];
    const parsed: Array<{ file: File; skill: Skill; text: string }> = [];
    const seen = new Set<string>();

    for (const file of files) {
      try {
        const text = await file.text();
        const skill = parseSKILL(text, file.name);
        if (!skill) {
          errors.push(`${file.name} — missing required \`name\` / \`description\` frontmatter`);
          continue;
        }
        if (!isSafeSkillName(skill.name)) {
          errors.push(`${file.name} — unsafe skill name "${skill.name}"`);
          continue;
        }
        if (seen.has(skill.name)) {
          errors.push(`${file.name} — another picked file already uses the name "${skill.name}"`);
          continue;
        }
        seen.add(skill.name);
        parsed.push({ file, skill, text });
      } catch (e: unknown) {
        errors.push(`${file.name} — ${(e as Error).message}`);
      }
    }

    const existing: string[] = [];
    for (const p of parsed) if (await this.skillExists(p.skill.name)) existing.push(p.skill.name);
    if (existing.length > 0) {
      const yes = await this.askConfirm(
        confirmHost,
        `${existing.length} existing skill${existing.length === 1 ? "" : "s"} will be overwritten: ${existing.join(", ")}`,
        "Overwrite and import"
      );
      if (!yes) return { ok: 0, errors, cancelled: true };
    }

    for (const p of parsed) {
      try {
        await this.app.vault.adapter.write(`${AGENT_FOLDER}/${p.skill.name}.md`, p.text);
        ok++;
      } catch (e: unknown) {
        errors.push(`${p.file.name} — could not write: ${(e as Error).message}`);
      }
    }
    return { ok, errors, cancelled: false };
  }

  private async fetchSkillFile(url: string): Promise<{ skill: Skill; content: string }> {
    const rawUrl = githubUrlToRaw(url);
    if (!rawUrl) throw new Error("Not a recognized GitHub URL");

    const res = await requestUrl({ url: rawUrl });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);

    const content = res.text;
    const skill = parseSKILL(content, rawUrl);
    if (!skill) throw new Error("File has no valid skill frontmatter (name + description required)");

    if (!isSafeSkillName(skill.name)) {
      throw new Error(
        `Skill name "${skill.name}" is unsafe — must match [a-zA-Z0-9_-], 1-40 chars, no slashes or dots.`
      );
    }
    return { skill, content };
  }

  private async scanRepo(repoUrl: string, setStatus: (s: string) => void): Promise<DiscoveredSkill[]> {
    const ownerRepo = repoOwnerFromUrl(repoUrl);
    if (!ownerRepo) throw new Error("Not a GitHub repo URL");
    const encRepo = encodePath(ownerRepo);
    this.lastScanNote = "";

    // We `throw` here without retry — `requestUrl` doesn't actually throw on
    // non-2xx (it resolves with .status); some Obsidian versions throw on
    // network errors though, so wrap defensively.
    let repoRes: Awaited<ReturnType<typeof requestUrl>>;
    try {
      repoRes = await requestUrl({ url: `https://api.github.com/repos/${encRepo}` });
    } catch (e: unknown) {
      throw new Error(`Network error reaching GitHub — check your connection. (${(e as Error).message})`);
    }
    if (repoRes.status === 404) {
      throw new Error(
        `Repo "${ownerRepo}" doesn't exist on GitHub (404). Double-check the owner and repo name in the URL — typos in either are the most common cause. If the repo is private, the import tool can't reach it.`
      );
    }
    if (repoRes.status === 403) {
      // GitHub unauthenticated rate limit is 60/hr per IP. Surface that clearly.
      const reset = repoRes.headers?.["x-ratelimit-reset"];
      const resetHint = reset
        ? ` Resets at ${new Date(Number(reset) * 1000).toLocaleTimeString()}.`
        : "";
      throw new Error(`GitHub API rate-limit hit (403).${resetHint} Try again later, or import the SKILL.md files manually via "Import local files…".`);
    }
    if (repoRes.status !== 200) {
      throw new Error(`GitHub API returned ${repoRes.status} for ${ownerRepo}. Try again, or use "Import local files…".`);
    }
    const defaultBranch: string = (repoRes.json as { default_branch?: string }).default_branch ?? "main";
    const encBranch = encodeURIComponent(defaultBranch);

    const treeRes = await requestUrl({
      url: `https://api.github.com/repos/${encRepo}/git/trees/${encBranch}?recursive=1`,
    });
    if (treeRes.status !== 200) {
      throw new Error(`Could not list files in ${ownerRepo}@${defaultBranch} (status ${treeRes.status}). The branch may be empty or renamed.`);
    }
    const entries: TreeEntry[] = (treeRes.json as { tree?: TreeEntry[] }).tree ?? [];

    const all = entries
      .filter((e) => e.type === "blob" && isLikelySkillPath(e.path))
      .map((e) => e.path);
    // SKILL.md files first, so the cap drops auxiliary notes before real skills.
    const isSkillMd = (p: string): boolean => p.slice(p.lastIndexOf("/") + 1).toLowerCase() === "skill.md";
    const ordered = [...all.filter(isSkillMd), ...all.filter((p) => !isSkillMd(p))];
    const candidates = ordered.slice(0, SCAN_CAP);
    if (ordered.length > SCAN_CAP) {
      this.lastScanNote = ` Only the first ${SCAN_CAP} of ${ordered.length} markdown files were scanned.`;
    }

    const discovered: DiscoveredSkill[] = [];

    for (let i = 0; i < candidates.length; i++) {
      if (this.scanCancelled || this.closed) break;
      const filePath = candidates[i];
      setStatus(`Scanning ${i + 1}/${candidates.length} · ${discovered.length} skill${discovered.length === 1 ? "" : "s"} found: ${filePath}`);
      try {
        const rawUrl = `https://raw.githubusercontent.com/${encRepo}/${encBranch}/${encodePath(filePath)}`;
        const res = await requestUrl({ url: rawUrl });
        if (res.status !== 200) continue;

        const skill: Skill | null = parseSKILL(res.text, filePath);
        if (!skill) continue;
        if (!isSafeSkillName(skill.name)) continue;

        discovered.push({
          path: filePath,
          name: skill.name,
          description: skill.description,
          rawContent: res.text,
        });
      } catch {
        // skip files that fail to fetch
      }
    }

    return discovered;
  }

  onClose(): void {
    // Stop an in-flight scan and any pending auto-close timers.
    this.closed = true;
    this.scanCancelled = true;
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    this.contentEl.empty();
  }
}
