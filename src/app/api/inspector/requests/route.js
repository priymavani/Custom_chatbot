import { NextResponse } from "next/server";
import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAuth } from "@/lib/auth";
import { listUserExecutionTraces } from "@/services/inspector/inspector.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";
import { checkPersistentRateLimit } from "@/utils/rateLimiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const { userId } = await requireAuth();
    const rate = await checkPersistentRateLimit(`inspector:${userId}`, {
      windowMs: 60000,
      maxRequests: 60,
    });
    if (!rate.allowed) {
      throw new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Too many inspector requests. Please wait shortly.",
        { status: 429, retryable: true, retryAfterSeconds: rate.retryAfterSeconds }
      );
    }

    const { searchParams } = new URL(request.url);
    const page = searchParams.get("page") || 1;
    const limit = searchParams.get("limit") || 20;

    const data = await listUserExecutionTraces(userId, { page, limit });
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
