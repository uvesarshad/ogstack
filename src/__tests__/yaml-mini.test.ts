import { describe, it, expect } from "vitest";
import { parseYamlFrontmatter } from "../yaml-mini";

describe("parseYamlFrontmatter", () => {
  it("parses plain key: value pairs", () => {
    expect(parseYamlFrontmatter("name: research\ndesc: a brief")).toEqual({
      name: "research",
      desc: "a brief",
    });
  });

  it("preserves colons inside values", () => {
    expect(parseYamlFrontmatter(`title: "hello: world"`)).toEqual({
      title: "hello: world",
    });
  });

  it("handles double-quoted values with escapes", () => {
    expect(parseYamlFrontmatter(`x: "she said \\"hi\\""`)).toEqual({
      x: 'she said "hi"',
    });
  });

  it("handles single-quoted values with doubled-quote escape", () => {
    expect(parseYamlFrontmatter(`x: 'it''s fine'`)).toEqual({
      x: "it's fine",
    });
  });

  it("skips blank lines and # comments", () => {
    const yaml = `# preamble\nname: x\n\n# mid comment\ndesc: y`;
    expect(parseYamlFrontmatter(yaml)).toEqual({ name: "x", desc: "y" });
  });

  it("strips trailing inline comments", () => {
    expect(parseYamlFrontmatter(`name: x  # explain`)).toEqual({ name: "x" });
  });

  it("does not treat # inside quotes as a comment", () => {
    expect(parseYamlFrontmatter(`tag: "#focus"`)).toEqual({ tag: "#focus" });
  });

  it("rejects duplicate keys (ambiguous)", () => {
    expect(parseYamlFrontmatter("a: 1\na: 2")).toBeNull();
  });

  it("rejects keys with invalid characters", () => {
    expect(parseYamlFrontmatter("bad key: x")).toBeNull();
    expect(parseYamlFrontmatter("123key: x")).toBeNull();
  });

  it("rejects lines without a key colon", () => {
    expect(parseYamlFrontmatter("just text")).toBeNull();
  });

  it("rejects malformed quoted strings", () => {
    expect(parseYamlFrontmatter(`x: "unterminated`)).toBeNull();
  });

  it("preserves bracket-list values as raw strings (caller parses)", () => {
    expect(parseYamlFrontmatter("tools: [a, b, c]")).toEqual({
      tools: "[a, b, c]",
    });
  });

  it("supports hyphens and underscores in keys", () => {
    expect(parseYamlFrontmatter("max-rounds: 10\nauto_insert: true")).toEqual({
      "max-rounds": "10",
      auto_insert: "true",
    });
  });

  it("treats empty values as empty string", () => {
    expect(parseYamlFrontmatter("flag:")).toEqual({ flag: "" });
  });

  it("parses `|` block scalars preserving newlines", () => {
    const yaml = "description: |\n  line one\n  line two\nname: x";
    expect(parseYamlFrontmatter(yaml)).toEqual({
      description: "line one\nline two",
      name: "x",
    });
  });

  it("parses `>` folded block scalars by joining with spaces", () => {
    const yaml = "description: >\n  line one\n  line two\nname: x";
    expect(parseYamlFrontmatter(yaml)).toEqual({
      description: "line one line two",
      name: "x",
    });
  });

  it("parses block sequences under an empty-value key", () => {
    const yaml = "triggers:\n  - one\n  - two\n  - three\nname: x";
    expect(parseYamlFrontmatter(yaml)).toEqual({
      triggers: "[one, two, three]",
      name: "x",
    });
  });

  it("strips surrounding quotes inside block sequence items", () => {
    const yaml = `tags:\n  - "with space"\n  - 'quoted'`;
    expect(parseYamlFrontmatter(yaml)).toEqual({
      tags: "[with space, quoted]",
    });
  });

  it("tolerantly skips indented map-style continuations we don't model", () => {
    // No leading `-` on the indented lines — treat as unsupported nested map.
    // Should not fail the whole parse, just ignore those lines.
    const yaml = "meta:\n  author: jane\n  date: today\nname: x";
    expect(parseYamlFrontmatter(yaml)).toEqual({
      meta: "",
      name: "x",
    });
  });
});

describe("parseYamlFrontmatter block indicators (A54)", () => {
  it("folds `>-` instead of returning the literal indicator", () => {
    const r = parseYamlFrontmatter("name: x\ndescription: >-\n  first line\n  second line\nmode: oneshot");
    expect(r).toEqual({ name: "x", description: "first line second line", mode: "oneshot" });
  });

  it("keeps newlines for `|-` and strips trailing ones", () => {
    const r = parseYamlFrontmatter("description: |-\n  a\n  b\n\nname: x");
    expect(r!.description).toBe("a\nb");
    expect(r!.name).toBe("x");
  });

  it("`|+` keeps trailing line breaks", () => {
    const r = parseYamlFrontmatter("description: |+\n  a\n\nname: x");
    expect(r!.description).toBe("a\n\n");
  });

  it("accepts indentation digits and either indicator order", () => {
    expect(parseYamlFrontmatter("d: |2\n   a\n   b")!.d).toBe(" a\n b");
    expect(parseYamlFrontmatter("d: >2-\n  a\n  b")!.d).toBe("a b");
    expect(parseYamlFrontmatter("d: |-2\n  a")!.d).toBe("a");
  });

  it("does not treat a value that merely starts with | as a block", () => {
    expect(parseYamlFrontmatter("d: |not-a-block")!.d).toBe("|not-a-block");
  });
});

describe("parseYamlFrontmatter list comments (A54)", () => {
  it("strips # comments from block list items", () => {
    const r = parseYamlFrontmatter("tools:\n  - read_note # reads\n  - search_vault  # finds\n  # whole-line comment\n  - list_notes");
    expect(r!.tools).toBe("[read_note, search_vault, list_notes]");
  });

  it("keeps # inside quotes and without a preceding space", () => {
    const r = parseYamlFrontmatter("tags:\n  - \"a # b\"\n  - 'c # d'\n  - c#d # real comment");
    expect(r!.tags).toBe("[a # b, c # d, c#d]");
  });
});

describe("parseYamlFrontmatter multi-line flow lists (A54)", () => {
  it("joins a flow list spread over several lines", () => {
    const r = parseYamlFrontmatter("allowed-tools: [read_note,\n  search_vault,\n  list_notes]\nname: x");
    expect(r!["allowed-tools"]).toBe("[read_note, search_vault, list_notes]");
    expect(r!.name).toBe("x");
  });

  it("handles comments, trailing commas and a closing bracket on its own line", () => {
    const r = parseYamlFrontmatter("t: [\n  a, # first\n  b,\n]\nn: 1");
    expect(r!.t).toBe("[a, b]");
    expect(r!.n).toBe("1");
  });

  it("returns null when the list never closes", () => {
    expect(parseYamlFrontmatter("t: [a,\n  b\nn: 1")).toBeNull();
  });

  it("a single-line list is unchanged", () => {
    expect(parseYamlFrontmatter("t: [a, b]")!.t).toBe("[a, b]");
  });
});
