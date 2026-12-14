import "server-only";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import RateLimit from "@/models/RateLimit";

/**
 * In-memory sliding-window rate limiter (development / fallback mechanism).
 * Limitation: state is process-local and resets on restart.
 */
const requestLog = new Map();

export function checkRateLimit(identifier, { windowMs = 60000, maxRequests = 30 } = {}) {
  const now = Date.now();
  const key = identifier || "local";
  const windowStart = now - windowMs;

  const timestamps = requestLog.get(key) || [];
  const activeTimestamps = timestamps.filter((ts) => ts > windowStart);

  if (activeTimestamps.length >= maxRequests) {
    const oldestActive = activeTimestamps[0];
    const retryAfterMs = Math.max(1000, oldestActive + windowMs - now);
    requestLog.set(key, activeTimestamps);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
    };
  }

  activeTimestamps.push(now);
  requestLog.set(key, activeTimestamps);

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - activeTimestamps.length),
    retryAfterSeconds: 0,
  };
}

/**
 * MongoDB-backed fixed-window rate limiter for auth and authenticated chat endpoints.
 * Persists across server restarts and serverless instances when MONGODB_URI is active.
 */
export async function checkPersistentRateLimit(
  key,
  { windowMs = 60000, maxRequests = 30 } = {}
) {
  if (!process.env.MONGODB_URI && mongoose.connection.readyState !== 1) {
    return checkRateLimit(key, { windowMs, maxRequests });
  }

  try {
    await connectToDatabase();
    const now = new Date();
    const nextResetAt = new Date(now.getTime() + windowMs);

    // Reset expired bucket atomically if it exists
    await RateLimit.updateOne(
      { key, resetAt: { $lte: now } },
      { $set: { count: 0, resetAt: nextResetAt } }
    );

    const record = await RateLimit.findOneAndUpdate(
      { key },
      {
        $inc: { count: 1 },
        $setOnInsert: { resetAt: nextResetAt },
      },
      { upsert: true, returnDocument: "after" }
    );

    if (record.count > maxRequests) {
      const retryAfterMs = Math.max(1000, new Date(record.resetAt).getTime() - now.getTime());
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - record.count),
      retryAfterSeconds: 0,
    };
  } catch {
    // Fall back to in-memory limiter if database rate-limit bucket check fails transiently
    return checkRateLimit(key, { windowMs, maxRequests });
  }
}

export function resetRateLimiter() {
  requestLog.clear();
}
