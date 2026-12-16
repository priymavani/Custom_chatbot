import "server-only";
import { getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import RateLimit from "@/models/RateLimit";
import UsageLog from "@/models/UsageLog";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export function getDailyUtcKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function getNextUtcMidnight(date = new Date()) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0)
  );
}

async function atomicIncrementDailyBucket(key, maxLimit) {
  await connectToDatabase();
  const now = new Date();
  const resetAt = getNextUtcMidnight(now);

  await RateLimit.updateOne(
    { key, resetAt: { $lte: now } },
    { $set: { count: 0, resetAt } }
  );

  // Use conditional increment only when count < maxLimit (upsert when missing)
  const record = await RateLimit.findOneAndUpdate(
    {
      key,
      $or: [{ count: { $lt: maxLimit } }, { count: { $exists: false } }],
    },
    {
      $inc: { count: 1 },
      $setOnInsert: { resetAt },
    },
    { upsert: true, returnDocument: "after" }
  ).catch((err) => {
    if (err?.code === 11000) return null;
    throw err;
  });

  if (!record || record.count > maxLimit) {
    const existing = await RateLimit.findOne({ key }).select("resetAt").lean();
    const retrySeconds = existing?.resetAt
      ? Math.max(1, Math.ceil((new Date(existing.resetAt).getTime() - now.getTime()) / 1000))
      : 3600;
    return { allowed: false, retryAfterSeconds: retrySeconds };
  }

  return {
    allowed: true,
    count: record.count,
    remaining: Math.max(0, maxLimit - record.count),
  };
}

async function decrementDailyBucket(key) {
  await connectToDatabase();
  await RateLimit.updateOne(
    { key, count: { $gt: 0 } },
    { $inc: { count: -1 } }
  ).catch(() => {});
}

export async function reserveDailyAiQuota({
  ownerType = "user",
  userId = null,
  limitsOverride = null,
  limitsConfig = getFeatureAndLimitsConfig(),
} = {}) {
  const dayKey = getDailyUtcKey();
  const globalKey = `usage:ai:global:${dayKey}`;
  const globalRes = await atomicIncrementDailyBucket(
    globalKey,
    limitsConfig.globalDailyAiRequestLimit
  );

  if (!globalRes.allowed) {
    throw new AppError(
      ERROR_CODES.RESOURCE_LIMIT_EXCEEDED,
      "Daily platform AI request limit reached. Please try again later.",
      {
        status: 429,
        retryable: true,
        retryAfterSeconds: globalRes.retryAfterSeconds,
      }
    );
  }

  if (ownerType === "user" && userId) {
    const userLimit =
      typeof limitsOverride?.dailyAiRequestLimit === "number" &&
      limitsOverride.dailyAiRequestLimit > 0
        ? limitsOverride.dailyAiRequestLimit
        : limitsConfig.userDailyAiRequestLimit;

    const userKey = `usage:ai:user:${userId}:${dayKey}`;
    const userRes = await atomicIncrementDailyBucket(userKey, userLimit);
    if (!userRes.allowed) {
      await decrementDailyBucket(globalKey);
      throw new AppError(
        ERROR_CODES.RESOURCE_LIMIT_EXCEEDED,
        `Daily user AI request limit (${userLimit}) reached. Try again tomorrow.`,
        {
          status: 429,
          retryable: true,
          retryAfterSeconds: userRes.retryAfterSeconds,
        }
      );
    }
  }

  return { dayKey };
}

export async function releaseDailyAiQuota({ ownerType = "user", userId = null, dayKey } = {}) {
  const resolvedDay = dayKey || getDailyUtcKey();
  await decrementDailyBucket(`usage:ai:global:${resolvedDay}`);
  if (ownerType === "user" && userId) {
    await decrementDailyBucket(`usage:ai:user:${userId}:${resolvedDay}`);
  }
}

export async function reserveDailySearchQuota({
  userId = null,
  limitsOverride = null,
  limitsConfig = getFeatureAndLimitsConfig(),
} = {}) {
  if (!userId) return { allowed: true };
  const userSearchLimit =
    typeof limitsOverride?.dailySearchLimit === "number" &&
    limitsOverride.dailySearchLimit >= 0
      ? limitsOverride.dailySearchLimit
      : limitsConfig.userDailySearchLimit;

  if (userSearchLimit === 0) {
    throw new AppError(
      ERROR_CODES.SEARCH_QUOTA_EXCEEDED,
      "Daily web search allowance for this account is 0.",
      { status: 429, retryable: false }
    );
  }

  const dayKey = getDailyUtcKey();
  const userKey = `usage:search:user:${userId}:${dayKey}`;
  const res = await atomicIncrementDailyBucket(userKey, userSearchLimit);
  if (!res.allowed) {
    throw new AppError(
      ERROR_CODES.SEARCH_QUOTA_EXCEEDED,
      `Daily user search limit (${userSearchLimit}) reached. Try again tomorrow.`,
      {
        status: 429,
        retryable: true,
        retryAfterSeconds: res.retryAfterSeconds,
      }
    );
  }
  return res;
}

export async function recordUsageLog({
  userId = null,
  guestSessionId = null,
  requestId = null,
  operation = "chat_generation",
  provider = "groq",
  model = null,
  inputTokens = 0,
  outputTokens = 0,
  totalTokens = 0,
  searchRequests = 0,
  cacheHits = 0,
  durationMs = 0,
  status = "completed",
  limitsConfig = getFeatureAndLimitsConfig(),
} = {}) {
  try {
    await connectToDatabase();
    const retentionDays = limitsConfig.usageLogRetentionDays || 30;
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);

    await UsageLog.create({
      userId: userId && isValidObjectId(userId) ? toObjectId(userId, "userId") : null,
      guestSessionId:
        guestSessionId && isValidObjectId(guestSessionId)
          ? toObjectId(guestSessionId, "guestSessionId")
          : null,
      requestId: requestId ? String(requestId).slice(0, 128) : null,
      operation,
      provider,
      model,
      inputTokens: Math.max(0, Number(inputTokens) || 0),
      outputTokens: Math.max(0, Number(outputTokens) || 0),
      totalTokens: Math.max(0, Number(totalTokens) || 0),
      searchRequests: Math.max(0, Number(searchRequests) || 0),
      cacheHits: Math.max(0, Number(cacheHits) || 0),
      durationMs: Math.max(0, Number(durationMs) || 0),
      status,
      expiresAt,
    });
  } catch {
    // Non-fatal telemetry write
  }
}
