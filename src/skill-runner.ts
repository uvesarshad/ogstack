import { App, Editor, MarkdownView, Notice } from "obsidian";
import { BuildContextOptions, buildVaultContext, formatVaultContext, injectVaultContext } from "./context-builder";
import { refillWithScoutResults, scoutContext } from "./context-scout";
import { resolveSkillRuntime, SkillRuntime } from "./agent/runtime";
import { hasCredentials } from "./credentials";
import { FloatingInput, ProgressReporter } from "./floating-input";
import { routeOutput } from "./output-router";
import { getProviderFor, StopInfo } from "./providers/provider-interface";
import type { GStackSettings } from "./settings";
import { Skill } from "./skill-loader";
import { CloudDisclosurePlugin, ensureCloudDisclosure } from "./welcome-modal";

// Per-note mutex — prevents concurrent inline writes to the same note
const inlineMutex = new Map<string, boolean>();

// One Scout-failure notice per plugin session (audit A20).
let scoutFailureNotified = false;

export function resetScoutFailureNotice(): void {
  scoutFailureNotified = false;
}

export interface RunSkillOptions {
  // The plugin, so the cloud disclosure can be remembered (A32) and activity shown (A86).
  plugin?: CloudDisclosurePlugin & { setActivity?: (s: "idle" | "streaming" | "done" | "error") => void };
  // External cancel signal. runSkill also owns an internal controller (see stop()).
  signal?: AbortSignal;
}

// ── Error text (audit A87) ────────────────────────────────────────

const MAX_DETAIL = 160;

// Pull a short human sentence out of a provider error body. Never returns raw JSON.
export function extractErrorDetail(body: unknown): string {
  if (typeof body !== "string" || !body.trim()) return "";
  const text = body.trim();
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const j = JSON.parse(text) as unknown;
      const pick = (o: unknown): string => {
        if (typeof o === "string") return o;
        if (o && typeof o === "object") {
          const r = o as Record<string, unknown>;
          if (typeof r.message === "string") return r.message;
          if (r.error !== undefined) return pick(r.error);
          if (typeof r.detail === "string") return r.detail;
        }
        return "";
      };
      const found = pick(Array.isArray(j) ? j[0] : j);
      return found ? clip(found) : "";
    } catch {
      return ""; // looks like JSON but is not parseable: do not dump it
    }
  }
  return clip(text.split("\n")[0]);
}

function clip(s: string): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > MAX_DETAIL ? `${one.slice(0, MAX_DETAIL - 1)}…` : one;
}

// The single place that turns a thrown provider/stream error into one plain sentence.
// `timedOut` is true only when our own timeout fired, so a plain AbortError is never
// reported as a timeout.
export function describeProviderError(
  err: unknown,
  settings: Pick<GStackSettings, "provider" | "ollamaHost">,
  opts: { timedOut?: boolean } = {}
): string {
  const e = (err ?? {}) as { status?: number; body?: unknown; message?: unknown; name?: string };
  const provider = settings.provider;

  if (opts.timedOut || e.name === "TimeoutError") {
    return "the provider took too long to respond — try again, or lower the token budget";
  }
  if (e.name === "AbortError") return "the request was cancelled";

  const status = typeof e.status === "number" ? e.status : undefined;
  const detail = extractErrorDetail(e.body) || extractErrorDetail(e.message);

  if (status === 401 || status === 403) {
    return `the API key for ${provider} was rejected — check it in Settings → ogstack`;
  }
  if (status === 429) return "the provider is rate limiting requests — wait a moment and try again";
  if (status !== undefined && status >= 500) {
    return `the provider is having trouble right now (HTTP ${status}) — try again shortly`;
  }
  if (status !== undefined && status >= 400) {
    return detail ? `the provider rejected the request (HTTP ${status}): ${detail}` : `the provider rejected the request (HTTP ${status})`;
  }
  if (provider === "ollama" && (status === 0 || status === undefined)) {
    return `Ollama is not reachable at ${settings.ollamaHost}`;
  }
  if (detail) return detail;
  return `could not reach ${provider}`;
}

function stopNotice(info: StopInfo): string | null {
  if (info.reason === "max_tokens") {
    return "ogstack: the reply was cut off at the output limit — raise “Max output tokens” in Settings → ogstack";
  }
  if (info.reason === "error") {
    const detail = extractErrorDetail(info.message);
    return `ogstack: the provider stopped with an error${detail ? `: ${detail}` : ""}`;
  }
  return null;
}

export async function runSkill(
  skill: Skill,
  app: App,
  settings: GStackSettings,
  reporter?: ProgressReporter,
  options: RunSkillOptions = {}
): Promise<void> {
  const activeFile = app.workspace.getActiveFile();
  if (!activeFile) {
    new Notice("ogstack: open a note first");
    return;
  }

  const outputMode = skill.output ?? settings.outputMode;

  // Per-skill overrides (frontmatter provider / model / max_output_tokens).
  let runtime: SkillRuntime;
  try {
    runtime = resolveSkillRuntime(settings, skill);
  } catch (err) {
    new Notice(`ogstack: ${(err as Error).message}`);
    return;
  }
  // Errors and notices name the provider that actually runs, not the main one.
  const runSettings: GStackSettings = runtime.provider === settings.provider ? settings : { ...settings, provider: runtime.provider };

  if (!hasCredentials(settings, runtime.provider)) {
    new Notice(`ogstack: add your ${runtime.provider} API key in Settings → ogstack to run skills`);
    return;
  }

  // First use with a cloud provider: tell the user their notes leave the machine (A32).
  const disclosurePlugin: CloudDisclosurePlugin = options.plugin ?? {
    app,
    settings,
    saveSettings: async () => {},
  };
  // The notice depends on the provider this skill really uses; writes (the
  // "accepted" flag) still land on the real settings object.
  const disclosureHost: CloudDisclosurePlugin =
    runtime.provider === settings.provider
      ? disclosurePlugin
      : {
          app: disclosurePlugin.app,
          saveSettings: () => disclosurePlugin.saveSettings(),
          settings: new Proxy(disclosurePlugin.settings, {
            get: (t, k, r) => (k === "provider" ? runtime.provider : Reflect.get(t, k, r) as unknown),
          }),
        };
  if (!(await ensureCloudDisclosure(disclosureHost))) {
    new Notice("ogstack: skill not run — notes were not sent to the cloud provider");
    return;
  }

  if (outputMode === "inline") {
    if (inlineMutex.get(activeFile.path)) {
      new Notice(`ogstack: ${skill.name} is already running on this note`);
      return;
    }
    inlineMutex.set(activeFile.path, true);
  }

  // Use provided reporter, or create a centered progress overlay
  const bar: ProgressReporter = reporter ?? new FloatingInput({ mode: "progress" });

  const controller = new AbortController();
  const external = options.signal;
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onExternalAbort, { once: true });
  }
  const signal = controller.signal;
  const setActivity = options.plugin?.setActivity;
  let stopNote: string | null = null;

  try {
    setActivity?.("streaming");
    bar.setRunning("ogstack: building context…");

    // A61: use what is on screen (unsaved edits, selection), not just the saved file.
    const liveView = app.workspace.getActiveViewOfType(MarkdownView);
    const liveEditor = liveView?.editor;
    const viewsActiveNote = !liveView?.file || liveView.file.path === activeFile.path;
    const contextOptions: BuildContextOptions = { signal };
    if (liveEditor && viewsActiveNote) {
      const liveText = typeof liveEditor.getValue === "function" ? liveEditor.getValue() : undefined;
      if (typeof liveText === "string") contextOptions.liveText = liveText;
      const selection = typeof liveEditor.getSelection === "function" ? liveEditor.getSelection() : undefined;
      if (typeof selection === "string" && selection.trim()) contextOptions.selection = selection;
    }

    const ctx = await buildVaultContext(
      app,
      activeFile,
      settings,
      skill.maxDepth,
      skill.maxTokens ?? settings.maxTokens,
      contextOptions
    );
    if (!ctx) {
      bar.destroy();
      setActivity?.("idle");
      return;
    }

    let finalCtx = ctx;

    if (settings.scoutEnabled && ctx.candidates.length > 0 && !signal.aborted) {
      bar.setRunning("ogstack: ranking linked notes…");
      const scoutResults = await scoutContext(ctx.candidates, ctx, app, settings, {
        signal,
        onFailure: (reason) => {
          if (scoutFailureNotified) return;
          scoutFailureNotified = true;
          new Notice(
            `ogstack: smart note ranking is unavailable (${clip(String(reason))}) — using plain link order. Check “Ranking model” in Settings → ogstack.`
          );
        },
      });
      if (scoutResults && scoutResults.length > 0) {
        // A21: refill the budget by final score so high-scoring notes the first
        // pass left out can come in (and low-scoring ones collapse first).
        finalCtx = await refillWithScoutResults(ctx, scoutResults, app, 0.5, { signal });
      }
    }

    bar.setRunning(`ogstack: running ${skill.name}…`);

    const systemPrompt = injectVaultContext(skill.systemPrompt, formatVaultContext(finalCtx));

    const adapter = app.vault.adapter as { getBasePath?: () => string; basePath?: string };
    const cwd = typeof adapter.getBasePath === "function" ? adapter.getBasePath() : adapter.basePath;
    // A1: only an agent skill may ask a CLI for its write tools (and only when
    // the user's direct-edit setting allows it); everything else runs as chat.
    const provider = getProviderFor(
      settings,
      { provider: runtime.provider, model: skill.model, purpose: skill.agent ? "agent" : "chat" },
      cwd,
      app.vault.configDir
    );
    const tokenStream = provider.stream({
      systemPrompt,
      userMessage: "Execute this skill now.",
      signal,
      maxOutputTokens: runtime.maxOutputTokens,
      onStop: (info) => {
        stopNote = stopNotice(info);
      },
    });

    const activeNotePath = activeFile.path;
    const activeNoteBasename = activeFile.basename;

    function getEditor(): Editor | null {
      const view = app.workspace.getActiveViewOfType(MarkdownView);
      return view?.editor ?? null;
    }

    const result = await routeOutput(
      tokenStream,
      { activeNotePath, activeNoteBasename, skill, outputMode },
      app,
      getEditor,
      { signal }
    );

    if (stopNote) new Notice(stopNote);

    if (result === "stopped") {
      bar.setError("ogstack: stopped before the reply finished");
      setActivity?.("error");
    } else {
      bar.setDone("ogstack: done ✓");
      setActivity?.("done");
    }
  } catch (err: unknown) {
    if (signal.aborted) {
      bar.setError("ogstack: stopped");
      setActivity?.("idle");
    } else {
      bar.setError(`ogstack: ${describeProviderError(err, runSettings)}`);
      setActivity?.("error");
    }
  } finally {
    external?.removeEventListener("abort", onExternalAbort);
    if (outputMode === "inline") {
      inlineMutex.delete(activeFile.path);
    }
  }
}

export function clearMutex(filePath: string): void {
  inlineMutex.delete(filePath);
}
