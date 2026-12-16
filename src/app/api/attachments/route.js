import { getAttachmentConfig } from "@/config/attachment.config";
import { errorJsonResponse } from "@/lib/apiResponse";
import { assertSameOrigin, requireAuth } from "@/lib/auth";
import {
  getUserStorageUsageBytes,
  uploadUserAttachment,
} from "@/services/attachments/attachment.service";
import { AppError, ERROR_CODES, isAbortError } from "@/utils/errorHandler";
import { checkPersistentRateLimit } from "@/utils/rateLimiter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const { userId } = await requireAuth();
    const config = getAttachmentConfig();

    if (!config.fileUploadEnabled) {
      throw new AppError(
        ERROR_CODES.UNSUPPORTED_FILE_TYPE,
        "File uploads are disabled by server configuration.",
        { status: 403 }
      );
    }

    const rate = await checkPersistentRateLimit(`upload:user:${userId}`, {
      maxRequests: 40,
      windowMs: 60 * 60 * 1000,
    });
    if (!rate.allowed) {
      throw new AppError(
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
        "Upload rate limit exceeded. Please wait before uploading more files.",
        { status: 429, retryable: true, retryAfterSeconds: rate.retryAfterSeconds }
      );
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(contentLength) && contentLength > config.maxSizeBytes + 512 * 1024) {
        throw new AppError(
          ERROR_CODES.FILE_TOO_LARGE,
          `File upload exceeds maximum allowed size (${config.maxSizeMb} MB).`,
          { status: 413 }
        );
      }
    }

    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || typeof file.arrayBuffer !== "function") {
      throw new AppError(ERROR_CODES.INVALID_REQUEST, "Missing file in form upload.", {
        status: 400,
      });
    }

    const conversationIdRaw = formData.get("conversationId");
    const conversationId =
      typeof conversationIdRaw === "string" && conversationIdRaw.trim()
        ? conversationIdRaw.trim()
        : null;
    const isTemporaryRaw = formData.get("isTemporary");
    const isTemporary = isTemporaryRaw === "true" || isTemporaryRaw === "1";

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const attachment = await uploadUserAttachment({
      userId,
      conversationId,
      filename: file.name || "upload.txt",
      mimeType: file.type || "",
      buffer,
      isTemporary,
      signal: request.signal,
      config,
    });

    const storageUsage = await getUserStorageUsageBytes(userId);

    return Response.json(
      {
        success: true,
        attachment,
        storageUsage: {
          totalBytes: storageUsage.totalBytes,
          maxBytes: config.maxStorageBytesPerUser,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (isAbortError(error)) {
      return new Response(null, { status: 499 });
    }
    return errorJsonResponse(error);
  }
}

export async function GET() {
  try {
    const { userId } = await requireAuth();
    const config = getAttachmentConfig();
    const usage = await getUserStorageUsageBytes(userId);
    return Response.json({
      success: true,
      storageUsage: {
        totalBytes: usage.totalBytes,
        fileCount: usage.count,
        maxBytes: config.maxStorageBytesPerUser,
      },
    });
  } catch (error) {
    return errorJsonResponse(error);
  }
}
