import { NextResponse } from "next/server";
import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  createConversation,
  listConversations,
} from "@/services/conversation/conversation.service";
import {
  createConversationSchema,
  listConversationsQuerySchema,
  parseValidation,
} from "@/validations/conversation.validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const { userId } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const query = parseValidation(listConversationsQuerySchema, {
      page: searchParams.get("page") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      search: searchParams.get("search") ?? undefined,
      archived: searchParams.get("archived") ?? undefined,
      sort: searchParams.get("sort") ?? undefined,
    });

    const result = await listConversations(userId, query);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 16 * 1024 });
    const input = parseValidation(createConversationSchema, body);

    const conversation = await createConversation(userId, input);
    return NextResponse.json({ conversation }, { status: 201 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
