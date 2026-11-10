import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { diffLines, diffStats, unifiedDiff } from "../skills/diff";
import { gitBlobSha, isFullSha, sha256Hex } from "../skills/hash";

describe("unifiedDiff (A47)", () => {
  it("returns an empty string for identical text, ignoring CRLF", () => {
    expect(unifiedDiff("a\nb\n", "a\nb\n")).toBe("");
    expect(unifiedDiff("a\r\nb\r\n", "a\nb\n")).toBe("");
  });

  it("shows a single changed line with context and hunk header", () => {
    const out = unifiedDiff("one\ntwo\nthree\nfour\nfive\n", "one\ntwo\nTHREE\nfour\nfive\n", {
      oldLabel: "old",
      newLabel: "new",
    });
    expect(out.split("\n")).toEqual([
      "--- old",
      "+++ new",
      "@@ -1,5 +1,5 @@",
      " one",
      " two",
      "-three",
      "+THREE",
      " four",
      " five",
    ]);
  });

  it("limits context and splits distant changes into separate hunks", () => {
    const base = Array.from({ length: 20 }, (_, i) => `line${i + 1}`);
    const next = [...base];
    next[1] = "CHANGED2";
    next[17] = "CHANGED18";
    const out = unifiedDiff(base.join("\n"), next.join("\n"), { context: 1 });
    const hunks = out.split("\n").filter((l) => l.startsWith("@@"));
    expect(hunks).toEqual(["@@ -1,3 +1,3 @@", "@@ -17,3 +17,3 @@"]);
    expect(out).not.toContain(" line10");
  });

  it("handles pure additions and pure removals", () => {
    expect(unifiedDiff("", "a\nb\n")).toContain("@@ -0,0 +1,2 @@");
    expect(unifiedDiff("a\nb\n", "")).toContain("@@ -1,2 +0,0 @@");
    const ops = diffLines("a\n", "a\nb\nc\n");
    expect(diffStats(ops)).toEqual({ added: 2, removed: 0 });
  });

  it("finds the minimal change for inserts in the middle", () => {
    const ops = diffLines("a\nb\nd\ne\n", "a\nb\nc\nd\ne\n");
    expect(ops.filter((o) => o.type !== "eq")).toEqual([{ type: "add", line: "c" }]);
  });

  it("is deterministic", () => {
    const a = "x\ny\nz\n";
    const b = "x\nQ\nz\nw\n";
    expect(unifiedDiff(a, b)).toBe(unifiedDiff(a, b));
  });
});

describe("hashing (A48)", () => {
  it("sha256Hex matches node's sha256", async () => {
    const text = "---\nname: ship\n---\nbody ✓";
    expect(await sha256Hex(text)).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
  });

  it("gitBlobSha matches git's blob object id", async () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(await gitBlobSha("hello\n")).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
    const text = "---\nname: x\n---\nünïcode\n";
    const bytes = Buffer.from(text, "utf8");
    const expected = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    expect(await gitBlobSha(text)).toBe(expected);
  });

  it("isFullSha accepts only 40 lowercase hex characters", () => {
    expect(isFullSha("f0cd9f8c4b453c1eadd714e4149174ee01179eae")).toBe(true);
    expect(isFullSha("f0cd9f8")).toBe(false);
    expect(isFullSha("main")).toBe(false);
    expect(isFullSha("F0CD9F8C4B453C1EADD714E4149174EE01179EAE")).toBe(false);
  });
});
