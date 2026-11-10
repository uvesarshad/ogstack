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
- getProvider / getScoutProvider: build the provider from settings. Keys and models come from `getApiKey` / `getModel` (credentials.ts), so one provider's key is never sent to another. An unknown provider id throws `Unknown provider "x". Choose a provider in Settings → ogstack.`
- DEFAULT_MODELS (models.ts, re-exported from provider-interface.ts): default model per provider; CLI providers are "". `defaultScoutModel(provider)` is the cheap scout model ("" for CLI and Ollama).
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
- OllamaProvider: NDJSON. Sends `options.num_ctx` = estimated prompt tokens (chars / 3) + 2048 reserve, rounded up to 1024, clamped to 4096..32768 (override via constructor `minContext` / `maxContext`); `num_predict` when `maxOutputTokens` is set. `{"error": ...}` lines throw. Default 1 retry and a 180 s idle window (model load). `listOllamaModels(host, signal?)` reads `/api/tags` for a future health panel.

AGENT AVOID: do not send `max_tokens`/`max_completion_tokens` to OpenAI or Grok from `maxOutputTokens`: older models cap output below 8192 and would reject the request.

## Timeouts (A13)
- Idle timeout (default 60 s, Ollama 180 s): reset on every chunk, including keep-alive pings. Also covers waiting for response headers.
- Total cap (default 10 min) per attempt.
- Both throw `ProviderTimeoutError` (`kind: "idle" | "total"`, message `"timeout"`), distinct from a user abort. Retries start with fresh timers; a timed-out attempt is retried at most once.
- Override per provider with the constructor `timeouts: { idleMs, totalMs }`.

## Retry (retry.ts, A67)
Retried: HTTP 429, 500, 502, 503, 504, 529 and network failures, default 3 retries. Backoff doubles from 1 s (cap 10 s) with jitter. `Retry-After` (seconds or HTTP-date) wins, capped at 30 s. Never retried after the caller aborted. Exhausted network failures throw `ProviderNetworkError` (status 0); a final non-2xx throws `ProviderHttpError` (`status`, `body`).

## Errors (errors.ts)
`ProviderHttpError`, `ProviderNetworkError`, `ProviderAbortError`, `ProviderTimeoutError`, `ProviderStreamError` keep the legacy shapes the UI inspects (`name === "AbortError"`, `message === "timeout"`, `status`, `body`). `describeProviderError(err)` returns a short plain-language message (context length, key, model, rate limit, overloaded, network, timeout, abort). The chat UI and skill runner have not adopted it yet.

## Safe CLI Subprocess Executors
- CliProvider: Implements cli.ts to interact with local binaries like claude, codex, or gemini CLI.
- Subprocess Hardening: Spawns processes with shell set to false. This prevents command injection vulnerabilities since argument arrays are handed directly to the operating system kernel, completely bypassing shell interpreters.
- Windows Extension probe: On Windows systems, since shell: false does not automatically resolve shell command files, resolveBinary walks the environmental PATH and PATHEXT system settings, locating command extensions like .cmd, .bat, or .exe manually before calling spawn.
- Parameter validation: Before spawning the binary, inputs are checked against SHELL_METACHAR_RX and MODEL_NAME_RX, instantly blocking execution if unsafe characters or whitespaces are found outside quotes.
- JSONL parsing: When calling codex-cli, it buffers stdout chunks and parses individual JSONL lines to extract the assistant agent's streamed response.

## Update Triggers
- When a new API provider class is introduced under src/providers.
- When stream-core.ts, retry.ts, errors.ts or a provider's parse function changes.
- When argument compilers or security checks are altered in cli.ts.

AGENT UPDATE: update docs/api/llm-providers.md when provider structures, CLI executors, or security checks change.

## Related Docs
- docs/overview.md — Tech stack.
- docs/api/external-services.md — Third-party service credentials.
- docs/state/app-state.md — Storing message buffers.
