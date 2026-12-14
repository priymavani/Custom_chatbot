"use client";

import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { CodeBlock, extractTextFromNode } from "@/components/renderers/CodeBlock";

const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export function sanitizeUrl(url) {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("#") || (trimmed.startsWith("/") && !trimmed.startsWith("//"))) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    return SAFE_URL_PROTOCOLS.has(parsed.protocol) ? trimmed : "";
  } catch {
    return "";
  }
}

function parseLanguageFromClassName(className) {
  if (!className) return "text";
  const match = String(className).match(/language-([a-zA-Z0-9_+-]+)/);
  return match ? match[1] : "text";
}

const markdownComponents = {
  h1: ({ children }) => (
    <h1 className="mb-3 mt-5 text-xl font-semibold tracking-tight first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2.5 mt-4 text-lg font-semibold tracking-tight first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-2 mt-4 text-base font-semibold first:mt-0">{children}</h3>
  ),
  p: ({ children }) => (
    <p className="mb-3 leading-7 last:mb-0">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="mb-3 list-disc space-y-1.5 pl-6 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-3 list-decimal space-y-1.5 pl-6 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-7">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-border pl-4 italic text-muted-foreground">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-4 border-border" />,
  a: ({ href, children }) => {
    const safeHref = sanitizeUrl(href);
    if (!safeHref) {
      return <span className="text-muted-foreground underline">{children}</span>;
    }
    return (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="font-medium text-foreground underline decoration-muted-foreground/60 underline-offset-4 transition-colors hover:decoration-foreground"
      >
        {children}
      </a>
    );
  },
  table: ({ children }) => (
    <div className="my-3 w-full overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-border bg-muted/60">{children}</thead>
  ),
  th: ({ children }) => (
    <th className="px-3 py-2 font-semibold text-foreground">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-t border-border px-3 py-2 align-top">{children}</td>
  ),
  pre: ({ children }) => {
    const childArray = React.Children.toArray(children);
    const codeChild = childArray[0];

    if (React.isValidElement(codeChild)) {
      const className = codeChild.props?.className || "";
      const language = parseLanguageFromClassName(className);
      const rawCode = extractTextFromNode(codeChild.props?.children);

      return (
        <CodeBlock language={language} rawCode={rawCode} className={className}>
          {codeChild.props?.children}
        </CodeBlock>
      );
    }

    return <CodeBlock>{children}</CodeBlock>;
  },
  code: ({ className, children, ...props }) => (
    <code
      className={
        className
          ? className
          : "rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
      }
      {...props}
    >
      {children}
    </code>
  ),
};

export function MarkdownRenderer({ content }) {
  return (
    <div className="markdown-body text-[15px] text-foreground">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        urlTransform={sanitizeUrl}
        components={markdownComponents}
      >
        {content || ""}
      </ReactMarkdown>
    </div>
  );
}
