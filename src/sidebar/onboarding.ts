import { hasCredentials, isCliProvider } from "../credentials";
import { t } from "../i18n";
import { getCliStatusCached, peekCliStatus, type CliStatus } from "../providers/cli/status";
import type { CliKind } from "../providers/cli/types";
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
  /**
   * Status of the selected CLI provider (A6): a value to use it, null for "not known yet".
   * Leave it out to use the cached result of the last free check (see getCliStatusCached).
   */
  cliStatus?: CliStatus | null;
}

// The first step for a CLI provider: installed and not known to be signed out.
// hasCredentials stays true for CLIs so sending is never blocked; this is guidance only.
function cliStep(status: CliStatus | null): Pick<OnboardingStep, "title" | "hint" | "done" | "actionLabel" | "detail"> {
  const title = t("onboarding.cli.title");
  const actionLabel = t("common.openSettings");
  const installed = (): string =>
    status?.version ? t("onboarding.cli.installedVersion", { version: status.version }) : t("onboarding.cli.installed");
  if (!status) {
    return { title, hint: t("onboarding.cli.checking"), done: false, actionLabel };
  }
  if (!status.installed) {
    return { title, hint: `${status.detail}${status.fix ? ` ${status.fix}` : ""}`, done: false, actionLabel };
  }
  if (status.signedIn === false) {
    return { title, hint: `${installed()} ${status.detail}${status.fix ? ` ${status.fix}` : ""}`, done: false, actionLabel };
  }
  return {
    title,
    hint: `${installed()} ${status.detail}`,
    done: true,
    actionLabel,
    detail: status.billing === "api-key" ? t("onboarding.cli.billingApiKey") : undefined,
  };
}

export function computeOnboarding(input: OnboardingInput): { steps: OnboardingStep[]; complete: boolean } {
  const { settings, connection, hasChats } = input;
  const cli = isCliProvider(settings.provider);
  const cliStatus = cli ? (input.cliStatus !== undefined ? input.cliStatus : peekCliStatus(settings.provider as CliKind, settings)) : null;
  const credentials = cli ? cliStep(cliStatus).done : hasCredentials(settings);
  // A saved chat proves the provider answered at some point, so it also settles step 2.
  const connected = connection.state === "ok" || hasChats;
  const steps: OnboardingStep[] = [
    cli
      ? { id: "credentials", ...cliStep(cliStatus) }
      : {
          id: "credentials",
          title: t("onboarding.api.title"),
          hint: t("onboarding.api.hint"),
          done: credentials,
          actionLabel: t("common.openSettings"),
        },
    {
      id: "connection",
      title: t("onboarding.connection.title"),
      hint: t("onboarding.connection.hint"),
      done: connected,
      actionLabel: connection.state === "testing" ? t("common.testing") : t("onboarding.connection.action"),
      detail: connection.state === "ok" || connection.state === "failed" ? connection.message : undefined,
    },
    {
      id: "chat",
      title: t("onboarding.chat.title"),
      hint: t("onboarding.chat.hint"),
      done: hasChats,
      actionLabel: t("onboarding.chat.action"),
    },
  ];
  return { steps, complete: steps.every((s) => s.done) };
}

// A cheap fingerprint so the view can re-render only when the checklist changed.
export function onboardingSignature(input: OnboardingInput): string {
  const { steps } = computeOnboarding(input);
  return steps.map((s) => `${s.id}:${s.done ? 1 : 0}:${s.detail ?? ""}:${s.id === "credentials" ? s.hint : ""}`).join("|");
}

export interface OnboardingActions {
  openSettings(): void;
  testConnection(): void;
  startChat(): void;
}

export function renderOnboarding(container: HTMLElement, input: OnboardingInput, actions: OnboardingActions): void {
  // First time a CLI provider's checklist shows: run the free status check in the
  // background. The view's signature poll picks the result up and re-renders.
  if (isCliProvider(input.settings.provider) && input.cliStatus === undefined && !peekCliStatus(input.settings.provider as CliKind, input.settings)) {
    void getCliStatusCached(input.settings.provider as CliKind, input.settings);
  }
  const { steps, complete } = computeOnboarding(input);
  if (complete) return;

  const box = container.createDiv({ cls: "gstack-onboarding" });
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", t("onboarding.region"));
  box.createDiv({ text: t("onboarding.title"), cls: "gstack-onboarding-title" });
  const doneCount = steps.filter((s) => s.done).length;
  box.createDiv({ text: t("onboarding.progress", { done: doneCount, total: steps.length }), cls: "gstack-onboarding-progress" });

  const list = box.createEl("ol", { cls: "gstack-onboarding-steps" });
  list.setAttribute("role", "list");
  steps.forEach((step, i) => {
    const li = list.createEl("li", { cls: "gstack-onboarding-step" + (step.done ? " is-done" : "") });
    li.setAttribute("role", "listitem");
    li.setAttribute("data-step", step.id);
    li.createSpan({ text: step.done ? "✓" : String(i + 1), cls: "gstack-onboarding-mark" }).setAttribute(
      "aria-label",
      step.done ? t("onboarding.markDone") : t("onboarding.markTodo"),
    );
    const body = li.createDiv({ cls: "gstack-onboarding-body" });
    body.createDiv({ text: step.title, cls: "gstack-onboarding-step-title" });
    body.createDiv({ text: step.hint, cls: "gstack-onboarding-hint" });
    if (step.detail) {
      const detail = body.createDiv({ text: step.detail, cls: "gstack-onboarding-detail" });
      detail.setAttribute("role", "status");
    }
    if (!step.done) {
      const btn = body.createEl("button", { text: step.actionLabel, cls: "gstack-onboarding-btn" });
      btn.setAttribute("aria-label", t("onboarding.buttonLabel", { action: step.actionLabel, title: step.title }));
      if (step.id === "connection" && input.connection.state === "testing") btn.disabled = true;
      btn.addEventListener("click", () => {
        if (step.id === "credentials") actions.openSettings();
        else if (step.id === "connection") actions.testConnection();
        else actions.startChat();
      });
    }
  });
}
