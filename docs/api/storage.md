# Chat Storage System

> Scope: Persistent Markdown-sidecar storage, frontmatter syntax, message delimiters, and migrations.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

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
- orphaned: Optional, written as "true" when the linked note was deleted (see Note Rename and Delete).
- cliSession: Optional Claude CLI session the chat continues (audit A7), stored as a quoted JSON object string: {kind, id, count, hash, ctxHash?}. kind is the CLI (claude-cli today), id the CLI's session id, count and hash describe the replayed history (roles and content, plus the skill prompt and turn mode) that session already holds, ctxHash the note context it last saw. Written with the assistant message of an ok or partial CLI turn (ChatStore.addMessage extra.cliSession; null clears) or by ChatStore.setCliSession(id, value | undefined). A malformed value or an unknown kind is ignored on read (the chat then starts a fresh CLI session). See docs/architecture/data-flow.md (CLI sessions).

All of the optional fields above are omitted when unset, so older files and older plugin builds still parse. The notePath value __ogstack_scratch__ (exported as SCRATCH_NOTE_PATH from chat-store.ts) marks a chat with no note.

## Message Delimiter Syntax
Messages are separated using custom HTML comments:
- Delimiter: Starts with comment tags: ogstack:msg role=user time=timestamp or role=assistant, immediately followed by a newline.
- Tool Calls block: For assistant turns that perform agentic tool loops, a tools block is appended directly after the message header comment: ogstack:tools, containing a serialized JSON array of tool calls (with id, name, input, output, and isError fields), wrapped in comment tags.
- Meta comment: When a message has a status, errorText or attachments, an ogstack:meta comment holding one line of JSON follows the header (before any tools block), for example ogstack:meta {"status":"error","errorText":"..."}. status is one of ok, error, partial, stopped; unknown values are ignored on read. The characters < and > inside the JSON are written as unicode escapes so the text can never close the comment. Messages without the comment are treated as status ok.
- Attachments (meta key `attachments`): images the user attached to a message, as a list of {path, mediaType, bytes} (ChatAttachment; ChatStore.addMessage extra.attachments). Only references are stored: the bytes live in vault files saved through the vault's binary API at _agent/attachments/<sessionId>/<time>-<n>.<ext> (src/chat/attachments.ts saveImageAttachments; session id characters outside A-Z, a-z, 0-9, _ and - become _). Malformed entries are dropped on read; older files and older builds simply have no key. On every turn the files are read back and base64-encoded (loadMessageImages); only paths under _agent/attachments/ with an image extension are read, so a hand-edited chat file cannot send another vault file. A missing file is left out with a warning. Deleting or compacting a chat leaves its attachment folder in place (remove it by hand); there is no automatic cleanup yet.
- Message Content: The raw markdown content of the user prompt or assistant response follows, ending with a newline.

### Escaping and trailing newlines
- Content: any "<!--" followed by optional whitespace and "ogstack:" inside message text gets a zero-width space (U+200B) inserted after "<!--" on write; extra ones are added when one is already present, and read removes exactly one. So a pasted delimiter, meta or tools marker can never split or restyle a message.
- Trailing newlines: only the structural newlines are stripped on read (one after the last message, two between messages), so newlines that belong to the content survive. Older files, written the same way, still parse.
- Tool outputs: output text is cut to 2000 characters (MAX_STORED_TOOL_OUTPUT, marker included) in the file as "...[truncated N chars]"; the in-memory copy stays full. "<" and ">" in the tools JSON are written as unicode escapes so "-->" in an output cannot close the comment. Old files with a raw "-->" in an output may still read badly.

## Replay Filter
getMessagesForReplay(session) (exported function, also a ChatStore method) returns the messages that may be sent back to a provider on the next turn. It drops any message with status error, any partial message with empty content, and any assistant message whose content is empty or whitespace. Stopped and non-empty partial messages are kept. It never mutates the session.

AGENT NOTE: Build provider history through getMessagesForReplay, not session.messages, so failed turns do not poison later requests.

## Outside Changes and Write Safety
- Per-session write queue: writes for one chat run one at a time, each serialising the newest in-memory state when it runs. A failed write rejects its caller but never blocks later ones.
- Before every write the store compares the file with what it last wrote or read (mtime as a fast path when the adapter has stat, content comparison as the authority). If the file changed outside:
  - normal write: the disk version is parsed and merged (union of messages matched by role and timestamp, local wins on the same message, metadata from the newer updatedAt) and the merged result is written. Nothing from another device is dropped. cliSession follows the metadata side, but is dropped when the merge added messages that side did not have (it no longer describes the history).
  - replaceSessionMessages (deliberate rewrite) or an unreadable file: the disk version is saved as backups/<file>.<timestamp>.conflict.md and then overwritten.
- Watcher: registerChatStoreEvents(plugin) (exported) registers vault create, modify, delete and rename listeners through plugin.registerEvent. Chat file events call ChatStore.reloadFromDisk(path) (single file; the echo of our own write is ignored; the session object is updated in place) or reloadFromDisk() (full rescan). Rescans never drop a session with a write in flight. The backups folder is ignored. The same helper routes note renames, deletes and creates to the note handlers below.
- Duplicate ids (sync conflict copies): all files with one id are merged into one session. The winner file (newest updatedAt, then most messages, then path order) receives later writes; the other files are left untouched.
- backupSession(id): waits for in-flight writes, copies the session file to _agent/chats/backups/<file>.<timestamp>.bak.md (folder created on demand, unique name per call, read back to verify) and returns the path, or null on any failure. Callers must refuse to proceed on null.

AGENT NOTE: Call registerChatStoreEvents(this) once from GStackPlugin.onload; without it the store never sees outside changes or note renames.

## Note Rename and Delete
- handleNoteRename(oldPath, newPath, newTitle): updates notePath, noteTitle, boundNotePath and mentionedPaths on matching sessions (folder renames move the prefix); a custom title is kept. The file name keeps its old slug; the id is the key.
- handleNoteDelete(path): flags matching sessions orphaned (never deletes). getOrphanedSessions() lists them and deleteOrphans() removes them; only call that from a user action. handleNoteCreate(path) clears the flag when the note returns.

## Chat Management Helpers
- Titles: setTitle(id, title) (blank clears), getDisplayTitle(session) = title, else first user message stripped to about 60 characters (not persisted), else note title. togglePin(id), searchSessions(query) (all terms, title and message text, case-insensitive), previewOf(session) (strips <ASK>, html, markdown).
- Sessions: getOrCreateSessionForFirstMessage(notePath, title, existingId) creates lazily; createScratchSession() allows many scratch chats; deleteEmptySessions(exceptId) is manual cleanup.
- Undo: deleteSession stays a hard delete. trashSession(id) deletes and returns a token; restoreSession(token) revives it within TRASH_TTL_MS (30 s, in memory only).
- exportAll() returns one markdown string with every chat, newest first.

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
- When the write queue, merge rules, escaping, watcher or backup behaviour change.

AGENT UPDATE: update docs/api/storage.md when serialization formats, comment tags, or folder directories change.

## Related Docs
- docs/overview.md — General tech stack.
- docs/state/app-state.md — State management wrappers.
- docs/modules/ui-system.md — Incremental DOM modifications.
