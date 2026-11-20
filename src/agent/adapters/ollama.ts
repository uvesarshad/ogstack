import type { ClaudeMessage, ClaudeStreamEvent, ClaudeToolDef } from "../../providers/claude";
import { ProviderHttpError } from "../../providers/errors";
import { OllamaProviderOptions, computeNumCtx } from "../../providers/ollama";
import type { LLMImage, UsageInfo } from "../../providers/provider-interface";
import { toBlocks } from "../shared";
import type { AgentAdapter } from "../loop";
import { toFunctionTools } from "./schema";
import { WireMachine, isRecord, makeCallId, parseToolArgs, streamWithMachine } from "./stream";

// Ollama /api/chat with tools. Tool calls arrive whole inside message.tool_calls
// (arguments is an object), with no ids. Models that were not trained for tools
// are refused by the server with HTTP 400 "... does not support tools"; that is
// turned into a plain, actionable error instead of a raw body.

const OLLAMA_IDLE_MS = 180_000;
const OLLAMA_RETRIES = 1;

export interface OllamaAdapterConfig {
  host: string;
  model: string;
  maxOutputTokens?: number;
  opts?: OllamaProviderOptions;
}

export class OllamaToolsUnsupportedError extends Error {
  constructor(model: string) {
    super(
      `The Ollama model "${model}" does not support tool use, so it cannot run agent skills. Pick a tool-capable model (for example llama3.1, llama3.2, qwen2.5 or mistral-nemo) in Settings → ogstack, or run this as a normal chat.`
    );
    this.name = "OllamaToolsUnsupportedError";
  }
}

type WireMessage = Record<string, unknown>;

/** Neutral history -> Ollama chat messages. */
export function toOllamaMessages(systemPrompt: string, messages: ClaudeMessage[]): WireMessage[] {
  const out: WireMessage[] = [{ role: "system", content: systemPrompt }];
  const nameById = new Map<string, string>();
  for (const m of messages) {
    const blocks = toBlocks(m.content);
    if (m.role === "assistant") {
      const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      const calls = blocks.flatMap((b) => (b.type === "tool_use" ? [b] : []));
      for (const c of calls) nameById.set(c.id, c.name);
      if (!text && calls.length === 0) continue;
      const msg: WireMessage = { role: "assistant", content: text };
      if (calls.length > 0) msg.tool_calls = calls.map((c) => ({ function: { name: c.name, arguments: c.input ?? {} } }));
      out.push(msg);
    } else {
      for (const b of blocks) {
        if (b.type === "tool_result") {
          out.push({ role: "tool", tool_name: nameById.get(b.tool_use_id) ?? "tool", content: b.content });
        }
      }
      const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n\n");
      const images = blocks.flatMap((b) => (b.type === "image" ? [b.source.data] : []));
      if (images.length > 0) out.push({ role: "user", content: text, images });
      else if (text) out.push({ role: "user", content: text });
    }
  }
  return out;
}

export class OllamaWireMachine implements WireMachine {
  finished = false;
  private calls: Array<{ name: string; args: unknown }> = [];

  feed(json: unknown): ClaudeStreamEvent[] {
    if (!isRecord(json)) return [];
    if (typeof json.error === "string" && json.error) {
      this.finished = true;
      return [{ type: "error", message: json.error }];
    }
    if (isRecord(json.error)) {
      this.finished = true;
      return [{ type: "error", message: typeof json.error.message === "string" ? json.error.message : "Ollama reported an error." }];
    }
    const out: ClaudeStreamEvent[] = [];
    const message = isRecord(json.message) ? json.message : undefined;
    if (message) {
      if (typeof message.content === "string" && message.content) out.push({ type: "text", text: message.content });
      if (Array.isArray(message.tool_calls)) {
        for (const raw of message.tool_calls) {
          const fn = isRecord(raw) && isRecord(raw.function) ? raw.function : undefined;
          if (fn && typeof fn.name === "string" && fn.name) this.calls.push({ name: fn.name, args: fn.arguments });
        }
      }
    }
    if (json.done === true) {
      this.finished = true;
      const usage: UsageInfo = {};
      if (typeof json.prompt_eval_count === "number") usage.inputTokens = json.prompt_eval_count;
      if (typeof json.eval_count === "number") usage.outputTokens = json.eval_count;
      if (Object.keys(usage).length) out.push({ type: "usage", usage });
      this.calls.forEach((c, i) => {
        let input: Record<string, unknown> = {};
        let error: string | undefined;
        if (typeof c.args === "string") ({ input, error } = parseToolArgs(c.args));
        else if (isRecord(c.args)) input = c.args;
        else if (c.args !== undefined && c.args !== null) error = "arguments were not a JSON object";
        out.push({
          type: "tool_use",
          id: makeCallId(i + 1),
          name: c.name,
          input,
          ...(error ? { inputError: error } : {}),
        });
      });
      const reason = typeof json.done_reason === "string" ? json.done_reason : undefined;
      let stopReason: string;
      if (reason === "length") stopReason = "max_tokens";
      else if (this.calls.length > 0) stopReason = "tool_use";
      else if (reason === undefined || reason === "stop" || reason === "load" || reason === "unload") stopReason = "end_turn";
      else stopReason = reason;
      out.push({ type: "stop", stopReason });
    }
    return out;
  }

  end(): ClaudeStreamEvent[] {
    // Reached only when no `done` frame arrived.
    return [{ type: "error", message: "The stream ended before the reply was complete." }];
  }
}

function isToolsUnsupported(err: unknown): boolean {
  if (!(err instanceof ProviderHttpError) || err.status !== 400) return false;
  return /does not support tools|tools? (are )?not supported/i.test(err.body);
}

export function ollamaAdapter(cfg: OllamaAdapterConfig): AgentAdapter {
  return {
    label: "Ollama",
    stream: async function* (systemPrompt: string, messages: ClaudeMessage[], tools: ClaudeToolDef[], signal?: AbortSignal) {
      const wire = toOllamaMessages(systemPrompt, messages);
      const wireTools = tools.length > 0 ? toFunctionTools(tools) : undefined;
      // Without num_ctx Ollama silently truncates the prompt to a small window (A12);
      // size it from everything that is sent, tools included. Image bytes are not
      // text: each image counts as a fixed token cost instead of its base64 length.
      const images: LLMImage[] = [];
      const sizing =
        JSON.stringify(wire, (key, value: unknown) => {
          if (key === "images" && Array.isArray(value)) {
            for (const data of value) if (typeof data === "string") images.push({ mediaType: "image/png", data });
            return undefined;
          }
          return value;
        }) + (wireTools ? JSON.stringify(wireTools) : "");
      const options: Record<string, unknown> = {
        num_ctx: computeNumCtx(
          images.length > 0
            ? { systemPrompt: sizing, messages: [{ role: "user", content: "", images }], maxOutputTokens: cfg.maxOutputTokens }
            : { systemPrompt: sizing, userMessage: "", maxOutputTokens: cfg.maxOutputTokens },
          cfg.opts?.minContext,
          cfg.opts?.maxContext
        ),
      };
      if (cfg.maxOutputTokens && cfg.maxOutputTokens > 0) options.num_predict = cfg.maxOutputTokens;
      const body: Record<string, unknown> = { model: cfg.model, messages: wire, stream: true, options };
      if (wireTools) body.tools = wireTools;
      try {
        yield* streamWithMachine(
          {
            url: `${cfg.host.replace(/\/$/, "")}/api/chat`,
            headers: { "Content-Type": "application/json" },
            body,
            signal,
            timeouts: { idleMs: OLLAMA_IDLE_MS, ...cfg.opts?.timeouts },
            maxRetries: cfg.opts?.maxRetries ?? OLLAMA_RETRIES,
          },
          "ndjson",
          new OllamaWireMachine()
        );
      } catch (err) {
        if (isToolsUnsupported(err)) throw new OllamaToolsUnsupportedError(cfg.model);
        throw err;
      }
    },
  };
}
