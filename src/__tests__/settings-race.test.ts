// A33/A70 settings race: data.json has one writer. However saves interleave (debounced typing,
// explicit saves, first-run flags, ChatStore's raw saveData, failures, secret storage), the API
// key the user typed is never lost, in memory, in any later disk write, or on the final disk.
import { describe, it, expect, vi } from "vitest";
import { makeEl } from "./obsidian-dom-shim";

vi.mock("../bar-chat", () => ({
  BarChat: class {
    updateSettings = vi.fn();
    destroy = vi.fn();
    focusInput = vi.fn();
    isVisible = vi.fn().mockReturnValue(false);
    runSkill = vi.fn();
    constructor(public config: unknown) {}
  },
}));

vi.mock("../welcome-modal", async () => {
  const actual = await vi.importActual<typeof import("../welcome-modal")>("../welcome-modal");
  return {
    ...actual,
    WelcomeModal: class { open = vi.fn(); },
    InstallSkillsModal: class { open = vi.fn(); },
  };
});

import GStackPlugin from "../main";

interface Harness {
  plugin: GStackPlugin;
  disk: { current: Record<string, unknown> | null };
  writes: Array<Record<string, unknown>>;
  io: { delay: () => number; inFlight: number; maxInFlight: number; failNext: number };
  layoutReady: Array<() => void>;
}

function makeHarness(initial: Record<string, unknown> | null, secrets?: Map<string, string>): Harness {
  const plugin = new GStackPlugin();
  const disk = { current: initial };
  const writes: Array<Record<string, unknown>> = [];
  const layoutReady: Array<() => void> = [];
  const io = { delay: () => 0, inFlight: 0, maxInFlight: 0, failNext: 0 };
  plugin.loadData = vi.fn(async () => (disk.current ? structuredClone(disk.current) : null));
  plugin.saveData = vi.fn(async (d: Record<string, unknown>) => {
    io.inFlight++;
    io.maxInFlight = Math.max(io.maxInFlight, io.inFlight);
    const ms = io.delay();
    if (ms) await new Promise((r) => setTimeout(r, ms));
    io.inFlight--;
    if (io.failNext > 0) {
      io.failNext--;
      throw new Error("disk full");
    }
    writes.push(structuredClone(d));
    disk.current = structuredClone(d);
  });
  Object.assign(plugin, {
    addRibbonIcon: vi.fn(),
    registerView: vi.fn(),
    addStatusBarItem: vi.fn(() => makeEl()),
    registerDomEvent: vi.fn(),
  });
  plugin.manifest = { id: "ogstack", name: "ogstack", dir: ".obsidian/plugins/ogstack" } as typeof plugin.manifest;
  (plugin.app.workspace as unknown as { onLayoutReady: (cb: () => void) => void }).onLayoutReady = (cb) => { layoutReady.push(cb); };
  plugin.chatStore.load = vi.fn().mockResolvedValue(undefined);
  if (secrets) {
    (plugin.app as unknown as { secretStorage: unknown }).secretStorage = {
      getSecret: (id: string) => secrets.get(id) ?? null,
      setSecret: (id: string, v: string) => { secrets.set(id, v); },
    };
  }
  return { plugin, disk, writes, io, layoutReady };
}

async function started(initial: Record<string, unknown> | null, secrets?: Map<string, string>) {
  const h = makeHarness(initial, secrets);
  await h.plugin.onload();
  return h;
}

const keyOnDisk = (rec: Record<string, unknown> | null, p = "claude") =>
  ((rec?.apiKeys as Record<string, string> | undefined) ?? {})[p] ?? "";

/** Small deterministic PRNG so "random" schedules are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("settings race: the typed key survives", () => {
  it("first run: flags set while the user types a key, with a slow disk, all end up on disk together", async () => {
    const h = await started(null);
    h.io.delay = () => 8;
    // The user types a key; at the same moment the welcome flow and install flow set their flags.
    h.plugin.settings.provider = "claude";
    h.plugin.settings.apiKeys.claude = "sk-ant-typed";
    h.plugin.scheduleSaveSettings();
    h.plugin.settings.hasSeenWelcome = true;
    const a = h.plugin.saveSettings();
    h.plugin.settings.gstackSkillsWritten = true;
    const b = h.plugin.saveSettings();
    await Promise.all([a, b, h.plugin.flushSettings()]);
    expect(h.io.maxInFlight).toBe(1);
    expect(h.disk.current).toMatchObject({ provider: "claude", hasSeenWelcome: true, gstackSkillsWritten: true });
    expect(keyOnDisk(h.disk.current)).toBe("sk-ant-typed");
  });

  it("running the layout-ready first-run flow while a key is being typed never blanks the key", async () => {
    const h = await started({});
    h.plugin.settings.apiKeys.claude = "sk-ant-typed";
    h.plugin.scheduleSaveSettings();
    for (const cb of h.layoutReady) cb();
    await vi.waitFor(() => expect(h.plugin.chatStore.load).toHaveBeenCalled());
    h.plugin.settings.hasSeenWelcome = true;
    await h.plugin.flushSettings();
    await h.plugin.saveSettings();
    expect(keyOnDisk(h.disk.current)).toBe("sk-ant-typed");
    expect(h.disk.current).toMatchObject({ hasSeenWelcome: true });
    expect(h.plugin.settings.apiKeys.claude).toBe("sk-ant-typed");
  });

  it("randomised interleavings of typing, saves, flags and ChatStore's raw saveData: after the key is set, no write ever lacks it", async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const rnd = rng(seed);
      const h = await started({ provider: "claude" });
      h.io.delay = () => Math.floor(rnd() * 4);
      const pending: Array<Promise<unknown>> = [];
      const writesBeforeKey = { n: 0 };
      let keySet = false;
      const steps = 12;
      const keyStep = Math.floor(rnd() * steps);
      for (let i = 0; i < steps; i++) {
        if (i === keyStep) {
          h.plugin.settings.apiKeys.claude = `sk-${seed}`;
          keySet = true;
          writesBeforeKey.n = h.writes.length + h.io.inFlight; // writes already running may predate the key
        }
        const op = Math.floor(rnd() * 5);
        if (op === 0) h.plugin.scheduleSaveSettings();
        else if (op === 1) pending.push(h.plugin.saveSettings());
        else if (op === 2) {
          h.plugin.settings.hasSeenWelcome = true;
          pending.push(h.plugin.saveSettings());
        }
        else if (op === 3) pending.push(h.plugin.saveData({ provider: "stale", apiKeys: { claude: "" }, chatSessions: [] }));
        else pending.push(h.plugin.flushSettings());
        if (rnd() < 0.3) await new Promise((r) => setTimeout(r, Math.floor(rnd() * 3)));
      }
      expect(keySet).toBe(true);
      await h.plugin.saveSettings(); // guarantees the key was written at least once after being typed
      await Promise.all(pending);
      await h.plugin.flushSettings();
      expect(h.io.maxInFlight).toBe(1);
      expect(keyOnDisk(h.disk.current), `seed ${seed}`).toBe(`sk-${seed}`);
      expect(h.plugin.settings.provider, `seed ${seed}`).toBe("claude");
      // Every write issued after the key was typed carries it (earlier in-flight snapshots may not).
      const late = h.writes.slice(Math.min(writesBeforeKey.n + 1, h.writes.length));
      for (const w of late) expect(keyOnDisk(w), `seed ${seed}`).toBe(`sk-${seed}`);
    }
  });

  it("a failed write does not wedge the queue or lose the key; the next save succeeds", async () => {
    const h = await started({ provider: "claude" });
    h.plugin.settings.apiKeys.claude = "sk-keep";
    h.io.failNext = 1;
    await expect(h.plugin.saveSettings()).rejects.toThrow("disk full");
    expect(h.plugin.settings.apiKeys.claude).toBe("sk-keep");
    await h.plugin.saveSettings();
    expect(keyOnDisk(h.disk.current)).toBe("sk-keep");
  });

  it("unloading with a pending debounced edit still writes it", async () => {
    const h = await started({ provider: "claude" });
    h.plugin.settings.apiKeys.claude = "sk-on-unload";
    h.plugin.scheduleSaveSettings();
    h.plugin.onunload();
    await h.plugin.flushSettings();
    expect(keyOnDisk(h.disk.current)).toBe("sk-on-unload");
  });

  it("startup hydration saves (secret storage migration) do not overwrite a key typed right after load", async () => {
    const secrets = new Map<string, string>();
    const h = await started({ provider: "claude", keysInSecretStorage: true, apiKeys: { claude: "sk-old" } }, secrets);
    h.plugin.settings.apiKeys.claude = "sk-new";
    await h.plugin.saveSettings();
    await h.plugin.flushSettings();
    // Whichever side holds it, the new key is the one that survives, and data.json never holds a stale copy.
    const stored = [...secrets.entries()].find(([id]) => id.includes("claude"))?.[1] ?? "";
    expect(stored === "sk-new" || keyOnDisk(h.disk.current) === "sk-new").toBe(true);
    expect(keyOnDisk(h.disk.current)).not.toBe("sk-old");
    expect(h.plugin.settings.apiKeys.claude).toBe("sk-new");
  });

  it("with secret storage on, concurrent saves never leave the key in neither place", async () => {
    const secrets = new Map<string, string>();
    const h = await started({ provider: "claude", keysInSecretStorage: true }, secrets);
    h.io.delay = () => 3;
    h.plugin.settings.apiKeys.claude = "sk-secret";
    const all = [h.plugin.saveSettings(), h.plugin.saveSettings(), h.plugin.saveData({ provider: "claude" }), h.plugin.flushSettings()];
    await Promise.all(all);
    const stored = [...secrets.values()].includes("sk-secret");
    expect(stored).toBe(true);
    for (const w of h.writes) {
      // Either the key is in data.json or it is in secret storage, never dropped on the floor.
      expect(keyOnDisk(w) === "sk-secret" || stored).toBe(true);
    }
    // Reloading from the same stores gives the key back.
    const reload = await started(h.disk.current, secrets);
    expect(reload.plugin.settings.apiKeys.claude).toBe("sk-secret");
  });

  it("a reload after the final write returns exactly the key and flags that were saved", async () => {
    const h = await started(null);
    h.plugin.settings.provider = "claude";
    h.plugin.settings.apiKeys.claude = "sk-round-trip";
    h.plugin.settings.hasSeenWelcome = true;
    await h.plugin.saveSettings();
    const again = await started(h.disk.current);
    expect(again.plugin.settings.apiKeys.claude).toBe("sk-round-trip");
    expect(again.plugin.settings.hasSeenWelcome).toBe(true);
    expect(again.plugin.settings.provider).toBe("claude");
  });
});
