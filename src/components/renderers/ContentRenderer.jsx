"use client";

import { MarkdownRenderer } from "@/components/renderers/MarkdownRenderer";

/**
 * Extensible block renderer for structured assistant messages.
 * Phase 1 supports `text` blocks; future phases can register `images`,
 * `sources`, `code`, `table`, `chart`, `file`, and `video` renderers here.
 */
export function ContentRenderer({ content }) {
  if (typeof content === "string") {
    return <MarkdownRenderer content={content} />;
  }

  if (!Array.isArray(content) || content.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {content.map((block, index) => {
        if (!block) return null;

        if (block.type === "text") {
          return <MarkdownRenderer key={`text-${index}`} content={block.text} />;
        }

        return null;
      })}
    </div>
  );
}
