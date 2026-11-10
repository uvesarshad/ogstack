import { App } from "obsidian";
import {
  ClaudeProvider,
  ClaudeMessage,
  ClaudeContentBlock,
  ClaudeStreamEvent,
} from "./providers/claude";
import type { UsageInfo } from "./providers/provider-interface";
import type { ToolCall } from "./chat-store";
import { executeVaultTool, resolveTools, VAULT_TOOLS, WriteConfirmInfo } from "./tools/vault-tools";

// AGENT SEE: docs/modules/agent-tools.md (events, caps, history rebuild).

export type AgentErrorCode =
  | "api_error" // request threw (HTTP error, network, timeout)
  | "stream_error" // provider yielded an in-stream error event
  | "stream_incomplete" // stream ended without a stop event
  | "truncated_tool_call" // output cap hit while the model was writing a tool call
  | "no_tool_call" // stop reason tool_use but no complete tool call arrived
  | "round_limit"
  | "tool_budget"; // cumulative tool output cap exceeded and the model kept calling tools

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
  | { type: "error"; message: string; code?: AgentErrorCode }
  | { type: "warning"; code: AgentWarningCode; message: string }
  | { type: "usage"; usage: UsageInfo; round: number }
  | { type: "done"; stopReason: string; rounds: number; usage: UsageInfo; toolChars: number };

export interface AgentPriorMessage {
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolCall[];
}

const DEFAULT_MAX_TOOL_ROUNDS = 10;
const HARD_MAX_TOOL_ROUNDS = 40;
// Cumulative cap on tool output sent back to the model across all rounds of one
// run (A65). ~30k tokens by default; bounded so a setting typo can't remove it.
export const DEFAULT_MAX_CUMULATIVE_TOOL_CHARS = 120_000;
const MIN_CUMULATIVE_TOOL_CHARS = 1_000;
const HARD_MAX_CUMULATIVE_TOOL_CHARS = 1_000_000;
// Safety cap on any single tool result (tools cap themselves lower).
export const MAX_SINGLE_TOOL_OUTPUT_CHARS = 16_000;
// History rebuild caps (A10): per replayed tool output, and for all of them.
export const PRIOR_TOOL_OUTPUT_CAP = 2_000;
export const PRIOR_TOOL_TOTAL_CAP = 24_000;

const TOOL_ID_RX = /^[A-Za-z0-9_-]{1,128}$/;
const CLEAN_STOPS = new Set(["end_turn", "stop_sequence"]);

type Block = Exclude<ClaudeMessage["content"], string>[number];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function toBlocks(content: ClaudeMessage["content"]): Block[] {
  return typeof content === "string" ? [{ type: "text", text: content }] : content;
}

// Push, merging into the previous message when roles repeat (the API wants
// alternating roles, and tool_result blocks must directly follow tool_use).
function pushMessage(messages: ClaudeMessage[], msg: ClaudeMessage): void {
  const last = messages[messages.length - 1];
  if (last && last.role === msg.role) {
    last.content = [...toBlocks(last.content), ...toBlocks(msg.content)];
  } else {
    messages.push(msg);
  }
}

function capText(s: string, cap: number): string {
  return s.length <= cap ? s : `${s.slice(0, cap)}\n[truncated: ${s.length - cap} more chars]`;
}

function toolsUsedLine(calls: ToolCall[]): string {
  const read: string[] = [];
  const others = new Set<string>();
  for (const c of calls) {
    if (!c || typeof c !== "object") continue;
    const p = isPlainObject(c.input) ? c.input.path : undefined;
    if ((c.name === "read_note" || c.name === "get_active_note") && typeof p === "string" && p) read.push(p.slice(0, 256));
    else if (typeof c.name === "string") others.add(c.name.slice(0, 64));
  }
  const parts: string[] = [];
  if (read.length) parts.push(`Notes already read: ${[...new Set(read)].join(", ")}`);
  if (others.size) parts.push(`Other tools used: ${[...others].join(", ")}`);
  return capText(`[${parts.join(". ") || "Tools were used"}]`, 2_000);
}

/**
 * Rebuild Claude messages from stored chat history (audit A10). Assistant
 * messages with tool calls that all carry valid, unique ids (and name a tool
 * that is available now) become real tool_use / tool_result block pairs, with
 * outputs truncated. Anything else degrades to a single "[Notes already read:
 * …]" line ahead of the reply text. Empty messages are dropped and repeated
 * roles merged. Pure: no I/O.
 */
export function buildPriorMessages(
  prior: AgentPriorMessage[],
  opts: { toolNames?: Iterable<string>; outputCap?: number; totalCap?: number } = {}
): ClaudeMessage[] {
  const names = new Set(opts.toolNames ?? Object.keys(VAULT_TOOLS));
  const outputCap = opts.outputCap ?? PRIOR_TOOL_OUTPUT_CAP;
  let budget = opts.totalCap ?? PRIOR_TOOL_TOTAL_CAP;
  const usedIds = new Set<string>();
  const messages: ClaudeMessage[] = [];

  for (const m of prior) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    const text = typeof m.content === "string" ? m.content : "";
    const calls = m.role === "assistant" && Array.isArray(m.toolCalls) ? m.toolCalls.filter(isPlainObject) as ToolCall[] : [];

    if (calls.length === 0) {
      if (text.trim()) pushMessage(messages, { role: m.role, content: text });
      continue;
    }

    const ids = new Set<string>();
    const rebuildable = calls.every((c) => {
      const ok =
        typeof c.id === "string" &&
        TOOL_ID_RX.test(c.id) &&
        !usedIds.has(c.id) &&
        !ids.has(c.id) &&
        typeof c.name === "string" &&
        names.has(c.name) &&
        isPlainObject(c.input);
      if (ok) ids.add(c.id as string);
      return ok;
    });
    const outputs = calls.map((c) => capText(typeof c.output === "string" && c.output ? c.output : "(no output recorded)", outputCap));
    const cost = outputs.reduce((n, o) => n + o.length, 0) + calls.reduce((n, c) => n + JSON.stringify(c.input ?? {}).length, 0);

    if (rebuildable && cost <= budget) {
      budget -= cost;
      for (const id of ids) usedIds.add(id);
      pushMessage(messages, {
        role: "assistant",
        content: calls.map((c) => ({ type: "tool_use" as const, id: c.id as string, name: c.name, input: c.input })),
      });
      pushMessage(messages, {
        role: "user",
        content: calls.map((c, i) => ({
          type: "tool_result" as const,
          tool_use_id: c.id as string,
          content: outputs[i],
          ...(c.isError ? { is_error: true } : {}),
        })),
      });
      if (text.trim()) pushMessage(messages, { role: "assistant", content: text });
    } else {
      const line = toolsUsedLine(calls);
      pushMessage(messages, { role: "assistant", content: text.trim() ? `${line}\n\n${text}` : line });
    }
  }
  return messages;
}

function mergeMax(into: UsageInfo, u: UsageInfo | undefined): void {
  if (!u) return;
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    const v = u[k];
    if (typeof v === "number" && Number.isFinite(v)) into[k] = Math.max(into[k] ?? 0, v);
  }
}

function addUsage(into: UsageInfo, u: UsageInfo): void {
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    const v = u[k];
    if (typeof v === "number") into[k] = (into[k] ?? 0) + v;
  }
}

// Streaming agentic loop on top of Claude's tool-use API.
//
// Each round we open a streaming request, fan out:
//   - text_delta events (live to caller; rounds separated by a blank line)
//   - completed tool_use blocks (assembled by the provider)
//   - usage events (passed through)
// A round only counts as finished when the provider sent a `stop` event.
// stop_reason "tool_use" → run the tools (allow-listed, validated, budgeted)
// and start another round. Clean stop → `done`. max_tokens → warning (and an
// error if a tool call was being written). Missing stop / in-stream error →
// error event, never a silent clean finish (A30).
export async function* runClaudeAgent(args: {
  app: App;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userMessage: string;
  priorMessages?: AgentPriorMessage[];
  allowedTools: string[] | null;
  signal?: AbortSignal;
  // When false (default), write_note / append_note tools refuse to run.
  // See settings.allowAgentWrites.
  allowWrites?: boolean;
  // Per-skill cap on tool rounds. Falls back to DEFAULT_MAX_TOOL_ROUNDS; an
  // upper ceiling of HARD_MAX_TOOL_ROUNDS prevents a frontmatter typo from
  // letting an agent loop indefinitely.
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
}): AsyncGenerator<AgentEvent, void, unknown> {
  const { app, apiKey, model, systemPrompt, userMessage, priorMessages, allowedTools, signal } = args;
  const allowWrites = args.allowWrites ?? false;
  const requested = args.maxRounds ?? DEFAULT_MAX_TOOL_ROUNDS;
  const maxRounds = Math.max(1, Math.min(requested, HARD_MAX_TOOL_ROUNDS));
  const rawCap = args.maxCumulativeToolChars;
  const maxToolChars =
    typeof rawCap === "number" && Number.isFinite(rawCap)
      ? Math.max(MIN_CUMULATIVE_TOOL_CHARS, Math.min(Math.floor(rawCap), HARD_MAX_CUMULATIVE_TOOL_CHARS))
      : DEFAULT_MAX_CUMULATIVE_TOOL_CHARS;

  const resolved = resolveTools(allowedTools);
  const toolNames = resolved.map((t) => t.name);
  const toolNameSet = new Set(toolNames);
  const tools = resolved.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema as unknown as Record<string, unknown>,
  }));

  const provider = new ClaudeProvider(
    apiKey,
    model,
    typeof args.maxOutputTokens === "number" && args.maxOutputTokens > 0 ? { maxOutputTokens: args.maxOutputTokens } : {}
  );

  const messages = buildPriorMessages(priorMessages ?? [], { toolNames });
  pushMessage(messages, { role: "user", content: userMessage });

  const totalUsage: UsageInfo = {};
  let toolChars = 0;
  let budgetExhausted = false;
  let anyTextEmitted = false;

  for (let round = 0; round < maxRounds; round++) {
    if (signal?.aborted) return;

    const pendingTextChunks: string[] = [];
    // `bad` marks a tool call whose input arrived malformed / cut off.
    const pendingToolCalls: Array<{ id: string; name: string; input: Record<string, unknown>; bad?: string }> = [];
    let stopReason: string | null = null;
    let streamError: string | null = null;
    const roundUsage: UsageInfo = {};

    try {
      const stream: AsyncGenerator<ClaudeStreamEvent> = provider.streamWithTools(
        systemPrompt,
        messages,
        tools,
        signal
      );
      for await (const evt of stream) {
        if (signal?.aborted) return;
        if (evt.type === "text") {
          if (!evt.text) continue;
          if (pendingTextChunks.length === 0 && anyTextEmitted) yield { type: "text_delta", text: "\n\n" };
          pendingTextChunks.push(evt.text);
          anyTextEmitted = true;
          yield { type: "text_delta", text: evt.text };
        } else if (evt.type === "tool_use") {
          // A provider may flag JSON it could not parse; never run such a call
          // with a substituted `{}`.
          const flagged = (evt as { inputError?: unknown }).inputError;
          const bad =
            typeof flagged === "string" && flagged
              ? flagged
              : !isPlainObject(evt.input)
                ? "input was not a JSON object"
                : undefined;
          pendingToolCalls.push({
            id: evt.id,
            name: evt.name,
            input: isPlainObject(evt.input) ? evt.input : {},
            ...(bad ? { bad } : {}),
          });
        } else if (evt.type === "stop") {
          stopReason = evt.stopReason;
        } else if (evt.type === "usage") {
          mergeMax(roundUsage, evt.usage);
          yield { type: "usage", usage: evt.usage, round };
        } else if (evt.type === "error") {
          streamError = evt.message || "unknown stream error";
          break;
        }
      }
    } catch (err: unknown) {
      if (signal?.aborted) return;
      const e = err as { status?: number; body?: string; message?: string };
      yield { type: "error", code: "api_error", message: e.body ?? e.message ?? "Claude API request failed" };
      return;
    }
    if (signal?.aborted) return;
    addUsage(totalUsage, roundUsage);

    if (streamError !== null) {
      yield {
        type: "error",
        code: "stream_error",
        message: `Claude stopped with an error: ${streamError}. The reply above may be incomplete.`,
      };
      return;
    }
    if (stopReason === null) {
      yield {
        type: "error",
        code: "stream_incomplete",
        message: "The connection ended before Claude finished. The reply above may be incomplete.",
      };
      return;
    }

    if (stopReason === "max_tokens") {
      yield {
        type: "warning",
        code: "max_tokens",
        message: "The reply hit the output-token limit and was cut off. Raise the output token limit in settings or ask for a shorter answer.",
      };
      if (pendingToolCalls.length > 0) {
        yield {
          type: "error",
          code: "truncated_tool_call",
          message: "Claude ran out of output tokens while writing a tool call, so the call was not run.",
        };
        return;
      }
      yield { type: "done", stopReason, rounds: round + 1, usage: totalUsage, toolChars };
      return;
    }

    if (stopReason !== "tool_use") {
      if (stopReason === "refusal") {
        yield { type: "warning", code: "refusal", message: "Claude declined to continue this request." };
      } else if (!CLEAN_STOPS.has(stopReason)) {
        yield { type: "warning", code: "stop_reason", message: `Claude stopped early (reason: ${stopReason}).` };
      }
      yield { type: "done", stopReason, rounds: round + 1, usage: totalUsage, toolChars };
      return;
    }

    if (pendingToolCalls.length === 0) {
      yield {
        type: "error",
        code: "no_tool_call",
        message: "Claude asked to use a tool but no complete tool call arrived.",
      };
      return;
    }

    if (budgetExhausted) {
      yield {
        type: "error",
        code: "tool_budget",
        message: `Agent stopped: the tool output budget (${maxToolChars} characters) is used up. Try a narrower task.`,
      };
      return;
    }

    // Record the assistant turn verbatim for the next request.
    const turnAssistantContent: ClaudeContentBlock[] = [];
    if (pendingTextChunks.length > 0) turnAssistantContent.push({ type: "text", text: pendingTextChunks.join("") });
    for (const tu of pendingToolCalls) {
      turnAssistantContent.push({ type: "tool_use", id: tu.id, name: tu.name, input: tu.input });
    }
    messages.push({ role: "assistant", content: turnAssistantContent });

    const resultBlocks: Block[] = [];
    let budgetHitThisRound = false;

    for (const tu of pendingToolCalls) {
      if (signal?.aborted) return;
      yield { type: "tool_call", id: tu.id, name: tu.name, input: tu.input };
      const started = Date.now();
      let output: string;
      let isError = true;
      let counted = true;
      if (tu.bad) {
        output = `ERROR: the input for ${tu.name} was cut off or malformed (${tu.bad}); the call was not run.`;
      } else if (!toolNameSet.has(tu.name)) {
        output = `ERROR: tool "${tu.name}" is not available to this skill`;
      } else if (budgetExhausted) {
        output = "ERROR: tool output budget exhausted; the call was not run.";
        counted = false;
      } else {
        try {
          output = await executeVaultTool(app, tu.name, tu.input, {
            allowWrites,
            allowedToolNames: toolNames,
            excludeFolders: args.excludeFolders,
            excludeFrontmatterKey: args.excludeFrontmatterKey,
            allowedWriteFolders: args.allowedWriteFolders,
            confirmWrite: args.confirmWrite,
            snapshotFolder: args.snapshotFolder,
            signal,
          });
          isError = output.startsWith("ERROR:");
        } catch (err: unknown) {
          output = `ERROR: ${(err as Error)?.message ?? "tool failed"}`;
        }
      }
      if (signal?.aborted) return;
      output = capText(output, MAX_SINGLE_TOOL_OUTPUT_CHARS);
      if (counted) {
        const remaining = maxToolChars - toolChars;
        if (output.length > remaining) {
          output = `${output.slice(0, Math.max(0, remaining))}\n\n[truncated: tool output budget exhausted]`;
          budgetExhausted = true;
          budgetHitThisRound = true;
        }
        toolChars += output.length;
        if (toolChars >= maxToolChars && !budgetExhausted) {
          budgetExhausted = true;
          budgetHitThisRound = true;
        }
      }
      yield {
        type: "tool_result",
        id: tu.id,
        name: tu.name,
        output,
        isError,
        input: tu.input,
        durationMs: Date.now() - started,
        round,
      };
      resultBlocks.push({
        type: "tool_result",
        tool_use_id: tu.id,
        content: output,
        ...(isError ? { is_error: true } : {}),
      });
    }

    if (budgetHitThisRound) {
      yield {
        type: "warning",
        code: "tool_budget",
        message: `Tool output budget (${maxToolChars} characters) reached; Claude was asked to answer with what it has.`,
      };
      resultBlocks.push({
        type: "text",
        text: "The tool output budget for this task is used up. Do not call any more tools; answer now with the information you already have.",
      });
    }
    messages.push({ role: "user", content: resultBlocks });
  }

  yield {
    type: "error",
    code: "round_limit",
    message: `Agent gave up after ${maxRounds} tool rounds. Try a narrower task, raise max_rounds in the skill's frontmatter (current cap: ${HARD_MAX_TOOL_ROUNDS}), or use a more capable model.`,
  };
}
