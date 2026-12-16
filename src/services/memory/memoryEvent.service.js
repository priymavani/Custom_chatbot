import "server-only";
import { getMemoryConfig } from "@/config/memory.config";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import Memory from "@/models/Memory";
import MemoryEvent from "@/models/MemoryEvent";

export async function recordMemoryEvent({
  userId,
  memoryId = null,
  action,
  category = null,
  key = null,
  source = null,
  requestId = null,
  config = getMemoryConfig(),
}) {
  if (!userId || !action) return null;
  await connectToDatabase();

  const userObjectId = toObjectId(userId, "userId");
  const expiresAt = new Date(
    Date.now() + (config.eventRetentionDays || 90) * 24 * 60 * 60 * 1000
  );

  return MemoryEvent.create({
    userId: userObjectId,
    memoryId: memoryId ? toObjectId(memoryId, "memoryId") : null,
    action,
    category,
    key: key ? String(key).slice(0, 120) : null,
    source,
    requestId: requestId ? String(requestId).slice(0, 128) : null,
    expiresAt,
  }).catch(() => null);
}

export async function hasProcessedExtractionRequest(userId, requestId) {
  if (!userId || !requestId) return false;
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const hit = await MemoryEvent.exists({
    userId: userObjectId,
    requestId: String(requestId),
    source: "automatic",
  });
  return Boolean(hit);
}

export async function markMemoryAccess(
  userId,
  memoryIds = [],
  { requestId = null, config = getMemoryConfig() } = {}
) {
  if (!userId || !Array.isArray(memoryIds) || memoryIds.length === 0) return;
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const validObjectIds = memoryIds
    .filter(Boolean)
    .map((id) => toObjectId(id, "memoryId"));

  if (validObjectIds.length === 0) return;

  const now = new Date();
  await Memory.updateMany(
    { _id: { $in: validObjectIds }, userId: userObjectId },
    { $set: { lastAccessedAt: now } }
  ).catch(() => {});

  await recordMemoryEvent({
    userId: userObjectId,
    memoryId: validObjectIds[0],
    action: "accessed",
    category: "retrieval",
    key: `batch:${validObjectIds.length}`,
    source: "system",
    requestId,
    config,
  });
}
