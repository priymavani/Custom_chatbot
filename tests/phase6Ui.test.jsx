/**
 * @vitest-environment jsdom
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatInput } from "@/components/chat/ChatInput";
import { MessageActions } from "@/components/chat/MessageActions";

afterEach(() => {
  cleanup();
});

describe("Phase 6 UI controls (Attachments, Read-Aloud & Feedback)", () => {
  it("opens authentication modal without consuming AI request when a guest clicks Attach", () => {
    const onRequireAuth = vi.fn();
    render(
      <ChatInput
        value=""
        onChange={() => {}}
        onSend={() => {}}
        onAddFiles={() => {}}
        isAuthenticated={false}
        onRequireAuth={onRequireAuth}
      />
    );

    const attachBtn = screen.getByLabelText("Attach documents");
    fireEvent.click(attachBtn);
    expect(onRequireAuth).toHaveBeenCalledWith("GUEST_ATTACHMENT_RESTRICTED");
  });

  it("handles missing speechSynthesis gracefully and supports like/dislike feedback buttons", () => {
    const onFeedback = vi.fn();
    render(
      <MessageActions
        role="assistant"
        messageId="64b000000000000000000099"
        text="NovaChat response"
        feedbackRating={null}
        onFeedback={onFeedback}
      />
    );

    const readBtn = screen.getByLabelText("Read response aloud");
    expect(readBtn).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Thumbs up"));
    expect(onFeedback).toHaveBeenCalledWith("64b000000000000000000099", "positive");
  });
});
