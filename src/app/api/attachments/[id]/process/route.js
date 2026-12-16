import { errorJsonResponse } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import { processAttachmentDocument } from "@/services/documents/documentProcessing.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const params = await context.params;

    const attachment = await processAttachmentDocument(userId, params.id, {
      signal: request.signal,
    });

    return Response.json({
      success: true,
      attachment,
    });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
