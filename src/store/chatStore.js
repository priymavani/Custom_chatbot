"use client";

import { create } from "zustand";

export const DRAFT_CONVERSATION_KEY = "__draft__";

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
  clientKey = id,
  conversationId,
  role,
  text = "",
  attachments = [],
  status = "completed",
  model = null,
}) {
  const blocks = [];
  if (Array.isArray(attachments) && attachments.length > 0) {
    blocks.push({ type: "attachments", attachments });
  }
  blocks.push({ type: "text", text });

  return {
    id,
    clientKey,
    conversationId,
    role,
    content: blocks,
    status,
    createdAt: new Date().toISOString(),
    metadata: {
      provider: null,
      model,
      usage: null,
      toolsUsed: [],
    },
  };
}

function sortConversations(conversations) {
  return [...conversations].sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
      return a.isPinned ? -1 : 1;
    }
    const timeA = new Date(a.lastMessageAt || a.updatedAt || 0).getTime();
    const timeB = new Date(b.lastMessageAt || b.updatedAt || 0).getTime();
    return timeB - timeA;
  });
}

const initialPagination = {
  page: 1,
  limit: 30,
  total: 0,
  totalPages: 1,
  hasMore: false,
};

export function createInitialGuestUsage(maxRequests = 2) {
  return {
    requestsUsed: 0,
    completedResponses: 0,
    maxRequests,
    remainingRequests: maxRequests,
    requiresAuthentication: false,
  };
}

export const useChatStore = create((set) => ({
  authStatus: "loading",
  user: null,
  guestUsage: createInitialGuestUsage(2),
  authModal: {
    isOpen: false,
    mode: "login",
    reason: null,
  },
  conversations: [],
  archivedConversations: [],
  conversationsPagination: initialPagination,
  messagesByConversation: {},
  activeConversationId: null,
  isTemporaryMode: false,
  temporaryConversation: null,
  draftInput: "",
  searchMode: "auto",
  pendingAttachments: [],
  isLoadingConversations: false,
  isLoadingMessages: false,
  isStreaming: false,
  isLoading: false,
  streamingMessageId: null,
  error: null,
  sidebarOpen: true,
  theme: "system",

  initAuthState: ({ user = null, guestMaxRequests = 2 } = {}) =>
    set((state) => ({
      authStatus: user ? "authenticated" : "guest",
      user,
      guestUsage: user
        ? createInitialGuestUsage(guestMaxRequests)
        : {
            ...state.guestUsage,
            maxRequests: guestMaxRequests,
            remainingRequests: Math.max(
              0,
              guestMaxRequests - (state.guestUsage?.requestsUsed || 0)
            ),
          },
      theme: user?.preferences?.theme || state.theme,
    })),

  setUser: (user) =>
    set((state) => ({
      authStatus: user ? "authenticated" : "guest",
      user,
      theme: user?.preferences?.theme || state.theme,
    })),

  setGuestUsage: (usage) =>
    set((state) => {
      const maxRequests = usage?.maxRequests ?? state.guestUsage.maxRequests;
      const requestsUsed = usage?.requestsUsed ?? state.guestUsage.requestsUsed;
      const completedResponses =
        usage?.completedResponses ?? state.guestUsage.completedResponses;
      const remainingRequests =
        usage?.remainingRequests ?? Math.max(0, maxRequests - requestsUsed);
      const requiresAuthentication =
        usage?.requiresAuthentication ?? remainingRequests <= 0;

      return {
        guestUsage: {
          requestsUsed,
          completedResponses,
          maxRequests,
          remainingRequests,
          requiresAuthentication,
        },
      };
    }),

  setGuestConversation: (conversation, messages = []) =>
    set((state) => {
      if (!conversation) {
        const nextMessages = { ...state.messagesByConversation };
        delete nextMessages[DRAFT_CONVERSATION_KEY];
        return {
          conversations: state.authStatus === "guest" ? [] : state.conversations,
          activeConversationId:
            state.authStatus === "guest" ? null : state.activeConversationId,
          messagesByConversation: nextMessages,
        };
      }

      return {
        conversations: [conversation],
        activeConversationId: conversation.id,
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversation.id]: {
            items: messages,
            pagination: {
              page: 1,
              limit: 50,
              total: messages.length,
              totalPages: 1,
              hasMore: false,
            },
          },
        },
      };
    }),

  clearGuestState: () =>
    set((state) => {
      const nextMessages = { ...state.messagesByConversation };
      delete nextMessages[DRAFT_CONVERSATION_KEY];
      for (const conv of state.conversations) {
        if (conv.ownerType === "guest") {
          delete nextMessages[conv.id];
        }
      }
      return {
        conversations: state.conversations.filter((c) => c.ownerType !== "guest"),
        messagesByConversation: nextMessages,
        activeConversationId: null,
        guestUsage: createInitialGuestUsage(state.guestUsage.maxRequests),
      };
    }),

  openAuthModal: (mode = "login", reason = null) =>
    set({
      authModal: {
        isOpen: true,
        mode,
        reason,
      },
    }),

  closeAuthModal: () =>
    set((state) => ({
      authModal: {
        ...state.authModal,
        isOpen: false,
      },
    })),

  setAuthModalMode: (mode) =>
    set((state) => ({
      authModal: {
        ...state.authModal,
        mode,
      },
    })),

  setTheme: (theme) => set({ theme }),

  setDraftInput: (draftInput) => set({ draftInput }),

  setSearchMode: (searchMode) =>
    set({
      searchMode: ["auto", "web", "images", "none"].includes(searchMode)
        ? searchMode
        : "auto",
    }),

  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),

  setError: (error) => set({ error }),

  clearError: () => set({ error: null }),

  setLoadingConversations: (isLoadingConversations) => set({ isLoadingConversations }),

  setLoadingMessages: (isLoadingMessages) => set({ isLoadingMessages }),

  setStreamingState: ({ isStreaming, isLoading, streamingMessageId = null }) =>
    set({
      isStreaming: Boolean(isStreaming),
      isLoading: Boolean(isLoading),
      streamingMessageId,
    }),

  setConversations: (conversations, pagination = initialPagination, { append = false } = {}) =>
    set((state) => {
      const merged = append
        ? [
            ...state.conversations,
            ...conversations.filter(
              (c) => !state.conversations.some((existing) => existing.id === c.id)
            ),
          ]
        : conversations;
      return {
        conversations: sortConversations(merged),
        conversationsPagination: pagination,
      };
    }),

  setArchivedConversations: (archivedConversations) => set({ archivedConversations }),

  upsertConversation: (conversation) =>
    set((state) => {
      if (conversation.isArchived) {
        return {
          conversations: state.conversations.filter((c) => c.id !== conversation.id),
          archivedConversations: sortConversations([
            conversation,
            ...state.archivedConversations.filter((c) => c.id !== conversation.id),
          ]),
          activeConversationId:
            state.activeConversationId === conversation.id
              ? null
              : state.activeConversationId,
        };
      }

      const nextConversations = sortConversations([
        conversation,
        ...state.conversations.filter((c) => c.id !== conversation.id),
      ]);

      return {
        conversations: nextConversations,
        archivedConversations: state.archivedConversations.filter(
          (c) => c.id !== conversation.id
        ),
      };
    }),

  removeConversationFromState: (conversationId) =>
    set((state) => {
      const nextMessages = { ...state.messagesByConversation };
      delete nextMessages[conversationId];
      return {
        conversations: state.conversations.filter((c) => c.id !== conversationId),
        archivedConversations: state.archivedConversations.filter(
          (c) => c.id !== conversationId
        ),
        messagesByConversation: nextMessages,
        activeConversationId:
          state.activeConversationId === conversationId
            ? null
            : state.activeConversationId,
        error: null,
      };
    }),

  setActiveConversationId: (activeConversationId) =>
    set((state) => ({
      activeConversationId,
      isTemporaryMode: false,
      temporaryConversation: null,
      pendingAttachments:
        state.activeConversationId !== activeConversationId ? [] : state.pendingAttachments,
      searchMode:
        state.activeConversationId !== activeConversationId ? "auto" : state.searchMode,
      error: null,
    })),

  setTemporaryMode: (enabled) =>
    set((state) => {
      const nextMessages = { ...state.messagesByConversation };
      delete nextMessages[DRAFT_CONVERSATION_KEY];
      if (state.temporaryConversation?.id) {
        delete nextMessages[state.temporaryConversation.id];
      }
      return {
        isTemporaryMode: Boolean(enabled),
        temporaryConversation: null,
        activeConversationId: null,
        pendingAttachments: [],
        messagesByConversation: nextMessages,
        searchMode: "auto",
        error: null,
      };
    }),

  addPendingAttachment: (item) =>
    set((state) => ({
      pendingAttachments: [...state.pendingAttachments, item],
    })),

  updatePendingAttachment: (localId, updater) =>
    set((state) => ({
      pendingAttachments: state.pendingAttachments.map((item) =>
        item.localId === localId
          ? typeof updater === "function"
            ? updater(item)
            : { ...item, ...updater }
          : item
      ),
    })),

  removePendingAttachment: (localId) =>
    set((state) => ({
      pendingAttachments: state.pendingAttachments.filter((item) => item.localId !== localId),
    })),

  clearPendingAttachments: () => set({ pendingAttachments: [] }),

  setMessagesForConversation: (conversationId, messages, pagination = null) =>
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: {
          items: messages,
          pagination: pagination || {
            page: 1,
            limit: 50,
            total: messages.length,
            totalPages: 1,
            hasMore: false,
          },
        },
      },
    })),

  promoteDraftConversation: (conversation) =>
    set((state) => {
      const draftBucket = state.messagesByConversation[DRAFT_CONVERSATION_KEY];
      const nextMessages = { ...state.messagesByConversation };
      if (draftBucket) {
        nextMessages[conversation.id] = {
          ...draftBucket,
          items: draftBucket.items.map((msg) => ({
            ...msg,
            conversationId: conversation.id,
          })),
        };
        delete nextMessages[DRAFT_CONVERSATION_KEY];
      }

      if (conversation.isTemporary) {
        return {
          temporaryConversation: conversation,
          isTemporaryMode: true,
          messagesByConversation: nextMessages,
          activeConversationId: conversation.id,
        };
      }

      return {
        conversations: sortConversations([
          conversation,
          ...state.conversations.filter((c) => c.id !== conversation.id),
        ]),
        messagesByConversation: nextMessages,
        activeConversationId: conversation.id,
      };
    }),

  addMessage: (conversationKey, message) =>
    set((state) => {
      const existing = state.messagesByConversation[conversationKey] || {
        items: [],
        pagination: null,
      };
      if (existing.items.some((m) => m.id === message.id)) {
        return state;
      }
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...existing,
            items: [...existing.items, message],
          },
        },
      };
    }),

  reconcileMessageIds: (
    conversationId,
    { tempUserId, realUserId, tempAssistantId, realAssistantId }
  ) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationId];
      if (!bucket) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: {
            ...bucket,
            items: bucket.items.map((msg) => {
              if (tempUserId && realUserId && msg.id === tempUserId) {
                return { ...msg, id: realUserId, clientKey: msg.clientKey || tempUserId };
              }
              if (tempAssistantId && realAssistantId && msg.id === tempAssistantId) {
                return {
                  ...msg,
                  id: realAssistantId,
                  clientKey: msg.clientKey || tempAssistantId,
                };
              }
              return msg;
            }),
          },
        },
        streamingMessageId:
          state.streamingMessageId === tempAssistantId && realAssistantId
            ? realAssistantId
            : state.streamingMessageId,
      };
    }),

  appendDeltaToMessage: (conversationKey, messageId, deltaText) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.map((msg) => {
              if (msg.id !== messageId) return msg;
              const existingText = getMessageText(msg);
              const existingBlocks = Array.isArray(msg.content) ? msg.content : [];
              const attachmentBlocks = existingBlocks.filter((b) => b?.type === "attachments");
              const imageBlocks = existingBlocks.filter((b) => b?.type === "images");
              const sourceBlocks = existingBlocks.filter((b) => b?.type === "sources");
              const docSourceBlocks = existingBlocks.filter(
                (b) => b?.type === "document_sources"
              );
              const extraBlocks = existingBlocks.filter(
                (b) =>
                  b &&
                  b.type !== "text" &&
                  b.type !== "images" &&
                  b.type !== "sources" &&
                  b.type !== "attachments" &&
                  b.type !== "document_sources"
              );
              return {
                ...msg,
                content: [
                  ...attachmentBlocks,
                  ...imageBlocks,
                  { type: "text", text: existingText + deltaText },
                  ...sourceBlocks,
                  ...docSourceBlocks,
                  ...extraBlocks,
                ],
              };
            }),
          },
        },
      };
    }),

  setImagesForMessage: (conversationKey, messageId, images) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.map((msg) => {
              if (msg.id !== messageId) return msg;
              const existingBlocks = Array.isArray(msg.content) ? msg.content : [];
              const withoutImages = existingBlocks.filter((b) => b?.type !== "images");
              const nextContent =
                Array.isArray(images) && images.length > 0
                  ? [{ type: "images", images }, ...withoutImages]
                  : withoutImages;
              return {
                ...msg,
                content: nextContent,
              };
            }),
          },
        },
      };
    }),

  setDocumentSourcesForMessage: (conversationKey, messageId, documentSources) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.map((msg) => {
              if (msg.id !== messageId) return msg;
              const existingBlocks = Array.isArray(msg.content) ? msg.content : [];
              const withoutDocs = existingBlocks.filter(
                (b) => b?.type !== "document_sources"
              );
              const nextContent =
                Array.isArray(documentSources) && documentSources.length > 0
                  ? [
                      ...withoutDocs,
                      { type: "document_sources", document_sources: documentSources },
                    ]
                  : withoutDocs;
              return {
                ...msg,
                content: nextContent,
              };
            }),
          },
        },
      };
    }),

  setSourcesForMessage: (conversationKey, messageId, sources) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.map((msg) => {
              if (msg.id !== messageId) return msg;
              const existingBlocks = Array.isArray(msg.content) ? msg.content : [];
              const withoutSources = existingBlocks.filter((b) => b?.type !== "sources");
              const nextContent =
                Array.isArray(sources) && sources.length > 0
                  ? [...withoutSources, { type: "sources", sources }]
                  : withoutSources;
              return {
                ...msg,
                content: nextContent,
              };
            }),
          },
        },
      };
    }),

  setDocumentSourcesForMessage: (conversationKey, messageId, documentSources) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.map((msg) => {
              if (msg.id !== messageId) return msg;
              const existingBlocks = Array.isArray(msg.content) ? msg.content : [];
              const withoutDocs = existingBlocks.filter(
                (b) => b?.type !== "document_sources"
              );
              const nextContent =
                Array.isArray(documentSources) && documentSources.length > 0
                  ? [
                      ...withoutDocs,
                      { type: "document_sources", document_sources: documentSources },
                    ]
                  : withoutDocs;
              return {
                ...msg,
                content: nextContent,
              };
            }),
          },
        },
      };
    }),

  appendMemoryNoticeToMessage: (conversationKey, messageId, notice) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket || !notice?.type) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.map((msg) => {
              if (msg.id !== messageId) return msg;
              const existing = Array.isArray(msg.metadata?.memoryNotices)
                ? msg.metadata.memoryNotices
                : [];
              const alreadyExists = existing.some(
                (item) =>
                  item.type === notice.type &&
                  (item.memoryId || null) === (notice.memoryId || null)
              );
              if (alreadyExists) return msg;

              return {
                ...msg,
                metadata: {
                  ...msg.metadata,
                  memoryNotices: [...existing, notice],
                },
              };
            }),
          },
        },
      };
    }),

  updateMessage: (conversationKey, messageId, updater) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.map((msg) => (msg.id === messageId ? updater(msg) : msg)),
          },
        },
      };
    }),

  replaceUserMessageAndTruncate: (conversationId, messageId, newText) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationId];
      if (!bucket) return state;
      const idx = bucket.items.findIndex((m) => m.id === messageId);
      if (idx === -1) return state;

      const updatedTarget = {
        ...bucket.items[idx],
        content: [{ type: "text", text: newText }],
        status: "completed",
      };

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: {
            ...bucket,
            items: [...bucket.items.slice(0, idx), updatedTarget],
          },
        },
      };
    }),

  removeMessagesFrom: (conversationKey, messageId) =>
    set((state) => {
      const bucket = state.messagesByConversation[conversationKey];
      if (!bucket) return state;
      const idx = bucket.items.findIndex((m) => m.id === messageId);
      if (idx === -1) return state;

      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationKey]: {
            ...bucket,
            items: bucket.items.slice(0, idx),
          },
        },
      };
    }),

  resetAllUserState: ({ guestMaxRequests = 2 } = {}) => {
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem("ai-chatbot-session-v1");
      } catch {
        // Ignore storage errors
      }
    }
    set({
      authStatus: "guest",
      user: null,
      guestUsage: createInitialGuestUsage(guestMaxRequests),
      authModal: { isOpen: false, mode: "login", reason: null },
      conversations: [],
      archivedConversations: [],
      conversationsPagination: initialPagination,
      messagesByConversation: {},
      activeConversationId: null,
      isTemporaryMode: false,
      temporaryConversation: null,
      draftInput: "",
      searchMode: "auto",
      pendingAttachments: [],
      isLoadingConversations: false,
      isLoadingMessages: false,
      isStreaming: false,
      isLoading: false,
      streamingMessageId: null,
      error: null,
      theme: "system",
    });
  },
}));
