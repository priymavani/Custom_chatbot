"use client";

import { useEffect, useState } from "react";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { ChatInput } from "@/components/chat/ChatInput";
import { ChatMessages } from "@/components/chat/ChatMessages";
import { EmptyState } from "@/components/chat/EmptyState";
import { SettingsDialog } from "@/components/common/SettingsDialog";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { useChat } from "@/hooks/useChat";
import { useChatStore } from "@/store/chatStore";

export function ChatContainer({ providerName = "Groq", modelId = "openai/gpt-oss-20b", modelName = "GPT-OSS 20B" }) {
  const {
    conversations,
    activeConversation,
    activeConversationId,
    draftInput,
    isStreaming,
    isLoading,
    setDraftInput,
    sendMessage,
    stopGeneration,
    regenerateResponse,
    editAndResubmit,
    retryLastRequest,
    switchConversation,
    startNewChat,
    deleteConversation,
  } = useChat();

  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const setSidebarOpen = useChatStore((s) => s.setSidebarOpen);
  const toggleSidebar = useChatStore((s) => s.toggleSidebar);
  const hydrated = useChatStore((s) => s.hydrated);

  const [settingsOpen, setSettingsOpen] = useState(false);

  // Close sidebar by default on narrow viewports so mobile opens cleanly on the chat view
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, [setSidebarOpen]);

  const messages = hydrated ? activeConversation?.messages || [] : [];
  const hasMessages = messages.length > 0;
  const isBusy = isStreaming || isLoading;
  const headerTitle =
    hydrated && activeConversation?.title && activeConversation.title !== "New Chat"
      ? activeConversation.title
      : "NovaChat";

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <Sidebar
        conversations={hydrated ? conversations : []}
        activeConversationId={hydrated ? activeConversationId : null}
        isOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        onToggleDesktop={toggleSidebar}
        onNewChat={startNewChat}
        onSelectConversation={switchConversation}
        onDeleteConversation={deleteConversation}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <ChatHeader
          title={headerTitle}
          providerName={providerName}
          modelName={modelName}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
        />

        <main className="flex min-h-0 flex-1 flex-col">
          {!hasMessages ? (
            <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:px-6">
              <EmptyState onSelectPrompt={sendMessage} disabled={isBusy} />
              <ChatInput
                value={draftInput}
                onChange={setDraftInput}
                onSend={sendMessage}
                onStop={stopGeneration}
                isStreaming={isStreaming}
                isLoading={isLoading}
                centered
              />
            </div>
          ) : (
            <>
              <ChatMessages
                messages={messages}
                isBusy={isBusy}
                onEditAndResubmit={editAndResubmit}
                onRegenerate={regenerateResponse}
                onStop={stopGeneration}
                onRetry={retryLastRequest}
              />

              <div className="shrink-0 border-t border-border/60 bg-background px-4 pb-3 pt-3 sm:px-6">
                <ChatInput
                  value={draftInput}
                  onChange={setDraftInput}
                  onSend={sendMessage}
                  onStop={stopGeneration}
                  isStreaming={isStreaming}
                  isLoading={isLoading}
                />
              </div>
            </>
          )}
        </main>
      </div>

      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        providerName={providerName}
        modelId={modelId}
        modelName={modelName}
      />
    </div>
  );
}
