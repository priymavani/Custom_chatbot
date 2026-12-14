"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export function createId(prefix = "id") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getMessageText(message) {
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .filter((block) => block && block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n");
  }
  return "";
}

export function createMessage({
  id = createId("msg"),
  conversationId,
  role,
  text = "",
  status = "completed",
  model = null,
}) {
  return {
    id,
    conversationId,
    role,
    content: [
      {
        type: "text",
        text,
      },
    ],
    status,
    createdAt: new Date().toISOString(),
    metadata: {
      model,
      usage: null,
      toolsUsed: [],
    },
  };
}

export function deriveConversationTitle(text) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "New Chat";
  return cleaned.length > 44 ? `${cleaned.slice(0, 44)}...` : cleaned;
}

function createConversationRecord() {
  const now = new Date().toISOString();
  return {
    id: createId("conv"),
    title: "New Chat",
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

const sessionStorageAdapter = createJSONStorage(() =>
  typeof window !== "undefined" ? window.sessionStorage : noopStorage
);

const initialConversation = createConversationRecord();

export const useChatStore = create(
  persist(
    (set, get) => ({
      conversations: [initialConversation],
      activeConversationId: initialConversation.id,
      draftInput: "",
      isStreaming: false,
      isLoading: false,
      streamingMessageId: null,
      error: null,
      sidebarOpen: true,
      theme: "system",
      hydrated: false,

      setHydrated: (hydrated) => set({ hydrated }),

      setDraftInput: (draftInput) => set({ draftInput }),

      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),

      setTheme: (theme) => set({ theme }),

      setError: (error) => set({ error }),

      clearError: () => set({ error: null }),

      setStreamingState: ({ isStreaming, isLoading, streamingMessageId = null }) =>
        set({
          isStreaming: Boolean(isStreaming),
          isLoading: Boolean(isLoading),
          streamingMessageId,
        }),

      createConversation: () => {
        const state = get();
        const active = state.conversations.find((c) => c.id === state.activeConversationId);

        // Reuse an empty active conversation instead of stacking blank chats
        if (active && active.messages.length === 0) {
          set({ error: null, draftInput: "" });
          return active.id;
        }

        const existingEmpty = state.conversations.find((c) => c.messages.length === 0);
        if (existingEmpty) {
          set({
            activeConversationId: existingEmpty.id,
            error: null,
            draftInput: "",
          });
          return existingEmpty.id;
        }

        const nextConv = createConversationRecord();
        set((prev) => ({
          conversations: [nextConv, ...prev.conversations],
          activeConversationId: nextConv.id,
          error: null,
          draftInput: "",
        }));
        return nextConv.id;
      },

      selectConversation: (conversationId) =>
        set((state) => {
          const exists = state.conversations.some((c) => c.id === conversationId);
          if (!exists) return state;
          return {
            activeConversationId: conversationId,
            error: null,
          };
        }),

      deleteConversation: (conversationId) =>
        set((state) => {
          const remaining = state.conversations.filter((c) => c.id !== conversationId);
          if (remaining.length === 0) {
            const fresh = createConversationRecord();
            return {
              conversations: [fresh],
              activeConversationId: fresh.id,
              error: null,
            };
          }
          const nextActiveId =
            state.activeConversationId === conversationId
              ? remaining[0].id
              : state.activeConversationId;
          return {
            conversations: remaining,
            activeConversationId: nextActiveId,
            error: null,
          };
        }),

      clearConversations: () => {
        const fresh = createConversationRecord();
        set({
          conversations: [fresh],
          activeConversationId: fresh.id,
          draftInput: "",
          isStreaming: false,
          isLoading: false,
          streamingMessageId: null,
          error: null,
        });
        return fresh.id;
      },

      addMessage: (conversationId, message) =>
        set((state) => ({
          conversations: state.conversations.map((conv) => {
            if (conv.id !== conversationId) return conv;
            const isFirstUserMessage =
              conv.messages.length === 0 && message.role === "user";
            const nextTitle = isFirstUserMessage
              ? deriveConversationTitle(getMessageText(message))
              : conv.title;
            return {
              ...conv,
              title: nextTitle,
              messages: [...conv.messages, message],
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      appendDeltaToMessage: (conversationId, messageId, deltaText) =>
        set((state) => ({
          conversations: state.conversations.map((conv) => {
            if (conv.id !== conversationId) return conv;
            return {
              ...conv,
              messages: conv.messages.map((msg) => {
                if (msg.id !== messageId) return msg;
                const existingText = getMessageText(msg);
                const otherBlocks = Array.isArray(msg.content)
                  ? msg.content.filter((block) => block.type !== "text")
                  : [];
                return {
                  ...msg,
                  content: [
                    {
                      type: "text",
                      text: existingText + deltaText,
                    },
                    ...otherBlocks,
                  ],
                };
              }),
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      updateMessage: (conversationId, messageId, updater) =>
        set((state) => ({
          conversations: state.conversations.map((conv) => {
            if (conv.id !== conversationId) return conv;
            return {
              ...conv,
              messages: conv.messages.map((msg) =>
                msg.id === messageId ? updater(msg) : msg
              ),
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      replaceUserMessageAndTruncate: (conversationId, messageId, newText) =>
        set((state) => ({
          conversations: state.conversations.map((conv) => {
            if (conv.id !== conversationId) return conv;
            const idx = conv.messages.findIndex((m) => m.id === messageId);
            if (idx === -1) return conv;
            const target = conv.messages[idx];
            const updatedTarget = {
              ...target,
              content: [{ type: "text", text: newText }],
              status: "completed",
            };
            const truncated = [...conv.messages.slice(0, idx), updatedTarget];
            return {
              ...conv,
              title: idx === 0 ? deriveConversationTitle(newText) : conv.title,
              messages: truncated,
              updatedAt: new Date().toISOString(),
            };
          }),
        })),

      removeMessagesFrom: (conversationId, messageId) =>
        set((state) => ({
          conversations: state.conversations.map((conv) => {
            if (conv.id !== conversationId) return conv;
            const idx = conv.messages.findIndex((m) => m.id === messageId);
            if (idx === -1) return conv;
            return {
              ...conv,
              messages: conv.messages.slice(0, idx),
              updatedAt: new Date().toISOString(),
            };
          }),
        })),
    }),
    {
      name: "ai-chatbot-session-v1",
      storage: sessionStorageAdapter,
      partialize: (state) => ({
        conversations: state.conversations,
        activeConversationId: state.activeConversationId,
        theme: state.theme,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        // Clean up any in-flight message status after a browser tab refresh
        const sanitizedConversations = (state.conversations || []).map((conv) => ({
          ...conv,
          messages: (conv.messages || []).map((msg) =>
            msg.status === "streaming" ? { ...msg, status: "stopped" } : msg
          ),
        }));
        if (sanitizedConversations.length === 0) {
          const fresh = createConversationRecord();
          state.conversations = [fresh];
          state.activeConversationId = fresh.id;
        } else {
          state.conversations = sanitizedConversations;
          if (
            !sanitizedConversations.some((c) => c.id === state.activeConversationId)
          ) {
            state.activeConversationId = sanitizedConversations[0].id;
          }
        }
        state.isStreaming = false;
        state.isLoading = false;
        state.streamingMessageId = null;
        state.error = null;
        state.hydrated = true;
      },
    }
  )
);
