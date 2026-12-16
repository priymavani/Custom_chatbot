import { NextResponse } from "next/server";
import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAuth } from "@/lib/auth";
import { getUserExecutionTraceByRequestId } from "@/services/inspector/inspector.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request, context) {
  try {
    const { userId } = await requireAuth();
    const { requestId } = await context.params;
    const trace = await getUserExecutionTraceByRequestId(userId, requestId);
    return NextResponse.json({ trace }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
