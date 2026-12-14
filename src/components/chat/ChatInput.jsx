"use client";

import { useEffect, useRef } from "react";
import { ArrowUp, Lock, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_TEXTAREA_HEIGHT = 200;

export function ChatInput({
  value,
  onChange,
  onSend,
  onStop,
  isStreaming = false,
  isLoading = false,
  guestLimitReached = false,
  onRequireAuth = null,
  placeholder = "Message NovaChat...",
  centered = false,
}) {
  const textareaRef = useRef(null);
  const isBusy = isStreaming || isLoading;
  const canSend = value.trim().length > 0 && !isBusy;

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
  }, [value]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (guestLimitReached && !isBusy) {
      onRequireAuth?.();
      return;
    }
    if (!canSend) return;
    onSend(value);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (guestLimitReached && !isBusy) {
        onRequireAuth?.();
        return;
      }
      if (canSend) {
        onSend(value);
      }
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={cn("mx-auto w-full max-w-3xl", centered ? "mt-6" : "")}
    >
      {guestLimitReached && !isBusy && (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2 text-foreground">
            <Lock className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Log in to continue chatting and save your conversation.</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={() => onRequireAuth?.()}
            className="h-7 px-3 text-xs"
          >
            Log in
          </Button>
        </div>
      )}

      <div className="relative flex items-end gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5 shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder={
            guestLimitReached && !isBusy
              ? "Log in to continue chatting..."
              : placeholder
          }
          aria-label="Message input"
          className="max-h-[200px] min-h-[24px] flex-1 resize-none bg-transparent py-1 text-[15px] leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none"
        />

        {isBusy ? (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            onClick={onStop}
            aria-label="Stop generation"
            title="Stop generation"
            className="h-8 w-8 shrink-0 rounded-lg"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </Button>
        ) : guestLimitReached ? (
          <Button
            type="submit"
            size="sm"
            onClick={(e) => {
              e.preventDefault();
              onRequireAuth?.();
            }}
            aria-label="Log in to continue chatting"
            className="h-8 shrink-0 rounded-lg px-3 text-xs"
          >
            Log in
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            disabled={!canSend}
            aria-label="Send message"
            title="Send message"
            className="h-8 w-8 shrink-0 rounded-lg"
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
        )}
      </div>

      <p className="mt-2 text-center text-[11px] text-muted-foreground">
        {guestLimitReached && !isBusy
          ? "Log in or create an account to continue chatting."
          : "Press Enter to send, Shift + Enter for a new line."}
      </p>
    </form>
  );
}
