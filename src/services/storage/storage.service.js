import "server-only";
import {
  deleteFileFromGridFs,
  listGridFsFileIdsOlderThan,
  openGridFsWebStream,
  readBufferFromGridFs,
  storeBufferInGridFs,
} from "@/services/storage/gridfsStorage.service";

/**
 * Storage abstraction isolating Attachment metadata from underlying binary storage.
 * Initial backend uses MongoDB GridFS (`attachments` bucket).
 */
export async function saveAttachmentBinary(buffer, options = {}) {
  return storeBufferInGridFs(buffer, options);
}

export async function loadAttachmentBinary(storageId, options = {}) {
  return readBufferFromGridFs(storageId, options);
}

export async function openAttachmentDownloadStream(storageId) {
  return openGridFsWebStream(storageId);
}

export async function deleteAttachmentBinary(storageId) {
  return deleteFileFromGridFs(storageId);
}

export async function listOldStorageFileIds(cutoffDate, options = {}) {
  return listGridFsFileIdsOlderThan(cutoffDate, options);
}
