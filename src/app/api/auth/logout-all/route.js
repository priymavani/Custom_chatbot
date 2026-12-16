import { errorJsonResponse } from "@/lib/apiResponse";
import { assertSameOrigin, clearSessionCookie, requireAuth } from "@/lib/auth";
import { revokeAllUserSessions } from "@/services/auth/session.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const revokedCount = await revokeAllUserSessions(userId);
    const response = Response.json({ success: true, revokedCount });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return errorJsonResponse(error);
  }
}
