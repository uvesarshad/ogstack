import { describe, it, expect } from "vitest";
import { isExcluded, isExcludedPath, isPrivateByFrontmatter } from "../privacy";

const appWith = (fm: Record<string, unknown> | undefined) =>
  ({ metadataCache: { getFileCache: () => (fm ? { frontmatter: fm } : null) } }) as never;
const file = (path: string) => ({ path }) as never;

describe("privacy", () => {
  it("excludes folders and their children, case-insensitively", () => {
    expect(isExcludedPath("Journal/2026/a.md", ["journal"])).toBe(true);
    expect(isExcludedPath("Journal.md", ["journal"])).toBe(false);
    expect(isExcludedPath("Journalism/a.md", ["Journal"])).toBe(false);
    expect(isExcludedPath("a.md", [])).toBe(false);
    expect(isExcludedPath("a.md", ["", "/"])).toBe(false);
  });
  it("honours private frontmatter (bool or string)", () => {
    expect(isPrivateByFrontmatter(appWith({ private: true }), file("a.md"), "private")).toBe(true);
    expect(isPrivateByFrontmatter(appWith({ private: "true" }), file("a.md"), "private")).toBe(true);
    expect(isPrivateByFrontmatter(appWith({ private: false }), file("a.md"), "private")).toBe(false);
    expect(isPrivateByFrontmatter(appWith(undefined), file("a.md"), "private")).toBe(false);
  });
  it("combines both", () => {
    expect(isExcluded(appWith({}), file("Secret/x.md"), { excludeFolders: ["Secret"] })).toBe(true);
    expect(isExcluded(appWith({ private: true }), file("x.md"), {})).toBe(true);
    expect(isExcluded(appWith({}), file("x.md"), {})).toBe(false);
  });
});
