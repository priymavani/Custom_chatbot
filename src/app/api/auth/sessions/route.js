import { errorJsonResponse } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  listUserActiveSessions,
  revokeSpecificUserSession,
} from "@/services/auth/account.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId, session } = await requireAuth();
    const sessions = await listUserActiveSessions(userId, session?._id || null);
    return Response.json({ success: true, sessions });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get("sessionId");
    const result = await revokeSpecificUserSession(userId, sessionId);
    return Response.json({ success: true, ...result });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
