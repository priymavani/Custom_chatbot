import "server-only";
import { NextResponse } from "next/server";
import { AppError, ERROR_CODES, normalizeError } from "@/utils/errorHandler";

export function getClientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip")?.trim() || "local-dev";
}

const AUTH_REQUIRED_CODES = new Set([
  ERROR_CODES.GUEST_LIMIT_REACHED,
  ERROR_CODES.GUEST_CHAT_DISABLED,
  ERROR_CODES.GUEST_SESSION_EXPIRED,
  ERROR_CODES.AUTHENTICATION_REQUIRED,
  ERROR_CODES.UNAUTHORIZED,
]);

export function errorJsonResponse(error, { extra = null } = {}) {
  const normalized = normalizeError(error);
  const headers = {};
  if (normalized.retryAfterSeconds) {
    headers["Retry-After"] = String(normalized.retryAfterSeconds);
  }

  const requiresAuthentication = AUTH_REQUIRED_CODES.has(normalized.code);

  return NextResponse.json(
    {
      success: false,
      error: {
        code: normalized.code,
        message: normalized.message,
        retryable: normalized.retryable,
        ...(normalized.retryAfterSeconds
          ? { retryAfterSeconds: normalized.retryAfterSeconds }
          : {}),
      },
      ...(requiresAuthentication ? { requiresAuthentication: true } : {}),
      ...(extra || {}),
    },
    { status: normalized.status, headers }
  );
}

export async function readJsonBody(request, { maxBytes = 256 * 1024 } = {}) {
  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Unable to read request body.", {
      status: 400,
    });
  }

  if (Buffer.byteLength(rawBody, "utf8") > maxBytes) {
    throw new AppError(
      ERROR_CODES.PAYLOAD_TOO_LARGE,
      "Request payload exceeds the maximum allowed size.",
      { status: 413 }
    );
  }

  if (!rawBody.trim()) {
    return {};
  }

  try {
    return JSON.parse(rawBody);
  } catch {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Request body must be valid JSON.", {
      status: 400,
    });
  }
}
