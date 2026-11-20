# LLM API Providers

> Scope: Streaming APIs, Server-Sent Events (SSE), tool-use pipelines, and secure shell-less CLI executors.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

## Overview
ogstack does not load heavyweight external SDKs. Instead, it interacts directly with artificial intelligence APIs using native browser fetch. LLM integrations are divided into streaming HTTP providers (claude, openai, gemini, grok, ollama) and local command-line interface (CLI) process adapters.

## Core Provider interface
All providers conform to the contract defined in provider-interface.ts.
- LLMMessage: `{role, content, images?}`. `images` (`LLMImage[]`: `{mediaType: image/png|jpeg|gif|webp, data}` with base64 data, no `data:` prefix) is read on user turns only; absent or empty means a text message serialised exactly as before. CLI providers never receive images (see Image attachments below).
- LLMRequest: System prompt, messages, and optional `signal`, `maxOutputTokens`, `onStop(StopInfo)`, `onUsage(UsageInfo)`.
- StopInfo.reason: `complete | max_tokens | error | aborted | unknown`. `onStop` fires once per request, including when the request throws.
- LLMProvider: Interface enforcing a `stream(request)` generator yielding text tokens.
- getProvider / getScoutProvider / `getProviderFor(settings, {provider?, model?}, cwd?)`: build the provider from settings (getProvider is getProviderFor with no override; a skill's frontmatter uses the override). Keys and models come from `getApiKey` / `getModel` (credentials.ts), so one provider's key is never sent to another. An unknown provider id throws `Unknown provider "x". Choose a provider in Settings → ogstack.`
- DEFAULT_MODELS (models.ts, re-exported from provider-interface.ts): default model per provider; CLI providers are "". `defaultScoutModel(provider)` is the cheap scout model ("" for CLI and Ollama).
- CLI providers need Obsidian Desktop: `getProvider`, `getProviderFor` and `getScoutProvider` throw a plain error on mobile (`isDesktop()` in platform.ts reads `Platform.isDesktop`; unknown means desktop). Whether a direct `fetch` from the mobile renderer is blocked by CORS is unverified live (audit A8); the transport fallback below makes it work either way. Node built-ins (`child_process`, `fs`, `path`) are never imported at module top level: cli.ts loads them lazily through `require` inside the functions that need them (esbuild treats built-ins as external), so the plugin loads on mobile. Guarded by lazy-node-imports.test.ts.
- Scout model order: `settings.scoutModel` (if set) -> `defaultScoutModel` -> the provider's main model. The old saved default `gemini-2.0-flash-lite` is ignored on a non-Gemini scout. A scout on its own provider uses `settings.scoutApiKey`.

## Shared stream core (stream-core.ts)
Every HTTP provider is a thin request builder plus a `parse(json)` function on top of `runTextStream`. The core owns:
- POST with bounded retry (see retry.ts), a fresh controller and timers per attempt.
- SSE and NDJSON framing: `data:` with or without a space, CRLF, lines split across chunks (including multi-byte characters), the final unterminated line flushed. `[DONE]` ends the stream.
- Malformed JSON is counted, not dropped silently: reported in the stop message, and a response with zero parseable frames throws.
- Abort: the caller's `request.signal` aborts the fetch and cancels the body reader (`reader.cancel()`) on abort, finish, error, or the consumer breaking out. Throws `ProviderAbortError` (name `AbortError`).
- Stop/usage: `onStop` and `onUsage` are called once. A stream that ends without a stop signal reports `unknown` (and throws if it produced no text). In-stream error events throw `ProviderStreamError` and report `error`.

AGENT NOTE: new providers should use `runTextStream`, never a hand-rolled reader loop.

## Transport (transport.ts, A8)
Every HTTP call (stream core, `fetchWithRetry` for Claude.complete and `listOllamaModels`, and the agent adapters through `openStream`) goes through `transportFetch`. Never call `fetch` directly in a provider.
- `fetch` first (true token-by-token streaming). If it rejects with a bare `TypeError` (no HTTP response, not an `AbortError`, caller not aborted: how a CORS block looks) and Obsidian's `requestUrl` exists, the same request is repeated once through `requestUrl` (`throw: false`, not subject to CORS) and wrapped in a standard `Response`, so the SSE/NDJSON parser is unchanged.
- Trade-off: `requestUrl` returns the whole body at once, so in this "compatibility (non-streaming)" mode the reply appears in one piece instead of incrementally. Stop still works (the wait is raced against the abort signal) but cannot cancel the request on the wire.
- The choice is remembered per origin for the session (module-level map). `getTransportMode(urlOrOrigin)` returns `'streaming'` or `'compatibility (non-streaming)'` (for the settings health panel); `resetTransportCache()` clears it (tests).
- No ping-pong: one fetch plus at most one requestUrl per attempt; the origin is cached only when requestUrl got an answer. If both fail, the original network error surfaces and the retry policy applies as before. HTTP error statuses (also via requestUrl) stay typed (`ProviderHttpError`), aborts stay `ProviderAbortError`, timeouts `ProviderTimeoutError`. The idle timer is paused while a requestUrl call is in flight (nothing can arrive early); the total cap still applies.
- Unverified live: whether Obsidian's renderer actually blocks direct calls, and how `requestUrl` behaves with each provider's real endpoint.
- The settings health panel shows each provider's current transport as a "Connection" line ("streaming" or "compatibility (non-streaming)") and offers a "Retry streaming" button that clears the remembered choice (`resetTransportCache()`).


## Cloud API Providers
- ClaudeProvider (claude.ts): `stream()` plus `streamWithTools(system, messages, tools, signal?)` for the agent loop. Tool input arrives as `input_json_delta` chunks that are re-assembled at `content_block_stop`. Events: `text`, `tool_use`, `usage`, `error`, `stop`. A tool call cut off mid-JSON, an in-stream error (e.g. `overloaded_error`) and a stream with no `message_stop` all arrive as `{type:"error"}` with no `stop` after them. `max_tokens` = `request.maxOutputTokens ?? opts.maxOutputTokens ?? 8192` on every path. The system prompt and the last tool definition carry `cache_control: ephemeral`; cache read/write token counts come back as usage. All requests send `anthropic-dangerous-direct-browser-access: true`.
- OpenAIProvider / GrokProvider: chat-completions SSE (shared parser in openai.ts). `finish_reason` maps to StopInfo; `stream_options.include_usage` requests usage. `content_filter` is an error. No output cap is sent (model limits differ; see AGENT AVOID).
- GeminiProvider: key in the `x-goog-api-key` header, model name `encodeURIComponent`-ed. Reads every part of a candidate (skipping `thought` parts). A blocked prompt, a SAFETY-type finish reason, or an empty reply is an error.
- OllamaProvider: NDJSON. Sends `options.num_ctx` = estimated prompt tokens (chars / 3) + 2048 reserve, rounded up to 1024, clamped to 4096..32768 (override via constructor `minContext` / `maxContext`); `num_predict` when `maxOutputTokens` is set. `{"error": ...}` lines throw. Default 1 retry and a 180 s idle window (model load). `listOllamaModels(host, signal?)` reads `/api/tags`; the settings model picker uses it behind a Refresh button.

## Image attachments
Each HTTP provider puts a user turn's `images` into its own shape; text-only turns are unchanged (stream-core `chatMessagesWithImages`, `userImagesOf`, `imageDataUrl`):
- Claude: `content` becomes an array of `{type:"image", source:{type:"base64", media_type, data}}` blocks followed by the text block (an empty text block is left out). `claudeUserContent` / `claudeImageBlock` (claude.ts) are shared with the agent loop, where image blocks are part of the neutral `ClaudeMessage`.
- OpenAI and Grok (chat completions): `content` becomes `[{type:"text"}, {type:"image_url", image_url:{url:"data:<type>;base64,..."}}…]` (`openAIUserContent`, `openAIChatMessages` in openai.ts).
- Gemini: `inline_data: {mime_type, data}` parts ahead of the text part (`geminiParts`, `geminiChatContents`).
- Ollama: an `images` array of base64 strings on the message (vision models such as llava read it). Each image adds `IMAGE_TOKEN_ESTIMATE` (1,600) to the num_ctx estimate; the agent adapter sizes num_ctx the same way instead of counting base64 characters.
- Agent adapters (src/agent/adapters/) convert neutral image blocks the same way, and `buildPriorMessages` / the loop's first user turn carry `AgentPriorMessage.images` / `AgentCommonArgs.userImages`.
- Accepted types are checked before any call (src/chat/attachments.ts `imageProblemFor`): Claude and OpenAI take PNG, JPEG, GIF and WebP; Gemini PNG, JPEG and WebP; Grok and Ollama PNG and JPEG. Unverified live: x.ai and Ollama type support beyond PNG/JPEG.

AGENT AVOID: do not send `max_tokens`/`max_completion_tokens` to OpenAI or Grok from `maxOutputTokens`: older models cap output below 8192 and would reject the request. The agent adapters follow this too.

## Native tool calling (agent skills)
OpenAI, Grok, Gemini and Ollama also run agent skills through adapters in src/agent/adapters/ (see docs/modules/agent-tools.md); `supportsNativeTools(provider)` says which. They reuse stream-core (`openStream`, `readFrames`) through `streamWithMachine`, so retry, timeouts and abort behave as above.

## Settings tooling
- models.ts: `modelSuggestions(provider)` (picker entries, from DEFAULT_MODELS and the scout defaults plus CLI aliases) and `contextWindowTokens(provider, model)` (approximate window, null if unknown).
- scout-target.ts: `resolveScoutTarget(settings)` is the one rule for which provider and model note ranking uses; getScoutProvider and the health panel share it.
- health.ts: `estimatePrompt` (note budget + open note + tool definitions + reply headroom against the window, using `estimateTokens`) and `describeScoutChoice`.
- Settings, Provider health: a Test button per provider in use or keyed, the ranking model line with its own Test, and the request-size estimate. Settings model fields have a pick-from-list row; free text stays allowed. Ollama models load only on Refresh.

## Timeouts (A13)
- Idle timeout (default 60 s, Ollama 180 s): reset on every chunk, including keep-alive pings. Also covers waiting for response headers.
- Total cap (default 10 min) per attempt.
- Both throw `ProviderTimeoutError` (`kind: "idle" | "total"`, message `"timeout"`), distinct from a user abort. Retries start with fresh timers; a timed-out attempt is retried at most once.
- Override per provider with the constructor `timeouts: { idleMs, totalMs }`.

## Retry (retry.ts, A67)
Retried: HTTP 429, 500, 502, 503, 504, 529 and network failures, default 3 retries. Backoff doubles from 1 s (cap 10 s) with jitter. `Retry-After` (seconds or HTTP-date) wins, capped at 30 s. Never retried after the caller aborted. Exhausted network failures throw `ProviderNetworkError` (status 0); a final non-2xx throws `ProviderHttpError` (`status`, `body`).

## Errors (errors.ts)
`ProviderHttpError`, `ProviderNetworkError`, `ProviderAbortError`, `ProviderTimeoutError`, `ProviderStreamError` keep the legacy shapes the UI inspects (`name === "AbortError"`, `message === "timeout"`, `status`, `body`). `describeProviderError(err)` (errors.ts) returns a short plain-language message (context length, key, model, rate limit, overloaded, network, timeout, abort). A `CliError` (CLI providers, `status` 0) is returned as its body, already plain language from `describeCliError`, plus its `hint` when the body lacks it; it never gets the status-0 "Cannot reach the provider" text (codes and texts: docs/api/cli-output.md). The chat turn runner, compaction and BarChat Notices use it. A second function with the same name in src/skill-runner.ts takes the settings too (`describeProviderError(err, settings, {timedOut})`, key rejected / rate limit / Ollama unreachable wording); the auto-insert skill runner and the settings "Test connection" use that one. AGENT NOTE: they are different functions; import the one you mean.

## Safe CLI Subprocess Executors
- CLI providers (claude-cli, codex-cli, gemini-cli) run as read-only subprocesses (writes only when the user enables "Allow agent file writes") with shell: false, scrubbed environment, timeouts and abort-kill. They are never given ogstack's tools or write gate: a CLI is its own agent. Full rules, flags and the trust boundary: docs/api/cli-providers.md.

## Update Triggers
- When a new API provider class is introduced under src/providers.
- When stream-core.ts, retry.ts, errors.ts or a provider's parse function changes.
- When argument compilers or security checks are altered in cli.ts.

AGENT UPDATE: update docs/api/llm-providers.md when provider structures, CLI executors, or security checks change.

## Related Docs
- docs/overview.md — Tech stack.
- docs/api/external-services.md — Third-party service credentials.
- docs/state/app-state.md — Storing message buffers.
