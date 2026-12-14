import { NextResponse } from "next/server";
import { errorJsonResponse, getClientIp, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, setSessionCookie } from "@/lib/auth";
import { registerUser } from "@/services/auth/auth.service";
import { ERROR_CODES, AppError } from "@/utils/errorHandler";
import { checkPersistentRateLimit } from "@/utils/rateLimiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);

    const ip = getClientIp(request);
    const rateResult = await checkPersistentRateLimit(`auth:register:${ip}`, {
      windowMs: 60 * 1000,
      maxRequests: 15,
    });
    if (!rateResult.allowed) {
      throw new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Too many registration attempts. Please try again shortly.",
        { status: 429, retryable: true, retryAfterSeconds: rateResult.retryAfterSeconds }
      );
    }

    const body = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const userAgent = request.headers.get("user-agent");
    const { user, token, expiresAt } = await registerUser(body, { userAgent });

    const response = NextResponse.json({ success: true, user }, { status: 201 });
    setSessionCookie(response, token, expiresAt);
    return response;
  } catch (error) {
    return errorJsonResponse(error);
  }
}
