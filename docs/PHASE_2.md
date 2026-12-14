# Phase 2 — Authentication, MongoDB & Persistent Conversation Management Report

## 1. Implemented Features

- **Authentication & Sessions:** Registration, login, logout, `GET /api/auth/me`, HTTP-only opaque session cookies (`SHA-256` hashed in MongoDB), explicit expiration validation, multi-device session support, `/login` and `/signup` pages, and server-side route protection.
- **MongoDB Persistence:** Pooled Mongoose connection manager (`src/lib/mongodb.js`), `User`, `Session`, `Conversation`, `Message`, and `RateLimit` models with indexes and TTL cleanup.
- **Conversation & Message Management:** Lazy conversation creation, list with pagination & date grouping (`Pinned`, `Today`, `Yesterday`, `Previous 7 Days`, `Older`), title + full-text message search, rename, pin/unpin, archive/restore, permanent deletion (zero orphaned messages), atomic message sequences, `requestId` idempotency, per-conversation atomic locks, stale streaming recovery, edit-and-truncate, and regenerate-without-duplication.
- **Server-Authoritative Chat & Context:** Refactored `POST /api/chat` to accept only `{ conversationId, message, requestId }`, retrieve bounded history from MongoDB, enforce token budgets, stream via Groq (`openai/gpt-oss-20b`), checkpoint periodically, and persist final/stopped/failed assistant messages.
- **User Profile & Preferences:** Sidebar account menu, persistent display name, preferred language, and theme preference (`GET/PATCH /api/user/profile`, `GET/PATCH /api/user/settings`).

## 2. Architecture & API Contract Changes

- Moved the root chatbot page into `src/app/(chat)/page.js` guarded by `(chat)/layout.js`, paired with `src/app/(auth)/login` and `src/app/(auth)/signup`.
- Replaced Phase 1's client-submitted history array on `POST /api/chat` with server-retrieved MongoDB history and added `conversation.created` SSE events for lazy conversation creation.
- Added `/api/conversations/[id]/messages/[messageId]/edit` and `/api/conversations/[id]/messages/[messageId]/regenerate` SSE endpoints.
- Replaced `sessionStorage` conversation persistence in `src/store/chatStore.js` with MongoDB-backed state synchronization and complete state cleanup on logout/401.

## 3. Automated Test Results

Executed with `npm test` (Vitest + React Testing Library + isolated `MongoMemoryServer`, Groq responses mocked):
- **Test Files:** 10 passed (10)
- **Total Tests:** 50 passed (50)
- Covered suites:
  - `tests/authAndUser.test.js` (6 tests): bcrypt hashing & >72-byte rejection, signup & duplicate email, login & generic 401, session expiration & logout revocation, DB rate limiting, profile/settings & mass-assignment rejection.
  - `tests/conversationsAndMessages.test.js` (5 tests): connection reuse, CRUD/pin/archive/search/pagination/delete, cross-user IDOR blocking, edit & regenerate truncation, stale streaming recovery & context filtering.
  - `tests/apiRoute.test.js` (6 tests): unauthenticated 401, CSRF 403, invalid payload 400, invalid Groq key 401, 429 `Retry-After`, authenticated SSE persistence in MongoDB.
  - `tests/orchestrator.test.js` (4 tests): lazy creation + idempotent `requestId` replay, concurrent lock 409, abort partial persistence, mid-stream failure persistence.
  - `tests/validation.test.js` (5 tests), `tests/contextBuilder.test.js` (6 tests), `tests/groqConfigAndService.test.js` (7 tests), `tests/stream.test.js` (2 tests), `tests/chatStore.test.js` (3 tests), `tests/components.test.jsx` (6 tests).

## 4. Live Integration Test Results

- **Not executed:** `MONGODB_URI` was not configured in `.env` / `.env.local` in this workspace, so live Atlas/local MongoDB + live Groq end-to-end smoke testing was not executed. All database and API tests were verified against an isolated in-memory `MongoMemoryServer` instance with mocked Groq streams.

## 5. Known Limitations

- **Standalone MongoDB Topology:** Multi-document operations use ACID transactions on replica sets/Atlas and fall back to ordered lock-guarded operations on standalone local MongoDB instances.
- **Shared Groq Free-Tier Limits:** All users share the single server `GROQ_API_KEY` quota.
- **Heuristic Token Estimation:** Character-based token budgeting remains approximate (~4 chars/token + 4 overhead).

## 6. Preparation for Phase 3

Phase 3 can extend `orchestrator.js` and `ContentRenderer.jsx` directly to add SerpAPI Google Search, Image Search, and function calling (`tool.start`, `tool.completed`, `images`, `sources`) while persisting rich content blocks into `Message.content`.
