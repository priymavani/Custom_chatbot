"use client";

import { Bot, PanelLeftClose, Settings, X } from "lucide-react";
import { NewChatButton } from "@/components/sidebar/NewChatButton";
import { SidebarItem } from "@/components/sidebar/SidebarItem";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Sidebar({
  conversations,
  activeConversationId,
  isOpen,
  onCloseMobile,
  onToggleDesktop,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onOpenSettings,
}) {
  const handleSelect = (id) => {
    onSelectConversation(id);
    onCloseMobile?.();
  };

  const handleNewChat = () => {
    onNewChat();
    onCloseMobile?.();
  };

  return (
    <>
      {/* Mobile backdrop */}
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

        <div className="p-3">
          <NewChatButton onClick={handleNewChat} />
        </div>

        <div className="px-3 pb-1.5">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Current Session
          </span>
        </div>

        <nav
          aria-label="Conversation history"
          className="flex-1 space-y-1 overflow-y-auto px-2 pb-3"
        >
          {conversations.map((conversation) => (
            <SidebarItem
              key={conversation.id}
              conversation={conversation}
              isActive={conversation.id === activeConversationId}
              onSelect={handleSelect}
              onDelete={onDeleteConversation}
              canDelete={conversations.length > 1 || conversation.messages.length > 0}
            />
          ))}
        </nav>

        <div className="border-t border-border p-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </button>
        </div>
      </aside>
    </>
  );
}
