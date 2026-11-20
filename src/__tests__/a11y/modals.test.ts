// Automated accessibility checks (audit A23) for the plugin's dialogs, run with
// axe-core in jsdom: the welcome modal, the write-approval dialog and the
// manage-skills modal. Obsidian supplies the dialog frame (role, focus trap, Esc),
// so only the content ogstack renders is checked. Serious/critical violations fail.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("obsidian", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const fakes = await import("../obsidian-fakes");
  class Notice {
    constructor(public message: string) {
      void message;
    }
  }
  return { ...actual, Modal: fakes.FakeModal, Notice };
});

import { WelcomeModal } from "../../welcome-modal";
import { ManageSkillsModal } from "../../manage-skills-modal";
import { renderWriteApproval } from "../../chat/write-approval";
import { migrateSettings } from "../../settings";
import { FakeModal } from "../obsidian-fakes";
import { makeEl } from "../obsidian-dom-shim";
import { flush, makeFakeApp, skillMd } from "../skill-test-utils";
import { expectAccessible, seriousViolations } from "./axe-helper";

/** Put a modal body into the document the way Obsidian does, inside a dialog frame. */
function attach(body: HTMLElement): HTMLElement {
  const frame = document.createElement("div");
  frame.setAttribute("role", "dialog");
  frame.setAttribute("aria-modal", "true");
  frame.setAttribute("aria-label", "Test dialog");
  frame.appendChild(body);
  document.body.appendChild(frame);
  return frame;
}

beforeEach(() => {
  document.body.replaceChildren();
  FakeModal.instances.length = 0;
});
afterEach(() => vi.restoreAllMocks());

describe("axe harness", () => {
  it("really evaluates the page: a button with no name is reported", async () => {
    const el = document.createElement("div");
    el.appendChild(document.createElement("button"));
    document.body.appendChild(el);
    const found = await seriousViolations(el);
    expect(found.map((v) => v.id)).toContain("button-name");
  });
});

describe("welcome modal", () => {
  it("has no serious or critical accessibility violations", async () => {
    const plugin = {
      app: {} as never,
      settings: migrateSettings({}),
      manifest: { id: "ogstack" },
      saveSettings: vi.fn().mockResolvedValue(undefined),
      installGstackSkills: vi.fn().mockResolvedValue(undefined),
    };
    const m = new WelcomeModal(plugin.app, plugin as never) as unknown as FakeModal;
    m.open();
    await expectAccessible(attach(m.contentEl));
  });
});

describe("write-approval dialog", () => {
  const cases: Array<[string, { path: string; before: string | null; after: string; mode: "write" | "append" }]> = [
    ["overwrite with a diff", { path: "Projects/plan.md", before: "# Plan\nold line\nkeep", after: "# Plan\nnew line\nkeep", mode: "write" }],
    ["a new note", { path: "Inbox/new.md", before: null, after: "# Fresh\n\nBody", mode: "write" }],
    ["an append", { path: "Daily/today.md", before: "morning", after: "morning\nevening", mode: "append" }],
    [
      "a long diff with collapsed gaps",
      {
        path: "Long.md",
        before: Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n"),
        after: Array.from({ length: 60 }, (_, i) => (i === 30 ? "CHANGED" : `line ${i}`)).join("\n"),
        mode: "write",
      },
    ],
  ];
  for (const [name, info] of cases) {
    it(`has no serious or critical violations: ${name}`, async () => {
      const el = makeEl();
      renderWriteApproval(el, info, vi.fn());
      await expectAccessible(attach(el));
    });
  }
});

describe("manage-skills modal", () => {
  it("has no serious or critical violations with skills listed", async () => {
    const f = makeFakeApp({
      "_agent/flat.md": skillMd("flat"),
      "_agent/dir/SKILL.md": skillMd("dir", "version: 1.2.0\nsource: github.com/o/r\n"),
      "_agent/gstack/qa/SKILL.md": skillMd("qa"),
    });
    const modal = new ManageSkillsModal(f.app, vi.fn(), { settings: { disabledSkills: ["flat"] }, saveSettings: vi.fn() });
    await modal.onOpen();
    await flush();
    await expectAccessible(attach((modal as unknown as FakeModal).contentEl));
  });

  it("has no serious or critical violations when empty", async () => {
    const modal = new ManageSkillsModal(makeFakeApp().app, vi.fn());
    await modal.onOpen();
    await flush();
    await expectAccessible(attach((modal as unknown as FakeModal).contentEl));
  });
});
