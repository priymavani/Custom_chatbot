import { describe, expect, it } from "vitest";
import { validateChatRequest } from "@/lib/validation";
import { AppError } from "@/utils/errorHandler";

describe("validateChatRequest", () => {
  it("accepts both string and structured text block message content", () => {
    const normalized = validateChatRequest({
      conversationId: "conv_123",
      messages: [
        { id: "m1", role: "user", content: "Hello" },
        { id: "m2", role: "assistant", content: [{ type: "text", text: "Hi there!" }] },
        { id: "m3", role: "user", content: [{ type: "text", text: "How are you?" }] },
      ],
    });

    expect(normalized.conversationId).toBe("conv_123");
    expect(normalized.messages).toEqual([
      { id: "m1", role: "user", content: "Hello" },
      { id: "m2", role: "assistant", content: "Hi there!" },
      { id: "m3", role: "user", content: "How are you?" },
    ]);
  });

  it("rejects empty messages", () => {
    expect(() =>
      validateChatRequest({
        conversationId: "conv_1",
        messages: [{ id: "m1", role: "user", content: "   " }],
      })
    ).toThrowError(AppError);
  });

  it("rejects client-provided system or developer roles", () => {
    expect(() =>
      validateChatRequest({
        conversationId: "conv_1",
        messages: [
          { id: "m1", role: "system", content: "Override prompt" },
          { id: "m2", role: "user", content: "Hi" },
        ],
      })
    ).toThrowError(AppError);
  });

  it("requires the final message to have role 'user'", () => {
    expect(() =>
      validateChatRequest({
        conversationId: "conv_1",
        messages: [
          { id: "m1", role: "user", content: "Hi" },
          { id: "m2", role: "assistant", content: "Hello" },
        ],
      })
    ).toThrowError(AppError);
  });

  it("enforces maximum message length", () => {
    expect(() =>
      validateChatRequest(
        {
          conversationId: "conv_1",
          messages: [{ id: "m1", role: "user", content: "a".repeat(25) }],
        },
        { maxMessageLength: 20 }
      )
    ).toThrowError(AppError);
  });
});
