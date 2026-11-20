# Context Engine

> Scope: Vault note graph traversal, scoring, budget filling, Scout re-ranking, @mentions, privacy gate and XML framing.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
The Context Engine gathers knowledge from the user's vault relative to their open note, scores candidates, fills a token budget lazily (truncating, never silently dropping), optionally re-ranks with a cheap "scout" LLM, and renders everything as defanged XML for the system prompt.

Files: `src/context-builder.ts` (graph, scoring, budget, format), `src/context-scout.ts` (Scout + re-fill), `src/mention-resolver.ts` (`[[mentions]]`), `src/privacy.ts` (exclusion gate, frozen contract owned elsewhere).

## Public API
- `buildVaultContext(app, activeFile, settings, maxDepthOverride = 3, maxTokensOverride?, options?)` returns `VaultContext | null`. `options` (`BuildContextOptions`): `liveText` (editor text preferred over disk), `selection` (emits `<selection>`), `includeBacklinks`, `includeTags`, `includeFolderSiblings`, `reservedTokens`, `signal`, `now` (tests). Aborting throws an `AbortError`.
- `formatVaultContext(ctx)`: renders `<active-note>`, `<selection>`, `<context>` blocks and `<omitted-notes>`.
- `contextStalenessKey(app, file)`: cheap key (open note path+mtime+size, hash of direct links with counts and their mtimes). No file reads. Also stored on `ctx.staleKey`.
- `estimateTokens`, `truncateToTokens`, `extractSubpath`, `scoreCandidate`, `fillLinkedNotes`, `readNoteText`, `clearContextCache`, `escapeForFraming`, `escapeAttr`, `injectVaultContext`, `VAULT_CONTEXT_PLACEHOLDER`.
- `scoutContext(candidates, ctx, app, settings, options?: ScoutOptions)`, `applyScoutResults(ctx, results, threshold)` (sync), `refillWithScoutResults(ctx, results, app, threshold, {signal})` (async, re-fills the budget).
- `resolveMentionsDetailed(text, app, opts?)` returns `{block, resolved[], unresolved[], excluded[], skipped[]}`; `resolveMentions(text, app, opts?)` returns the block string.

`VaultContext` extra fields (all optional so old literals still compile): `included`, `dropped` (budget ran out), `truncated`, `omitted` (too large / unreadable), each `{path,title,tokens,reason}`; `budget {limit,used,remaining}`, `linkedBudget`, `excludedCount`, `capped`, `selection`, `staleKey`, `activeNote.truncated|excluded`, per-note `truncated`, `tokens`, `backlink`, `via`, `section`. `via` (`'link'|'backlink'|'tag'|'folder'`, additive) says why a note was a candidate; it is on `LinkedNote`, `ScoredFile`, `NoteRef` (included/dropped/omitted) and `FillItem`. `ScoredFile.sharedTags` is set for tag candidates.

## Token budget (A3, A64)
- The budget is what the caller passes (`maxTokensOverride`, else `settings.maxTokens`). No hidden clamp and no safety factor; callers subtract their own needs via `reservedTokens`.
- Everything counts: open note + selection + each note body + a 30-token frame overhead per `<context>` + a small reserve (max 200) for `<omitted-notes>`.
- Open note is capped to 60% of what is left when there are linked notes (100% when none); selection to 25%.
- A linked note that does not fit is truncated (max 40% of the budget per note, minimum 60 tokens) with a visible marker `[… truncated: ~N of ~M tokens shown …]`; later smaller notes may still fit (skip-ahead). When under ~90 tokens remain the rest are listed as dropped without being read.
- `estimateTokens`: ASCII 1/4 token per char (unchanged); CJK, kana, Hangul, full-width 1 token per char; other non-ASCII scripts 1/2; emoji/astral pairs 2. Truncation never splits a surrogate pair and prefers a line break.
- `<omitted-notes>` lists dropped + omitted notes (path and reason, max 20, then "and N more"), a count (never paths) of notes withheld by privacy, and a line when the node cap stopped traversal. It tells the model to say it lacks them.

## Graph traversal (A23, A25, A60)
- Breadth-first over `metadataCache.resolvedLinks`, forward links, up to the skill's `max_depth` (ceiling 5). Optional backlinks (inverted `resolvedLinks`, depth 1, `backlink="true"`) when `includeBacklinks`; cost is O(links in vault) per build, so opt in.
- Optional tag and folder-sibling candidates (opt-in, both depth-1 pseudo-candidates like backlinks, skipped when `max_depth` is 0):
  - `includeTags`: every markdown note sharing at least one tag with the open note. Tags come from `metadataCache.getFileCache` (inline `cache.tags` plus frontmatter `tags`/`tag` as a list or a comma/space separated string), lowercased, `#` stripped, exact match only (no parent-tag expansion). Score uses the number of shared tags (capped at 5) in place of the link count. Cost is O(markdown files in vault) per build, so opt in. The open note's tags are read from the cache, not from `liveText`.
  - `includeFolderSiblings`: markdown notes in the same folder (not subfolders; vault root counts as a folder). Scored as if at depth 2 (`SIBLING_DEPTH_EQUIVALENT`), so a real link or tag match always outranks a neighbour.
  - Order of discovery: links/backlinks first, then tags (most shared first), then siblings (newest first). A note is only ever added once (`visited`), so link > backlink > tag > folder. All of them share the privacy gate (excluded notes counted in `excludedCount`, never read, never listed), the 200-node cap (`capped` only when a real candidate was left out), the 1 MB rule and lazy budgeted reading.
  - `dropped`/`omitted` reasons for these carry the origin, e.g. `token budget exhausted; via tag`. `<context>` blocks get `via="tag"` / `via="folder"` (link/backlink output unchanged).
- Only `.md` and `.txt` files are followed (images/PDFs never count against the cap or get read).
- Node cap 200 in BFS order. The "capped at 200 notes" notice fires at most once per build and only if a real candidate was beyond the cap (`ctx.capped`).
- Reads are lazy: candidates are sorted by score, read in order, and reading stops when the budget is spent. `stat.size` is checked first; files over 1 MB are listed as omitted and never read. A per-App cache of file text keyed by path+mtime+size avoids re-reading unchanged notes every turn.
- Heading/block links: if the open note links `[[Note#Heading]]` or `[[Note#^id]]` (read from `getFileCache(active).links/embeds`, resolved with `getFirstLinkpathDest`) and never links the whole note, only that section/block is included (`section="..."`). Missing section falls back to the whole note. Parsing ignores headings inside code fences.

## Scoring (A62)
`score = 0.55 * (1/depth) + 0.20 * min(1, ln(1+links)/ln 6) + 0.25 * exp(-ageDays/decayDays)`, clamped to [0,1]. `links` = how many times the traversed set links to the note (each source capped at 3). Recency is deliberately the weakest signal: sync tools and git reset mtime, so a missing mtime scores a neutral 0.3, future mtimes count as fresh, and a depth-1 note edited long ago still beats a depth-2 note edited today. Ties break by path, so output is deterministic.

## Scout (A20, A21)
- Candidates: top 50 by metadata score. Previews are the first 200 chars of the body (YAML frontmatter skipped, whitespace flattened, framing tags defanged). Candidates not in context are read through the same cache. An excluded open note is never sent (Scout returns null).
- Provider: `getScoutProvider(settings, cwd, app.vault.configDir)`. A null/undefined provider means "no usable scout model" and skips silently (no call, no failure). A throw while creating it is reported via `onFailure`.
- CLI scouts (A15): they run as a side call (purpose `side`: no tools, no saved CLI session). A scout that only inherits a CLI main provider runs only when `scoutModel` is set; an explicitly chosen CLI `scoutProvider` runs even with a blank model (the model `resolveScoutTarget` picks, else the CLI's own default).
- Cancellation: one `AbortController` covers the timeout (8 s; 30 s for a CLI scout, `CLI_SCOUT_TIMEOUT_MS`, since a CLI cold start can take longer) and the caller's `signal`; its signal is passed to `provider.stream({signal, onStop})`. The race also resolves on abort, so a provider that ignores the signal cannot hang the build, and the stream promise has a no-op catch so a late rejection is never unhandled.
- `onFailure(reason)` is called at most once (timeout, provider error, empty or unparseable output). A caller abort is silent. Returns null on any failure (caller falls back to metadata scores).
- Parsing: scores are coerced from numeric strings, non-finite dropped, clamped to [0,1]; paths are matched on a normalised key (NFC, `\` to `/`, leading `./` and `/` stripped, lowercase).
- Applying: `applyScoutResults` keeps content for contexts built by `buildVaultContext` (nothing to free) and only re-scores/annotates/sorts. `refillWithScoutResults` re-runs the budget fill by final score: Scout score where present, else metadata score; notes scoring below the threshold (0.5) are low priority and keep full content if it fits, otherwise collapse to their one-line annotation (`summary-only`), otherwise are dropped. Legacy contexts without a budget keep the old threshold behaviour.

## Mentions (A5, A24, A32)
- `[[Note]]`, `[[folder/Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `[[Note#^id]]`, `[[#Heading]]` (needs `opts.sourcePath`). Resolution uses `metadataCache.getFirstLinkpathDest(link, sourcePath)` so duplicate basenames and folder paths behave like the editor; no vault scan (a one-off index is built per call only if that API is missing, e.g. old mocks).
- A subpath returns just that section/block (falls back to the whole note). Same note+section is included once.
- Shared token budget (default 4000) split fairly with leftover flowing to later mentions; over-budget notes are truncated with the marker. Mentions that got no budget are in `skipped`.
- `<mentioned-note title path [section] [truncated]>`; title/path are attribute-escaped; content is defanged. Unresolved, non-md and unreadable targets are in `unresolved`; privacy-excluded ones in `excluded` (content never read).

## Privacy (A32)
`isExcluded(app, file, settings)` from `src/privacy.ts` (folders in `settings.excludeFolders`, or frontmatter key `settings.excludeFrontmatterKey`) is applied to linked notes (not read and not traversed through; counted in `excludedCount`), mentions, and the open note. An excluded open note yields `activeNote.excluded` with a placeholder, no links, no selection/liveText and is never sent to Scout.

## Framing defence (A63)
`escapeForFraming` rewrites the `<` of `context`, `active-note`, `mentioned-note`, `selection`, `omitted-notes` and `ask` tags, open or close, any case, with optional whitespace or zero-width characters (`< /context>`, `</ context>`, `<ASK>`). Lookalikes (`<contextual>`, `<asker>`), `<br>`, `<details>` and `<user@x.com>` are untouched. Attributes go through `escapeAttr` (`& " < >` and newlines). Every `<context>`, `<active-note>` and `<mentioned-note>` carries the vault-relative `path`.

## Callers
- Chat turns (src/chat/prompt-builder.ts, run by turn-runner.ts): rebuild the context every turn with the budget limited by the model window, pass `liveText`, `selection` and the three include flags, reserve the mention tokens, run Scout only for skill chats (`refillWithScoutResults`, results cached per session by skill plus `staleKey`, failures surfaced as a warning), and call `resolveMentionsDetailed` for the session's remembered mention paths (half the note budget when a note is open). The context panel preview (`previewTurnContext`) runs the same builder without Scout.
- The auto-insert skill runner (src/skill-runner.ts) builds context from the live editor text and selection and runs Scout; it does not resolve mentions.

## Update Triggers
- BFS limits, scoring weights, token estimate or truncation constants change.
- Scout prompt, preview size, timeout or fill policy change.
- Privacy gate, framing tag list or XML attribute set change.

AGENT NOTE: `via` is lost if `refillWithScoutResults` (src/context-scout.ts) does not copy `c.via` into its `FillItem`s; keep it passing `via: c.via`.
AGENT NOTE: the budget is the caller's number; do not re-introduce clamps or fractions inside `buildVaultContext`.
AGENT AVOID: reading all candidates before budgeting, or listing excluded note paths anywhere the model can see.
AGENT UPDATE: update docs/modules/context-engine.md when BFS, scoring, Scout, mentions, privacy or escaping change.

## Related Docs
- docs/overview.md — Central index.
- docs/architecture/data-flow.md — High-level pipeline.
- docs/modules/skill-system.md — Loading skills.
