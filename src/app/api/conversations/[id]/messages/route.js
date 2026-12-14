import { NextResponse } from "next/server";
import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAuth } from "@/lib/auth";
import { listMessages } from "@/services/message/message.service";
import {
  listMessagesQuerySchema,
  parseValidation,
} from "@/validations/conversation.validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  try {
    const { userId } = await requireAuth();
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const query = parseValidation(listMessagesQuerySchema, {
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
    });

    const result = await listMessages(userId, id, query);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
