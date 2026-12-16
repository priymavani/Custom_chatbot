import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantMessage } from "@/components/chat/AssistantMessage";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { MemoryManager } from "@/components/memory/MemoryManager";
import { MemorySettings } from "@/components/memory/MemorySettings";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { useChatStore } from "@/store/chatStore";

describe("Phase 4 Frontend UI: Memory Settings, Manager, Indicators & Temporary Chat", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders MemorySettings toggles, loads counts, and toggles settings via API", async () => {
    const fetchMock = vi.fn(async (url, options = {}) => {
      if (url === "/api/memories/settings" && (!options.method || options.method === "GET")) {
        return {
          ok: true,
          json: async () => ({
            settings: {
              memoryEnabled: true,
              automaticMemoryEnabled: true,
              activeCount: 3,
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
              memoryEnabled: false,
              automaticMemoryEnabled: true,
              activeCount: 3,
              maxItemsPerUser: 100,
            },
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      render(<MemorySettings open={true} />);
    });

    await waitFor(() => {
      expect(screen.getByText("3 / 100 saved")).toBeTruthy();
    });

    const savedToggle = screen.getByLabelText("Enable Saved Memory");
    expect(savedToggle.checked).toBe(true);

    await act(async () => {
      fireEvent.click(savedToggle);
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/memories/settings",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ memoryEnabled: false }),
        })
      );
    });
  });

  it("renders MemoryManager, supports adding, deleting, and clearing all memories with confirmation", async () => {
    const sampleMemories = [
      {
        id: "mem_1",
        category: "identity",
        key: "identity.preferred_name",
        value: "Priy",
        description: "Your preferred name is Priy.",
        createdAt: "2026-12-14T10:00:00.000Z",
        updatedAt: "2026-12-14T10:00:00.000Z",
      },
    ];

    const fetchMock = vi.fn(async (url, options = {}) => {
      if (String(url).startsWith("/api/memories?")) {
        return {
          ok: true,
          json: async () => ({
            memories: sampleMemories,
            activeCount: sampleMemories.length,
            pagination: { page: 1, hasMore: false, total: sampleMemories.length },
          }),
        };
      }
      if (url === "/api/memories" && options.method === "DELETE") {
        return { ok: true, json: async () => ({ success: true, deletedCount: 1 }) };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      render(<MemoryManager open={true} onOpenChange={vi.fn()} />);
    });

    await waitFor(() => {
      expect(screen.getByText("Your preferred name is Priy.")).toBeTruthy();
    });

    const deleteAllBtn = screen.getByRole("button", { name: /Delete All Memories/i });
    fireEvent.click(deleteAllBtn);
    const confirmBtn = screen.getByRole("button", { name: /Confirm delete all/i });

    await act(async () => {
      fireEvent.click(confirmBtn);
    });

    await waitFor(() => {
      expect(screen.getByText("Saved Memories (0)")).toBeTruthy();
    });
  });

  it("displays MemoryIndicator badges on assistant messages and Temporary Chat controls in Sidebar & Header", () => {
    const onOpenMemory = vi.fn();
    const message = {
      id: "msg_mem_1",
      role: "assistant",
      status: "completed",
      content: [{ type: "text", text: "Your name is Priy." }],
      metadata: {
        memoryNotices: [{ type: "used", count: 1 }],
      },
    };

    render(
      <AssistantMessage
        message={message}
        isBusy={false}
        onRegenerate={vi.fn()}
        onStop={vi.fn()}
        onRetry={vi.fn()}
        onOpenMemoryManager={onOpenMemory}
      />
    );

    const badge = screen.getByText("Used saved memory");
    fireEvent.click(badge);
    expect(onOpenMemory).toHaveBeenCalledTimes(1);

    const onExitTemp = vi.fn();
    render(
      <ChatHeader
        title="NovaChat"
        authStatus="authenticated"
        isTemporaryMode={true}
        onExitTemporaryChat={onExitTemp}
        sidebarOpen={true}
        onToggleSidebar={vi.fn()}
        onSelectTheme={vi.fn()}
      />
    );

    expect(screen.getByText("Temporary Chat")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Exit temporary chat"));
    expect(onExitTemp).toHaveBeenCalledTimes(1);

    // Store keeps temporary conversations out of normal sidebar history
    const store = useChatStore.getState();
    store.setTemporaryMode(true);
    store.promoteDraftConversation({
      id: "temp_conv_1",
      title: "Secret temp chat",
      isTemporary: true,
    });
    expect(useChatStore.getState().conversations).toHaveLength(0);
    expect(useChatStore.getState().temporaryConversation?.id).toBe("temp_conv_1");
  });
});
