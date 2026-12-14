# Security Architecture (Phase 2.1)

## Implemented Controls

- **Password Storage:** `bcryptjs` with configurable `BCRYPT_SALT_ROUNDS` (default `12`) and strict `<= 72` UTF-8 byte enforcement. `passwordHash` has `select: false`.
- **Opaque User & Guest Sessions:** Both user sessions (`novachat_session`) and guest sessions (`novachat_guest_session`) use 256-bit random tokens stored as `SHA-256` hashes in MongoDB inside `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookies, with explicit server-side expiration checks.
- **Atomic Guest Quota Enforcement:** `reserveGuestRequest()` uses a single atomic MongoDB `findOneAndUpdate` (`status: "active", expiresAt: { $gt: now }, requestsUsed: { $lt: maxRequests }`) so simultaneous requests across browser tabs cannot exceed `GUEST_MAX_REQUESTS`. Client counters are never trusted.
- **Bypass Prevention:** Deleting/clearing a guest chat (`DELETE /api/guest/conversation`), refreshing the page, clicking New Chat, or invoking edit/regenerate cannot reset or exceed guest quota.
- **Anonymous Abuse Controls:** Database-backed rate limiting (`RateLimit`) enforces per-IP guest limits (`15 req/min`), shared global guest safeguard (`500 req/hr`), auth brute-force limits, and per-user limits. Guest messages are bounded by `GUEST_MAX_MESSAGE_LENGTH` (`2000`) and `GUEST_MAX_OUTPUT_TOKENS` (`1024`).
- **Fail-Closed Persistence:** If MongoDB is unavailable, guest chat fails safely (`503 DATABASE_ERROR`) instead of bypassing guest quota enforcement.
- **Authorization & IDOR Prevention:** User queries enforce `ownerType: "user"` (or legacy non-guest) + `userId`; guest queries enforce `ownerType: "guest"` + `guestSessionId` + `userId: null`. Guest migration requires BOTH valid `requireAuth()` AND valid guest cookie, and rejects cross-user claiming (`409 GUEST_MIGRATION_CONFLICT`).
- **CSRF, Validation & Safe Rendering:** `assertSameOrigin(request)` on state-changing routes, strict Zod schemas (`.strict()`), `isValidObjectId()`, `react-markdown` without raw HTML and with protocol sanitization, and `server-only` isolation for secrets.
