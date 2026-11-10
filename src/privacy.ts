import type { App, TFile } from "obsidian";

// Shared privacy gate for note context, @mentions and agent tools (audit A32/A49).
// A path is excluded when it sits inside one of settings.excludeFolders, or when
// the note's frontmatter has a truthy `<excludeFrontmatterKey>` (default "private").

export interface PrivacySettings {
  excludeFolders?: string[];
  excludeFrontmatterKey?: string;
}

function normalise(p: string): string {
  return p.normalize("NFC").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
}

export function isExcludedPath(path: string, excludeFolders: string[] | undefined): boolean {
  if (!excludeFolders || excludeFolders.length === 0) return false;
  const target = normalise(path);
  for (const raw of excludeFolders) {
    const folder = normalise(raw ?? "");
    if (!folder) continue;
    if (target === folder || target.startsWith(folder + "/")) return true;
  }
  return false;
}

export function isPrivateByFrontmatter(app: App, file: TFile, key: string | undefined): boolean {
  const k = (key ?? "private").trim();
  if (!k) return false;
  const fm = app.metadataCache?.getFileCache?.(file)?.frontmatter as Record<string, unknown> | undefined;
  if (!fm) return false;
  const v = fm[k];
  return v === true || (typeof v === "string" && v.trim().toLowerCase() === "true");
}

export function isExcluded(app: App, file: TFile, settings: PrivacySettings): boolean {
  return (
    isExcludedPath(file.path, settings.excludeFolders) ||
    isPrivateByFrontmatter(app, file, settings.excludeFrontmatterKey)
  );
}
