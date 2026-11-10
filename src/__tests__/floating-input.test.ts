import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { FloatingInput } from "../floating-input";

beforeEach(() => {
  document.body.replaceChildren();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("FloatingInput progress panel (A75, A83)", () => {
  it("renders messages as text, never as markup", () => {
    const fi = new FloatingInput({ mode: "progress" });
    const evil = '<img src=x onerror="window.__pwned=1"><b>bold</b>';
    fi.setRunning(evil);
    expect(document.querySelector(".gstack-fi-status img")).toBeNull();
    expect(document.querySelector(".gstack-fi-status b")).toBeNull();
    expect(document.querySelector(".gstack-fi-status")!.textContent).toBe(evil);

    fi.setDone(evil);
    expect(document.querySelector(".gstack-fi-status img")).toBeNull();
    expect(document.querySelector(".gstack-fi-status")!.textContent).toBe("✓" + evil);

    fi.setError(evil);
    expect(document.querySelector(".gstack-fi-status img")).toBeNull();
    expect(document.querySelector(".gstack-fi-status")!.textContent).toBe("✕" + evil);
  });

  it("keeps the spinner, check and cross styling hooks", () => {
    const fi = new FloatingInput({ mode: "progress" });
    fi.setRunning("go");
    expect(document.querySelector(".gstack-fi-status.loading .gstack-fi-spinner")).not.toBeNull();
    fi.setDone();
    expect(document.querySelector(".gstack-fi-status.done .gstack-fi-check")).not.toBeNull();
    expect(document.querySelector(".gstack-fi-status")!.textContent).toContain("done ✓");
    fi.setError("bad");
    expect(document.querySelector(".gstack-fi-status.error .gstack-fi-x")).not.toBeNull();
  });

  it("done hides itself after 2s, error after 5s, and destroy removes it", () => {
    const fi = new FloatingInput({ mode: "progress" });
    fi.setDone();
    vi.advanceTimersByTime(2100);
    expect(document.querySelector(".gstack-fi-progress-wrap")).toBeNull();

    const fi2 = new FloatingInput({ mode: "progress" });
    fi2.setError("x");
    vi.advanceTimersByTime(4000);
    expect(document.querySelector(".gstack-fi-progress-wrap")).not.toBeNull();
    vi.advanceTimersByTime(1500);
    expect(document.querySelector(".gstack-fi-progress-wrap")).toBeNull();

    const fi3 = new FloatingInput({ mode: "progress" });
    fi3.destroy();
    expect(document.querySelector(".gstack-fi-progress-wrap")).toBeNull();
  });

  it("setRunning after a pending done cancels the auto-hide", () => {
    const fi = new FloatingInput({ mode: "progress" });
    fi.setDone();
    fi.setRunning("again");
    vi.advanceTimersByTime(3000);
    expect(document.querySelector(".gstack-fi-progress-wrap")).not.toBeNull();
  });

  it("the dead input mode is gone and nothing in src/ still asks for it", () => {
    const src = readFileSync(resolve(__dirname, "../floating-input.ts"), "utf8");
    expect(src).not.toContain("innerHTML");
    expect(src).not.toContain("gstack-fi-input");
    expect(src).not.toContain("onSkillRun");
    const runner = readFileSync(resolve(__dirname, "../skill-runner.ts"), "utf8");
    expect(runner).toContain('mode: "progress"');
    expect(runner).not.toContain('mode: "input"');
  });
});
