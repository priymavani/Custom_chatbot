import "server-only";

/**
 * Simple in-memory sliding-window rate limiter for local Phase 1 development.
 * Limitation: state is stored in a single Node.js process and resets on restart;
 * replace with a shared store (e.g., Redis) before public multi-instance deployment.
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

export function resetRateLimiter() {
  requestLog.clear();
}
