"use client";

import { FileText } from "lucide-react";
import { DocumentSourcesPanel } from "@/components/renderers/DocumentSourcesPanel";
import { ImageGallery } from "@/components/renderers/ImageGallery";
import { MarkdownRenderer } from "@/components/renderers/MarkdownRenderer";
import { SourcesPanel } from "@/components/renderers/SourcesPanel";

/**
 * Extensible block renderer for structured assistant & user messages.
 * Supports `text`, `images`, `sources`, `attachments`, and `document_sources`.
 */
export function ContentRenderer({ content }) {
  if (typeof content === "string") {
    return <MarkdownRenderer content={content} />;
  }

  if (!Array.isArray(content) || content.length === 0) {
    return null;
  }

  const allSources = content
    .filter((block) => block?.type === "sources" && Array.isArray(block.sources))
    .flatMap((block) => block.sources);

  const allDocumentSources = content
    .filter(
      (block) =>
        block?.type === "document_sources" && Array.isArray(block.document_sources)
    )
    .flatMap((block) => block.document_sources);

  return (
    <div className="space-y-3">
      {content.map((block, index) => {
        if (!block) return null;

        if (block.type === "attachments" && Array.isArray(block.attachments)) {
          return (
            <div key={`attachments-${index}`} className="flex flex-wrap gap-1.5">
              {block.attachments.map((att, attIdx) => (
                <span
                  key={att.id || attIdx}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs text-foreground"
                >
                  <FileText className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="max-w-[200px] truncate font-medium">
                    {att.originalName || "Attachment"}
                  </span>
                </span>
              ))}
            </div>
          );
        }

        if (block.type === "images") {
          return <ImageGallery key={`images-${index}`} images={block.images} />;
        }

        if (block.type === "text") {
          return (
            <MarkdownRenderer
              key={`text-${index}`}
              content={block.text}
              sources={allSources}
              documentSources={allDocumentSources}
            />
          );
        }

        if (block.type === "sources") {
          return <SourcesPanel key={`sources-${index}`} sources={block.sources} />;
        }

        if (block.type === "document_sources") {
          return (
            <DocumentSourcesPanel
              key={`doc-sources-${index}`}
              documentSources={block.document_sources}
            />
          );
        }

        return null;
      })}
    </div>
  );
}
