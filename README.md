# NovaChat — AI Chatbot (Phase 1.1 — Groq Integration)

A modular, full-stack AI chatbot application built with Next.js (App Router, JavaScript) powered exclusively by **Groq** (`https://api.groq.com/openai/v1`) and the **`openai/gpt-oss-20b`** model using the OpenAI-compatible Node.js SDK, **Responses API**, and **Server-Sent Events (SSE)** streaming.

## Technology Stack

- **Framework:** Next.js 15 (App Router, JavaScript)
- **UI & Styling:** Tailwind CSS, Shadcn-style Radix UI primitives, Lucide React icons
- **State Management:** Zustand (with browser `sessionStorage` tab persistence)
- **AI Provider & SDK:** Groq API (`https://api.groq.com/openai/v1`) via the official `openai` Node.js SDK (`client.responses.create` with streaming)
- **Model:** `openai/gpt-oss-20b` (`GPT-OSS 20B`, default `reasoning.effort = "low"`)
- **Validation:** Zod
- **Markdown & Code Highlighting:** `react-markdown`, `remark-gfm`, `rehype-highlight`, `highlight.js`
- **Testing & Linting:** Vitest, React Testing Library, ESLint (`eslint-config-next`)

## Installation

1. Install dependencies:

```bash
npm install
```

2. Create a local environment file from `.env.example`:

```bash
cp .env.example .env.local
```

3. Configure environment variables in `.env.local`:

```env
GROQ_API_KEY=your_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-20b

AI_MAX_OUTPUT_TOKENS=2048
AI_CONTEXT_TOKEN_BUDGET=6000
AI_REASONING_EFFORT=low
```

> **Security Note:** Never prefix `GROQ_API_KEY` with `NEXT_PUBLIC_`. All Groq API requests run exclusively on the server through `POST /api/chat`.

## Local Development Commands

```bash
# Start development server (http://localhost:3000)
npm run dev

# Run ESLint checks
npm run lint

# Run automated tests (uses mocked Groq responses; zero API credits consumed)
npm test

# Build for production
npm run build

# Start production server
npm start
```

## Project Structure

```text
ai-chatbot/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   └── chat/
│   │   │       └── route.js
│   │   ├── layout.js
│   │   ├── page.js
│   │   └── globals.css
│   ├── components/
│   │   ├── chat/
│   │   ├── sidebar/
│   │   ├── renderers/
│   │   ├── common/
│   │   └── ui/
│   ├── services/
│   │   ├── ai/
│   │   │   ├── groq.service.js
│   │   │   └── orchestrator.js
│   │   └── context/
│   │       └── contextBuilder.js
│   ├── hooks/
│   │   ├── useChat.js
│   │   └── useAutoScroll.js
│   ├── store/
│   │   └── chatStore.js
│   ├── lib/
│   │   ├── groq.js
│   │   ├── stream.js
│   │   ├── utils.js
│   │   └── validation.js
│   ├── config/
│   │   └── ai.config.js
│   ├── prompts/
│   │   └── systemPrompt.js
│   └── utils/
│       ├── errorHandler.js
│       └── rateLimiter.js
├── tests/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── API.md
│   ├── PHASE_1.md
│   └── PHASE_1_1.md
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Current Limitations (Phase 1.1)

- **Groq Free-Tier Constraints:** Subject to Groq free-tier RPM/TPM/RPD/TPD limits; high-traffic or oversized prompts may hit HTTP 429 (`retry-after`) or HTTP 413 token-limit responses.
- **No Authentication:** Intended for local development only; an unauthenticated `POST /api/chat` endpoint backed by an API key must not be exposed publicly without authentication.
- **Session-Only Storage:** Conversations are stored in browser `sessionStorage` and persist across refreshes of the same tab, but are not saved to a database or shared across devices/tabs.
- **No Cross-Conversation Memory:** Context is scoped strictly to the active conversation.
- **Token Estimation Heuristic:** Context budgeting estimates tokens using a ~4 characters/token heuristic plus per-message overhead rather than exact BPE tokenization.
- **In-Memory Rate Limiter:** Local guard in `src/utils/rateLimiter.js` is single-process in-memory only.
