"use client";

import React, { useEffect, useRef, useState } from "react";
import { MessageActions } from "@/components/chat/MessageActions";
import { Button } from "@/components/ui/button";
import { getMessageText } from "@/store/chatStore";

function UserMessageComponent({ message, isBusy, onEditAndResubmit }) {
  const text = getMessageText(message);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const textareaRef = useRef(null);

  useEffect(() => {
    setDraft(text);
  }, [text]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
    }
  }, [isEditing]);

  const handleSave = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setIsEditing(false);
    onEditAndResubmit(message.id, trimmed);
  };

  const handleCancel = () => {
    setDraft(text);
    setIsEditing(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      handleCancel();
    }
  };

  if (isEditing) {
    return (
      <div className="flex justify-end">
        <div className="w-full max-w-[85%] rounded-lg border border-border bg-muted/50 p-3 sm:max-w-[75%]">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 260)}px`;
            }}
            onKeyDown={handleKeyDown}
            rows={2}
            aria-label="Edit your message"
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-foreground focus:outline-none"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              Editing removes subsequent messages and generates a new response.
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!draft.trim() || isBusy}
                onClick={handleSave}
              >
                Save & Submit
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col items-end gap-1">
      <div className="max-w-[85%] rounded-2xl bg-secondary px-4 py-2.5 text-[15px] leading-relaxed text-secondary-foreground sm:max-w-[75%]">
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </div>
      <MessageActions
        role="user"
        text={text}
        disableActions={isBusy}
        onEdit={() => setIsEditing(true)}
        className="opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
      />
    </div>
  );
}

export const UserMessage = React.memo(UserMessageComponent);
