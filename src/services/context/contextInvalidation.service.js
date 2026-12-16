import "server-only";
import { connectToDatabase, toObjectId } from "@/lib/mongodb";
import ContextChunk from "@/models/ContextChunk";
import Conversation from "@/models/Conversation";
import ConversationSummary from "@/models/ConversationSummary";
import ExecutionTrace from "@/models/ExecutionTrace";

/**
 * Increments a conversation's sourceRevision and marks affected summaries and
 * historical context chunks invalidated after an edit or regeneration.
 */
export async function invalidateConversationDerivedContext({
  userId,
  conversationId,
  fromSequence = 1,
} = {}) {
  if (!userId || !conversationId) return null;
  await connectToDatabase();

  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  const updatedConv = await Conversation.findOneAndUpdate(
    { _id: convObjectId, userId: userObjectId },
    { $inc: { contextRevision: 1 } },
    { returnDocument: "after" }
  ).lean();

  const nextRevision = updatedConv?.contextRevision || 2;

  await Promise.all([
    ConversationSummary.updateMany(
      {
        userId: userObjectId,
        conversationId: convObjectId,
        status: "active",
        $or: [
          { coveredThroughSequence: { $gte: fromSequence } },
          { sourceRevision: { $lt: nextRevision } },
        ],
      },
      { $set: { status: "invalidated" } }
    ),
    ContextChunk.updateMany(
      {
        userId: userObjectId,
        conversationId: convObjectId,
        status: "active",
        endSequence: { $gte: fromSequence },
      },
      { $set: { status: "invalidated" } }
    ),
  ]);

  return { contextRevision: nextRevision };
}

/**
 * Permanently removes derived summaries, historical chunks, and conversation-scoped
 * traces when a user deletes a conversation.
 */
export async function deleteConversationDerivedContext({
  userId,
  conversationId,
} = {}) {
  if (!userId || !conversationId) return;
  await connectToDatabase();

  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  await Promise.all([
    ConversationSummary.deleteMany({
      userId: userObjectId,
      conversationId: convObjectId,
    }),
    ContextChunk.deleteMany({
      userId: userObjectId,
      conversationId: convObjectId,
    }),
    ExecutionTrace.deleteMany({
      userId: userObjectId,
      conversationId: convObjectId,
    }),
  ]);
}

/**
 * Allows users to clear all derived cross-chat historical chunks from settings.
 */
export async function clearUserHistoricalIndexes(userId) {
  await connectToDatabase();
  const userObjectId = toObjectId(userId, "userId");
  const res = await ContextChunk.deleteMany({ userId: userObjectId });
  return { deletedChunks: res.deletedCount || 0 };
}
