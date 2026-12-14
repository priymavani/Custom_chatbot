# Phase 2.1 — Guest Chat Experience & Authentication Popup Report

## 1. Objective

Enable an immediate, frictionless guest-first chatbot experience at `/` with up to `GUEST_MAX_REQUESTS` (`2`) free AI turns, followed by an automatic Login/Signup popup (`AuthModal`) and seamless ownership migration of the guest conversation into MongoDB upon authentication.

## 2. Implemented Changes

- **Public Root Route:** Removed mandatory unauthenticated redirect from `src/app/(chat)/layout.js` and `src/app/(chat)/page.js`, passing optional `initialUser` and `guestMaxRequests` from server config.
- **Guest Configuration & Models:** Added `getGuestConfig()` (`src/config/app.config.js`), `GuestSession` model (`src/models/GuestSession.js`), and single-owner validation (`ownerType: "user" | "guest"`, `userId`, `guestSessionId`, `guestExpiresAt`) on `Conversation` and `Message`.
- **Guest Services:** Implemented `guestSession.service.js`, `guestChat.service.js`, and `guestMigration.service.js` covering lazy cookie/session creation, atomic quota reservation/release, single-conversation ownership, quota-preserving deletion, idempotent migration, and safe expired-data cleanup.
- **Dual-Mode APIs & Guest Endpoints:** Added `GET /api/guest/session`, `GET/DELETE /api/guest/conversation`, and `POST /api/guest/migrate`; updated `POST /api/chat`, `edit/route.js`, `regenerate/route.js`, and `orchestrator.js` to support both guest and authenticated flows with `guest.usage` and `auth.required` SSE events.
- **Auth Modal & Guest UI:** Built `AuthModal.jsx` (reusing `LoginForm` and `SignupForm` with `"Save this conversation to my account"` checkbox and migration retry handling), updated `chatStore.js`, `useChat.js`, `Sidebar.jsx`, `ChatHeader.jsx`, `ChatInput.jsx`, and `ChatContainer.jsx`.

## 3. Automated Test Results

Executed with `npm test` (Vitest + React Testing Library + isolated `MongoMemoryServer`, Groq responses mocked):
- **Test Files:** 11 passed (11)
- **Total Tests:** 59 passed (59)
- **New/Updated Coverage:**
  - `tests/guestServices.test.js` (4 tests): token hashing, explicit expiration, concurrent atomic reservation race protection, `requestId` idempotency, delete-doesn't-reset-quota, cross-guest/user isolation, migration preserving IDs/order, cross-user claim blocking, and safe expired guest cleanup.
  - `tests/apiRoute.test.js` (6 tests): protected private endpoints (`401`), `GUEST_CHAT_DISABLED` (`401`), full 2-request guest journey (`conversation.created`, `guest.usage`, `auth.required` after `message.completed`), 3rd request & regeneration bypass blocked (`403 GUEST_LIMIT_REACHED`), CSRF (`403`), Groq error normalization, and authenticated SSE persistence.
  - `tests/chatStore.test.js` (4 tests) and `tests/components.test.jsx` (10 tests): guest state initialization, `AuthModal` login default / signup switch / save opt-out, draft preservation when quota reached, guest sidebar, and public `ChatContainer` guest rendering.

## 4. Live Integration Test Results

- **Not executed:** `MONGODB_URI` is not yet configured in `.env` / `.env.local` in this workspace, so live Atlas/local MongoDB + live Groq end-to-end smoke testing was not executed. All database, migration, and API tests ran against an isolated `MongoMemoryServer` instance with mocked Groq streams.

## 5. Known Limitations

- Cookie + IP rate limits deter casual resets in the same browser, but cannot prevent abuse across separate browsers, devices, or networks.
- `cleanupExpiredGuestData()` is provided as a server-side service function; scheduling it as a periodic cron/worker job in production is recommended (MongoDB TTL deletes `GuestSession` automatically, while `cleanupExpiredGuestData()` cleans up un-migrated `Conversation`/`Message` docs).
- Multi-document mutations use ACID transactions on replica sets/Atlas and ordered lock-guarded updates on standalone MongoDB.
