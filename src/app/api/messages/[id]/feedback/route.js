import { errorJsonResponse } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import { readJsonBody } from "@/lib/apiResponse";
import {
  deleteMessageFeedback,
  upsertMessageFeedback,
} from "@/services/feedback/feedback.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const params = await context.params;
    const body = await readJsonBody(request, { maxBytes: 8192 });
    const feedback = await upsertMessageFeedback(userId, params.id, body);
    return Response.json({ success: true, feedback });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const params = await context.params;
    const result = await deleteMessageFeedback(userId, params.id);
    return Response.json({ success: true, ...result });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
