"use client";

import { useEffect, useState } from "react";
import { EyeOff } from "lucide-react";
import { AuthModal } from "@/components/auth/AuthModal";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { ChatInput } from "@/components/chat/ChatInput";
import { ChatMessages } from "@/components/chat/ChatMessages";
import { EmptyState } from "@/components/chat/EmptyState";
import { ExportShareDialog } from "@/components/chat/ExportShareDialog";
import { SettingsDialog } from "@/components/common/SettingsDialog";
import { AIInspector } from "@/components/inspector/AIInspector";
import { MemoryManager } from "@/components/memory/MemoryManager";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { useChat } from "@/hooks/useChat";
import { useChatStore } from "@/store/chatStore";

export function ChatContainer({
  initialUser = null,
  guestEnabled = true,
  guestMaxRequests = 2,
  chatExportEnabled = true,
  chatSharingEnabled = false,
  providerName = "Groq",
  modelId = "openai/gpt-oss-20b",
  modelName = "GPT-OSS 20B",
}) {
  const {
    authStatus,
    user,
    guestUsage,
    authModal,
    conversations,
    archivedConversations,
    conversationsPagination,
    activeConversation,
    activeConversationId,
    isTemporaryMode,
    activeMessages,
    draftInput,
    searchMode,
    pendingAttachments,
    addAttachmentFiles,
    retryPendingAttachment,
    removeAttachmentItem,
    isLoadingConversations,
    isLoadingMessages,
    isStreaming,
    isLoading,
    openAuthModal,
    closeAuthModal,
    setAuthModalMode,
    setDraftInput,
    setSearchMode,
    sendMessage,
    stopGeneration,
    regenerateResponse,
    editAndResubmit,
    retryLastRequest,
    switchConversation,
    startNewChat,
    startTemporaryChat,
    exitTemporaryChat,
    loadConversations,
    migrateGuestConversation,
    completeAuthWithoutMigration,
    renameConversation,
    togglePinConversation,
    toggleArchiveConversation,
    deleteConversation,
    loadArchivedConversations,
    searchConversations,
    updateProfile,
    updateSettings,
    submitFeedback,
    logout,
  } = useChat(initialUser, { guestMaxRequests });

  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const setSidebarOpen = useChatStore((s) => s.setSidebarOpen);
  const toggleSidebar = useChatStore((s) => s.toggleSidebar);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryManagerOpen, setMemoryManagerOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [inspectedTrace, setInspectedTrace] = useState(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        startNewChat();
        return;
      }
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = String(document.activeElement?.tagName || "").toLowerCase();
        if (tag !== "input" && tag !== "textarea" && tag !== "select") {
          const inputEl = document.querySelector('textarea[aria-label="Message input"]');
          if (inputEl) {
            e.preventDefault();
            inputEl.focus();
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [startNewChat]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, [setSidebarOpen]);

  const currentUser = user || initialUser;
  const isAuthenticated = authStatus === "authenticated" && Boolean(currentUser);
  const hasMessages = activeMessages.length > 0 || isLoadingMessages;
  const isBusy = isStreaming || isLoading;
  const guestLimitReached =
    !isAuthenticated &&
    (!guestEnabled ||
      guestUsage.requiresAuthentication ||
      guestUsage.remainingRequests <= 0);
  const hasGuestConversation =
    !isAuthenticated && activeMessages.length > 0;

  const headerTitle =
    activeConversation?.title && activeConversation.title !== "New Chat"
      ? activeConversation.title
      : "NovaChat";

  const handleEmptyPromptSelect = (promptText) => {
    if (guestLimitReached) {
      openAuthModal("login", "GUEST_LIMIT_REACHED");
      return;
    }
    sendMessage(promptText);
  };

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <Sidebar
        authStatus={authStatus}
        user={currentUser}
        guestUsage={guestUsage}
        conversations={conversations}
        archivedConversations={archivedConversations}
        pagination={conversationsPagination}
        activeConversationId={activeConversationId}
        isLoadingConversations={isLoadingConversations}
        isOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        onToggleDesktop={toggleSidebar}
        onNewChat={startNewChat}
        onStartTemporaryChat={startTemporaryChat}
        isTemporaryMode={isTemporaryMode}
        onSelectConversation={switchConversation}
        onRenameConversation={renameConversation}
        onTogglePinConversation={togglePinConversation}
        onArchiveConversation={toggleArchiveConversation}
        onDeleteConversation={deleteConversation}
        onLoadMore={() =>
          loadConversations({
            page: (conversationsPagination?.page || 1) + 1,
            append: true,
          })
        }
        onLoadArchived={loadArchivedConversations}
        onSearchConversations={searchConversations}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenAuthModal={(mode) => openAuthModal(mode)}
        onLogout={logout}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <ChatHeader
          title={headerTitle}
          authStatus={authStatus}
          guestUsage={guestUsage}
          isTemporaryMode={isTemporaryMode}
          onExitTemporaryChat={exitTemporaryChat}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
          onSelectTheme={(theme) => updateSettings({ theme })}
          onOpenAuthModal={(mode) => openAuthModal(mode)}
          canExport={Boolean(chatExportEnabled && activeConversationId && hasMessages)}
          onOpenExport={() => setExportOpen(true)}
        />

        <main className="flex min-h-0 flex-1 flex-col">
          {isTemporaryMode && (
            <div
              role="status"
              className="flex items-center justify-center gap-2 border-b border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground"
            >
              <EyeOff className="h-3.5 w-3.5 shrink-0 text-foreground" aria-hidden="true" />
              <span>
                Temporary Chat: saved memories are not used or created, and this conversation is excluded from saved history.
              </span>
            </div>
          )}

          {!hasMessages ? (
            <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:px-6">
              <EmptyState
                onSelectPrompt={handleEmptyPromptSelect}
                disabled={isBusy}
              />
              <ChatInput
                value={draftInput}
                onChange={setDraftInput}
                onSend={sendMessage}
                onStop={stopGeneration}
                searchMode={searchMode}
                onSearchModeChange={setSearchMode}
                attachments={pendingAttachments}
                onAddFiles={addAttachmentFiles}
                onRemoveAttachment={removeAttachmentItem}
                onRetryAttachment={retryPendingAttachment}
                isAuthenticated={isAuthenticated}
                isStreaming={isStreaming}
                isLoading={isLoading}
                guestLimitReached={guestLimitReached}
                onRequireAuth={(reason = "GUEST_LIMIT_REACHED") =>
                  openAuthModal("login", reason)
                }
                centered
              />
            </div>
          ) : (
            <>
              <ChatMessages
                messages={activeMessages}
                isLoadingMessages={isLoadingMessages}
                isBusy={isBusy}
                onEditAndResubmit={editAndResubmit}
                onRegenerate={regenerateResponse}
                onStop={stopGeneration}
                onRetry={retryLastRequest}
                onFeedback={isAuthenticated ? submitFeedback : null}
                onOpenMemoryManager={
                  isAuthenticated && !isTemporaryMode
                    ? () => setMemoryManagerOpen(true)
                    : null
                }
                onSelectConversation={switchConversation}
                onInspectTrace={
                  isAuthenticated && !isTemporaryMode
                    ? (trace) => setInspectedTrace(trace)
                    : null
                }
              />

              <div className="shrink-0 border-t border-border/60 bg-background px-4 pb-3 pt-3 sm:px-6">
                <ChatInput
                  value={draftInput}
                  onChange={setDraftInput}
                  onSend={sendMessage}
                  onStop={stopGeneration}
                  searchMode={searchMode}
                  onSearchModeChange={setSearchMode}
                  attachments={pendingAttachments}
                  onAddFiles={addAttachmentFiles}
                  onRemoveAttachment={removeAttachmentItem}
                  onRetryAttachment={retryPendingAttachment}
                  isAuthenticated={isAuthenticated}
                  isStreaming={isStreaming}
                  isLoading={isLoading}
                  guestLimitReached={guestLimitReached}
                  onRequireAuth={(reason = "GUEST_LIMIT_REACHED") =>
                    openAuthModal("login", reason)
                  }
                />
              </div>
            </>
          )}
        </main>
      </div>

      {isAuthenticated && (
        <>
          <SettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            user={currentUser}
            providerName={providerName}
            modelId={modelId}
            modelName={modelName}
            onUpdateProfile={updateProfile}
            onUpdateSettings={updateSettings}
          />
          <MemoryManager
            open={memoryManagerOpen}
            onOpenChange={setMemoryManagerOpen}
          />
          <ExportShareDialog
            open={exportOpen}
            onOpenChange={setExportOpen}
            conversationId={activeConversationId}
            conversationTitle={headerTitle}
            isTemporary={isTemporaryMode}
            sharingEnabled={chatSharingEnabled}
          />
          <AIInspector
            open={Boolean(inspectedTrace)}
            onOpenChange={(open) => {
              if (!open) setInspectedTrace(null);
            }}
            initialTrace={inspectedTrace}
          />
        </>
      )}

      <AuthModal
        open={authModal.isOpen}
        mode={authModal.mode}
        reason={authModal.reason}
        hasGuestConversation={hasGuestConversation}
        onOpenChange={(open) => {
          if (!open) closeAuthModal();
        }}
        onSwitchMode={(nextMode) => setAuthModalMode(nextMode)}
        onMigrateGuestConversation={migrateGuestConversation}
        onCompleteAuthWithoutMigration={completeAuthWithoutMigration}
      />
    </div>
  );
}
