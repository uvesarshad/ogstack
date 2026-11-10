# LLM API Providers

> Scope: Streaming APIs, Server-Sent Events (SSE), tool-use pipelines, and secure shell-less CLI executors.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-11

## Overview
ogstack does not load heavyweight external SDKs. Instead, it interacts directly with artificial intelligence APIs using native browser fetch. LLM integrations are divided into streaming HTTP providers (claude, openai, gemini, grok, ollama) and local command-line interface (CLI) process adapters.

## Core Provider interface
All providers conform to the contract defined in provider-interface.ts.
- LLMMessage: Type representing message nodes containing user or assistant roles and content strings.
- LLMRequest: System prompt, messages, and optional `signal`, `maxOutputTokens`, `onStop(StopInfo)`, `onUsage(UsageInfo)`.
- StopInfo.reason: `complete | max_tokens | error | aborted | unknown`. `onStop` fires once per request, including when the request throws.
- LLMProvider: Interface enforcing a `stream(request)` generator yielding text tokens.
- getProvider / getScoutProvider / `getProviderFor(settings, {provider?, model?}, cwd?)`: build the provider from settings (getProvider is getProviderFor with no override; a skill's frontmatter uses the override). Keys and models come from `getApiKey` / `getModel` (credentials.ts), so one provider's key is never sent to another. An unknown provider id throws `Unknown provider "x". Choose a provider in Settings → ogstack.`
- DEFAULT_MODELS (models.ts, re-exported from provider-interface.ts): default model per provider; CLI providers are "". `defaultScoutModel(provider)` is the cheap scout model ("" for CLI and Ollama).
- CLI providers need Obsidian Desktop: `getProvider`, `getProviderFor` and `getScoutProvider` throw a plain error on mobile (`isDesktop()` in platform.ts reads `Platform.isDesktop`; unknown means desktop). Whether API calls work from the mobile renderer (CORS) is unverified (audit A8) and no requestUrl fallback exists.
- Scout model order: `settings.scoutModel` (if set) -> `defaultScoutModel` -> the provider's main model. The old saved default `gemini-2.0-flash-lite` is ignored on a non-Gemini scout. A scout on its own provider uses `settings.scoutApiKey`.

## Shared stream core (stream-core.ts)
Every HTTP provider is a thin request builder plus a `parse(json)` function on top of `runTextStream`. The core owns:
- POST with bounded retry (see retry.ts), a fresh controller and timers per attempt.
- SSE and NDJSON framing: `data:` with or without a space, CRLF, lines split across chunks (including multi-byte characters), the final unterminated line flushed. `[DONE]` ends the stream.
- Malformed JSON is counted, not dropped silently: reported in the stop message, and a response with zero parseable frames throws.
- Abort: the caller's `request.signal` aborts the fetch and cancels the body reader (`reader.cancel()`) on abort, finish, error, or the consumer breaking out. Throws `ProviderAbortError` (name `AbortError`).
- Stop/usage: `onStop` and `onUsage` are called once. A stream that ends without a stop signal reports `unknown` (and throws if it produced no text). In-stream error events throw `ProviderStreamError` and report `error`.

AGENT NOTE: new providers should use `runTextStream`, never a hand-rolled reader loop.

## Cloud API Providers
- ClaudeProvider (claude.ts): `stream()` plus `streamWithTools(system, messages, tools, signal?)` for the agent loop. Tool input arrives as `input_json_delta` chunks that are re-assembled at `content_block_stop`. Events: `text`, `tool_use`, `usage`, `error`, `stop`. A tool call cut off mid-JSON, an in-stream error (e.g. `overloaded_error`) and a stream with no `message_stop` all arrive as `{type:"error"}` with no `stop` after them. `max_tokens` = `request.maxOutputTokens ?? opts.maxOutputTokens ?? 8192` on every path. The system prompt and the last tool definition carry `cache_control: ephemeral`; cache read/write token counts come back as usage. All requests send `anthropic-dangerous-direct-browser-access: true`.
- OpenAIProvider / GrokProvider: chat-completions SSE (shared parser in openai.ts). `finish_reason` maps to StopInfo; `stream_options.include_usage` requests usage. `content_filter` is an error. No output cap is sent (model limits differ; see AGENT AVOID).
- GeminiProvider: key in the `x-goog-api-key` header, model name `encodeURIComponent`-ed. Reads every part of a candidate (skipping `thought` parts). A blocked prompt, a SAFETY-type finish reason, or an empty reply is an error.
- OllamaProvider: NDJSON. Sends `options.num_ctx` = estimated prompt tokens (chars / 3) + 2048 reserve, rounded up to 1024, clamped to 4096..32768 (override via constructor `minContext` / `maxContext`); `num_predict` when `maxOutputTokens` is set. `{"error": ...}` lines throw. Default 1 retry and a 180 s idle window (model load). `listOllamaModels(host, signal?)` reads `/api/tags`; the settings model picker uses it behind a Refresh button.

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
`ProviderHttpError`, `ProviderNetworkError`, `ProviderAbortError`, `ProviderTimeoutError`, `ProviderStreamError` keep the legacy shapes the UI inspects (`name === "AbortError"`, `message === "timeout"`, `status`, `body`). `describeProviderError(err)` (errors.ts) returns a short plain-language message (context length, key, model, rate limit, overloaded, network, timeout, abort). The chat turn runner, compaction and BarChat Notices use it. A second function with the same name in src/skill-runner.ts takes the settings too (`describeProviderError(err, settings, {timedOut})`, key rejected / rate limit / Ollama unreachable wording); the auto-insert skill runner and the settings "Test connection" use that one. AGENT NOTE: they are different functions; import the one you mean.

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
