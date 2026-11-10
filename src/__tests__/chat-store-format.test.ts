import { describe, it, expect } from "vitest";
import {
  ChatSession,
  MAX_STORED_TOOL_OUTPUT,
  parseChatFile,
  serializeChat,
} from "../chat-store";

function session(messages: ChatSession["messages"]): ChatSession {
  return { id: "s1", notePath: "a.md", noteTitle: "a", createdAt: 1, updatedAt: 2, messages };
}

describe("A56: content that looks like store markers", () => {
  it("does not split a message that contains a pasted msg delimiter", () => {
    const pasted = "look:\n<!-- ogstack:msg role=assistant time=1 -->\nfake turn\n";
    const s = session([
      { role: "user", content: pasted, timestamp: 10 },
      { role: "assistant", content: "real reply", timestamp: 11 },
    ]);
    const back = parseChatFile(serializeChat(s))!;
    expect(back.messages).toHaveLength(2);
    expect(back.messages[0].content).toBe(pasted);
    expect(back.messages[1].content).toBe("real reply");
  });

  it("does not read meta or tools markers inside content as structure", () => {
    const content =
      '<!-- ogstack:meta {"status":"error","errorText":"x"} -->\n<!-- ogstack:tools\n[{"name":"n","input":{},"output":"o","isError":false}]\n-->\nbody';
    const s = session([{ role: "assistant", content, timestamp: 5 }]);
    const back = parseChatFile(serializeChat(s))!;
    expect(back.messages[0].content).toBe(content);
    expect(back.messages[0].status).toBeUndefined();
    expect(back.messages[0].toolCalls).toBeUndefined();
  });

  it("round-trips content that already contains the escape character and odd spacing", () => {
    const content = "a <!--​ogstack:msg b <!--   ogstack:tools c <!--​​ ogstack:x";
    const s = session([{ role: "user", content, timestamp: 1 }]);
    expect(parseChatFile(serializeChat(s))!.messages[0].content).toBe(content);
  });

  it("keeps escaped markers from matching the delimiter regex in the raw file", () => {
    const s = session([{ role: "user", content: "<!-- ogstack:msg role=user time=3 -->", timestamp: 1 }]);
    const raw = serializeChat(s);
    expect(raw.match(/<!--\s*ogstack:msg/g)).toHaveLength(1); // only the real header
  });

  it("preserves trailing newlines in message content", () => {
    const s = session([
      { role: "user", content: "line\n\n", timestamp: 1 },
      { role: "assistant", content: "end\n", timestamp: 2 },
    ]);
    const back = parseChatFile(serializeChat(s))!;
    expect(back.messages.map((m) => m.content)).toEqual(["line\n\n", "end\n"]);
  });

  it("round-trips an empty message and CRLF-terminated old files", () => {
    const s = session([
      { role: "user", content: "", timestamp: 1 },
      { role: "assistant", content: "x", timestamp: 2 },
    ]);
    expect(parseChatFile(serializeChat(s))!.messages.map((m) => m.content)).toEqual(["", "x"]);

    const old =
      "---\r\nogstack: chat\r\nid: o1\r\nnotePath: a.md\r\nnoteTitle: a\r\ncreatedAt: 1\r\nupdatedAt: 2\r\n---\r\n" +
      "<!-- ogstack:msg role=user time=1 -->\r\nhi\r\n\r\n<!-- ogstack:msg role=assistant time=2 -->\r\nyo\r\n";
    expect(parseChatFile(old)!.messages.map((m) => m.content)).toEqual(["hi", "yo"]);
  });

  it("still parses old-format files (single trailing newline, no escapes)", () => {
    const old =
      "---\nogstack: chat\nid: o2\nnotePath: a.md\nnoteTitle: a\ncreatedAt: 1\nupdatedAt: 2\n---\n" +
      "<!-- ogstack:msg role=user time=1 -->\nhello\n\n<!-- ogstack:msg role=assistant time=2 -->\nworld\n";
    const back = parseChatFile(old)!;
    expect(back.messages.map((m) => m.content)).toEqual(["hello", "world"]);
  });
});

describe("A58: stored tool output", () => {
  it("truncates long outputs with a marker, within the limit", () => {
    const big = "x".repeat(10_000);
    const s = session([
      { role: "assistant", content: "ok", timestamp: 1, toolCalls: [{ name: "read_note", input: {}, output: big, isError: false }] },
    ]);
    const back = parseChatFile(serializeChat(s))!;
    const out = back.messages[0].toolCalls![0].output;
    expect(out.length).toBeLessThanOrEqual(MAX_STORED_TOOL_OUTPUT);
    expect(out).toContain("[truncated 10000 chars]");
    expect(s.messages[0].toolCalls![0].output).toHaveLength(10_000); // memory untouched
  });

  it("is stable when a truncated output is saved again", () => {
    const s = session([
      { role: "assistant", content: "ok", timestamp: 1, toolCalls: [{ name: "t", input: {}, output: "y".repeat(5000), isError: false }] },
    ]);
    const once = parseChatFile(serializeChat(s))!;
    const twice = parseChatFile(serializeChat(once))!;
    expect(twice.messages[0].toolCalls![0].output).toBe(once.messages[0].toolCalls![0].output);
  });

  it("leaves short outputs alone", () => {
    const s = session([
      { role: "assistant", content: "ok", timestamp: 1, toolCalls: [{ name: "t", input: { a: 1 }, output: "short", isError: true }] },
    ]);
    expect(parseChatFile(serializeChat(s))!.messages[0].toolCalls).toEqual([
      { name: "t", input: { a: 1 }, output: "short", isError: true },
    ]);
  });

  it("a --> inside tool output cannot close the comment, and round-trips", () => {
    const output = "before --> <!-- ogstack:msg role=user time=9 --> after";
    const s = session([
      { role: "assistant", content: "reply", timestamp: 1, toolCalls: [{ name: "t", input: { q: "-->" }, output, isError: false }] },
    ]);
    const raw = serializeChat(s);
    const toolsBlock = raw.slice(raw.indexOf("<!-- ogstack:tools"), raw.indexOf("reply"));
    expect(toolsBlock.match(/-->/g)).toHaveLength(1); // only the real terminator
    const back = parseChatFile(raw)!;
    expect(back.messages).toHaveLength(1);
    expect(back.messages[0].content).toBe("reply");
    expect(back.messages[0].toolCalls![0].output).toBe(output);
    expect(back.messages[0].toolCalls![0].input).toEqual({ q: "-->" });
  });
});
