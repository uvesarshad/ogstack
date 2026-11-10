import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Mobile Obsidian has no Node built-ins. A top-level import of one (in the
// esbuild cjs bundle: a top-level require) would stop the whole plugin loading.

const BUILTINS = ["child_process", "fs", "os", "path", "crypto", "net", "http", "https", "stream", "util", "readline", "worker_threads"];

// The throwing mocks are hoisted above the dynamic imports below.
vi.mock("child_process", () => { throw new Error("child_process must not be evaluated on import"); });
vi.mock("node:child_process", () => { throw new Error("node:child_process must not be evaluated on import"); });

describe("lazy Node imports", () => {
  it("importing provider-interface does not load child_process", async () => {
    const mod = await import("../../providers/provider-interface");
    expect(typeof mod.getProvider).toBe("function");
    const cli = await import("../../providers/cli");
    expect(typeof cli.CliProvider).toBe("function");
  });

  it("no source file imports a Node built-in at module top level", () => {
    const root = path.resolve(__dirname, "../..");
    const offenders: string[] = [];
    const rx = /^\s*(?:import|export)\b[^'"]*from\s+["'](?:node:)?([a-z_/]+)["']|^\s*import\s+["'](?:node:)?([a-z_/]+)["']|^(?:const|let|var)\s+[^=]+=\s*require\(["'](?:node:)?([a-z_/]+)["']\)/;
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name === "__tests__" || e.name === "__mocks__") continue;
          walk(full);
        } else if (e.name.endsWith(".ts")) {
          for (const line of fs.readFileSync(full, "utf8").split("\n")) {
            const m = line.match(rx);
            const mod = m && (m[1] ?? m[2] ?? m[3]);
            if (mod && BUILTINS.includes(mod)) offenders.push(`${path.relative(root, full)}: ${line.trim()}`);
          }
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
