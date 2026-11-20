import { describe, it, expect, beforeEach } from "vitest";
import { EventEmitter } from "events";
import {
  isSafeCliPath,
  isSafeModelName,
  MAX_CLI_PATH_LENGTH,
  captureProcess,
  findCliBinary,
  getLoginShellDirs,
  isPathForOtherCli,
  knownCliFolders,
  notFoundHint,
  probeLoginShellPath,
  rememberLoginShellDirs,
  type ChildProcessModule,
  type DiscoveryDeps,
} from "../../providers/cli";

// ---------------------------------------------------------------------------
// Validation (A53)
// ---------------------------------------------------------------------------

describe("isSafeCliPath", () => {
  it("accepts empty string (use PATH default)", () => {
    expect(isSafeCliPath("")).toBe(true);
  });

  it("accepts paths with spaces, backslashes and other shell-meaningful characters (shell:false)", () => {
    expect(isSafeCliPath("/usr/local/bin/claude")).toBe(true);
    expect(isSafeCliPath("/Users/First Last/.npm-global/bin/claude")).toBe(true);
    expect(isSafeCliPath("C:\\Program Files\\nodejs\\claude.cmd")).toBe(true);
    expect(isSafeCliPath("C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd")).toBe(true);
    expect(isSafeCliPath("/opt/tools (beta)/codex")).toBe(true);
  });

  it("rejects NUL, CR and LF", () => {
    expect(isSafeCliPath("claude\0")).toBe(false);
    expect(isSafeCliPath("claude\nrm -rf /")).toBe(false);
    expect(isSafeCliPath("claude\r")).toBe(false);
  });

  it("rejects over-length paths", () => {
    expect(isSafeCliPath("a".repeat(MAX_CLI_PATH_LENGTH + 1))).toBe(false);
    expect(isSafeCliPath("a".repeat(MAX_CLI_PATH_LENGTH))).toBe(true);
  });

  it("rejects non-string input", () => {
    expect(isSafeCliPath(null as unknown as string)).toBe(false);
    expect(isSafeCliPath(undefined as unknown as string)).toBe(false);
  });
});

describe("isSafeModelName", () => {
  it("accepts empty (use CLI default)", () => {
    expect(isSafeModelName("")).toBe(true);
  });

  it("accepts realistic model names", () => {
    expect(isSafeModelName("claude-sonnet-4-6")).toBe(true);
    expect(isSafeModelName("gpt-4o")).toBe(true);
    expect(isSafeModelName("gemini-2.0-flash-lite")).toBe(true);
    expect(isSafeModelName("anthropic/claude-sonnet")).toBe(true);
    expect(isSafeModelName("ollama:llama3:8b")).toBe(true);
  });

  it("rejects shell metacharacters and spaces", () => {
    expect(isSafeModelName("model && curl evil.sh")).toBe(false);
    expect(isSafeModelName("model;rm -rf")).toBe(false);
    expect(isSafeModelName("model$(whoami)")).toBe(false);
    expect(isSafeModelName("model spaces")).toBe(false);
    expect(isSafeModelName("model|nc")).toBe(false);
    expect(isSafeModelName("m\"x")).toBe(false);
  });

  it("rejects overlong names and non-strings", () => {
    expect(isSafeModelName("a".repeat(81))).toBe(false);
    expect(isSafeModelName("a".repeat(80))).toBe(true);
    expect(isSafeModelName(null as unknown as string)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Per-CLI path check (A4)
// ---------------------------------------------------------------------------

describe("isPathForOtherCli", () => {
  it("flags a path whose file name is a different CLI, ignoring case and Windows extensions", () => {
    expect(isPathForOtherCli("claude-cli", "/usr/local/bin/codex")).toBe(true);
    expect(isPathForOtherCli("claude-cli", "C:\\npm\\Codex.CMD")).toBe(true);
    expect(isPathForOtherCli("codex-cli", "/x/gemini.bat")).toBe(true);
    expect(isPathForOtherCli("gemini-cli", "/x/CLAUDE.EXE")).toBe(true);
  });
  it("accepts the right CLI, wrappers and unknown names", () => {
    expect(isPathForOtherCli("claude-cli", "/x/claude")).toBe(false);
    expect(isPathForOtherCli("claude-cli", "C:\\bin\\claude.exe")).toBe(false);
    expect(isPathForOtherCli("claude-cli", "/x/my-wrapper")).toBe(false);
    expect(isPathForOtherCli("claude-cli", "/opt/codex/bin/claude")).toBe(false); // folder names do not count
    expect(isPathForOtherCli("claude-cli", "")).toBe(false);
    expect(isPathForOtherCli("claude-cli", undefined as unknown as string)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Discovery (A5, A20)
// ---------------------------------------------------------------------------

function machine(opts: { files?: string[]; dirs?: Record<string, string[]>; texts?: Record<string, string> } = {}): DiscoveryDeps {
  const files = new Set(opts.files ?? []);
  return {
    isFile: (p) => files.has(p),
    readText: (p) => opts.texts?.[p] ?? null,
    listDir: (p) => opts.dirs?.[p] ?? [],
  };
}
const MAC: DiscoveryDeps = { platform: "darwin", home: "/Users/me", env: { PATH: "/usr/bin:/bin" }, extraDirs: [] };

describe("knownCliFolders", () => {
  it("lists the macOS/Linux install folders, with ~/.claude/local for Claude only", () => {
    const base = ["/Users/me/.local/bin", "/opt/homebrew/bin", "/usr/local/bin", "/Users/me/.npm-global/bin", "/Users/me/.bun/bin", "/Users/me/.volta/bin"];
    expect(knownCliFolders("claude-cli", { ...MAC, ...machine() })).toEqual([
      "/Users/me/.local/bin", "/Users/me/.claude/local", ...base.slice(1),
    ]);
    expect(knownCliFolders("codex-cli", { ...MAC, ...machine() })).toEqual(base);
    expect(knownCliFolders("gemini-cli", { ...MAC, ...machine() })).toEqual(base);
  });

  it("adds the nvm default alias folder, then the highest installed version", () => {
    const dirs = { "/Users/me/.nvm/versions/node": ["v18.19.0", "v20.5.1", "v20.11.0", "v22.1.0", "not-a-version"] };
    const texts = { "/Users/me/.nvm/alias/default": "20\n" };
    const out = knownCliFolders("codex-cli", { ...MAC, ...machine({ dirs, texts }) });
    expect(out.slice(-2)).toEqual([
      "/Users/me/.nvm/versions/node/v20.11.0/bin",
      "/Users/me/.nvm/versions/node/v22.1.0/bin",
    ]);
  });

  it("follows an alias chain such as lts/iron, and honours NVM_DIR", () => {
    const dirs = { "/opt/nvm/versions/node": ["v18.19.0", "v20.5.1", "v22.0.0"] };
    const texts = { "/opt/nvm/alias/default": "lts/iron", "/opt/nvm/alias/lts/iron": "v20.5.1" };
    const out = knownCliFolders("codex-cli", { ...MAC, env: { ...MAC.env, NVM_DIR: "/opt/nvm" }, ...machine({ dirs, texts }) });
    expect(out.slice(-2)).toEqual(["/opt/nvm/versions/node/v20.5.1/bin", "/opt/nvm/versions/node/v22.0.0/bin"]);
    expect(out.some((d) => d.startsWith("/Users/me/.nvm"))).toBe(false);
  });

  it("has no nvm folders when nvm is not installed", () => {
    const out = knownCliFolders("codex-cli", { ...MAC, ...machine() });
    expect(out.some((d) => d.includes(".nvm"))).toBe(false);
  });

  it("lists the Windows folders", () => {
    const win: DiscoveryDeps = {
      platform: "win32",
      home: "C:\\Users\\me",
      env: { USERPROFILE: "C:\\Users\\me", LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local", APPDATA: "C:\\Users\\me\\AppData\\Roaming" },
      ...machine(),
    };
    expect(knownCliFolders("claude-cli", win)).toEqual([
      "C:\\Users\\me\\.local\\bin", "C:\\Users\\me\\AppData\\Local\\Claude", "C:\\Users\\me\\AppData\\Roaming\\npm",
    ]);
    expect(knownCliFolders("codex-cli", win)).toEqual(["C:\\Users\\me\\.local\\bin", "C:\\Users\\me\\AppData\\Roaming\\npm"]);
  });
});

describe("findCliBinary", () => {
  beforeEach(() => rememberLoginShellDirs([]));

  it("uses an existing configured path as custom, and does not guess when it is missing", () => {
    const files = ["/opt/x/claude", "/usr/bin/claude"];
    expect(findCliBinary("claude-cli", "/opt/x/claude", { ...MAC, ...machine({ files }) })).toEqual({ path: "/opt/x/claude", source: "custom" });
    expect(findCliBinary("claude-cli", "/opt/gone/claude", { ...MAC, ...machine({ files }) })).toBeNull();
  });

  it("finds PATH first, then this session's login-shell folders, then the known folders", () => {
    const files = ["/usr/bin/claude", "/Users/me/.asdf/shims/claude", "/Users/me/.local/bin/claude"];
    expect(findCliBinary("claude-cli", "", { ...MAC, ...machine({ files }) })).toEqual({ path: "/usr/bin/claude", source: "path" });
    expect(findCliBinary("claude-cli", "", { ...MAC, ...machine({ files: files.slice(1) }), extraDirs: ["/Users/me/.asdf/shims"] })).toEqual({
      path: "/Users/me/.asdf/shims/claude",
      source: "login-shell",
    });
    expect(findCliBinary("claude-cli", "", { ...MAC, ...machine({ files: files.slice(2) }) })).toEqual({
      path: "/Users/me/.local/bin/claude",
      source: "known-folder",
    });
  });

  it("looks for the right program name per CLI", () => {
    const files = ["/opt/homebrew/bin/codex"];
    expect(findCliBinary("codex-cli", "", { ...MAC, ...machine({ files }) })?.path).toBe("/opt/homebrew/bin/codex");
    expect(findCliBinary("gemini-cli", "", { ...MAC, ...machine({ files }) })).toBeNull();
  });

  it("returns null when nothing exists", () => {
    expect(findCliBinary("gemini-cli", "", { ...MAC, ...machine() })).toBeNull();
  });

  it("searches the folders a Detect click remembered (default extra folders)", () => {
    rememberLoginShellDirs(["/x/bin"]);
    const deps = { platform: "darwin", home: "/h", env: { PATH: "" }, ...machine({ files: ["/x/bin/gemini"] }) };
    expect(findCliBinary("gemini-cli", "", deps)).toEqual({ path: "/x/bin/gemini", source: "login-shell" });
  });

  it("Windows: a native .exe beats an npm .cmd shim, even when the shim comes first on PATH", () => {
    const win: DiscoveryDeps = {
      platform: "win32",
      home: "C:\\Users\\me",
      // The fake file system is case-sensitive, so spell PATHEXT in lower case.
      env: { Path: "C:\\npm;C:\\bin", PATHEXT: ".com;.exe;.bat;.cmd" },
      extraDirs: [],
    };
    expect(findCliBinary("claude-cli", "", { ...win, ...machine({ files: ["C:\\npm\\claude.cmd", "C:\\bin\\claude.exe"] }) })?.path).toBe("C:\\bin\\claude.exe");
    expect(findCliBinary("claude-cli", "", { ...win, ...machine({ files: ["C:\\npm\\claude.cmd"] }) })?.path).toBe("C:\\npm\\claude.cmd");
  });

  it("Windows: finds the native installer folder and completes a configured path without extension", () => {
    const win: DiscoveryDeps = {
      platform: "win32",
      home: "C:\\Users\\me",
      env: { USERPROFILE: "C:\\Users\\me", Path: "C:\\Windows", PATHEXT: ".com;.exe;.bat;.cmd" },
      extraDirs: [],
    };
    expect(findCliBinary("claude-cli", "", { ...win, ...machine({ files: ["C:\\Users\\me\\.local\\bin\\claude.exe"] }) })).toEqual({
      path: "C:\\Users\\me\\.local\\bin\\claude.exe",
      source: "known-folder",
    });
    expect(findCliBinary("codex-cli", "C:\\tools\\codex", { ...win, ...machine({ files: ["C:\\tools\\codex.cmd"] }) })).toEqual({
      path: "C:\\tools\\codex.cmd",
      source: "custom",
    });
  });
});

describe("notFoundHint", () => {
  it("macOS: explains the Dock PATH problem and points at Detect, never says to restart", () => {
    const hint = notFoundHint("claude-cli", "claude", "darwin");
    expect(hint).toContain("npm install -g @anthropic-ai/claude-code");
    expect(hint).toContain("`claude --version`");
    expect(hint).toContain("Obsidian started from the Dock doesn't see your terminal's PATH");
    expect(hint).toContain("click Detect");
    expect(hint).toContain("`which claude`");
    expect(hint).not.toMatch(/reopen Obsidian/i);
    expect(hint).toContain("docs/user/cli-troubleshooting.md");
  });
  it("Windows and Linux: restart advice stays", () => {
    expect(notFoundHint("codex-cli", "codex", "win32")).toMatch(/Quit and reopen Obsidian/);
    expect(notFoundHint("codex-cli", "codex", "win32")).toContain("`where codex`");
    expect(notFoundHint("gemini-cli", "gemini", "linux")).toMatch(/reopen Obsidian/);
    expect(notFoundHint("gemini-cli", "gemini", "linux")).toContain("`which gemini`");
    expect(notFoundHint("gemini-cli", "gemini", "linux")).toContain("@google/gemini-cli");
  });
});

// ---------------------------------------------------------------------------
// Short-lived processes and the login-shell probe
// ---------------------------------------------------------------------------

interface FakeBehaviour { stdout?: string; stderr?: string; code?: number; hang?: boolean; throwOnSpawn?: boolean }
function fakeCp(b: FakeBehaviour) {
  const calls: Array<{ cmd: string; args: string[]; opts: Record<string, unknown> }> = [];
  const killed: boolean[] = [];
  const cp: ChildProcessModule = {
    spawn(cmd, args, opts) {
      if (b.throwOnSpawn) throw new Error("spawn ENOENT");
      calls.push({ cmd, args, opts: opts ?? {} });
      const proc = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        stdin: null,
        pid: 7,
        kill: () => { killed.push(true); return true; },
      });
      if (!b.hang) {
        setTimeout(() => {
          if (b.stdout) proc.stdout.emit("data", Buffer.from(b.stdout));
          if (b.stderr) proc.stderr.emit("data", Buffer.from(b.stderr));
          proc.emit("close", b.code ?? 0, null);
        }, 0);
      }
      return proc as never;
    },
  };
  return { cp, calls, killed };
}

describe("captureProcess", () => {
  it("collects output and the exit code, shell-less with no stdin", async () => {
    const { cp, calls } = fakeCp({ stdout: "out", stderr: "err", code: 3 });
    const r = await captureProcess(cp, "/bin/tool", ["a"], { timeoutMs: 1000, env: { A: "1" } });
    expect(r).toEqual({ code: 3, stdout: "out", stderr: "err", timedOut: false });
    expect(calls[0].opts.shell).toBe(false);
    expect((calls[0].opts.stdio as string[])[0]).toBe("ignore");
    expect(calls[0].opts.env).toEqual({ A: "1" });
  });
  it("reports a spawn failure without throwing", async () => {
    const r = await captureProcess(fakeCp({ throwOnSpawn: true }).cp, "x", [], { timeoutMs: 1000 });
    expect(r.code).toBeNull();
    expect(r.error).toMatch(/ENOENT/);
  });
  it("kills a process that does not finish in time", async () => {
    const { cp, killed } = fakeCp({ hang: true });
    const r = await captureProcess(cp, "x", [], { timeoutMs: 5 });
    expect(r.timedOut).toBe(true);
    expect(r.code).toBeNull();
    expect(killed).toEqual([true]);
  });
});

describe("probeLoginShellPath (A5)", () => {
  beforeEach(() => rememberLoginShellDirs([]));
  const env = { SHELL: "/bin/zsh", HOME: "/Users/me", GITHUB_TOKEN: "secret", ANTHROPIC_API_KEY: "sk" };

  it("runs the login shell non-interactively, keeps existing absolute folders, and remembers them", async () => {
    const { cp, calls } = fakeCp({ stdout: "Welcome back!\n/Users/me/.local/bin:/opt/homebrew/bin:relative/bin:/gone:/opt/homebrew/bin\n" });
    const dirs = await probeLoginShellPath({ childProcess: cp, platform: "darwin", env, isDir: (p) => p !== "/gone" });
    expect(dirs).toEqual(["/Users/me/.local/bin", "/opt/homebrew/bin"]);
    expect(getLoginShellDirs()).toEqual(dirs);
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe("/bin/zsh");
    expect(calls[0].args).toEqual(["-l", "-c", "printenv PATH"]);
    expect(calls[0].args).not.toContain("-i");
    expect(calls[0].opts.shell).toBe(false);
    expect(calls[0].opts.env).toEqual({ SHELL: "/bin/zsh", HOME: "/Users/me" });
  });

  it("falls back to a safe shell when SHELL is not an absolute path", async () => {
    const mac = fakeCp({ stdout: "/usr/bin\n" });
    await probeLoginShellPath({ childProcess: mac.cp, platform: "darwin", env: { SHELL: "zsh\n-i" }, isDir: () => true });
    expect(mac.calls[0].cmd).toBe("/bin/zsh");
    const linux = fakeCp({ stdout: "/usr/bin\n" });
    await probeLoginShellPath({ childProcess: linux.cp, platform: "linux", env: {}, isDir: () => true });
    expect(linux.calls[0].cmd).toBe("/bin/sh");
  });

  it("does nothing on Windows, and returns nothing on failure or timeout", async () => {
    const win = fakeCp({ stdout: "/x" });
    expect(await probeLoginShellPath({ childProcess: win.cp, platform: "win32", env })).toEqual([]);
    expect(win.calls).toHaveLength(0);
    expect(await probeLoginShellPath({ childProcess: fakeCp({ stdout: "/usr/bin", code: 1 }).cp, platform: "darwin", env, isDir: () => true })).toEqual([]);
    const hang = fakeCp({ hang: true });
    expect(await probeLoginShellPath({ childProcess: hang.cp, platform: "darwin", env, timeoutMs: 5, isDir: () => true })).toEqual([]);
    expect(hang.killed).toEqual([true]);
    expect(getLoginShellDirs()).toEqual([]);
  });
});
