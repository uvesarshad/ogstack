# Chat Storage System

> Scope: Persistent Markdown-sidecar storage, frontmatter syntax, message delimiters, and migrations.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-11

## Overview
ogstack stores user conversation histories entirely inside the active Obsidian vault, using a localized markdown-sidecar system managed by ChatStore. Instead of serializing chats into a single massive JSON file or external database, each chat session is written as an individual markdown file. This ensures rapid loading, search visibility, and seamless synchronization.

## Sidecar File Structure
Each chat session is stored inside the vault at the path: _agent/chats/slug__sessionId.md. The file format is structured into a YAML metadata header and a serialized HTML-comment delimited message body.

## YAML Frontmatter Metadata
The file starts and ends with triple hyphens, containing:
- ogstack: chat (identifies the file type for parser verification)
- id: A unique alphanumeric session identifier.
- notePath: The relative vault path of the active note linked to this chat.
- noteTitle: The basename title of the linked active note.
- createdAt: Epoch millisecond timestamp of session creation.
- updatedAt: Epoch millisecond timestamp of last message write.
- agentSkillName: Optional field storing the name of the sticky agent skill driving the conversation loop.
- skillName: Optional name of the skill the session was started with (bookkeeping, not stickiness).
- boundNotePath: Optional vault path of the note the session context is bound to when it differs from notePath.
- mentionedPaths: Optional list of @-mentioned vault paths, stored as a quoted JSON array string (survives the flat YAML parser).
- title: Optional user-visible chat title; any characters allowed (colons, quotes, newlines are escaped by the quoted-scalar writer).
- pinned: Optional, written as "true" only when pinned.
- followNote: Optional "true" or "false"; absent means the default behaviour of the caller.

All of the optional fields above are omitted when unset, so older files and older plugin builds still parse. The notePath value __ogstack_scratch__ (exported as SCRATCH_NOTE_PATH from chat-store.ts) marks a chat with no note.

## Message Delimiter Syntax
Messages are separated using custom HTML comments:
- Delimiter: Starts with comment tags: ogstack:msg role=user time=timestamp or role=assistant, immediately followed by a newline.
- Tool Calls block: For assistant turns that perform agentic tool loops, a tools block is appended directly after the message header comment: ogstack:tools, containing a serialized JSON array of tool calls (with id, name, input, output, and isError fields), wrapped in comment tags.
- Meta comment: When a message has a status or errorText, an ogstack:meta comment holding one line of JSON follows the header (before any tools block), for example ogstack:meta {"status":"error","errorText":"..."}. status is one of ok, error, partial, stopped; unknown values are ignored on read. The characters < and > inside the JSON are written as unicode escapes so the text can never close the comment. Messages without the comment are treated as status ok.
- Message Content: The raw markdown content of the user prompt or assistant response follows, ending with a newline.

## Replay Filter
getMessagesForReplay(session) (exported function, also a ChatStore method) returns the messages that may be sent back to a provider on the next turn. It drops any message with status error, any partial message with empty content, and any assistant message whose content is empty or whitespace. Stopped and non-empty partial messages are kept. It never mutates the session.

AGENT NOTE: Build provider history through getMessagesForReplay, not session.messages, so failed turns do not poison later requests.

## Migration Process
To handle upgrades from v1.0 configuration files, ChatStore implements a migration checker during setup:
- Legacy Data Probe: Scans Obsidian's settings file data.json for the deprecated chatSessions array.
- File Creation: For each legacy session, the store serializes the conversation state, writes the output sidecar markdown file to _agent/chats/, and logs the migration.
- Clean Up: Deletes the chatSessions key from data.json and calls plugin.saveData to shrink the configuration file and protect system memory.

## Parallel Scan Performance
To prevent slow startup times in vaults containing hundreds of conversations, ChatStore scans the chats directory and runs read operations in parallel using Promise.allSettled, avoiding blocking the main thread.

## Update Triggers
- When the YAML frontmatter schema or serialization format changes in chat-store.ts.
- When message delimiters or tool call comment wrappers are modified.
- When directory paths or migration steps are altered.

AGENT UPDATE: update docs/api/storage.md when serialization formats, comment tags, or folder directories change.

## Related Docs
- docs/overview.md — General tech stack.
- docs/state/app-state.md — State management wrappers.
- docs/modules/ui-system.md — Incremental DOM modifications.
