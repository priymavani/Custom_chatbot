"use client";

import { useState } from "react";
import { Check, Copy, Download, Link2, Loader2, Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function ExportShareDialog({
  open,
  onOpenChange,
  conversationId,
  conversationTitle = "Conversation",
  isTemporary = false,
  sharingEnabled = false,
}) {
  const [confirmTemp, setConfirmTemp] = useState(false);
  const [shareUrl, setShareUrl] = useState(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState(null);
  const [copiedShare, setCopiedShare] = useState(false);

  if (!conversationId) return null;

  const triggerDownload = (format) => {
    if (isTemporary && !confirmTemp) return;
    const params = new URLSearchParams({ format });
    if (isTemporary && confirmTemp) {
      params.set("confirmTemporary", "true");
    }
    window.open(
      `/api/conversations/${conversationId}/export?${params.toString()}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handlePrint = () => {
    if (isTemporary && !confirmTemp) return;
    onOpenChange(false);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handleCreateShare = async () => {
    setShareBusy(true);
    setShareError(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.share?.shareUrl) {
        setShareError(json?.error?.message || "Unable to create share snapshot.");
      } else {
        setShareUrl(json.share.shareUrl);
      }
    } catch {
      setShareError("Network error while creating share link.");
    } finally {
      setShareBusy(false);
    }
  };

  const handleRevokeShares = async () => {
    setShareBusy(true);
    setShareError(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/share`, {
        method: "DELETE",
      });
      if (res.ok) {
        setShareUrl(null);
      }
    } finally {
      setShareBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Export Conversation</DialogTitle>
          <DialogDescription>
            Download a sanitized copy of &ldquo;{conversationTitle}&rdquo;. Credentials, system
            prompts, and original binary files are excluded.
          </DialogDescription>
        </DialogHeader>

        {isTemporary && (
          <label className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground">
            <input
              type="checkbox"
              checked={confirmTemp}
              onChange={(e) => setConfirmTemp(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I confirm that I want to export this Temporary Chat outside its private
              ephemeral session.
            </span>
          </label>
        )}

        <div className="grid grid-cols-2 gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={isTemporary && !confirmTemp}
            onClick={() => triggerDownload("md")}
            className="justify-start gap-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Markdown (.md)
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isTemporary && !confirmTemp}
            onClick={() => triggerDownload("txt")}
            className="justify-start gap-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Plain Text (.txt)
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isTemporary && !confirmTemp}
            onClick={() => triggerDownload("json")}
            className="justify-start gap-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            JSON (.json)
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isTemporary && !confirmTemp}
            onClick={handlePrint}
            className="justify-start gap-2 text-xs"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </Button>
        </div>

        {sharingEnabled && !isTemporary && (
          <div className="mt-4 space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Public Snapshot Link
              </span>
              {shareUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleRevokeShares}
                  disabled={shareBusy}
                  className="h-7 gap-1 text-xs text-destructive"
                >
                  <Trash2 className="h-3 w-3" />
                  Revoke links
                </Button>
              )}
            </div>

            {shareUrl ? (
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={shareUrl}
                  className="flex-1 rounded border border-input bg-muted/40 px-2.5 py-1.5 text-xs font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(shareUrl);
                    setCopiedShare(true);
                    setTimeout(() => setCopiedShare(false), 1500);
                  }}
                >
                  {copiedShare ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={shareBusy}
                onClick={handleCreateShare}
                className="w-full gap-1.5 text-xs"
              >
                {shareBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                Create read-only snapshot (excludes memories &amp; private files)
              </Button>
            )}

            {shareError && <p className="text-xs text-destructive">{shareError}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
