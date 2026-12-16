import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAuth } from "@/lib/auth";
import { downloadOwnedAttachment } from "@/services/attachments/attachment.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  try {
    const { userId } = await requireAuth();
    const params = await context.params;
    const { attachment, stream } = await downloadOwnedAttachment(userId, params.id);

    const safeDownloadName = String(attachment.originalName || "download").replace(/"/g, "");
    const encodedName = encodeURIComponent(safeDownloadName);

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeDownloadName}"; filename*=UTF-8''${encodedName}`,
        "Content-Length": String(attachment.sizeBytes),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
