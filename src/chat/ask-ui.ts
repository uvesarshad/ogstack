import { App, Component, MarkdownRenderer } from "obsidian";
import { AskSpec, isOtherLikeOption, parseAskBody } from "./asks";
import { defangMarkdown, neutralizeRendered } from "./render-safety";

// Answer form for the <ASK> questions of the last assistant message. The
// answers are handed to `onSubmit` (the window's normal send path, so agent
// chats keep their tools and mentions are resolved, A16). When onSubmit
// reports the message was not sent, the form is re-enabled.
// A85: option groups are <fieldset>s with the question as <legend>; Enter on
// a checkbox toggles it (never submits); an all-empty form is not sent.

export interface AskFormOptions {
  app: App;
  component: Component;
  sourcePath: string;
  onSubmit: (answerText: string) => Promise<boolean>;
}

export function formatAnswers(specs: AskSpec[], answers: string[]): string {
  return specs.map((s, i) => `**Q: ${s.question}**\nA: ${answers[i] || "(no answer)"}`).join("\n\n");
}

let formSeq = 0;

export function renderAskForm(parent: HTMLElement, asks: string[], opts: AskFormOptions): void {
  const formId = `gstack-ask-${++formSeq}`;
  const askContainer = parent.createDiv({ cls: "gstack-bar2-ask" });
  askContainer.setAttribute("role", "form");
  askContainer.setAttribute("aria-label", asks.length > 1 ? "Questions from the assistant" : "Question from the assistant");
  askContainer.createDiv({
    cls: "gstack-bar2-ask-header",
    text: asks.length > 1 ? `${asks.length} questions` : "1 question",
  });

  const specs: AskSpec[] = asks.map(parseAskBody);
  const readers: Array<() => string> = [];
  let firstFocusable: HTMLElement | null = null;
  const submit = async (): Promise<void> => doSubmit();

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const isText = spec.type === "text";
    const row = askContainer.createEl(isText ? "div" : "fieldset", { cls: `gstack-bar2-ask-row gstack-bar2-ask-${spec.type}` });
    const qEl = row.createEl(isText ? "div" : "legend", { cls: "gstack-bar2-ask-question" });
    qEl.id = `${formId}-q${i}`;
    // The question is model output: same safety passes as replies (A49).
    void Promise.resolve(MarkdownRenderer.render(opts.app, defangMarkdown(spec.question), qEl, opts.sourcePath, opts.component))
      .then(() => neutralizeRendered(qEl))
      .catch(() => undefined);

    if (isText) {
      const ta = row.createEl("textarea", { cls: "gstack-bar2-ask-input" }) as HTMLTextAreaElement;
      ta.setAttribute("aria-labelledby", qEl.id);
      ta.rows = 1;
      ta.placeholder = "Your answer… (Enter to send, Shift+Enter for newline)";
      ta.addEventListener("input", () => {
        ta.style.height = "auto";
        ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
      });
      ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          void submit();
        }
      });
      readers.push(() => ta.value.trim());
      if (!firstFocusable) firstFocusable = ta;
      continue;
    }

    const groupName = `${formId}-${i}`;
    const optionsList = row.createDiv({ cls: "gstack-bar2-ask-options" });
    const aiOtherIdx = spec.options.findIndex((o) => isOtherLikeOption(o));
    const aiHasOther = aiOtherIdx !== -1;
    const showOtherRow = !aiHasOther && spec.allowOther;
    const inputs: HTMLInputElement[] = [];
    let aiOtherInput: HTMLInputElement | null = null;

    for (let oi = 0; oi < spec.options.length; oi++) {
      const opt = spec.options[oi];
      const id = `${groupName}-${oi}`;
      const isAiOther = oi === aiOtherIdx;
      const optionRow = optionsList.createEl("label", {
        cls: "gstack-bar2-ask-option" + (isAiOther ? " gstack-bar2-ask-option-other" : ""),
      });
      optionRow.setAttribute("for", id);
      const input = optionRow.createEl("input") as HTMLInputElement;
      input.type = spec.type === "single" ? "radio" : "checkbox";
      input.name = groupName;
      input.value = opt;
      input.id = id;
      optionRow.createSpan({ text: opt, cls: "gstack-bar2-ask-option-label" });
      inputs.push(input);
      if (isAiOther) aiOtherInput = input;
      if (!firstFocusable) firstFocusable = input;
    }

    let otherInput: HTMLInputElement | null = aiOtherInput;
    let otherText: HTMLTextAreaElement | null = null;
    if (aiHasOther || showOtherRow) {
      if (showOtherRow) {
        const id = `${groupName}-other`;
        const otherRow = optionsList.createEl("label", { cls: "gstack-bar2-ask-option gstack-bar2-ask-option-other" });
        otherRow.setAttribute("for", id);
        otherInput = otherRow.createEl("input") as HTMLInputElement;
        otherInput.type = spec.type === "single" ? "radio" : "checkbox";
        otherInput.name = groupName;
        otherInput.value = "__other__";
        otherInput.id = id;
        otherRow.createSpan({ text: "Other", cls: "gstack-bar2-ask-option-label" });
      }
      const otherTextWrap = optionsList.createDiv({ cls: "gstack-bar2-ask-other-input-wrap" });
      const ot = otherTextWrap.createEl("textarea", { cls: "gstack-bar2-ask-input gstack-bar2-ask-other-input" }) as HTMLTextAreaElement;
      otherText = ot;
      ot.rows = 1;
      ot.placeholder = "Type your answer… (Enter to send)";
      otherTextWrap.classList.add("gstack-hidden");
      const syncOther = () => {
        const show = !!otherInput?.checked;
        otherTextWrap.classList.toggle("gstack-hidden", !show);
        if (show) ot.focus();
      };
      otherInput?.addEventListener("change", syncOther);
      if (spec.type === "single") {
        for (const inp of inputs) if (inp !== otherInput) inp.addEventListener("change", syncOther);
      }
      ot.addEventListener("input", () => {
        ot.style.height = "auto";
        ot.style.height = Math.min(ot.scrollHeight, 120) + "px";
      });
      ot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          void submit();
        }
      });
    }

    for (const inp of [...inputs, ...(otherInput && !inputs.includes(otherInput) ? [otherInput] : [])]) {
      inp.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        if (inp.type === "checkbox") {
          // Enter on a checkbox toggles it, like Space; it never sends (A85).
          inp.checked = !inp.checked;
          inp.dispatchEvent(new Event("change", { bubbles: true }));
          return;
        }
        void submit();
      });
    }

    const finalOther = otherInput;
    const finalOtherText = otherText;
    readers.push(() => {
      const picked: string[] = [];
      for (const inp of inputs) {
        if (!inp.checked) continue;
        if (inp === aiOtherInput) {
          const txt = finalOtherText?.value.trim() ?? "";
          picked.push(txt ? `${inp.value}: ${txt}` : inp.value);
        } else {
          picked.push(inp.value);
        }
      }
      if (!aiHasOther && showOtherRow && finalOther?.checked) {
        const otherVal = finalOtherText?.value.trim() ?? "";
        picked.push(otherVal ? `Other: ${otherVal}` : "Other");
      }
      return picked.join("; ");
    });
  }

  const errorEl = askContainer.createDiv({ cls: "gstack-bar2-ask-error" });
  errorEl.setAttribute("role", "alert");
  errorEl.classList.add("gstack-hidden");
  const submitBtn = askContainer.createEl("button", { cls: "gstack-bar2-ask-submit", text: "Send answers" }) as HTMLButtonElement;
  const setDisabled = (d: boolean) => {
    submitBtn.disabled = d;
    askContainer.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea").forEach((el) => {
      el.disabled = d;
    });
  };
  const doSubmit = async (): Promise<void> => {
    if (submitBtn.disabled) return;
    const answers = readers.map((r) => r());
    if (answers.every((a) => !a)) {
      errorEl.textContent = specs.length > 1 ? "Answer at least one question before sending." : "Type or pick an answer before sending.";
      errorEl.classList.remove("gstack-hidden");
      firstFocusable?.focus();
      return;
    }
    errorEl.classList.add("gstack-hidden");
    const answerText = formatAnswers(specs, answers);
    setDisabled(true);
    let sent = false;
    try {
      sent = await opts.onSubmit(answerText);
    } finally {
      if (!sent) setDisabled(false);
    }
  };
  submitBtn.addEventListener("click", () => void doSubmit());
  window.setTimeout(() => firstFocusable?.focus(), 50);
}
