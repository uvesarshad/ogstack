import { claudeUserContent } from "../providers/claude";
import type { ClaudeContentBlock, ClaudeMessage, ClaudeStreamEvent, ClaudeToolDef } from "../providers/claude";
import type { UsageInfo } from "../providers/provider-interface";
import { resolveTools } from "../tools/vault-tools";
import {
  BUDGET_NUDGE,
  Block,
  CLEAN_STOPS,
  HARD_MAX_TOOL_ROUNDS,
  PendingToolCall,
  ToolRunContext,
  addUsage,
  buildPriorMessages,
  isPlainObject,
  mergeMax,
  pushMessage,
  resolveMaxRounds,
  resolveRunTokenCap,
  resolveToolCharCap,
  runToolCalls,
  runTokens,
} from "./shared";
import type { AgentCommonArgs, AgentEvent } from "./types";

// AGENT SEE: docs/modules/agent-tools.md (events, caps, adapters).

/**
 * One provider's way of running a single model round. Messages stay in the
 * neutral (Anthropic-shaped) form; the adapter converts them to its wire format
 * and turns the provider's stream back into neutral events. Adapters never run
 * tools: the loop does, with the shared guards.
 */
export interface AgentAdapter {
  /** Name used in user-facing messages ("Claude", "OpenAI", ...). */
  label: string;
  stream(
    systemPrompt: string,
    messages: ClaudeMessage[],
    tools: ClaudeToolDef[],
    signal?: AbortSignal
  ): AsyncGenerator<ClaudeStreamEvent, void, unknown>;
}

// Streaming agentic loop, provider-neutral.
//
// Each round we open a streaming request, fan out:
//   - text_delta events (live to caller; rounds separated by a blank line)
//   - completed tool_use blocks (assembled by the adapter)
//   - usage events (passed through)
// A round only counts as finished when the adapter sent a `stop` event.
// stop_reason "tool_use" -> run the tools (allow-listed, validated, budgeted)
// and start another round. Clean stop -> `done`. max_tokens -> warning (and an
// error if a tool call was being written). Missing stop / in-stream error ->
// error event, never a silent clean finish (A30). A run-wide token cap
// (maxRunTokens) stops the run with a `run_cap` error.
export async function* runAgentLoop(
  args: AgentCommonArgs,
  adapter: AgentAdapter
): AsyncGenerator<AgentEvent, void, unknown> {
  const { app, systemPrompt, userMessage, priorMessages, allowedTools, signal } = args;
  const label = adapter.label;
  const maxRounds = resolveMaxRounds(args.maxRounds);
  const maxToolChars = resolveToolCharCap(args.maxCumulativeToolChars);
  const runCap = resolveRunTokenCap(args.maxRunTokens);

  const resolved = resolveTools(allowedTools);
  const toolNames = resolved.map((t) => t.name);
  const tools: ClaudeToolDef[] = resolved.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema,
  }));
  const ctx: ToolRunContext = {
    app,
    args,
    toolNames,
    toolNameSet: new Set(toolNames),
    maxToolChars,
    state: { toolChars: 0, budgetExhausted: false },
  };

  const messages = buildPriorMessages(priorMessages ?? [], { toolNames });
  // Attached images ride on the latest user turn as image blocks (adapters convert them).
  pushMessage(messages, { role: "user", content: claudeUserContent(userMessage, args.userImages ?? []) });

  const totalUsage: UsageInfo = {};
  let anyTextEmitted = false;

  const done = (stopReason: string, rounds: number): AgentEvent => ({
    type: "done",
    stopReason,
    rounds,
    usage: totalUsage,
    toolChars: ctx.state.toolChars,
    totalTokens: runTokens(totalUsage),
  });
  const capError = (used: number): AgentEvent => ({
    type: "error",
    code: "run_cap",
    usage: totalUsage,
    message: `Agent stopped: this run used about ${used} tokens, over the limit of ${runCap} set in Settings → ogstack → Agent token limit. Raise the limit, or try a narrower task.`,
  });

  for (let round = 0; round < maxRounds; round++) {
    if (signal?.aborted) return;

    const pendingTextChunks: string[] = [];
    const pendingToolCalls: PendingToolCall[] = [];
    let stopReason: string | null = null;
    let streamError: string | null = null;
    let capHit = false;
    const roundUsage: UsageInfo = {};
    // Usage already counted by earlier rounds, for the mid-stream cap check.
    const usedBefore = runTokens(totalUsage);

    try {
      const stream = adapter.stream(systemPrompt, messages, tools, signal);
      for await (const evt of stream) {
        if (signal?.aborted) return;
        if (evt.type === "text") {
          if (!evt.text) continue;
          if (pendingTextChunks.length === 0 && anyTextEmitted) yield { type: "text_delta", text: "\n\n" };
          pendingTextChunks.push(evt.text);
          anyTextEmitted = true;
          yield { type: "text_delta", text: evt.text };
        } else if (evt.type === "tool_use") {
          // An adapter may flag JSON it could not parse; never run such a call
          // with a substituted `{}`.
          const flagged = evt.inputError;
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
            ...(evt.providerData !== undefined ? { providerData: evt.providerData } : {}),
          });
        } else if (evt.type === "stop") {
          stopReason = evt.stopReason;
        } else if (evt.type === "usage") {
          mergeMax(roundUsage, evt.usage);
          yield { type: "usage", usage: evt.usage, round };
          if (runCap !== null && usedBefore + runTokens(roundUsage) > runCap) {
            capHit = true;
            break;
          }
        } else if (evt.type === "error") {
          streamError = evt.message || "unknown stream error";
          break;
        }
      }
    } catch (err: unknown) {
      if (signal?.aborted) return;
      const e = err as { status?: number; body?: string; message?: string };
      yield { type: "error", code: "api_error", message: e.body ?? e.message ?? `${label} API request failed` };
      return;
    }
    if (signal?.aborted) return;
    addUsage(totalUsage, roundUsage);

    if (capHit || (runCap !== null && runTokens(totalUsage) > runCap && streamError === null)) {
      yield capError(runTokens(totalUsage));
      return;
    }

    if (streamError !== null) {
      yield {
        type: "error",
        code: "stream_error",
        message: `${label} stopped with an error: ${streamError}. The reply above may be incomplete.`,
      };
      return;
    }
    if (stopReason === null) {
      yield {
        type: "error",
        code: "stream_incomplete",
        message: `The connection ended before ${label} finished. The reply above may be incomplete.`,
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
          message: `${label} ran out of output tokens while writing a tool call, so the call was not run.`,
        };
        return;
      }
      yield done(stopReason, round + 1);
      return;
    }

    if (stopReason !== "tool_use") {
      if (stopReason === "refusal") {
        yield { type: "warning", code: "refusal", message: `${label} declined to continue this request.` };
      } else if (!CLEAN_STOPS.has(stopReason)) {
        yield { type: "warning", code: "stop_reason", message: `${label} stopped early (reason: ${stopReason}).` };
      }
      yield done(stopReason, round + 1);
      return;
    }

    if (pendingToolCalls.length === 0) {
      yield {
        type: "error",
        code: "no_tool_call",
        message: `${label} asked to use a tool but no complete tool call arrived.`,
      };
      return;
    }

    if (ctx.state.budgetExhausted) {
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
      turnAssistantContent.push({
        type: "tool_use",
        id: tu.id,
        name: tu.name,
        input: tu.input,
        ...(tu.providerData !== undefined ? { providerData: tu.providerData } : {}),
      });
    }
    messages.push({ role: "assistant", content: turnAssistantContent });

    const outcome = yield* runToolCalls(ctx, pendingToolCalls, round);
    if (outcome.aborted) return;

    const resultBlocks: Block[] = outcome.results.map((r) => ({
      type: "tool_result" as const,
      tool_use_id: r.id,
      content: r.output,
      ...(r.isError ? { is_error: true } : {}),
    }));

    if (outcome.budgetHit) {
      yield {
        type: "warning",
        code: "tool_budget",
        message: `Tool output budget (${maxToolChars} characters) reached; ${label} was asked to answer with what it has.`,
      };
      resultBlocks.push({ type: "text", text: BUDGET_NUDGE });
    }
    messages.push({ role: "user", content: resultBlocks });
  }

  yield {
    type: "error",
    code: "round_limit",
    message: `Agent gave up after ${maxRounds} tool rounds. Try a narrower task, raise max_rounds in the skill's frontmatter (current cap: ${HARD_MAX_TOOL_ROUNDS}), or use a more capable model.`,
  };
}
