import { ClaudeProvider } from "./providers/claude";
import { runAgentLoop } from "./agent/loop";
import type { AgentEvent, ClaudeAgentArgs } from "./agent/types";

// AGENT SEE: docs/modules/agent-tools.md (events, caps, history rebuild).
//
// The Claude tool-use agent. The loop itself, the guarded tool executor and the
// history rebuild live in src/agent/ and are shared with the OpenAI / Gemini /
// Grok / Ollama adapters (src/agent/run-agent.ts). This file keeps the original
// public surface so existing callers and tests are unaffected.

export type {
  AgentErrorCode,
  AgentWarningCode,
  AgentEvent,
  AgentPriorMessage,
  ClaudeAgentArgs,
} from "./agent/types";
export {
  DEFAULT_MAX_CUMULATIVE_TOOL_CHARS,
  MAX_SINGLE_TOOL_OUTPUT_CHARS,
  PRIOR_TOOL_OUTPUT_CAP,
  PRIOR_TOOL_TOTAL_CAP,
  buildPriorMessages,
} from "./agent/shared";

export function runClaudeAgent(args: ClaudeAgentArgs): AsyncGenerator<AgentEvent, void, unknown> {
  const provider = new ClaudeProvider(
    args.apiKey,
    args.model,
    typeof args.maxOutputTokens === "number" && args.maxOutputTokens > 0 ? { maxOutputTokens: args.maxOutputTokens } : {}
  );
  return runAgentLoop(args, {
    label: "Claude",
    stream: (system, messages, tools, signal) => provider.streamWithTools(system, messages, tools, signal),
  });
}
