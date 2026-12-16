import crypto from "node:crypto";
import { getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { errorJsonResponse } from "@/lib/apiResponse";
import { runMaintenanceCleanup } from "@/services/maintenance/maintenance.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function constantTimeMatch(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided), "utf8");
  const b = Buffer.from(String(expected), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request) {
  try {
    const { maintenanceSecret } = getFeatureAndLimitsConfig();
    if (!maintenanceSecret || maintenanceSecret.length < 16) {
      throw new AppError(
        ERROR_CODES.MAINTENANCE_UNAUTHORIZED,
        "Maintenance endpoint is disabled because MAINTENANCE_SECRET is not configured.",
        { status: 503 }
      );
    }

    const authHeader = request.headers.get("authorization") || "";
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const headerSecret = request.headers.get("x-maintenance-secret") || bearer;

    if (!constantTimeMatch(headerSecret, maintenanceSecret)) {
      throw new AppError(
        ERROR_CODES.MAINTENANCE_UNAUTHORIZED,
        "Invalid maintenance secret.",
        { status: 401 }
      );
    }

    const summary = await runMaintenanceCleanup();
    return Response.json({
      success: true,
      executedAt: new Date().toISOString(),
      summary,
    });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
