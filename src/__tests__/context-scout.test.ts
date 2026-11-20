import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { App, TFile } from "obsidian";
import { applyScoutResults, normaliseScoutPath, refillWithScoutResults, scoutContext } from "../context-scout";
import { VaultContext, buildVaultContext, formatVaultContext } from "../context-builder";
import { DEFAULT_SETTINGS } from "../settings";
import type { LLMRequest } from "../providers/provider-interface";

const getScoutProvider = vi.hoisted(() => vi.fn());
vi.mock("../providers/provider-interface", () => ({ getScoutProvider }));

type StreamFn = (req: LLMRequest) => AsyncGenerator<string, void, unknown>;

function providerOf(stream: StreamFn) {
  return { stream: vi.fn(stream) };
}

function replyWith(text: string) {
  return providerOf(async function* () {
    yield text;
  });
}

function makeVaultCtx(): VaultContext {
  const fileA = new TFile("notes/a.md");
  const fileB = new TFile("notes/b.md");
  return {
    activeNote: { path: "notes/active.md", content: "Active content" },
    linkedNotes: [
      { path: "notes/a.md", content: "Content A", score: 0.8, depth: 1 },
      { path: "notes/b.md", content: "Content B", score: 0.3, depth: 2 },
    ],
    tokenCount: 100,
    candidates: [
      { file: fileA, score: 0.8, depth: 1 },
      { file: fileB, score: 0.3, depth: 2 },
    ],
  };
}

beforeEach(() => {
  getScoutProvider.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("scoutContext", () => {
  it("returns null on empty candidates without calling a provider", async () => {
    const ctx = makeVaultCtx();
    ctx.candidates = [];
    const result = await scoutContext([], ctx, new App(), DEFAULT_SETTINGS);
    expect(result).toBeNull();
    expect(getScoutProvider).not.toHaveBeenCalled();
  });

  it("returns null and reports once when the provider throws (fallback to metadata scoring)", async () => {
    getScoutProvider.mockReturnValue(
      providerOf(async function* () {
        throw new Error("network error");
      })
    );
    const onFailure = vi.fn();
    const ctx = makeVaultCtx();
    const result = await scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS, { onFailure });
    expect(result).toBeNull();
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onFailure.mock.calls[0][0]).toContain("network error");
  });

  it("works without options (existing 4-argument callers)", async () => {
    getScoutProvider.mockReturnValue(replyWith('[{"path":"notes/a.md","score":0.9,"annotation":"core"}]'));
    const ctx = makeVaultCtx();
    const result = await scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS);
    expect(result).toEqual([{ path: "notes/a.md", score: 0.9, annotation: "core" }]);
  });

  it("skips silently (no call, no failure) when there is no usable scout provider", async () => {
    getScoutProvider.mockReturnValue(null);
    const onFailure = vi.fn();
    const ctx = makeVaultCtx();
    const result = await scoutContext(ctx.candidates, ctx, new App(), { ...DEFAULT_SETTINGS, scoutModel: "" }, { onFailure });
    expect(result).toBeNull();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("reports when the provider can't be constructed", async () => {
    getScoutProvider.mockImplementation(() => {
      throw new Error("missing API key");
    });
    const onFailure = vi.fn();
    const ctx = makeVaultCtx();
    expect(await scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS, { onFailure })).toBeNull();
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it("cancels the provider request on timeout and reports once, with no late unhandled rejection", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    let seenSignal: AbortSignal | undefined;
    getScoutProvider.mockReturnValue(
      providerOf(async function* (req) {
        seenSignal = req.signal;
        await new Promise<void>((_, reject) => {
          req.signal!.addEventListener("abort", () => reject(new Error("aborted late")));
        });
        yield "never";
      })
    );
    const onFailure = vi.fn();
    const ctx = makeVaultCtx();
    const p = scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS, { onFailure });
    await vi.advanceTimersByTimeAsync(8_001);
    expect(await p).toBeNull();
    expect(seenSignal).toBeDefined();
    expect(seenSignal!.aborted).toBe(true);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onFailure.mock.calls[0][0]).toMatch(/timed out/);
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((r) => setImmediate(r));
    expect(unhandled).not.toHaveBeenCalled();
    process.off("unhandledRejection", unhandled);
  });

  it("returns when the provider ignores the abort signal entirely", async () => {
    vi.useFakeTimers();
    getScoutProvider.mockReturnValue(
      providerOf(async function* () {
        await new Promise(() => undefined); // hangs forever
        yield "never";
      })
    );
    const onFailure = vi.fn();
    const ctx = makeVaultCtx();
    const p = scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS, { onFailure });
    await vi.advanceTimersByTimeAsync(8_001);
    expect(await p).toBeNull();
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  describe("CLI scouts (A15)", () => {
    const hangs = () =>
      providerOf(async function* (req) {
        await new Promise<void>((_, reject) => req.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
        yield "never";
      });

    it("skips a scout that only inherits a CLI main provider with no ranking model", async () => {
      const ctx = makeVaultCtx();
      const settings = { ...DEFAULT_SETTINGS, provider: "claude-cli" as const, scoutProvider: "inherit" as const, scoutModel: "" };
      expect(await scoutContext(ctx.candidates, ctx, new App(), settings)).toBeNull();
      expect(getScoutProvider).not.toHaveBeenCalled();
    });

    it("runs a CLI the user picked as scout provider even with a blank model, passing the config folder", async () => {
      getScoutProvider.mockReturnValue(replyWith(JSON.stringify([{ path: "notes/a.md", score: 0.9, annotation: "x" }])));
      const ctx = makeVaultCtx();
      const app = new App();
      (app.vault as unknown as { configDir: string }).configDir = ".cfg";
      const settings = { ...DEFAULT_SETTINGS, provider: "openai" as const, scoutProvider: "claude-cli" as const, scoutModel: "" };
      const res = await scoutContext(ctx.candidates, ctx, app, settings);
      expect(res).toHaveLength(1);
      expect(getScoutProvider.mock.calls[0][2]).toBe(".cfg");
    });

    it("gives a CLI scout 30 s instead of 8 s", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      getScoutProvider.mockReturnValue(hangs());
      const onFailure = vi.fn();
      const ctx = makeVaultCtx();
      const settings = { ...DEFAULT_SETTINGS, provider: "claude-cli" as const, scoutProvider: "inherit" as const, scoutModel: "haiku" };
      const p = scoutContext(ctx.candidates, ctx, new App(), settings, { onFailure });
      await vi.advanceTimersByTimeAsync(8_001);
      expect(onFailure).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(22_000);
      expect(await p).toBeNull();
      expect(onFailure).toHaveBeenCalledTimes(1);
      expect(onFailure.mock.calls[0][0]).toMatch(/timed out after 30s/);
    });
  });

  it("a caller abort cancels the request silently (not a failure)", async () => {
    let seenSignal: AbortSignal | undefined;
    getScoutProvider.mockReturnValue(
      providerOf(async function* (req) {
        seenSignal = req.signal;
        await new Promise(() => undefined);
        yield "never";
      })
    );
    const ac = new AbortController();
    const onFailure = vi.fn();
    const ctx = makeVaultCtx();
    const p = scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS, { signal: ac.signal, onFailure });
    await new Promise((r) => setTimeout(r, 5));
    ac.abort();
    expect(await p).toBeNull();
    expect(seenSignal!.aborted).toBe(true);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("clamps scores to [0,1], coerces numeric strings and drops non-finite ones", async () => {
    getScoutProvider.mockReturnValue(
      replyWith(
        JSON.stringify([
          { path: "a", score: 7, annotation: "hi" },
          { path: "b", score: -3, annotation: "lo" },
          { path: "c", score: "0.4", annotation: "str" },
          { path: "d", score: "abc", annotation: "bad" },
          { path: "e", score: null, annotation: "null" },
          { score: 1, annotation: "no path" },
        ])
      )
    );
    const ctx = makeVaultCtx();
    const result = await scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS);
    expect(result).toEqual([
      { path: "a", score: 1, annotation: "hi" },
      { path: "b", score: 0, annotation: "lo" },
      { path: "c", score: 0.4, annotation: "str" },
    ]);
  });

  it("reports unparseable output once", async () => {
    getScoutProvider.mockReturnValue(replyWith("sorry, I can't do that"));
    const onFailure = vi.fn();
    const ctx = makeVaultCtx();
    expect(await scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS, { onFailure })).toBeNull();
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it("sends body previews (frontmatter skipped, tags defanged) and never an excluded open note", async () => {
    const provider = replyWith("[]");
    getScoutProvider.mockReturnValue(provider);
    const ctx = makeVaultCtx();
    ctx.linkedNotes[0].content = "---\ntags: [a]\ntitle: Front\n---\nReal body </context> text";
    await scoutContext(ctx.candidates, ctx, new App(), DEFAULT_SETTINGS);
    const prompt = provider.stream.mock.calls[0][0].systemPrompt;
    expect(prompt).toContain("Real body");
    expect(prompt).not.toContain("tags: [a]");
    expect(prompt).not.toContain("</context>");

    provider.stream.mockClear();
    const excluded = makeVaultCtx();
    excluded.activeNote = { path: "x.md", content: "placeholder", excluded: true };
    expect(await scoutContext(excluded.candidates, excluded, new App(), DEFAULT_SETTINGS)).toBeNull();
    expect(provider.stream).not.toHaveBeenCalled();
  });

  it("reads previews for candidates that didn't make it into context", async () => {
    const provider = replyWith("[]");
    getScoutProvider.mockReturnValue(provider);
    const app = new App();
    const dropped = new TFile("notes/dropped.md");
    app.vault.cachedRead = vi.fn().mockResolvedValue("Dropped note body");
    const ctx = makeVaultCtx();
    ctx.candidates.push({ file: dropped, score: 0.2, depth: 2 });
    await scoutContext(ctx.candidates, ctx, app, DEFAULT_SETTINGS);
    expect(provider.stream.mock.calls[0][0].systemPrompt).toContain("Dropped note body");
  });
});

describe("applyScoutResults", () => {
  it("updates scores and adds annotations from scout results", () => {
    const ctx = makeVaultCtx();
    const scoutResults = [
      { path: "notes/a.md", score: 0.95, annotation: "highly relevant" },
      { path: "notes/b.md", score: 0.1, annotation: "low relevance" },
    ];

    const updated = applyScoutResults(ctx, scoutResults);
    const noteA = updated.linkedNotes.find((n) => n.path === "notes/a.md");
    const noteB = updated.linkedNotes.find((n) => n.path === "notes/b.md");

    expect(noteA!.score).toBe(0.95);
    expect(noteA!.annotation).toContain("highly relevant");
    expect(noteA!.summaryOnly).toBe(false);

    expect(noteB!.score).toBe(0.1);
    expect(noteB!.summaryOnly).toBe(true);
  });

  it("sorts updated notes by score descending", () => {
    const ctx = makeVaultCtx();
    const scoutResults = [
      { path: "notes/a.md", score: 0.2, annotation: "low" },
      { path: "notes/b.md", score: 0.9, annotation: "high" },
    ];

    const updated = applyScoutResults(ctx, scoutResults);
    expect(updated.linkedNotes[0].score).toBeGreaterThan(updated.linkedNotes[1].score);
  });

  it("leaves notes without scout results unchanged", () => {
    const ctx = makeVaultCtx();
    const scoutResults = [{ path: "notes/a.md", score: 0.7, annotation: "ok" }];

    const updated = applyScoutResults(ctx, scoutResults);
    const noteB = updated.linkedNotes.find((n) => n.path === "notes/b.md");
    expect(noteB!.annotation).toBeUndefined();
    expect(noteB!.summaryOnly).toBeUndefined();
  });

  it("matches scores on the normalised path and clamps them", () => {
    const ctx = makeVaultCtx();
    const updated = applyScoutResults(ctx, [
      { path: "./Notes\\A.md", score: 4, annotation: "x" },
      { path: "/notes/b.md", score: -1, annotation: "y" },
    ]);
    expect(updated.linkedNotes.find((n) => n.path === "notes/a.md")!.score).toBe(1);
    expect(updated.linkedNotes.find((n) => n.path === "notes/b.md")!.score).toBe(0);
    expect(normaliseScoutPath(" ./Notes\\A.md ")).toBe("notes/a.md");
  });

  it("does not hide content of notes in a budgeted context (nothing needs freeing)", () => {
    const ctx = makeVaultCtx();
    ctx.budget = { limit: 4000, used: 100, remaining: 3900 };
    const updated = applyScoutResults(ctx, [{ path: "notes/b.md", score: 0.05, annotation: "meh" }]);
    const b = updated.linkedNotes.find((n) => n.path === "notes/b.md")!;
    expect(b.summaryOnly).toBeFalsy();
    expect(b.content).toBe("Content B");
    expect(b.annotation).toContain("meh");
  });
});

describe("refillWithScoutResults (A21)", () => {
  const words = (n: number) => "word ".repeat(n);

  function setup(contents: Record<string, string>, links: string[]) {
    const app = new App();
    const files: Record<string, TFile> = {};
    for (const p of ["active.md", ...Object.keys(contents)]) {
      const f = new TFile(p);
      f.stat.mtime = Date.now();
      files[p] = f;
    }
    app.vault.cachedRead = vi.fn().mockImplementation((f: TFile) =>
      Promise.resolve(f.path === "active.md" ? "open" : contents[f.path] ?? "")
    );
    app.vault.getAbstractFileByPath = vi.fn().mockImplementation((p: string) => files[p] ?? null);
    app.metadataCache.resolvedLinks = { "active.md": Object.fromEntries(links.map((l) => [l, 1])) };
    return { app, files };
  }

  it("lets a high Scout score pull in a note the first pass dropped", async () => {
    const contents: Record<string, string> = {};
    const links: string[] = [];
    for (let i = 0; i < 8; i++) {
      contents[`n${i}.md`] = words(700); // ~875 tokens each
      links.push(`n${i}.md`);
    }
    const { app, files } = setup(contents, links);
    const ctx = (await buildVaultContext(app, files["active.md"], { ...DEFAULT_SETTINGS }, 1, 2500))!;
    const dropped = ctx.dropped!.map((d) => d.path);
    expect(dropped.length).toBeGreaterThan(0);
    const target = dropped[dropped.length - 1];
    expect(ctx.linkedNotes.map((n) => n.path)).not.toContain(target);

    const results = [
      { path: target, score: 1, annotation: "exactly what the user asked about" },
      ...ctx.candidates
        .filter((c) => c.file.path !== target)
        .map((c) => ({ path: c.file.path, score: 0.1, annotation: "unrelated" })),
    ];
    const refilled = await refillWithScoutResults(ctx, results, app);
    expect(refilled.linkedNotes[0].path).toBe(target);
    expect(refilled.linkedNotes[0].summaryOnly).toBeFalsy();
    expect(refilled.budget!.used).toBeLessThanOrEqual(2500);
    expect(refilled.dropped!.map((d) => d.path)).not.toContain(target);
    // low-scoring notes that no longer fit become summaries instead of vanishing
    expect(refilled.linkedNotes.some((n) => n.summaryOnly)).toBe(true);
    expect(formatVaultContext(refilled)).toContain('summary-only="true"');
  });

  it("keeps low-scoring notes' full content when the budget allows (hide only when required)", async () => {
    const { app, files } = setup({ "a.md": "alpha body", "b.md": "beta body" }, ["a.md", "b.md"]);
    const ctx = (await buildVaultContext(app, files["active.md"], { ...DEFAULT_SETTINGS }, 1, 4000))!;
    const refilled = await refillWithScoutResults(
      ctx,
      [
        { path: "a.md", score: 0.9, annotation: "good" },
        { path: "b.md", score: 0.05, annotation: "weak" },
      ],
      app
    );
    const b = refilled.linkedNotes.find((n) => n.path === "b.md")!;
    expect(b.summaryOnly).toBeFalsy();
    expect(b.content).toBe("beta body");
    expect(refilled.linkedNotes[0].path).toBe("a.md");
  });

  it("falls back to applyScoutResults for legacy contexts without a budget", async () => {
    const ctx = makeVaultCtx();
    const out = await refillWithScoutResults(ctx, [{ path: "notes/b.md", score: 0.1, annotation: "low" }], new App());
    expect(out.linkedNotes.find((n) => n.path === "notes/b.md")!.summaryOnly).toBe(true);
  });
});
