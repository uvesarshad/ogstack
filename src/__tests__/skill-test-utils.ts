// Test helper: an in-memory vault (adapter + event bus) for the skill loader, manager,
// importer and linter tests. Not a faithful Obsidian clone; just enough surface.
import { vi } from "vitest";

export type Handler = (...args: unknown[]) => void;

export function skillMd(name: string, extra = "", body = "Do the thing.\n\n{{VAULT_CONTEXT}}"): string {
  return `---\nname: ${name}\ndescription: ${name} description\n${extra}---\n\n${body}\n`;
}

export function makeFakeApp(initial: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(initial));
  const dirs = new Set<string>();
  const dirOf = (p: string): string => p.slice(0, Math.max(p.lastIndexOf("/"), 0));
  const addParents = (p: string): void => {
    let d = dirOf(p);
    while (d) { dirs.add(d); d = dirOf(d); }
  };
  for (const p of files.keys()) addParents(p);

  const handlers: Record<string, Handler[]> = {};
  const adapter = {
    exists: vi.fn(async (p: string) => files.has(p) || dirs.has(p)),
    mkdir: vi.fn(async (p: string) => { dirs.add(p); addParents(p); }),
    read: vi.fn(async (p: string) => {
      const v = files.get(p);
      if (v === undefined) throw new Error(`ENOENT ${p}`);
      return v;
    }),
    write: vi.fn(async (p: string, c: string) => { files.set(p, c); addParents(p); }),
    remove: vi.fn(async (p: string) => { files.delete(p); }),
    rmdir: vi.fn(async (p: string, _recursive?: boolean) => {
      for (const k of [...files.keys()]) if (k.startsWith(p + "/")) files.delete(k);
      for (const d of [...dirs]) if (d === p || d.startsWith(p + "/")) dirs.delete(d);
    }),
    list: vi.fn(async (folder: string) => ({
      files: [...files.keys()].filter((k) => dirOf(k) === folder).sort(),
      folders: [...dirs].filter((d) => dirOf(d) === folder).sort(),
    })),
  };
  const app = {
    vault: {
      adapter,
      on: vi.fn((evt: string, cb: Handler) => {
        (handlers[evt] ??= []).push(cb);
        return { evt, cb };
      }),
      offref: vi.fn(),
    },
    workspace: { openLinkText: vi.fn() },
    commands: { removeCommand: vi.fn() },
  };
  return {
    app: app as never,
    files,
    dirs,
    adapter,
    handlers,
    fire(evt: string, ...args: unknown[]): void {
      for (const h of handlers[evt] ?? []) h(...args);
    },
  };
}

// Capture Notice messages created through the obsidian mock override in a test file.
export const notices: string[] = [];

export const flush = async (n = 6): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
