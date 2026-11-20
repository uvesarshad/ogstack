import type { LLMProvider, LLMRequest } from "./provider-interface";
import { openAIChatMessages, openAIChatParser } from "./openai";
import { ProviderOptions, runTextStream } from "./stream-core";

// x.ai speaks the OpenAI chat-completions stream, so the parser and the
// message shape (including `image_url` parts for attached images) are shared.
//
// CORS note (audit A8): unlike Anthropic, x.ai documents no special browser-access
// header, so none is sent. Whether Obsidian's renderer is blocked on
// api.x.ai has NOT been verified live. If it is, the fix is a header or a
// non-streaming requestUrl fallback, not something we can guess here.
export class GrokProvider implements LLMProvider {
  constructor(
    private apiKey: string,
    private model: string,
    private opts: ProviderOptions = {}
  ) {}

  async *stream(request: LLMRequest): AsyncGenerator<string, void, unknown> {
    yield* runTextStream({
      http: {
        url: "https://api.x.ai/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: {
          model: this.model,
          messages: openAIChatMessages(request),
          stream: true,
          stream_options: { include_usage: true },
        },
        signal: request.signal,
        timeouts: this.opts.timeouts,
        maxRetries: this.opts.maxRetries,
      },
      format: "sse",
      parse: openAIChatParser(),
      request,
      doneImpliesComplete: true,
    });
  }
}
