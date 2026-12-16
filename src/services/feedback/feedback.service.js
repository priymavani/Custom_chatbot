import "server-only";
import { z } from "zod";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import Feedback, { toPublicFeedback } from "@/models/Feedback";
import Message from "@/models/Message";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

const feedbackInputSchema = z
  .object({
    rating: z.enum(["positive", "negative"]),
    reason: z.string().trim().max(500).optional().default(""),
  })
  .strict();

export async function upsertMessageFeedback(userId, messageId, payload) {
  const parsed = feedbackInputSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      parsed.error.issues[0]?.message || "Invalid feedback payload.",
      { status: 400 }
    );
  }

  await connectToDatabase();
  if (!isValidObjectId(messageId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid messageId.", { status: 400 });
  }

  const userObjectId = toObjectId(userId, "userId");
  const msgObjectId = toObjectId(messageId, "messageId");

  const msg = await Message.findOne({
    _id: msgObjectId,
    ownerType: "user",
    userId: userObjectId,
  })
    .select("_id conversationId role")
    .lean();

  if (!msg) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Message not found.", { status: 404 });
  }

  if (msg.role !== "assistant") {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      "Feedback can only be submitted on assistant responses.",
      { status: 400 }
    );
  }

  const doc = await Feedback.findOneAndUpdate(
    { userId: userObjectId, messageId: msgObjectId },
    {
      $set: {
        conversationId: msg.conversationId,
        rating: parsed.data.rating,
        reason: parsed.data.reason || "",
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

  return toPublicFeedback(doc);
}

export async function deleteMessageFeedback(userId, messageId) {
  await connectToDatabase();
  if (!isValidObjectId(messageId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid messageId.", { status: 400 });
  }

  const userObjectId = toObjectId(userId, "userId");
  const msgObjectId = toObjectId(messageId, "messageId");

  await Feedback.deleteOne({ userId: userObjectId, messageId: msgObjectId });
  return { deleted: true, messageId: String(msgObjectId) };
}

export async function getFeedbackMapForMessages(userId, messageIds = []) {
  if (!userId || !Array.isArray(messageIds) || messageIds.length === 0) {
    return new Map();
  }
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const validMsgIds = messageIds
    .filter((id) => isValidObjectId(id))
    .map((id) => toObjectId(id, "messageId"));
  if (validMsgIds.length === 0) return new Map();

  const docs = await Feedback.find({
    userId: userObjectId,
    messageId: { $in: validMsgIds },
  }).lean();

  return new Map(docs.map((d) => [String(d.messageId), toPublicFeedback(d)]));
}
