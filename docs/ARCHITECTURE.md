# System Architecture (Phase 6)

## 1. High-Level Architecture

NovaChat follows a **modular monolith** architecture built on Next.js App Router supporting **guest**, **authenticated**, **Temporary Chat**, **document intelligence & RAG**, **tool-enabled AI search**, **persistent cross-conversation memory**, **rolling summarization**, **AI Execution Inspector**, and **Role-Based Administration**:

- **App Router Pages (`src/app/(auth)`, `src/app/(chat)`, `src/app/share/[token]`, `src/app/admin/*`):** Standalone auth views, public/authenticated chat workspace, read-only opt-in shared snapshots, and SSR-protected admin portal (`/admin`).
- **API Route Handlers (`src/app/api/*`):** Server-side Node.js runtime handlers covering chat SSE streaming, authenticated GridFS attachment upload/download/processing (`/api/attachments/*`), conversation export & sharing, assistant feedback, account security (`/api/auth/*`), admin telemetry (`/api/admin/*`), maintenance (`/api/internal/maintenance`), and health checks (`/api/health*`).
- **Domain Services (`src/services/*`):**
  - `storage/*` & `attachments/*`: MongoDB GridFS abstraction (`gridfsStorage.service.js`), magic-header/extension validation, quotas, and cascading deletion.
  - `documents/*`: Bounded format extractors (`pdf.parser.js`, `docx.parser.js`, `csv.parser.js`, `json.parser.js`, `text.parser.js`), BPE chunking, atomic processing, and hybrid/lexical RAG with `[D#]` citations.
  - `context/*`, `summary/*`, `embeddings/*`, `retrieval/*`: BPE token budgeting (`gpt-tokenizer`), rolling JSON summarization, local quantized `Xenova/all-MiniLM-L6-v2` embeddings, and hybrid retrieval.
  - `memory/*`, `search/*`, `ai/*`, `inspector/*`: User-scoped persistent memories, SerpAPI web/image search caching/quotas, allowlisted tool orchestration (`search_documents`, `web_search`, `image_search`, `search_conversation_history`, memory tools), and sanitized `ExecutionTrace`.
  - `feedback/*`, `export/*`, `share/*`, `usage/*`, `admin/*`, `maintenance/*`: Feedback ratings, multi-format exports, shared snapshot links, atomic daily AI/search quotas, `UsageLog`, admin user moderation, and idempotent data cleanup.

## 2. Phase 5 Context & Execution Lifecycle

1. **Identity & Policy Resolution:** Resolves authenticated user or guest session, checks `isTemporary`, validates `searchMode`, and loads `User.preferences` (`memoryEnabled`, `automaticMemoryEnabled`, `crossChatHistoryEnabled`).
2. **Advanced Context Assembly (`buildAdvancedContext`):** Allocates reserved output and safety-margin budgets via `gpt-tokenizer` (`o200k_base` with char fallback), builds/reuses rolling `ConversationSummary`, ranks persistent memories and historical `ContextChunk` entries via hybrid lexical+vector similarity, deduplicates overlaps, and records context provenance (`context.prepared`, `context.retrieved`, `context.summary_updated`).
3. **Bounded Agentic Tool Loop (`AI_MAX_TOOL_ROUNDS=2`, `AI_MAX_TOOL_CALLS=3`):** Executes authorized SerpAPI search, user-scoped memory, and `search_conversation_history` tools while dynamically recalculating remaining token budget (`recalculateToolRoundContextBudget`) before each follow-up Groq round.
4. **Persistence, Asynchronous Indexing & Telemetry:** Persists structured message content, conditionally updates rolling summaries, indexes non-temporary user/assistant turns into `ContextChunk` embeddings, optionally runs `extractAndPersistMemories`, and writes sanitized telemetry to `ExecutionTrace` (`inspector.completed`) before `message.completed` and `done`.

## 3. Future Extensibility

- **Phase 6 (Production Readiness & Advanced Features):** Expand monitoring/observability, deployment hardening, automated index lifecycle policies, and horizontal operational controls atop the existing modular services.
