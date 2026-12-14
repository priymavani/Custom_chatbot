import { NextResponse } from "next/server";
import { errorJsonResponse } from "@/lib/apiResponse";
import { requireAuth } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireAuth();
    return NextResponse.json({ user }, { status: 200 });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
