import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAdmin } from "@/lib/auth";
import { listAdminUsers } from "@/services/admin/admin.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const result = await listAdminUsers({
      search: searchParams.get("search") || "",
      status: searchParams.get("status") || "all",
      role: searchParams.get("role") || "all",
      page: Number.parseInt(searchParams.get("page") || "1", 10),
      limit: Number.parseInt(searchParams.get("limit") || "20", 10),
    });

    return Response.json({ success: true, ...result });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
