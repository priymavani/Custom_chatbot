import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  createConversationShareLink,
  revokeConversationShares,
} from "@/services/share/share.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const params = await context.params;
    const body = await readJsonBody(request, { maxBytes: 4096 }).catch(() => ({}));
    const expiresInHours =
      typeof body?.expiresInHours === "number" ? body.expiresInHours : null;

    const share = await createConversationShareLink(userId, params.id, {
      expiresInHours,
    });
    return Response.json({ success: true, share }, { status: 201 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const params = await context.params;
    const result = await revokeConversationShares(userId, params.id);
    return Response.json({ success: true, ...result });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
