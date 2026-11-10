import { App, Notice } from "obsidian";
import { BUILTIN_SKILL_FILES } from "./builtin-skills";
import { parseYamlFrontmatter } from "./yaml-mini";
import { VAULT_TOOLS } from "./tools/vault-tools";

export type SkillMode = "oneshot" | "interactive";

export interface Skill {
  name: string;
  description: string;
  output?: "inline" | "new-note"; // undefined = use global settings.outputMode
  maxDepth: number;
  maxTokens: number | null;
  systemPrompt: string;
  mode: SkillMode;          // "interactive" can pause via <ASK>
  autoInsert: boolean;      // true = also auto-insert into note (old behavior)
  agent: boolean;           // true = run via tool-using agent loop (Claude API only)
  allowedTools: string[] | null;  // null/empty = all tools; otherwise allow-list
  maxRounds: number | null; // agent tool-call ceiling; null = use loop default
  // Optional per-skill overrides parsed from frontmatter. Parsed only; the runners
  // decide whether to honour them.
  provider?: string;
  model?: string;
  maxOutputTokens?: number;
  // Where the skill is known to come from, when the frontmatter says so.
  version?: string;
  source?: string;
  // Vault path the skill was parsed from ("built-in" for embedded skills).
  sourcePath?: string;
}

// The slice of the plugin the loader and manager need: the settings object that holds
// `disabledSkills`, and the saver. main.ts passes the plugin itself.
export interface SkillSettingsHost {
  settings: { disabledSkills?: string[] };
  saveSettings?: () => Promise<void>;
}

// Skill names become Obsidian command ids and path segments, so keep them to a safe set.
const SKILL_NAME_RX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;
export function isSafeSkillName(name: string): boolean {
  return typeof name === "string" && SKILL_NAME_RX.test(name);
}

export const MAX_DEPTH_CEILING = 5;
export const MAX_TOKENS_CEILING = 200_000;
export const MAX_OUTPUT_TOKENS_CEILING = 64_000;

// allowed-tools names must be ogstack vault tool names (VAULT_TOOLS). Gstack-style
// names such as Bash/Read are not tools here and are dropped by resolveTools.
export function unknownToolNames(skill: { allowedTools: string[] | null }): string[] {
  return (skill.allowedTools ?? []).filter((n) => !Object.prototype.hasOwnProperty.call(VAULT_TOOLS, n));
}

// True when an allow-list was written but none of its names is a real tool, so the
// skill would run with no tools at all.
export function hasEmptyToolSet(skill: { allowedTools: string[] | null }): boolean {
  const list = skill.allowedTools;
  return !!list && list.length > 0 && unknownToolNames(skill).length === list.length;
}

interface ParsedFrontmatter {
  name?: string;
  description?: string;
  output?: string;
  max_depth?: string;
  max_tokens?: string;
  mode?: string;
  auto_insert?: string;
  agent?: string;
  allowed_tools?: string;
  max_rounds?: string;
  provider?: string;
  model?: string;
  max_output_tokens?: string;
  version?: string;
  source?: string;
}

// Tolerates a leading BOM and an empty `---\n---` block.
const FRONTMATTER_RX =
  /^\uFEFF?---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/;

export type FrontmatterProblem = "no-frontmatter" | "invalid-yaml" | "missing-name" | "missing-description";

// Why parseSKILL would reject `content` (empty array = it parses). Used by the linter.
export function diagnoseFrontmatter(content: string): FrontmatterProblem[] {
  const match = content.match(FRONTMATTER_RX);
  if (!match) return ["no-frontmatter"];
  const parsed = parseYamlFrontmatter(match[1] ?? "");
  if (!parsed) return ["invalid-yaml"];
  const problems: FrontmatterProblem[] = [];
  if (!parsed.name) problems.push("missing-name");
  if (!parsed.description) problems.push("missing-description");
  return problems;
}

function parseFrontmatter(content: string): { fm: ParsedFrontmatter; body: string } | null {
  const match = content.match(FRONTMATTER_RX);
  if (!match) return null;

  const parsed = parseYamlFrontmatter(match[1] ?? "");
  if (!parsed) return null;

  // Pick only the keys our schema knows about. Unknown keys are ignored
  // (forward-compat) rather than failing the parse. Hyphenated aliases let us
  // accept community SKILL.md files that use the gstack-style `allowed-tools`.
  const fm: ParsedFrontmatter = {};
  const known: Array<keyof ParsedFrontmatter> = [
    "name", "description", "output", "max_depth", "max_tokens",
    "mode", "auto_insert", "agent", "allowed_tools", "max_rounds",
    "provider", "model", "max_output_tokens", "version", "source",
  ];
  const aliases: Record<string, keyof ParsedFrontmatter> = {
    "allowed-tools": "allowed_tools",
    "max-rounds": "max_rounds",
    "max-tokens": "max_tokens",
    "max-depth": "max_depth",
    "auto-insert": "auto_insert",
    "max-output-tokens": "max_output_tokens",
  };
  for (const k of known) {
    if (k in parsed) (fm as Record<string, string>)[k] = parsed[k];
  }
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (alias in parsed && !(canonical in fm)) {
      (fm as Record<string, string>)[canonical] = parsed[alias];
    }
  }

  return { fm, body: match[2].trim() };
}

export function parseSKILL(content: string, sourcePath: string): Skill | null {
  const parsed = parseFrontmatter(content);
  if (!parsed) {
    console.warn(`ogstack: malformed SKILL.md frontmatter at ${sourcePath}`);
    return null;
  }

  const { fm, body } = parsed;

  if (!fm.name || !fm.description) {
    console.warn(`ogstack: SKILL.md at ${sourcePath} missing required fields (name, description)`);
    return null;
  }

  const output: "inline" | "new-note" | undefined =
    fm.output === "new-note" ? "new-note" : fm.output === "inline" ? "inline" : undefined;
  // Clamp to sane ranges: a negative depth/limit is meaningless, and huge ones would
  // blow past the provider's context window.
  const maxDepthRaw = fm.max_depth ? parseInt(fm.max_depth, 10) : NaN;
  const maxDepth = isNaN(maxDepthRaw) ? 3 : Math.min(Math.max(maxDepthRaw, 0), MAX_DEPTH_CEILING);
  const maxTokensRaw = fm.max_tokens ? parseInt(fm.max_tokens, 10) : NaN;
  const maxTokens = !isNaN(maxTokensRaw) && maxTokensRaw > 0
    ? Math.min(maxTokensRaw, MAX_TOKENS_CEILING)
    : null;
  const mode: SkillMode = fm.mode === "interactive" ? "interactive" : "oneshot";
  const autoInsert = fm.auto_insert === "true";
  const agent = fm.agent === "true";
  const allowedTools = parseAllowedTools(fm.allowed_tools);
  const maxRoundsRaw = fm.max_rounds ? parseInt(fm.max_rounds, 10) : NaN;
  const maxRounds = !isNaN(maxRoundsRaw) && maxRoundsRaw > 0
    ? Math.min(maxRoundsRaw, 40) // hard ceiling — no runaway loops via frontmatter
    : null;
  const maxOutRaw = fm.max_output_tokens ? parseInt(fm.max_output_tokens, 10) : NaN;

  const skill: Skill = {
    name: fm.name,
    description: fm.description,
    output,
    maxDepth,
    maxTokens,
    systemPrompt: body,
    mode,
    autoInsert,
    agent,
    allowedTools,
    maxRounds,
    sourcePath,
  };
  if (fm.provider?.trim()) skill.provider = fm.provider.trim();
  if (fm.model?.trim()) skill.model = fm.model.trim();
  if (!isNaN(maxOutRaw) && maxOutRaw > 0) skill.maxOutputTokens = Math.min(maxOutRaw, MAX_OUTPUT_TOKENS_CEILING);
  if (fm.version?.trim()) skill.version = fm.version.trim();
  if (fm.source?.trim()) skill.source = fm.source.trim();
  return skill;
}

function parseAllowedTools(raw: string | undefined): string[] | null {
  if (!raw) return null;
  // Accept "[a, b, c]" or "a, b, c"
  const stripped = raw.trim().replace(/^\[|\]$/g, "");
  if (!stripped) return null;
  const tools = stripped.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  return tools.length > 0 ? tools : null;
}

export interface RegisteredCommand {
  skillName: string;
  commandId: string;
  unregister: () => void;
}

export interface SkillLoader {
  loadAll(): Promise<void>;
  getRegisteredSkills(): Map<string, Skill>;
  // name -> paths that declare it, winner first ("built-in" marks an embedded skill).
  getCollisions(): Map<string, string[]>;
  destroy(): void;
}

type CommandRegistrar = (skill: Skill) => (() => void);

export const CUSTOM_SKILLS_FOLDER = "_agent";
const DEBOUNCE_MS = 300;

// Depth of a skill file under the skills folder: _agent/a.md = 0, _agent/a/SKILL.md = 1.
function pathDepth(path: string): number {
  return path.split("/").length - 2;
}

// Deterministic ordering for duplicate resolution: shallowest path first, then alphabetical.
export function compareSkillPaths(a: string, b: string): number {
  const d = pathDepth(a) - pathDepth(b);
  if (d !== 0) return d;
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface NamedSkillFile { name: string; path: string }

// Group skill files by name. The winner of each name is the first by compareSkillPaths;
// `collisions` lists every name declared more than once (winner first).
export function resolveDuplicates<T extends NamedSkillFile>(
  entries: T[]
): { winners: T[]; collisions: Map<string, string[]> } {
  const sorted = [...entries].sort((x, y) => compareSkillPaths(x.path, y.path));
  const byName = new Map<string, T[]>();
  for (const e of sorted) {
    const list = byName.get(e.name) ?? [];
    list.push(e);
    byName.set(e.name, list);
  }
  const winners: T[] = [];
  const collisions = new Map<string, string[]>();
  for (const [name, list] of byName) {
    winners.push(list[0]);
    if (list.length > 1) collisions.set(name, list.map((e) => e.path));
  }
  return { winners, collisions };
}

export function createSkillLoader(
  app: App,
  pluginDir: string,
  registrar: CommandRegistrar,
  host?: SkillSettingsHost
): SkillLoader {
  void pluginDir;
  const registeredSkills = new Map<string, Skill>();
  const unregisterFns = new Map<string, () => void>();
  const builtinNames = new Set<string>();
  let collisions = new Map<string, string[]>();
  const notified = new Set<string>();
  let started = false;
  let queue: Promise<void> = Promise.resolve();

  let debounceTimer: number | null = null;

  function debounce(fn: () => void) {
    if (debounceTimer) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(fn, DEBOUNCE_MS);
  }

  function unregisterSkill(name: string): void {
    const fn = unregisterFns.get(name);
    if (fn) {
      try {
        fn();
      } catch (err) {
        // removeCommand is a private Obsidian API; never let it abort a reload.
        console.warn(`ogstack: could not remove command for skill "${name}"`, err);
      }
    }
    registeredSkills.delete(name);
    unregisterFns.delete(name);
  }

  function registerSkill(skill: Skill): void {
    const unregister = registrar(skill);
    registeredSkills.set(skill.name, skill);
    unregisterFns.set(skill.name, unregister);
  }

  function disabledSet(): Set<string> {
    const list = host?.settings?.disabledSkills;
    return new Set(Array.isArray(list) ? list : []);
  }

  interface CustomEntry { name: string; path: string; skill: Skill }

  async function readCustomSkills(issues: string[]): Promise<CustomEntry[]> {
    const folderExists = await app.vault.adapter.exists(CUSTOM_SKILLS_FOLDER);
    if (!folderExists) {
      try {
        await app.vault.adapter.mkdir(CUSTOM_SKILLS_FOLDER);
      } catch {
        // folder may have been created concurrently
      }
      return [];
    }

    // Walk _agent/ recursively. Three valid layouts:
    //   - flat:       _agent/skill.md
    //   - foldered:   _agent/skill/SKILL.md
    //   - bundled:    _agent/bundle/skill/SKILL.md       (any depth up to the cap)
    // The skill's identity is its frontmatter `name`, NOT the folder path.
    const found = await listSkillFiles(app);
    const out: CustomEntry[] = [];
    for (const filePath of found) {
      try {
        const content = await app.vault.adapter.read(filePath);
        const skill = parseSKILL(content, filePath);
        if (!skill) continue;
        if (!isSafeSkillName(skill.name)) {
          console.warn(`ogstack: skipping skill with unsafe name "${skill.name}" at ${filePath}`);
          issues.push(`skill "${skill.name}" (${filePath}) has an unsafe name; use letters, digits, - and _ (max 40)`);
          continue;
        }
        out.push({ name: skill.name, path: filePath, skill });
      } catch {
        console.warn(`ogstack: could not read skill at ${filePath}`);
      }
    }
    return out;
  }

  // Compute the full desired skill set (built-ins + custom, minus disabled), then
  // make the registry match it. Unchanged skills are left alone, so an unrelated
  // vault event never unregisters a command that is in use.
  async function reconcile(): Promise<void> {
    const issues: string[] = [];
    const disabled = disabledSet();
    const desired = new Map<string, Skill>();

    builtinNames.clear();
    const newCollisions = new Map<string, string[]>();
    for (const { name, content } of BUILTIN_SKILL_FILES) {
      const skill = parseSKILL(content, name);
      if (!skill) continue;
      skill.sourcePath = "built-in";
      builtinNames.add(skill.name);
      if (!disabled.has(skill.name)) desired.set(skill.name, skill);
    }

    const customs = await readCustomSkills(issues);
    const { winners, collisions: dupes } = resolveDuplicates(customs);
    for (const [name, paths] of dupes) {
      newCollisions.set(name, paths);
      if (!builtinNames.has(name)) {
        console.warn(`ogstack: duplicate skill name "${name}" in ${paths.join(", ")}; using ${paths[0]}`);
        issues.push(`duplicate skill name "${name}": using ${paths[0]}, ignoring ${paths.slice(1).join(", ")}`);
      }
    }
    for (const w of winners) {
      if (builtinNames.has(w.name)) {
        newCollisions.set(w.name, ["built-in", ...(dupes.get(w.name) ?? [w.path])]);
        issues.push(
          `custom skill "${w.name}" (from ${w.path}) conflicts with a built-in skill — rename it in the SKILL.md frontmatter`
        );
        continue;
      }
      if (disabled.has(w.name)) continue;
      desired.set(w.name, w.skill);
    }
    collisions = newCollisions;

    for (const skill of desired.values()) {
      if (hasEmptyToolSet(skill)) {
        const list = (skill.allowedTools ?? []).join(", ");
        console.warn(`ogstack: skill "${skill.name}" allowed-tools [${list}] matches no ogstack tool; it will run with no tools`);
        issues.push(
          `skill "${skill.name}" lists allowed-tools that match no ogstack tool (${list}); it will run with no tools`
        );
      }
    }

    for (const name of [...registeredSkills.keys()]) {
      if (!desired.has(name)) unregisterSkill(name);
    }
    for (const [name, skill] of desired) {
      const existing = registeredSkills.get(name);
      if (existing && JSON.stringify(existing) === JSON.stringify(skill)) continue;
      if (existing) unregisterSkill(name);
      registerSkill(skill);
    }

    const fresh = issues.filter((m) => !notified.has(m));
    for (const m of fresh) notified.add(m);
    if (fresh.length > 0) new Notice(`ogstack: ${fresh.join("\n")}`);
  }

  function enqueue(): Promise<void> {
    const run = queue.then(() => reconcile());
    queue = run.catch(() => undefined);
    return run;
  }

  function onVaultEvent(path: string | undefined, isModify: boolean): void {
    if (!started || typeof path !== "string") return;
    if (!isSkillRelatedPath(path, isModify)) return;
    debounce(() => { void enqueue().catch((err) => console.warn("ogstack: skill reload failed", err)); });
  }

  const watcherRef = app.vault.on("create", (file) => onVaultEvent(file?.path, false));
  const modifyRef = app.vault.on("modify", (file) => onVaultEvent(file?.path, true));
  const deleteRef = app.vault.on("delete", (file) => onVaultEvent(file?.path, false));
  const renameRef = app.vault.on("rename", (file, oldPath) => {
    // Either end of the rename may be a skill path (moving a skill out of _agent/).
    onVaultEvent(file?.path, false);
    onVaultEvent(oldPath, false);
  });

  return {
    async loadAll() {
      started = true;
      notified.clear();
      await enqueue();
    },
    getRegisteredSkills() {
      return registeredSkills;
    },
    getCollisions() {
      return collisions;
    },
    destroy() {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      // @ts-ignore — Obsidian's EventRef is unsubscribed via offref
      app.vault.offref(watcherRef);
      // @ts-ignore
      app.vault.offref(modifyRef);
      // @ts-ignore
      app.vault.offref(deleteRef);
      // @ts-ignore
      app.vault.offref(renameRef);
    },
  };
}

// A vault event matters only when it touches the skills folder (or the folder itself) or
// is a SKILL.md. Modify events are limited to markdown, since only .md files are skills.
export function isSkillRelatedPath(path: string, isModify = false): boolean {
  const inFolder = path === CUSTOM_SKILLS_FOLDER || path.startsWith(CUSTOM_SKILLS_FOLDER + "/");
  const isSkillMd = path === "SKILL.md" || path.endsWith("/SKILL.md");
  if (!inFolder && !isSkillMd) return false;
  if (isModify && !path.toLowerCase().endsWith(".md")) return false;
  return true;
}

// Walk the skills folder recursively and return every skill file path, in the
// deterministic compareSkillPaths order. Shared with the manager and the linter so
// they see exactly what the loader sees.
export async function listSkillFiles(app: App, folder: string = CUSTOM_SKILLS_FOLDER): Promise<string[]> {
  const found = await discoverSkillFiles(app, folder, 0);
  return found.sort(compareSkillPaths);
}

// Walk a folder recursively, returning paths to every .md file the loader
// should attempt to parse. We honor two conventions:
//   - any `*.md` directly inside `_agent/`             (flat skills)
//   - any `SKILL.md` at any depth below `_agent/`      (foldered + bundles)
// Bundles can nest arbitrarily; we cap recursion at 5 levels to keep a
// pathological vault from stalling startup.
export const MAX_SKILL_DEPTH = 5;
async function discoverSkillFiles(
  app: import("obsidian").App,
  folder: string,
  depth: number
): Promise<string[]> {
  const out: string[] = [];
  if (depth > MAX_SKILL_DEPTH) return out;

  let listing: { files: string[]; folders: string[] };
  try {
    listing = await app.vault.adapter.list(folder);
  } catch {
    return out;
  }

  for (const filePath of listing.files) {
    const lower = filePath.toLowerCase();
    if (!lower.endsWith(".md")) continue;
    // Depth 0 (the _agent/ root) accepts any .md — that's the flat layout.
    // Deeper levels only accept SKILL.md so that auxiliary notes inside a
    // bundle (README.md, CHANGELOG.md, helper docs) don't register as skills.
    if (depth === 0) {
      out.push(filePath);
    } else if (lower.endsWith("/skill.md")) {
      out.push(filePath);
    }
  }

  for (const sub of listing.folders) {
    const nested = await discoverSkillFiles(app, sub, depth + 1);
    out.push(...nested);
  }
  return out;
}
