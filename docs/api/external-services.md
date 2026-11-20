# External Services Integration

> Scope: Third-party API integrations, rate limit retry models, and fallback systems.
> Rendering context: Client
> Project tier: 3
> Last updated: 2026-11-21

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
- Purpose: Primary completions, agent tool calling (src/agent/adapters/gemini.ts) and, when chosen, Context Scout relevance scoring (Gemini's default scout model is gemini-2.0-flash-lite; other providers have their own, see src/providers/models.ts).
- Owner: GeminiProvider in src/providers/gemini.ts and Context Scout.
- Credentials: `apiKeys.gemini`, or `scoutApiKey` when the scout runs on its own provider. Sent in the `x-goog-api-key` header, never in the URL.
- Rates and Limits: Highly cost-effective; free tier available. Fails gracefully if limits are exhausted.

### OpenAI API
- Purpose: Primary completions and agent tool calling (chat completions; adapter in src/agent/adapters/openai.ts).
- Owner: OpenAIProvider in src/providers/openai.ts.
- Credentials: `apiKeys.openai`.

### x.ai Grok API
- Purpose: Primary completions and agent tool calling (same OpenAI-compatible adapter).
- Owner: GrokProvider in src/providers/grok.ts.
- Credentials: `apiKeys.grok`.
- CORS risk (A8): no special browser-access header is documented for api.x.ai, so none is sent. Not verified live; if Obsidian's renderer blocks the call, the shared transport (transport.ts) retries it through `requestUrl` automatically (non-streaming, one chunk).

### Ollama Local Server
- Purpose: Offline completions.
- Owner: OllamaProvider in src/providers/ollama.ts.
- Credentials: None required. Connects over HTTP to a configurable host (defaulting to http://localhost:11434).
- Context window: the provider sends `options.num_ctx` sized from the prompt; without it Ollama silently truncates to a small default window.
- `listOllamaModels(host)` (GET /api/tags) lists installed models.

### CLI providers (Claude Code, Codex, Gemini CLI)
- Purpose: completions and agent turns through the user's own installed CLI.
- Owner: CliProvider in src/providers/cli/ (see docs/api/cli-providers.md).
- Who receives your notes: ogstack makes no network call itself. It starts the CLI as a child process, and the CLI sends the prompt (your question, chat history and the note context ogstack selected) plus any file contents it reads with its own tools to Anthropic (Claude Code), OpenAI (Codex) or Google (Gemini CLI), under the CLI's own account, terms and retention. This counts as a cloud provider for the privacy notice, which names the company.
- Credentials: none held by ogstack. The CLI uses its own login (Keychain, `~/.claude`, `~/.codex`, `~/.gemini`). By default ogstack passes no API-key variables, so the CLI does not bill an API key from the environment ("Use the CLI's own login only").
- What ogstack blocks and cannot block: for Claude Code, a read-only tool allow-list, read-deny rules for the config folder, `_agent/chats`, `_agent/snapshots` and excluded folders, and edits only by explicit opt-in inside allowed folders. Codex can read outside the vault, and Codex and Gemini CLI ignore ogstack's exclusions; frontmatter exclusion cannot be enforced inside any CLI. Details: SECURITY.md.
- Rates and limits: the CLI account's own (for example a subscription's usage windows); errors and usage-limit messages come from the CLI and are translated into plain language.
- Fallbacks: none to another provider. A failed run shows what to do (sign in, update the CLI, wait for the limit to reset); ogstack never retries with fewer restrictions.

### GitHub API and Raw CDN
Used only on a user action, never at startup. Unauthenticated; no token is sent.
- Skill import (ImportSkillModal, src/import-skill-modal.ts): repo metadata and the default branch's file tree from api.github.com (scan capped at 100 markdown files), files from raw.githubusercontent.com. This path follows a branch, not a pinned commit, so the user reviews the preview before anything is written.
- Pinned gstack install ("Install gstack skills (optional)", src/skills/gstack.ts): the git tree of garrytan/gstack at the commit in `GSTACK_PINNED_SHA` from api.github.com (`/git/trees/<sha>?recursive=1`), then each file from raw.githubusercontent.com at that same SHA. Branch names are refused; each file is checked against the blob hash the tree reports.
- Update checks ("Check for updates" in the skill manager, src/skills/update.ts): the same tree and file fetches (src/skills/github.ts), only for skills listed in the manifest, only at the commit this plugin release pins; nothing is written until the user applies it.
- Rate Limits: GitHub's unauthenticated per-IP limits; a failure shows a plain Notice.
- Outbound requests use Obsidian's `requestUrl` (not subject to browser CORS rules); a User-Agent of `ogstack-plugin` is sent to the API.

## Fallback Behaviors
- Context Scout Outages: If the scout provider is unreachable, returns 429 throttles, or times out (8 seconds ceiling), scoutContext reports the failure once (a warning in the chat) and the pipeline continues with metadata-only BFS scoring. Scout retries are off (`maxRetries: 0`).
- Cloud API Failures: Provider errors are typed (HTTP status, timeout idle/total, abort, in-stream error). `describeProviderError` (src/providers/errors.ts) turns any of them into a short plain-language message, which the chat shows with the partial reply kept when there is one. See docs/api/llm-providers.md.
- CORS / blocked requests (A8): all provider calls use `fetch` first; a bare network-level `TypeError` triggers one retry through Obsidian's `requestUrl` (bypasses CORS), remembered per origin for the session. Replies then arrive in one chunk instead of streaming. See docs/api/llm-providers.md (Transport).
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
- docs/api/cli-providers.md — the CLI providers' flags and trust boundary.
- SECURITY.md — what is and is not blocked for each provider.
