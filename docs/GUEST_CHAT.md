# Guest Chat Architecture (Phase 2.1)

## 1. Public Chatbot Route & Modes

- `/` (`src/app/(chat)/page.js`) renders the full chatbot UI immediately for both unauthenticated guests and authenticated users without redirecting to `/login` or showing a login modal on initial arrival.
- **Guest Mode:** Displays the active guest conversation, remaining free requests indicator, New Chat, theme toggle, and `Log in` / `Sign up` buttons in the sidebar. Private user endpoints (`/api/conversations`, `/api/user/*`, `/api/guest/migrate`) remain strictly inaccessible (`401`).
- **Authenticated Mode:** Loads the user's saved MongoDB conversations, search, archive, and profile settings.

## 2. Guest Session Lifecycle

1. Visiting `/` triggers `GET /api/guest/session` and `GET /api/guest/conversation` (no DB document is created for passive visitors without a cookie).
2. On the guest's **first submitted message**, `POST /api/chat` lazily creates a `GuestSession` (`status: "active"`, `expiresAt = now + GUEST_SESSION_TTL_HOURS`) and sets the HTTP-only `novachat_guest_session` cookie.
3. A single temporary `Conversation` (`ownerType: "guest"`, `userId: null`, `guestSessionId`, `guestExpiresAt`) is created and linked to `GuestSession.conversationId`.

## 3. Quota Accounting Policy

Configured via `GUEST_MAX_REQUESTS` (default `2`), `GUEST_MAX_MESSAGE_LENGTH` (`2000`), and `GUEST_MAX_OUTPUT_TOKENS` (`1024`):
- **Pre-provider failures** (e.g., payload validation error, context budget error, missing key before calling Groq) release the reserved slot via `releaseGuestReservation()`.
- **Provider-initiated requests** (completed responses, user-stopped partial responses, mid-stream failures, and guest edit/regeneration attempts) consume 1 request slot to prevent unlimited free provider usage.
- **Idempotent retries** matching an already-completed `(conversationId, requestId)` replay the stored response without consuming additional quota.
- After the 2nd response finishes rendering (`message.completed` followed by `auth.required`), `AuthModal` opens automatically in `login` mode. If the user dismisses the modal, existing messages remain readable and copyable, while further AI generation remains blocked (preserving any unsent draft and reopening `AuthModal` on submit).

## 4. Guest-to-User Migration (`POST /api/guest/migrate`)

1. Validates authenticated `userId` (`requireAuth`) and `novachat_guest_session` cookie.
2. Rejects expired (`410`) or cross-user already-migrated (`409 GUEST_MIGRATION_CONFLICT`) guest sessions; returns idempotently if already migrated to the same `userId`.
3. Checks that no active generation lock holds the conversation (`409 CONCURRENT_GENERATION`).
4. Transfers `Conversation` and all `Message` documents from `{ ownerType: "guest", guestSessionId }` to `{ ownerType: "user", userId }` and clears `guestExpiresAt: null` inside `runInOptionalTransaction`.
5. Marks `GuestSession.status = "migrated"`, clears the guest cookie, refreshes the sidebar, and keeps the migrated conversation active.

## 5. Expiration & Safe Cleanup

MongoDB's TTL index on `GuestSession.expiresAt` removes expired `GuestSession` documents asynchronously, which does **not** cascade-delete `Conversation` or `Message` documents. `cleanupExpiredGuestData()` safely removes expired un-migrated guest conversations and messages by strictly filtering `{ ownerType: "guest", userId: null, guestExpiresAt: { $lte: now } }`, guaranteeing migrated user conversations are never removed.
