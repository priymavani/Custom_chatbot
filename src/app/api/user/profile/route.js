import { NextResponse } from "next/server";
import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import { getUserProfile, updateUserProfile } from "@/services/user/user.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = await requireAuth();
    const user = await getUserProfile(userId);
    return NextResponse.json({ user }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function PATCH(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const user = await updateUserProfile(userId, body);
    return NextResponse.json({ user }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
