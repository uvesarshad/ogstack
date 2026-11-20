// Fork from a message (A24): the slice and fields a fork copies, never the CLI
// session, and the refusal while the source chat has a turn running.
import { describe, it, expect, vi } from "vitest";
import { makeStore, makeVault } from "./harness";
import {
  FORK_BUSY_NOTICE,
  FORK_MISSING_NOTICE,
  copyMessage,
  findMessageIndex,
  forkSession,
  forkTitle,
  planFork,
} from "../../chat/fork";
import { turnRegistryFor } from "../../chat/turn-registry";
import { updateSessionMeta } from "../../chat/session-ops";
import type { ChatSession, ChatStore } from "../../chat-store";

async function seeded(): Promise<{ store: ChatStore; s: ChatSession; write: ReturnType<typeof vi.fn> }> {
  const vault = makeVault({ "A.md": "Alpha", "B.md": "Bravo" });
  const store = makeStore(vault.app);
  const created = await store.createSession("A.md", "A");
  await store.addMessage(created.id, "user", "first question");
  await store.addMessage(created.id, "assistant", "first answer", [
    { id: "t1", name: "read_note", input: { path: "A.md", opts: { deep: true } }, output: "Alpha", isError: false },
  ]);
  await store.addMessage(created.id, "user", "second question");
  await store.addMessage(created.id, "assistant", "half an answer", undefined, { status: "partial", errorText: "cut off" });
  await store.setAgentSkill(created.id, "vault-agent");
  await updateSessionMeta(store, created.id, {
    skillName: "research",
    boundNotePath: "B.md",
    mentionedPaths: ["C.md", "D.md"],
    followNote: true,
  });
  await store.setCliSession(created.id, { kind: "claude-cli", id: "cli-session-123", count: 4, hash: "abc" });
  await store.togglePin(created.id);
  const write = vault.app.vault.adapter.write as unknown as ReturnType<typeof vi.fn>;
  return { store, s: store.getSession(created.id)!, write };
}

describe("planFork (pure)", () => {
  it("copies the messages up to and including the index, with the session's skill and context fields", async () => {
    const { s } = await seeded();
    const plan = planFork(s, 1, "My chat")!;
    expect(plan.title).toBe("My chat (fork)");
    expect(plan.notePath).toBe("A.md");
    expect(plan.noteTitle).toBe("A");
    expect(plan.messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "first question"],
      ["assistant", "first answer"],
    ]);
    expect(plan.messages[1].timestamp).toBe(s.messages[1].timestamp);
    expect(plan.messages[1].toolCalls).toEqual(s.messages[1].toolCalls);
    expect(plan.meta).toEqual({
      skillName: "research",
      agentSkillName: "vault-agent",
      boundNotePath: "B.md",
      mentionedPaths: ["C.md", "D.md"],
      followNote: true,
    });
    expect(plan.meta).not.toHaveProperty("cliSession");
    expect(plan.meta).not.toHaveProperty("pinned");
  });

  it("returns null for an index outside the chat", async () => {
    const { s } = await seeded();
    expect(planFork(s, -1, "x")).toBeNull();
    expect(planFork(s, 4, "x")).toBeNull();
    expect(planFork(s, 1.5, "x")).toBeNull();
  });

  it("copyMessage is deep: changing the copy never touches the source", async () => {
    const { s } = await seeded();
    const copy = copyMessage(s.messages[1]);
    (copy.toolCalls![0].input.opts as { deep: boolean }).deep = false;
    copy.toolCalls![0].output = "changed";
    expect((s.messages[1].toolCalls![0].input.opts as { deep: boolean }).deep).toBe(true);
    expect(s.messages[1].toolCalls![0].output).toBe("Alpha");
  });

  it("forkTitle adds the suffix, with a fallback for an empty title", () => {
    expect(forkTitle("Plan")).toBe("Plan (fork)");
    expect(forkTitle("  ")).toBe("Chat (fork)");
  });

  it("findMessageIndex finds a message by identity, -1 when it is gone", async () => {
    const { s } = await seeded();
    expect(findMessageIndex(s, (m) => m.content === "second question")).toBe(2);
    expect(findMessageIndex(s, (m) => m.content === "nope")).toBe(-1);
  });
});

describe("forkSession", () => {
  it("creates a new chat for the same note with the slice, status included, and opens fresh (no CLI session)", async () => {
    const { store, s, write } = await seeded();
    const res = await forkSession(store, s.id, 3);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const fork = store.getSession(res.session.id)!;
    expect(fork.id).not.toBe(s.id);
    expect(fork.notePath).toBe("A.md");
    expect(fork.title).toBe("first question (fork)");
    expect(fork.messages).toEqual(s.messages);
    expect(fork.messages[3].status).toBe("partial");
    expect(fork.messages[3].errorText).toBe("cut off");
    expect(fork.skillName).toBe("research");
    expect(fork.agentSkillName).toBe("vault-agent");
    expect(fork.boundNotePath).toBe("B.md");
    expect(fork.mentionedPaths).toEqual(["C.md", "D.md"]);
    expect(fork.followNote).toBe(true);
    expect(fork.cliSession).toBeUndefined();
    expect(fork.pinned).toBeUndefined();
    // The source is untouched and keeps its own CLI session.
    expect(store.getSession(s.id)!.messages).toHaveLength(4);
    expect(store.getSession(s.id)!.cliSession?.id).toBe("cli-session-123");
    expect(store.getSessions()).toHaveLength(2);
    // The fork's file holds the messages and fields, never the CLI session id.
    const forkWrites = write.mock.calls.filter((c) => String(c[1]).includes(`id: ${fork.id}`));
    const last = String(forkWrites[forkWrites.length - 1][1]);
    expect(last).toContain("title: first question (fork)");
    expect(last).toContain("half an answer");
    expect(last).not.toContain("cli-session-123");
    expect(last).not.toContain("cliSession");
  });

  it("forking from an earlier message copies only up to it", async () => {
    const { store, s } = await seeded();
    const res = await forkSession(store, s.id, 2);
    expect(res.ok && store.getSession(res.session.id)!.messages.map((m) => m.content)).toEqual([
      "first question",
      "first answer",
      "second question",
    ]);
  });

  it("refuses while the source chat has a turn running, and creates nothing", async () => {
    const { store, s } = await seeded();
    const registry = turnRegistryFor(store);
    const job = registry.begin(s.id, "x")!;
    const res = await forkSession(store, s.id, 1);
    expect(res).toEqual({ ok: false, reason: "running", message: FORK_BUSY_NOTICE });
    expect(store.getSessions()).toHaveLength(1);
    registry.end(job);
    expect((await forkSession(store, s.id, 1)).ok).toBe(true);
  });

  it("refuses an unknown chat or a message that is gone", async () => {
    const { store, s } = await seeded();
    expect(await forkSession(store, "nope", 0)).toEqual({ ok: false, reason: "missing", message: FORK_MISSING_NOTICE });
    expect((await forkSession(store, s.id, -1)).ok).toBe(false);
    expect(store.getSessions()).toHaveLength(1);
  });
});
