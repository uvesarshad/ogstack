// Test harness for chat lifecycle tests: a real ChatStore on a fake vault,
// a scriptable provider and Obsidian DOM helpers on jsdom elements.
import { vi } from "vitest";
import { App, TFile } from "obsidian";
import { installObsidianDom } from "../obsidian-dom-shim";
import { ChatStore } from "../../chat-store";
import { DEFAULT_SETTINGS, GStackSettings } from "../../settings";
import type { LLMRequest } from "../../providers/provider-interface";
import type { Skill } from "../../skill-loader";

export function installDom(): void {
  installObsidianDom();
  const g = globalThis as unknown as Record<string, unknown>;
  if (typeof g.requestAnimationFrame !== "function") {
    g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
  }
}

export interface FakeVault {
  app: App;
  files: Map<string, TFile>;
  contents: Map<string, string>;
  setActive(path: string | null): void;
  edit(path: string, text: string): void;
  add(path: string, text: string): TFile;
  fireLeafChange(): void;
}

export function makeVault(initial: Record<string, string> = {}): FakeVault {
  const app = new App();
  const files = new Map<string, TFile>();
  const contents = new Map<string, string>();
  const handlers: Record<string, Array<() => void>> = {};
  let active: TFile | null = null;
  let tick = 1_000;

  const add = (path: string, text: string): TFile => {
    const f = new TFile(path);
    f.stat = { mtime: ++tick, ctime: tick, size: text.length };
    files.set(path, f);
    contents.set(path, text);
    return f;
  };
  for (const [p, t] of Object.entries(initial)) add(p, t);

  app.vault.getAbstractFileByPath = vi.fn((p: string) => files.get(p) ?? null) as never;
  app.vault.cachedRead = vi.fn(async (f: TFile) => contents.get(f.path) ?? "") as never;
  app.vault.getFiles = vi.fn(() => [...files.values()]) as never;
  app.vault.getMarkdownFiles = vi.fn(() => [...files.values()]) as never;
  app.workspace.getActiveFile = vi.fn(() => active) as never;
  app.workspace.on = vi.fn((evt: string, cb: () => void) => {
    (handlers[evt] ??= []).push(cb);
    return { evt };
  }) as never;
  (app.workspace as unknown as { offref: () => void }).offref = vi.fn();

  return {
    app,
    files,
    contents,
    add,
    setActive(path) {
      active = path ? files.get(path) ?? null : null;
    },
    edit(path, text) {
      const f = files.get(path)!;
      contents.set(path, text);
      f.stat = { mtime: ++tick, ctime: f.stat.ctime, size: text.length };
    },
    fireLeafChange() {
      for (const cb of handlers["active-leaf-change"] ?? []) cb();
    },
  };
}

export function makeStore(app: App): ChatStore {
  const plugin = { app, loadData: vi.fn(async () => ({})), saveData: vi.fn(async () => undefined) };
  return new ChatStore(plugin as never);
}

export function makeSettings(over: Partial<GStackSettings> = {}): GStackSettings {
  return {
    ...DEFAULT_SETTINGS,
    provider: "openai",
    apiKeys: { openai: "sk-test", claude: "sk-ant-test" },
    cloudDisclosureAccepted: true,
    scoutEnabled: false,
    compactionThreshold: 10_000_000,
    ...over,
  };
}

export function makeSkill(over: Partial<Skill> = {}): Skill {
  return {
    name: "research",
    description: "Research",
    maxDepth: 1,
    maxTokens: null,
    systemPrompt: "SKILL-PROMPT research.\n\n{{VAULT_CONTEXT}}",
    mode: "interactive",
    autoInsert: false,
    agent: false,
    allowedTools: null,
    maxRounds: null,
    ...over,
  };
}

// ── Scriptable provider ──────────────────────────────────────────────

export type Script = (req: LLMRequest) => AsyncGenerator<string, void, unknown>;

export function reply(text: string): Script {
  return async function* (req) {
    for (const ch of text.match(/.{1,3}/gs) ?? []) yield ch;
    req.onStop?.({ reason: "complete" });
  };
}

function abortErr(): Error {
  const e = new Error("aborted");
  e.name = "AbortError";
  return e;
}

/** Yields `first`, then waits until released or aborted. */
export function held(first: string, rest = " done"): { script: Script; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  return {
    release: () => release(),
    script: async function* (req) {
      if (first) yield first;
      await new Promise<void>((resolve, reject) => {
        if (req.signal?.aborted) return reject(abortErr());
        req.signal?.addEventListener("abort", () => reject(abortErr()));
        void gate.then(resolve);
      });
      yield rest;
      req.onStop?.({ reason: "complete" });
    },
  };
}

export async function flush(times = 8): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
}

/** Resolves once `fn` returns truthy (polling microtasks/timers). */
export async function until(fn: () => unknown, tries = 200): Promise<void> {
  for (let i = 0; i < tries; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error("condition never became true");
}
