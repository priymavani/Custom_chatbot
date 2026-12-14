# System Architecture

## 1. High-Level Architecture

The application uses a **modular monolith** architecture built on Next.js App Router, powered exclusively by **Groq** (`https://api.groq.com/openai/v1`) using the OpenAI-compatible Node.js SDK and the **Responses API**:

- **Client Layer (`src/components`, `src/hooks`, `src/store`):** Renders the responsive UI (showing `Groq` and `GPT-OSS 20B`), manages session state with Zustand + `sessionStorage`, consumes SSE streams via Fetch `ReadableStream`, and supports aborting requests via `AbortController`. The client never communicates directly with Groq.
- **API Boundary (`src/app/api/chat/route.js`):** Handles local rate-limit guarding, payload size limits, JSON parsing, request cancellation propagation, Groq rate-limit header forwarding, and HTTP/SSE response formatting.
- **Orchestration & Context Layer (`src/services/ai/orchestrator.js`, `src/services/context/contextBuilder.js`):** Validates conversation payloads with Zod, builds token-budgeted input with server-owned system instructions, and normalizes Groq streaming events into application-level SSE events.
- **AI Provider Layer (`src/services/ai/groq.service.js`, `src/lib/groq.js`):** Isolates all Groq/OpenAI-compatible SDK details behind a `server-only` boundary.

## 2. Module Responsibilities

| Module | Responsibility |
|---|---|
| `src/config/ai.config.js` | Loads and validates server-side Groq configuration (`GROQ_API_KEY`, `GROQ_MODEL`, `AI_MAX_OUTPUT_TOKENS`, `AI_CONTEXT_TOKEN_BUDGET`, `AI_REASONING_EFFORT`). |
| `src/prompts/systemPrompt.js` | Stores server-controlled system instructions. Client system/developer messages are rejected. |
| `src/lib/groq.js` | Lazily initializes and caches the server-only OpenAI-compatible SDK client pointed at `https://api.groq.com/openai/v1`. |
| `src/lib/validation.js` | Zod schemas and content-block extraction for `POST /api/chat`. |
| `src/services/context/contextBuilder.js` | Token estimation, output token reservation, complete-turn preservation, and chronological trimming. |
| `src/services/ai/groq.service.js` | Calls `client.responses.create({ stream: true, reasoning: { effort } })`, filters out internal reasoning deltas, extracts usage metadata and rate-limit headers, and enforces bounded pre-stream retry respecting `retry-after`. |
| `src/services/ai/orchestrator.js` | Coordinates validation, context construction, stream creation, and normalized SSE event emission. |
| `src/lib/stream.js` | Shared SSE frame serializer (`formatSseEvent`) and client-side chunk-safe `ReadableStream` parser (`readSseStream`). |
| `src/utils/errorHandler.js` | Maps Groq provider, rate-limit (`retry-after`), token-limit, model, network, validation, and timeout errors to safe user-facing payloads without exposing raw provider internals or keys. |
| `src/utils/rateLimiter.js` | Development-only in-memory sliding-window rate limiter keyed by client IP. |
| `src/store/chatStore.js` | Zustand store with structured content-block messages and `sessionStorage` persistence. |
| `src/components/renderers/` | Extensible content-block renderer (`ContentRenderer`), sanitized Markdown (`MarkdownRenderer`), and copyable syntax-highlighted `CodeBlock`. |

## 3. Request Lifecycle & AI Orchestration Flow

1. User submits a message in `ChatInput` (or edits/regenerates via `UserMessage` / `AssistantMessage`).
2. `useChat` updates Zustand state, creates an `AbortController`, and sends `POST /api/chat` with `conversationId` and conversation `messages`.
3. `POST /api/chat` validates server config, checks the local rate-limit guard, enforces maximum body byte size (256 KB), and parses JSON.
4. `startChatOrchestration()` verifies `GROQ_API_KEY`, validates the payload with Zod, and calls `buildContext()`.
5. `createGroqResponseStream()` calls Groq's Responses API (`model: "openai/gpt-oss-20b"`, `reasoning: { effort: "low" }`, `stream: true`, `signal`) via `.withResponse()`. Pre-stream failures return structured JSON with the corresponding HTTP status code and `Retry-After` header when present.
6. Once the stream is open, `route.js` returns HTTP `200` (`text/event-stream`) with Groq `x-ratelimit-*` headers (when provided) and pipes normalized SSE frames from `orchestrator.streamEvents()`.
7. `consumeGroqStream()` forwards only `response.output_text.delta` events as `text.delta` while ignoring internal reasoning stream events (`response.reasoning_text.delta`, `response.reasoning_summary_text.delta`).
8. `readSseStream()` parses partial/multi-event chunks incrementally and updates the assistant message's `text` block in Zustand.

## 4. Context Construction Flow (`contextBuilder.js`)

1. Reject any message whose role is not `user` or `assistant`.
2. Deduplicate accidental duplicate message IDs while preserving chronological order.
3. Reserve `AI_MAX_OUTPUT_TOKENS` (default `2048`) from `AI_CONTEXT_TOKEN_BUDGET` (default `6000`), leaving `availableInputBudget` (default `3952` tokens).
4. Estimate system prompt tokens (`Math.ceil(length / 4) + 4` per message) and latest user message tokens.
5. Verify the latest user message fits within the remaining budget so it is always included exactly once.
6. Group earlier messages into complete conversational turns (`[user, assistant]`) and include turns from newest to oldest until the budget is reached. Older turns are dropped cleanly as whole turns.

> **Token Estimation Limitation:** `contextBuilder.js` uses a fast character-based approximation (`~4 chars/token + 4 overhead`). Exact BPE token counts may vary by ~15-30% depending on language, symbols, or dense code.

## 5. Free-Tier & Streaming Resilience

- **Low Reasoning Effort by Default:** `AI_REASONING_EFFORT=low` reduces reasoning-token consumption and latency on `openai/gpt-oss-20b`.
- **Bounded Pre-Stream Retry:** `createGroqResponseStream()` performs at most `1` retry before streaming starts on retryable failures, honoring `retry-after` up to `5` seconds. If `retry-after > 5s`, it fails immediately with HTTP `429` and forwards `Retry-After`.
- **No Mid-Stream Auto-Retry:** Partial streams are never automatically retried to avoid duplicate or garbled responses.
- **Cancellation:** Clicking **Stop** calls `AbortController.abort()`, closing the browser fetch stream, firing `request.signal` on the Route Handler, and aborting the upstream Groq request.

## 6. Future Extensibility

- **Phase 2 (Auth & DB):** Add user session checks in `route.js` / middleware and replace `sessionStorage` sync with MongoDB conversation repositories.
- **Phase 3 (Tools & Search):** Register SerpAPI Google Search, SerpAPI Image Search, and function calling in `orchestrator.js` (Groq built-in browser/code tools remain disabled), emit `tool.start` / `tool.completed` / `images` / `sources` SSE events, and add block renderers in `ContentRenderer.jsx`.
- **Phase 4 (Memory Engine):** Inject retrieved long-term memory into `contextBuilder.js` and trigger structured memory extraction after `message.completed`.
- **Phase 5 (Advanced Context):** Replace or augment character estimation and turn truncation with semantic retrieval and conversation summarization inside `src/services/context/`.
