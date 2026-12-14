"use client";

import { useEffect, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { ChatInput } from "@/components/chat/ChatInput";
import { ChatMessages } from "@/components/chat/ChatMessages";
import { EmptyState } from "@/components/chat/EmptyState";
import { SettingsDialog } from "@/components/common/SettingsDialog";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { useChat } from "@/hooks/useChat";
import { useChatStore } from "@/store/chatStore";

export function ChatContainer({
  initialUser = null,
  guestEnabled = true,
  guestMaxRequests = 2,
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
    activeMessages,
    draftInput,
    isLoadingConversations,
    isLoadingMessages,
    isStreaming,
    isLoading,
    openAuthModal,
    closeAuthModal,
    setAuthModalMode,
    setDraftInput,
    sendMessage,
    stopGeneration,
    regenerateResponse,
    editAndResubmit,
    retryLastRequest,
    switchConversation,
    startNewChat,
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
    logout,
  } = useChat(initialUser, { guestMaxRequests });

  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const setSidebarOpen = useChatStore((s) => s.setSidebarOpen);
  const toggleSidebar = useChatStore((s) => s.toggleSidebar);

  const [settingsOpen, setSettingsOpen] = useState(false);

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
          providerName={providerName}
          modelName={modelName}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
          onSelectTheme={(theme) => updateSettings({ theme })}
          onOpenAuthModal={(mode) => openAuthModal(mode)}
        />

        <main className="flex min-h-0 flex-1 flex-col">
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
                isStreaming={isStreaming}
                isLoading={isLoading}
                guestLimitReached={guestLimitReached}
                onRequireAuth={() => openAuthModal("login", "GUEST_LIMIT_REACHED")}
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
              />

              <div className="shrink-0 border-t border-border/60 bg-background px-4 pb-3 pt-3 sm:px-6">
                <ChatInput
                  value={draftInput}
                  onChange={setDraftInput}
                  onSend={sendMessage}
                  onStop={stopGeneration}
                  isStreaming={isStreaming}
                  isLoading={isLoading}
                  guestLimitReached={guestLimitReached}
                  onRequireAuth={() => openAuthModal("login", "GUEST_LIMIT_REACHED")}
                />
              </div>
            </>
          )}
        </main>
      </div>

      {isAuthenticated && (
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
