# Phase 1.1 — Migration from OpenAI to Groq Report

## 1. Objective

Migrate the existing Phase 1 AI chatbot exclusively from OpenAI's hosted API to **Groq** (`https://api.groq.com/openai/v1`) using the **`openai/gpt-oss-20b`** (`GPT-OSS 20B`) model so the application can be developed and tested on Groq's free API tier without rebuilding the architecture or UI.

## 2. Migration Overview

- **Removed OpenAI-Specific Configuration:** Replaced `OPENAI_API_KEY` and `OPENAI_MODEL` requirements with Groq-specific environment variables, renamed `src/lib/openai.js` to `src/lib/groq.js` and `src/services/ai/openai.service.js` to `src/services/ai/groq.service.js`, and removed OpenAI-hosted provider copy from UI and error messages.
- **Retained Official `openai` Node.js SDK:** Reused `openai` as the OpenAI-compatible client pointed at `baseURL: "https://api.groq.com/openai/v1"` with lazy server-side initialization.
- **Exclusive Provider:** Groq is configured as the sole AI provider with no multi-provider factories, OpenRouter, Gemini, Ollama, or paid-provider fallbacks.

## 3. Updated Environment Variables

```env
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b

AI_MAX_OUTPUT_TOKENS=2048
AI_CONTEXT_TOKEN_BUDGET=6000
AI_REASONING_EFFORT=low
```

Server-side validation in `src/config/ai.config.js`:
- Validates `AI_MAX_OUTPUT_TOKENS` and `AI_CONTEXT_TOKEN_BUDGET` as positive integers and verifies `AI_CONTEXT_TOKEN_BUDGET > AI_MAX_OUTPUT_TOKENS`.
- Validates `AI_REASONING_EFFORT` against `"low"`, `"medium"`, and `"high"` (default `"low"`).
- Enforces `GROQ_API_KEY` presence before making upstream requests.

## 4. Groq Model & Responses API Compatibility

Verified against Groq documentation (`console.groq.com/docs/responses-api`, `console.groq.com/docs/api-reference`, `console.groq.com/docs/model/openai/gpt-oss-20b`):

- Uses `client.responses.create(...)` against `https://api.groq.com/openai/v1`.
- Passes `model`, `instructions`, `input`, `max_output_tokens`, `reasoning: { effort }`, and `stream: true`, plus `{ signal }` for abort propagation.
- Does **not** enable Groq's built-in browser search or code execution tools (external search via SerpAPI is reserved for Phase 3).
- **Reasoning Token Filtering:** `consumeGroqStream()` forwards only `response.output_text.delta` events as `text.delta`, ignoring reasoning stream events (`response.reasoning_text.delta`, `response.reasoning_summary_text.delta`) so internal chain-of-thought is never rendered as normal assistant output. `extractResponseText()` similarly filters strictly for `message` output items.

## 5. Free-Tier Optimizations

- Lower default context budget (`AI_CONTEXT_TOKEN_BUDGET=6000`) with `AI_MAX_OUTPUT_TOKENS=2048` reserved.
- Default `AI_REASONING_EFFORT=low` to reduce reasoning token overhead and latency.
- Bounded pre-stream retry (`maxPreStreamRetries: 1`) respecting Groq's `retry-after` header up to `5` seconds; fails immediately with HTTP `429` and forwarded `Retry-After` header if `retry-after` exceeds the cap.
- Zero automatic retries once streaming begins (`consumeGroqStream`) to prevent duplicate/corrupted partial output.
- Captures and forwards Groq `x-ratelimit-*` response headers and `usage` metadata (`inputTokens`, `outputTokens`, `totalTokens`, `reasoningTokens`).

## 6. Architectural Decisions

1. **Explicit Retry Policy (`maxRetries: 0` on SDK):** Disabled implicit SDK retries in `src/lib/groq.js` so `src/services/ai/groq.service.js` explicitly enforces the 1-retry pre-stream cap, `retry-after` ceiling, and abort-aware backoff.
2. **`.withResponse()` Header Extraction:** Uses `APIPromise.withResponse()` before opening the SSE `ReadableStream` so Groq `x-ratelimit-*` headers are captured and forwarded on the HTTP `200` response.
3. **Node Test Environment for Server Specs:** Server unit tests (`tests/groqConfigAndService.test.js`) run under `@vitest-environment node` so the OpenAI-compatible SDK executes in its authentic server environment while UI/store tests run under `jsdom`.

## 7. Testing Results

| Check | Command | Result |
|---|---|---|
| Linting | `npm run lint` | Passed (0 warnings, 0 errors) |
| Unit & Integration Suite | `npm test` | Passed: 8 test files, 36 tests passed (Vitest + RTL with mocked Groq responses) |
| Production Build | `npm run build` | Passed |
| Live Groq API Smoke Test | — | **Not executed:** `GROQ_API_KEY` was not configured in `.env` / `.env.local` in the workspace during verification. |

## 8. Known Limitations

- **Live API Unverified in This Environment:** Because no `GROQ_API_KEY` was present in `.env` / `.env.local`, live end-to-end streaming against Groq's servers was not executed (all automated tests mock Groq responses).
- **Groq Free-Tier Quotas:** Subject to Groq's RPM/TPM/RPD/TPD rate limits; sustained usage or large prompts may encounter `429` or `413` responses.
- **Heuristic Token Counting:** `contextBuilder.js` continues to estimate tokens via `~4 chars/token + 4 overhead`.
- **Session-Only Storage & Local Auth Scope:** Conversations remain in `sessionStorage` without authentication until Phase 2.
