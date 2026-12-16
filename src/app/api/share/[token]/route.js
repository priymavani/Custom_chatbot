import { errorJsonResponse } from "@/lib/apiResponse";
import { getPublicSharedSnapshot } from "@/services/share/share.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  try {
    const params = await context.params;
    const snapshot = await getPublicSharedSnapshot(params.token);
    return Response.json({ success: true, snapshot });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
