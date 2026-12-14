# API Reference (Phase 2.1)

All endpoints run on the Next.js Node.js runtime (`export const runtime = "nodejs"`). State-changing routes enforce `assertSameOrigin(request)`.

---

## Guest Endpoints

### `GET /api/guest/session`
Returns safe server-tracked guest usage metadata without creating a database document if no guest cookie exists:
```json
{
  "mode": "guest",
  "enabled": true,
  "hasSession": true,
  "requestsUsed": 1,
  "completedResponses": 1,
  "maxRequests": 2,
  "remainingRequests": 1,
  "requiresAuthentication": false
}
```
Expired, migrated, or invalid guest cookies are cleared automatically on response.

### `GET /api/guest/conversation`
Returns the single active temporary conversation and chronological messages belonging to the validated guest session (`{ "conversation": ..., "messages": [...], "guestUsage": {...} }`).

### `DELETE /api/guest/conversation`
Deletes the guest's temporary conversation and messages while **preserving** `requestsUsed`, `completedResponses`, and `status` so deleting or starting a New Chat never resets guest quota.

### `POST /api/guest/migrate`
Requires both a valid authenticated session (`requireAuth`) and a valid `novachat_guest_session` cookie. Transfers ownership of the guest conversation and its messages to the authenticated user, removes `guestExpiresAt`, marks `GuestSession` as `"migrated"`, clears the guest cookie, and returns:
```json
{
  "success": true,
  "migrated": true,
  "alreadyMigrated": false,
  "conversation": { "id": "...", "ownerType": "user", "title": "...", ... }
}
```

---

## Chat, Edit & Regenerate Endpoints (Dual Mode)

### `POST /api/chat`
Supports both authenticated users and anonymous guests (`GUEST_CHAT_ENABLED=true`):

```json
{
  "conversationId": null,
  "message": {
    "content": [{ "type": "text", "text": "My name is Priy." }]
  },
  "requestId": "req_unique_123"
}
```

#### Guest Quota Exhausted Response (`403 Forbidden`)
```json
{
  "success": false,
  "error": {
    "code": "GUEST_LIMIT_REACHED",
    "message": "Log in or create an account to continue chatting.",
    "retryable": false
  },
  "requiresAuthentication": true,
  "guestUsage": {
    "mode": "guest",
    "requestsUsed": 2,
    "completedResponses": 2,
    "maxRequests": 2,
    "remainingRequests": 0,
    "requiresAuthentication": true
  }
}
```

#### SSE Events (`200 OK`, `text/event-stream`)
- `conversation.created`: `{"conversation":{...}}`
- `message.start`: `{"messageId":"...","conversationId":"...","userMessageId":"...","provider":"Groq","model":"GPT-OSS 20B","modelId":"openai/gpt-oss-20b"}`
- `text.delta`: `{"text":"..."}`
- `usage`: `{"usage":{...},"contextStats":{...}}`
- `guest.usage` *(guest mode only)*: `{"mode":"guest","requestsUsed":2,"completedResponses":2,"maxRequests":2,"remainingRequests":0,"requiresAuthentication":true}`
- `message.completed`: `{"messageId":"...","conversationId":"...","finishReason":"stop"}`
- `auth.required` *(guest mode when limit reached)*: `{"reason":"GUEST_LIMIT_REACHED"}`
- `error`: `{"code":"...","message":"...","retryable":true}`
- `done`: `{}`

### `POST /api/conversations/:id/messages/:messageId/edit` & `.../regenerate`
Support authenticated users (owned user conversations) and guests with remaining quota (atomically reserving 1 guest request slot and blocking with `403 GUEST_LIMIT_REACHED` when exhausted).

---

## Authentication, Conversation & User Endpoints (Protected)

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/conversations`, `POST /api/conversations`, `GET/PATCH/DELETE /api/conversations/:id`, `GET /api/conversations/:id/messages` *(all strictly `requireAuth()` and user-scoped — guests receive `401`)*
- `GET/PATCH /api/user/profile`, `GET/PATCH /api/user/settings` *(strictly `requireAuth()`)*

## Error Codes

`MISSING_API_KEY`, `INVALID_API_KEY`, `INVALID_REQUEST`, `PAYLOAD_TOO_LARGE`, `CONTEXT_BUDGET_EXCEEDED`, `TOKEN_LIMIT_EXCEEDED`, `UNSUPPORTED_MODEL`, `RATE_LIMIT_EXCEEDED`, `INSUFFICIENT_QUOTA`, `PROVIDER_UNAVAILABLE`, `NETWORK_ERROR`, `REQUEST_TIMEOUT`, `STREAM_INTERRUPTED`, `REQUEST_ABORTED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `CONCURRENT_GENERATION`, `DUPLICATE_EMAIL`, `INVALID_CREDENTIALS`, `GUEST_LIMIT_REACHED`, `GUEST_SESSION_EXPIRED`, `GUEST_SESSION_INVALID`, `GUEST_CHAT_DISABLED`, `GUEST_MIGRATION_FAILED`, `GUEST_MIGRATION_CONFLICT`, `AUTHENTICATION_REQUIRED`, `DATABASE_ERROR`, `INTERNAL_ERROR`.
