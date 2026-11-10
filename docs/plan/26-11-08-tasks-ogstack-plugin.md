> Source audit: [26-11-08-audit-ogstack-plugin](./26-11-08-audit-ogstack-plugin.md)
> Updated: 26-11-11 · 124/125 done

# Tasks: ogstack plugin

Tasks are in severity order. `[live]` marks items that need a check in a running Obsidian or with a real API key before or after the fix; the audit entry has the detail.

## P0 · broken / at risk

- [x] **(A1, P0)** Sending re-binds the chat to the open note's newest conversation. Fix: bind each window to an explicit session id. Call `ensureSession` only when none is set, or in follow-the-note mode on note change. Re-sync in `show()`. Use one shared scratch constant.
- [x] **(A2, P0)** Skill/agent prompt state lives on the window, not the conversation. Fix: persist `skillName`/`agentSkillName` and the bound note on the session. Rebuild (or cache keyed by session + note + note mtime) the system prompt on every send from persisted state. Never trust window fields.
- [x] **(A3, P0)** Plain chat gets ~3,200 tokens of notes and silently drops linked notes. Fix: honour the slider for chat (or add a separate chat budget). Truncate notes with a marker instead of dropping them, cap the open note, and add an `<omitted-notes>` list so the model can say what it lacks.
- [x] **(A4, P0)** Note context is frozen at the first message; edits are never seen. Fix: rebuild per turn (it is re-sent every turn anyway), or keep a cheap staleness key (active-note mtime + link signature) and rebuild when it changes.
- [x] **(A5, P0)** `[[mentions]]` are forgotten after one reply and ignored in agent chats. Fix: keep a per-session set of mentioned paths and re-inject them, fresh, every turn (within budget). Resolve mentions on the agent path too.
- [x] **(A6, P0)** Empty assistant replies are saved and replayed. Fix: don't persist empty assistant turns, or persist them with a flag and skip them on replay. Treat a stream `error` event or a missing `message_stop` as an error.
- [x] **(A7, P0)** Compaction can permanently erase history and leaves an invalid turn order. Fix: refuse to replace on an empty or too-short summary. Keep the pre-compaction file as a backup. Store the summary as a user-role context turn or prepend a synthetic user turn. Reset state in `finally`.
- [ ] **(A8, P0)** [live] Claude API calls may be blocked by CORS. Fix: test once with a real key. If blocked, add the header (and consider a non-streaming `requestUrl` fallback). Check x.ai the same way.
  - Status 26-11-11: code fix landed (browser-access header on all Claude calls; automatic `requestUrl` fallback when a call is blocked). Not verified live. To close: in Obsidian open Settings → ogstack → pick Claude, add your key, press **Test connection**, then send one chat message. If it replies, tick this box (the Connection line in settings shows 'streaming' or 'compatibility (non-streaming)'). Repeat for x.ai/Grok if you use it.

## P1 · should fix

- [x] **(A9, P1)** Stop doesn't cancel; Stop/double-send races corrupt stored turns. Fix: add `signal` to `LLMRequest` and thread it into all providers. Keep per-turn buffers local. Add a per-session in-flight lock at the top of `handleSend`. Keep "streaming" until the loop actually exits.
- [x] **(A10, P1)** Agent follow-ups lose everything earlier tool calls read. Fix: rebuild tool blocks from stored `toolCalls` (truncated), or inject a "notes already read: …" line.
- [x] **(A11, P1)** Skills without `{{VAULT_CONTEXT}}` get no note context. Fix: if the placeholder is missing, append the context block.
- [x] **(A12, P1)** Ollama silently truncates the prompt (no `num_ctx`). Fix: send `num_ctx` sized to the estimate, and surface error lines.
- [x] **(A13, P1)** Fixed 120 s timeout cuts long replies and discards them. Fix: idle timeout reset per chunk plus a generous total cap. Persist partial text with an error marker.
- [x] **(A14, P1)** Failed turns leave a dangling message, vanishing error, no retry. Fix: persist an error placeholder (skipped on replay) or roll back the user message. Add Retry/Regenerate, and map status codes to plain language.
- [x] **(A15, P1)** No history budgeting; compaction is manual and miscounts. Fix: budget history to the model window (drop or summarize the oldest turns automatically), and count the system prompt.
- [x] **(A16, P1)** ASK questions hidden in agent chats and after reload. Fix: derive the "waiting for answer" state from the last stored message. Route ASK answers through the same dispatcher as send. Hide partial tags while streaming.
- [x] **(A17, P1)** Leaving the sidebar chat mid-reply kills and truncates it. Fix: let the turn finish in the background, or mark truncated messages.
- [x] **(A18, P1)** Renaming or deleting a note strands its chats. Fix: update `notePath`/`noteTitle` on vault rename, and offer cleanup on delete.
- [x] **(A19, P1)** Chat store never reloads; synced/edited chats get overwritten. Fix: watch `_agent/chats`, compare mtime before writing, and queue writes per session.
- [x] **(A20, P1)** Default Scout config fails silently on every skill run. Fix: pick a scout model per provider (or keep Scout off unless configured), cancel on timeout, show a one-time notice on failure.
- [x] **(A21, P1)** Scout can't rescue dropped notes and hides content it scores low. Fix: score candidates before the budget fill, then fill by final score. Hide content only when the budget requires it.
- [x] **(A22, P1)** `$` patterns in notes corrupt the skill prompt. Fix: use a function replacer `() => vaultStr`.
- [x] **(A23, P1)** Images/PDFs are read as text into context. Fix: restrict to `.md` (optionally canvas/txt).
- [x] **(A24, P1)** Many `[[mention]]` forms silently fail; no size cap or feedback. Fix: resolve with `metadataCache.getFirstLinkpathDest`, strip `#…`, enforce a budget, and show unresolved mentions in the UI.
- [x] **(A25, P1)** Context build reads up to 200 files before budgeting. Fix: sort by score, read lazily in order and stop at the budget, and check `stat.size` first.
- [x] **(A26, P1)** Sticky agent chat is unusable on non-Claude providers. Fix: fall back to plain chat for that turn (or clear stickiness with a notice). Include `gemini-cli`.
- [x] **(A27, P1)** Slash-command arguments dropped; popup hijacks Enter. Fix: pass the remainder as the skill's user message and store the full text. Limit the popup to line start, and accept with Tab/arrow.
- [x] **(A28, P1)** UI gets stuck in "streaming" with input disabled. Fix: use a separate "busy" state reset in `finally`, and make `setDone` set "done".
- [x] **(A29, P1)** A failed save makes the typed message vanish silently. Fix: wrap the send, restore the input on error, and show a Notice.
- [x] **(A30, P1)** Silent truncation: 4096 output cap, stop reasons and stream errors ignored. Fix: make output tokens configurable, and show a visible warning on `max_tokens`, `error` or missing stop.
- [x] **(A31, P1)** Nothing shows which notes, model or skill are in play. Fix: add a "Context: A + N linked, M dropped, K mentions" chip with a list and refresh, plus a provider/model chip and expandable tool details.
- [x] **(A32, P1)** Notes go to cloud providers with no notice or exclusions. Fix: add an exclude-folders/frontmatter setting (honoured by context, mentions and tools), a one-time disclosure for cloud providers, and a "sent" chip (A31).
- [x] **(A33, P1)** First-run settings race wipes flags and can erase the API key. Fix: keep the flags in the single settings object and route every write through one serialized `saveSettings`. Set the welcome flag in `onClose`.
- [x] **(A34, P1)** One API key and model shared across all providers. Fix: keep a key and model per provider, and warn on a model/provider mismatch.
- [x] **(A35, P1)** Inline output can be written into the wrong note. Fix: capture the file/view once, and stop (with a notice) if it changes.
- [x] **(A36, P1)** Auto-insert path reports provider errors as "done". Fix: catch only the editor-gone case, rethrow provider errors, and create the note lazily.
- [x] **(A37, P1)** Auto-insert skills reject CLI-provider users. Fix: share one credentials helper.
- [x] **(A38, P1)** Streaming forces scroll on every token, then flickers. Fix: stick to the bottom only when already near it, finalize the bubble in place, and append incrementally.
- [x] **(A39, P1)** Escape-to-stop unreachable; focus lost after every reply. Fix: use `readOnly`, add a container-level Escape handler, and refocus on done/error.
- [x] **(A40, P1)** Enter sends mid-IME composition. Fix: return early on `e.isComposing || keyCode === 229`.
- [x] **(A41, P1)** Focus is invisible; hidden bar stays focusable. Fix: add a shared `:focus-visible` rule, and apply `inert`/`visibility:hidden` when hidden.
- [x] **(A42, P1)** Sidebar chat forced to ≥360 px (clips controls). Fix: in the embedded override, set `min-width:0; resize:none`, and collapse toolbar labels when narrow.
- [x] **(A43, P1)** Output-mode setting ignored; README promises in-note streaming. Fix: either honour `output` in the chat flow, or fix the copy and hide the setting.
- [x] **(A44, P1)** "Open in sidebar" doesn't open the chat. Fix: reuse the existing leaf, open the session there, and hide the bar.
- [x] **(A45, P1)** Past-chat management is thin; floating bar has none. Fix: auto-title from the first user message (editable), add search/filter, strip tags in previews, and add an undo toast.
- [x] **(A46, P1)** Manage-skills can't see nested (incl. auto-installed) skills. Fix: recurse to the loader's depth, group by source, add enable/disable, and use a single render function.
- [x] **(A47, P1)** Import modal: silent overwrite, unbounded scan. Fix: confirm before overwrite, cap with a Cancel button, preview declared tools, and show a live count.
- [x] **(A48, P1)** First launch silently installs ~50 skills from unpinned GitHub. Fix: make install opt-in, pin to a commit SHA with a manifest, or drop it.
- [x] **(A49, P1)** Prompt-injection exfiltration via rendered images. Fix: neutralize remote image/link targets in assistant output, and add excluded folders for tools and context.
- [x] **(A50, P1)** Agent write tools accept any path. Fix: allow writes only to configured folders and `.md` files; reject `..`, dot and `_agent` paths; add a diff confirmation and a snapshot.
- [x] **(A51, P1)** CLI providers bypass the write gate. Fix: pass explicit read-only permission flags per CLI, scrub the environment, and document the boundary.
- [x] **(A52, P1)** CLI provider: exit race, no timeout, can't cancel, stdin crash. Fix: finish on `close`, add a timeout plus kill on abort, attach a stdin error handler, and surface exit codes.
- [x] **(A53, P1)** CLI path validator rejects spaces and Windows paths. Fix: validate only NUL/newline/length, and run `.cmd` via `cmd.exe /d /s /c` with escaped arguments.
- [x] **(A54, P1)** YAML parser mis-reads `>-`, `|-` and list comments. Fix: accept `[|>][+-]?\d*`, strip comments in list items, and warn when the tool list resolves to empty.
- [x] **(A55, P1)** Release workflow and docs disagree; changelog claims false. Fix: pick one tag style, add typecheck and a version-sync check to the release job, and correct the changelog.

## P2 · nice to have

- [x] **(A56, P2)** Chat-file delimiter in content splits a message on reload. Fix: escape the marker on write.
- [x] **(A57, P2)** Empty sessions pile up; one global scratch thread. Fix: create the session lazily on first message, and allow multiple scratch chats.
- [x] **(A58, P2)** Full tool outputs stored inside chat files. Fix: truncate stored outputs or keep them in a side file.
- [x] **(A59, P2)** CLI transcript format and Codex output gaps.
- [x] **(A60, P2)** Only outgoing links are followed. Fix: add backlinks (invert `resolvedLinks`) and section extraction.
- [x] **(A61, P2)** Live editor text and selection are ignored. Fix: prefer the editor value, and add a `<selection>` block.
- [x] **(A62, P2)** Relevance scoring formula is weak.
- [x] **(A63, P2)** Context titles omit paths; framing is minimal.
- [x] **(A64, P2)** Token estimate is wrong for CJK/emoji.
- [x] **(A65, P2)** No prompt caching; agent loop cost grows quadratically. Fix: cache the system prompt and tools, cap cumulative tool output, show usage.
- [x] **(A66, P2)** Agent tool allow-list not enforced; inputs unvalidated. Fix: reject names outside the resolved list and require string `content`.
- [x] **(A67, P2)** Retry policy is narrow.
- [x] **(A68, P2)** Hard-coded, likely stale model defaults.
- [x] **(A69, P2)** Gemini key in URL query string. Fix: use the `x-goog-api-key` header and `encodeURIComponent`.
- [x] **(A70, P2)** API keys stored in plaintext; saved per keystroke. Fix: use secret storage when available, and debounce saves.
- [x] **(A71, P2)** Stream-parser edge cases, copy-pasted five times. Fix: one shared reader with signal, idle timeout and error events.
- [x] **(A72, P2)** `search_vault` / `list_notes` scale limits. Fix: use Obsidian's search/metadata index, sort by recency, paginate.
- [x] **(A73, P2)** Any vault rename reloads all skills.
- [x] **(A74, P2)** Startup does too much before layout is ready.
- [x] **(A75, P2)** Skill loader edge cases; `innerHTML` with skill names.
- [x] **(A76, P2)** Unknown provider value crashes the chat.
- [x] **(A77, P2)** Markdown renderer component never loaded/unloaded.
- [x] **(A78, P2)** Insert/Append navigates away from what you were reading.
- [x] **(A79, P2)** Floating bar geometry and z-index problems.
- [x] **(A80, P2)** Global shortcut listener overrides user hotkeys.
- [x] **(A81, P2)** Settings validation and wording gaps.
- [x] **(A82, P2)** Onboarding copy is inaccurate.
- [x] **(A83, P2)** Dead code, stale CSS and a 2.7 MB unused data file.
- [x] **(A84, P2)** Skill sync script disables TLS verification.
- [x] **(A85, P2)** Accessibility semantics, reduced motion, hit targets.
- [x] **(A86, P2)** Background streaming feedback is thin.
- [x] **(A87, P2)** Native `confirm()` and inconsistent error text.
- [x] **(A88, P2)** README, AGENTS.md and UI docs out of date.
- [x] **(A89, P2)** Build/config hygiene.
- [x] **(A90, P2)** Test coverage misses every P0 path.

## Suggested enhancements

- [x] Per-conversation "context chip": open note, N linked notes included / M dropped, mentions (with unresolved warnings), with a refresh button and a click-to-expand list.
- [x] Provider/model chip in the chat header, plus a per-run token/cost readout.
- [x] Retry, Regenerate and Edit-last-message, with partial and failed turns kept.
- [x] Chat history tools: auto-titles from the first message (editable), rename, search, pin, group by note, undo-delete toast, export all.
- [x] Session picker in the floating bar, plus "promote to sidebar" that opens the same session.
- [x] Selection-aware context ("rewrite this" uses the selected text), and heading/block-scoped extraction for `[[note#heading]]`.
- [x] Backlink-, tag- and folder-aware candidate notes. New agent tools: `get_backlinks`, `get_outgoing_links`, `get_tags`.
- [x] Exclude-folders / `private: true` frontmatter honoured by context, mentions and agent tools, plus a one-time disclosure for cloud providers.
- [x] Approval UX for agent writes: diff preview, per-folder allow list, automatic snapshot/undo, full tool-call inspector.
- [x] "Lint my skills" command: YAML issues, missing `{{VAULT_CONTEXT}}`, unknown tools, name collisions.
- [x] Provider health panel: list available models per provider (`/api/tags` for Ollama), show which model Scout will use, estimate tokens vs context window.
- [x] First-run checklist (add key → test → open chat) in the sidebar empty state, instead of a one-shot modal.
- [x] Rebuild note context per turn (or on note modify), cached by note mtime.
- [x] Truncate long notes with markers instead of dropping them whole; show remaining budget.
- [x] Re-inject mentioned notes every turn within budget.
- [x] Automatic history budgeting (summarize or drop the oldest turns), with a backup before any compaction.
- [x] Scout: per-provider default model, scoring before the budget fill, visible failure state, real cancellation.
- [x] Stick-to-bottom scrolling with a "jump to latest" pill; finalize the streaming bubble in place; throttled incremental markdown.
- [x] Per-provider API keys and model pickers.
- [x] Settings for send key (Enter vs Ctrl+Enter), hotkey display, bar position reset, and an "auto-insert replies" option.
- [x] Skill manager: recursive list, enable/disable, source/version, update-from-GitHub with a diff, collision prompts.
- [x] Accessibility pass: focus-visible tokens, `inert` when hidden, combobox semantics, live regions, 32 px targets.
- [x] Status-bar indicator that is clickable and signals done/error.
- [x] Code-block copy buttons in replies.
- [x] One shared streaming core (SSE/NDJSON reader with AbortSignal, idle timeout, error events, usage, final flush, one retry policy) so the five providers become thin request builders.
- [x] Native tool-calling adapters for OpenAI, Gemini, Grok and Ollama, so agent skills aren't Claude-only.
- [x] Per-skill `provider` / `model` / `max_output_tokens` frontmatter (already promised in CHANGELOG), plus a real output-token setting.
- [x] Prompt caching for the system prompt and tool definitions; per-run spend cap.
- [x] Use Obsidian's search/metadata index for `search_vault`.
- [x] Pinned-commit, opt-in skill installs with a manifest and hash list; replace the silent first-run download.
- [x] CLI providers: streaming JSON output modes, read-only permission presets, timeout/kill, Windows `.cmd` support, optional API fallback.
- [x] Secure key storage (Obsidian secret storage / OS keychain when available) and a sync-safe mode that keeps keys out of data.json.
- [x] Build/release: eslint with the Obsidian plugin rules, `typecheck` script, version-bump script covering manifest/package/versions/CHANGELOG, aligned tag style, pinned `obsidian` types, newer esbuild/vitest, removal of the 2.7 MB dead data file.
- [x] Integration tests with recorded SSE fixtures (chunk splits, error events, max_tokens), and chat-lifecycle tests (note switch, edit, reload, sidebar session select, stop/resend).
- [x] Mobile readiness: gate CLI providers behind `Platform.isDesktop` and make the HTTP providers CORS-safe (depends on A8).
