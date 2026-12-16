"use client";

import React from "react";
import { Activity, AlertCircle, Bot, Globe, Image as ImageIcon, Loader2, RotateCcw } from "lucide-react";
import { MessageActions } from "@/components/chat/MessageActions";
import { TypingIndicator } from "@/components/chat/TypingIndicator";
import { ContextProvenanceBadge } from "@/components/context/ContextProvenanceBadge";
import { MemoryIndicator } from "@/components/memory/MemoryIndicator";
import { ContentRenderer } from "@/components/renderers/ContentRenderer";
import { Button } from "@/components/ui/button";
import { ASSISTANT_IDENTITY } from "@/config/identity.config";
import { getMessageText } from "@/store/chatStore";

function AssistantMessageComponent({
  message,
  isBusy,
  onRegenerate,
  onStop,
  onRetry,
  onFeedback = null,
  onOpenMemoryManager = null,
  onSelectConversation = null,
  onInspectTrace = null,
}) {
  const text = getMessageText(message);
  const contentBlocks = Array.isArray(message.content) ? message.content : [];
  const hasRichBlocks = contentBlocks.some(
    (block) =>
      (block?.type === "images" && Array.isArray(block.images) && block.images.length > 0) ||
      (block?.type === "sources" && Array.isArray(block.sources) && block.sources.length > 0) ||
      (block?.type === "document_sources" &&
        Array.isArray(block.document_sources) &&
        block.document_sources.length > 0)
  );
  const hasVisibleContent = Boolean(text) || hasRichBlocks;
  const isStreaming = message.status === "streaming" || message.status === "pending";
  const isError = message.status === "failed" || message.status === "error";
  const isStopped = message.status === "stopped";
  const toolStatus = message.metadata?.toolStatus || null;
  const memoryNotices = Array.isArray(message.metadata?.memoryNotices)
    ? message.metadata.memoryNotices
    : [];
  const contextProvenance = Array.isArray(message.metadata?.contextProvenance)
    ? message.metadata.contextProvenance
    : [];
  const executionTrace = message.metadata?.executionTrace || null;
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
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold tracking-tight text-foreground">
            {ASSISTANT_IDENTITY.name}
          </span>
          <MemoryIndicator
            notices={memoryNotices}
            onOpenManager={onOpenMemoryManager}
          />
          <ContextProvenanceBadge
            provenance={contextProvenance}
            onSelectConversation={onSelectConversation}
          />
          {!isStreaming && executionTrace && typeof onInspectTrace === "function" && (
            <button
              type="button"
              onClick={() => onInspectTrace(executionTrace)}
              title="Inspect response execution telemetry"
              aria-label="Inspect execution trace"
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/30 px-2 py-0.5 text-[10px] font-medium text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus:opacity-100"
            >
              <Activity className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Inspect</span>
            </button>
          )}
        </div>

        {isStreaming && toolStatus?.state === "running" && (
          <div
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground"
          >
            {toolStatus.tool === "image_search" ? (
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-foreground" aria-hidden="true" />
            ) : (
              <Globe className="h-3.5 w-3.5 shrink-0 text-foreground" aria-hidden="true" />
            )}
            <span className="text-foreground">
              {toolStatus.label || "Searching..."}
            </span>
            {toolStatus.query && (
              <span className="max-w-[220px] truncate text-muted-foreground">
                &ldquo;{toolStatus.query}&rdquo;
              </span>
            )}
            <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
          </div>
        )}

        {toolStatus?.state === "error" && toolStatus.message && (
          <div
            role="status"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 py-1 text-xs text-muted-foreground"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{toolStatus.message}</span>
          </div>
        )}

        {isStreaming && !hasVisibleContent && toolStatus?.state !== "running" ? (
          <TypingIndicator />
        ) : (
          hasVisibleContent && <ContentRenderer content={message.content} />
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

        {(!isError || hasVisibleContent) && (
          <MessageActions
            role="assistant"
            messageId={message.id}
            text={text}
            feedbackRating={message.feedback?.rating || null}
            onFeedback={onFeedback}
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
