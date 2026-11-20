import { describe, it, expect } from "vitest";
import {
  ProviderAbortError,
  ProviderHttpError,
  ProviderNetworkError,
  ProviderStreamError,
  ProviderTimeoutError,
  describeProviderError,
} from "../../providers/errors";
import { CliError, classifyCliErrorText, describeCliError, isEnvKeySource } from "../../providers/cli";

describe("typed errors keep the legacy shapes", () => {
  it("abort is named AbortError", () => {
    expect(new ProviderAbortError().name).toBe("AbortError");
  });
  it("timeout keeps message 'timeout' and reports kind", () => {
    const e = new ProviderTimeoutError("idle", 60_000);
    expect(e.message).toBe("timeout");
    expect(e.kind).toBe("idle");
    expect(e.name).not.toBe("AbortError");
  });
  it("http error exposes status and body", () => {
    const e = new ProviderHttpError(429, "slow down");
    expect(e).toMatchObject({ status: 429, body: "slow down" });
  });
  it("network error is status 0", () => {
    expect(new ProviderNetworkError("ECONNREFUSED").status).toBe(0);
  });
});

describe("describeProviderError", () => {
  it("maps HTTP statuses to plain language", () => {
    expect(describeProviderError(new ProviderHttpError(400, "prompt is too long: 250000 tokens > 200000 maximum"))).toMatch(/too long/i);
    expect(describeProviderError(new ProviderHttpError(400, "bad field"))).toMatch(/rejected the request/i);
    expect(describeProviderError(new ProviderHttpError(401, ""))).toMatch(/API key/);
    expect(describeProviderError(new ProviderHttpError(403, ""))).toMatch(/API key/);
    expect(describeProviderError(new ProviderHttpError(404, ""))).toMatch(/Model not found/);
    expect(describeProviderError(new ProviderHttpError(408, ""))).toMatch(/timed out/);
    expect(describeProviderError(new ProviderHttpError(429, ""))).toMatch(/Rate limit/);
    expect(describeProviderError(new ProviderHttpError(529, ""))).toMatch(/overloaded/);
    expect(describeProviderError(new ProviderHttpError(503, ""))).toMatch(/overloaded/);
    expect(describeProviderError(new ProviderHttpError(500, ""))).toMatch(/server error/);
    expect(describeProviderError(new ProviderNetworkError("x"))).toMatch(/Cannot reach/);
  });

  it("distinguishes idle timeout, total timeout and user abort", () => {
    expect(describeProviderError(new ProviderTimeoutError("idle", 60_000))).toMatch(/stopped responding/);
    expect(describeProviderError(new ProviderTimeoutError("total", 600_000))).toMatch(/cut off/);
    expect(describeProviderError(new ProviderAbortError())).toBe("Stopped.");
    const dom = new Error("x");
    dom.name = "AbortError";
    expect(describeProviderError(dom)).toBe("Stopped.");
  });

  it("explains in-stream errors", () => {
    expect(describeProviderError(new ProviderStreamError("Overloaded", "overloaded_error"))).toMatch(/overloaded/);
    expect(describeProviderError(new ProviderStreamError("boom"))).toMatch(/boom/);
  });

  it("handles legacy plain {status, body} objects and unknown values", () => {
    expect(describeProviderError({ status: 401, body: "no" })).toMatch(/API key/);
    expect(describeProviderError(new Error("something odd"))).toBe("something odd");
    expect(describeProviderError("plain")).toBe("plain");
    expect(describeProviderError(undefined)).toMatch(/Something went wrong/);
  });

  it("uses a CliError's plain-language body as-is (never the status-0 'cannot reach' text)", () => {
    const body = describeCliError("not_signed_in", "claude-cli");
    expect(describeProviderError(new CliError(body, "not_signed_in"))).toBe(body);
    expect(describeProviderError(new CliError("Codex CLI failed."))).toBe("Codex CLI failed.");
    expect(describeProviderError(new CliError("Codex CLI failed.", "unknown", "Run `codex login`."))).toBe("Codex CLI failed. Run `codex login`.");
    expect(describeProviderError(new CliError("Run `codex login`.", "unknown", "Run `codex login`."))).toBe("Run `codex login`.");
    expect(describeProviderError(new CliError(""))).toMatch(/reported an error/);
    expect(describeProviderError(new CliError("x"))).not.toMatch(/Cannot reach/);
  });
});

// ---------------------------------------------------------------------------
// CLI failures (A10)
// ---------------------------------------------------------------------------

describe("describeCliError", () => {
  it("tells the user how to sign in, per CLI", () => {
    expect(describeCliError("not_signed_in", "claude-cli")).toMatch(/^Claude Code CLI is not signed in\..*`claude`.*sign in/);
    expect(describeCliError("not_signed_in", "codex-cli")).toMatch(/^Codex CLI .*`codex login`/);
    expect(describeCliError("not_signed_in", "gemini-cli")).toMatch(/^Gemini CLI .*`gemini`.*sign in/);
    expect(describeCliError("auth_failed", "codex-cli")).toMatch(/rejected or has expired.*`codex login`/);
  });

  it("explains the billing-key trap when Claude used a key from the environment", () => {
    for (const code of ["auth_failed", "billing"] as const) {
      const t = describeCliError(code, "claude-cli", { apiKeySource: "ANTHROPIC_API_KEY" });
      expect(t).toContain("An ANTHROPIC_API_KEY in Obsidian's environment is being used instead of your CLI login");
      expect(t).toContain("'Use the CLI's own login only' in Settings → ogstack, or remove the variable");
    }
    expect(describeCliError("auth_failed", "claude-cli", { apiKeySource: "ANTHROPIC_AUTH_TOKEN" })).toContain("An ANTHROPIC_AUTH_TOKEN in Obsidian's environment");
    expect(describeCliError("auth_failed", "claude-cli", { apiKeySource: "none" })).not.toContain("environment");
    expect(describeCliError("auth_failed", "claude-cli", { apiKeySource: "apiKeyHelper" })).toContain("apiKeyHelper");
    expect(isEnvKeySource("ANTHROPIC_API_KEY")).toBe(true);
    expect(isEnvKeySource("none")).toBe(false);
    expect(isEnvKeySource("apiKeyHelper")).toBe(false);
    expect(isEnvKeySource(undefined)).toBe(false);
  });

  it("says when a usage limit resets, in local time", () => {
    const soon = Math.floor(Date.now() / 1000) + 3600;
    const expected = new Date(soon * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    expect(describeCliError("usage_limit", "claude-cli", { resetsAt: soon })).toBe(`You have reached Claude Code CLI's usage limit for now. It resets at ${expected}.`);
    const later = Math.floor(Date.now() / 1000) + 3 * 86_400;
    expect(describeCliError("usage_limit", "claude-cli", { resetsAt: later })).toMatch(/It resets at .+\.$/);
    expect(describeCliError("usage_limit", "codex-cli")).toMatch(/usage limit.*Try again later/);
  });

  it("covers every code with a short sentence and a next step", () => {
    const codes = ["not_signed_in", "auth_failed", "org_not_allowed", "billing", "usage_limit", "rate_limit", "overloaded",
      "model_not_found", "session_missing", "unknown_option", "not_found", "timeout", "unknown"] as const;
    for (const kind of ["claude-cli", "codex-cli", "gemini-cli"] as const) {
      for (const code of codes) {
        const t = describeCliError(code, kind);
        expect(t.length, `${kind} ${code}`).toBeGreaterThan(20);
        expect(t.length, `${kind} ${code}`).toBeLessThan(320);
        expect(t, `${kind} ${code}`).toMatch(/\.$/);
      }
    }
    expect(describeCliError("unknown_option", "claude-cli")).toMatch(/may be too old for the safety flags.*[Uu]pdate it/);
    expect(describeCliError("session_missing", "claude-cli")).toMatch(/earlier conversation/);
    expect(describeCliError("not_found", "codex-cli", { requestedName: "/opt/codex" })).toContain('"/opt/codex"');
  });

  it("appends a short, redacted raw message only where it adds information", () => {
    const raw = "Model claude-9 does not exist. key sk-ant-api03-abcdefghijklmnopqrst " + "x".repeat(400);
    const t = describeCliError("model_not_found", "claude-cli", { rawMessage: raw });
    expect(t).toContain("The CLI said:");
    expect(t).toContain("[redacted]");
    expect(t).not.toContain("sk-ant-api03");
    expect(t.length).toBeLessThan(400);
    expect(describeCliError("unknown", "codex-cli", { rawMessage: "stream disconnected" })).toBe('Codex CLI reported an error. The CLI said: "stream disconnected"');
    expect(describeCliError("not_signed_in", "claude-cli", { rawMessage: "Not logged in · Please run /login" })).not.toContain("The CLI said");
    expect(describeCliError("session_missing", "claude-cli", { rawMessage: "No conversation found" })).not.toContain("The CLI said");
  });
});

describe("classifyCliErrorText", () => {
  it("classifies CLI error text (in-band or stderr)", () => {
    expect(classifyCliErrorText("No conversation found with session ID: x")).toBe("session_missing");
    expect(classifyCliErrorText("error: unknown option '--tools'")).toBe("unknown_option");
    expect(classifyCliErrorText("Not logged in · Please run /login")).toBe("not_signed_in");
    expect(classifyCliErrorText("Invalid API key · Fix external API key")).toBe("auth_failed");
    expect(classifyCliErrorText("Your organization has been disabled.")).toBe("org_not_allowed");
    expect(classifyCliErrorText("Credit balance is too low")).toBe("billing");
    expect(classifyCliErrorText("Claude AI usage limit reached|1795248000")).toBe("usage_limit");
    expect(classifyCliErrorText("429 Too Many Requests")).toBe("rate_limit");
    expect(classifyCliErrorText("429 Too Many Requests", true)).toBe("usage_limit");
    expect(classifyCliErrorText("API Error: 529 Overloaded")).toBe("overloaded");
    expect(classifyCliErrorText("There's an issue with the selected model (x). It may not exist or you may not have access to it.")).toBe("model_not_found");
    expect(classifyCliErrorText("something odd")).toBeUndefined();
    expect(classifyCliErrorText("")).toBeUndefined();
  });
});
