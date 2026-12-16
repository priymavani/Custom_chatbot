import Link from "next/link";
import { notFound } from "next/navigation";
import { ContentRenderer } from "@/components/renderers/ContentRenderer";
import { getPublicSharedSnapshot } from "@/services/share/share.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SharedConversationPage({ params }) {
  const { token } = await params;

  let snapshot;
  try {
    snapshot = await getPublicSharedSnapshot(token);
  } catch {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-10 text-foreground sm:px-6">
      <header className="mb-8 border-b border-border pb-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Shared NovaChat Snapshot
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{snapshot.title}</h1>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Open NovaChat
          </Link>
        </div>
        {snapshot.createdAt && (
          <p className="mt-2 text-xs text-muted-foreground">
            Snapshot created {new Date(snapshot.createdAt).toLocaleString()} · Read-only view
          </p>
        )}
      </header>

      <div className="space-y-6">
        {snapshot.messages.map((msg, idx) => (
          <section
            key={idx}
            className={
              msg.role === "user"
                ? "ml-auto max-w-[85%] rounded-2xl bg-secondary px-4 py-2.5 text-[15px] text-secondary-foreground"
                : "space-y-2"
            }
          >
            {msg.role === "assistant" && (
              <p className="text-xs font-medium text-muted-foreground">NovaChat</p>
            )}
            <ContentRenderer content={msg.content} />
          </section>
        ))}
      </div>
    </main>
  );
}
