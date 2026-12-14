"use client";

export function TypingIndicator() {
  return (
    <div
      className="flex items-center gap-1.5 py-1.5 text-muted-foreground"
      role="status"
      aria-label="Assistant is generating a response"
    >
      <span className="h-2 w-2 animate-pulse rounded-full bg-muted-foreground/70 [animation-delay:-0.3s]" />
      <span className="h-2 w-2 animate-pulse rounded-full bg-muted-foreground/70 [animation-delay:-0.15s]" />
      <span className="h-2 w-2 animate-pulse rounded-full bg-muted-foreground/70" />
    </div>
  );
}
