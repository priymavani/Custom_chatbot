"use client";

import { useEffect, useState } from "react";
import { ArchiveRestore, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function ArchivedChatsDialog({
  open,
  onOpenChange,
  archivedConversations,
  onLoadArchived,
  onRestore,
  onDelete,
  onSelectConversation,
}) {
  const [loading, setLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      return;
    }
    setLoading(true);
    Promise.resolve(onLoadArchived()).finally(() => setLoading(false));
  }, [open, onLoadArchived]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Archived Chats</DialogTitle>
          <DialogDescription>
            Restore archived conversations to your sidebar or delete them permanently.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-80 space-y-1.5 overflow-y-auto pt-1">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading archived chats...
            </div>
          ) : archivedConversations.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No archived conversations.
            </div>
          ) : (
            archivedConversations.map((conv) => (
              <div
                key={conv.id}
                className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectConversation(conv.id);
                    onOpenChange(false);
                  }}
                  className="min-w-0 flex-1 text-left text-sm font-medium text-foreground hover:underline"
                >
                  <span className="block truncate">{conv.title}</span>
                </button>

                {confirmDeleteId === conv.id ? (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={async () => {
                        await onDelete(conv.id);
                        setConfirmDeleteId(null);
                      }}
                    >
                      Confirm
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onRestore(conv.id, false)}
                      title="Restore conversation"
                      aria-label={`Restore ${conv.title}`}
                    >
                      <ArchiveRestore className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirmDeleteId(conv.id)}
                      title="Delete permanently"
                      aria-label={`Delete ${conv.title}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
