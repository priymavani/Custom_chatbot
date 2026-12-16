# Authentication & Session Architecture (Phase 2.1)

## 1. Public Root & Optional Authentication

- The root route `/` (`src/app/(chat)/page.js`) is publicly accessible without redirecting to `/login`.
- If a valid `novachat_session` cookie exists, the user is rendered in **authenticated mode** with their saved MongoDB conversations.
- If no authenticated session exists, the user is rendered in **guest mode** without automatically opening any login modal on first visit.
- Standalone `/login` and `/signup` pages remain accessible (`(auth)/layout.js` redirects already-authenticated users to `/`).

## 2. User Signup, Login & Logout Flows

- **Signup (`POST /api/auth/register`):** Validates `name`, `email`, `password` (8 chars min, `<= 72` UTF-8 bytes), and `confirmPassword`; hashes with `bcryptjs`; creates `User` and `Session`; sets `novachat_session` HTTP-only cookie.
- **Login (`POST /api/auth/login`):** Verifies credentials with generic `401 INVALID_CREDENTIALS` on mismatch, updates `lastLoginAt`, creates `Session`, sets `novachat_session` cookie.
- **Logout (`POST /api/auth/logout`):** Deletes the active `Session` from MongoDB, clears `novachat_session`, resets Zustand state back to clean guest mode, and loads fresh guest session state.

## 3. Authentication Modal (`AuthModal.jsx`)

- Reuses `LoginForm` and `SignupForm` inside a single Radix `Dialog` (`mode: "login" | "signup"`).
- Defaults to **Login** when triggered by `GUEST_LIMIT_REACHED` (`auth.required` SSE event or `403` response) or the sidebar `Log in` button; users can switch to **Signup** inside the same modal without losing their guest conversation.
- Includes the `"Save this conversation to my account"` checkbox (checked by default) when a guest conversation exists, invoking `POST /api/guest/migrate` after authentication and offering retry on transient migration failure.

## 4. Guest Session Cookies (`novachat_guest_session`)

- Created lazily only when an unauthenticated visitor sends their first message (`createGuestSession`).
- 256-bit cryptographically random token (`crypto.randomBytes(32).toString("base64url")`); only `SHA-256` hash is persisted in `GuestSession`.
- Cookie flags: `httpOnly: true`, `secure: NODE_ENV === "production"`, `sameSite: "lax"`, `path: "/"`, `expires` set from `GUEST_SESSION_TTL_HOURS` (default `24h`).

## 5. Security Controls & Account Lifecycle (Phase 6)

- **Change Password (`POST /api/auth/change-password`):** Verifies current password, updates `passwordHash`, and immediately revokes all other active device sessions.
- **Session Management & Global Logout:** `GET /api/auth/sessions`, `DELETE /api/auth/sessions?sessionId=...`, and `POST /api/auth/logout-all` allow users to inspect active sessions and terminate all device sessions.
- **Account Suspension:** Suspended accounts (`User.accountStatus === "suspended"`) are blocked at login (`403 ACCOUNT_SUSPENDED`), all existing sessions are deleted immediately, and `validateSessionToken()` rejects any remaining tokens.
- **Account Deletion (`POST /api/auth/delete-account`):** Requires password verification plus explicit `"DELETE MY ACCOUNT"` confirmation, cascading deletion across all MongoDB collections and GridFS binary storage.
- **Password Recovery & Email Verification Limitation:** No SMTP/email delivery provider is configured; password reset emails and email verification remain intentionally disabled rather than emitting fake confirmation states.
