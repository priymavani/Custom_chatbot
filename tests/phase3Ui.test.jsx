import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AssistantMessage } from "@/components/chat/AssistantMessage";
import { ChatInput } from "@/components/chat/ChatInput";
import { ContentRenderer } from "@/components/renderers/ContentRenderer";

describe("Phase 3 UI Components: Search Mode, Citations, Sources, and Images", () => {
  it("renders search mode selector in ChatInput and switches active mode cleanly", () => {
    const onSearchModeChange = vi.fn();
    render(
      <ChatInput
        value="Hello"
        onChange={vi.fn()}
        onSend={vi.fn()}
        onStop={vi.fn()}
        searchMode="auto"
        onSearchModeChange={onSearchModeChange}
      />
    );

    const autoBtn = screen.getByRole("button", { name: "Auto" });
    const webBtn = screen.getByRole("button", { name: "Search Web" });
    const imgBtn = screen.getByRole("button", { name: "Search Images" });
    const offBtn = screen.getByRole("button", { name: "No Search" });

    expect(autoBtn.getAttribute("aria-pressed")).toBe("true");
    expect(webBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(webBtn);
    expect(onSearchModeChange).toHaveBeenCalledWith("web");
    fireEvent.click(imgBtn);
    expect(onSearchModeChange).toHaveBeenCalledWith("images");
    fireEvent.click(offBtn);
    expect(onSearchModeChange).toHaveBeenCalledWith("none");
  });

  it("resolves valid inline [S1] citations against stored sources, ignores fake IDs and code blocks, and strips unsafe links", () => {
    const content = [
      {
        type: "images",
        images: [
          {
            id: "image_1",
            title: "Solar Eclipse",
            thumbnailUrl: "https://images.example.com/eclipse-thumb.jpg",
            imageUrl: "https://images.example.com/eclipse-full.jpg",
            sourceUrl: "https://nasa.gov/eclipse",
            sourceName: "NASA",
          },
          {
            id: "image_bad",
            title: "Malicious",
            thumbnailUrl: "javascript:alert(1)",
            imageUrl: "javascript:alert(1)",
            sourceUrl: "javascript:alert(1)",
          },
        ],
      },
      {
        type: "text",
        text: "Next eclipse details [S1]. Missing [S99] and inline code `[S1]`. ![Empty]() ![Unsafe](javascript:alert(1))",
      },
      {
        type: "sources",
        sources: [
          {
            id: "S1",
            title: "NASA Eclipse Portal",
            url: "https://nasa.gov/eclipse",
            domain: "nasa.gov",
            snippet: "Official NASA eclipse guide.",
          },
          {
            id: "S2",
            title: "Unsafe Source",
            url: "javascript:alert(2)",
            domain: "bad.example",
          },
        ],
      },
    ];

    render(<ContentRenderer content={content} />);

    // Valid inline citation link exists for S1 with target=_blank
    const inlineCitation = screen.getByLabelText("Source S1: NASA Eclipse Portal");
    expect(inlineCitation.getAttribute("href")).toBe("https://nasa.gov/eclipse");
    expect(inlineCitation.getAttribute("rel")).toContain("noopener");

    // Nonexistent [S99] stays plain text, not turned into a link
    expect(screen.queryByLabelText(/Source S99/)).toBeNull();
    expect(screen.getByText(/Missing \[S99\]/)).toBeTruthy();

    // Unsafe source and malicious image URLs are excluded, and empty markdown <img> never renders
    expect(screen.queryByText("Unsafe Source")).toBeNull();
    expect(screen.queryByAltText("Malicious")).toBeNull();
    expect(screen.queryByAltText("Empty")).toBeNull();
    expect(screen.queryByAltText("Unsafe")).toBeNull();

    // Sources panel displays verified source
    expect(screen.getByText("Sources (1)")).toBeTruthy();
    expect(screen.getByText("NASA Eclipse Portal")).toBeTruthy();

    // Image gallery opens preview lightbox on click and handles broken images gracefully
    const previewBtn = screen.getByLabelText("Preview image: Solar Eclipse");
    act(() => {
      fireEvent.click(previewBtn);
    });
    expect(screen.getByRole("dialog", { name: "Solar Eclipse" })).toBeTruthy();

    const closeBtn = screen.getByLabelText("Close image preview");
    act(() => {
      fireEvent.click(closeBtn);
    });
    expect(screen.queryByRole("dialog", { name: "Solar Eclipse" })).toBeNull();
  });

  it("renders tool execution status indicator while streaming and supports image-only assistant messages", () => {
    const streamingToolMsg = {
      id: "m_stream",
      role: "assistant",
      status: "streaming",
      content: [{ type: "text", text: "" }],
      metadata: {
        toolStatus: {
          state: "running",
          tool: "web_search",
          label: "Searching the web...",
          query: "Next.js 15",
        },
      },
    };

    const { rerender } = render(
      <AssistantMessage
        message={streamingToolMsg}
        isBusy={true}
        onRegenerate={vi.fn()}
        onStop={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByRole("status").textContent).toContain("Searching the web...");
    expect(screen.getByRole("status").textContent).toContain("Next.js 15");

    const imageOnlyCompletedMsg = {
      id: "m_img_only",
      role: "assistant",
      status: "completed",
      content: [
        {
          type: "images",
          images: [
            {
              id: "image_1",
              title: "Eiffel Tower",
              thumbnailUrl: "https://images.example.com/eiffel.jpg",
              imageUrl: "https://images.example.com/eiffel.jpg",
              sourceUrl: "https://example.com/eiffel",
              sourceName: "Paris Guide",
            },
          ],
        },
      ],
      metadata: {},
    };

    rerender(
      <AssistantMessage
        message={imageOnlyCompletedMsg}
        isBusy={false}
        onRegenerate={vi.fn()}
        onStop={vi.fn()}
        onRetry={vi.fn()}
      />
    );

    expect(screen.getByAltText("Eiffel Tower")).toBeTruthy();
  });
});
