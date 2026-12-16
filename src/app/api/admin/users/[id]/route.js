import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAdmin } from "@/lib/auth";
import { updateAdminUser } from "@/services/admin/admin.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request, context) {
  try {
    assertSameOrigin(request);
    const { userId: adminUserId } = await requireAdmin();
    const params = await context.params;
    const body = await readJsonBody(request, { maxBytes: 8192 });
    const updatedUser = await updateAdminUser(adminUserId, params.id, body);
    return Response.json({ success: true, user: updatedUser });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
