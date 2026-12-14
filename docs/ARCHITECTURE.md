# System Architecture (Phase 2.1)

## 1. High-Level Architecture

NovaChat follows a **modular monolith** architecture built on Next.js App Router supporting both **guest** and **authenticated** modes through a unified UI and server-authoritative API layer:

- **Public & Protected UI Layer (`src/app/(chat)/page.js`, `src/app/(auth)`, `src/components`, `src/hooks`, `src/store`):**
  - The root route `/` is publicly accessible (`(chat)/layout.js` performs no mandatory redirect). `(chat)/page.js` optionally resolves the authenticated user on the server and passes `initialUser` and `guestMaxRequests` into `ChatContainer`.
  - Standalone `/login` and `/signup` pages remain available (redirecting already authenticated users to `/`).
  - `AuthModal` embeds the shared `LoginForm` and `SignupForm` inside a Radix `Dialog` without duplicating auth logic, supporting guest-to-user conversation migration.
  - Zustand (`src/store/chatStore.js`) manages `authStatus` (`"loading" | "guest" | "authenticated"`), `guestUsage`, `authModal`, conversations, and messages.
- **API Boundary (`src/app/api/*`):**
  - `POST /api/chat` and message edit/regenerate routes detect whether an authenticated `Session` cookie exists; if not, they route into the guest flow (`startGuestChatTurn`) with atomic quota reservation and IP/shared safeguards.
  - Private user APIs (`/api/conversations`, `/api/user/*`, `/api/guest/migrate`) remain strictly protected with `requireAuth()`.
- **Guest & Domain Services (`src/services/*`):**
  - `guest/guestSession.service.js`: Lazy guest session creation, SHA-256 token validation, atomic quota reservation/release, and safe expired-data cleanup.
  - `guest/guestChat.service.js`: Single-conversation-per-guest ownership, locking, retrieval, and quota-preserving deletion.
  - `guest/guestMigration.service.js`: Idempotent, transaction-capable transfer of guest conversation and messages to the newly authenticated user.
  - `auth/`, `conversation/`, `message/`, `user/`, `context/`, `ai/`: Core Phase 2 + Groq orchestration services.

## 2. Dual-Mode Chat Execution Lifecycle

1. **Authentication Resolution:** `POST /api/chat` checks `getCurrentSession()`.
2. **Authenticated Path:** Enforces per-user rate limits, loads/creates user conversation, stores user message, builds context, streams Groq (`AI_MAX_OUTPUT_TOKENS=2048`), persists result.
3. **Guest Path:**
   - Checks `GUEST_CHAT_ENABLED`, anonymous IP rate limit, and shared hourly guest safeguard.
   - Resolves or lazily creates `GuestSession` (setting HTTP-only `novachat_guest_session` cookie on response).
   - Rejects exhausted (`403 GUEST_LIMIT_REACHED`) or expired (`401 GUEST_SESSION_EXPIRED`) sessions before calling Groq.
   - Atomically reserves 1 quota slot (`requestsUsed < GUEST_MAX_REQUESTS`), validates single guest conversation ownership, checks `requestId` idempotency, saves user message, builds context (`GUEST_MAX_OUTPUT_TOKENS=1024`), and streams Groq.
   - Emits `guest.usage`, `message.completed`, `auth.required` (when remaining requests reach 0), and `done`.
4. **Frontend Post-Stream Auth Prompt:** `useChat` waits until the 2nd response is completely finalized and rendered before opening `AuthModal` in `"login"` mode.

## 3. Future Extensibility

- **Phase 3 (Tools & Search):** Register SerpAPI Google Search, Image Search, and function calling inside `orchestrator.js`, keeping Groq built-in tools disabled.
- **Phase 4 (Long-Term Memory):** Add cross-conversation memory retrieval and extraction for authenticated users.
- **Phase 5 (Advanced Context):** Add embeddings, semantic retrieval, and summarization.
