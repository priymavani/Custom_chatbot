"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUp,
  Ban,
  CheckCircle2,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  Paperclip,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_TEXTAREA_HEIGHT = 200;

export const SEARCH_MODE_OPTIONS = [
  { id: "auto", label: "Auto", icon: Sparkles, title: "NovaChat chooses when search is needed" },
  { id: "web", label: "Search Web", icon: Globe, title: "Search Google for live web sources" },
  { id: "images", label: "Search Images", icon: ImageIcon, title: "Find images via Google Images" },
  { id: "none", label: "No Search", icon: Ban, title: "Answer without external search" },
];

const ACCEPTED_FILE_EXTENSIONS =
  ".pdf,.docx,.txt,.csv,.json,.md,.js,.ts,.py,.java,.c,.cpp,.html,.css";

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatInput({
  value,
  onChange,
  onSend,
  onStop,
  searchMode = "auto",
  onSearchModeChange = null,
  attachments = [],
  onAddFiles = null,
  onRemoveAttachment = null,
  onRetryAttachment = null,
  isAuthenticated = true,
  isStreaming = false,
  isLoading = false,
  guestLimitReached = false,
  onRequireAuth = null,
  placeholder = "Message NovaChat...",
  centered = false,
}) {
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const isBusy = isStreaming || isLoading;
  const hasProcessingAttachment = attachments.some(
    (a) => a.status === "uploading" || a.status === "processing"
  );
  const canSend = value.trim().length > 0 && !isBusy && !hasProcessingAttachment;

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

  const handleAttachButtonClick = () => {
    if (!isAuthenticated) {
      onRequireAuth?.("GUEST_ATTACHMENT_RESTRICTED");
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e) => {
    const files = e.target.files;
    if (files && files.length > 0 && onAddFiles) {
      onAddFiles(files);
    }
    e.target.value = "";
  };

  const handleDragOver = (e) => {
    if (!onAddFiles) return;
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    if (!onAddFiles) return;
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    if (!onAddFiles) return;
    e.preventDefault();
    setIsDragging(false);
    if (!isAuthenticated) {
      onRequireAuth?.("GUEST_ATTACHMENT_RESTRICTED");
      return;
    }
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      onAddFiles(files);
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

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "relative flex flex-col gap-2 rounded-xl border bg-background px-3.5 py-2.5 shadow-sm transition-colors focus-within:ring-2 focus-within:ring-ring/40",
          isDragging ? "border-foreground bg-muted/30" : "border-border"
        )}
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 pb-1">
            {attachments.map((att) => (
              <div
                key={att.localId}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs",
                  att.status === "failed"
                    ? "border-destructive/50 bg-destructive/5 text-destructive"
                    : "border-border bg-muted/30 text-foreground"
                )}
              >
                {att.status === "uploading" || att.status === "processing" ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
                ) : att.status === "failed" ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                ) : att.status === "ready" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}

                <div className="flex min-w-0 flex-col">
                  <span className="max-w-[160px] truncate font-medium">{att.name}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {att.status === "uploading"
                      ? `Uploading ${att.progress || 0}%`
                      : att.status === "processing"
                        ? "Processing..."
                        : att.status === "failed"
                          ? att.errorMessage || "Failed"
                          : `${formatFileSize(att.size)}${att.chunkCount ? ` · ${att.chunkCount} chunks` : ""}`}
                  </span>
                </div>

                {att.status === "failed" && onRetryAttachment && (
                  <button
                    type="button"
                    onClick={() => onRetryAttachment(att.localId)}
                    aria-label={`Retry ${att.name}`}
                    title="Retry upload"
                    className="rounded p-0.5 hover:bg-muted"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}

                {onRemoveAttachment && (
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.localId)}
                    aria-label={`Remove ${att.name}`}
                    title="Remove attachment"
                    className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          {onAddFiles && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_FILE_EXTENSIONS}
                onChange={handleFileInputChange}
                className="hidden"
                aria-hidden="true"
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                disabled={isBusy}
                onClick={handleAttachButtonClick}
                aria-label="Attach documents"
                title={
                  isAuthenticated
                    ? "Attach PDF, DOCX, CSV, JSON, Markdown, or code files"
                    : "Log in to attach documents"
                }
                className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
              >
                <Paperclip className="h-4 w-4" />
              </Button>
            </>
          )}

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

        {typeof onSearchModeChange === "function" && (
          <div
            role="group"
            aria-label="Search mode"
            className="flex flex-wrap items-center gap-1 border-t border-border/60 pt-2"
          >
            {SEARCH_MODE_OPTIONS.map((option) => {
              const Icon = option.icon;
              const isSelected = searchMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={isBusy}
                  aria-pressed={isSelected}
                  title={option.title}
                  onClick={() => onSearchModeChange(option.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-50",
                    isSelected
                      ? "bg-secondary text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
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
