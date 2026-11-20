import type { ClaudeMessage, ClaudeStreamEvent, ClaudeToolDef } from "../../providers/claude";
import type { UsageInfo } from "../../providers/provider-interface";
import { imageDataUrl } from "../../providers/stream-core";
import type { ProviderOptions } from "../../providers/stream-core";
import { toBlocks } from "../shared";
import type { AgentAdapter } from "../loop";
import { toFunctionTools } from "./schema";
import { WireMachine, isRecord, makeCallId, parseToolArgs, streamWithMachine } from "./stream";

// OpenAI chat-completions tool calling, also spoken by x.ai (Grok): tool calls
// stream as delta.tool_calls fragments (id + name first, then argument text in
// pieces), keyed by `index`. Parallel calls have different indexes.

export interface OpenAICompatConfig {
  label: string;
  url: string;
  apiKey: string;
  model: string;
  /** Name of the output cap field the endpoint understands. */
  maxTokensField: "max_completion_tokens" | "max_tokens";
  maxOutputTokens?: number;
  opts?: ProviderOptions;
}

type WireMessage = Record<string, unknown>;

/** Neutral history -> chat-completions messages. */
export function toOpenAIMessages(systemPrompt: string, messages: ClaudeMessage[]): WireMessage[] {
  const out: WireMessage[] = [{ role: "system", content: systemPrompt }];
  for (const m of messages) {
    const blocks = toBlocks(m.content);
    if (m.role === "assistant") {
      const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      const calls = blocks.flatMap((b) => (b.type === "tool_use" ? [b] : []));
      if (!text && calls.length === 0) continue;
      const msg: WireMessage = { role: "assistant", content: text || null };
      if (calls.length > 0) {
        msg.tool_calls = calls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
        }));
      }
      out.push(msg);
    } else {
      // Every tool result is its own `tool` message; loose text follows as a user turn.
      for (const b of blocks) {
        if (b.type === "tool_result") out.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.content });
      }
      const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n\n");
      const images = blocks.flatMap((b) => (b.type === "image" ? [b] : []));
      if (images.length > 0) {
        // Attached images: the content-part array, text first, then data URLs.
        out.push({
          role: "user",
          content: [
            ...(text ? [{ type: "text", text }] : []),
            ...images.map((b) => ({
              type: "image_url",
              image_url: { url: imageDataUrl({ mediaType: b.source.media_type, data: b.source.data }) },
            })),
          ],
        });
      } else if (text) {
        out.push({ role: "user", content: text });
      }
    }
  }
  return out;
}

function usageOf(u: unknown): UsageInfo | undefined {
  if (!isRecord(u)) return undefined;
  const out: UsageInfo = {};
  if (typeof u.prompt_tokens === "number") out.inputTokens = u.prompt_tokens;
  if (typeof u.completion_tokens === "number") out.outputTokens = u.completion_tokens;
  const cached = isRecord(u.prompt_tokens_details) ? u.prompt_tokens_details.cached_tokens : undefined;
  if (typeof cached === "number") out.cacheReadTokens = cached;
  return Object.keys(out).length ? out : undefined;
}

interface PartialCall {
  id?: string;
  name: string;
  args: string;
}

/** Stream state machine for one chat-completions response. */
export class OpenAIWireMachine implements WireMachine {
  finished = false;
  private calls = new Map<number, PartialCall>();
  private finish: string | null = null;
  private usage: UsageInfo | undefined;

  feed(json: unknown): ClaudeStreamEvent[] {
    if (!isRecord(json)) return [];
    const out: ClaudeStreamEvent[] = [];

    if (isRecord(json.error)) {
      const e = json.error;
      const msg = typeof e.message === "string" && e.message ? e.message : "The provider reported an error.";
      const code = typeof e.type === "string" ? e.type : typeof e.code === "string" ? e.code : "";
      this.finished = true;
      return [...this.usageEvent(), { type: "error", message: code ? `${code}: ${msg}` : msg }];
    }

    const u = usageOf(json.usage);
    if (u) this.usage = { ...(this.usage ?? {}), ...u };

    const choice = Array.isArray(json.choices) && isRecord(json.choices[0]) ? json.choices[0] : undefined;
    const delta = choice && isRecord(choice.delta) ? choice.delta : undefined;
    if (delta) {
      if (typeof delta.content === "string" && delta.content) out.push({ type: "text", text: delta.content });
      if (Array.isArray(delta.tool_calls)) {
        delta.tool_calls.forEach((raw, pos) => {
          if (!isRecord(raw)) return;
          const index = typeof raw.index === "number" ? raw.index : pos;
          const call = this.calls.get(index) ?? { name: "", args: "" };
          if (typeof raw.id === "string" && raw.id) call.id = raw.id;
          const fn = isRecord(raw.function) ? raw.function : {};
          if (typeof fn.name === "string" && fn.name) call.name = call.name + fn.name;
          if (typeof fn.arguments === "string") call.args += fn.arguments;
          this.calls.set(index, call);
        });
      }
    }
    const finish = choice?.finish_reason;
    if (typeof finish === "string" && finish) this.finish = finish;
    return out;
  }

  private usageEvent(): ClaudeStreamEvent[] {
    return this.usage ? [{ type: "usage", usage: this.usage }] : [];
  }

  end(sawDone: boolean): ClaudeStreamEvent[] {
    const out: ClaudeStreamEvent[] = this.usageEvent();
    if (this.finish === null && !sawDone) {
      out.push({ type: "error", message: "The stream ended before the reply was complete." });
      return out;
    }
    const ordered = [...this.calls.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
    let n = 0;
    for (const c of ordered) {
      n++;
      if (!c.name) continue; // a fragment that never got a name cannot be run
      const { input, error } = parseToolArgs(c.args);
      out.push({
        type: "tool_use",
        id: c.id ?? makeCallId(n),
        name: c.name,
        input,
        ...(error ? { inputError: error } : {}),
      });
    }
    out.push({ type: "stop", stopReason: this.stopReason(ordered.some((c) => c.name)) });
    return out;
  }

  private stopReason(hasCalls: boolean): string {
    switch (this.finish) {
      case "tool_calls":
      case "function_call":
        return "tool_use";
      case "stop":
      case null:
        return hasCalls ? "tool_use" : "end_turn";
      case "length":
        return "max_tokens";
      case "content_filter":
        return "refusal";
      default:
        return this.finish;
    }
  }
}

/** Adapter for OpenAI-style endpoints (OpenAI itself and Grok). */
export function openAICompatAdapter(cfg: OpenAICompatConfig): AgentAdapter {
  return {
    label: cfg.label,
    stream: (systemPrompt: string, messages: ClaudeMessage[], tools: ClaudeToolDef[], signal?: AbortSignal) => {
      const body: Record<string, unknown> = {
        model: cfg.model,
        messages: toOpenAIMessages(systemPrompt, messages),
        stream: true,
        stream_options: { include_usage: true },
      };
      if (tools.length > 0) body.tools = toFunctionTools(tools);
      if (cfg.maxOutputTokens && cfg.maxOutputTokens > 0) body[cfg.maxTokensField] = cfg.maxOutputTokens;
      return streamWithMachine(
        {
          url: cfg.url,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
          body,
          signal,
          timeouts: cfg.opts?.timeouts,
          maxRetries: cfg.opts?.maxRetries,
        },
        "sse",
        new OpenAIWireMachine()
      );
    },
  };
}
