import type { ToolCall } from "../chat-store";
import type { UsageInfo } from "../providers/provider-interface";
import type { CliActivity, CliRunInfo } from "../providers/cli/types";
import type { ContextReport } from "./context-report";
import type { ToolMeta } from "./tool-details";

// In-flight turns, one per session, shared by every chat window on the same
// ChatStore (A9/A17). A turn owns its AbortController and its live buffers, and
// keeps running when the window that started it is closed; windows only
// subscribe to it. The per-session lock is the presence of a job.
// AGENT NOTE: begin() is synchronous so a caller can take the lock before its
// first await (double Enter must not start two turns).

export type TurnPhase = "preparing" | "streaming";

export interface TurnSnapshot {
  sessionId: string;
  label: string;
  phase: TurnPhase;
  text: string;
  toolCalls: Array<ToolCall & { done: boolean } & ToolMeta>;
  warnings: string[];
  agent: boolean;
  /** What this turn sends (set once the prompt is built). */
  context?: ContextReport;
  /** Token usage reported so far. */
  usage?: UsageInfo | null;
  /** CLI providers: visible steps so far (tool calls, refusals, retries…), newest last, capped. Never saved to the chat file. */
  activity: CliActivity[];
  /** CLI providers: what the CLI reported about the run (model, billing, session id…), merged across reports. */
  runInfo?: CliRunInfo;
  /** CLI providers: the latest API retry, and how much reply text existed when it happened (the status line shows it until new text arrives). */
  retry?: { attempt: number; textLength: number };
}

/** Most activity rows a turn keeps (oldest dropped first). */
export const MAX_TURN_ACTIVITY = 50;

export type StopReason = "user" | "unload";

export class TurnJob {
  readonly controller = new AbortController();
  readonly snapshot: TurnSnapshot;
  stopReason: StopReason | null = null;
  ended = false;
  private listeners = new Set<(s: TurnSnapshot) => void>();

  constructor(sessionId: string, label: string) {
    this.snapshot = { sessionId, label, phase: "preparing", text: "", toolCalls: [], warnings: [], agent: false, activity: [] };
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  subscribe(fn: (s: TurnSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  update(patch: Partial<TurnSnapshot>): void {
    Object.assign(this.snapshot, patch);
    for (const l of this.listeners) {
      try {
        l(this.snapshot);
      } catch {
        /* a broken listener must not kill the turn */
      }
    }
  }

  /** Record one CLI activity item (capped at MAX_TURN_ACTIVITY). A "retry" also updates the retry status. */
  addActivity(a: CliActivity): void {
    const activity = [...this.snapshot.activity, a].slice(-MAX_TURN_ACTIVITY);
    if (a.type === "retry") {
      const attempt = (this.snapshot.retry?.attempt ?? 0) + 1;
      this.update({ activity, retry: { attempt, textLength: this.snapshot.text.length } });
    } else {
      this.update({ activity });
    }
  }

  /** Merge a CLI run report into the snapshot (later reports win per field). */
  addRunInfo(info: CliRunInfo): void {
    const merged: CliRunInfo = { ...(this.snapshot.runInfo ?? {}), ...stripUndefined(info) } as CliRunInfo;
    this.update({ runInfo: merged });
  }

  warn(message: string): void {
    if (!this.snapshot.warnings.includes(message)) this.update({ warnings: [...this.snapshot.warnings, message] });
  }

  stop(reason: StopReason = "user"): void {
    if (this.ended) return;
    if (!this.stopReason) this.stopReason = reason;
    this.controller.abort();
  }
}

export class TurnRegistry {
  private jobs = new Map<string, TurnJob>();
  private listeners = new Set<(sessionId: string) => void>();

  /** Take the session's lock. Returns null when a turn is already running for it. */
  begin(sessionId: string, label: string): TurnJob | null {
    if (this.jobs.has(sessionId)) return null;
    const job = new TurnJob(sessionId, label);
    this.jobs.set(sessionId, job);
    this.emit(sessionId);
    return job;
  }

  /** Release the lock. Idempotent. */
  end(job: TurnJob): void {
    if (job.ended) return;
    job.ended = true;
    if (this.jobs.get(job.snapshot.sessionId) === job) this.jobs.delete(job.snapshot.sessionId);
    this.emit(job.snapshot.sessionId);
  }

  get(sessionId: string | null | undefined): TurnJob | undefined {
    return sessionId ? this.jobs.get(sessionId) : undefined;
  }

  isBusy(sessionId: string | null | undefined): boolean {
    return !!sessionId && this.jobs.has(sessionId);
  }

  activeCount(): number {
    return this.jobs.size;
  }

  onChange(fn: (sessionId: string) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Plugin unload: stop every running turn (each persists what it has as "stopped"). */
  stopAll(reason: StopReason = "unload"): void {
    for (const job of [...this.jobs.values()]) job.stop(reason);
  }

  private emit(sessionId: string): void {
    for (const l of this.listeners) {
      try {
        l(sessionId);
      } catch {
        /* ignore */
      }
    }
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(o) as Array<[keyof T, T[keyof T]]>) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

const registries = new WeakMap<object, TurnRegistry>();

/** One registry per ChatStore instance, so the floating bar and sidebar share locks. */
export function turnRegistryFor(store: object): TurnRegistry {
  let r = registries.get(store);
  if (!r) {
    r = new TurnRegistry();
    registries.set(store, r);
  }
  return r;
}
