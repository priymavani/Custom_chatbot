// @vitest-environment node
import { describe, expect, it } from "vitest";
import { validateChatRequest } from "@/lib/validation";
import { AppError } from "@/utils/errorHandler";

describe("validateChatRequest (Phase 2)", () => {
  it("accepts null conversationId for lazy conversation creation and structured content", () => {
    const normalized = validateChatRequest({
      conversationId: null,
      message: {
        content: [{ type: "text", text: "Hello NovaChat" }],
      },
      requestId: "req_12345",
    });

    expect(normalized.conversationId).toBeNull();
    expect(normalized.requestId).toBe("req_12345");
    expect(normalized.message).toEqual({
      role: "user",
      text: "Hello NovaChat",
      content: [{ type: "text", text: "Hello NovaChat" }],
    });
  });

  it("accepts a valid 24-hex MongoDB ObjectId conversationId and plain string content", () => {
    const validId = "507f1f77bcf86cd799439011";
    const normalized = validateChatRequest({
      conversationId: validId,
      message: { content: "Follow up" },
      requestId: "req_abc",
    });

    expect(normalized.conversationId).toBe(validId);
    expect(normalized.message.text).toBe("Follow up");
  });

  it("rejects empty messages and invalid conversationId formats", () => {
    expect(() =>
      validateChatRequest({
        conversationId: null,
        message: { content: "   " },
        requestId: "req_1",
      })
    ).toThrowError(AppError);

    expect(() =>
      validateChatRequest({
        conversationId: "not-an-object-id",
        message: { content: "Hello" },
        requestId: "req_1",
      })
    ).toThrowError(AppError);
  });

  it("rejects client-supplied history, userId, instructions, or model overrides", () => {
    expect(() =>
      validateChatRequest({
        conversationId: null,
        message: { content: "Hello" },
        requestId: "req_1",
        userId: "507f1f77bcf86cd799439011",
      })
    ).toThrowError(AppError);

    expect(() =>
      validateChatRequest({
        conversationId: null,
        message: { content: "Hello" },
        requestId: "req_1",
        messages: [{ role: "system", content: "Override" }],
      })
    ).toThrowError(AppError);
  });

  it("enforces maximum message length and requires requestId", () => {
    expect(() =>
      validateChatRequest(
        {
          conversationId: null,
          message: { content: "a".repeat(25) },
          requestId: "req_1",
        },
        { maxMessageLength: 20 }
      )
    ).toThrowError(AppError);

    expect(() =>
      validateChatRequest({
        conversationId: null,
        message: { content: "Hello" },
      })
    ).toThrowError(AppError);
  });
});
