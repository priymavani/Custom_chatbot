import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAdmin } from "@/lib/auth";
import {
  getAdminOverviewMetrics,
  listRecentAdminAuditLogs,
} from "@/services/admin/admin.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const fromDate = searchParams.get("from") || null;
    const toDate = searchParams.get("to") || null;

    const [metrics, auditLogs] = await Promise.all([
      getAdminOverviewMetrics({ fromDate, toDate }),
      listRecentAdminAuditLogs({ limit: 15 }),
    ]);

    return Response.json({
      success: true,
      metrics,
      auditLogs,
    });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
