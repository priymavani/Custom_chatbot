import "server-only";
import { getContextConfig } from "@/config/context.config";
import { getMemoryConfig } from "@/config/memory.config";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import Memory, { toPublicMemory } from "@/models/Memory";
import User from "@/models/User";
import { ensureMemoryEmbedding } from "@/services/embeddings/embedding.service";
import { resolveMemoryConflict } from "@/services/memory/memoryConflict.service";
import { recordMemoryEvent } from "@/services/memory/memoryEvent.service";
import { validateMemoryPayload } from "@/services/memory/memoryValidation.service";
import { parseMemoryInput, updateMemorySchema } from "@/validations/memory.validation";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const RETRIEVAL_CACHE_TTL_MS = 30 * 1000;
const userMemoryCache = new Map();

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function invalidateUserMemoryCache(userId) {
  if (!userId) return;
  userMemoryCache.delete(String(userId));
}

export async function getActiveUserMemories(userId, { config = getMemoryConfig() } = {}) {
  const key = String(userId);
  const now = Date.now();
  const cached = userMemoryCache.get(key);
  if (cached && now - cached.cachedAt < RETRIEVAL_CACHE_TTL_MS) {
    return cached.items;
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const docs = await Memory.find({
    userId: userObjectId,
    status: "active",
  })
    .sort({ importance: -1, updatedAt: -1 })
    .limit(config.maxItemsPerUser)
    .lean();

  const items = docs.map(toPublicMemory);
  userMemoryCache.set(key, { cachedAt: now, items });
  return items;
}

export async function getActiveUserMemoriesWithEmbeddings(
  userId,
  { config = getMemoryConfig() } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const docs = await Memory.find({
    userId: userObjectId,
    status: "active",
  })
    .select("+embedding")
    .sort({ importance: -1, updatedAt: -1 })
    .limit(config.maxItemsPerUser)
    .lean();

  return docs.map((doc) => ({
    ...toPublicMemory(doc),
    embedding: doc.embedding || null,
    embeddingModel: doc.embeddingModel || null,
    embeddingDimensions: doc.embeddingDimensions || null,
    embeddingStatus: doc.embeddingStatus || "pending",
    embeddingSourceHash: doc.embeddingSourceHash || null,
  }));
}

export async function listUserMemories(
  userId,
  { page = 1, limit = 25, category = "all", status = "active", search = "" } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const query = { userId: userObjectId };

  if (category && category !== "all") {
    query.category = category;
  }
  if (status && status !== "all") {
    query.status = status;
  }

  const trimmedSearch = String(search || "").trim();
  if (trimmedSearch) {
    const safeRegex = new RegExp(escapeRegex(trimmedSearch), "i");
    query.$or = [
      { key: { $regex: safeRegex } },
      { value: { $regex: safeRegex } },
      { description: { $regex: safeRegex } },
    ];
  }

  const skip = (page - 1) * limit;
  const [docs, total, activeCount] = await Promise.all([
    Memory.find(query).sort({ importance: -1, updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Memory.countDocuments(query),
    Memory.countDocuments({ userId: userObjectId, status: "active" }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    memories: docs.map(toPublicMemory),
    activeCount,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasMore: page < totalPages,
    },
  };
}

export async function getUserMemoryById(userId, memoryId) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const memObjectId = toObjectId(memoryId, "memoryId");

  const doc = await Memory.findOne({ _id: memObjectId, userId: userObjectId }).lean();
  if (!doc) {
    throw new AppError(ERROR_CODES.MEMORY_NOT_FOUND, "Memory not found.", {
      status: 404,
      retryable: false,
    });
  }

  return toPublicMemory(doc);
}

/**
 * Safely creates or conflict-resolves an active memory for an authenticated user.
 * Enforces per-user capacity limits and prevents duplicate active keys under races.
 */
export async function upsertUserMemory(
  userId,
  input,
  {
    source = "manual",
    sourceConversationId = null,
    sourceMessageId = null,
    requestId = null,
    config = getMemoryConfig(),
    contextConfig = getContextConfig(),
    embeddingProviderFn,
  } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const validated = validateMemoryPayload(input, { requireValue: true, config });

  const existingActive = await Memory.findOne({
    userId: userObjectId,
    key: validated.key,
    status: "active",
  });

  const resolution = resolveMemoryConflict({
    existingActive,
    incoming: validated,
    source,
  });

  if (resolution.decision === "noop" || resolution.decision === "skip") {
    return {
      operation: "unchanged",
      memory: toPublicMemory(existingActive),
    };
  }

  if (resolution.decision === "update" && existingActive) {
    const updated = await Memory.findOneAndUpdate(
      { _id: existingActive._id, userId: userObjectId },
      {
        $set: {
          ...resolution.updates,
          ...(sourceConversationId
            ? { sourceConversationId: toObjectId(sourceConversationId, "sourceConversationId") }
            : {}),
          ...(sourceMessageId
            ? { sourceMessageId: toObjectId(sourceMessageId, "sourceMessageId") }
            : {}),
        },
      },
      { returnDocument: "after", runValidators: true }
    );

    invalidateUserMemoryCache(userId);
    await ensureMemoryEmbedding(updated, {
      contextConfig,
      providerFn: embeddingProviderFn,
    });
    const pub = toPublicMemory(updated);
    await recordMemoryEvent({
      userId: userObjectId,
      memoryId: updated._id,
      action: "updated",
      category: pub.category,
      key: pub.key,
      source,
      requestId,
      config,
    });

    return {
      operation: "updated",
      memory: pub,
    };
  }

  const currentCount = await Memory.countDocuments({
    userId: userObjectId,
    status: "active",
  });
  if (currentCount >= config.maxItemsPerUser) {
    throw new AppError(
      ERROR_CODES.MEMORY_LIMIT_REACHED,
      `Maximum memory limit of ${config.maxItemsPerUser} saved memories reached. Delete old memories to add new ones.`,
      { status: 400, retryable: false }
    );
  }

  try {
    const created = await Memory.create({
      userId: userObjectId,
      category: validated.category,
      key: validated.key,
      value: validated.value,
      description: validated.description,
      source,
      sourceConversationId: sourceConversationId
        ? toObjectId(sourceConversationId, "sourceConversationId")
        : null,
      sourceMessageId: sourceMessageId
        ? toObjectId(sourceMessageId, "sourceMessageId")
        : null,
      importance: validated.importance,
      status: "active",
    });

    invalidateUserMemoryCache(userId);
    await ensureMemoryEmbedding(created, {
      contextConfig,
      providerFn: embeddingProviderFn,
    });
    const pub = toPublicMemory(created);
    await recordMemoryEvent({
      userId: userObjectId,
      memoryId: created._id,
      action: "created",
      category: pub.category,
      key: pub.key,
      source,
      requestId,
      config,
    });

    return {
      operation: "created",
      memory: pub,
    };
  } catch (error) {
    // Handle concurrent active-key unique index race gracefully by updating winning doc
    if (error?.code === 11000) {
      const winner = await Memory.findOneAndUpdate(
        { userId: userObjectId, key: validated.key, status: "active" },
        {
          $set: {
            category: validated.category,
            value: validated.value,
            description: validated.description,
            importance: validated.importance,
            ...(source === "manual" || source === "explicit" ? { source } : {}),
          },
        },
        { returnDocument: "after", runValidators: true }
      );
      if (winner) {
        invalidateUserMemoryCache(userId);
        const pub = toPublicMemory(winner);
        await recordMemoryEvent({
          userId: userObjectId,
          memoryId: winner._id,
          action: "updated",
          category: pub.category,
          key: pub.key,
          source,
          requestId,
          config,
        });
        return {
          operation: "updated",
          memory: pub,
        };
      }
    }
    throw error;
  }
}

export async function updateUserMemoryById(
  userId,
  memoryId,
  rawPatch,
  {
    config = getMemoryConfig(),
    contextConfig = getContextConfig(),
    embeddingProviderFn,
  } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const memObjectId = toObjectId(memoryId, "memoryId");
  const patch = parseMemoryInput(updateMemorySchema, rawPatch);

  const existing = await Memory.findOne({ _id: memObjectId, userId: userObjectId });
  if (!existing) {
    throw new AppError(ERROR_CODES.MEMORY_NOT_FOUND, "Memory not found.", {
      status: 404,
      retryable: false,
    });
  }

  const merged = validateMemoryPayload(
    {
      category: patch.category ?? existing.category,
      key: existing.key,
      value: patch.value ?? existing.value,
      description:
        patch.description !== undefined
          ? patch.description
          : patch.value !== undefined
            ? patch.value
            : existing.description,
      importance: patch.importance ?? existing.importance,
    },
    { requireValue: true, config }
  );

  existing.category = merged.category;
  existing.value = merged.value;
  existing.description = merged.description;
  existing.importance = merged.importance;
  if (patch.status !== undefined) {
    existing.status = patch.status;
  }

  try {
    await existing.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError(
        ERROR_CODES.MEMORY_CONFLICT,
        "An active memory with this key already exists.",
        { status: 409, retryable: false }
      );
    }
    throw error;
  }

  invalidateUserMemoryCache(userId);
  if (patch.value !== undefined || patch.description !== undefined || patch.category !== undefined) {
    await ensureMemoryEmbedding(existing, {
      contextConfig,
      providerFn: embeddingProviderFn,
    });
  }
  const pub = toPublicMemory(existing);
  const action =
    patch.status === "inactive"
      ? "disabled"
      : patch.status === "active"
        ? "enabled"
        : "updated";

  await recordMemoryEvent({
    userId: userObjectId,
    memoryId: existing._id,
    action,
    category: pub.category,
    key: pub.key,
    source: "manual",
    config,
  });

  return pub;
}

export async function deleteUserMemoryById(
  userId,
  memoryId,
  { source = "manual", requestId = null, config = getMemoryConfig() } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const memObjectId = toObjectId(memoryId, "memoryId");

  const deleted = await Memory.findOneAndDelete({
    _id: memObjectId,
    userId: userObjectId,
  });

  if (!deleted) {
    throw new AppError(ERROR_CODES.MEMORY_NOT_FOUND, "Memory not found.", {
      status: 404,
      retryable: false,
    });
  }

  invalidateUserMemoryCache(userId);

  await recordMemoryEvent({
    userId: userObjectId,
    memoryId: deleted._id,
    action: "deleted",
    category: deleted.category,
    key: deleted.key,
    source,
    requestId,
    config,
  });

  return {
    deletedId: String(deleted._id),
    key: deleted.key,
    category: deleted.category,
  };
}

export async function deleteUserMemoryByKeyOrMatch(
  userId,
  { key = null, query = "" } = {},
  { source = "explicit", requestId = null, config = getMemoryConfig() } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");

  let target = null;
  if (key) {
    target = await Memory.findOne({
      userId: userObjectId,
      key: String(key).trim().toLowerCase(),
      status: "active",
    });
  }

  if (!target && query) {
    const safeRegex = new RegExp(escapeRegex(String(query).trim()), "i");
    target = await Memory.findOne({
      userId: userObjectId,
      status: "active",
      $or: [
        { key: { $regex: safeRegex } },
        { value: { $regex: safeRegex } },
        { description: { $regex: safeRegex } },
      ],
    });
  }

  if (!target) {
    return null;
  }

  return deleteUserMemoryById(userId, String(target._id), {
    source,
    requestId,
    config,
  });
}

export async function deleteAllUserMemories(
  userId,
  { config = getMemoryConfig() } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");

  const result = await Memory.deleteMany({ userId: userObjectId });
  invalidateUserMemoryCache(userId);

  await recordMemoryEvent({
    userId: userObjectId,
    memoryId: null,
    action: "deleted",
    category: "all",
    key: "*",
    source: "manual",
    config,
  });

  return {
    deletedCount: result.deletedCount || 0,
  };
}

export async function getUserMemorySettings(userId, { config = getMemoryConfig() } = {}) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const [user, activeCount, totalCount] = await Promise.all([
    User.findById(userObjectId).select("preferences").lean(),
    Memory.countDocuments({ userId: userObjectId, status: "active" }),
    Memory.countDocuments({ userId: userObjectId }),
  ]);

  if (!user) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "User not found.", { status: 404 });
  }

  return {
    serverMemoryEnabled: config.enabled,
    serverAutoExtractionEnabled: config.autoExtractionEnabled,
    memoryEnabled: user.preferences?.memoryEnabled !== false,
    automaticMemoryEnabled: user.preferences?.automaticMemoryEnabled !== false,
    crossChatHistoryEnabled: Boolean(user.preferences?.crossChatHistoryEnabled),
    activeCount,
    totalCount,
    maxItemsPerUser: config.maxItemsPerUser,
  };
}

export async function updateUserMemorySettings(
  userId,
  { memoryEnabled, automaticMemoryEnabled, crossChatHistoryEnabled } = {},
  { config = getMemoryConfig() } = {}
) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const updates = {};
  if (typeof memoryEnabled === "boolean") {
    updates["preferences.memoryEnabled"] = memoryEnabled;
  }
  if (typeof automaticMemoryEnabled === "boolean") {
    updates["preferences.automaticMemoryEnabled"] = automaticMemoryEnabled;
  }
  if (typeof crossChatHistoryEnabled === "boolean") {
    updates["preferences.crossChatHistoryEnabled"] = crossChatHistoryEnabled;
  }

  const updated = await User.findByIdAndUpdate(
    userObjectId,
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  );

  if (!updated) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "User not found.", { status: 404 });
  }

  invalidateUserMemoryCache(userId);
  return getUserMemorySettings(userId, { config });
}
