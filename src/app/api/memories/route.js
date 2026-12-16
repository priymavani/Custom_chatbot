import { NextResponse } from "next/server";
import { errorJsonResponse, readJsonBody } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  deleteAllUserMemories,
  listUserMemories,
  upsertUserMemory,
} from "@/services/memory/memory.service";
import {
  createMemorySchema,
  deleteAllMemoriesSchema,
  listMemoriesQuerySchema,
  parseMemoryInput,
} from "@/validations/memory.validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const { userId } = await requireAuth();
    const { searchParams } = new URL(request.url);
    const query = parseMemoryInput(listMemoriesQuerySchema, {
      page: searchParams.get("page") || undefined,
      limit: searchParams.get("limit") || undefined,
      category: searchParams.get("category") || undefined,
      status: searchParams.get("status") || undefined,
      search: searchParams.get("search") || undefined,
    });

    const data = await listUserMemories(userId, query);
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 32 * 1024 });
    const input = parseMemoryInput(createMemorySchema, body);

    const res = await upsertUserMemory(userId, input, { source: "manual" });
    return NextResponse.json(
      {
        memory: res.memory,
        operation: res.operation,
      },
      { status: res.operation === "created" ? 201 : 200 }
    );
  } catch (error) {
    return errorJsonResponse(error);
  }
}

export async function DELETE(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const body = await readJsonBody(request, { maxBytes: 8 * 1024 });
    parseMemoryInput(deleteAllMemoriesSchema, body);

    const result = await deleteAllUserMemories(userId);
    return NextResponse.json(
      {
        success: true,
        ...result,
      },
      { status: 200 }
    );
  } catch (error) {
    return errorJsonResponse(error);
  }
}
