"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  Bot,
  EyeOff,
  LogIn,
  MessageSquare,
  Moon,
  PanelLeftClose,
  Search,
  Sun,
  UserPlus,
  X,
} from "lucide-react";
import { UserAccountMenu } from "@/components/profile/UserAccountMenu";
import { ArchivedChatsDialog } from "@/components/sidebar/ArchivedChatsDialog";
import { NewChatButton } from "@/components/sidebar/NewChatButton";
import { SearchDialog } from "@/components/sidebar/SearchDialog";
import { SidebarItem } from "@/components/sidebar/SidebarItem";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";

function groupConversations(conversations) {
  const pinned = [];
  const today = [];
  const yesterday = [];
  const previous7Days = [];
  const older = [];

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const startOfYesterday = startOfToday - oneDayMs;
  const startOf7Days = startOfToday - 7 * oneDayMs;

  for (const conv of conversations) {
    if (conv.isPinned) {
      pinned.push(conv);
      continue;
    }
    const ts = new Date(conv.lastMessageAt || conv.updatedAt || 0).getTime();
    if (ts >= startOfToday) {
      today.push(conv);
    } else if (ts >= startOfYesterday) {
      yesterday.push(conv);
    } else if (ts >= startOf7Days) {
      previous7Days.push(conv);
    } else {
      older.push(conv);
    }
  }

  return [
    { label: "Pinned", items: pinned },
    { label: "Today", items: today },
    { label: "Yesterday", items: yesterday },
    { label: "Previous 7 Days", items: previous7Days },
    { label: "Older", items: older },
  ].filter((group) => group.items.length > 0);
}

export function Sidebar({
  authStatus = "guest",
  user,
  guestUsage,
  conversations,
  archivedConversations,
  pagination,
  activeConversationId,
  isLoadingConversations,
  isOpen,
  onCloseMobile,
  onToggleDesktop,
  onNewChat,
  onStartTemporaryChat = null,
  isTemporaryMode = false,
  onSelectConversation,
  onRenameConversation,
  onTogglePinConversation,
  onArchiveConversation,
  onDeleteConversation,
  onLoadMore,
  onLoadArchived,
  onSearchConversations,
  onOpenSettings,
  onOpenAuthModal,
  onLogout,
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const theme = useChatStore((s) => s.theme);
  const setTheme = useChatStore((s) => s.setTheme);
  const [resolvedDark, setResolvedDark] = useState(false);

  useEffect(() => {
    const checkDark = () => {
      if (theme === "dark") return true;
      if (theme === "light") return false;
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    };
    setResolvedDark(checkDark());
  }, [theme]);

  const isAuthenticated = authStatus === "authenticated" && Boolean(user);
  const groups = useMemo(() => groupConversations(conversations), [conversations]);

  const handleSelect = (id) => {
    onSelectConversation(id);
    onCloseMobile?.();
  };

  const handleNewChat = () => {
    onNewChat();
    onCloseMobile?.();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await onDeleteConversation(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Conversations sidebar"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-border bg-muted/30 backdrop-blur-sm transition-all duration-200 md:static md:z-auto md:bg-muted/20",
          isOpen
            ? "translate-x-0 md:w-64"
            : "-translate-x-full md:w-0 md:translate-x-0 md:overflow-hidden md:border-r-0"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-border px-3">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-foreground">
              <Bot className="h-4 w-4" />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight text-foreground">
              NovaChat
            </span>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleDesktop}
            aria-label="Collapse sidebar"
            className="hidden h-8 w-8 text-muted-foreground hover:text-foreground md:inline-flex"
          >
            <PanelLeftClose className="h-4 w-4" />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="h-8 w-8 text-muted-foreground hover:text-foreground md:hidden"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-1.5 p-3">
          <div className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <NewChatButton onClick={handleNewChat} />
            </div>
            {isAuthenticated && typeof onStartTemporaryChat === "function" && (
              <Button
                type="button"
                variant={isTemporaryMode ? "secondary" : "outline"}
                size="icon"
                onClick={() => {
                  onStartTemporaryChat();
                  onCloseMobile?.();
                }}
                aria-label="Temporary chat"
                aria-pressed={isTemporaryMode}
                title="Temporary chat (no saved memory or history)"
                className="h-9 w-9 shrink-0 border-border"
              >
                <EyeOff className="h-4 w-4" />
              </Button>
            )}
          </div>

          {isAuthenticated && (
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSearchOpen(true)}
                className="justify-start gap-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Search</span>
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setArchivedOpen(true)}
                className="justify-start gap-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>Archived</span>
              </Button>
            </div>
          )}
        </div>

        <nav
          aria-label="Conversation history"
          className="flex-1 space-y-4 overflow-y-auto px-2 pb-3"
        >
          {isLoadingConversations && conversations.length === 0 ? (
            <div className="space-y-2 px-2 pt-1" aria-label="Loading conversations">
              <div className="h-8 animate-pulse rounded-md bg-muted" />
              <div className="h-8 animate-pulse rounded-md bg-muted" />
            </div>
          ) : !isAuthenticated ? (
            <div className="space-y-2">
              <div className="px-2.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Guest Session
              </div>
              {conversations.length > 0 ? (
                conversations.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => handleSelect(conv.id)}
                    aria-current={conv.id === activeConversationId ? "page" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors",
                      conv.id === activeConversationId
                        ? "bg-accent text-foreground"
                        : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{conv.title || "Current Chat"}</span>
                  </button>
                ))
              ) : (
                <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  Start chatting below. Create an account to save your chat history.
                </div>
              )}

              {guestUsage && (
                <div className="mx-2 rounded-md border border-border bg-background/70 px-2.5 py-2 text-xs text-muted-foreground">
                  <div className="font-medium text-foreground">
                    {guestUsage.remainingRequests} of {guestUsage.maxRequests} free messages left
                  </div>
                  <p className="mt-1 leading-relaxed">
                    Log in or create a NovaChat account to save your chat history across devices.
                  </p>
                </div>
              )}
            </div>
          ) : groups.length === 0 ? (
            <div className="px-3 py-4 text-xs text-muted-foreground">
              No saved chats yet. Start a new conversation to save it here.
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.label} className="space-y-1">
                <div className="px-2.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </div>
                {group.items.map((conversation) => (
                  <SidebarItem
                    key={conversation.id}
                    conversation={conversation}
                    isActive={conversation.id === activeConversationId}
                    onSelect={handleSelect}
                    onRename={onRenameConversation}
                    onTogglePin={onTogglePinConversation}
                    onArchive={onArchiveConversation}
                    onRequestDelete={setDeleteTarget}
                  />
                ))}
              </div>
            ))
          )}

          {isAuthenticated && pagination?.hasMore && (
            <div className="px-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onLoadMore}
                disabled={isLoadingConversations}
                className="w-full text-xs text-muted-foreground"
              >
                {isLoadingConversations ? "Loading..." : "Load more"}
              </Button>
            </div>
          )}
        </nav>

        {isAuthenticated ? (
          <UserAccountMenu
            user={user}
            onOpenSettings={onOpenSettings}
            onLogout={onLogout}
          />
        ) : (
          <div className="space-y-2 border-t border-border p-3">
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => {
                  onOpenAuthModal?.("login");
                  onCloseMobile?.();
                }}
                className="gap-1.5 text-xs"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Log in</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenAuthModal?.("signup");
                  onCloseMobile?.();
                }}
                className="gap-1.5 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Sign up</span>
              </Button>
            </div>

            <button
              type="button"
              onClick={() => setTheme(resolvedDark ? "light" : "dark")}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {resolvedDark ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span>Light theme</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Dark theme</span>
                </>
              )}
            </button>
          </div>
        )}
      </aside>

      {isAuthenticated && (
        <>
          <SearchDialog
            open={searchOpen}
            onOpenChange={setSearchOpen}
            onSearch={onSearchConversations}
            onSelectConversation={handleSelect}
          />

          <ArchivedChatsDialog
            open={archivedOpen}
            onOpenChange={setArchivedOpen}
            archivedConversations={archivedConversations}
            onLoadArchived={onLoadArchived}
            onRestore={onArchiveConversation}
            onDelete={onDeleteConversation}
            onSelectConversation={handleSelect}
          />

          <Dialog
            open={Boolean(deleteTarget)}
            onOpenChange={(open) => {
              if (!open) setDeleteTarget(null);
            }}
          >
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>Delete conversation?</DialogTitle>
                <DialogDescription>
                  This permanently deletes &ldquo;{deleteTarget?.title || "this chat"}&rdquo;
                  and all of its messages. This action cannot be undone.
                </DialogDescription>
              </DialogHeader>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleteTarget(null)}
                  disabled={isDeleting}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                >
                  {isDeleting ? "Deleting..." : "Delete"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </>
  );
}
