"use client";

import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export function SidebarItem({
  conversation,
  isActive,
  onSelect,
  onRename,
  onTogglePin,
  onArchive,
  onRequestDelete,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(conversation.title || "");
  const menuRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    setTitleDraft(conversation.title || "");
  }, [conversation.title]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  useEffect(() => {
    if (isRenaming && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isRenaming]);

  const handleSaveRename = async () => {
    const trimmed = titleDraft.trim();
    setIsRenaming(false);
    if (!trimmed || trimmed === conversation.title) {
      setTitleDraft(conversation.title || "");
      return;
    }
    await onRename(conversation.id, trimmed);
  };

  if (isRenaming) {
    return (
      <div className="flex items-center gap-1 rounded-md bg-accent px-2 py-1.5">
        <input
          ref={inputRef}
          type="text"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleSaveRename();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setTitleDraft(conversation.title || "");
              setIsRenaming(false);
            }
          }}
          aria-label="Rename conversation"
          className="min-w-0 flex-1 rounded border border-input bg-background px-1.5 py-0.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
        <button
          type="button"
          onClick={handleSaveRename}
          aria-label="Save title"
          className="rounded p-1 text-foreground hover:bg-background"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setTitleDraft(conversation.title || "");
            setIsRenaming(false);
          }}
          aria-label="Cancel rename"
          className="rounded p-1 text-muted-foreground hover:bg-background"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      className={cn(
        "group relative flex items-center rounded-md transition-colors",
        isActive
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(conversation.id)}
        aria-current={isActive ? "page" : undefined}
        className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {conversation.isPinned ? (
          <Pin className="h-3.5 w-3.5 shrink-0 opacity-75" />
        ) : (
          <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
        )}
        <span className="truncate font-normal">{conversation.title || "New Chat"}</span>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setMenuOpen((prev) => !prev);
        }}
        aria-label={`Actions for ${conversation.title || "New Chat"}`}
        aria-expanded={menuOpen}
        className={cn(
          "mr-1 rounded p-1 text-muted-foreground transition-opacity hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          menuOpen ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
        )}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-1 top-9 z-50 w-40 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setIsRenaming(true);
            }}
            className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs hover:bg-accent"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Rename</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onTogglePin(conversation.id, !conversation.isPinned);
            }}
            className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs hover:bg-accent"
          >
            {conversation.isPinned ? (
              <>
                <PinOff className="h-3.5 w-3.5" />
                <span>Unpin</span>
              </>
            ) : (
              <>
                <Pin className="h-3.5 w-3.5" />
                <span>Pin</span>
              </>
            )}
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onArchive(conversation.id, true);
            }}
            className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs hover:bg-accent"
          >
            <Archive className="h-3.5 w-3.5" />
            <span>Archive</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onRequestDelete(conversation);
            }}
            className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </div>
      )}
    </div>
  );
}
