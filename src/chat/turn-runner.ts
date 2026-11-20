import { App, MarkdownView, TFile } from "obsidian";
import type { ChatMessage, ChatSession, ChatStore, CliSessionState, MessageStatus, ToolCall } from "../chat-store";
import { estimateTokens } from "../context-builder";
import { isAgentCapableProvider } from "../credentials";
import { runAgent, supportsNativeTools } from "../agent/run-agent";
import { resolveSkillRuntime, SkillRuntime } from "../agent/runtime";
import { getProviderFor, LLMImage, StopInfo, UsageInfo } from "../providers/provider-interface";
import type { CliBilling, CliKind, CliPurpose, CliSessionRequest } from "../providers/cli/types";
import { describeProviderError, isAbortError } from "../providers/errors";
import type { GStackSettings } from "../settings";
import type { Skill } from "../skill-loader";
import { attachmentCount, imageProblemFor, loadMessageImages, supportsImages, withoutAttachments } from "./attachments";
import {
  fitHistoryToBudget,
  historyTokens,
  ImagesFor,
  modelWindowFor,
  outputReserveFor,
  replayMessages,
  toAgentInput,
  toLLMMessages,
  WINDOW_SAFETY_TOKENS,
  EARLIER_OMITTED_MARKER,
} from "./history";
import { ASK_PROTOCOL_PROMPT, basePromptFor, buildTurnPrompt } from "./prompt-builder";
import { appendAssistantMessage, contextFileFor, contextPathFor } from "./session-ops";
import type { TurnJob } from "./turn-registry";
import type { WriteConfirmInfo } from "../tools/vault-tools";
import { addUsage, buildContextReport, ContextReport, rememberContextReport, rememberRunInfo } from "./context-report";
import { rememberMessageActivity, rememberToolMeta } from "./tool-details";
import {
  billingNotice,
  cliKindOf,
  CliSessionPlan,
  isResumableCli,
  isTrackedBilling,
  nextCliSession,
  planCliSession,
  withContextUpdate,
} from "./cli-session";

// One chat turn, start to finish, independent of any window (A9/A17): resolve
// the skill/agent mode from the session (A2/A26), rebuild the prompt (A3-A5),
// budget history to the model window (A15), stream with the turn's own signal
// and output cap (A9/A30), classify how it ended (A6/A13/A30) and persist the
// assistant message with its status (A14). Never throws for provider errors.
// AGENT SEE: docs/architecture/data-flow.md (chat turn lifecycle).

export type ActivityState = "idle" | "streaming" | "done" | "error";

export interface TurnDeps {
  app: App;
  settings: GStackSettings;
  store: ChatStore;
  getSkills: () => Map<string, Skill>;
  setActivity?: (state: ActivityState, label?: string) => void;
  /** Asked before every agent write (diff preview, A50). Missing = no extra confirmation. */
  confirmWrite?: (info: WriteConfirmInfo, signal: AbortSignal) => Promise<boolean>;
  /** Persist `settings` after a turn changed it (CLI billing memory); the plugin's settings writer. */
  saveSettings?: () => void;
}

export interface TurnRequest {
  sessionId: string;
  /** What the agent sees as the latest user turn; defaults to the stored one. */
  kickoff?: string;
  /** Also send notes that link to the open note (A60). */
  includeBacklinks?: boolean;
  /** Also send notes sharing a tag with the open note. */
  includeTags?: boolean;
  /** Also send notes from the open note's folder. */
  includeFolderSiblings?: boolean;
}

export type TurnStatus = "ok" | "partial" | "error" | "stopped";

export interface TurnOutcome {
  status: TurnStatus;
  text: string;
  errorText?: string;
  warnings: string[];
  /** True when an assistant message was written to the session. */
  persisted: boolean;
  usage?: UsageInfo | null;
  context?: ContextReport;
  rounds?: number;
  /** The provider and model that actually ran (skill overrides applied). */
  provider?: string;
  model?: string;
  /** Agent runs: input + output tokens across the run (done.totalTokens). */
  totalTokens?: number;
  /** The run stopped at the per-run token cap. */
  capHit?: boolean;
}

export type TurnMode = "chat" | "agent-loop" | "cli-agent" | "agent-fallback";

export const AGENT_NO_TEXT = "_(The agent used tools but wrote no reply.)_";
export const UNLOAD_NOTE = "Interrupted: Obsidian closed or the plugin was reloaded before the reply finished.";
const MAX_TOKENS_NOTE =
  "The reply hit the output-token limit and was cut off. Raise “Max output tokens” in Settings → ogstack or ask for a shorter answer.";

export function resolveTurnMode(
  session: ChatSession,
  skills: Map<string, Skill>,
  provider: string
): { skill: Skill | null; mode: TurnMode; warnings: string[] } {
  const warnings: string[] = [];
  const agentName = session.agentSkillName;
  const name = agentName ?? session.skillName;
  const skill = name ? skills.get(name) ?? null : null;
  if (name && !skill) {
    warnings.push(`The skill /${name} is no longer installed, so this turn is answered as plain chat.`);
  }
  if (agentName && skill && skill.agent) {
    // Native tool-calling adapters (Claude, OpenAI, Gemini, Grok, Ollama) run ogstack's own loop.
    if (supportsNativeTools(provider)) return { skill, mode: "agent-loop", warnings };
    // The Claude / Gemini CLIs run their own agent path (plain stream here).
    if (isAgentCapableProvider(provider)) return { skill, mode: "cli-agent", warnings };
    warnings.push(
      `/${skill.name} is an agent skill, but the ${provider} provider can't run its tools. This turn is answered as plain chat; switch to Claude, OpenAI, Gemini, Grok, Ollama, the Claude CLI or the Gemini CLI for tool use.`
    );
    return { skill, mode: "agent-fallback", warnings };
  }
  return { skill, mode: "chat", warnings };
}

/** The skill a stored session runs with, if it is still installed. */
export function sessionSkill(session: ChatSession, skills: Map<string, Skill>): Skill | null {
  const name = session.agentSkillName ?? session.skillName;
  return name ? skills.get(name) ?? null : null;
}

/**
 * Provider, model, key and caps for a turn: the skill's frontmatter overrides
 * (provider / model / max_output_tokens) applied over the settings (A26).
 * Throws a plain-English error for a provider id ogstack does not know.
 */
export function turnRuntime(settings: GStackSettings, skill: Skill | null): SkillRuntime {
  return resolveSkillRuntime(settings, skill ?? {});
}

// The agent's kickoff for a stored "/skill rest…" user turn.
export function kickoffFor(skill: Skill | null, userMessage: string): string {
  if (!skill) return userMessage;
  const t = userMessage.trim();
  const cmd = `/${skill.name}`;
  if (t === cmd || t.startsWith(cmd + " ") || t.startsWith(cmd + "\n")) {
    const rest = t.slice(cmd.length).trim();
    return `Run skill: ${cmd}` + (rest ? `\n\n${rest}` : "");
  }
  return userMessage;
}

export function vaultBasePath(app: App): string | undefined {
  const adapter = app.vault.adapter as { getBasePath?: () => string; basePath?: string };
  if (typeof adapter.getBasePath === "function") return adapter.getBasePath();
  if (typeof adapter.basePath === "string") return adapter.basePath;
  return undefined;
}

/**
 * Unsaved editor text and the current selection of `file`, when it is the
 * note open in the active editor (A61). Otherwise both are undefined and the
 * saved file is used.
 */
export function liveEditorState(app: App, file: TFile | null): { text?: string; selection?: string } {
  if (!file) return {};
  try {
    const view = app.workspace.getActiveViewOfType(MarkdownView);
    if (view && view.file?.path === file.path && typeof view.editor?.getValue === "function") {
      const ed = view.editor as { getValue(): string; getSelection?: () => string };
      const sel = typeof ed.getSelection === "function" ? ed.getSelection() : "";
      return { text: ed.getValue(), selection: sel && sel.trim() ? sel : undefined };
    }
  } catch {
    /* no editor */
  }
  return {};
}

interface StreamResult {
  kind: "ok" | "partial" | "failed" | "stopped";
  text: string;
  errorText?: string;
  toolCalls?: ToolCall[];
  rounds?: number;
  totalTokens?: number;
  capHit?: boolean;
}

// How a plain stream ended, from the text and the provider's onStop report.
export function classifyStream(text: string, stop: StopInfo | null): StreamResult {
  const has = text.trim().length > 0;
  switch (stop?.reason) {
    case "max_tokens":
      return { kind: has ? "partial" : "failed", text, errorText: MAX_TOKENS_NOTE };
    case "error": {
      const detail = stop.message ? `: ${stop.message}` : ".";
      return { kind: has ? "partial" : "failed", text, errorText: `The provider stopped with an error${detail}` };
    }
    case "unknown":
      return has
        ? { kind: "partial", text, errorText: "The connection ended before the reply finished; it may be incomplete." }
        : { kind: "failed", text, errorText: "The provider ended the reply without sending anything." };
    case "aborted":
      return { kind: "stopped", text };
    default:
      return has ? { kind: "ok", text } : { kind: "failed", text, errorText: "The model returned an empty reply." };
  }
}

export async function executeTurn(deps: TurnDeps, job: TurnJob, req: TurnRequest): Promise<TurnOutcome> {
  const label = job.snapshot.label;
  const started = Date.now();
  deps.setActivity?.("streaming", label);
  let outcome: TurnOutcome;
  try {
    outcome = await runTurn(deps, job, req);
    rememberRunInfo(req.sessionId, {
      provider: outcome.provider ?? deps.settings.provider,
      model: outcome.model || "default",
      usage: job.snapshot.usage ?? null,
      rounds: outcome.rounds,
      durationMs: Date.now() - started,
      totalTokens: outcome.totalTokens,
      runCap: outcome.totalTokens !== undefined ? deps.settings.agentMaxRunTokens : undefined,
      capHit: outcome.capHit,
      ...(job.snapshot.runInfo ? { cli: { ...job.snapshot.runInfo } } : {}),
    });
  } catch (err) {
    // Preparation failed (or the session vanished). Nothing assistant-side is saved.
    const stopped = job.signal.aborted || isAbortError(err);
    outcome = {
      status: stopped ? "stopped" : "error",
      text: "",
      errorText: stopped ? undefined : describeProviderError(err),
      warnings: [...job.snapshot.warnings],
      persisted: false,
    };
  }
  deps.setActivity?.(
    outcome.status === "error" ? "error" : outcome.status === "stopped" ? "idle" : "done",
    label
  );
  return outcome;
}

async function runTurn(deps: TurnDeps, job: TurnJob, req: TurnRequest): Promise<TurnOutcome> {
  const { app, settings, store } = deps;
  const signal = job.signal;
  const session = store.getSession(req.sessionId);
  if (!session) throw new Error("This chat no longer exists.");

  const runtime = turnRuntime(settings, sessionSkill(session, deps.getSkills()));
  const { skill, mode, warnings } = resolveTurnMode(session, deps.getSkills(), runtime.provider);
  warnings.forEach((w) => job.warn(w));

  const activePath = app.workspace.getActiveFile()?.path ?? null;
  const contextFile = contextFileFor(app, session, activePath);
  const wantedPath = contextPathFor(session, activePath);
  if (wantedPath && !contextFile) {
    job.warn(`The note this chat is about (${wantedPath}) was not found, so it is answered without that note.`);
  }

  // Image attachments: a provider that can't take the new message's images
  // fails the turn here, before any network call (the Scout included). Earlier
  // images are simply not sent to such a provider.
  let history = replayMessages(session);
  const latest = history[history.length - 1];
  if (latest?.role === "user" && latest.attachments && latest.attachments.length > 0) {
    const problem = imageProblemFor(runtime.provider, latest.attachments);
    if (problem) throw new Error(problem);
  }
  const imagesOk = supportsImages(runtime.provider);
  if (!imagesOk && attachmentCount(history) > 0) {
    job.warn(`Images from earlier messages aren't sent to ${runtime.provider}; only the text is.`);
    history = withoutAttachments(history);
  }

  // Window budget: output reserve, base prompt and the newest turns come first.
  const window = modelWindowFor(runtime.provider, runtime.model);
  const outReserve = outputReserveFor(window, runtime.maxOutputTokens);
  const baseTokens = estimateTokens(basePromptFor(skill) + ASK_PROTOCOL_PROMPT);
  const windowRoom = window - outReserve - baseTokens - historyTokens(history.slice(-2)) - WINDOW_SAFETY_TOKENS;

  const live = liveEditorState(app, contextFile);
  const prompt = await buildTurnPrompt({
    app,
    settings,
    sessionId: session.id,
    skill,
    contextFile,
    liveText: live.text,
    selection: live.selection,
    includeBacklinks: !!req.includeBacklinks,
    includeTags: !!req.includeTags,
    includeFolderSiblings: !!req.includeFolderSiblings,
    mentionedPaths: session.mentionedPaths ?? [],
    windowRoom,
    signal,
  });
  prompt.warnings.forEach((w) => job.warn(w));
  const report = buildContextReport(prompt.context, prompt.mentions, {
    preview: false,
    liveText: live.text !== undefined,
    backlinks: !!req.includeBacklinks,
  });
  rememberContextReport(session.id, report);
  job.update({ context: report });
  if (prompt.mentions && prompt.mentions.skipped.length > 0) {
    job.warn(`Some mentioned notes didn't fit the token budget: ${prompt.mentions.skipped.join(", ")}`);
  }

  // Claude CLI (A7): continue the chat's own CLI session when it still holds
  // exactly the replayed history; otherwise start a new one with a full replay.
  const plan =
    mode !== "agent-loop" && isResumableCli(runtime.provider)
      ? planCliSession(session.cliSession, runtime.provider, history, prompt.contextText, promptKeyFor(skill, mode))
      : null;
  let messages: ChatMessage[];
  const historyBudget = window - outReserve - estimateTokens(prompt.systemPrompt) - WINDOW_SAFETY_TOKENS;
  const fit = fitHistoryToBudget(history, historyBudget);
  if (plan?.request.resume) {
    // The CLI session already holds the earlier turns: the provider sends only
    // the last (new) message on stdin. The full budgeted history still travels
    // in the request so the provider can replay it into a fresh session when
    // the CLI has lost this one. Changed note context rides in the user
    // message, because Claude keeps a session's first system prompt (A7, A17).
    const content = plan.contextChanged ? withContextUpdate(plan.user.content, prompt.contextText) : plan.user.content;
    messages = [...fit.messages.slice(0, -1), { ...plan.user, content }];
  } else {
    if (fit.dropped > 0) {
      job.warn(`${EARLIER_OMITTED_MARKER(fit.dropped)} Use Compact to summarize them.`);
    }
    messages = fit.messages;
  }
  // Read the kept turns' images back from the vault (local files, no network).
  const loaded = imagesOk ? await loadMessageImages(app.vault, messages, (w) => job.warn(w)) : new Map<ChatMessage, LLMImage[]>();
  const imagesFor: ImagesFor = (m) => loaded.get(m);
  // Stopped before anything was sent: the CLI never saw this message, so a
  // stored session still matches the history and is kept.
  if (signal.aborted) return finish(deps, job, req.sessionId, { kind: "stopped", text: "" });
  const cli: CliTurn = { plan, hadSession: !!session.cliSession };

  job.update({ phase: "streaming", agent: mode === "agent-loop" });
  // A1: an agent skill on a CLI is the only chat turn that may get CLI write tools.
  const purpose: CliPurpose = mode === "cli-agent" ? "agent" : "chat";
  const result =
    mode === "agent-loop"
      ? await streamAgent(deps, job, runtime, skill as Skill, prompt.systemPrompt, messages, req.kickoff, imagesFor)
      : await streamChat(deps, job, runtime, skill, prompt.systemPrompt, messages, purpose, plan?.request, imagesFor);
  const cliKind = cliKindOf(runtime.provider);
  if (cliKind) noteCliRun(deps, job, cliKind);
  const outcome = await finish(deps, job, req.sessionId, result, cli);
  return { ...outcome, provider: runtime.provider, model: runtime.model || "default" };
}

interface CliTurn {
  plan: CliSessionPlan | null;
  /** The chat had a stored CLI session before this turn. */
  hadSession: boolean;
}

// What a CLI session was started with besides the history: the skill's own
// prompt and the turn mode. Running another skill in the chat starts a new one.
function promptKeyFor(skill: Skill | null, mode: TurnMode): string {
  return `${mode}\u0000${basePromptFor(skill)}`;
}

/**
 * After a CLI turn: remember how it was billed and which model it ran, through
 * the plugin's settings writer (one save when either changed).
 */
function noteCliRun(deps: TurnDeps, job: TurnJob, kind: CliKind): void {
  const billingChanged = noteBilling(deps, job, kind);
  const modelChanged = noteModel(deps, job, kind);
  if (!billingChanged && !modelChanged) return;
  try {
    deps.saveSettings?.();
  } catch {
    /* saving settings must never fail the turn */
  }
}

/**
 * Billing memory (A2): when the CLI reports how this run was paid for and it
 * differs from the last run on that CLI, say so in the chat and remember the
 * new value. The first value ever seen is stored silently unless it is an API key.
 * Returns true when the stored value changed (the caller saves).
 */
function noteBilling(deps: TurnDeps, job: TurnJob, kind: CliKind): boolean {
  const billing = job.snapshot.runInfo?.billing;
  if (!isTrackedBilling(billing)) return false;
  const settings = deps.settings;
  const previous = settings.cliLastBilling?.[kind];
  if (previous === billing) return false;
  const notice = billingNotice(previous, billing);
  const remembered: Partial<Record<CliKind, CliBilling>> = { ...(settings.cliLastBilling ?? {}) };
  remembered[kind] = billing;
  settings.cliLastBilling = remembered;
  if (notice) job.warn(notice);
  return true;
}

// Same shape the settings loader keeps (anything else is dropped on load).
const CLI_MODEL_NAME_RX = /^[a-zA-Z0-9._:/-]{1,80}$/;

/**
 * Model memory: the model the CLI last reported (settings.cliLastModel, offered
 * first in model suggestions). Stored when it is a usable name that differs
 * from the remembered one. Returns true when the stored value changed.
 */
function noteModel(deps: TurnDeps, job: TurnJob, kind: CliKind): boolean {
  const model = job.snapshot.runInfo?.model?.trim();
  if (!model || !CLI_MODEL_NAME_RX.test(model)) return false;
  const settings = deps.settings;
  if (settings.cliLastModel?.[kind] === model) return false;
  // A fresh object: never mutate the shared default.
  settings.cliLastModel = { ...(settings.cliLastModel ?? {}), [kind]: model };
  return true;
}

async function streamChat(
  deps: TurnDeps,
  job: TurnJob,
  runtime: SkillRuntime,
  skill: Skill | null,
  systemPrompt: string,
  messages: ReturnType<typeof replayMessages>,
  purpose: CliPurpose,
  cliSession?: CliSessionRequest,
  imagesFor?: ImagesFor
): Promise<StreamResult> {
  const { app, settings } = deps;
  const signal = job.signal;
  let text = "";
  let stop: StopInfo | null = null;
  try {
    // A skill that switches provider or model passes it in the override (A26).
    const override = runtime.overridden ? { provider: runtime.provider, model: skill?.model, purpose } : { purpose };
    const provider = getProviderFor(settings, override, vaultBasePath(app), app.vault.configDir);
    const stream = provider.stream({
      systemPrompt,
      messages: toLLMMessages(messages, imagesFor),
      signal,
      maxOutputTokens: runtime.maxOutputTokens,
      onStop: (info) => {
        stop = info;
      },
      onUsage: (u) => {
        job.update({ usage: { ...u } });
      },
      ...(cliSession ? { cliSession } : {}),
      onRunInfo: (info) => job.addRunInfo(info),
      onActivity: (a) => job.addActivity(a),
    });
    for await (const token of stream) {
      if (signal.aborted) break;
      text += token;
      job.update({ text });
    }
  } catch (err) {
    if (signal.aborted) return { kind: "stopped", text };
    if (isAbortError(err)) return { kind: text.trim() ? "partial" : "failed", text, errorText: "The request was cancelled before it finished." };
    return { kind: text.trim() ? "partial" : "failed", text, errorText: describeProviderError(err) };
  }
  if (signal.aborted) return { kind: "stopped", text };
  return classifyStream(text, stop);
}

async function streamAgent(
  deps: TurnDeps,
  job: TurnJob,
  runtime: SkillRuntime,
  skill: Skill,
  systemPrompt: string,
  messages: ReturnType<typeof replayMessages>,
  kickoff: string | undefined,
  imagesFor?: ImagesFor
): Promise<StreamResult> {
  const { app, settings } = deps;
  const signal = job.signal;
  const { prior, userMessage, userImages } = toAgentInput(messages, imagesFor);
  const calls: Array<ToolCall & { done: boolean; round?: number; durationMs?: number }> = [];
  let text = "";
  let done = false;
  let rounds: number | undefined;
  let usage: UsageInfo | null = null;
  let maxTokens = false;
  let capHit = false;
  let totalTokens: number | undefined;
  let errorText: string | undefined;
  try {
    const events = runAgent({
      app,
      provider: runtime.provider,
      apiKey: runtime.apiKey,
      ollamaHost: runtime.ollamaHost,
      model: runtime.model,
      systemPrompt,
      userMessage: kickoff ?? kickoffFor(skill, userMessage),
      ...(userImages ? { userImages } : {}),
      priorMessages: prior,
      allowedTools: skill.allowedTools,
      signal,
      allowWrites: settings.allowAgentWrites,
      maxRounds: skill.maxRounds,
      excludeFolders: settings.excludeFolders,
      excludeFrontmatterKey: settings.excludeFrontmatterKey,
      allowedWriteFolders: settings.allowedWriteFolders,
      maxOutputTokens: runtime.maxOutputTokens,
      maxRunTokens: runtime.maxRunTokens,
      confirmWrite: deps.confirmWrite ? (info) => deps.confirmWrite!(info, signal) : undefined,
    });
    for await (const evt of events) {
      if (signal.aborted) break;
      if (evt.type === "text_delta") {
        text += evt.text;
        job.update({ text });
      } else if (evt.type === "tool_call") {
        calls.push({ id: evt.id, name: evt.name, input: evt.input, output: "", isError: false, done: false });
        job.update({ toolCalls: [...calls] });
      } else if (evt.type === "tool_result") {
        const c = calls.find((x) => x.id === evt.id && !x.done);
        if (c) {
          c.output = evt.output;
          c.isError = evt.isError;
          c.done = true;
          c.round = evt.round;
          c.durationMs = evt.durationMs;
          rememberToolMeta(c.id, { round: evt.round, durationMs: evt.durationMs });
          job.update({ toolCalls: [...calls] });
        }
      } else if (evt.type === "warning") {
        if (evt.code === "max_tokens") maxTokens = true;
        job.warn(evt.message);
      } else if (evt.type === "error") {
        errorText = evt.message;
        if (evt.code === "run_cap") {
          // Over the per-run token cap: keep what was spent so far visible.
          capHit = true;
          if (evt.usage) {
            usage = addUsage(usage, evt.usage) ?? usage;
            job.update({ usage: usage ? { ...usage } : null });
            const spent = (evt.usage.inputTokens ?? 0) + (evt.usage.outputTokens ?? 0);
            if (spent > 0) totalTokens = spent;
          }
        } else if (evt.code === "unsupported_provider") {
          errorText = `${runtime.provider} can't run agent tools in ogstack. Use a plain chat, or switch to Claude, OpenAI, Gemini, Grok or Ollama.`;
        }
      } else if (evt.type === "usage") {
        usage = addUsage(usage, evt.usage);
        job.update({ usage });
      } else if (evt.type === "done") {
        done = true;
        rounds = evt.rounds;
        if (evt.totalTokens !== undefined) totalTokens = evt.totalTokens;
        if (evt.usage && Object.keys(evt.usage).length > 0) job.update({ usage: { ...evt.usage } });
      }
    }
  } catch (err) {
    if (!signal.aborted) errorText = describeProviderError(err);
  }
  const toolCalls: ToolCall[] = calls.map(({ done: _d, round: _r, durationMs: _ms, ...c }) => c);
  const content = text.trim() ? text : toolCalls.length > 0 ? AGENT_NO_TEXT : "";
  const has = !!content;
  if (signal.aborted) return { kind: "stopped", text: content, toolCalls, totalTokens };
  if (errorText) return { kind: has ? "partial" : "failed", text: content, errorText, toolCalls, totalTokens, capHit };
  if (!done) {
    return {
      kind: has ? "partial" : "failed",
      text: content,
      errorText: "The agent stopped before finishing; the reply may be incomplete.",
      toolCalls,
      totalTokens,
    };
  }
  if (maxTokens) return { kind: has ? "partial" : "failed", text: content, errorText: MAX_TOKENS_NOTE, toolCalls, totalTokens };
  if (!has) return { kind: "failed", text: "", errorText: "The model returned an empty reply." };
  return { kind: "ok", text: content, toolCalls, rounds, totalTokens };
}

async function finish(deps: TurnDeps, job: TurnJob, sessionId: string, r: StreamResult, cli?: CliTurn): Promise<TurnOutcome> {
  const warnings = [...job.snapshot.warnings];
  let status: TurnStatus;
  let stored: { content: string; status: MessageStatus; errorText?: string } | null;
  if (r.kind === "stopped") {
    status = "stopped";
    const errorText = job.stopReason === "unload" ? UNLOAD_NOTE : undefined;
    stored = r.text.trim() ? { content: r.text, status: "stopped", errorText } : null;
  } else if (r.kind === "failed") {
    status = "error";
    stored = { content: "", status: "error", errorText: r.errorText };
  } else if (r.kind === "partial") {
    status = "partial";
    stored = { content: r.text, status: "partial", errorText: r.errorText };
  } else {
    status = "ok";
    stored = { content: r.text, status: "ok" };
  }

  // CLI session to keep (A7): after an ok / partial reply the CLI session holds
  // this turn too. An error, a stop or another provider clears a stored one.
  // undefined = nothing stored and nothing to store.
  let cliNext: CliSessionState | null | undefined;
  if (cli?.plan && (r.kind === "ok" || r.kind === "partial")) {
    cliNext = nextCliSession(cli.plan, r.text, job.snapshot.runInfo?.sessionId);
  } else if (cli?.hadSession) {
    cliNext = null;
  }

  let persisted = false;
  let errorText = r.errorText;
  if (stored) {
    try {
      // Activity rows are keyed by the message time, set before the write so the
      // first render of the saved reply already finds them.
      const timestamp = Date.now();
      rememberMessageActivity(sessionId, timestamp, job.snapshot.activity);
      await appendAssistantMessage(deps.store, sessionId, {
        ...stored,
        toolCalls: r.toolCalls,
        timestamp,
        ...(cliNext !== undefined ? { cliSession: cliNext } : {}),
      });
      persisted = true;
    } catch (err) {
      errorText = `Couldn't save the reply: ${(err as Error)?.message ?? "unknown error"}`;
      status = "error";
    }
  } else if (cliNext === null) {
    try {
      await deps.store.setCliSession(sessionId, undefined);
    } catch {
      /* a stale session is still caught by the history hash next turn */
    }
  }
  return {
    status,
    text: r.text,
    errorText,
    warnings,
    persisted,
    usage: job.snapshot.usage ?? null,
    context: job.snapshot.context,
    rounds: r.rounds,
    totalTokens: r.totalTokens,
    capHit: r.capHit,
  };
}

/**
 * Dry run of the context the next message in `session` would send, without
 * calling a model (no Scout): powers the Context chip's preview and Refresh
 * (A31). `session` may be a draft's stand-in with no messages.
 */
export async function previewTurnContext(
  deps: Pick<TurnDeps, "app" | "settings" | "getSkills">,
  session: ChatSession,
  opts: { includeBacklinks?: boolean; includeTags?: boolean; includeFolderSiblings?: boolean; signal?: AbortSignal } = {}
): Promise<ContextReport> {
  const { app, settings } = deps;
  const runtime = turnRuntime(settings, sessionSkill(session, deps.getSkills()));
  const { skill } = resolveTurnMode(session, deps.getSkills(), runtime.provider);
  const activePath = app.workspace.getActiveFile()?.path ?? null;
  const contextFile = contextFileFor(app, session, activePath);
  const history = replayMessages(session);
  const window = modelWindowFor(runtime.provider, runtime.model);
  const outReserve = outputReserveFor(window, runtime.maxOutputTokens);
  const baseTokens = estimateTokens(basePromptFor(skill) + ASK_PROTOCOL_PROMPT);
  const windowRoom = window - outReserve - baseTokens - historyTokens(history.slice(-2)) - WINDOW_SAFETY_TOKENS;
  const live = liveEditorState(app, contextFile);
  const prompt = await buildTurnPrompt({
    app,
    settings,
    sessionId: session.id,
    skill,
    contextFile,
    liveText: live.text,
    selection: live.selection,
    includeBacklinks: !!opts.includeBacklinks,
    includeTags: !!opts.includeTags,
    includeFolderSiblings: !!opts.includeFolderSiblings,
    mentionedPaths: session.mentionedPaths ?? [],
    windowRoom,
    signal: opts.signal,
    useScout: false,
  });
  return buildContextReport(prompt.context, prompt.mentions, {
    preview: true,
    liveText: live.text !== undefined,
    backlinks: !!opts.includeBacklinks,
  });
}
