import { errorJsonResponse } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  deleteOwnedAttachment,
  getOwnedAttachment,
} from "@/services/attachments/attachment.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  try {
    const { userId } = await requireAuth();
    const params = await context.params;
    const attachment = await getOwnedAttachment(userId, params.id);
    return Response.json({ success: true, attachment });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const params = await context.params;
    const result = await deleteOwnedAttachment(userId, params.id);
    return Response.json({ success: true, ...result });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
