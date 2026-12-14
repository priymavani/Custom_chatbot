import { NextResponse } from "next/server";
import { getGuestConfig } from "@/config/app.config";
import { errorJsonResponse } from "@/lib/apiResponse";
import { clearGuestCookie, getGuestTokenFromCookies } from "@/lib/auth";
import {
  buildGuestUsagePayload,
  resolveGuestSessionFromToken,
} from "@/services/guest/guestSession.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const guestConfig = getGuestConfig();
    if (!guestConfig.enabled) {
      return NextResponse.json(
        {
          mode: "guest",
          enabled: false,
          hasSession: false,
          requestsUsed: 0,
          completedResponses: 0,
          maxRequests: guestConfig.maxRequests,
          remainingRequests: 0,
          requiresAuthentication: true,
        },
        { status: 200 }
      );
    }

    const token = await getGuestTokenFromCookies();
    if (!token) {
      return NextResponse.json(
        {
          ...buildGuestUsagePayload(null, guestConfig),
          enabled: true,
          hasSession: false,
        },
        { status: 200 }
      );
    }

    const resolved = await resolveGuestSessionFromToken(token, guestConfig);

    if (
      resolved.status === "expired" ||
      resolved.status === "migrated" ||
      resolved.status === "invalid"
    ) {
      const response = NextResponse.json(
        {
          ...buildGuestUsagePayload(null, guestConfig),
          enabled: true,
          hasSession: false,
          previousSessionStatus: resolved.status,
        },
        { status: 200 }
      );
      clearGuestCookie(response);
      return response;
    }

    return NextResponse.json(
      {
        ...buildGuestUsagePayload(resolved.session, guestConfig),
        enabled: true,
        hasSession: true,
      },
      { status: 200 }
    );
  } catch (error) {
    return errorJsonResponse(error);
  }
}
