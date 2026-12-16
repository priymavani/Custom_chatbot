"use client";

import React, { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { MessageActions } from "@/components/chat/MessageActions";
import { Button } from "@/components/ui/button";
import { getMessageText } from "@/store/chatStore";

function UserMessageComponent({ message, isBusy, onEditAndResubmit }) {
  const text = getMessageText(message);
  const attachments = Array.isArray(message?.content)
    ? message.content
        .filter((b) => b?.type === "attachments" && Array.isArray(b.attachments))
        .flatMap((b) => b.attachments)
    : [];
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
      {attachments.length > 0 && (
        <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5 sm:max-w-[75%]">
          {attachments.map((att, idx) => (
            <a
              key={att.id || idx}
              href={
                att.id && /^[a-fA-F0-9]{24}$/.test(String(att.id))
                  ? `/api/attachments/${att.id}/download`
                  : "#"
              }
              target={att.id ? "_blank" : undefined}
              rel={att.id ? "noopener noreferrer" : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs text-foreground hover:bg-muted"
            >
              <FileText className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="max-w-[180px] truncate font-medium">
                {att.originalName || "Attachment"}
              </span>
            </a>
          ))}
        </div>
      )}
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
