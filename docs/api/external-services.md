# External Services Integration

> Scope: Third-party API integrations, rate limit retry models, and fallback systems.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-11

## Overview
ogstack connects directly to remote artificial intelligence model servers and code repositories without routing traffic through proxy servers. This peer-to-peer connection provides security, data privacy, and direct response streams.

## Integrated Services

### Anthropic Claude API
- Purpose: Streaming completions, structured tool usage, and agentic loops.
- Owner: ClaudeProvider in src/providers/claude.ts.
- Credentials: Per-provider key (`apiKeys.claude`, read via getApiKey in credentials.ts).
- Header: every request sends `anthropic-dangerous-direct-browser-access: true`. This is defensive (audit A8): it is the header Anthropic requires for browser-origin calls. Whether Obsidian's renderer is actually blocked without it has NOT been verified live; the owner should confirm with a real key.
- Prompt caching: the system prompt and the last tool definition are marked `cache_control: ephemeral`; cache read/write token counts surface through `onUsage`.
- Rates and Limits: Subject to Anthropic tier token limits. 429/5xx/529 responses are retried with backoff (see llm-providers.md).

### Google AI Studio Gemini API
- Purpose: Primary completions and Context Scout relevance scoring (default scout model gemini-2.0-flash-lite).
- Owner: GeminiProvider in src/providers/gemini.ts and Context Scout.
- Credentials: `apiKeys.gemini`, or `scoutApiKey` when the scout runs on its own provider. Sent in the `x-goog-api-key` header, never in the URL.
- Rates and Limits: Highly cost-effective; free tier available. Fails gracefully if limits are exhausted.

### OpenAI API
- Purpose: Primary completions.
- Owner: OpenAIProvider in src/providers/openai.ts.
- Credentials: `apiKeys.openai`.

### x.ai Grok API
- Purpose: Primary completions.
- Owner: GrokProvider in src/providers/grok.ts.
- Credentials: `apiKeys.grok`.
- CORS risk (A8): no special browser-access header is documented for api.x.ai, so none is sent. Not verified live; if Obsidian's renderer is blocked, a non-streaming `requestUrl` fallback is the likely fix.

### Ollama Local Server
- Purpose: Offline completions.
- Owner: OllamaProvider in src/providers/ollama.ts.
- Credentials: None required. Connects over HTTP to a configurable host (defaulting to http://localhost:11434).
- Context window: the provider sends `options.num_ctx` sized from the prompt; without it Ollama silently truncates to a small default window.
- `listOllamaModels(host)` (GET /api/tags) lists installed models.

### GitHub API and Raw CDN
- Purpose: Downloading and importing custom skill definitions.
- Owner: ImportSkillModal in src/import-skill-modal.ts.
- API Endpoints: Requests folder listings from api.github.com and pulls skill files from raw.githubusercontent.com.
- Rate Limits: Subject to GitHub's unauthenticated IP rate limits.

## Fallback Behaviors
- Context Scout Outages: If the scout provider is unreachable, returns 429 throttles, or times out (8 seconds ceiling), scoutContext catches the exception, yields control, and lets the pipeline execute with metadata-only BFS scoring.
- Cloud API Failures: Provider errors are typed (HTTP status, timeout idle/total, abort, in-stream error). `describeProviderError` (src/providers/errors.ts) turns any of them into a short plain-language message; the UI has not adopted it yet and still formats errors itself.
- Stream timeouts: an idle timeout (60 s with no data) plus a 10 minute total cap replace the old fixed 120 s wall clock.

## Update Triggers
- When a new remote API or third-party service provider is added.
- When credential settings or environment parameters are refactored.
- When error capture structures or fallback triggers are changed.

AGENT UPDATE: update docs/api/external-services.md when third-party endpoints or credential variables change.

## Related Docs
- docs/overview.md — Tech stack.
- docs/api/llm-providers.md — SSE provider streams.
- docs/modules/context-engine.md — Context Scout settings.
