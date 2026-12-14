import { NextResponse } from "next/server";
import { getGuestConfig } from "@/config/app.config";
import { errorJsonResponse } from "@/lib/apiResponse";
import {
  assertSameOrigin,
  clearGuestCookie,
  getGuestTokenFromCookies,
} from "@/lib/auth";
import {
  deleteGuestConversation,
  getGuestConversationWithMessages,
} from "@/services/guest/guestChat.service";
import {
  buildGuestUsagePayload,
  resolveGuestSessionFromToken,
} from "@/services/guest/guestSession.service";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const guestConfig = getGuestConfig();
    const token = await getGuestTokenFromCookies();
    if (!token) {
      return NextResponse.json(
        {
          conversation: null,
          messages: [],
          guestUsage: buildGuestUsagePayload(null, guestConfig),
        },
        { status: 200 }
      );
    }

    const resolved = await resolveGuestSessionFromToken(token, guestConfig);
    if (resolved.status === "expired") {
      const response = NextResponse.json(
        {
          conversation: null,
          messages: [],
          guestUsage: buildGuestUsagePayload(null, guestConfig),
          sessionExpired: true,
        },
        { status: 200 }
      );
      clearGuestCookie(response);
      return response;
    }

    if (resolved.status === "invalid" || resolved.status === "migrated" || !resolved.session) {
      const response = NextResponse.json(
        {
          conversation: null,
          messages: [],
          guestUsage: buildGuestUsagePayload(null, guestConfig),
        },
        { status: 200 }
      );
      clearGuestCookie(response);
      return response;
    }

    const data = await getGuestConversationWithMessages(resolved.session);
    return NextResponse.json(
      {
        conversation: data.conversation,
        messages: data.messages,
        guestUsage: buildGuestUsagePayload(resolved.session, guestConfig),
      },
      { status: 200 }
    );
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request) {
  try {
    assertSameOrigin(request);
    const guestConfig = getGuestConfig();
    const token = await getGuestTokenFromCookies();
    if (!token) {
      return NextResponse.json(
        {
          success: true,
          deleted: false,
          guestUsage: buildGuestUsagePayload(null, guestConfig),
        },
        { status: 200 }
      );
    }

    const resolved = await resolveGuestSessionFromToken(token, guestConfig);
    if (resolved.status === "expired") {
      throw new AppError(
        ERROR_CODES.GUEST_SESSION_EXPIRED,
        "Guest session has expired.",
        { status: 401 }
      );
    }

    if (!resolved.session || resolved.status === "migrated" || resolved.status === "invalid") {
      const response = NextResponse.json(
        {
          success: true,
          deleted: false,
          guestUsage: buildGuestUsagePayload(null, guestConfig),
        },
        { status: 200 }
      );
      clearGuestCookie(response);
      return response;
    }

    const result = await deleteGuestConversation(resolved.session);
    return NextResponse.json(
      {
        success: true,
        ...result,
        guestUsage: buildGuestUsagePayload(resolved.session, guestConfig),
      },
      { status: 200 }
    );
  } catch (error) {
    return errorJsonResponse(error);
  }
}
