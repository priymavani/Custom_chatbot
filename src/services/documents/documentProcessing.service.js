import "server-only";
import { getAttachmentConfig } from "@/config/attachment.config";
import { getContextConfig } from "@/config/context.config";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import Attachment, { toPublicAttachment } from "@/models/Attachment";
import DocumentChunk from "@/models/DocumentChunk";
import { buildDocumentChunks } from "@/services/documents/documentChunking.service";
import { extractDocumentText } from "@/services/documents/documentExtraction.service";
import { embedTextWithLocalModel } from "@/services/embeddings/localEmbedding.provider";
import { loadAttachmentBinary } from "@/services/storage/storage.service";
import { AppError, ERROR_CODES, isAbortError } from "@/utils/errorHandler";

async function runWithConcurrency(items, concurrency, fn) {
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await fn(items[idx], idx);
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    () => worker()
  );
  await Promise.all(workers);
}

async function assertAttachmentStillActive(attObjectId, userObjectId) {
  const fresh = await Attachment.findOne({
    _id: attObjectId,
    userId: userObjectId,
    status: { $ne: "deleting" },
  })
    .select("_id status")
    .lean();

  if (!fresh) {
    throw new AppError(
      ERROR_CODES.ATTACHMENT_NOT_FOUND,
      "Attachment was deleted during processing.",
      { status: 404, retryable: false }
    );
  }
}

export async function processAttachmentDocument(
  userId,
  attachmentId,
  {
    signal,
    attachmentConfig = getAttachmentConfig(),
    contextConfig = getContextConfig(),
    loadBinary = loadAttachmentBinary,
    embeddingProviderFn = embedTextWithLocalModel,
  } = {}
) {
  if (!attachmentConfig.documentProcessingEnabled) {
    throw new AppError(
      ERROR_CODES.DOCUMENT_PROCESSING_FAILED,
      "Document processing is disabled on the server.",
      { status: 403, retryable: false }
    );
  }

  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  if (!isValidObjectId(attachmentId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid attachment identifier.", {
      status: 400,
    });
  }
  const attObjectId = toObjectId(attachmentId, "attachmentId");

  const staleThreshold = new Date(
    Date.now() - Math.max(60000, (attachmentConfig.documentProcessingTimeoutMs || 30000) * 2)
  );

  // Check current state first to return already-ready attachments idempotently
  const existing = await Attachment.findOne({
    _id: attObjectId,
    userId: userObjectId,
    status: { $ne: "deleting" },
  });

  if (!existing) {
    throw new AppError(ERROR_CODES.ATTACHMENT_NOT_FOUND, "Attachment not found.", {
      status: 404,
    });
  }

  if (existing.status === "ready") {
    return toPublicAttachment(existing);
  }

  // Acquire atomic processing lock (allows recovering stale stuck jobs)
  const lockedDoc = await Attachment.findOneAndUpdate(
    {
      _id: attObjectId,
      userId: userObjectId,
      $or: [
        { status: { $in: ["uploaded", "failed"] } },
        {
          status: "processing",
          $or: [
            { processingStartedAt: null },
            { processingStartedAt: { $lt: staleThreshold } },
          ],
        },
      ],
    },
    {
      $set: {
        status: "processing",
        processingStage: "extracting_text",
        processingErrorCode: null,
        processingErrorMessage: null,
        processingStartedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  if (!lockedDoc) {
    throw new AppError(
      ERROR_CODES.CONFLICT,
      "Document is already being processed. Please wait.",
      { status: 409, retryable: true }
    );
  }

  try {
    const buffer = await loadBinary(lockedDoc.storageId, {
      maxBytes: attachmentConfig.maxSizeBytes,
      signal,
    });

    await assertAttachmentStillActive(attObjectId, userObjectId);

    const extracted = await extractDocumentText(buffer, {
      extension: lockedDoc.extension,
      config: attachmentConfig,
      signal,
    });

    await Attachment.updateOne(
      { _id: attObjectId, userId: userObjectId, status: "processing" },
      { $set: { processingStage: "creating_chunks" } }
    );
    await assertAttachmentStillActive(attObjectId, userObjectId);

    const { chunks, isTruncated, warnings } = buildDocumentChunks(extracted, {
      attachmentId: attObjectId,
      config: attachmentConfig,
    });

    await Attachment.updateOne(
      { _id: attObjectId, userId: userObjectId, status: "processing" },
      { $set: { processingStage: "preparing_index" } }
    );

    const chunkDocs = chunks.map((chunk) => ({
      userId: userObjectId,
      attachmentId: attObjectId,
      conversationId: lockedDoc.conversationId || null,
      chunkIndex: chunk.chunkIndex,
      text: chunk.text,
      pageStart: chunk.pageStart,
      pageEnd: chunk.pageEnd,
      sectionTitle: chunk.sectionTitle,
      lineStart: chunk.lineStart,
      lineEnd: chunk.lineEnd,
      estimatedTokenCount: chunk.estimatedTokenCount,
      sourceHash: chunk.sourceHash,
      embeddingStatus: "skipped",
      embeddingModel: null,
      isTemporary: Boolean(lockedDoc.isTemporary),
      expiresAt: lockedDoc.isTemporary ? lockedDoc.expiresAt : null,
    }));

    if (contextConfig.embeddingsEnabled && chunkDocs.length > 0) {
      let embeddingAvailable = true;
      await runWithConcurrency(chunkDocs, 2, async (doc) => {
        if (!embeddingAvailable || signal?.aborted) return;
        try {
          const vector = await embeddingProviderFn(doc.text.slice(0, contextConfig.embeddingMaxTextLength || 4000), {
            model: contextConfig.embeddingModel,
            expectedDimensions: contextConfig.embeddingDimensions,
            timeoutMs: contextConfig.embeddingTimeoutMs,
            signal,
          });
          if (Array.isArray(vector) && vector.length === contextConfig.embeddingDimensions) {
            doc.embedding = vector;
            doc.embeddingModel = contextConfig.embeddingModel;
            doc.embeddingStatus = "ready";
          }
        } catch (err) {
          if (isAbortError(err)) throw err;
          // Disable further model calls in this pass if local model isn't available; keep lexical fallback
          if (err?.code === ERROR_CODES.EMBEDDING_MODEL_UNAVAILABLE) {
            embeddingAvailable = false;
          }
          doc.embeddingStatus = "skipped";
        }
      });
    }

    // Check attachment wasn't deleted or marked deleting before storing chunks
    await assertAttachmentStillActive(attObjectId, userObjectId);

    await DocumentChunk.deleteMany({ attachmentId: attObjectId, userId: userObjectId });
    if (chunkDocs.length > 0) {
      await DocumentChunk.insertMany(chunkDocs, { ordered: true });
    }

    const updated = await Attachment.findOneAndUpdate(
      { _id: attObjectId, userId: userObjectId, status: { $ne: "deleting" } },
      {
        $set: {
          status: "ready",
          processingStage: "ready",
          pageCount: extracted.pageCount ?? null,
          extractedCharacterCount: extracted.extractedCharacterCount || 0,
          chunkCount: chunkDocs.length,
          isTruncated: Boolean(isTruncated),
          warnings,
          csvSummary: extracted.csvSummary || null,
          processingErrorCode: null,
          processingErrorMessage: null,
          processingStartedAt: null,
        },
      },
      { returnDocument: "after" }
    );

    if (!updated) {
      await DocumentChunk.deleteMany({ attachmentId: attObjectId, userId: userObjectId }).catch(
        () => {}
      );
      throw new AppError(
        ERROR_CODES.ATTACHMENT_NOT_FOUND,
        "Attachment was deleted during processing.",
        { status: 404, retryable: false }
      );
    }

    return toPublicAttachment(updated);
  } catch (error) {
    // Clean up partial chunks on any processing error
    await DocumentChunk.deleteMany({ attachmentId: attObjectId, userId: userObjectId }).catch(
      () => {}
    );

    const code = error?.code || ERROR_CODES.DOCUMENT_PROCESSING_FAILED;
    const message = error?.message || "Document processing failed.";

    if (code !== ERROR_CODES.ATTACHMENT_NOT_FOUND) {
      await Attachment.updateOne(
        { _id: attObjectId, userId: userObjectId, status: { $ne: "deleting" } },
        {
          $set: {
            status: "failed",
            processingStage: "failed",
            processingErrorCode: String(code).slice(0, 64),
            processingErrorMessage: String(message).slice(0, 500),
            processingStartedAt: null,
          },
        }
      ).catch(() => {});
    }

    throw error;
  }
}
