"use client";

import { useState } from "react";
import { Check, Copy, Pencil, RotateCcw, Square } from "lucide-react";
import { copyToClipboard } from "@/components/renderers/CodeBlock";
import { cn } from "@/lib/utils";

export function MessageActions({
  role,
  text,
  isStreaming = false,
  disableActions = false,
  onEdit,
  onRegenerate,
  onStop,
  className,
}) {
  const [copied, setCopied] = useState(false);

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
    <div className={cn("flex items-center gap-1 text-muted-foreground", className)}>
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
