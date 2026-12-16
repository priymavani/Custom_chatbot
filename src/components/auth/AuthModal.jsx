"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Loader2, RotateCcw } from "lucide-react";
import { LoginForm } from "@/components/auth/LoginForm";
import { SignupForm } from "@/components/auth/SignupForm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function AuthModal({
  open,
  mode = "login",
  reason = null,
  hasGuestConversation = false,
  onOpenChange,
  onSwitchMode,
  onMigrateGuestConversation,
  onCompleteAuthWithoutMigration,
}) {
  const [saveConversation, setSaveConversation] = useState(true);
  const [authenticatedUser, setAuthenticatedUser] = useState(null);
  const [migrationError, setMigrationError] = useState(null);
  const [isMigrating, setIsMigrating] = useState(false);

  useEffect(() => {
    if (open) {
      setSaveConversation(true);
      setAuthenticatedUser(null);
      setMigrationError(null);
      setIsMigrating(false);
    }
  }, [open]);

  const runPostAuth = async (userObj) => {
    setMigrationError(null);

    if (saveConversation && hasGuestConversation && onMigrateGuestConversation) {
      setIsMigrating(true);
      try {
        const res = await onMigrateGuestConversation(userObj);
        if (!res?.ok) {
          setAuthenticatedUser(userObj);
          setMigrationError(
            res?.error || "Signed in, but could not save your guest conversation."
          );
          return;
        }
      } finally {
        setIsMigrating(false);
      }
      return;
    }

    if (onCompleteAuthWithoutMigration) {
      await onCompleteAuthWithoutMigration(userObj);
    }
  };

  const handleRetryMigration = async () => {
    if (!authenticatedUser || !onMigrateGuestConversation) return;
    setMigrationError(null);
    setIsMigrating(true);
    try {
      const res = await onMigrateGuestConversation(authenticatedUser);
      if (!res?.ok) {
        setMigrationError(res?.error || "Unable to save your guest conversation.");
      }
    } finally {
      setIsMigrating(false);
    }
  };

  const handleContinueWithoutSaving = async () => {
    if (!authenticatedUser || !onCompleteAuthWithoutMigration) return;
    await onCompleteAuthWithoutMigration(authenticatedUser);
  };

  const saveOptionContent = hasGuestConversation ? (
    <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-3">
      <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground">
        <input
          type="checkbox"
          checked={saveConversation}
          onChange={(e) => setSaveConversation(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
        />
        <span className="font-medium leading-snug">
          Save this conversation to my account
        </span>
      </label>
      {!saveConversation && (
        <p className="pl-6 text-xs text-muted-foreground">
          Your temporary guest conversation will not be added to your account, and
          you will start with a clean chat session.
        </p>
      )}
    </div>
  ) : null;

  const loginSubtitle =
    reason === "GUEST_LIMIT_REACHED"
      ? "Log in to NovaChat to continue your conversation."
      : reason === "SEARCH_NOT_ALLOWED"
        ? "Log in to NovaChat to use live web search and image search."
        : "Sign in to NovaChat to save and access your conversations.";

  const signupSubtitle =
    reason === "GUEST_LIMIT_REACHED"
      ? "Create a free NovaChat account to keep chatting."
      : reason === "SEARCH_NOT_ALLOWED"
        ? "Create a free NovaChat account to unlock live web search and image search."
        : "Save and access your NovaChat conversations across devices.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-6">
        <DialogHeader className="sr-only">
          <DialogTitle>
            {mode === "signup" ? "Sign up dialog" : "Log in dialog"}
          </DialogTitle>
          <DialogDescription>
            Authenticate to continue using NovaChat.
          </DialogDescription>
        </DialogHeader>

        {migrationError ? (
          <div className="space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{migrationError}</span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleContinueWithoutSaving}
                disabled={isMigrating}
              >
                Continue without saving
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleRetryMigration}
                disabled={isMigrating}
              >
                {isMigrating ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retry Save Conversation</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : mode === "signup" ? (
          <SignupForm
            embedded
            subtitle={signupSubtitle}
            onSuccess={runPostAuth}
            onSwitchToLogin={() => onSwitchMode?.("login")}
            extraContent={saveOptionContent}
            disabled={isMigrating}
          />
        ) : (
          <LoginForm
            embedded
            subtitle={loginSubtitle}
            onSuccess={runPostAuth}
            onSwitchToSignup={() => onSwitchMode?.("signup")}
            extraContent={saveOptionContent}
            disabled={isMigrating}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
