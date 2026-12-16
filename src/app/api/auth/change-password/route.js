import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import { changeUserPassword } from "@/services/auth/account.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const { userId, session } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 4096 });
    const result = await changeUserPassword(userId, body, {
      currentSessionId: session?._id || null,
    });
    return Response.json({ success: true, ...result });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
