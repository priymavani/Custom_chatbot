import { NextResponse } from "next/server";
import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  getUserMemorySettings,
  updateUserMemorySettings,
} from "@/services/memory/memory.service";
import { memorySettingsSchema, parseMemoryInput } from "@/validations/memory.validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { userId } = await requireAuth();
    const settings = await getUserMemorySettings(userId);
    return NextResponse.json({ settings }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function PATCH(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 8 * 1024 });
    const input = parseMemoryInput(memorySettingsSchema, body);
    const settings = await updateUserMemorySettings(userId, input);
    return NextResponse.json({ settings }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
