import { describe, it, expect, vi, beforeEach } from "vitest";

const notices = vi.hoisted(() => [] as string[]);

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    Notice: class {
      constructor(public message: string) { notices.push(message); }
      hide(): void {}
    },
  };
});

vi.mock("../context-builder", async () => {
  const actual = await vi.importActual<typeof import("../context-builder")>("../context-builder");
  return {
    ...actual,
    buildVaultContext: vi.fn(),
    formatVaultContext: vi.fn(),
  };
});
vi.mock("../context-scout", () => ({
  scoutContext: vi.fn(),
  applyScoutResults: vi.fn((ctx: unknown) => ctx),
  refillWithScoutResults: vi.fn(async (ctx: unknown) => ctx),
}));
vi.mock("../providers/provider-interface", () => {
  const getProvider = vi.fn();
  // getProviderFor is what runSkill calls; by default it hands back whatever the
  // tests configured on getProvider, and records its override argument.
  const getProviderFor = vi.fn((settings: unknown, _override: unknown, cwd: unknown) => getProvider(settings, cwd));
  return { getProvider, getProviderFor, getScoutProvider: vi.fn() };
});
vi.mock("../welcome-modal", async () => {
  const actual = await vi.importActual<typeof import("../welcome-modal")>("../welcome-modal");
  return { ...actual, ensureCloudDisclosure: vi.fn() };
});

import { App, Editor, MarkdownView, TFile } from "obsidian";
import { buildVaultContext, formatVaultContext } from "../context-builder";
import { refillWithScoutResults, scoutContext } from "../context-scout";
import { getProvider, getProviderFor } from "../providers/provider-interface";
import { ensureCloudDisclosure } from "../welcome-modal";
import { describeProviderError, extractErrorDetail, resetScoutFailureNotice, runSkill } from "../skill-runner";
import { migrateSettings, GStackSettings } from "../settings";

const skill = {
  name: "test",
  description: "t",
  output: "inline" as const,
  maxDepth: 3,
  maxTokens: 6000,
  systemPrompt: "You are helpful.",
};

function reporter() {
  return { setRunning: vi.fn(), setDone: vi.fn(), setError: vi.fn(), destroy: vi.fn() };
}

interface Captured {
  request: Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function setup(over: Partial<GStackSettings> = {}, notePath = "notes/a.md") {
  const app = new App();
  const file = new TFile(notePath);
  app.workspace.getActiveFile = vi.fn().mockReturnValue(file);
  const editor = new Editor();
  const view = new MarkdownView();
  view.editor = editor;
  app.workspace.getActiveViewOfType = vi.fn().mockReturnValue(view);

  vi.mocked(buildVaultContext).mockResolvedValue({ candidates: [], activeNote: { path: notePath, content: "x" }, linkedNotes: [] } as never);
  vi.mocked(formatVaultContext).mockReturnValue("<vault>CTX</vault>");
  vi.mocked(ensureCloudDisclosure).mockResolvedValue(true);

  const captured: Captured = { request: null };
  const provider = {
    stream: async function* (req: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
      captured.request = req;
      yield "hello";
    },
  };
  vi.mocked(getProvider).mockReturnValue(provider as never);

  const settings = migrateSettings({ provider: "claude", apiKeys: { claude: "k" }, scoutEnabled: false, ...over });
  return { app, editor, settings, captured, setProvider: (p: unknown) => vi.mocked(getProvider).mockReturnValue(p as never) };
}

beforeEach(() => {
  notices.length = 0;
  resetScoutFailureNotice();
  vi.mocked(getProvider).mockReset();
  vi.mocked(scoutContext).mockReset();
  vi.mocked(ensureCloudDisclosure).mockReset();
  vi.mocked(buildVaultContext).mockReset();
  vi.mocked(getProviderFor).mockClear();
  vi.mocked(refillWithScoutResults).mockClear();
});

describe("runSkill credentials (A37)", () => {
  it("asks for a key when a cloud provider has none, without calling the provider", async () => {
    const { app, settings } = setup({ apiKeys: {} });
    const bar = reporter();
    await runSkill(skill, app, settings, bar);
    expect(notices.join(" ")).toMatch(/add your claude API key/);
    expect(getProvider).not.toHaveBeenCalled();
    expect(buildVaultContext).not.toHaveBeenCalled();
  });

  it("does not reject CLI or Ollama users for lacking an API key", async () => {
    for (const provider of ["claude-cli", "codex-cli", "gemini-cli", "ollama"] as const) {
      notices.length = 0;
      const { app, settings } = setup({ provider, apiKeys: {} });
      const bar = reporter();
      await runSkill(skill, app, settings, bar);
      expect(notices.join(" ")).not.toMatch(/API key/);
      expect(bar.setDone).toHaveBeenCalled();
    }
  });

  it("still accepts the legacy single apiKey for the saved provider", async () => {
    const { app, settings } = setup({ apiKeys: {}, apiKey: "legacy" });
    settings.apiKeys = {}; // not migrated: getApiKey falls back to the legacy key
    const bar = reporter();
    await runSkill(skill, app, settings, bar);
    expect(bar.setDone).toHaveBeenCalled();
  });
});

describe("runSkill cloud disclosure (A32)", () => {
  it("asks before sending notes and stops when declined", async () => {
    const { app, settings } = setup();
    vi.mocked(ensureCloudDisclosure).mockResolvedValue(false);
    const bar = reporter();
    await runSkill(skill, app, settings, bar);
    expect(ensureCloudDisclosure).toHaveBeenCalled();
    expect(buildVaultContext).not.toHaveBeenCalled();
    expect(getProvider).not.toHaveBeenCalled();
    expect(notices.join(" ")).toMatch(/not sent/);
  });

  it("passes the plugin through so the answer is remembered", async () => {
    const { app, settings } = setup();
    const plugin = { app, settings, saveSettings: vi.fn() };
    await runSkill(skill, app, settings, reporter(), { plugin });
    expect(vi.mocked(ensureCloudDisclosure).mock.calls[0][0]).toBe(plugin);
  });
});

describe("runSkill request (A9, A11, A22, A30)", () => {
  it("appends vault context when the skill has no placeholder (A11)", async () => {
    const { app, settings, captured } = setup();
    await runSkill(skill, app, settings, reporter());
    expect(captured.request?.systemPrompt).toBe("You are helpful.\n\n<vault>CTX</vault>");
  });

  it("inserts context literally, so $ patterns in notes survive (A22)", async () => {
    const { app, settings, captured } = setup();
    vi.mocked(formatVaultContext).mockReturnValue("math $$x$$ and $& and $'");
    await runSkill({ ...skill, systemPrompt: "Before {{VAULT_CONTEXT}} After" }, app, settings, reporter());
    expect(captured.request?.systemPrompt).toBe("Before math $$x$$ and $& and $' After");
  });

  it("sends the cancel signal, the output cap and a stop callback", async () => {
    const { app, settings, captured } = setup({ maxOutputTokens: 3000 });
    await runSkill(skill, app, settings, reporter());
    expect(captured.request?.signal).toBeInstanceOf(AbortSignal);
    expect(captured.request?.maxOutputTokens).toBe(3000);
    expect(typeof captured.request?.onStop).toBe("function");
  });

  it("shows a notice when the reply hit the output limit", async () => {
    const { app, settings, setProvider } = setup();
    setProvider({
      stream: async function* (req: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
        yield "partial";
        req.onStop({ reason: "max_tokens" });
      },
    });
    await runSkill(skill, app, settings, reporter());
    expect(notices.join(" ")).toMatch(/cut off at the output limit/);
  });

  it("shows a notice when the provider stream ended with an error", async () => {
    const { app, settings, setProvider } = setup();
    setProvider({
      stream: async function* (req: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
        yield "partial";
        req.onStop({ reason: "error", message: '{"error":{"message":"Overloaded"}}' });
      },
    });
    await runSkill(skill, app, settings, reporter());
    const msg = notices.join(" ");
    expect(msg).toMatch(/stopped with an error: Overloaded/);
    expect(msg).not.toContain("{");
  });

  it("Stop cancels the provider request and does not report done", async () => {
    const { app, settings, setProvider } = setup();
    const controller = new AbortController();
    let sawAbort = false;
    setProvider({
      stream: async function* (req: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
        yield "first";
        await new Promise<void>((resolve) => {
          req.signal.addEventListener("abort", () => { sawAbort = true; resolve(); });
          controller.abort();
        });
      },
    });
    const bar = reporter();
    await runSkill(skill, app, settings, bar, { signal: controller.signal });
    expect(sawAbort).toBe(true);
    expect(bar.setDone).not.toHaveBeenCalled();
    expect(bar.setError).toHaveBeenCalled();
    expect(bar.setError.mock.calls[0][0]).not.toMatch(/120s|timed out/i);
  });
});

describe("runSkill Scout (A20)", () => {
  function withCandidates(app: App) {
    vi.mocked(buildVaultContext).mockResolvedValue({
      candidates: [{ file: new TFile("b.md") }],
      activeNote: { path: "notes/a.md", content: "x" },
      linkedNotes: [],
    } as never);
    void app;
  }

  it("passes a signal and a failure callback, and shows ONE notice per session", async () => {
    const { app, settings } = setup({ scoutEnabled: true });
    withCandidates(app);
    vi.mocked(scoutContext).mockImplementation(async (_c, _x, _a, _s, options) => {
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      options?.onFailure?.("model not found");
      options?.onFailure?.("model not found");
      return null;
    });
    await runSkill(skill, app, settings, reporter());
    await runSkill(skill, app, settings, reporter());
    const scoutNotices = notices.filter((n) => /note ranking/i.test(n));
    expect(scoutNotices).toHaveLength(1);
    expect(scoutNotices[0]).toContain("model not found");
  });

  it("skips Scout entirely when it is turned off", async () => {
    const { app, settings } = setup({ scoutEnabled: false });
    withCandidates(app);
    await runSkill(skill, app, settings, reporter());
    expect(scoutContext).not.toHaveBeenCalled();
  });
});

describe("runSkill outcome reporting (A36, A87)", () => {
  it("reports a provider failure as an error, not as done", async () => {
    const { app, settings, setProvider } = setup();
    setProvider({
      stream: async function* () {
        throw { status: 401, body: '{"type":"error","error":{"message":"invalid x-api-key"}}' };
      },
    });
    const bar = reporter();
    const setActivity = vi.fn();
    await runSkill(skill, app, settings, bar, { plugin: { app, settings, saveSettings: vi.fn(), setActivity } });
    expect(bar.setDone).not.toHaveBeenCalled();
    const msg = bar.setError.mock.calls[0][0] as string;
    expect(msg).toContain("key for claude was rejected");
    expect(msg).not.toContain("{");
    expect(setActivity).toHaveBeenLastCalledWith("error");
  });

  it("flags a stopped reply (note switched) instead of done", async () => {
    const { app, settings } = setup();
    app.workspace.getActiveFile = vi
      .fn()
      .mockReturnValueOnce(new TFile("notes/a.md"))
      .mockReturnValue(new TFile("notes/other.md"));
    const bar = reporter();
    await runSkill(skill, app, settings, bar);
    expect(bar.setDone).not.toHaveBeenCalled();
    expect(bar.setError.mock.calls[0][0]).toMatch(/stopped/);
  });

  it("reports done and signals activity on success", async () => {
    const { app, settings, editor } = setup();
    const bar = reporter();
    const setActivity = vi.fn();
    await runSkill(skill, app, settings, bar, { plugin: { app, settings, saveSettings: vi.fn(), setActivity } });
    expect(bar.setDone).toHaveBeenCalled();
    expect(editor.replaceRange).toHaveBeenCalledWith("hello", { line: 0, ch: 0 });
    expect(setActivity.mock.calls.map((c) => c[0])).toEqual(["streaming", "done"]);
  });
});

describe("describeProviderError (A87)", () => {
  const s = { provider: "claude" as const, ollamaHost: "http://localhost:11434" };

  it("never calls a plain abort a 120 second timeout", () => {
    const msg = describeProviderError({ name: "AbortError", message: "aborted" }, s);
    expect(msg).not.toMatch(/120/);
    expect(msg).toMatch(/cancelled/);
  });

  it("reports a real timeout only when one fired", () => {
    expect(describeProviderError(new Error("x"), s, { timedOut: true })).toMatch(/too long/);
    expect(describeProviderError({ name: "TimeoutError" }, s)).toMatch(/too long/);
  });

  it("maps common statuses to plain sentences", () => {
    expect(describeProviderError({ status: 401 }, s)).toMatch(/rejected/);
    expect(describeProviderError({ status: 403 }, s)).toMatch(/rejected/);
    expect(describeProviderError({ status: 429 }, s)).toMatch(/rate limiting/);
    expect(describeProviderError({ status: 503 }, s)).toMatch(/having trouble/);
    expect(describeProviderError({ status: 400, body: '{"error":{"message":"bad model"}}' }, s)).toMatch(/HTTP 400\): bad model/);
  });

  it("names the Ollama host when it is unreachable", () => {
    expect(describeProviderError({ status: 0 }, { provider: "ollama", ollamaHost: "http://box:11434" })).toContain("http://box:11434");
  });

  it("uses a short message for CLI and network errors and never raw JSON", () => {
    expect(describeProviderError({ status: 0, body: "claude: command not found" }, { provider: "claude-cli", ollamaHost: "" })).toBe(
      "claude: command not found"
    );
    expect(describeProviderError({ status: 0, body: '{"weird":1}' }, s)).toBe("could not reach claude");
    expect(describeProviderError(new Error("fetch failed"), s)).toBe("fetch failed");
  });

  it("extractErrorDetail understands nested JSON and clips long text", () => {
    expect(extractErrorDetail('{"error":{"message":"deep"}}')).toBe("deep");
    expect(extractErrorDetail('{"message":"top"}')).toBe("top");
    expect(extractErrorDetail("x".repeat(500)).length).toBeLessThanOrEqual(160);
    expect(extractErrorDetail(undefined)).toBe("");
  });
});

describe("runSkill Scout refill (A21-skill-runner)", () => {
  it("refills the budget by final score instead of the old synchronous apply", async () => {
    const { app, settings } = setup({ scoutEnabled: true });
    const ctx = { candidates: [{ file: new TFile("b.md") }], activeNote: { path: "notes/a.md", content: "x" }, linkedNotes: [] };
    vi.mocked(buildVaultContext).mockResolvedValue(ctx as never);
    const results = [{ path: "b.md", score: 0.9, annotation: "relevant" }];
    vi.mocked(scoutContext).mockResolvedValue(results as never);
    const refilled = { ...ctx, marker: "refilled" };
    vi.mocked(refillWithScoutResults).mockResolvedValue(refilled as never);
    await runSkill(skill, app, settings, reporter());
    expect(refillWithScoutResults).toHaveBeenCalledTimes(1);
    const call = vi.mocked(refillWithScoutResults).mock.calls[0];
    expect(call[0]).toBe(ctx);
    expect(call[1]).toBe(results);
    expect(call[2]).toBe(app);
    expect(call[3]).toBe(0.5);
    expect(call[4]?.signal).toBeInstanceOf(AbortSignal);
    expect(vi.mocked(formatVaultContext).mock.calls.at(-1)?.[0]).toBe(refilled);
  });

  it("keeps the first-pass context when Scout returns nothing", async () => {
    const { app, settings } = setup({ scoutEnabled: true });
    const ctx = { candidates: [{ file: new TFile("b.md") }], activeNote: { path: "notes/a.md", content: "x" }, linkedNotes: [] };
    vi.mocked(buildVaultContext).mockResolvedValue(ctx as never);
    vi.mocked(scoutContext).mockResolvedValue(null as never);
    await runSkill(skill, app, settings, reporter());
    expect(refillWithScoutResults).not.toHaveBeenCalled();
    expect(vi.mocked(formatVaultContext).mock.calls.at(-1)?.[0]).toBe(ctx);
  });
});

describe("runSkill live editor context (A61-skill-runner)", () => {
  it("passes the editor text and selection to buildVaultContext", async () => {
    const { app, editor, settings } = setup();
    (editor.getValue as ReturnType<typeof vi.fn>).mockReturnValue("unsaved edits");
    (editor as unknown as { getSelection: () => string }).getSelection = () => "  picked words ";
    await runSkill(skill, app, settings, reporter());
    const options = vi.mocked(buildVaultContext).mock.calls[0][5];
    expect(options?.liveText).toBe("unsaved edits");
    expect(options?.selection).toBe("  picked words ");
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("omits an empty selection", async () => {
    const { app, editor, settings } = setup();
    (editor as unknown as { getSelection: () => string }).getSelection = () => "   ";
    await runSkill(skill, app, settings, reporter());
    expect(vi.mocked(buildVaultContext).mock.calls[0][5]?.selection).toBeUndefined();
  });

  it("ignores an editor that shows a different note than the active file", async () => {
    const { app, editor, settings } = setup();
    const view = app.workspace.getActiveViewOfType(MarkdownView as never) as unknown as { file: TFile };
    view.file = new TFile("other/note.md");
    (editor.getValue as ReturnType<typeof vi.fn>).mockReturnValue("someone else's text");
    await runSkill(skill, app, settings, reporter());
    expect(vi.mocked(buildVaultContext).mock.calls[0][5]?.liveText).toBeUndefined();
  });
});

describe("runSkill per-skill overrides", () => {
  it("runs on the skill's provider and model with its own key, and its own output cap", async () => {
    const { app, settings, captured } = setup({ apiKeys: { claude: "ck", openai: "ok" } });
    await runSkill({ ...skill, provider: "openai", model: "gpt-4.1", maxOutputTokens: 777 }, app, settings, reporter());
    expect(vi.mocked(getProviderFor).mock.calls[0][1]).toEqual({ provider: "openai", model: "gpt-4.1", purpose: "chat" });
    expect(captured.request?.maxOutputTokens).toBe(777);
  });

  it("passes purpose agent for an agent skill and chat otherwise (A1)", async () => {
    const { app, settings } = setup({ provider: "claude-cli" });
    await runSkill({ ...skill, agent: true }, app, settings, reporter());
    expect(vi.mocked(getProviderFor).mock.calls[0][1]).toMatchObject({ purpose: "agent" });
    vi.mocked(getProviderFor).mockClear();
    await runSkill({ ...skill, agent: false }, app, settings, reporter());
    expect(vi.mocked(getProviderFor).mock.calls[0][1]).toMatchObject({ purpose: "chat" });
  });

  it("asks for the skill provider's key, not the main provider's", async () => {
    const { app, settings } = setup({ apiKeys: { claude: "ck" } });
    await runSkill({ ...skill, provider: "openai" }, app, settings, reporter());
    expect(notices.join(" ")).toMatch(/add your openai API key/);
    expect(getProviderFor).not.toHaveBeenCalled();
  });

  it("reports an unknown provider clearly and does nothing else", async () => {
    const { app, settings } = setup();
    const bar = reporter();
    await runSkill({ ...skill, provider: "mystery" }, app, settings, bar);
    expect(notices.join(" ")).toMatch(/provider "mystery".*does not know/);
    expect(buildVaultContext).not.toHaveBeenCalled();
  });

  it("uses the settings output cap when the skill sets none", async () => {
    const { app, settings, captured } = setup({ maxOutputTokens: 4096 });
    await runSkill(skill, app, settings, reporter());
    expect(captured.request?.maxOutputTokens).toBe(4096);
  });

  it("names the skill's provider when it fails", async () => {
    const { app, settings, setProvider } = setup({ apiKeys: { claude: "ck", openai: "ok" } });
    setProvider({ stream: async function* () { throw { status: 401, body: "" }; } });
    const bar = reporter();
    await runSkill({ ...skill, provider: "openai" }, app, settings, bar);
    expect(bar.setError.mock.calls[0][0]).toContain("key for openai was rejected");
  });

  it("checks cloud disclosure against the skill's provider, writing the flag to real settings", async () => {
    const { app, settings } = setup({ provider: "ollama", apiKeys: { openai: "ok" } });
    await runSkill({ ...skill, provider: "openai" }, app, settings, reporter());
    const host = vi.mocked(ensureCloudDisclosure).mock.calls[0][0];
    expect(host.settings.provider).toBe("openai");
    host.settings.cloudDisclosureAccepted = true;
    expect(settings.cloudDisclosureAccepted).toBe(true);
    expect(settings.provider).toBe("ollama");
  });
});
