import { NextResponse } from "next/server";
import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import { clearUserHistoricalIndexes } from "@/services/context/contextInvalidation.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 4 * 1024 }).catch(() => ({}));
    if (body?.confirm !== true) {
      throw new AppError(
        ERROR_CODES.INVALID_REQUEST,
        "Explicit confirmation is required to clear historical context indexes.",
        { status: 400, retryable: false }
      );
    }

    const result = await clearUserHistoricalIndexes(userId);
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
