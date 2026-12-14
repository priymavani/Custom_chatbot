import { NextResponse } from "next/server";
import { errorJsonResponse, getClientIp, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, setSessionCookie } from "@/lib/auth";
import { loginUser } from "@/services/auth/auth.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";
import { checkPersistentRateLimit } from "@/utils/rateLimiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);

    const ip = getClientIp(request);
    const rateResult = await checkPersistentRateLimit(`auth:login:${ip}`, {
      windowMs: 60 * 1000,
      maxRequests: 20,
    });
    if (!rateResult.allowed) {
      throw new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Too many login attempts. Please wait a moment and try again.",
        { status: 429, retryable: true, retryAfterSeconds: rateResult.retryAfterSeconds }
      );
    }

    const body = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const userAgent = request.headers.get("user-agent");
    const { user, token, expiresAt } = await loginUser(body, { userAgent });

    const response = NextResponse.json({ success: true, user }, { status: 200 });
    setSessionCookie(response, token, expiresAt);
    return response;
  } catch (error) {
    return errorJsonResponse(error);
  }
}
