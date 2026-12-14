import { NextResponse } from "next/server";
import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  deleteConversation,
  getConversationById,
  updateConversation,
} from "@/services/conversation/conversation.service";
import {
  parseValidation,
  updateConversationSchema,
} from "@/validations/conversation.validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request, context) {
  try {
    const { userId } = await requireAuth();
    const { id } = await context.params;
    const conversation = await getConversationById(userId, id);
    return NextResponse.json({ conversation }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function PATCH(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const { id } = await context.params;
    const body = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const input = parseValidation(updateConversationSchema, body);

    const conversation = await updateConversation(userId, id, input);
    return NextResponse.json({ conversation }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request, context) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const { id } = await context.params;
    const result = await deleteConversation(userId, id);
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
