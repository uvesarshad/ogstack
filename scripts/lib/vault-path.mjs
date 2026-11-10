// Decide where a dev build may copy plugin files, given the raw VAULT_PATH from
// .env. A mistyped path must never cause stray folders to be created, so the
// vault root has to exist and already contain an `.obsidian` folder.
//
// `fsApi` is injectable for tests: { statSync(path) } that throws when missing.

import path from "node:path";

export function resolveVaultPluginDir(rawVaultPath, fsApi) {
  const raw = (rawVaultPath ?? "").trim().replace(/^["']|["']$/g, "");
  if (!raw) return { dir: null, warning: "VAULT_PATH is empty; skipping vault sync." };

  const isDir = (p) => {
    try {
      return fsApi.statSync(p).isDirectory();
    } catch {
      return false;
    }
  };

  if (!isDir(raw)) {
    return { dir: null, warning: `VAULT_PATH "${raw}" is not an existing folder; skipping vault sync (nothing created).` };
  }
  const obsidianDir = path.join(raw, ".obsidian");
  if (!isDir(obsidianDir)) {
    return {
      dir: null,
      warning: `VAULT_PATH "${raw}" has no .obsidian folder, so it is not an Obsidian vault; skipping vault sync (nothing created).`,
    };
  }
  return { dir: path.join(obsidianDir, "plugins", "ogstack"), warning: null };
}
