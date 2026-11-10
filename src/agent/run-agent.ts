import { runClaudeAgent } from "../agent-loop";
import { DEFAULT_MODELS } from "../providers/models";
import type { ProviderId } from "../settings";
import { geminiAdapter } from "./adapters/gemini";
import { ollamaAdapter } from "./adapters/ollama";
import { openAICompatAdapter } from "./adapters/openai";
import { runAgentLoop } from "./loop";
import type { AgentEvent, AgentRunArgs } from "./types";

// AGENT SEE: docs/modules/agent-tools.md (adapters, per-run cap).
//
// Provider-agnostic agent runner: same arguments and AgentEvent stream as
// runClaudeAgent (plus `provider` and `ollamaHost`), so a chat can run agent
// skills on any API provider that supports native tool calling. All security
// (allow-list, validation, write gate, privacy, caps) lives in the shared loop.

const NATIVE_TOOL_PROVIDERS: ReadonlySet<ProviderId> = new Set<ProviderId>(["claude", "openai", "grok", "gemini", "ollama"]);

/** True when runAgent can drive this provider with native tool calling. CLI providers cannot (they run their own agent path). */
export function supportsNativeTools(provider: ProviderId | string): boolean {
  return NATIVE_TOOL_PROVIDERS.has(provider as ProviderId);
}

export function runAgent(input: AgentRunArgs): AsyncGenerator<AgentEvent, void, unknown> {
  // A blank model means "the provider's default".
  const args: AgentRunArgs = { ...input, model: input.model?.trim() || DEFAULT_MODELS[input.provider] || "" };
  const maxOutputTokens = typeof args.maxOutputTokens === "number" && args.maxOutputTokens > 0 ? args.maxOutputTokens : undefined;
  switch (args.provider) {
    case "claude":
      return runClaudeAgent(args);
    case "openai":
      return runAgentLoop(
        args,
        openAICompatAdapter({
          label: "OpenAI",
          url: "https://api.openai.com/v1/chat/completions",
          apiKey: args.apiKey,
          model: args.model,
          maxTokensField: "max_completion_tokens",
          // No output cap is sent: older OpenAI models cap output below the
          // 8192 default and would reject the request (see docs/api/llm-providers.md).
        })
      );
    case "grok":
      return runAgentLoop(
        args,
        openAICompatAdapter({
          label: "Grok",
          url: "https://api.x.ai/v1/chat/completions",
          apiKey: args.apiKey,
          model: args.model,
          maxTokensField: "max_tokens",
        })
      );
    case "gemini":
      return runAgentLoop(args, geminiAdapter({ apiKey: args.apiKey, model: args.model, maxOutputTokens }));
    case "ollama":
      return runAgentLoop(
        args,
        ollamaAdapter({ host: args.ollamaHost || "http://localhost:11434", model: args.model, maxOutputTokens })
      );
    default:
      return unsupported(args.provider);
  }
}

async function* unsupported(provider: string): AsyncGenerator<AgentEvent, void, unknown> {
  yield {
    type: "error",
    code: "unsupported_provider",
    message: `${provider} does not support agent tools through ogstack's own tool loop. Use a plain chat, or switch to Claude, OpenAI, Gemini, Grok or Ollama.`,
  };
}
