import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAdmin } from "@/lib/auth";
import { getAdminSystemHealth } from "@/services/admin/admin.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdmin();
    const health = await getAdminSystemHealth();
    return Response.json({ success: true, health });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
