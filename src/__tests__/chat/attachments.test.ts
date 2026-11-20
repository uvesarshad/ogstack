// Image attachments in the chat pipeline: capability and type checks, saving
// to and reading from the vault, history budgeting, and the turn runner
// (images reach vision providers, unsupported providers fail before any call).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { App, TFile } from "obsidian";
import type { LLMRequest } from "../../providers/provider-interface";

const h = vi.hoisted(() => ({
  calls: [] as LLMRequest[],
  script: null as unknown as (req: LLMRequest) => AsyncGenerator<string, void, unknown>,
}));

vi.mock("../../providers/provider-interface", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const make = () => ({
    stream: (req: LLMRequest) => {
      h.calls.push(req);
      return h.script(req);
    },
  });
  return { ...actual, getProvider: vi.fn(make), getProviderFor: vi.fn(make) };
});

import type { ChatAttachment, ChatMessage, ChatStore } from "../../chat-store";
import {
  ATTACHMENTS_FOLDER,
  IMAGE_TOKEN_ESTIMATE,
  bytesToBase64,
  checkImageFile,
  imageProblemFor,
  isAttachmentPath,
  loadMessageImages,
  MAX_IMAGE_BYTES,
  mediaTypeOf,
  saveImageAttachments,
  supportsImages,
  unsupportedImagesMessage,
} from "../../chat/attachments";
import { fitHistoryToBudget, historyTokens, normaliseTurnOrder, toAgentInput, toLLMMessages } from "../../chat/history";
import { executeTurn } from "../../chat/turn-runner";
import { TurnJob } from "../../chat/turn-registry";
import { clearScoutCache } from "../../chat/prompt-builder";
import type { GStackSettings } from "../../settings";
import { installDom, makeSettings, makeStore, makeVault, reply, FakeVault } from "./harness";

installDom();

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const PNG_B64 = bytesToBase64(PNG);
const att = (path: string, mediaType = "image/png"): ChatAttachment => ({ path, mediaType, bytes: PNG.length });
const msg = (role: "user" | "assistant", content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  role,
  content,
  timestamp: 1,
  ...extra,
});

// ── Pure checks ──────────────────────────────────────────────────────

describe("capability and file checks", () => {
  it("API providers support images; CLI providers do not", () => {
    for (const p of ["claude", "openai", "gemini", "grok", "ollama"]) expect(supportsImages(p)).toBe(true);
    for (const p of ["claude-cli", "codex-cli", "gemini-cli", "nope"]) expect(supportsImages(p)).toBe(false);
  });

  it("names the provider in the unsupported message", () => {
    expect(unsupportedImagesMessage("codex-cli")).toBe("Image attachments work with the API providers; Codex (CLI) can't receive them.");
    expect(imageProblemFor("claude-cli", [{ mediaType: "image/png" }])).toBe(unsupportedImagesMessage("claude-cli"));
  });

  it("checks per-provider image types", () => {
    expect(imageProblemFor("claude", [{ mediaType: "image/gif" }, { mediaType: "image/webp" }])).toBeNull();
    expect(imageProblemFor("openai", [{ mediaType: "image/gif" }])).toBeNull();
    expect(imageProblemFor("gemini", [{ mediaType: "image/gif" }])).toMatch(/^Gemini accepts PNG, JPEG and WebP images only, and this message has a GIF/);
    expect(imageProblemFor("grok", [{ mediaType: "image/webp" }])).toMatch(/^Grok accepts PNG and JPEG images only/);
    expect(imageProblemFor("grok", [{ mediaType: "image/jpeg" }])).toBeNull();
    expect(imageProblemFor("claude-cli", [])).toBeNull();
  });

  it("accepts png/jpeg/gif/webp up to 5 MB and 4 per message", () => {
    expect(checkImageFile({ name: "a.png", type: "image/png", size: 10 }, 0)).toBeNull();
    expect(checkImageFile({ name: "a.webp", type: "image/webp", size: MAX_IMAGE_BYTES }, 3)).toBeNull();
    expect(checkImageFile({ name: "a.bmp", type: "image/bmp", size: 10 }, 0)).toBe("a.bmp isn't a PNG, JPEG, GIF or WebP image.");
    expect(checkImageFile({ name: "a.pdf", type: "application/pdf", size: 10 }, 0)).toMatch(/isn't a PNG/);
    expect(checkImageFile({ name: "big.jpg", type: "image/jpeg", size: MAX_IMAGE_BYTES + 1 }, 0)).toBe("big.jpg is over 5 MB. Use a smaller image.");
    expect(checkImageFile({ name: "e.png", type: "image/png", size: 1 }, 4)).toBe("Up to 4 images per message.");
  });

  it("falls back to the extension only when the type is empty", () => {
    expect(mediaTypeOf({ name: "x.JPG", type: "" })).toBe("image/jpeg");
    expect(mediaTypeOf({ name: "x.png", type: "text/plain" })).toBeNull();
    expect(mediaTypeOf({ name: "x", type: "" })).toBeNull();
  });

  it("reads only files under the attachments folder", () => {
    expect(isAttachmentPath(`${ATTACHMENTS_FOLDER}/s1/1-1.png`)).toBe(true);
    expect(isAttachmentPath("Private/secret.md")).toBe(false);
    expect(isAttachmentPath(`${ATTACHMENTS_FOLDER}/../Private/x.png`)).toBe(false);
    expect(isAttachmentPath(`${ATTACHMENTS_FOLDER}/s1/notes.md`)).toBe(false);
    expect(isAttachmentPath(`${ATTACHMENTS_FOLDER}//x.png`)).toBe(false);
  });

  it("base64-encodes bytes", () => {
    expect(bytesToBase64(new TextEncoder().encode("hello"))).toBe("aGVsbG8=");
    expect(bytesToBase64(new ArrayBuffer(0))).toBe("");
  });
});

// ── Vault I/O ────────────────────────────────────────────────────────

describe("saving and reading attachment files", () => {
  it("saves each image as a binary vault file and returns the references", async () => {
    const app = new App();
    const createBinary = vi.fn(async () => ({}));
    (app.vault as unknown as { createBinary: typeof createBinary }).createBinary = createBinary;
    const refs = await saveImageAttachments(
      app.vault,
      "123-ab/c",
      [
        { name: "a.png", mediaType: "image/png", bytes: PNG.buffer },
        { name: "b.jpg", mediaType: "image/jpeg", bytes: new ArrayBuffer(3) },
      ],
      500
    );
    expect(refs).toEqual([
      { path: "_agent/attachments/123-ab_c/500-1.png", mediaType: "image/png", bytes: PNG.length },
      { path: "_agent/attachments/123-ab_c/500-2.jpg", mediaType: "image/jpeg", bytes: 3 },
    ]);
    expect(createBinary).toHaveBeenCalledWith("_agent/attachments/123-ab_c/500-1.png", PNG.buffer);
    expect(app.vault.createFolder).toHaveBeenCalledWith("_agent/attachments/123-ab_c");
  });

  it("refuses more than 4 images and nothing is written", async () => {
    const app = new App();
    const createBinary = vi.fn(async () => ({}));
    (app.vault as unknown as { createBinary: typeof createBinary }).createBinary = createBinary;
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `${i}.png`, mediaType: "image/png" as const, bytes: new ArrayBuffer(1) }));
    await expect(saveImageAttachments(app.vault, "s", five)).rejects.toThrow("Up to 4 images per message.");
    expect(createBinary).not.toHaveBeenCalled();
  });

  it("reads user images back as base64 and reports missing or foreign files", async () => {
    const app = new App();
    const good = new TFile(`${ATTACHMENTS_FOLDER}/s/1-1.png`);
    app.vault.getAbstractFileByPath = vi.fn((p: string) => (p === good.path ? good : null)) as never;
    const readBinary = vi.fn(async () => PNG.buffer);
    (app.vault as unknown as { readBinary: typeof readBinary }).readBinary = readBinary;
    const user = msg("user", "look", {
      attachments: [att(good.path), att(`${ATTACHMENTS_FOLDER}/s/1-2.png`), att("Private/secret.png")],
    });
    const assistant = msg("assistant", "ok", { attachments: [att(good.path)] });
    const warnings: string[] = [];
    const map = await loadMessageImages(app.vault, [user, assistant], (w) => warnings.push(w));
    expect(map.get(user)).toEqual([{ mediaType: "image/png", data: PNG_B64 }]);
    expect(map.has(assistant)).toBe(false);
    expect(readBinary).toHaveBeenCalledTimes(1);
    expect(warnings).toEqual([
      "An attached image (1-2.png) is missing from the vault, so it was left out.",
      "An attached image (secret.png) isn't in ogstack's attachments folder, so it was left out.",
    ]);
  });
});

// ── History ──────────────────────────────────────────────────────────

describe("history with images", () => {
  it("counts each image as a fixed token cost", () => {
    const plain = [msg("user", "hi")];
    const withTwo = [msg("user", "hi", { attachments: [att("a"), att("b")] })];
    expect(historyTokens(withTwo) - historyTokens(plain)).toBe(2 * IMAGE_TOKEN_ESTIMATE);
  });

  it("drops older turns whose images no longer fit", () => {
    const list = [
      msg("user", "old", { attachments: [att("a")] }),
      msg("assistant", "seen"),
      msg("user", "new"),
    ];
    expect(fitHistoryToBudget(list, 100).messages.map((m) => m.content.endsWith("new"))).toEqual([true]);
    expect(fitHistoryToBudget(list, IMAGE_TOKEN_ESTIMATE + 100).dropped).toBe(0);
  });

  it("merging consecutive user turns keeps both turns' attachments", () => {
    const out = normaliseTurnOrder([msg("user", "a", { attachments: [att("1")] }), msg("user", "b", { attachments: [att("2")] })]);
    expect(out).toHaveLength(1);
    expect(out[0].attachments!.map((a) => a.path)).toEqual(["1", "2"]);
  });

  it("toLLMMessages adds images only where loaded; toAgentInput splits them", () => {
    const u1 = msg("user", "first", { attachments: [att("1")] });
    const a1 = msg("assistant", "reply");
    const u2 = msg("user", "second", { attachments: [att("2")] });
    const img = (d: string) => ({ mediaType: "image/png" as const, data: d });
    const loaded = new Map<ChatMessage, ReturnType<typeof img>[]>([[u1, [img("ONE")]], [u2, [img("TWO")]]]);
    const out = toLLMMessages([u1, a1, u2], (m) => loaded.get(m));
    expect(out).toEqual([
      { role: "user", content: "first", images: [img("ONE")] },
      { role: "assistant", content: "reply" },
      { role: "user", content: "second", images: [img("TWO")] },
    ]);
    expect(toLLMMessages([u1, a1])).toEqual([
      { role: "user", content: "first" },
      { role: "assistant", content: "reply" },
      { role: "user", content: "Continue." },
    ]);
    const agent = toAgentInput([u1, a1, u2], (m) => loaded.get(m));
    expect(agent.userMessage).toBe("second");
    expect(agent.userImages).toEqual([img("TWO")]);
    expect(agent.prior[0]).toEqual({ role: "user", content: "first", images: [img("ONE")] });
    expect("userImages" in toAgentInput([u1])).toBe(false);
  });
});

// ── Turn runner ──────────────────────────────────────────────────────

describe("turns with images", () => {
  let vault: FakeVault;
  let store: ChatStore;
  let settings: GStackSettings;
  const bin = new Map<string, ArrayBuffer>();

  beforeEach(() => {
    h.calls.length = 0;
    h.script = reply("A cat.");
    bin.clear();
    vault = makeVault({ "A.md": "Alpha" });
    vault.setActive("A.md");
    const adapter = vault.app.vault.adapter as unknown as Record<string, unknown>;
    adapter.exists = vi.fn(async (p: string) => bin.has(p));
    adapter.readBinary = vi.fn(async (p: string) => bin.get(p));
    store = makeStore(vault.app);
    settings = makeSettings({ provider: "openai" });
    clearScoutCache();
  });

  async function chatWithImage(path = `${ATTACHMENTS_FOLDER}/x/1-1.png`, mediaType = "image/png"): Promise<string> {
    bin.set(path, PNG.buffer);
    const s = await store.createSession("A.md", "A");
    await store.addMessage(s.id, "user", "what is this?", undefined, { attachments: [att(path, mediaType)] });
    return s.id;
  }

  async function run(id: string) {
    const job = new TurnJob(id, "x");
    const outcome = await executeTurn({ app: vault.app, settings, store, getSkills: () => new Map() }, job, { sessionId: id });
    return { outcome, job };
  }

  it("a vision provider receives the stored image, read back from the vault", async () => {
    const id = await chatWithImage();
    const { outcome } = await run(id);
    expect(outcome.status).toBe("ok");
    expect(h.calls).toHaveLength(1);
    const last = h.calls[0].messages![h.calls[0].messages!.length - 1];
    expect(last).toEqual({ role: "user", content: "what is this?", images: [{ mediaType: "image/png", data: PNG_B64 }] });
  });

  it("earlier images are replayed on later turns", async () => {
    const id = await chatWithImage();
    await run(id);
    await store.addMessage(id, "user", "and its colour?");
    await run(id);
    const msgs = h.calls[1].messages!;
    expect(msgs[0].images).toEqual([{ mediaType: "image/png", data: PNG_B64 }]);
    expect(msgs[msgs.length - 1].images).toBeUndefined();
  });

  it("a CLI provider fails fast with a plain message and nothing is sent", async () => {
    settings.provider = "claude-cli";
    const id = await chatWithImage();
    const { outcome } = await run(id);
    expect(outcome.status).toBe("error");
    expect(outcome.errorText).toBe("Image attachments work with the API providers; Claude Code (CLI) can't receive them.");
    expect(outcome.persisted).toBe(false);
    expect(h.calls).toHaveLength(0);
  });

  it("a provider that can't read the image type fails fast too", async () => {
    settings.provider = "gemini";
    settings.apiKeys = { ...settings.apiKeys, gemini: "g-key" };
    const id = await chatWithImage(`${ATTACHMENTS_FOLDER}/x/1-1.gif`, "image/gif");
    const { outcome } = await run(id);
    expect(outcome.status).toBe("error");
    expect(outcome.errorText).toMatch(/^Gemini accepts PNG, JPEG and WebP images only/);
    expect(h.calls).toHaveLength(0);
  });

  it("after switching to a CLI, earlier images are left out with a note and the text still goes", async () => {
    const id = await chatWithImage();
    await run(id);
    settings.provider = "claude-cli";
    await store.addMessage(id, "user", "thanks");
    const { outcome, job } = await run(id);
    expect(outcome.status).toBe("ok");
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1].messages!.every((m) => m.images === undefined)).toBe(true);
    expect(job.snapshot.warnings.some((w) => /Images from earlier messages aren't sent/.test(w))).toBe(true);
  });

  it("a missing image file is left out with a warning; the turn still runs", async () => {
    const id = await chatWithImage();
    bin.clear();
    const { outcome, job } = await run(id);
    expect(outcome.status).toBe("ok");
    expect(h.calls[0].messages![0].images).toBeUndefined();
    expect(job.snapshot.warnings.some((w) => /missing from the vault/.test(w))).toBe(true);
  });
});
