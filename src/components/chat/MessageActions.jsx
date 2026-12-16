"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
} from "lucide-react";
import { copyToClipboard } from "@/components/renderers/CodeBlock";
import { useReadAloud } from "@/hooks/useReadAloud";
import { cn } from "@/lib/utils";

export function MessageActions({
  role,
  messageId = null,
  text,
  feedbackRating = null,
  onFeedback = null,
  isStreaming = false,
  disableActions = false,
  onEdit,
  onRegenerate,
  onStop,
  className,
}) {
  const [copied, setCopied] = useState(false);
  const { isSupported: ttsSupported, status: ttsStatus, activeId, speak, pause, resume, stop } =
    useReadAloud();

  const isReadingThis = Boolean(messageId && activeId === messageId && ttsStatus !== "idle");

  const handleCopy = async () => {
    if (!text) return;
    try {
      await copyToClipboard(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-1 text-muted-foreground", className)}>
      {text && (
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Copied message" : "Copy message"}
          title={copied ? "Copied" : "Copy"}
          className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span className="sr-only sm:not-sr-only">Copy</span>
            </>
          )}
        </button>
      )}

      {role === "assistant" && !isStreaming && text && (
        <>
          {!isReadingThis ? (
            <button
              type="button"
              disabled={!ttsSupported}
              onClick={() => speak(messageId || "msg", text)}
              aria-label="Read response aloud"
              title={
                ttsSupported
                  ? "Read aloud (browser speech synthesis; quality varies by OS/browser)"
                  : "Read-aloud unavailable in this browser"
              }
              className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span className="sr-only sm:not-sr-only">Read</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-0.5 rounded bg-muted/50 px-1">
              {ttsStatus === "speaking" ? (
                <button
                  type="button"
                  onClick={pause}
                  aria-label="Pause read-aloud"
                  title="Pause"
                  className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-xs text-foreground hover:bg-accent"
                >
                  <Pause className="h-3 w-3" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={resume}
                  aria-label="Resume read-aloud"
                  title="Resume"
                  className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-xs text-foreground hover:bg-accent"
                >
                  <Play className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={stop}
                aria-label="Stop read-aloud"
                title="Stop reading"
                className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-xs text-foreground hover:bg-accent"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
              </button>
            </div>
          )}
        </>
      )}

      {role === "assistant" && !isStreaming && onFeedback && messageId && !String(messageId).startsWith("tmp_") && (
        <>
          <button
            type="button"
            disabled={disableActions}
            onClick={() =>
              onFeedback(messageId, feedbackRating === "positive" ? null : "positive")
            }
            aria-label="Thumbs up"
            aria-pressed={feedbackRating === "positive"}
            title="Helpful response"
            className={cn(
              "inline-flex h-7 items-center rounded px-1.5 text-xs transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              feedbackRating === "positive" && "bg-secondary text-foreground"
            )}
          >
            <ThumbsUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={disableActions}
            onClick={() =>
              onFeedback(messageId, feedbackRating === "negative" ? null : "negative")
            }
            aria-label="Thumbs down"
            aria-pressed={feedbackRating === "negative"}
            title="Unhelpful response"
            className={cn(
              "inline-flex h-7 items-center rounded px-1.5 text-xs transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              feedbackRating === "negative" && "bg-secondary text-foreground"
            )}
          >
            <ThumbsDown className="h-3.5 w-3.5" />
          </button>
        </>
      )}

      {role === "user" && onEdit && !isStreaming && (
        <button
          type="button"
          onClick={onEdit}
          disabled={disableActions}
          aria-label="Edit message"
          title="Edit and resubmit"
          className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Pencil className="h-3.5 w-3.5" />
          <span className="sr-only sm:not-sr-only">Edit</span>
        </button>
      )}

      {role === "assistant" && isStreaming && onStop && (
        <button
          type="button"
          onClick={onStop}
          aria-label="Stop generation"
          title="Stop generating"
          className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Square className="h-3 w-3 fill-current" />
          <span>Stop</span>
        </button>
      )}

      {role === "assistant" && !isStreaming && onRegenerate && (
        <button
          type="button"
          onClick={onRegenerate}
          disabled={disableActions}
          aria-label="Regenerate response"
          title="Regenerate response"
          className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="sr-only sm:not-sr-only">Regenerate</span>
        </button>
      )}
    </div>
  );
}
