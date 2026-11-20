import type { App, TFile } from "obsidian";
import {
  buildVaultContext,
  estimateTokens,
  formatVaultContext,
  injectVaultContext,
  VaultContext,
} from "../context-builder";
import { refillWithScoutResults, scoutContext, ScoutResult } from "../context-scout";
import { resolveMentionsDetailed, MentionResult } from "../mention-resolver";
import { isAbortError } from "../providers/errors";
import type { GStackSettings } from "../settings";
import type { Skill } from "../skill-loader";

// System prompt for one chat turn, rebuilt from persisted session state on
// EVERY send (A2/A4): skill instructions, fresh note context within the real
// token budget (A3), and every @-mentioned note of the session (A5).
// AGENT NOTE: never cache the assembled prompt on the window; only Scout
// results are cached, keyed by session + skill + context staleness key.

export const FREE_CHAT_BASE =
  "You are a concise AI assistant embedded in Obsidian. Help the user think through their notes. When listing or formatting, use markdown.";

// The ASK protocol teaches the model two question shapes (plain text and
// JSON-with-options) so clarifying questions render as proper widgets.
export const ASK_PROTOCOL_PROMPT = `

<!-- OGSTACK ASK PROTOCOL — MANDATORY -->
This UI does NOT show plain prose questions as interactive controls. If you need an answer from the user, you MUST wrap the question in <ASK>...</ASK> tags. A question written as ordinary prose will be missed and the user will not see a reply box.

# Format

Two shapes are valid:

A) Plain text — renders as a single textarea:
   <ASK>What is the target launch date?</ASK>

B) JSON with options — renders as radio buttons (single-select) or checkboxes (multi-select), plus an auto-added "Other" row that reveals a textbox:
   <ASK>{"question": "What kind of business is this?", "type": "single", "options": ["SaaS", "Service-based", "Marketplace", "Content / media"]}</ASK>
   <ASK>{"question": "Which channels are you using today?", "type": "multi", "options": ["Email", "Paid ads", "SEO", "Cold outbound", "Referrals"]}</ASK>

# Wrong vs right

WRONG (the user never sees a control — they'll just see prose):
  How will you help ecommerce businesses overcome their pain points?

RIGHT (renders as a textarea):
  <ASK>How will you help ecommerce businesses overcome their pain points related to visibility and conversion rates?</ASK>

RIGHT (renders as buttons):
  <ASK>{"question": "What is the primary metric you want to improve?", "type": "single", "options": ["Revenue", "Conversion rate", "Traffic", "Retention"]}</ASK>

# Rules

- Every interrogative directed at the user must live inside <ASK>...</ASK>. No exceptions.
- Prefer the JSON form whenever 2–6 distinct answers cover the realistic space. Users click faster than they type.
- Use plain text only when the answer is genuinely freeform (numbers, dates, names, descriptions, long opinions).
- Ask at most 3 ASKs per turn. Batch related questions; don't interleave them with explanations.
- Don't restate the question outside the tag — the UI shows the inner text.
- Set "allowOther": false only when "Other" makes no sense (e.g. yes/no). "Other" is on by default.
- If you have enough context to proceed, don't ask anything — just answer.
`;

export const NO_NOTE_LINE = "(No active note open.)";
const FREE_CHAT_DEPTH = 2;
// Share of the note budget @-mentions may take when there is also an open note.
const MENTION_SHARE = 0.5;

export interface PromptInput {
  app: App;
  settings: GStackSettings;
  sessionId: string;
  skill: Skill | null;
  contextFile: TFile | null;
  liveText?: string;
  /** Editor selection in the open note; sent as a <selection> block (A61). */
  selection?: string;
  /** Also consider notes that link to the open note (A60). */
  includeBacklinks?: boolean;
  /** Also consider notes sharing a tag with the open note. */
  includeTags?: boolean;
  /** Also consider notes in the same folder as the open note. */
  includeFolderSiblings?: boolean;
  mentionedPaths: string[];
  /** Tokens the notes may use at most once the window, output and history minimum are accounted for. */
  windowRoom: number;
  signal?: AbortSignal;
  /** Run Scout for skill chats (default: settings.scoutEnabled). */
  useScout?: boolean;
}

export interface PromptResult {
  systemPrompt: string;
  /**
   * The context part of the system prompt on its own (note context, or the
   * no-note line, plus the mention block). Resumed CLI sessions send it as a
   * <context_update> when it changed (Claude keeps a session's first system prompt).
   */
  contextText: string;
  context: VaultContext | null;
  mentions: MentionResult | null;
  warnings: string[];
}

const scoutCache = new Map<string, { key: string; results: ScoutResult[] }>();

export function clearScoutCache(): void {
  scoutCache.clear();
}

// [[path]] text for the resolver. Paths that would break wiki-link syntax are skipped.
export function mentionText(paths: string[]): string {
  return paths
    .filter((p) => p && !/[\][|#]/.test(p))
    .map((p) => `[[${p}]]`)
    .join(" ");
}

export function basePromptFor(skill: Skill | null): string {
  const own = skill?.systemPrompt?.trim() ? skill.systemPrompt : "";
  return own || FREE_CHAT_BASE;
}

export function noteBudgetFor(skill: Skill | null, settings: GStackSettings, windowRoom: number): number {
  const wanted = skill?.maxTokens ?? settings.maxTokens;
  return Math.max(0, Math.floor(Math.min(wanted, windowRoom)));
}

export async function buildTurnPrompt(input: PromptInput): Promise<PromptResult> {
  const { app, settings, skill, contextFile, signal } = input;
  const warnings: string[] = [];
  const base = basePromptFor(skill);
  const noteBudget = noteBudgetFor(skill, settings, input.windowRoom);

  // 1. Mentioned notes: re-read fresh every turn, newest first, within budget.
  let mentions: MentionResult | null = null;
  const mText = mentionText(input.mentionedPaths);
  if (mText) {
    const share = contextFile ? Math.floor(noteBudget * MENTION_SHARE) : noteBudget;
    mentions = await resolveMentionsDetailed(mText, app, {
      excludeFolders: settings.excludeFolders,
      excludeFrontmatterKey: settings.excludeFrontmatterKey,
      sourcePath: contextFile?.path ?? "",
      tokenBudget: share,
    });
    throwIfAborted(signal);
  }
  const mentionTokens = mentions?.block ? estimateTokens(mentions.block) : 0;

  // 2. Note context for the session's note, real budget, mentions reserved.
  let context: VaultContext | null = null;
  let vaultStr = "";
  if (contextFile) {
    try {
      context = await buildVaultContext(
        app,
        contextFile,
        settings,
        skill ? skill.maxDepth : FREE_CHAT_DEPTH,
        noteBudget,
        {
          reservedTokens: mentionTokens,
          liveText: input.liveText,
          selection: input.selection,
          includeBacklinks: input.includeBacklinks,
          includeTags: input.includeTags,
          includeFolderSiblings: input.includeFolderSiblings,
          signal,
        }
      );
      if (context && skill && (input.useScout ?? settings.scoutEnabled) && context.candidates.length > 0) {
        context = await applyScout(input, context, warnings);
      }
      if (context) vaultStr = formatVaultContext(context);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;
      warnings.push(`Couldn't read the note context: ${(err as Error)?.message ?? "unknown error"}. Answering without it.`);
    }
  }

  let systemPrompt: string;
  if (skill) {
    systemPrompt = injectVaultContext(base, vaultStr) + ASK_PROTOCOL_PROMPT;
  } else {
    systemPrompt = base + ASK_PROTOCOL_PROMPT + "\n\n" + (vaultStr || (contextFile ? "" : NO_NOTE_LINE));
  }
  if (mentions?.block) systemPrompt += `\n\n${mentions.block}`;
  systemPrompt = systemPrompt.trimEnd();
  if (!systemPrompt.trim()) systemPrompt = FREE_CHAT_BASE; // never send an empty prompt
  const contextText = [vaultStr || (contextFile ? "" : NO_NOTE_LINE), mentions?.block ?? ""]
    .filter((s) => s.trim())
    .join("\n\n");

  return { systemPrompt, contextText, context, mentions, warnings };
}

async function applyScout(input: PromptInput, ctx: VaultContext, warnings: string[]): Promise<VaultContext> {
  const { app, settings, signal } = input;
  const cacheKey = `${input.skill?.name ?? ""}|${ctx.staleKey ?? ""}`;
  const cached = scoutCache.get(input.sessionId);
  let results: ScoutResult[] | null = cached && cached.key === cacheKey ? cached.results : null;
  if (!results) {
    results = await scoutContext(ctx.candidates, ctx, app, settings, {
      signal,
      onFailure: (reason) => warnings.push(`Context ranking (Scout) failed: ${reason}`),
    });
    throwIfAborted(signal);
    if (results && results.length > 0) scoutCache.set(input.sessionId, { key: cacheKey, results });
  }
  if (!results || results.length === 0) return ctx;
  return refillWithScoutResults(ctx, results, app, 0.5, { signal });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const e = new Error("aborted");
    e.name = "AbortError";
    throw e;
  }
}
