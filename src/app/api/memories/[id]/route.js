import { NextResponse } from "next/server";
import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  deleteUserMemoryById,
  getUserMemoryById,
  updateUserMemoryById,
} from "@/services/memory/memory.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request, context) {
  try {
    const { userId } = await requireAuth();
    const { id } = await context.params;
    const memory = await getUserMemoryById(userId, id);
    return NextResponse.json({ memory }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function PATCH(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const { id } = await context.params;
    const body = await readJsonBody(request, { maxBytes: 32 * 1024 });
    const memory = await updateUserMemoryById(userId, id, body);
    return NextResponse.json({ memory }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const { id } = await context.params;
    const result = await deleteUserMemoryById(userId, id, { source: "manual" });
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
