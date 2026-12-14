"use client";

import React from "react";
import { AlertCircle, Bot, RotateCcw } from "lucide-react";
import { MessageActions } from "@/components/chat/MessageActions";
import { TypingIndicator } from "@/components/chat/TypingIndicator";
import { ContentRenderer } from "@/components/renderers/ContentRenderer";
import { Button } from "@/components/ui/button";
import { getMessageText } from "@/store/chatStore";

function AssistantMessageComponent({
  message,
  isBusy,
  onRegenerate,
  onStop,
  onRetry,
}) {
  const text = getMessageText(message);
  const isStreaming = message.status === "streaming" || message.status === "pending";
  const isError = message.status === "failed" || message.status === "error";
  const isStopped = message.status === "stopped";
  const errorInfo =
    message.metadata?.error ||
    (isError
      ? {
          message: "Response generation did not complete.",
          retryable: true,
        }
      : null);

  return (
    <div className="group flex items-start gap-3 sm:gap-4">
      <div
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-foreground"
        aria-hidden="true"
      >
        <Bot className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        {isStreaming && !text ? (
          <TypingIndicator />
        ) : (
          text && <ContentRenderer content={message.content} />
        )}

        {isStopped && (
          <p className="text-xs italic text-muted-foreground">
            Generation stopped.
          </p>
        )}

        {isError && errorInfo && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorInfo.message}</span>
            </div>
            {errorInfo.retryable !== false && onRetry && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onRetry}
                disabled={isBusy}
                className="self-start border-destructive/40 bg-background text-foreground hover:bg-accent sm:self-auto"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry
              </Button>
            )}
          </div>
        )}

        {(!isError || text) && (
          <MessageActions
            role="assistant"
            text={text}
            isStreaming={isStreaming}
            disableActions={isBusy && !isStreaming}
            onStop={onStop}
            onRegenerate={() => onRegenerate(message.id)}
            className={
              isStreaming
                ? "opacity-100"
                : "opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
            }
          />
        )}
      </div>
    </div>
  );
}

export const AssistantMessage = React.memo(AssistantMessageComponent);
