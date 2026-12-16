import "server-only";
import crypto from "node:crypto";
import path from "node:path";
import {
  getAttachmentConfig,
  SUPPORTED_EXTENSION_LIST,
  SUPPORTED_FILE_FORMATS,
} from "@/config/attachment.config";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const CONTROL_CHARS_REGEX = /[\x00-\x1f\x7f<>:"/\\|?*]/g;

export function sanitizeOriginalFilename(rawName) {
  const base = path.basename(String(rawName || "upload").replace(/\\/g, "/")).trim();
  const cleaned = base
    .replace(/\.\./g, "")
    .replace(CONTROL_CHARS_REGEX, "_")
    .replace(/^\.+/, "");
  if (!cleaned) return "document.txt";
  return cleaned.slice(0, 200);
}

export function extractFileExtension(filename) {
  const base = sanitizeOriginalFilename(filename);
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === base.length - 1) {
    return "";
  }
  return base.slice(dotIdx + 1).toLowerCase();
}

export function computeBufferChecksum(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function hasPdfMagicHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  // Allow optional leading UTF-8 BOM or whitespace before %PDF-
  const head = buffer.subarray(0, 64).toString("latin1");
  return head.includes("%PDF-");
}

function hasZipMagicHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
  );
}

function isLikelyPlainTextBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
  for (let i = 0; i < sample.length; i += 1) {
    // Reject NUL bytes indicative of binary/executable files masquerading as text
    if (sample[i] === 0x00) {
      return false;
    }
  }
  return true;
}

export function validateUploadedFile(
  { filename, mimeType = "", buffer },
  config = getAttachmentConfig()
) {
  if (!config.fileUploadEnabled) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      "File uploads are currently disabled.",
      { status: 403, retryable: false }
    );
  }

  const safeName = sanitizeOriginalFilename(filename);
  const extension = extractFileExtension(safeName);
  const format = SUPPORTED_FILE_FORMATS[extension];

  if (!extension || !format) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      `Unsupported file format${extension ? ` (.${extension})` : ""}. Supported formats: ${SUPPORTED_EXTENSION_LIST.join(", ")}.`,
      { status: 400, retryable: false }
    );
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Uploaded file cannot be empty.", {
      status: 400,
      retryable: false,
    });
  }

  if (buffer.length > config.maxSizeBytes) {
    throw new AppError(
      ERROR_CODES.FILE_TOO_LARGE,
      `File exceeds the maximum allowed size of ${config.maxSizeMb} MB.`,
      { status: 413, retryable: false }
    );
  }

  const normalizedMime = String(mimeType || "").split(";")[0].trim().toLowerCase();
  if (
    normalizedMime &&
    normalizedMime !== "application/octet-stream" &&
    !format.mimeTypes.includes(normalizedMime)
  ) {
    // Allow generic text/* MIME types for source code / text extensions
    const isTextLikeExtension = format.parserType !== "pdf" && format.parserType !== "docx";
    if (!(isTextLikeExtension && normalizedMime.startsWith("text/"))) {
      throw new AppError(
        ERROR_CODES.UNSUPPORTED_FILE_TYPE,
        `File MIME type (${normalizedMime}) does not match .${extension}.`,
        { status: 400, retryable: false }
      );
    }
  }

  if (extension === "pdf" && !hasPdfMagicHeader(buffer)) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      "Invalid PDF file signature.",
      { status: 400, retryable: false }
    );
  }

  if (extension === "docx" && !hasZipMagicHeader(buffer)) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      "Invalid DOCX file signature.",
      { status: 400, retryable: false }
    );
  }

  if (extension !== "pdf" && extension !== "docx" && !isLikelyPlainTextBuffer(buffer)) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_FILE_TYPE,
      `File .${extension} contains invalid binary data.`,
      { status: 400, retryable: false }
    );
  }

  const effectiveMimeType =
    normalizedMime && format.mimeTypes.includes(normalizedMime)
      ? normalizedMime
      : format.mimeTypes[0];

  return {
    originalName: safeName,
    extension,
    mimeType: effectiveMimeType,
    parserType: format.parserType,
    sizeBytes: buffer.length,
    checksum: computeBufferChecksum(buffer),
  };
}
