import { describe, it, expect } from "vitest";
import { isSafeCliPath, isSafeModelName, MAX_CLI_PATH_LENGTH } from "../../providers/cli";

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
