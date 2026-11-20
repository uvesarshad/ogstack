# Rendering Strategy

> Scope: Client rendering context, Electron environment integration, and caching layers.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-11

## Overview
ogstack operates entirely as a client-side (CSR) plugin inside the Obsidian desktop application. As Obsidian is an Electron app, ogstack runs in a hybrid browser-Node.js environment, allowing it to render directly to the user's screen using standard web technologies while invoking native system child processes and accessing the local file system.

## Hybrid Client Runtime
Because all code executes inside the local Obsidian application:
- UI components: HTML elements, textareas, and active editor layers are constructed dynamically through the browser DOM API. No server-side rendering (SSR), Static Site Generation (SSG), or Incremental Static Revalidation (ISR) is performed.
- Node.js APIs: the CLI provider (src/providers/cli/, spawn in run.ts, Node access in binary.ts) obtains `child_process` at call time through `require` / `window.require` (feature-detected, never imported at module load) to spawn the Claude, Codex and Gemini CLIs. The bundle keeps `obsidian`, `electron` and Node built-ins external. CLI providers are desktop only; the manifest sets `isDesktopOnly: true`, so the plugin does not load on mobile at all (docs/infra/environment.md, Mobile).
- Model output is untrusted: assistant markdown is rendered through the safe renderer (src/chat/render-safety.ts), which neutralises remote images and links (docs/modules/ui-system.md).
- Live reply: the streaming bubble re-renders markdown at most every 250 ms, and only that bubble; stored messages are reconciled, not rebuilt.

## Caching Strategy
- Vault Note Reads: note text is read with `app.vault.cachedRead`, lazily and in score order, stopping when the token budget is spent. A per-App cache keyed by path, mtime and size (`readNoteText`, LRU-capped) avoids re-reading unchanged notes on every turn; a missing mtime is never trusted. Files over 1 MB are listed as omitted and never read.
- Context staleness key: `contextStalenessKey` is a cheap signature (open note path/mtime/size plus its direct links) used to decide whether cached Scout results still apply; no file reads.
- Linked Note Cache: When traversing the vault note graph, the context engine reads from app.metadataCache.resolvedLinks. This holds pre-computed forward links for all files, allowing instant BFS note graph mapping without reading note content.
- Chat Store Memory Cache: chat sessions are loaded into memory once the workspace is ready (not during `onload`) and kept in sync with the markdown files in `_agent/chats/` through vault events, so switching chats is instant. Per-session context reports, run info and tool metadata live in memory only and are not written to chat files.
- Scout results are cached per session, keyed by skill plus staleness key.

## Update Triggers
- When the rendering wrapper shifts from pure DOM to a UI framework (such as React or Svelte).
- When new caching rules or metadata caches are added to context-builder.ts.
- When native Node.js integrations are changed or disabled.
- When the render pipeline for model output changes (src/chat/render-safety.ts).

AGENT UPDATE: update docs/architecture/rendering-strategy.md when rendering models or cache architectures change.

## Related Docs
- docs/overview.md — Tech stack.
- docs/architecture/data-flow.md — Data piping.
