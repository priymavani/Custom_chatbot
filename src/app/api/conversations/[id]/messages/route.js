import { NextResponse } from "next/server";
import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAuth } from "@/lib/auth";
import { getFeedbackMapForMessages } from "@/services/feedback/feedback.service";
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
    const assistantIds = (result.messages || [])
      .filter((m) => m.role === "assistant")
      .map((m) => m.id);
    const feedbackMap = await getFeedbackMapForMessages(userId, assistantIds).catch(
      () => new Map()
    );
    const messagesWithFeedback = (result.messages || []).map((m) => ({
      ...m,
      feedback: feedbackMap.get(m.id) || null,
    }));

    return NextResponse.json(
      {
        ...result,
        messages: messagesWithFeedback,
      },
      { status: 200 }
    );
  } catch (error) {
    return errorJsonResponse(error);
  }
}
