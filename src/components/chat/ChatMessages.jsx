"use client";

import { ArrowDown } from "lucide-react";
import { AssistantMessage } from "@/components/chat/AssistantMessage";
import { UserMessage } from "@/components/chat/UserMessage";
import { useAutoScroll } from "@/hooks/useAutoScroll";
import { getMessageText } from "@/store/chatStore";

export function ChatMessages({
  messages,
  isLoadingMessages = false,
  isBusy,
  onEditAndResubmit,
  onRegenerate,
  onStop,
  onRetry,
  onFeedback = null,
  onOpenMemoryManager = null,
  onSelectConversation = null,
  onInspectTrace = null,
}) {
  const lastMessage = messages[messages.length - 1];
  const lastTextLength = lastMessage ? getMessageText(lastMessage).length : 0;

  const { containerRef, handleScroll, scrollToBottom, showScrollButton } =
    useAutoScroll([messages.length, lastTextLength, lastMessage?.status]);

  return (
    <div className="relative flex-1 overflow-hidden">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-4 py-6 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-4">
          {isLoadingMessages && messages.length === 0 ? (
            <div className="space-y-4 py-4" aria-label="Loading messages">
              <div className="ml-auto h-10 w-2/5 animate-pulse rounded-2xl bg-muted" />
              <div className="h-16 w-3/4 animate-pulse rounded-lg bg-muted" />
            </div>
          ) : (
            messages.map((message) =>
              message.role === "user" ? (
                <UserMessage
                  key={message.clientKey || message.id}
                  message={message}
                  isBusy={isBusy}
                  onEditAndResubmit={onEditAndResubmit}
                />
              ) : (
                <AssistantMessage
                  key={message.clientKey || message.id}
                  message={message}
                  isBusy={isBusy}
                  onRegenerate={onRegenerate}
                  onStop={onStop}
                  onRetry={onRetry}
                  onFeedback={onFeedback}
                  onOpenMemoryManager={onOpenMemoryManager}
                  onSelectConversation={onSelectConversation}
                  onInspectTrace={onInspectTrace}
                />
              )
            )
          )}
        </div>
      </div>

      {showScrollButton && (
        <button
          type="button"
          onClick={() => scrollToBottom({ force: true, behavior: "smooth" })}
          aria-label="Scroll to bottom"
          className="absolute bottom-4 left-1/2 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
