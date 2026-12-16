import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAuth } from "@/lib/auth";
import { exportOwnedConversation } from "@/services/export/conversationExport.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  try {
    const { userId } = await requireAuth();
    const params = await context.params;
    const url = new URL(request.url);
    const format = url.searchParams.get("format") || "md";
    const confirmTemporary = url.searchParams.get("confirmTemporary") === "true";

    const result = await exportOwnedConversation(userId, params.id, {
      format,
      confirmTemporary,
    });

    const safeName = encodeURIComponent(result.filename);
    return new Response(result.content, {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Disposition": `attachment; filename="${result.filename}"; filename*=UTF-8''${safeName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
