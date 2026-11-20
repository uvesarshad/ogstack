import type { App } from "obsidian";
import type { ToolCall } from "../chat-store";
import type { ProviderId } from "../settings";
import type { LLMImage, UsageInfo } from "../providers/provider-interface";
import type { WriteConfirmInfo } from "../tools/vault-tools";

// AGENT SEE: docs/modules/agent-tools.md (events, caps, adapters).

export type AgentErrorCode =
  | "api_error" // request threw (HTTP error, network, timeout)
  | "stream_error" // provider yielded an in-stream error event
  | "stream_incomplete" // stream ended without a stop event
  | "truncated_tool_call" // output cap hit while the model was writing a tool call
  | "no_tool_call" // stop reason tool_use but no complete tool call arrived
  | "round_limit"
  | "tool_budget" // cumulative tool output cap exceeded and the model kept calling tools
  | "run_cap" // the per-run token cap was exceeded (maxRunTokens)
  | "unsupported_provider"; // CLI providers run their own agent path

export type AgentWarningCode = "max_tokens" | "tool_budget" | "refusal" | "stop_reason";

export type AgentEvent =
  | { type: "tool_call"; id: string; name: string; input: Record<string, unknown> }
  | {
      type: "tool_result";
      id: string;
      name: string;
      output: string;
      isError: boolean;
      // Full details for an expandable tool-call view in the UI.
      input: Record<string, unknown>;
      durationMs: number;
      round: number;
    }
  | { type: "text_delta"; text: string }
  // `usage` is set on run_cap errors so the caller can still show what was spent.
  | { type: "error"; message: string; code?: AgentErrorCode; usage?: UsageInfo }
  | { type: "warning"; code: AgentWarningCode; message: string }
  | { type: "usage"; usage: UsageInfo; round: number }
  | {
      type: "done";
      stopReason: string;
      rounds: number;
      // Totals across every round of the run.
      usage: UsageInfo;
      toolChars: number;
      // inputTokens + outputTokens across the run (what maxRunTokens is compared with).
      totalTokens?: number;
    };

export interface AgentPriorMessage {
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolCall[];
  /** Images attached to a user turn (base64). Ignored on assistant turns. */
  images?: LLMImage[];
}

// Everything that does not depend on which provider runs the loop.
export interface AgentCommonArgs {
  app: App;
  systemPrompt: string;
  userMessage: string;
  /** Images attached to the latest user turn; sent ahead of userMessage. */
  userImages?: LLMImage[];
  priorMessages?: AgentPriorMessage[];
  allowedTools: string[] | null;
  signal?: AbortSignal;
  // When false (default), write_note / append_note tools refuse to run.
  // See settings.allowAgentWrites.
  allowWrites?: boolean;
  // Per-skill cap on tool rounds. Falls back to the default; an upper ceiling
  // prevents a frontmatter typo from letting an agent loop indefinitely.
  maxRounds?: number | null;
  // Privacy rules (settings.excludeFolders / excludeFrontmatterKey).
  excludeFolders?: string[];
  excludeFrontmatterKey?: string;
  // Write gate (settings.allowedWriteFolders). Empty / missing = all writes refused.
  allowedWriteFolders?: string[];
  // Asked before every write; resolve false to refuse it.
  confirmWrite?: (info: WriteConfirmInfo) => Promise<boolean>;
  // Cumulative tool-output cap across rounds (chars).
  maxCumulativeToolChars?: number;
  // Where previous versions are saved before overwrite/append.
  snapshotFolder?: string;
  // Output token cap passed to the provider (settings.maxOutputTokens).
  maxOutputTokens?: number;
  // Stop the run once input + output tokens across all rounds exceed this.
  // Unset / 0 / not finite = unlimited (settings.agentMaxRunTokens).
  maxRunTokens?: number;
}

/** Arguments of runClaudeAgent (unchanged contract; new fields are optional). */
export interface ClaudeAgentArgs extends AgentCommonArgs {
  apiKey: string;
  model: string;
}

/** Arguments of the provider-agnostic runAgent. */
export interface AgentRunArgs extends ClaudeAgentArgs {
  provider: ProviderId;
  // Ollama server URL; ignored by the other providers.
  ollamaHost?: string;
}
