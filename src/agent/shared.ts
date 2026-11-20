import type { App } from "obsidian";
import { claudeUserContent } from "../providers/claude";
import type { ClaudeMessage } from "../providers/claude";
import type { UsageInfo } from "../providers/provider-interface";
import type { ToolCall } from "../chat-store";
import { executeVaultTool, VAULT_TOOLS } from "../tools/vault-tools";
import type { AgentCommonArgs, AgentEvent, AgentPriorMessage } from "./types";

// Pieces shared by every agent runner (Claude and the native-tool adapters): the
// limits, history rebuild, usage maths and, above all, the guarded tool executor
// (allow-list, input validation, write gate, privacy, output caps). There is
// exactly one copy of this security logic; never re-implement it in an adapter.
// AGENT SEE: docs/modules/agent-tools.md.

export const DEFAULT_MAX_TOOL_ROUNDS = 10;
export const HARD_MAX_TOOL_ROUNDS = 40;
// Cumulative cap on tool output sent back to the model across all rounds of one
// run (A65). ~30k tokens by default; bounded so a setting typo can't remove it.
export const DEFAULT_MAX_CUMULATIVE_TOOL_CHARS = 120_000;
export const MIN_CUMULATIVE_TOOL_CHARS = 1_000;
export const HARD_MAX_CUMULATIVE_TOOL_CHARS = 1_000_000;
// Safety cap on any single tool result (tools cap themselves lower).
export const MAX_SINGLE_TOOL_OUTPUT_CHARS = 16_000;
// History rebuild caps (A10): per replayed tool output, and for all of them.
export const PRIOR_TOOL_OUTPUT_CAP = 2_000;
export const PRIOR_TOOL_TOTAL_CAP = 24_000;

export const TOOL_ID_RX = /^[A-Za-z0-9_-]{1,128}$/;
export const CLEAN_STOPS = new Set(["end_turn", "stop_sequence"]);

export type Block = Exclude<ClaudeMessage["content"], string>[number];

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function toBlocks(content: ClaudeMessage["content"]): Block[] {
  return typeof content === "string" ? [{ type: "text", text: content }] : content;
}

// Push, merging into the previous message when roles repeat (the API wants
// alternating roles, and tool_result blocks must directly follow tool_use).
export function pushMessage(messages: ClaudeMessage[], msg: ClaudeMessage): void {
  const last = messages[messages.length - 1];
  if (last && last.role === msg.role) {
    last.content = [...toBlocks(last.content), ...toBlocks(msg.content)];
  } else {
    messages.push(msg);
  }
}

export function capText(s: string, cap: number): string {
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
    const calls = m.role === "assistant" && Array.isArray(m.toolCalls) ? m.toolCalls.filter(isPlainObject) : [];

    if (calls.length === 0) {
      const images = m.role === "user" && Array.isArray(m.images) ? m.images : [];
      if (images.length > 0) pushMessage(messages, { role: "user", content: claudeUserContent(text.trim() ? text : "", images) });
      else if (text.trim()) pushMessage(messages, { role: m.role, content: text });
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

export function mergeMax(into: UsageInfo, u: UsageInfo | undefined): void {
  if (!u) return;
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    const v = u[k];
    if (typeof v === "number" && Number.isFinite(v)) into[k] = Math.max(into[k] ?? 0, v);
  }
}

export function addUsage(into: UsageInfo, u: UsageInfo): void {
  for (const k of ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    const v = u[k];
    if (typeof v === "number") into[k] = (into[k] ?? 0) + v;
  }
}


/** Input + output tokens (what the per-run cap is compared with). */
export function runTokens(u: UsageInfo): number {
  return (u.inputTokens ?? 0) + (u.outputTokens ?? 0);
}

export function resolveMaxRounds(requested: number | null | undefined): number {
  return Math.max(1, Math.min(requested ?? DEFAULT_MAX_TOOL_ROUNDS, HARD_MAX_TOOL_ROUNDS));
}

export function resolveToolCharCap(raw: number | undefined): number {
  return typeof raw === "number" && Number.isFinite(raw)
    ? Math.max(MIN_CUMULATIVE_TOOL_CHARS, Math.min(Math.floor(raw), HARD_MAX_CUMULATIVE_TOOL_CHARS))
    : DEFAULT_MAX_CUMULATIVE_TOOL_CHARS;
}

/** The run-wide token cap, or null when unlimited (unset, 0, negative, NaN). */
export function resolveRunTokenCap(raw: number | undefined): number | null {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
}

export interface PendingToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  // Set when the input arrived malformed / cut off: never run such a call.
  bad?: string;
  // Opaque provider data echoed back on the next request (Gemini thought signatures).
  providerData?: unknown;
}

export interface ToolRunState {
  toolChars: number;
  budgetExhausted: boolean;
}

export interface ToolRunContext {
  app: App;
  args: AgentCommonArgs;
  toolNames: string[];
  toolNameSet: Set<string>;
  maxToolChars: number;
  state: ToolRunState;
}

export interface ToolRoundResult {
  results: Array<{ id: string; name: string; output: string; isError: boolean }>;
  budgetHit: boolean;
  aborted: boolean;
}

/**
 * Execute one round of tool calls with every guard applied. Yields tool_call /
 * tool_result events and returns the outputs for the provider to feed back.
 * Mutates `ctx.state` (cumulative tool characters, budget flag).
 */
export async function* runToolCalls(
  ctx: ToolRunContext,
  calls: PendingToolCall[],
  round: number
): AsyncGenerator<AgentEvent, ToolRoundResult, unknown> {
  const { app, args, toolNames, toolNameSet, maxToolChars, state } = ctx;
  const signal = args.signal;
  const results: ToolRoundResult["results"] = [];
  let budgetHit = false;

  for (const tu of calls) {
    if (signal?.aborted) return { results, budgetHit, aborted: true };
    yield { type: "tool_call", id: tu.id, name: tu.name, input: tu.input };
    const started = Date.now();
    let output: string;
    let isError = true;
    let counted = true;
    if (tu.bad) {
      output = `ERROR: the input for ${tu.name} was cut off or malformed (${tu.bad}); the call was not run.`;
    } else if (!toolNameSet.has(tu.name)) {
      output = `ERROR: tool "${tu.name}" is not available to this skill`;
    } else if (state.budgetExhausted) {
      output = "ERROR: tool output budget exhausted; the call was not run.";
      counted = false;
    } else {
      try {
        output = await executeVaultTool(app, tu.name, tu.input, {
          allowWrites: args.allowWrites ?? false,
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
    if (signal?.aborted) return { results, budgetHit, aborted: true };
    output = capText(output, MAX_SINGLE_TOOL_OUTPUT_CHARS);
    if (counted) {
      const remaining = maxToolChars - state.toolChars;
      if (output.length > remaining) {
        output = `${output.slice(0, Math.max(0, remaining))}\n\n[truncated: tool output budget exhausted]`;
        state.budgetExhausted = true;
        budgetHit = true;
      }
      state.toolChars += output.length;
      if (state.toolChars >= maxToolChars && !state.budgetExhausted) {
        state.budgetExhausted = true;
        budgetHit = true;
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
    results.push({ id: tu.id, name: tu.name, output, isError });
  }
  return { results, budgetHit, aborted: false };
}

/** Text appended after the tool results once the tool output budget is spent. */
export const BUDGET_NUDGE =
  "The tool output budget for this task is used up. Do not call any more tools; answer now with the information you already have.";
