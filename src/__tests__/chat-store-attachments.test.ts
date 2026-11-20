// Image attachments in the chat file: stored in the per-message meta comment,
// round-tripped, validated on read, and old files stay valid.
import { describe, it, expect, vi } from "vitest";
import { App } from "obsidian";
import { ChatSession, ChatStore, parseChatFile, serializeChat } from "../chat-store";

function session(messages: ChatSession["messages"]): ChatSession {
  return { id: "s1", notePath: "a.md", noteTitle: "a", createdAt: 1, updatedAt: 2, messages };
}

const att = (n: number, mediaType = "image/png") => ({
  path: `_agent/attachments/s1/100-${n}.png`,
  mediaType,
  bytes: 1000 * n,
});

describe("chat file: attachments", () => {
  it("round-trips attachments on a user message", () => {
    const s = session([
      { role: "user", content: "what is in these?", timestamp: 10, attachments: [att(1), att(2, "image/jpeg")] },
      { role: "assistant", content: "two cats", timestamp: 11 },
    ]);
    const raw = serializeChat(s);
    expect(raw).toContain('<!-- ogstack:meta {"attachments":[{"path":"_agent/attachments/s1/100-1.png"');
    const back = parseChatFile(raw)!;
    expect(back.messages[0].attachments).toEqual([att(1), att(2, "image/jpeg")]);
    expect(back.messages[0].content).toBe("what is in these?");
    expect(back.messages[1].attachments).toBeUndefined();
    expect(serializeChat(back)).toBe(raw);
  });

  it("keeps status, errorText and attachments together in one meta comment", () => {
    const s = session([
      { role: "user", content: "q", timestamp: 1, attachments: [att(1)], status: "partial", errorText: "cut" },
    ]);
    const back = parseChatFile(serializeChat(s))!;
    expect(back.messages[0]).toMatchObject({ status: "partial", errorText: "cut", attachments: [att(1)] });
  });

  it("writes no meta for text-only messages (old format unchanged)", () => {
    const s = session([{ role: "user", content: "plain", timestamp: 1 }]);
    expect(serializeChat(s)).not.toContain("ogstack:meta");
  });

  it("reads old files without attachments", () => {
    const old =
      "---\nogstack: chat\nid: s1\nnotePath: a.md\nnoteTitle: a\ncreatedAt: 1\nupdatedAt: 2\n---\n" +
      '<!-- ogstack:msg role=user time=1 -->\nhi\n\n<!-- ogstack:msg role=assistant time=2 -->\n<!-- ogstack:meta {"status":"error","errorText":"x"} -->\n';
    const back = parseChatFile(old)!;
    expect(back.messages).toHaveLength(2);
    expect(back.messages[0].attachments).toBeUndefined();
    expect(back.messages[1].status).toBe("error");
  });

  it("drops malformed attachment entries and keeps the good ones", () => {
    const raw =
      "---\nogstack: chat\nid: s1\nnotePath: a.md\nnoteTitle: a\ncreatedAt: 1\nupdatedAt: 2\n---\n" +
      '<!-- ogstack:msg role=user time=1 -->\n<!-- ogstack:meta {"attachments":[{"path":"_agent/attachments/s1/1-1.png","mediaType":"image/png","bytes":5,"extra":1},{"path":7},"x",{"path":"p.png","mediaType":"image/png","bytes":-3}]} -->\nhi\n';
    const back = parseChatFile(raw)!;
    expect(back.messages[0].attachments).toEqual([
      { path: "_agent/attachments/s1/1-1.png", mediaType: "image/png", bytes: 5 },
      { path: "p.png", mediaType: "image/png", bytes: 0 },
    ]);
    expect(back.messages[0].content).toBe("hi");
  });

  it("an attachments value that is not a list is ignored", () => {
    const raw =
      "---\nogstack: chat\nid: s1\nnotePath: a.md\nnoteTitle: a\ncreatedAt: 1\nupdatedAt: 2\n---\n" +
      '<!-- ogstack:msg role=user time=1 -->\n<!-- ogstack:meta {"attachments":"nope"} -->\nhi\n';
    const back = parseChatFile(raw)!;
    expect(back.messages[0].attachments).toBeUndefined();
    expect(back.messages[0].content).toBe("hi");
  });
});

describe("ChatStore.addMessage with attachments", () => {
  it("stores copies of the attachments with the message and writes them to the file", async () => {
    const app = new App();
    const plugin = { app, loadData: vi.fn(async () => ({})), saveData: vi.fn(async () => undefined) };
    const store = new ChatStore(plugin as never);
    const s = await store.createSession("a.md", "a");
    const list = [att(1)];
    const msg = await store.addMessage(s.id, "user", "look", undefined, { attachments: list });
    expect(msg.attachments).toEqual(list);
    expect(msg.attachments![0]).not.toBe(list[0]);
    const writes = (app.vault.adapter.write as ReturnType<typeof vi.fn>).mock.calls;
    const last = writes[writes.length - 1][1] as string;
    expect(parseChatFile(last)!.messages[0].attachments).toEqual(list);
  });

  it("an empty attachment list adds nothing", async () => {
    const app = new App();
    const plugin = { app, loadData: vi.fn(async () => ({})), saveData: vi.fn(async () => undefined) };
    const store = new ChatStore(plugin as never);
    const s = await store.createSession("a.md", "a");
    const msg = await store.addMessage(s.id, "user", "look", undefined, { attachments: [] });
    expect(msg.attachments).toBeUndefined();
  });
});
