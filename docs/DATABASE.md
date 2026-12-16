# Database Design (MongoDB & Mongoose — Phase 2.1)

## 1. Connection Setup (`src/lib/mongodb.js`)

- Uses Mongoose with `MONGODB_URI` (`mongodb+srv://` or `mongodb://`), cached across hot reloads and serverless invocations via `globalThis.__mongooseCache`.
- Never connects during Next.js static build steps.

## 2. Collection Schemas & Indexes

### `users` (`src/models/User.js`)
- `name`, `email` (unique, normalized), `passwordHash` (`select: false`), `avatarUrl`, `preferences: { theme, preferredLanguage }`, `lastLoginAt`, timestamps.

### `sessions` (`src/models/Session.js`)
- `userId`, `tokenHash` (`SHA-256`, unique), `userAgent`, `expiresAt` (TTL index `expireAfterSeconds: 0` + explicit expiration check), `lastAccessedAt`, `createdAt`.

### `guestsessions` (`src/models/GuestSession.js`)
- Fields: `tokenHash` (unique `SHA-256` hash of HTTP-only cookie), `requestsUsed`, `completedResponses`, `conversationId`, `status` (`"active" | "exhausted" | "migrated" | "expired"`), `migratedToUserId`, `migratedAt`, `lastAccessedAt`, `expiresAt`, timestamps.
- Indexes:
  - `{ tokenHash: 1 }` (`unique: true`)
  - `{ expiresAt: 1 }` (`expireAfterSeconds: 0` TTL index)
  - `{ status: 1, expiresAt: 1 }`

### `conversations` (`src/models/Conversation.js`)
- Ownership fields: `ownerType` (`"user" | "guest"`), `userId` (`ObjectId | null`), `guestSessionId` (`ObjectId | null`), `guestExpiresAt` (`Date | null`).
- Schema `pre("validate")` hook enforces **exactly one valid owner** (`user` with `userId` and null `guestSessionId`, or `guest` with `guestSessionId` and null `userId`).
- Other fields: `title`, `isPinned`, `isArchived`, `messageCount`, `nextSequence`, `activeLock`, `lastMessageAt`, timestamps.
- Indexes:
  - `{ userId: 1, isArchived: 1, isPinned: -1, lastMessageAt: -1 }`
  - `{ ownerType: 1, userId: 1, isArchived: 1, isPinned: -1, lastMessageAt: -1 }`
  - `{ ownerType: 1, guestSessionId: 1 }`
  - `{ ownerType: 1, guestExpiresAt: 1 }`
  - `{ userId: 1, title: "text" }`

### `messages` (`src/models/Message.js`)
- Ownership fields: `ownerType` (`"user" | "guest"`), `userId` (`ObjectId | null`), `guestSessionId` (`ObjectId | null`), `guestExpiresAt` (`Date | null`).
- Single-owner `pre("validate")` hook matches `Conversation`.
- Indexes:
  - `{ conversationId: 1, sequence: 1 }` (`unique: true`)
  - `{ userId: 1, conversationId: 1, sequence: 1 }` (partial filter `userId: { $type: "objectId" }`)
  - `{ guestSessionId: 1, conversationId: 1, sequence: 1 }` (partial filter `guestSessionId: { $type: "objectId" }`)
  - `{ conversationId: 1, requestId: 1, role: 1 }` (`unique: true`, partial filter `requestId: { $type: "string" }`)
  - `{ ownerType: 1, guestExpiresAt: 1 }`
  - `{ plainText: "text" }`

### `ratelimits` (`src/models/RateLimit.js`)
- `key` (unique), `count`, `resetAt` (`expireAfterSeconds: 0` TTL index) for user, guest IP, auth, and shared server safeguards.

### `searchcaches` (`src/models/SearchCache.js`)
- Fields: `cacheKey` (SHA-256 hash of `{ engine, normalizedQuery, hl, gl, limit }`, unique), `engine` (`"google" | "google_images"`), `query`, `parameters`, `results`, `hitCount`, `expiresAt`, timestamps.
- Indexes: `{ expiresAt: 1 }` (`expireAfterSeconds: 0` TTL index) and `{ engine: 1, expiresAt: 1 }`.
- Cache reads always verify `expiresAt > now` explicitly.

### `searchusages` (`src/models/SearchUsage.js`)
- Fields: `periodKey` (`"YYYY-MM"` UTC), `scope` (`"global" | "user"`), `userId`, `limit`, `reservedCount`, `webSearches`, `imageSearches`, `cacheHits`, `successfulSearches`, `failedSearches`, `lastSearchAt`, timestamps.
- Unique index on `{ periodKey: 1, scope: 1, userId: 1 }` for atomic quota enforcement.

### `memories` (`src/models/Memory.js`)
- Fields: `userId`, `category` (`identity`, `preferences`, `education`, `skills`, `projects`, `goals`, `custom_instructions`, `other`), `key` (lowercase normalized), `value`, `description`, `source` (`automatic`, `explicit`, `manual`), `sourceConversationId`, `sourceMessageId`, `importance`, `status` (`active`, `inactive`), `lastAccessedAt`, timestamps.
- Indexes:
  - Partial unique index on `{ userId: 1, key: 1, status: 1 }` (`partialFilterExpression: { status: "active" }`) preventing duplicate active keys even under concurrent requests.
  - Compound retrieval indexes on `{ userId: 1, status: 1, category: 1, importance: -1, updatedAt: -1 }` and `{ userId: 1, status: 1, updatedAt: -1 }`.

### `memoryevents` (`src/models/MemoryEvent.js`)
- Fields: `userId`, `memoryId`, `action` (`created`, `updated`, `deleted`, `disabled`, `enabled`, `accessed`), `category`, `key`, `source`, `requestId`, `expiresAt` (TTL index `expireAfterSeconds: 0`), `createdAt`.
- Never stores sensitive memory `value` or conversation messages so deleted memory values are not retained in logs.

### User, Conversation & Message Extensions (Phases 4–5)
- `User.preferences` adds `memoryEnabled` (`true` default), `automaticMemoryEnabled` (`true` default), and `crossChatHistoryEnabled` (`false` opt-in default).
- `Conversation` adds `contextRevision` (incremented on edit/regenerate), `summaryVersion`, and `isTemporary` / `temporaryExpiresAt`.
- `Memory` adds `embedding` (`[Number]`, `select: false`), `embeddingModel`, `embeddingDimensions`, `embeddingStatus`, `embeddingUpdatedAt`, and `embeddingSourceHash`.

### `conversationsummaries` (`src/models/ConversationSummary.js`)
- Fields: `userId`, `conversationId`, `summary` (`overview`, `decisions`, `requirements`, `unresolvedTasks`, `relevantFacts`), `coveredFromSequence`, `coveredThroughSequence`, `coveredMessageIds`, `sourceRevision`, `version`, `estimatedTokenCount`, `status` (`"active" | "invalidated"`).
- Partial unique index on `{ conversationId: 1, status: 1 }` (`status: "active"`).

### `contextchunks` (`src/models/ContextChunk.js`)
- Fields: `userId`, `conversationId`, `conversationTitle`, `messageIds`, `startSequence`, `endSequence`, `text`, `embedding`, `embeddingModel`, `embeddingDimensions`, `embeddingStatus`, `sourceHash`, `sourceRevision`, `status`, `estimatedTokenCount`.
- Unique index on `{ userId: 1, conversationId: 1, startSequence: 1, endSequence: 1, sourceRevision: 1 }`.

### `executiontraces` (`src/models/ExecutionTrace.js`)
- Metadata-only telemetry (`timings`, `tokens`, `contextBreakdown`, `retrieval`, `tools`, `provenance`, `errorCode`, TTL `expiresAt`) strictly scoped by `userId` and `{ userId, requestId }`.

### Phase 3 `Message` Extensions (`src/models/Message.js`)
- `contentBlockSchema` explicitly declares `images` and `sources` arrays alongside `text` and `data`.
- `metadata` adds `searchQueries: [String]` alongside `toolsUsed: [String]`.

## 3. Guest Cleanup & Migration Invariants

- **Migration (`migrateGuestConversationToUser`):** Transfers `ownerType` from `"guest"` to `"user"`, sets `userId`, clears `guestSessionId` and `guestExpiresAt` (`null`), and marks `GuestSession.status = "migrated"`.
- **Safe Guest Cleanup (`cleanupExpiredGuestData`):** Deleting an expired `GuestSession` via MongoDB TTL does not automatically remove its `Conversation` or `Message` documents. `cleanupExpiredGuestData()` explicitly filters `{ ownerType: "guest", userId: null, guestExpiresAt: { $lte: now } }` so migrated user conversations (`ownerType: "user"`, `userId != null`, `guestExpiresAt: null`) can never be deleted by guest cleanup.

## 4. Backward Compatibility & Transactions

- Existing Phase 2 user documents without an explicit `ownerType` field remain accessible via `userOwnerFilter(userObjectId)` (`{ userId, $or: [{ ownerType: "user" }, { ownerType: { $exists: false } }] }`).
- Multi-document mutations (migration, deletion, edit/regenerate) use MongoDB ACID transactions on replica sets / Atlas (`runInOptionalTransaction`) and fall back to lock-guarded ordered operations on standalone local MongoDB.

## 5. Phase 6 Collections & Schema Extensions

- **`attachments` (`src/models/Attachment.js`) & GridFS (`attachments.files` / `attachments.chunks`):** Tracks `userId`, `conversationId`, `storageId`, `originalName`, `mimeType`, `extension`, `sizeBytes`, `checksum`, `status` (`uploaded | processing | ready | failed | deleting`), `pageCount`, `extractedCharacterCount`, `chunkCount`, `isTruncated`, `warnings`, `csvSummary`, `isTemporary`, and `expiresAt`.
- **`documentchunks` (`src/models/DocumentChunk.js`):** Stores extracted document segments (`attachmentId`, `chunkIndex` unique index, `text`, `pageStart/End`, `sectionTitle`, `lineStart/End`, `embedding`, `embeddingStatus`, `estimatedTokenCount`, `sourceHash`, `expiresAt`).
- **`messages` (`src/models/Message.js`) Extensions:** `contentBlockSchema` adds `attachments` and `document_sources` block fields alongside `text`, `images`, `sources`, and `data`.
- **`feedbacks` (`src/models/Feedback.js`):** User-scoped `{ userId, messageId }` unique feedback (`rating`: `"positive" | "negative"`, optional `reason`).
- **`sharedconversations` (`src/models/SharedConversation.js`):** Snapshot storage keyed by unique `SHA-256` `tokenHash`, excluding private attachments and memories, supporting `isRevoked` and optional `expiresAt`.
- **`usagelogs` (`src/models/UsageLog.js`) & `adminauditlogs` (`src/models/AdminAuditLog.js`):** Per-operation token/duration/cache logs with `expiresAt` retention and immutable admin action records.
- **`users` (`src/models/User.js`) Extensions:** Adds `role` (`"user" | "admin"`), `accountStatus` (`"active" | "suspended"`), `limitsOverride`, and `preferences.{customInstructions, responseStyle, applyCustomInstructionsInTemp}`.
