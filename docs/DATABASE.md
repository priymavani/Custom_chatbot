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

## 3. Guest Cleanup & Migration Invariants

- **Migration (`migrateGuestConversationToUser`):** Transfers `ownerType` from `"guest"` to `"user"`, sets `userId`, clears `guestSessionId` and `guestExpiresAt` (`null`), and marks `GuestSession.status = "migrated"`.
- **Safe Guest Cleanup (`cleanupExpiredGuestData`):** Deleting an expired `GuestSession` via MongoDB TTL does not automatically remove its `Conversation` or `Message` documents. `cleanupExpiredGuestData()` explicitly filters `{ ownerType: "guest", userId: null, guestExpiresAt: { $lte: now } }` so migrated user conversations (`ownerType: "user"`, `userId != null`, `guestExpiresAt: null`) can never be deleted by guest cleanup.

## 4. Backward Compatibility & Transactions

- Existing Phase 2 user documents without an explicit `ownerType` field remain accessible via `userOwnerFilter(userObjectId)` (`{ userId, $or: [{ ownerType: "user" }, { ownerType: { $exists: false } }] }`).
- Multi-document mutations (migration, deletion, edit/regenerate) use MongoDB ACID transactions on replica sets / Atlas (`runInOptionalTransaction`) and fall back to lock-guarded ordered operations on standalone local MongoDB.
