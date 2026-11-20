// Image attachments on the wire: each HTTP provider (plain chat and the agent
// adapters) serialises images in its own shape, and messages without images
// serialise exactly as before.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { App } from "obsidian";
import { ClaudeProvider } from "../../providers/claude";
import { OpenAIProvider } from "../../providers/openai";
import { GrokProvider } from "../../providers/grok";
import { GeminiProvider } from "../../providers/gemini";
import { OllamaProvider, computeNumCtx, estimatePromptTokens } from "../../providers/ollama";
import type { LLMImage, LLMRequest } from "../../providers/provider-interface";
import { IMAGE_TOKEN_ESTIMATE } from "../../providers/stream-core";
import { runAgent } from "../../agent/run-agent";
import { buildPriorMessages } from "../../agent/shared";
import { toOpenAIMessages } from "../../agent/adapters/openai";
import { toGeminiContents } from "../../agent/adapters/gemini";
import { toOllamaMessages } from "../../agent/adapters/ollama";
import type { ClaudeMessage } from "../../providers/claude";
import type { AgentRunArgs } from "../../agent/types";
import { bodyOf, drain, sse, streamResponse } from "./helpers";

const PNG: LLMImage = { mediaType: "image/png", data: "iVBORw0KGgo=" };
const JPG: LLMImage = { mediaType: "image/jpeg", data: "/9j/4AAQ" };

const plain: LLMRequest = {
  systemPrompt: "sys",
  messages: [
    { role: "user", content: "hi" },
    { role: "assistant", content: "yo" },
    { role: "user", content: "q" },
  ],
};
const withImages: LLMRequest = {
  systemPrompt: "sys",
  messages: [
    { role: "user", content: "hi", images: [PNG] },
    // Images on an assistant turn are never sent.
    { role: "assistant", content: "yo", images: [JPG] },
    { role: "user", content: "q", images: [PNG, JPG] },
  ],
};

const CLAUDE_OK = sse(
  { type: "content_block_start", index: 0, content_block: { type: "text" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn" } },
  { type: "message_stop" }
);
const OPENAI_OK = sse({ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }, "data: [DONE]");
const GEMINI_OK = sse({ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] });
const OLLAMA_OK = JSON.stringify({ message: { content: "ok" }, done: true, done_reason: "stop" }) + "\n";

let fetchMock: ReturnType<typeof vi.fn>;
function respondWith(body: string): void {
  fetchMock.mockImplementation(async () => streamResponse([body]));
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("Claude: image content blocks", () => {
  it("text-only messages stay plain strings", async () => {
    respondWith(CLAUDE_OK);
    await drain(new ClaudeProvider("k", "m").stream(plain));
    expect(bodyOf(fetchMock).messages).toEqual([
      { role: "user", content: "hi" },
      { role: "assistant", content: "yo" },
      { role: "user", content: "q" },
    ]);
  });

  it("user turns with images get base64 image blocks ahead of the text", async () => {
    respondWith(CLAUDE_OK);
    await drain(new ClaudeProvider("k", "m").stream(withImages));
    expect(bodyOf(fetchMock).messages).toEqual([
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: PNG.data } },
          { type: "text", text: "hi" },
        ],
      },
      { role: "assistant", content: "yo" },
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: PNG.data } },
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: JPG.data } },
          { type: "text", text: "q" },
        ],
      },
    ]);
  });

  it("an image-only message sends no empty text block", async () => {
    respondWith(CLAUDE_OK);
    await drain(new ClaudeProvider("k", "m").stream({ systemPrompt: "s", messages: [{ role: "user", content: "", images: [PNG] }] }));
    expect(bodyOf(fetchMock).messages[0].content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: PNG.data } },
    ]);
  });
});

describe("OpenAI and Grok: image_url data URLs", () => {
  for (const [name, make] of [
    ["OpenAI", () => new OpenAIProvider("k", "m")],
    ["Grok", () => new GrokProvider("k", "m")],
  ] as const) {
    it(`${name}: text-only messages are unchanged`, async () => {
      respondWith(OPENAI_OK);
      await drain(make().stream(plain));
      expect(bodyOf(fetchMock).messages).toEqual([
        { role: "system", content: "sys" },
        { role: "user", content: "hi" },
        { role: "assistant", content: "yo" },
        { role: "user", content: "q" },
      ]);
    });

    it(`${name}: user turns with images use the content-part array`, async () => {
      respondWith(OPENAI_OK);
      await drain(make().stream(withImages));
      const msgs = bodyOf(fetchMock).messages;
      expect(msgs[1]).toEqual({
        role: "user",
        content: [
          { type: "text", text: "hi" },
          { type: "image_url", image_url: { url: `data:image/png;base64,${PNG.data}` } },
        ],
      });
      expect(msgs[2]).toEqual({ role: "assistant", content: "yo" });
      expect(msgs[3].content).toEqual([
        { type: "text", text: "q" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${PNG.data}` } },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${JPG.data}` } },
      ]);
    });
  }
});

describe("Gemini: inline_data parts", () => {
  it("text-only messages are unchanged (single-turn too)", async () => {
    respondWith(GEMINI_OK);
    await drain(new GeminiProvider("k", "m").stream(plain));
    expect(bodyOf(fetchMock).contents).toEqual([
      { role: "user", parts: [{ text: "hi" }] },
      { role: "model", parts: [{ text: "yo" }] },
      { role: "user", parts: [{ text: "q" }] },
    ]);
    respondWith(GEMINI_OK);
    await drain(new GeminiProvider("k", "m").stream({ systemPrompt: "s", userMessage: "one" }));
    expect(bodyOf(fetchMock, 1).contents).toEqual([{ role: "user", parts: [{ text: "one" }] }]);
  });

  it("user turns with images get inline_data parts ahead of the text", async () => {
    respondWith(GEMINI_OK);
    await drain(new GeminiProvider("k", "m").stream(withImages));
    const contents = bodyOf(fetchMock).contents;
    expect(contents[0]).toEqual({
      role: "user",
      parts: [{ inline_data: { mime_type: "image/png", data: PNG.data } }, { text: "hi" }],
    });
    expect(contents[1]).toEqual({ role: "model", parts: [{ text: "yo" }] });
    expect(contents[2].parts).toHaveLength(3);
  });
});

describe("Ollama: images array", () => {
  it("text-only messages are unchanged", async () => {
    respondWith(OLLAMA_OK);
    await drain(new OllamaProvider("http://localhost:11434", "m").stream(plain));
    const body = bodyOf(fetchMock);
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
      { role: "assistant", content: "yo" },
      { role: "user", content: "q" },
    ]);
    expect(body.options.num_ctx).toBe(computeNumCtx(plain));
  });

  it("user turns with images carry base64 strings in `images`", async () => {
    respondWith(OLLAMA_OK);
    await drain(new OllamaProvider("http://localhost:11434", "llava").stream(withImages));
    const msgs = bodyOf(fetchMock).messages;
    expect(msgs[1]).toEqual({ role: "user", content: "hi", images: [PNG.data] });
    expect(msgs[2]).toEqual({ role: "assistant", content: "yo" });
    expect(msgs[3]).toEqual({ role: "user", content: "q", images: [PNG.data, JPG.data] });
  });

  it("counts each image as a fixed token cost when sizing num_ctx", () => {
    expect(estimatePromptTokens(withImages) - estimatePromptTokens(plain)).toBe(3 * IMAGE_TOKEN_ESTIMATE);
  });
});

// ── Agent adapters ────────────────────────────────────────────────────

const imageBlock = (img: LLMImage) => ({
  type: "image" as const,
  source: { type: "base64" as const, media_type: img.mediaType, data: img.data },
});

describe("agent history with images", () => {
  it("buildPriorMessages turns a user image into image blocks; text-only turns stay strings", () => {
    const out = buildPriorMessages([
      { role: "user", content: "look", images: [PNG] },
      { role: "assistant", content: "a cat", images: [JPG] },
      { role: "user", content: "plain" },
    ]);
    expect(out).toEqual([
      { role: "user", content: [imageBlock(PNG), { type: "text", text: "look" }] },
      { role: "assistant", content: "a cat" },
      { role: "user", content: "plain" },
    ]);
  });

  it("adapters convert image blocks to each wire format", () => {
    const msgs: ClaudeMessage[] = [{ role: "user", content: [imageBlock(PNG), { type: "text", text: "what?" }] }];
    expect(toOpenAIMessages("s", msgs)[1]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "what?" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${PNG.data}` } },
      ],
    });
    expect(toGeminiContents(msgs)).toEqual([
      { role: "user", parts: [{ inline_data: { mime_type: "image/png", data: PNG.data } }, { text: "what?" }] },
    ]);
    expect(toOllamaMessages("s", msgs)[1]).toEqual({ role: "user", content: "what?", images: [PNG.data] });
  });

  it("text-only adapter messages are unchanged", () => {
    const msgs: ClaudeMessage[] = [{ role: "user", content: "hello" }];
    expect(toOpenAIMessages("s", msgs)).toEqual([{ role: "system", content: "s" }, { role: "user", content: "hello" }]);
    expect(toOllamaMessages("s", msgs)).toEqual([{ role: "system", content: "s" }, { role: "user", content: "hello" }]);
    expect(toGeminiContents(msgs)).toEqual([{ role: "user", parts: [{ text: "hello" }] }]);
  });
});

describe("runAgent sends the latest user turn's images", () => {
  function args(provider: AgentRunArgs["provider"], over: Partial<AgentRunArgs> = {}): AgentRunArgs {
    return {
      app: new App(),
      provider,
      apiKey: "key",
      model: "m",
      systemPrompt: "sys",
      userMessage: "what is this?",
      userImages: [PNG],
      allowedTools: ["read_note"],
      ...over,
    };
  }

  it("Claude", async () => {
    respondWith(CLAUDE_OK);
    await drain(runAgent(args("claude")));
    expect(bodyOf(fetchMock).messages).toEqual([
      { role: "user", content: [imageBlock(PNG), { type: "text", text: "what is this?" }] },
    ]);
  });

  it("Claude without images sends the plain string as before", async () => {
    respondWith(CLAUDE_OK);
    await drain(runAgent(args("claude", { userImages: undefined })));
    expect(bodyOf(fetchMock).messages).toEqual([{ role: "user", content: "what is this?" }]);
  });

  it("OpenAI", async () => {
    respondWith(OPENAI_OK);
    await drain(runAgent(args("openai")));
    expect(bodyOf(fetchMock).messages[1].content).toEqual([
      { type: "text", text: "what is this?" },
      { type: "image_url", image_url: { url: `data:image/png;base64,${PNG.data}` } },
    ]);
  });

  it("Gemini", async () => {
    respondWith(GEMINI_OK);
    await drain(runAgent(args("gemini")));
    expect(bodyOf(fetchMock).contents[0].parts).toEqual([
      { inline_data: { mime_type: "image/png", data: PNG.data } },
      { text: "what is this?" },
    ]);
  });

  it("Ollama: images ride on the message and do not inflate num_ctx", async () => {
    respondWith(OLLAMA_OK);
    const big: LLMImage = { mediaType: "image/png", data: "A".repeat(300_000) };
    await drain(runAgent(args("ollama", { userImages: [big] })));
    const body = bodyOf(fetchMock);
    expect(body.messages[1]).toEqual({ role: "user", content: "what is this?", images: [big.data] });
    expect(body.options.num_ctx).toBeLessThan(16_384);
  });
});
