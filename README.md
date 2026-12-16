# NovaChat — AI Chatbot

A modular, production-ready full-stack AI chatbot application developed by **Priy Mavani** using Next.js 15 (App Router, JavaScript), **MongoDB / Mongoose** (including **GridFS** binary storage), database-backed authentication & guest trials, document intelligence (**PDF / DOCX / CSV / JSON / Code RAG**), persistent memory, and **Groq** (`https://api.groq.com/openai/v1`, `openai/gpt-oss-20b` Responses API).

## Technology Stack

- **Framework:** Next.js 15 (App Router, JavaScript)
- **Database & ODM:** MongoDB + Mongoose
- **Authentication & Guest Sessions:** `bcryptjs` password hashing, Node.js `crypto` opaque tokens (`SHA-256` stored), HTTP-only cookies
- **UI & Styling:** Tailwind CSS, Shadcn-style Radix UI primitives, Lucide React icons
- **State Management:** Zustand (dual-mode `guest` and `authenticated` state synced with MongoDB APIs)
- **AI Provider & Model:** Groq API (`https://api.groq.com/openai/v1`), `openai/gpt-oss-20b` (`GPT-OSS 20B`, `AI_REASONING_EFFORT=low`)
- **Validation:** Zod
- **Markdown & Code Highlighting:** `react-markdown`, `remark-gfm`, `rehype-highlight`, `highlight.js`
- **Testing & Linting:** Vitest, React Testing Library, `mongodb-memory-server`, ESLint (`eslint-config-next`)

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
# Guest Chat Configuration
GUEST_CHAT_ENABLED=true
GUEST_MAX_REQUESTS=2
GUEST_SESSION_TTL_HOURS=24
GUEST_MAX_MESSAGE_LENGTH=2000
GUEST_MAX_OUTPUT_TOKENS=1024

# Authentication Configuration
AUTH_SESSION_TTL_DAYS=7
BCRYPT_SALT_ROUNDS=12

# MongoDB Configuration (Atlas mongodb+srv:// or local mongodb://)
MONGODB_URI=mongodb://127.0.0.1:27017/novachat

# Groq Configuration
GROQ_API_KEY=your_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-20b

AI_MAX_OUTPUT_TOKENS=2048
AI_CONTEXT_TOKEN_BUDGET=6000
AI_REASONING_EFFORT=low

# SerpAPI & Tool Calling (Phase 3)
SERPAPI_API_KEY=your_serpapi_api_key_here
WEB_SEARCH_ENABLED=true
IMAGE_SEARCH_ENABLED=true
SEARCH_MAX_RESULTS=5
IMAGE_MAX_RESULTS=6
SEARCH_DEFAULT_HL=en
SEARCH_DEFAULT_GL=in
SEARCH_CACHE_TTL_MINUTES=60
IMAGE_CACHE_TTL_MINUTES=1440
SEARCH_MONTHLY_LIMIT=250
AI_MAX_TOOL_ROUNDS=2
AI_MAX_TOOL_CALLS=3
TOOL_TIMEOUT_MS=15000
GUEST_WEB_SEARCH_ENABLED=false

# Persistent Memory (Phase 4)
MEMORY_ENABLED=true
MEMORY_AUTO_EXTRACTION_ENABLED=true
MEMORY_MAX_ITEMS_PER_USER=100
MEMORY_MAX_VALUE_LENGTH=1000
MEMORY_MAX_RETRIEVED_ITEMS=10
MEMORY_CONTEXT_TOKEN_BUDGET=600
MEMORY_EXTRACTION_MAX_OUTPUT_TOKENS=512
MEMORY_EXTRACTION_TIMEOUT_MS=10000
MEMORY_EXTRACTION_MAX_ATTEMPTS=1
GUEST_PERSISTENT_MEMORY_ENABLED=false
TEMPORARY_CHAT_ENABLED=true

# Advanced Context, Summarization, Local Embeddings & AI Inspector (Phase 5)
ADVANCED_CONTEXT_ENABLED=true
CONTEXT_SUMMARIZATION_ENABLED=true
EMBEDDINGS_ENABLED=true
EMBEDDING_PROVIDER=local
EMBEDDING_MODEL=Xenova/all-MiniLM-L6-v2
EMBEDDING_DIMENSIONS=384
SEMANTIC_RETRIEVAL_ENABLED=true
SEMANTIC_RETRIEVAL_MODE=hybrid
CROSS_CHAT_HISTORY_ENABLED=false
AI_INSPECTOR_ENABLED=true
```

> **Security Note:** Never expose `MONGODB_URI`, `GROQ_API_KEY`, or `SERPAPI_API_KEY` via `NEXT_PUBLIC_` variables or client components.

## Local Development Commands

```bash
# Start development server (http://localhost:3000)
npm run dev

# Run ESLint checks
npm run lint

# Run automated tests (uses isolated MongoMemoryServer & mocked Groq/SerpAPI)
npm test

# Build for production
npm run build

# Start production server
npm start
```

## Key Features (Phases 1–6)

- **Document Intelligence & File RAG (`src/services/attachments/*`, `src/services/documents/*`, `src/services/storage/*`):** Authenticated file uploads (`PDF`, `DOCX`, `CSV`, `JSON`, `MD`, `TXT`, `JS`, `TS`, `PY`, `JAVA`, `C`, `CPP`, `HTML`, `CSS`) stored in MongoDB GridFS, chunked with BPE token bounds, indexed into `DocumentChunk`, queried automatically and via `search_documents`, and cited inline with `[D1]` badges + `DocumentSourcesPanel`.
- **Advanced Chat Controls:** Assistant feedback (`Feedback`), conversation export (`md`, `txt`, `json`, browser print/PDF), feature-flagged revocable share snapshots (`CHAT_SHARING_ENABLED`), bounded custom user instructions & response styles, browser read-aloud TTS (`useReadAloud`), and keyboard shortcuts (`Ctrl+Shift+O`, `/`).
- **Administration & Quotas (`/admin/*`, `src/services/admin/*`, `src/services/usage/*`):** Role-based administrator portal (`/admin`, `/users`, `/usage`, `/health`, `/settings`), atomic daily user & global AI quotas (`USER_DAILY_AI_REQUEST_LIMIT`, `GLOBAL_DAILY_AI_REQUEST_LIMIT`, `USER_DAILY_SEARCH_LIMIT`), account suspension & audit logging, and `npm run bootstrap:admin`.
- **Security, Maintenance & Deployment (`src/services/maintenance/*`, `Dockerfile`, `.github/workflows/ci.yml`):** Password rotation with device-session revocation, cascading account deletion, timing-safe `POST /api/internal/maintenance`, `/api/health` + `/api/health/ready`, CSP security headers, pre-warmed quantized local embeddings (`npm run setup:embeddings`), and CI checks.
- **Advanced Context & Rolling Summarization (`contextOrchestrator.js`, `conversationSummary.service.js`):** Dynamic priority/token-budget allocation using `gpt-tokenizer` (`o200k_base` BPE estimation with safety margin), tool-round budget recalculation, incremental rolling summaries, deduplication, provenance tracking, and automatic invalidation on edits/deletions.
- **Local Semantic Embeddings & Hybrid Cross-Chat Retrieval (`src/services/embeddings/*`, `src/services/retrieval/*`):** Free local `Xenova/all-MiniLM-L6-v2` (384-dim) embeddings via `@huggingface/transformers`, hybrid semantic + keyword ranking, optional Atlas Vector Search, and opt-in cross-chat historical retrieval (`Reference Past Chats`) with `search_conversation_history`.
- **AI Execution Inspector (`src/services/inspector/*`, `src/components/inspector/*`):** Metadata-only `ExecutionTrace` telemetry modal accessible from Developer Settings and completed assistant messages (`GET /api/inspector/requests`), excluding raw prompts and private reasoning.
- **Persistent Cross-Conversation Memory Engine (`src/services/memory/*`):** User-scoped MongoDB `Memory` and `MemoryEvent` persistence across separate conversations, deterministic relevance scoring, token-budgeted injection into `contextBuilder.js`, conflict resolution, and conditional free-tier-optimized extraction using Groq `json_schema`.
- **Memory Tools & Controls:** Server-controlled `save_memory`, `search_memories`, `update_memory`, and `delete_memory` tools alongside `MemorySettings`, `MemoryManager`, `AddMemoryDialog`, `MemoryIndicator` badges, and isolated **Temporary Chat** mode.
- **Intelligent Tool Calling (`orchestrator.js`, `toolRegistry.js`):** Server-controlled Groq Responses API function calling (`web_search`, `image_search`) with bounded rounds (`AI_MAX_TOOL_ROUNDS=2`), bounded tool calls (`AI_MAX_TOOL_CALLS=3`), duplicate-call prevention, per-tool timeouts, and clean SSE progress events (`tool.start`, `tool.completed`, `tool.error`, `images`, `sources`).
- **SerpAPI Web & Image Search (`src/services/search/*`):** Live Google Search (`engine=google`) and Google Image Search (`engine=google_images`) with MongoDB-backed response caching (`SearchCache`), in-flight deduplication, atomic monthly quota tracking (`SearchUsage`), verified inline `[S1]` citations, interactive `ImageGallery` lightbox, and `SourcesPanel`.
- **Search Mode Controls (`ChatInput`):** Supports `Auto`, `Search Web`, `Search Images`, and `No Search`, validated server-side with guest search gated by `GUEST_WEB_SEARCH_ENABLED=false`.
- **Guest-First Public Root Route (`/`):** Unauthenticated visitors can start chatting immediately without logging in, with atomic quota reservation (`GUEST_MAX_REQUESTS=2`), `AuthModal` popup, and one-click guest-to-user conversation migration.
- **Full Phase 2 Authenticated Features:** Persistent MongoDB conversations, pin/archive/rename/delete, debounced search, edit & regenerate, and user preferences.

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Tool Calling Architecture](docs/TOOL_CALLING.md)
- [SerpAPI Search Integration](docs/SEARCH_INTEGRATION.md)
- [Guest Chat Architecture](docs/GUEST_CHAT.md)
- [API Reference](docs/API.md)
- [Database Design](docs/DATABASE.md)
- [Authentication Guide](docs/AUTHENTICATION.md)
- [Security Architecture](docs/SECURITY.md)
- [Phase 2 Report](docs/PHASE_2.md)
- [Phase 2.1 Report](docs/PHASE_2_1.md)
- [Phase 2.2 Identity & Branding Report](docs/PHASE_2_2.md)
- [Phase 3 Tool Calling & Search Report](docs/PHASE_3.md)
- [Memory Engine Architecture](docs/MEMORY.md)
- [Memory & Temporary Chat Policy](docs/MEMORY_POLICY.md)
- [Phase 4 Persistent Memory Report](docs/PHASE_4.md)
- [Advanced Context Management](docs/CONTEXT_MANAGEMENT.md)
- [Conversation Summarization](docs/CONVERSATION_SUMMARIZATION.md)
- [Local Embeddings](docs/EMBEDDINGS.md)
- [Semantic & Historical Retrieval](docs/SEMANTIC_RETRIEVAL.md)
- [AI Inspector Guide](docs/AI_INSPECTOR.md)
- [Phase 5 Report](docs/PHASE_5.md)
- [File Uploads](docs/FILE_UPLOADS.md)
- [Document Processing](docs/DOCUMENT_PROCESSING.md)
- [Document RAG & Citations](docs/RAG.md)
- [Administration](docs/ADMINISTRATION.md)
- [Usage Limits](docs/USAGE_LIMITS.md)
- [Data Retention & Maintenance](docs/DATA_RETENTION.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Production Checklist](docs/PRODUCTION_CHECKLIST.md)
- [Phase 6 Report](docs/PHASE_6.md)

## Current Limitations

- **Live External Services Require Configured Keys:** Live SerpAPI search and live MongoDB persistence require valid `SERPAPI_API_KEY` and `MONGODB_URI` credentials in `.env` / `.env.local`.
- **Email Recovery & Verification Disabled:** Password reset emails and email verification remain disabled until an SMTP/email delivery provider is integrated.
- **No Antivirus Scanning / Scanned-PDF OCR:** Uploaded files are magic-header validated rather than malware-scanned, and image-only scanned PDFs fail cleanly without OCR (`SCANNED_PDF_UNSUPPORTED`).
- **Tokenizer Approximation:** `gpt-tokenizer` (`o200k_base`) approximates `openai/gpt-oss-20b` (`o200k_harmony`), so pre-response token budgets are estimated with a safety margin.
- **Standalone MongoDB Transactions & Bounded Local Vector Scans:** Atlas `$vectorSearch` falls back automatically to bounded local cosine similarity + keyword ranking on standalone MongoDB instances.
- **Pre-Warming Local Embeddings:** Run `npm run setup:embeddings` once to cache `Xenova/all-MiniLM-L6-v2` (`dtype=q8`) into `.cache/transformers`; if disabled (`EMBEDDINGS_ENABLED=false`), semantic retrieval falls back cleanly to keyword scoring.
