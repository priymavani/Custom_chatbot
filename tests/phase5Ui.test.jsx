import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantMessage } from "@/components/chat/AssistantMessage";
import { AIInspector } from "@/components/inspector/AIInspector";
import { MemorySettings } from "@/components/memory/MemorySettings";

describe("Phase 5 UI: Reference Past Chats, Context Provenance & AI Inspector", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Reference Past Chats toggle & Clear History Indexes action in MemorySettings", async () => {
    const fetchMock = vi.fn(async (url, options = {}) => {
      if (url === "/api/memories/settings" && (!options.method || options.method === "GET")) {
        return {
          ok: true,
          json: async () => ({
            settings: {
              memoryEnabled: true,
              automaticMemoryEnabled: true,
              crossChatHistoryEnabled: false,
              activeCount: 2,
              maxItemsPerUser: 100,
            },
          }),
        };
      }
      if (url === "/api/memories/settings" && options.method === "PATCH") {
        return {
          ok: true,
          json: async () => ({
            settings: {
              memoryEnabled: true,
              automaticMemoryEnabled: true,
              crossChatHistoryEnabled: true,
              activeCount: 2,
              maxItemsPerUser: 100,
            },
          }),
        };
      }
      if (url === "/api/context/indexes" && options.method === "DELETE") {
        return {
          ok: true,
          json: async () => ({ success: true, deletedChunks: 4 }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      render(<MemorySettings open={true} />);
    });

    const pastChatToggle = await screen.findByLabelText("Enable Reference Past Chats");
    expect(pastChatToggle.checked).toBe(false);

    await act(async () => {
      fireEvent.click(pastChatToggle);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/memories/settings",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ crossChatHistoryEnabled: true }),
      })
    );

    const clearIdxBtn = screen.getByRole("button", { name: "Clear History Indexes" });
    await act(async () => {
      fireEvent.click(clearIdxBtn);
    });
    await waitFor(() => {
      expect(screen.getByText("Cleared 4 indexed history chunk(s).")).toBeTruthy();
    });
  });

  it("renders ContextProvenanceBadge and Inspect button on AssistantMessage and opens AIInspector cleanly", async () => {
    const onSelectConv = vi.fn();
    const onInspect = vi.fn();
    const sampleTrace = {
      requestId: "req_insp_ui_1",
      status: "completed",
      timings: {
        totalMs: 420,
        contextBuildMs: 18,
        memoryRetrievalMs: 6,
        historicalRetrievalMs: 9,
        firstTokenMs: 95,
        generationMs: 390,
      },
      tokens: {
        estimatedInputTokens: 650,
        actualInputTokens: 642,
        actualOutputTokens: 88,
        actualTotalTokens: 730,
        auxiliaryTokens: 0,
      },
      contextBreakdown: {
        systemTokens: 320,
        memoryTokens: 80,
        summaryTokens: 110,
        recentHistoryTokens: 132,
        retrievedHistoryTokens: 70,
        toolTokens: 0,
      },
      retrieval: {
        memoryCount: 2,
        historicalChunkCount: 1,
        summaryUsed: true,
        mode: "hybrid",
        cacheHits: 1,
      },
      tools: [{ name: "web_search", durationMs: 40, status: "completed", cacheHit: true }],
      provenance: [{ type: "historical_conversation", label: "StockMaster Architecture" }],
    };

    const msg = {
      id: "m_prov",
      role: "assistant",
      status: "completed",
      content: [{ type: "text", text: "StockMaster uses MongoDB." }],
      metadata: {
        contextProvenance: [
          {
            type: "historical_conversation",
            label: "StockMaster Architecture",
            conversationId: "conv_stockmaster",
            count: 1,
          },
        ],
        executionTrace: sampleTrace,
      },
    };

    render(
      <AssistantMessage
        message={msg}
        isBusy={false}
        onRegenerate={vi.fn()}
        onStop={vi.fn()}
        onRetry={vi.fn()}
        onSelectConversation={onSelectConv}
        onInspectTrace={onInspect}
      />
    );

    const provPill = screen.getByText("From your conversation: StockMaster Architecture");
    fireEvent.click(provPill);
    expect(onSelectConv).toHaveBeenCalledWith("conv_stockmaster");

    const inspectBtn = screen.getByLabelText("Inspect execution trace");
    fireEvent.click(inspectBtn);
    expect(onInspect).toHaveBeenCalledWith(sampleTrace);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ traces: [sampleTrace] }),
      }))
    );

    await act(async () => {
      render(
        <AIInspector open={true} onOpenChange={vi.fn()} initialTrace={sampleTrace} />
      );
    });

    await waitFor(() => {
      expect(screen.getByText("AI Execution Inspector")).toBeTruthy();
      expect(screen.getByText("730")).toBeTruthy();
      expect(screen.getByText("web_search")).toBeTruthy();
      expect(screen.getByText("cache hit")).toBeTruthy();
    });
  });
});
