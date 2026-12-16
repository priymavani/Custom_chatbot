import "server-only";
import mongoose from "mongoose";
import { Readable } from "node:stream";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const BUCKET_NAME = "attachments";

function getGridFsBucket() {
  const db = mongoose.connection?.db;
  if (!db) {
    throw new AppError(
      ERROR_CODES.DATABASE_ERROR,
      "Database connection is not initialized for binary storage.",
      { status: 503, retryable: true }
    );
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName: BUCKET_NAME });
}

export async function storeBufferInGridFs(
  buffer,
  { filename, contentType, metadata = {}, signal } = {}
) {
  await connectToDatabase();
  const bucket = getGridFsBucket();

  if (signal?.aborted) {
    throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Upload cancelled.", {
      status: 499,
      retryable: false,
    });
  }

  return new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(filename || "attachment", {
      contentType: contentType || "application/octet-stream",
      metadata,
    });

    const source = Readable.from(buffer);
    let settled = false;

    const cleanup = () => {
      if (signal && onAbort) {
        signal.removeEventListener("abort", onAbort);
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        uploadStream.abort().catch(() => {});
      } catch {
        // ignore abort error
      }
      reject(err);
    };

    const onAbort = () => {
      source.destroy();
      fail(
        new AppError(ERROR_CODES.REQUEST_ABORTED, "Upload cancelled.", {
          status: 499,
          retryable: false,
        })
      );
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    uploadStream.on("error", fail);
    source.on("error", fail);
    uploadStream.on("finish", () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        storageId: uploadStream.id,
        length: buffer.length,
      });
    });

    source.pipe(uploadStream);
  });
}

export async function readBufferFromGridFs(storageId, { maxBytes = null, signal } = {}) {
  await connectToDatabase();
  const bucket = getGridFsBucket();
  const objectId = toObjectId(storageId, "storageId");

  if (signal?.aborted) {
    throw new AppError(ERROR_CODES.REQUEST_ABORTED, "Download cancelled.", {
      status: 499,
      retryable: false,
    });
  }

  return new Promise((resolve, reject) => {
    const downloadStream = bucket.openDownloadStream(objectId);
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = () => {
      if (signal && onAbort) {
        signal.removeEventListener("abort", onAbort);
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      downloadStream.destroy();
      reject(err);
    };

    const onAbort = () => {
      fail(
        new AppError(ERROR_CODES.REQUEST_ABORTED, "Download cancelled.", {
          status: 499,
          retryable: false,
        })
      );
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    downloadStream.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (typeof maxBytes === "number" && maxBytes > 0 && totalBytes > maxBytes) {
        fail(
          new AppError(
            ERROR_CODES.FILE_TOO_LARGE,
            "Stored attachment exceeds maximum allowed processing size.",
            { status: 413, retryable: false }
          )
        );
        return;
      }
      chunks.push(chunk);
    });

    downloadStream.on("error", (err) => {
      if (err?.code === "ENOENT" || String(err?.message || "").includes("FileNotFound")) {
        fail(
          new AppError(ERROR_CODES.ATTACHMENT_NOT_FOUND, "Stored file binary was not found.", {
            status: 404,
            retryable: false,
          })
        );
        return;
      }
      fail(err);
    });

    downloadStream.on("end", () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks));
    });
  });
}

export async function openGridFsWebStream(storageId) {
  await connectToDatabase();
  const bucket = getGridFsBucket();
  const objectId = toObjectId(storageId, "storageId");

  const files = await bucket.find({ _id: objectId }).limit(1).toArray();
  if (!files || files.length === 0) {
    throw new AppError(ERROR_CODES.ATTACHMENT_NOT_FOUND, "Stored file binary was not found.", {
      status: 404,
      retryable: false,
    });
  }

  const nodeStream = bucket.openDownloadStream(objectId);

  return new ReadableStream({
    start(controller) {
      nodeStream.on("data", (chunk) => {
        controller.enqueue(new Uint8Array(chunk));
      });
      nodeStream.on("end", () => {
        controller.close();
      });
      nodeStream.on("error", (err) => {
        controller.error(err);
      });
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}

export async function deleteFileFromGridFs(storageId) {
  if (!storageId) return false;
  await connectToDatabase();
  const bucket = getGridFsBucket();
  const objectId = toObjectId(storageId, "storageId");
  try {
    await bucket.delete(objectId);
    return true;
  } catch (err) {
    if (err?.code === "ENOENT" || String(err?.message || "").includes("FileNotFound")) {
      return false;
    }
    throw err;
  }
}

export async function listGridFsFileIdsOlderThan(cutoffDate, { limit = 200 } = {}) {
  await connectToDatabase();
  const db = mongoose.connection?.db;
  if (!db) return [];
  const filesCollection = db.collection(`${BUCKET_NAME}.files`);
  const docs = await filesCollection
    .find({ uploadDate: { $lt: cutoffDate } }, { projection: { _id: 1 } })
    .limit(limit)
    .toArray();
  return docs.map((d) => d._id);
}
