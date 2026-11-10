import { hasCredentials } from "../credentials";
import type { GStackSettings } from "../settings";

// First-run checklist shown in the sidebar instead of a one-shot modal. Every
// step's status is derived from live state, so it ticks itself as the user
// works through it and disappears when all three are done.

export type ConnectionState =
  | { state: "idle" }
  | { state: "testing" }
  | { state: "ok"; message: string }
  | { state: "failed"; message: string };

export interface OnboardingStep {
  id: "credentials" | "connection" | "chat";
  title: string;
  hint: string;
  done: boolean;
  actionLabel: string;
  /** Extra line under the hint (the connection test result). */
  detail?: string;
}

export interface OnboardingInput {
  settings: GStackSettings;
  connection: ConnectionState;
  hasChats: boolean;
}

export function computeOnboarding(input: OnboardingInput): { steps: OnboardingStep[]; complete: boolean } {
  const { settings, connection, hasChats } = input;
  const credentials = hasCredentials(settings);
  // A saved chat proves the provider answered at some point, so it also settles step 2.
  const connected = connection.state === "ok" || hasChats;
  const steps: OnboardingStep[] = [
    {
      id: "credentials",
      title: "Add an API key or pick a local provider",
      hint: "Paste a key for Claude, OpenAI, Gemini or Grok, or choose Ollama or a CLI provider, in the plugin settings.",
      done: credentials,
      actionLabel: "Open settings",
    },
    {
      id: "connection",
      title: "Test the connection",
      hint: "Sends a short ping to check your key, model and network.",
      done: connected,
      actionLabel: connection.state === "testing" ? "Testing…" : "Test connection",
      detail: connection.state === "ok" || connection.state === "failed" ? connection.message : undefined,
    },
    {
      id: "chat",
      title: "Start your first chat",
      hint: "Open a note, then start a chat about it.",
      done: hasChats,
      actionLabel: "New chat",
    },
  ];
  return { steps, complete: steps.every((s) => s.done) };
}

// A cheap fingerprint so the view can re-render only when the checklist changed.
export function onboardingSignature(input: OnboardingInput): string {
  const { steps } = computeOnboarding(input);
  return steps.map((s) => `${s.id}:${s.done ? 1 : 0}:${s.detail ?? ""}`).join("|");
}

export interface OnboardingActions {
  openSettings(): void;
  testConnection(): void;
  startChat(): void;
}

export function renderOnboarding(container: HTMLElement, input: OnboardingInput, actions: OnboardingActions): void {
  const { steps, complete } = computeOnboarding(input);
  if (complete) return;

  const box = container.createDiv({ cls: "gstack-onboarding" });
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Getting started");
  box.createEl("div", { text: "Get started with ogstack", cls: "gstack-onboarding-title" });
  const doneCount = steps.filter((s) => s.done).length;
  box.createEl("div", { text: `${doneCount} of ${steps.length} done`, cls: "gstack-onboarding-progress" });

  const list = box.createEl("ol", { cls: "gstack-onboarding-steps" });
  list.setAttribute("role", "list");
  steps.forEach((step, i) => {
    const li = list.createEl("li", { cls: "gstack-onboarding-step" + (step.done ? " is-done" : "") });
    li.setAttribute("role", "listitem");
    li.setAttribute("data-step", step.id);
    li.createEl("span", { text: step.done ? "✓" : String(i + 1), cls: "gstack-onboarding-mark" }).setAttribute(
      "aria-label",
      step.done ? "Done" : "Not done yet",
    );
    const body = li.createDiv({ cls: "gstack-onboarding-body" });
    body.createEl("div", { text: step.title, cls: "gstack-onboarding-step-title" });
    body.createEl("div", { text: step.hint, cls: "gstack-onboarding-hint" });
    if (step.detail) {
      const detail = body.createEl("div", { text: step.detail, cls: "gstack-onboarding-detail" });
      detail.setAttribute("role", "status");
    }
    if (!step.done) {
      const btn = body.createEl("button", { text: step.actionLabel, cls: "gstack-onboarding-btn" });
      btn.setAttribute("aria-label", `${step.actionLabel}: ${step.title}`);
      if (step.id === "connection" && input.connection.state === "testing") btn.disabled = true;
      btn.addEventListener("click", () => {
        if (step.id === "credentials") actions.openSettings();
        else if (step.id === "connection") actions.testConnection();
        else actions.startChat();
      });
    }
  });
}
