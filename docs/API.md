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
    "content": [{ "type": "text", "text": "Latest Next.js release features" }]
  },
  "searchMode": "auto",
  "isTemporary": false,
  "requestId": "req_unique_123"
}
```

- `searchMode`: optional enum `"auto"` (default), `"web"`, `"images"`, `"none"`.
- `isTemporary`: optional boolean (`false` by default) to start an isolated Temporary Chat excluded from persistent memory and saved sidebar history.
- Same `searchMode` validation applies to `POST /api/conversations/:id/messages/:messageId/edit` and `.../regenerate`.

---

## Persistent Memory Endpoints (Authenticated Only)

All `/api/memories*` endpoints require `requireAuth()`. Mutating requests enforce `assertSameOrigin(request)`.

- `GET /api/memories`: Paginated user-scoped retrieval (`page`, `limit`, `category`, `status`, `search`).
- `POST /api/memories`: Manually creates or updates a validated memory (`category`, optional `key`, `value`, optional `description`).
- `DELETE /api/memories`: Deletes all memories belonging to the user; requires `{ "confirm": true }`.
- `GET /api/memories/:id`, `PATCH /api/memories/:id`, `DELETE /api/memories/:id`: User-scoped read, update, and permanent deletion (`404 MEMORY_NOT_FOUND` for missing or non-owned IDs).
- `GET /api/memories/settings`, `PATCH /api/memories/settings`: Retrieves or updates `memoryEnabled` and `automaticMemoryEnabled` plus active memory count and limit.

### Phase 4 SSE Memory Events
- `memory.used`: `{"count": 2}`
- `memory.saved`: `{"memoryId": "...", "category": "identity", "key": "identity.preferred_name", "description": "..."}`
- `memory.updated`: `{"memoryId": "...", "category": "...", "key": "...", "description": "..."}`
- `memory.deleted`: `{"memoryId": "...", "key": "...", "category": "..."}`
- `context.prepared`: `{"estimatedInputTokens": 3200, "memoryCount": 3, "historicalChunkCount": 2, "summaryUsed": true, "retrievalMode": "hybrid"}`
- `context.retrieved`: `{"provenance": [{"type": "historical_conversation", "label": "StockMaster Architecture", "conversationId": "...", "count": 1}]}`
- `context.summary_updated`: `{"version": 2, "coveredThroughSequence": 16}`
- `inspector.completed`: `{"trace": { ...sanitizedExecutionTrace }}`

---

## AI Inspector & Context Privacy Endpoints (Phase 5)

All inspector and context-index endpoints require `requireAuth()`. Guest and Temporary Chat turns never persist `ExecutionTrace` records.

- `GET /api/inspector/requests`: Paginated user-scoped execution traces (`page`, `limit`), rate-limited and gated by `AI_INSPECTOR_ENABLED`.
- `GET /api/inspector/requests/:requestId`: Fetch a single execution trace owned by the authenticated user.
- `DELETE /api/context/indexes`: Permanently deletes all derived cross-chat `ContextChunk` records for the authenticated user (`{ "confirm": true }` required).

#### Guest Search Restricted (`403 Forbidden`)
Returned when a guest explicitly requests `searchMode: "web"` or `"images"` while `GUEST_WEB_SEARCH_ENABLED=false` (does not consume guest quota):
```json
{
  "success": false,
  "error": {
    "code": "SEARCH_NOT_ALLOWED",
    "message": "Log in or create an account to use live web search.",
    "retryable": false
  },
  "requiresAuthentication": true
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
- `POST /api/auth/change-password`, `POST /api/auth/logout-all`, `GET/DELETE /api/auth/sessions`, `POST /api/auth/delete-account`
- `GET /api/conversations`, `POST /api/conversations`, `GET/PATCH/DELETE /api/conversations/:id`, `GET /api/conversations/:id/messages` *(all strictly `requireAuth()` and user-scoped — guests receive `401`)*
- `GET /api/conversations/:id/export?format=md|txt|json&confirmTemporary=true`
- `POST/DELETE /api/conversations/:id/share` & public read-only `GET /api/share/:token` *(gated by `CHAT_SHARING_ENABLED`)*
- `POST/DELETE /api/messages/:id/feedback`
- `POST/GET /api/attachments`, `GET/DELETE /api/attachments/:id`, `GET /api/attachments/:id/download`, `POST /api/attachments/:id/process`
- `GET /api/admin/overview`, `GET /api/admin/users`, `PATCH /api/admin/users/:id`, `GET /api/admin/usage`, `GET /api/admin/health` *(all strictly `requireAdmin()`)*
- `POST /api/internal/maintenance` *(requires `MAINTENANCE_SECRET` header/Bearer token)*
- `GET /api/health` *(public liveness)* & `GET /api/health/ready` *(DB ping readiness)*
- `GET/PATCH /api/user/profile`, `GET/PATCH /api/user/settings` *(strictly `requireAuth()`)*

## Document RAG SSE Events (Phase 6)

- `document.processing`, `document.ready`, `document.retrieved`, `document.sources` (`{"documentSources":[...]}`)

## Error Codes

`MISSING_API_KEY`, `INVALID_API_KEY`, `INVALID_REQUEST`, `PAYLOAD_TOO_LARGE`, `CONTEXT_BUDGET_EXCEEDED`, `TOKEN_LIMIT_EXCEEDED`, `UNSUPPORTED_MODEL`, `RATE_LIMIT_EXCEEDED`, `INSUFFICIENT_QUOTA`, `PROVIDER_UNAVAILABLE`, `NETWORK_ERROR`, `REQUEST_TIMEOUT`, `STREAM_INTERRUPTED`, `REQUEST_ABORTED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `CONCURRENT_GENERATION`, `DUPLICATE_EMAIL`, `INVALID_CREDENTIALS`, `GUEST_LIMIT_REACHED`, `GUEST_SESSION_EXPIRED`, `GUEST_SESSION_INVALID`, `GUEST_CHAT_DISABLED`, `GUEST_MIGRATION_FAILED`, `GUEST_MIGRATION_CONFLICT`, `AUTHENTICATION_REQUIRED`, `FILE_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE`, `STORAGE_QUOTA_EXCEEDED`, `ATTACHMENT_NOT_FOUND`, `ATTACHMENT_LIMIT_EXCEEDED`, `DOCUMENT_PROCESSING_FAILED`, `DOCUMENT_TOO_LARGE`, `DOCUMENT_TIMEOUT`, `SCANNED_PDF_UNSUPPORTED`, `RESOURCE_LIMIT_EXCEEDED`, `ACCOUNT_SUSPENDED`, `MAINTENANCE_UNAUTHORIZED`, `DATABASE_ERROR`, `INTERNAL_ERROR`.
