import { NextResponse } from "next/server";
import { errorJsonResponse } from "@/lib/apiResponse";
import {
  assertSameOrigin,
  clearGuestCookie,
  getGuestTokenFromCookies,
  requireAuth,
} from "@/lib/auth";
import { migrateGuestConversationToUser } from "@/services/guest/guestMigration.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const guestToken = await getGuestTokenFromCookies();

    const result = await migrateGuestConversationToUser({
      userId,
      guestToken,
    });

    const response = NextResponse.json(
      {
        success: true,
        ...result,
      },
      { status: 200 }
    );
    clearGuestCookie(response);
    return response;
  } catch (error) {
    return errorJsonResponse(error);
  }
}
