import { describe, it, expect, beforeEach } from "vitest";
import { EventEmitter } from "events";
import {
  clearCliStatusCache,
  describeCliStatus,
  getCliStatus,
  getCliStatusCached,
  parseClaudeAuthStatus,
  peekCliStatus,
  type CliStatus,
  type CliStatusOptions,
} from "../../providers/cli/status";
import { clearGeminiProbeCache } from "../../providers/cli/binary";
import type { ChildProcessModule } from "../../providers/cli";
import { migrateSettings, type GStackSettings } from "../../settings";

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

interface Reply { stdout?: string; stderr?: string; code?: number; hang?: boolean; error?: string }
interface Call { cmd: string; args: string[]; opts: Record<string, unknown> }

// Replies are looked up by the CLI's own arguments (`--version`, `auth status`, `login status`).
function fakeCp(replies: Record<string, Reply>) {
  const calls: Call[] = [];
  const cp: ChildProcessModule = {
    spawn(cmd, args, opts) {
      calls.push({ cmd, args, opts: opts ?? {} });
      const key = ["--version", "auth status", "login status"].find((k) => args.join(" ").includes(k)) ?? args.join(" ");
      const r = replies[key] ?? { code: 1, stderr: "unexpected command" };
      const proc = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        stdin: null,
        pid: 9,
        kill: () => true,
      });
      if (!r.hang) {
        setTimeout(() => {
          if (r.error) { proc.emit("error", new Error(r.error)); return; }
          if (r.stdout) proc.stdout.emit("data", Buffer.from(r.stdout));
          if (r.stderr) proc.stderr.emit("data", Buffer.from(r.stderr));
          proc.emit("close", r.code ?? 0, null);
        }, 0);
      }
      return proc as never;
    },
  };
  return { cp, calls };
}

function opts(cp: ChildProcessModule, over: Partial<CliStatusOptions> = {}, binary = "/usr/local/bin/claude"): CliStatusOptions {
  return {
    childProcess: cp,
    platform: "darwin",
    env: { PATH: "/usr/local/bin:/usr/bin", HOME: "/Users/me", GITHUB_TOKEN: "ghp_secret" },
    discovery: { home: "/Users/me", isFile: (p) => p === binary, readText: () => null, listDir: () => [], extraDirs: [] },
    timeoutMs: 1000,
    ...over,
  };
}

const settings = (over: Partial<GStackSettings> = {}): GStackSettings => migrateSettings(over);

const AUTH_PRIVATE = {
  email: "someone@example.com",
  orgId: "org-123456",
  orgName: "Secret Org Ltd",
};

beforeEach(() => clearCliStatusCache());

// ---------------------------------------------------------------------------
// Claude Code
// ---------------------------------------------------------------------------

describe("getCliStatus: Claude Code", () => {
  it("reads a subscription login without ever keeping the account details", async () => {
    const { cp, calls } = fakeCp({
      "--version": { stdout: "2.1.329 (Claude Code)\n" },
      "auth status": { stdout: JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiKeySource: "none", subscriptionType: "max", ...AUTH_PRIVATE }) },
    });
    const st = await getCliStatus("claude-cli", settings(), opts(cp));
    expect(st).toMatchObject({
      installed: true,
      path: "/usr/local/bin/claude",
      source: "path",
      version: "2.1.329",
      signedIn: true,
      billing: "subscription",
    });
    expect(st.detail).toContain("(max)");
    expect(st.fix).toBeUndefined();
    expect(JSON.stringify(st)).not.toMatch(/someone@example|org-123456|Secret Org/);
    expect(calls.map((c) => c.args)).toEqual([["--version"], ["auth", "status"]]);
  });

  it("flags an API key as the billing method and names only the variable", async () => {
    const { cp } = fakeCp({
      "--version": { stdout: "2.1.329\n" },
      "auth status": { stdout: JSON.stringify({ loggedIn: true, authMethod: "api_key", apiKeySource: "ANTHROPIC_API_KEY", ...AUTH_PRIVATE }) },
    });
    const st = await getCliStatus("claude-cli", settings(), opts(cp));
    expect(st.billing).toBe("api-key");
    expect(st.signedIn).toBe(true);
    expect(st.detail).toContain("ANTHROPIC_API_KEY");
    expect(st.detail).toMatch(/not a subscription/);
    expect(st.fix).toMatch(/own login only/);
  });

  it("maps the other auth methods", async () => {
    const run = async (auth: Record<string, unknown>, code = 0): Promise<CliStatus> => {
      const { cp } = fakeCp({ "--version": { stdout: "2.1.329" }, "auth status": { stdout: JSON.stringify({ ...auth, ...AUTH_PRIVATE }), code } });
      return getCliStatus("claude-cli", settings(), opts(cp));
    };
    expect(await run({ loggedIn: true, authMethod: "oauth_token" })).toMatchObject({ billing: "subscription", signedIn: true });
    expect(await run({ loggedIn: true, authMethod: "api_key_helper" })).toMatchObject({ billing: "helper", signedIn: true });
    expect(await run({ loggedIn: true, authMethod: "third_party" })).toMatchObject({ billing: "cloud", signedIn: true });
    expect(await run({ loggedIn: true, authMethod: "something-new" })).toMatchObject({ billing: "unknown", signedIn: true });
    const out = await run({ loggedIn: false, authMethod: "none" }, 1);
    expect(out).toMatchObject({ billing: "none", signedIn: false });
    expect(out.fix).toContain("claude auth login");
    expect(await run({ loggedIn: false, authMethod: "claude.ai" }, 1)).toMatchObject({ signedIn: false });
  });

  it("says plainly when this version cannot report its sign-in state", async () => {
    const { cp } = fakeCp({ "--version": { stdout: "1.0.0" }, "auth status": { code: 1, stderr: "error: unknown command 'auth'" } });
    const st = await getCliStatus("claude-cli", settings(), opts(cp));
    expect(st).toMatchObject({ installed: true, signedIn: null, billing: "unknown" });
    expect(st.detail).toMatch(/can't report its sign-in state/);
  });

  it("is not found when the program is nowhere, without starting anything", async () => {
    const { cp, calls } = fakeCp({});
    const st = await getCliStatus("claude-cli", settings(), opts(cp, {}, "/nowhere/claude"));
    expect(st).toMatchObject({ installed: false, path: "", source: null, signedIn: null });
    expect(st.fix).toContain("npm install -g @anthropic-ai/claude-code");
    expect(st.fix).toContain("click Detect");
    expect(calls).toHaveLength(0);
  });

  it("refuses a saved path that belongs to another CLI", async () => {
    const { cp, calls } = fakeCp({});
    const st = await getCliStatus("claude-cli", settings({ cliPaths: { "claude-cli": "/opt/bin/codex" } }), opts(cp));
    expect(st.installed).toBe(false);
    expect(st.detail).toMatch(/different CLI/);
    expect(calls).toHaveLength(0);
  });

  it("uses the saved path and reports it as custom", async () => {
    const { cp } = fakeCp({ "--version": { stdout: "2.1.329" }, "auth status": { stdout: JSON.stringify({ loggedIn: true, authMethod: "claude.ai" }) } });
    const st = await getCliStatus("claude-cli", settings({ cliPaths: { "claude-cli": "/opt/x/claude" } }), opts(cp, {}, "/opt/x/claude"));
    expect(st).toMatchObject({ installed: true, path: "/opt/x/claude", source: "custom" });
  });

  it("explains a saved path that does not exist", async () => {
    const { cp } = fakeCp({});
    const st = await getCliStatus("claude-cli", settings({ cliPaths: { "claude-cli": "/opt/gone/claude" } }), opts(cp));
    expect(st).toMatchObject({ installed: false });
    expect(st.detail).toMatch(/saved path/);
  });

  it("reports a program that will not run, and spots a missing Node", async () => {
    const plain = await getCliStatus("claude-cli", settings(), opts(fakeCp({ "--version": { code: 2 } }).cp));
    expect(plain).toMatchObject({ installed: true, signedIn: null });
    expect(plain.detail).toMatch(/exited with code 2/);
    expect(plain.fix).toContain("claude --version");

    const node = await getCliStatus("claude-cli", settings(), opts(fakeCp({ "--version": { code: 127, stderr: "env: node: No such file or directory" } }).cp));
    expect(node.fix).toMatch(/Node\.js/);
  });

  it("gives up on a hung command after the time limit", async () => {
    const st = await getCliStatus("claude-cli", settings(), opts(fakeCp({ "--version": { hang: true } }).cp, { timeoutMs: 5 }));
    expect(st.installed).toBe(true);
    expect(st.detail).toMatch(/didn't answer within/);
  });

  it("runs with the scrubbed child environment and no shell", async () => {
    const { cp, calls } = fakeCp({ "--version": { stdout: "2.1.329" }, "auth status": { stdout: "{}" } });
    await getCliStatus("claude-cli", settings(), opts(cp));
    for (const c of calls) {
      expect(c.cmd).toBe("/usr/local/bin/claude");
      expect(c.opts.shell).toBe(false);
      const env = c.opts.env as Record<string, string>;
      expect(env.GITHUB_TOKEN).toBeUndefined();
      expect(env.NO_COLOR).toBe("1");
      expect(env.PATH.split(":")[0]).toBe("/usr/local/bin");
      expect((c.opts.stdio as string[])[0]).toBe("ignore");
    }
  });
});

describe("parseClaudeAuthStatus", () => {
  it("keeps only the four named fields", () => {
    const text = `banner line\n${JSON.stringify({ loggedIn: true, authMethod: "claude.ai", apiKeySource: "none", subscriptionType: "pro", ...AUTH_PRIVATE })}\n`;
    const parsed = parseClaudeAuthStatus(text);
    expect(parsed).toEqual({ loggedIn: true, authMethod: "claude.ai", apiKeySource: "none", subscriptionType: "pro" });
    expect(JSON.stringify(parsed)).not.toMatch(/someone@|org-1|Secret Org/);
  });
  it("drops odd values and rejects non-JSON", () => {
    expect(parseClaudeAuthStatus(JSON.stringify({ loggedIn: "yes", apiKeySource: "has spaces; rm", subscriptionType: "x".repeat(40) }))).toEqual({});
    expect(parseClaudeAuthStatus("not json")).toBeNull();
    expect(parseClaudeAuthStatus("[1,2]")).toBeNull();
    expect(parseClaudeAuthStatus("{broken")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Codex and Gemini
// ---------------------------------------------------------------------------

describe("getCliStatus: Codex CLI", () => {
  const codexOpts = (cp: ChildProcessModule): CliStatusOptions => opts(cp, {}, "/usr/local/bin/codex");

  it("recognises a ChatGPT login as a subscription", async () => {
    const { cp, calls } = fakeCp({ "--version": { stdout: "codex-cli 0.169.0\n" }, "login status": { stdout: "Logged in using ChatGPT\n" } });
    const st = await getCliStatus("codex-cli", settings(), codexOpts(cp));
    expect(st).toMatchObject({ installed: true, version: "0.169.0", signedIn: true, billing: "subscription" });
    expect(calls.map((c) => c.args)).toEqual([["--version"], ["login", "status"]]);
  });

  it("flags an API key login and never echoes the (masked) key", async () => {
    const { cp } = fakeCp({ "--version": { stdout: "0.169.0" }, "login status": { stdout: "Logged in using an API key - sk-proj-***abcd\n" } });
    const st = await getCliStatus("codex-cli", settings(), codexOpts(cp));
    expect(st).toMatchObject({ billing: "api-key", signedIn: true });
    expect(JSON.stringify(st)).not.toContain("sk-proj");
    expect(st.fix).toContain("codex login");
  });

  describe("CODEX_API_KEY billing trap (live, Codex 0.169)", () => {
    const login = { "--version": { stdout: "0.169.0" }, "login status": { stdout: "Logged in using ChatGPT\n" } };
    const withEnv = (cp: ChildProcessModule, extra: Record<string, string>): CliStatusOptions =>
      ({ ...codexOpts(cp), env: { PATH: "/usr/local/bin:/usr/bin", HOME: "/Users/me", ...extra } });

    it("reports API-key billing when CODEX_API_KEY reaches the child, though the login says ChatGPT", async () => {
      const { cp, calls } = fakeCp(login);
      const st = await getCliStatus("codex-cli", settings({ cliLoginOnly: false }), withEnv(cp, { CODEX_API_KEY: "sk-fake-codex-key" }));
      expect(st).toMatchObject({ installed: true, signedIn: true, billing: "api-key" });
      expect(st.detail).toContain("CODEX_API_KEY");
      expect(st.fix).toContain("Use the CLI's own login only");
      expect(st.fix).toContain("remove CODEX_API_KEY");
      expect(JSON.stringify(st)).not.toContain("sk-fake-codex-key");
      expect(describeCliStatus(st)).toMatch(/^⚠/);
      expect(calls.map((c) => c.args)).toEqual([["--version"]]);
    });

    it("also sees it in the CLI's extra variables", async () => {
      const { cp } = fakeCp(login);
      const st = await getCliStatus("codex-cli", settings({ cliLoginOnly: false, cliEnv: { "codex-cli": "CODEX_API_KEY=sk-fake" } }), withEnv(cp, {}));
      expect(st.billing).toBe("api-key");
    });

    it("is not reported when 'Use the CLI's own login only' strips the variable", async () => {
      const { cp } = fakeCp(login);
      const st = await getCliStatus("codex-cli", settings({ cliLoginOnly: true }), withEnv(cp, { CODEX_API_KEY: "sk-fake" }));
      expect(st).toMatchObject({ signedIn: true, billing: "subscription" });
    });

    it("ignores OPENAI_API_KEY: codex exec does not use it", async () => {
      const { cp } = fakeCp(login);
      const st = await getCliStatus("codex-cli", settings({ cliLoginOnly: false }), withEnv(cp, { OPENAI_API_KEY: "sk-fake" }));
      expect(st).toMatchObject({ signedIn: true, billing: "subscription" });
    });

    it("a changed extra variable is not served from the status cache", async () => {
      const { cp } = fakeCp(login);
      const o = withEnv(cp, {});
      const first = await getCliStatusCached("codex-cli", settings({ cliLoginOnly: false }), o);
      expect(first.billing).toBe("subscription");
      const second = await getCliStatusCached("codex-cli", settings({ cliLoginOnly: false, cliEnv: { "codex-cli": "CODEX_API_KEY=sk-fake" } }), o);
      expect(second.billing).toBe("api-key");
    });
  });

  it("treats a failing or 'not logged in' status as signed out", async () => {
    const out = await getCliStatus("codex-cli", settings(), codexOpts(fakeCp({ "--version": { stdout: "0.169.0" }, "login status": { code: 1, stderr: "Not logged in" } }).cp));
    expect(out).toMatchObject({ signedIn: false, billing: "none" });
    expect(out.fix).toContain("codex login");
  });

  it("does not guess when the status command hangs", async () => {
    const st = await getCliStatus("codex-cli", settings(), { ...codexOpts(fakeCp({ "--version": { stdout: "0.169.0" }, "login status": { hang: true } }).cp), timeoutMs: 5 });
    expect(st).toMatchObject({ signedIn: null });
  });
});

describe("getCliStatus: Gemini CLI", () => {
  beforeEach(() => clearGeminiProbeCache());

  it("checks the version and the help text only, and says the sign-in state can't be checked", async () => {
    const { cp, calls } = fakeCp({ "--version": { stdout: "0.20.1\n" }, "--help": { stdout: "Options:\n  --model\n" } });
    const st = await getCliStatus("gemini-cli", settings(), opts(cp, {}, "/usr/local/bin/gemini"));
    expect(st).toMatchObject({ installed: true, version: "0.20.1", signedIn: null, billing: "unknown", structuredOutput: false });
    expect(st.detail).toMatch(/Send a test message/);
    expect(calls.map((c) => c.args)).toEqual([["--version"], ["--help"]]);
  });

  it("reports structured output when --help lists stream-json, and asks only once per binary", async () => {
    const help = "Options:\n  --output-format  The format of the CLI output  [choices: \"text\", \"json\", \"stream-json\"]\n";
    const { cp, calls } = fakeCp({ "--version": { stdout: "0.30.0\n" }, "--help": { stdout: help } });
    const o = opts(cp, {}, "/usr/local/bin/gemini");
    expect(await getCliStatus("gemini-cli", settings(), o)).toMatchObject({ structuredOutput: true });
    expect(await getCliStatus("gemini-cli", settings(), o)).toMatchObject({ structuredOutput: true });
    expect(calls.filter((c) => c.args.includes("--help"))).toHaveLength(1);
  });

  it("leaves structuredOutput out when the help probe fails", async () => {
    const { cp } = fakeCp({ "--version": { stdout: "0.30.0\n" }, "--help": { hang: true } });
    const st = await getCliStatus("gemini-cli", settings(), { ...opts(cp, {}, "/usr/local/bin/gemini"), timeoutMs: 5 });
    expect(st.installed).toBe(true);
    expect(st).not.toHaveProperty("structuredOutput");
  });
});

describe("getCliStatus: platform details", () => {
  it("runs a Windows .cmd shim through cmd.exe with verbatim arguments", async () => {
    const shim = "C:\\Users\\me\\AppData\\Roaming\\npm\\codex.cmd";
    const { cp, calls } = fakeCp({ "--version": { stdout: "0.169.0" }, "login status": { stdout: "Logged in using ChatGPT" } });
    await getCliStatus("codex-cli", settings({ cliPaths: { "codex-cli": shim } }), {
      childProcess: cp,
      platform: "win32",
      env: { ComSpec: "C:\\Windows\\System32\\cmd.exe", Path: "C:\\Windows" },
      discovery: { home: "C:\\Users\\me", isFile: (p) => p === shim, extraDirs: [] },
      timeoutMs: 1000,
    });
    expect(calls[0].cmd).toBe("C:\\Windows\\System32\\cmd.exe");
    expect(calls[0].args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(calls[0].opts.windowsVerbatimArguments).toBe(true);
    expect(calls[0].opts.shell).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

describe("getCliStatusCached", () => {
  const replies = { "--version": { stdout: "2.1.329" }, "auth status": { stdout: JSON.stringify({ loggedIn: true, authMethod: "claude.ai" }) } };

  it("runs once, serves the cache, and runs again on force or after a settings change", async () => {
    const { cp, calls } = fakeCp(replies);
    const o = opts(cp);
    const s = settings();
    expect(peekCliStatus("claude-cli", s)).toBeNull();
    const [a, b] = await Promise.all([getCliStatusCached("claude-cli", s, o), getCliStatusCached("claude-cli", s, o)]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(2); // --version + auth status, once
    expect(peekCliStatus("claude-cli", s)).toBe(a);
    await getCliStatusCached("claude-cli", s, o);
    expect(calls).toHaveLength(2);
    await getCliStatusCached("claude-cli", s, { ...o, force: true });
    expect(calls).toHaveLength(4);
    // A different saved path is a different question.
    expect(peekCliStatus("claude-cli", settings({ cliPaths: { "claude-cli": "/x/claude" } }))).toBeNull();
    expect(peekCliStatus("claude-cli", settings({ cliLoginOnly: false }))).toBeNull();
    clearCliStatusCache();
    expect(peekCliStatus("claude-cli")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Card text
// ---------------------------------------------------------------------------

describe("describeCliStatus", () => {
  const base: CliStatus = { installed: true, path: "/usr/local/bin/claude", source: "known-folder", version: "2.1.329", signedIn: true, billing: "subscription", detail: "Signed in." };

  it("shows a tick, version, path, how it was found, and the sign-in line", () => {
    expect(describeCliStatus(base)).toBe("✓ Installed v2.1.329 at /usr/local/bin/claude (found in a standard install folder). Signed in.");
  });
  it("warns on an API key and crosses out a signed-out or missing CLI", () => {
    expect(describeCliStatus({ ...base, billing: "api-key", fix: "Do X." })).toMatch(/^⚠ .*Do X\.$/);
    expect(describeCliStatus({ ...base, signedIn: false, fix: "Run login." })).toMatch(/^✕ /);
    expect(describeCliStatus({ installed: false, path: "", source: null, signedIn: null, billing: "unknown", detail: "Not here.", fix: "Install it." })).toBe("✕ Not found. Not here. Install it.");
  });
});
