import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, clearSessionCookie, requireAuth } from "@/lib/auth";
import { deleteUserAccountCompletely } from "@/services/auth/account.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 4096 });
    const result = await deleteUserAccountCompletely(userId, body);
    const response = Response.json({ success: true, ...result });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return errorJsonResponse(error);
  }
}
