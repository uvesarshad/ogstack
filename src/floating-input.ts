export interface ProgressReporter {
  setRunning(message: string): void;
  setDone(message?: string): void;
  setError(message: string): void;
  destroy(): void;
}

// The floating panel is a progress indicator for skill runs. (Its old command-input
// mode had no callers and was removed; the AI bar is the input surface now.)
export interface FloatingInputConfig {
  mode: "progress";
}

// Every message reaches the DOM through textContent / DOM nodes, never as markup:
// messages can carry skill names and provider error text.
export class FloatingInput implements ProgressReporter {
  private wrap: HTMLElement;
  private panel: HTMLElement;
  private statusEl: HTMLElement;
  private hideTimer: number | null = null;

  constructor(_config: FloatingInputConfig = { mode: "progress" }) {
    this.wrap = createDiv();
    this.wrap.className = "gstack-fi-progress-wrap";

    this.panel = createDiv();
    this.panel.className = "gstack-fi-panel";
    this.wrap.appendChild(this.panel);

    this.statusEl = createDiv();
    this.statusEl.className = "gstack-fi-status";
    this.statusEl.classList.add("gstack-hidden");
    this.panel.appendChild(this.statusEl);

    activeDocument.body.appendChild(this.wrap);
  }

  private render(cls: string, iconClass: string | null, icon: string | null, message: string): void {
    const hidden = this.statusEl.classList.contains("gstack-hidden");
    this.statusEl.className = cls;
    this.statusEl.classList.toggle("gstack-hidden", hidden);
    this.statusEl.replaceChildren();
    if (iconClass !== null) {
      const el = createSpan();
      el.className = iconClass;
      if (icon) el.textContent = icon;
      this.statusEl.appendChild(el);
    }
    const text = createSpan();
    text.textContent = message;
    this.statusEl.appendChild(text);
  }

  setRunning(message: string): void {
    if (this.hideTimer) { window.clearTimeout(this.hideTimer); this.hideTimer = null; }
    // The spinner is a div in the stylesheet; keep it one. (Setting className also clears gstack-hidden.)
    this.statusEl.className = "gstack-fi-status loading";
    this.statusEl.replaceChildren();
    const spinner = createDiv();
    spinner.className = "gstack-fi-spinner";
    const text = createSpan();
    text.textContent = message;
    this.statusEl.append(spinner, text);
  }

  setDone(message = "done ✓"): void {
    this.render("gstack-fi-status done", "gstack-fi-check", "✓", message);
    this.hideTimer = window.setTimeout(() => this.destroy(), 2000);
  }

  setError(message: string): void {
    this.render("gstack-fi-status error", "gstack-fi-x", "✕", message);
    this.wrap.addEventListener("click", () => this.destroy(), { once: true });
    this.hideTimer = window.setTimeout(() => this.destroy(), 5000);
  }

  destroy(): void {
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.wrap.remove();
  }
}
