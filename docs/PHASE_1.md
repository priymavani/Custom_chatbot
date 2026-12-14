# Phase 1 — Core AI Chatbot Report (Updated for Phase 1.1)

> **Note:** Phase 1 originally targeted OpenAI's hosted API and was subsequently migrated in **Phase 1.1** to use **Groq** (`https://api.groq.com/openai/v1`) with `openai/gpt-oss-20b` via the OpenAI-compatible Node.js SDK. See [PHASE_1_1.md](./PHASE_1_1.md) for the migration details.

## 1. Phase 1 Objectives

Deliver the foundational full-stack AI chatbot application using Next.js (App Router, JavaScript) and the Responses API with real-time SSE streaming, basic conversational context management, structured messages, session persistence, and clean modular boundaries ready for Phases 2–6.

## 2. Implemented Features

- **Server-Side AI Integration (`src/lib/groq.js`, `src/services/ai/groq.service.js`):**
  - Uses the official `openai` Node.js SDK configured for Groq (`baseURL: "https://api.groq.com/openai/v1"`) and `client.responses.create({ stream: true })`.
  - Protected with `server-only` to prevent client bundle imports.
- **AI Orchestration & Context Management (`src/services/ai/orchestrator.js`, `src/services/context/contextBuilder.js`):**
  - Enforces server-controlled system instructions (`src/prompts/systemPrompt.js`).
  - Validates requests with Zod (`src/lib/validation.js`), rejecting client-supplied `system`/`developer` roles.
  - Enforces `AI_CONTEXT_TOKEN_BUDGET` while reserving `AI_MAX_OUTPUT_TOKENS`, trimming older conversational turns cleanly while keeping the latest user message exactly once.
- **SSE Streaming Endpoint (`src/app/api/chat/route.js`, `src/lib/stream.js`):**
  - Returns appropriate HTTP error codes before streaming begins and normalized `error` + `done` SSE events for mid-stream failures.
  - Supports `message.start`, `text.delta`, `usage`, `message.completed`, `error`, and `done`.
  - Propagates client `AbortController` cancellation to the upstream provider request.
- **Structured Message Store & Session Persistence (`src/store/chatStore.js`, `src/hooks/useChat.js`):**
  - Stores messages using extensible `{ type: "text", text }` content blocks.
  - Retains session conversations across same-tab refreshes via `sessionStorage`.
  - Supports New Chat, conversation switching, deleting/clearing session chats, Stop generation, Regenerate response, Edit and resubmit, and Retry on failure.
- **UI, Markdown & Security (`src/components/`):**
  - Minimal ChatGPT-inspired layout with collapsible desktop/mobile sidebar, header with provider/model badge & light/dark theme toggle, centered empty state with suggested prompts, auto-resizing input, smart auto-scroll (`src/hooks/useAutoScroll.js`), and settings dialog.
  - Sanitized Markdown (`react-markdown`, `remark-gfm`, `rehype-highlight`) with raw HTML disabled, protocol-validated links, and copyable syntax-highlighted code blocks.

## 3. Requirements for Phase 2

- User authentication and protected API routes
- MongoDB integration and persistent conversation repositories
- Server-side conversation CRUD replacing `sessionStorage` as the primary store
- Multi-device / cross-tab conversation synchronization
