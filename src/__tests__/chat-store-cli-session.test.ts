// The chat file's optional cliSession frontmatter field (audit A7):
// round-trip, old files, malformed values, outside-change merge, and the
// store's own setter.
import { describe, it, expect } from "vitest";
import { App } from "obsidian";
import { ChatSession, CliSessionState, mergeSessions, parseChatFile, serializeChat } from "../chat-store";
import { makeStore } from "./chat/harness";

const cli: CliSessionState = { kind: "claude-cli", id: "0b7c2c8e-1d2f-4a8b-9c3d-2e1f0a9b8c7d", count: 4, hash: "abc123", ctxHash: "def456" };

function session(over: Partial<ChatSession> = {}): ChatSession {
  return {
    id: "s1",
    notePath: "a.md",
    noteTitle: "a",
    createdAt: 1,
    updatedAt: 2,
    messages: [
      { role: "user", content: "hi", timestamp: 10 },
      { role: "assistant", content: "hello", timestamp: 11 },
    ],
    ...over,
  };
}

describe("cliSession in the chat file", () => {
  it("round-trips through the frontmatter", () => {
    const text = serializeChat(session({ cliSession: cli }));
    expect(text).toMatch(/^cliSession: "/m);
    const back = parseChatFile(text)!;
    expect(back.cliSession).toEqual(cli);
    expect(back.messages).toHaveLength(2);
  });

  it("round-trips without the optional ctxHash", () => {
    const { ctxHash: _drop, ...noCtx } = cli;
    expect(parseChatFile(serializeChat(session({ cliSession: noCtx })))!.cliSession).toEqual(noCtx);
  });

  it("is omitted when unset, and old files without it stay valid", () => {
    const text = serializeChat(session());
    expect(text).not.toContain("cliSession");
    const back = parseChatFile(text)!;
    expect(back.cliSession).toBeUndefined();
    expect("cliSession" in back).toBe(false);
  });

  it("ignores malformed or unknown values instead of failing the file", () => {
    const base = serializeChat(session());
    const withLine = (line: string) => base.replace("ogstack: chat\n", `ogstack: chat\n${line}\n`);
    for (const bad of [
      'cliSession: "not json"',
      `cliSession: ${JSON.stringify(JSON.stringify({ ...cli, kind: "other-cli" }))}`,
      `cliSession: ${JSON.stringify(JSON.stringify({ ...cli, count: -1 }))}`,
      `cliSession: ${JSON.stringify(JSON.stringify({ ...cli, id: "" }))}`,
    ]) {
      const back = parseChatFile(withLine(bad));
      expect(back).not.toBeNull();
      expect(back!.cliSession).toBeUndefined();
      expect(back!.messages).toHaveLength(2);
    }
  });

  it("merge keeps the newer side's session when no messages were added from the other side", () => {
    const local = session({ updatedAt: 5, cliSession: cli });
    const remote = session({ updatedAt: 3 });
    expect(mergeSessions(local, remote).cliSession).toEqual(cli);
  });

  it("merge drops the session when the other side brought in messages it does not hold", () => {
    const local = session({ updatedAt: 5, cliSession: cli });
    const remote = session({
      updatedAt: 3,
      messages: [...session().messages, { role: "user", content: "from another device", timestamp: 12 }],
    });
    const merged = mergeSessions(local, remote);
    expect(merged.messages).toHaveLength(3);
    expect(merged.cliSession).toBeUndefined();
  });
});

describe("ChatStore.setCliSession / addMessage with a cliSession", () => {
  it("stores and clears it, and an assistant message can carry it in the same write", async () => {
    const store = makeStore(new App());
    const s = await store.createSession("a.md", "a");
    await store.setCliSession(s.id, cli);
    expect(store.getSession(s.id)!.cliSession).toEqual(cli);
    await store.setCliSession(s.id, undefined);
    expect(store.getSession(s.id)!.cliSession).toBeUndefined();
    await store.addMessage(s.id, "user", "q");
    await store.addMessage(s.id, "assistant", "a", undefined, { cliSession: cli, timestamp: 4242 });
    const after = store.getSession(s.id)!;
    expect(after.cliSession).toEqual(cli);
    expect(after.messages[1].timestamp).toBe(4242);
    await store.addMessage(s.id, "assistant", "b", undefined, { cliSession: null });
    expect(store.getSession(s.id)!.cliSession).toBeUndefined();
  });
});
