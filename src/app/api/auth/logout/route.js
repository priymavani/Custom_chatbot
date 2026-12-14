import { NextResponse } from "next/server";
import { errorJsonResponse } from "@/lib/apiResponse";
import {
  assertSameOrigin,
  clearSessionCookie,
  getSessionTokenFromCookies,
} from "@/lib/auth";
import { logoutUser } from "@/services/auth/auth.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);

    const token = await getSessionTokenFromCookies();
    if (token) {
      await logoutUser(token).catch(() => {});
    }

    const response = NextResponse.json({ success: true }, { status: 200 });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return errorJsonResponse(error);
  }
}
