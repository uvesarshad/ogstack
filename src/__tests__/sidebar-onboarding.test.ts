import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { LLMRequest } from "../providers/provider-interface";

const h = vi.hoisted(() => ({
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
}));

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  class ItemView {
    containerEl: HTMLElement = document.createElement("div");
    app: unknown;
    constructor(public leaf: unknown) {}
    register(): void {}
    registerEvent(): void {}
  }
  return { ...actual, setIcon: vi.fn(), ItemView };
});

vi.mock("../providers/provider-interface", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getProvider: vi.fn(() => ({ stream: (req: LLMRequest) => h.script(req) })),
    getProviderFor: vi.fn(() => ({ stream: (req: LLMRequest) => h.script(req) })),
  };
});

import { WorkspaceLeaf } from "obsidian";
import { OgstackSidebarView } from "../sidebar-view";
import { computeOnboarding, onboardingSignature } from "../sidebar/onboarding";
import { setLocale } from "../i18n";
import { clearCliStatusCache, getCliStatusCached, type CliStatus } from "../providers/cli/status";
import type { GStackSettings } from "../settings";
import type { ChatStore } from "../chat-store";
import { installDom, makeSettings, makeStore, makeVault, reply, flush, FakeVault } from "./chat/harness";

installDom();

describe("computeOnboarding", () => {
  it("derives each step from settings, connection state and chats", () => {
    const none = makeSettings({ provider: "claude", apiKeys: {}, apiKey: "" });
    let r = computeOnboarding({ settings: none, connection: { state: "idle" }, hasChats: false });
    expect(r.steps.map((s) => s.done)).toEqual([false, false, false]);
    expect(r.complete).toBe(false);

    r = computeOnboarding({ settings: makeSettings({ provider: "ollama" }), connection: { state: "ok", message: "ok" }, hasChats: false });
    expect(r.steps.map((s) => s.done)).toEqual([true, true, false]);

    r = computeOnboarding({ settings: makeSettings(), connection: { state: "failed", message: "x" }, hasChats: true });
    expect(r.steps.map((s) => s.done)).toEqual([true, true, true]);
    expect(r.complete).toBe(true);
  });
});

describe("computeOnboarding: CLI providers (A6)", () => {
  const ready: CliStatus = { installed: true, path: "/usr/bin/claude", source: "path", version: "2.1.329", signedIn: true, billing: "subscription", detail: "Signed in with your Claude account." };
  const input = (cliStatus: CliStatus | null | undefined, provider: GStackSettings["provider"] = "claude-cli") => ({
    settings: makeSettings({ provider }),
    connection: { state: "idle" as const },
    hasChats: false,
    cliStatus,
  });

  beforeEach(() => clearCliStatusCache());

  it("is not ready until the CLI is known to be installed and not signed out", () => {
    const unknown = computeOnboarding(input(null)).steps[0];
    expect(unknown).toMatchObject({ id: "credentials", title: "Install and sign in to your CLI", done: false });
    expect(unknown.hint).toMatch(/Checking/);

    const missing = computeOnboarding(input({ installed: false, path: "", source: null, signedIn: null, billing: "unknown", detail: "Claude Code CLI wasn't found on this computer.", fix: "Install it with `npm install -g @anthropic-ai/claude-code`." })).steps[0];
    expect(missing.done).toBe(false);
    expect(missing.hint).toContain("wasn't found");
    expect(missing.hint).toContain("npm install");

    const signedOut = computeOnboarding(input({ ...ready, signedIn: false, billing: "none", detail: "Not signed in.", fix: "Run `claude auth login` in a terminal, then click Check." })).steps[0];
    expect(signedOut.done).toBe(false);
    expect(signedOut.hint).toContain("claude auth login");

    const ok = computeOnboarding(input(ready)).steps[0];
    expect(ok.done).toBe(true);
    expect(ok.hint).toContain("Installed (2.1.329)");
    expect(ok.detail).toBeUndefined();
  });

  it("treats an installed CLI whose sign-in can't be checked (Gemini) as ready, and warns about API-key billing", () => {
    expect(computeOnboarding(input({ ...ready, signedIn: null, billing: "unknown", detail: "Send a test message." }, "gemini-cli")).steps[0].done).toBe(true);
    const keyed = computeOnboarding(input({ ...ready, billing: "api-key" })).steps[0];
    expect(keyed.done).toBe(true);
    expect(keyed.detail).toMatch(/billing an API key/);
  });

  it("uses the cached status when none is passed, and API providers are unaffected", async () => {
    const s = makeSettings({ provider: "claude-cli" });
    expect(computeOnboarding({ settings: s, connection: { state: "idle" }, hasChats: false }).steps[0].done).toBe(false);
    const cp = {
      spawn: () => { throw new Error("no process in this test"); },
    };
    await getCliStatusCached("claude-cli", s, { childProcess: cp as never, platform: "darwin", env: {}, discovery: { home: "/h", isFile: () => false, readText: () => null, listDir: () => [], extraDirs: [] } });
    const after = computeOnboarding({ settings: s, connection: { state: "idle" }, hasChats: false }).steps[0];
    expect(after.hint).toMatch(/wasn't found/);
    const api = computeOnboarding({ settings: makeSettings({ provider: "claude", apiKeys: {}, apiKey: "" }), connection: { state: "idle" }, hasChats: false }).steps[0];
    expect(api.title).toBe("Add an API key or pick a local provider");
  });

  it("the signature changes when the status arrives, so the view re-renders", () => {
    const a = onboardingSignature(input(null));
    const b = onboardingSignature(input({ installed: false, path: "", source: null, signedIn: null, billing: "unknown", detail: "x", fix: "y" }));
    expect(a).not.toBe(b);
  });
});

describe("sidebar first-run checklist", () => {
  let vault: FakeVault;
  let store: ChatStore;
  let view: OgstackSidebarView;
  let root: HTMLElement;
  let settings: GStackSettings;
  let plugin: Record<string, unknown>;

  function mountView(): void {
    plugin = {
      app: vault.app,
      settings,
      manifest: { id: "ogstack" },
      chatStore: store,
      getSkills: () => new Map(),
      saveSettings: vi.fn(async () => undefined),
      setActivity: vi.fn(),
    };
    view = new OgstackSidebarView(new WorkspaceLeaf() as never, plugin as never);
    const container = document.createElement("div");
    container.append(document.createElement("div"), document.createElement("div"));
    document.body.appendChild(container);
    (view as unknown as { containerEl: HTMLElement }).containerEl = container;
    root = container.children[1] as HTMLElement;
  }

  const step = (id: string) => root.querySelector(`[data-step="${id}"]`) as HTMLElement | null;

  beforeEach(() => {
    document.body.replaceChildren();
    h.script = reply("pong");
    vault = makeVault({ "A.md": "Alpha" });
    store = makeStore(vault.app);
    settings = makeSettings({ provider: "claude", apiKeys: {}, apiKey: "" });
  });

  afterEach(async () => {
    await view?.onClose();
    vi.useRealTimers();
  });

  it("shows three steps with live status and accessible markup when nothing is set up", async () => {
    mountView();
    await view.onOpen();
    expect(root.querySelector(".gstack-onboarding")!.getAttribute("aria-label")).toBe("Getting started");
    expect(root.querySelectorAll(".gstack-onboarding-step")).toHaveLength(3);
    expect(root.querySelector(".gstack-onboarding-steps")!.getAttribute("role")).toBe("list");
    expect(step("credentials")!.classList.contains("is-done")).toBe(false);
    for (const b of Array.from(root.querySelectorAll(".gstack-onboarding-btn"))) {
      expect(b.getAttribute("aria-label")).toBeTruthy();
    }
  });

  it("Open settings opens the plugin's settings tab, guarded for a missing API", async () => {
    mountView();
    await view.onOpen();
    // no app.setting: must not throw
    (step("credentials")!.querySelector("button") as HTMLElement).click();

    const open = vi.fn();
    const openTabById = vi.fn();
    (vault.app as unknown as { setting: unknown }).setting = { open, openTabById };
    (step("credentials")!.querySelector("button") as HTMLElement).click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(openTabById).toHaveBeenCalledWith("ogstack");
  });

  it("ticks the credentials step when settings change (picked up without reopening)", async () => {
    vi.useFakeTimers();
    mountView();
    await view.onOpen();
    expect(step("credentials")!.classList.contains("is-done")).toBe(false);
    settings.provider = "ollama";
    await vi.advanceTimersByTimeAsync(3_100);
    expect(step("credentials")!.classList.contains("is-done")).toBe(true);
  });

  it("Test connection runs the plugin's test and reports the result; a good result ticks step 2", async () => {
    settings = makeSettings({ provider: "openai", apiKeys: { openai: "sk-test" } });
    mountView();
    await view.onOpen();
    expect(step("connection")!.classList.contains("is-done")).toBe(false);
    (step("connection")!.querySelector("button") as HTMLElement).click();
    await vi.waitFor(() => expect(step("connection")!.classList.contains("is-done")).toBe(true));
    expect(step("connection")!.textContent).toContain("responded");
  });

  it("a failing test shows the message and leaves step 2 open", async () => {
    mountView(); // no key: testConnection reports it without a network call
    await view.onOpen();
    (step("connection")!.querySelector("button") as HTMLElement).click();
    await vi.waitFor(() => expect(step("connection")!.querySelector(".gstack-onboarding-detail")).not.toBeNull());
    expect(step("connection")!.classList.contains("is-done")).toBe(false);
    expect(step("connection")!.textContent).toContain("no API key");
  });

  it("'New chat' starts a draft", async () => {
    mountView();
    await view.onOpen();
    (step("chat")!.querySelector("button") as HTMLElement).click();
    await flush();
    expect(view.getScreen().name).toBe("draft");
  });

  it("hides itself once everything is done", async () => {
    settings = makeSettings({ provider: "ollama" });
    mountView();
    await store.createSession("A.md", "A");
    await view.onOpen();
    expect(root.querySelector(".gstack-onboarding")).toBeNull();
  });
});

describe("first-run checklist text follows the language", () => {
  const input = (provider: GStackSettings["provider"], cliStatus?: CliStatus | null) => ({
    settings: makeSettings({ provider, apiKeys: {}, apiKey: "" }),
    connection: { state: "idle" as const },
    hasChats: false,
    ...(cliStatus !== undefined ? { cliStatus } : {}),
  });

  afterEach(() => setLocale("en"));

  it("is English by default and German after setLocale('de')", () => {
    setLocale("en");
    const en = computeOnboarding(input("claude")).steps;
    expect(en.map((s) => s.title)).toEqual(["Add an API key or pick a local provider", "Test the connection", "Start your first chat"]);
    expect(en[0].actionLabel).toBe("Open settings");

    setLocale("de");
    const de = computeOnboarding(input("claude")).steps;
    expect(de.map((s) => s.title)).toEqual(["API-Schlüssel hinzufügen oder lokalen Anbieter wählen", "Verbindung testen", "Ersten Chat starten"]);
    expect(de[0].actionLabel).toBe("Einstellungen öffnen");
    expect(de[2].actionLabel).toBe("Neuer Chat");
  });

  it("translates the CLI step but keeps the status text the CLI check supplies", () => {
    setLocale("de");
    const ready: CliStatus = { installed: true, path: "/usr/bin/claude", source: "path", version: "2.1.329", signedIn: true, billing: "api-key", detail: "Signed in with your Claude account." };
    const step = computeOnboarding(input("claude-cli", ready)).steps[0];
    expect(step.title).toBe("CLI installieren und anmelden");
    expect(step.hint).toBe("Installiert (2.1.329). Signed in with your Claude account.");
    expect(step.detail).toMatch(/API-Schlüssel/);
    expect(computeOnboarding(input("claude-cli", null)).steps[0].hint).toMatch(/^Es wird geprüft/);
  });

  it("the signature still tracks step state in German", () => {
    setLocale("de");
    const a = onboardingSignature(input("claude"));
    const b = onboardingSignature({ ...input("claude"), hasChats: true });
    expect(a).not.toBe(b);
  });
});
