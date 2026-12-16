# Security Architecture (Phase 2.1)

## Implemented Controls

- **Password Storage:** `bcryptjs` with configurable `BCRYPT_SALT_ROUNDS` (default `12`) and strict `<= 72` UTF-8 byte enforcement. `passwordHash` has `select: false`.
- **Opaque User & Guest Sessions:** Both user sessions (`novachat_session`) and guest sessions (`novachat_guest_session`) use 256-bit random tokens stored as `SHA-256` hashes in MongoDB inside `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookies, with explicit server-side expiration checks.
- **Atomic Guest Quota Enforcement:** `reserveGuestRequest()` uses a single atomic MongoDB `findOneAndUpdate` (`status: "active", expiresAt: { $gt: now }, requestsUsed: { $lt: maxRequests }`) so simultaneous requests across browser tabs cannot exceed `GUEST_MAX_REQUESTS`. Client counters are never trusted.
- **Bypass Prevention:** Deleting/clearing a guest chat (`DELETE /api/guest/conversation`), refreshing the page, clicking New Chat, or invoking edit/regenerate cannot reset or exceed guest quota.
- **Anonymous Abuse Controls:** Database-backed rate limiting (`RateLimit`) enforces per-IP guest limits (`15 req/min`), shared global guest safeguard (`500 req/hr`), auth brute-force limits, and per-user limits. Guest messages are bounded by `GUEST_MAX_MESSAGE_LENGTH` (`2000`) and `GUEST_MAX_OUTPUT_TOKENS` (`1024`).
- **Fail-Closed Persistence:** If MongoDB is unavailable, guest chat fails safely (`503 DATABASE_ERROR`) instead of bypassing guest quota enforcement.
- **Authorization & IDOR Prevention:** User queries enforce `ownerType: "user"` (or legacy non-guest) + `userId`; guest queries enforce `ownerType: "guest"` + `guestSessionId` + `userId: null`. Guest migration requires BOTH valid `requireAuth()` AND valid guest cookie, and rejects cross-user claiming (`409 GUEST_MIGRATION_CONFLICT`).
- **CSRF, Validation & Safe Rendering:** `assertSameOrigin(request)` on state-changing routes, strict Zod schemas (`.strict()`), `isValidObjectId()`, `react-markdown` without raw HTML and with protocol sanitization (`http:`, `https:`, `mailto:` for links; strictly `http:` and `https:` for external images, citations, and sources).
- **Tool Calling & Search Security (Phase 3):**
  - `SERPAPI_API_KEY` stays strictly server-side (`server-only`) and is scrubbed (`redactSerpApiSecrets`) from URLs/errors/logs.
  - Strict tool allowlist (`web_search`, `image_search`) with Zod schema validation, query length cap (`300` chars), credential-pattern rejection (`gsk_...`, `sk-...`), bounded rounds (`AI_MAX_TOOL_ROUNDS`), bounded calls (`AI_MAX_TOOL_CALLS`), duplicate-call prevention, and per-tool timeouts (`TOOL_TIMEOUT_MS`).
  - Untrusted search data framing prevents prompt injection inside snippets/titles; citations resolve exclusively against verified stored source records (`S1..Sn`).
  - Guest web/image search defaults to disabled (`GUEST_WEB_SEARCH_ENABLED=false`) and returns `403 SEARCH_NOT_ALLOWED` without spending guest quota or calling SerpAPI.
- **Persistent Memory Privacy & Isolation (Phase 4):**
  - Every `Memory` and `MemoryEvent` query is strictly scoped to `userId` derived from `requireAuth()`; IDOR probes return `404 MEMORY_NOT_FOUND`.
  - Credential patterns (`gsk_...`, `sk-...`, `AIza...`, `AKIA...`, JWTs, PEM private keys, `mongodb+srv://`, card-like numbers) and prompt-injection override phrases are rejected prior to persistence.
  - Memory values are injected inside `contextBuilder.js` explicitly framed as untrusted background context rather than system overrides.
  - `MemoryEvent` records only action/key/category metadata (never `value`), preventing deleted values from persisting in audit logs.
  - Guest chats (`GUEST_PERSISTENT_MEMORY_ENABLED=false`) and Temporary Chats (`isTemporary: true`) cannot read, extract, or mutate persistent memories.
- **Advanced Context, Embeddings & AI Inspector Security (Phase 5):**
  - Derived `ConversationSummary`, `ContextChunk`, and `ExecutionTrace` collections strictly enforce authenticated `userId` isolation, source-revision validation (`contextRevision`), and `isTemporary` exclusion.
  - Editing or regenerating immediately invalidates affected summaries and historical chunks; deleting a conversation deletes derived summaries, chunks, and traces permanently.
  - Local embeddings (`@huggingface/transformers`) never execute inside frontend bundles and enforce text length caps, dimension checks, and timeouts.
  - AI Inspector telemetry stores timing and token metadata only — never raw prompts, private messages, hidden reasoning, credentials, or headers.
- **Document Intelligence, Admin & Production Hardening (Phase 6):**
  - Extension allowlisting, MIME verification, magic-header checks (`%PDF-`, ZIP signature, binary NUL rejection), path-traversal sanitization, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`, and DOCX uncompressed XML zip-bomb caps (`jszip`).
  - Uploaded files reside in authenticated GridFS buckets (`userId` ownership checked on download/process/delete); extracted text is isolated inside `[UNTRUSTED ATTACHED DOCUMENT EXCERPTS]` tags. Uploaded files are not antivirus-scanned.
  - Production HTTP headers and strict CSP rules live in `next.config.mjs` (`frame-ancestors 'none'`, `object-src 'none'`, no `'unsafe-eval'` in production).
  - Administrator endpoints (`/api/admin/*`) and `/admin/*` pages enforce server-side `requireAdmin()`; `User.role` and `accountStatus` are blocked from public registration/settings payloads.
  - `/api/internal/maintenance` requires timing-safe `MAINTENANCE_SECRET` (`>= 16` chars), and structured logs (`src/utils/logger.js`) redact API keys, bearer tokens, and `mongodb://` URIs.
