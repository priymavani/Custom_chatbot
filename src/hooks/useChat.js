"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { readSseStream, SSE_EVENTS } from "@/lib/stream";
import {
  createId,
  createMessage,
  DRAFT_CONVERSATION_KEY,
  getMessageText,
  useChatStore,
} from "@/store/chatStore";

export function useChat(initialUser = null, { guestMaxRequests = 2 } = {}) {
  const router = useRouter();
  const abortControllerRef = useRef(null);
  const initializedRef = useRef(false);

  const authStatus = useChatStore((s) => s.authStatus);
  const user = useChatStore((s) => s.user);
  const guestUsage = useChatStore((s) => s.guestUsage);
  const authModal = useChatStore((s) => s.authModal);
  const conversations = useChatStore((s) => s.conversations);
  const archivedConversations = useChatStore((s) => s.archivedConversations);
  const conversationsPagination = useChatStore((s) => s.conversationsPagination);
  const messagesByConversation = useChatStore((s) => s.messagesByConversation);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const isTemporaryMode = useChatStore((s) => s.isTemporaryMode);
  const temporaryConversation = useChatStore((s) => s.temporaryConversation);
  const draftInput = useChatStore((s) => s.draftInput);
  const searchMode = useChatStore((s) => s.searchMode);
  const pendingAttachments = useChatStore((s) => s.pendingAttachments);
  const isLoadingConversations = useChatStore((s) => s.isLoadingConversations);
  const isLoadingMessages = useChatStore((s) => s.isLoadingMessages);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const isLoading = useChatStore((s) => s.isLoading);
  const streamingMessageId = useChatStore((s) => s.streamingMessageId);
  const error = useChatStore((s) => s.error);

  const initAuthState = useChatStore((s) => s.initAuthState);
  const setUser = useChatStore((s) => s.setUser);
  const setGuestUsage = useChatStore((s) => s.setGuestUsage);
  const setGuestConversation = useChatStore((s) => s.setGuestConversation);
  const clearGuestState = useChatStore((s) => s.clearGuestState);
  const openAuthModal = useChatStore((s) => s.openAuthModal);
  const closeAuthModal = useChatStore((s) => s.closeAuthModal);
  const setAuthModalMode = useChatStore((s) => s.setAuthModalMode);
  const setTheme = useChatStore((s) => s.setTheme);
  const setDraftInput = useChatStore((s) => s.setDraftInput);
  const setSearchMode = useChatStore((s) => s.setSearchMode);
  const setConversations = useChatStore((s) => s.setConversations);
  const setArchivedConversations = useChatStore((s) => s.setArchivedConversations);
  const upsertConversation = useChatStore((s) => s.upsertConversation);
  const removeConversationFromState = useChatStore(
    (s) => s.removeConversationFromState
  );
  const setActiveConversationId = useChatStore((s) => s.setActiveConversationId);
  const setTemporaryMode = useChatStore((s) => s.setTemporaryMode);
  const setMessagesForConversation = useChatStore((s) => s.setMessagesForConversation);
  const promoteDraftConversation = useChatStore((s) => s.promoteDraftConversation);
  const addMessage = useChatStore((s) => s.addMessage);
  const reconcileMessageIds = useChatStore((s) => s.reconcileMessageIds);
  const appendDeltaToMessage = useChatStore((s) => s.appendDeltaToMessage);
  const setImagesForMessage = useChatStore((s) => s.setImagesForMessage);
  const setSourcesForMessage = useChatStore((s) => s.setSourcesForMessage);
  const setDocumentSourcesForMessage = useChatStore(
    (s) => s.setDocumentSourcesForMessage
  );
  const addPendingAttachment = useChatStore((s) => s.addPendingAttachment);
  const updatePendingAttachment = useChatStore((s) => s.updatePendingAttachment);
  const removePendingAttachment = useChatStore((s) => s.removePendingAttachment);
  const clearPendingAttachments = useChatStore((s) => s.clearPendingAttachments);
  const appendMemoryNoticeToMessage = useChatStore((s) => s.appendMemoryNoticeToMessage);
  const updateMessage = useChatStore((s) => s.updateMessage);
  const replaceUserMessageAndTruncate = useChatStore(
    (s) => s.replaceUserMessageAndTruncate
  );
  const removeMessagesFrom = useChatStore((s) => s.removeMessagesFrom);
  const setLoadingConversations = useChatStore((s) => s.setLoadingConversations);
  const setLoadingMessages = useChatStore((s) => s.setLoadingMessages);
  const setStreamingState = useChatStore((s) => s.setStreamingState);
  const setError = useChatStore((s) => s.setError);
  const clearError = useChatStore((s) => s.clearError);
  const resetAllUserState = useChatStore((s) => s.resetAllUserState);

  const activeConversation = activeConversationId
    ? conversations.find((c) => c.id === activeConversationId) ||
      archivedConversations.find((c) => c.id === activeConversationId) ||
      (temporaryConversation?.id === activeConversationId ? temporaryConversation : null)
    : null;

  const currentMessagesKey = activeConversationId || DRAFT_CONVERSATION_KEY;
  const activeMessages = messagesByConversation[currentMessagesKey]?.items || [];

  const handleAuthExpired = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    resetAllUserState({ guestMaxRequests });
    openAuthModal("login", "SESSION_EXPIRED");
  }, [guestMaxRequests, openAuthModal, resetAllUserState]);

  const loadConversations = useCallback(
    async ({ page = 1, append = false, search = "" } = {}) => {
      setLoadingConversations(true);
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "30",
          archived: "false",
          sort: "recent",
        });
        if (search) params.set("search", search);

        const response = await fetch(`/api/conversations?${params.toString()}`);
        if (response.status === 401) {
          handleAuthExpired();
          return null;
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setError({
            code: data?.error?.code || "CONVERSATIONS_LOAD_FAILED",
            message: data?.error?.message || "Unable to load conversations.",
            retryable: true,
          });
          return null;
        }
        setConversations(data.conversations || [], data.pagination, { append });
        return data;
      } catch {
        setError({
          code: "NETWORK_ERROR",
          message: "Unable to load conversations. Check your connection.",
          retryable: true,
        });
        return null;
      } finally {
        setLoadingConversations(false);
      }
    },
    [handleAuthExpired, setConversations, setError, setLoadingConversations]
  );

  const loadGuestState = useCallback(async () => {
    setLoadingConversations(true);
    try {
      const [sessionRes, convRes] = await Promise.all([
        fetch("/api/guest/session"),
        fetch("/api/guest/conversation"),
      ]);

      const sessionData = await sessionRes.json().catch(() => null);
      if (sessionRes.ok && sessionData) {
        setGuestUsage(sessionData);
      }

      const convData = await convRes.json().catch(() => null);
      if (convRes.ok && convData) {
        if (convData.guestUsage) {
          setGuestUsage(convData.guestUsage);
        }
        setGuestConversation(convData.conversation || null, convData.messages || []);
      }
    } catch {
      // Guest workspace remains usable even if initial metadata check fails transiently
    } finally {
      setLoadingConversations(false);
    }
  }, [setGuestConversation, setGuestUsage, setLoadingConversations]);

  const loadMessages = useCallback(
    async (conversationId) => {
      if (!conversationId) return;
      if (useChatStore.getState().authStatus === "guest") {
        await loadGuestState();
        return;
      }

      setLoadingMessages(true);
      try {
        const response = await fetch(
          `/api/conversations/${conversationId}/messages?page=1&limit=100`
        );
        if (response.status === 401) {
          handleAuthExpired();
          return;
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setError({
            code: data?.error?.code || "MESSAGES_LOAD_FAILED",
            message: data?.error?.message || "Unable to load messages.",
            retryable: true,
          });
          return;
        }
        if (data.conversation) {
          upsertConversation(data.conversation);
        }
        setMessagesForConversation(
          conversationId,
          data.messages || [],
          data.pagination
        );
      } catch {
        setError({
          code: "NETWORK_ERROR",
          message: "Unable to load conversation messages.",
          retryable: true,
        });
      } finally {
        setLoadingMessages(false);
      }
    },
    [
      handleAuthExpired,
      loadGuestState,
      setError,
      setLoadingMessages,
      setMessagesForConversation,
      upsertConversation,
    ]
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem("ai-chatbot-session-v1");
      } catch {
        // Ignore storage errors
      }
    }

    if (!initializedRef.current) {
      initializedRef.current = true;
      initAuthState({ user: initialUser, guestMaxRequests });
      if (initialUser) {
        loadConversations({ page: 1 });
      } else {
        loadGuestState();
      }
    }
  }, [
    guestMaxRequests,
    initAuthState,
    initialUser,
    loadConversations,
    loadGuestState,
  ]);

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    const state = useChatStore.getState();
    const convKey = state.activeConversationId || DRAFT_CONVERSATION_KEY;
    const msgId = state.streamingMessageId;

    if (msgId) {
      state.updateMessage(convKey, msgId, (msg) => ({
        ...msg,
        status: "stopped",
      }));
    }

    state.setStreamingState({
      isStreaming: false,
      isLoading: false,
      streamingMessageId: null,
    });
  }, []);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const streamEndpoint = useCallback(
    async ({
      url,
      body,
      initialConvKey,
      tempUserId = null,
      tempAssistantId,
      originalDraftText = null,
    }) => {
      clearError();
      setStreamingState({
        isStreaming: true,
        isLoading: true,
        streamingMessageId: tempAssistantId,
      });

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let activeKey = initialConvKey;
      let activeAssistantId = tempAssistantId;
      let completedNormally = false;
      let receivedStreamError = false;
      let pendingAuthReason = null;

      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          const json = await response.json().catch(() => ({}));
          const errorPayload = json?.error || null;
          const errorCode = errorPayload?.code || "REQUEST_FAILED";

          if (json?.guestUsage) {
            setGuestUsage(json.guestUsage);
          }

          if (
            json?.requiresAuthentication ||
            errorCode === "GUEST_LIMIT_REACHED" ||
            errorCode === "GUEST_CHAT_DISABLED" ||
            errorCode === "GUEST_SESSION_EXPIRED" ||
            errorCode === "SEARCH_NOT_ALLOWED"
          ) {
            if (tempUserId) {
              removeMessagesFrom(activeKey, tempUserId);
            } else {
              removeMessagesFrom(activeKey, activeAssistantId);
            }
            if (originalDraftText !== null) {
              setDraftInput(originalDraftText);
            }
            openAuthModal("login", errorCode);
            return;
          }

          if (response.status === 401) {
            handleAuthExpired();
            return;
          }

          const friendlyError = {
            code: errorCode,
            message:
              errorPayload?.message ||
              `Request failed with status ${response.status}. Please try again.`,
            retryable: errorPayload?.retryable ?? response.status >= 500,
          };

          updateMessage(activeKey, activeAssistantId, (msg) => ({
            ...msg,
            status: "failed",
            metadata: {
              ...msg.metadata,
              error: friendlyError,
            },
          }));
          setError(friendlyError);
          return;
        }

        if (!response.body) {
          throw new Error("Streaming response body is unavailable.");
        }

        await readSseStream(
          response.body,
          ({ event, data }) => {
            if (controller.signal.aborted) return;

            if (event === SSE_EVENTS.CONVERSATION_CREATED && data?.conversation) {
              promoteDraftConversation(data.conversation);
              activeKey = data.conversation.id;
            } else if (event === SSE_EVENTS.MESSAGE_START) {
              const realConvId = data?.conversationId || activeKey;
              const realAssistantId = data?.messageId || activeAssistantId;
              const realUserId = data?.userMessageId || null;

              if (realConvId && realConvId !== DRAFT_CONVERSATION_KEY) {
                reconcileMessageIds(realConvId, {
                  tempUserId,
                  realUserId,
                  tempAssistantId: activeAssistantId,
                  realAssistantId,
                });
                activeKey = realConvId;
                activeAssistantId = realAssistantId;
              }

              updateMessage(activeKey, activeAssistantId, (msg) => ({
                ...msg,
                metadata: {
                  ...msg.metadata,
                  provider: data?.provider || msg.metadata?.provider || null,
                  model: data?.model || msg.metadata?.model || null,
                },
              }));
            } else if (event === SSE_EVENTS.TOOL_START) {
              updateMessage(activeKey, activeAssistantId, (msg) => {
                const existingTools = Array.isArray(msg.metadata?.toolsUsed)
                  ? msg.metadata.toolsUsed
                  : [];
                const nextTools =
                  data?.tool && !existingTools.includes(data.tool)
                    ? [...existingTools, data.tool]
                    : existingTools;
                return {
                  ...msg,
                  metadata: {
                    ...msg.metadata,
                    toolsUsed: nextTools,
                    toolStatus: {
                      state: "running",
                      tool: data?.tool || "web_search",
                      callId: data?.callId || null,
                      label: data?.label || "Searching...",
                      query: data?.query || "",
                    },
                  },
                };
              });
            } else if (event === SSE_EVENTS.TOOL_COMPLETED) {
              updateMessage(activeKey, activeAssistantId, (msg) => ({
                ...msg,
                metadata: {
                  ...msg.metadata,
                  toolStatus:
                    msg.metadata?.toolStatus?.state === "error"
                      ? msg.metadata.toolStatus
                      : null,
                },
              }));
            } else if (event === SSE_EVENTS.TOOL_ERROR) {
              updateMessage(activeKey, activeAssistantId, (msg) => ({
                ...msg,
                metadata: {
                  ...msg.metadata,
                  toolStatus: {
                    state: "error",
                    tool: data?.tool || null,
                    code: data?.code || "TOOL_EXECUTION_FAILED",
                    message:
                      data?.message || "External search failed for this request.",
                  },
                },
              }));
            } else if (event === SSE_EVENTS.IMAGES) {
              setImagesForMessage(
                activeKey,
                activeAssistantId,
                Array.isArray(data?.images) ? data.images : []
              );
            } else if (event === SSE_EVENTS.SOURCES) {
              setSourcesForMessage(
                activeKey,
                activeAssistantId,
                Array.isArray(data?.sources) ? data.sources : []
              );
            } else if (event === SSE_EVENTS.DOCUMENT_SOURCES) {
              setDocumentSourcesForMessage(
                activeKey,
                activeAssistantId,
                Array.isArray(data?.documentSources) ? data.documentSources : []
              );
            } else if (event === SSE_EVENTS.MEMORY_USED) {
              if (data?.count > 0) {
                appendMemoryNoticeToMessage(activeKey, activeAssistantId, {
                  type: "used",
                  count: data.count,
                });
              }
            } else if (event === SSE_EVENTS.MEMORY_SAVED) {
              appendMemoryNoticeToMessage(activeKey, activeAssistantId, {
                type: "saved",
                memoryId: data?.memoryId || null,
                key: data?.key || null,
                description: data?.description || null,
              });
            } else if (event === SSE_EVENTS.MEMORY_UPDATED) {
              appendMemoryNoticeToMessage(activeKey, activeAssistantId, {
                type: "updated",
                memoryId: data?.memoryId || null,
                key: data?.key || null,
                description: data?.description || null,
              });
            } else if (event === SSE_EVENTS.MEMORY_DELETED) {
              appendMemoryNoticeToMessage(activeKey, activeAssistantId, {
                type: "deleted",
                memoryId: data?.memoryId || null,
                key: data?.key || null,
              });
            } else if (event === SSE_EVENTS.CONTEXT_RETRIEVED) {
              if (Array.isArray(data?.provenance) && data.provenance.length > 0) {
                updateMessage(activeKey, activeAssistantId, (msg) => ({
                  ...msg,
                  metadata: {
                    ...msg.metadata,
                    contextProvenance: data.provenance,
                  },
                }));
              }
            } else if (event === SSE_EVENTS.INSPECTOR_COMPLETED) {
              if (data?.trace) {
                updateMessage(activeKey, activeAssistantId, (msg) => ({
                  ...msg,
                  metadata: {
                    ...msg.metadata,
                    executionTrace: data.trace,
                  },
                }));
              }
            } else if (event === SSE_EVENTS.TEXT_DELTA) {
              const delta = typeof data?.text === "string" ? data.text : "";
              if (delta) {
                setStreamingState({
                  isStreaming: true,
                  isLoading: false,
                  streamingMessageId: activeAssistantId,
                });
                appendDeltaToMessage(activeKey, activeAssistantId, delta);
              }
            } else if (event === SSE_EVENTS.USAGE) {
              updateMessage(activeKey, activeAssistantId, (msg) => ({
                ...msg,
                metadata: {
                  ...msg.metadata,
                  usage: data?.usage || null,
                },
              }));
            } else if (event === SSE_EVENTS.GUEST_USAGE) {
              setGuestUsage(data);
            } else if (event === SSE_EVENTS.MESSAGE_COMPLETED) {
              completedNormally = true;
              updateMessage(activeKey, activeAssistantId, (msg) => ({
                ...msg,
                status: "completed",
                metadata: {
                  ...msg.metadata,
                  provider: data?.provider || msg.metadata?.provider || null,
                  model: data?.model || msg.metadata?.model || null,
                  toolStatus:
                    msg.metadata?.toolStatus?.state === "running"
                      ? null
                      : msg.metadata?.toolStatus || null,
                },
              }));
              const existingConv = useChatStore
                .getState()
                .conversations.find((c) => c.id === activeKey);
              if (existingConv) {
                upsertConversation({
                  ...existingConv,
                  lastMessageAt: new Date().toISOString(),
                });
              }
            } else if (event === SSE_EVENTS.AUTH_REQUIRED) {
              pendingAuthReason = data?.reason || "GUEST_LIMIT_REACHED";
            } else if (event === SSE_EVENTS.ERROR) {
              receivedStreamError = true;
              const streamError = {
                code: data?.code || "STREAM_ERROR",
                message:
                  data?.message || "An error occurred while streaming the response.",
                retryable: data?.retryable ?? true,
              };
              updateMessage(activeKey, activeAssistantId, (msg) => ({
                ...msg,
                status: "failed",
                metadata: {
                  ...msg.metadata,
                  error: streamError,
                },
              }));
              setError(streamError);
            } else if (event === SSE_EVENTS.DONE) {
              if (!receivedStreamError && !completedNormally) {
                completedNormally = true;
                updateMessage(activeKey, activeAssistantId, (msg) => ({
                  ...msg,
                  status: "completed",
                }));
              }
            }
          },
          { signal: controller.signal }
        );

        if (
          !controller.signal.aborted &&
          !completedNormally &&
          !receivedStreamError
        ) {
          const interruptedError = {
            code: "STREAM_INTERRUPTED",
            message:
              "The response stream was interrupted before completion. Please retry.",
            retryable: true,
          };
          updateMessage(activeKey, activeAssistantId, (msg) => ({
            ...msg,
            status: "failed",
            metadata: {
              ...msg.metadata,
              error: interruptedError,
            },
          }));
          setError(interruptedError);
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === "AbortError") {
          updateMessage(activeKey, activeAssistantId, (msg) => ({
            ...msg,
            status: "stopped",
          }));
          return;
        }

        const networkError = {
          code: "NETWORK_ERROR",
          message: "Unable to reach the server. Check your connection and try again.",
          retryable: true,
        };
        updateMessage(activeKey, activeAssistantId, (msg) => ({
          ...msg,
          status: "failed",
          metadata: {
            ...msg.metadata,
            error: networkError,
          },
        }));
        setError(networkError);
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setStreamingState({
          isStreaming: false,
          isLoading: false,
          streamingMessageId: null,
        });

        // Open auth modal only AFTER streaming & final message render have finished
        if (pendingAuthReason && !controller.signal.aborted) {
          setTimeout(() => {
            if (useChatStore.getState().authStatus === "guest") {
              openAuthModal("login", pendingAuthReason);
            }
          }, 120);
        }
      }
    },
    [
      appendDeltaToMessage,
      appendMemoryNoticeToMessage,
      clearError,
      handleAuthExpired,
      openAuthModal,
      promoteDraftConversation,
      reconcileMessageIds,
      removeMessagesFrom,
      setDraftInput,
      setError,
      setGuestUsage,
      setImagesForMessage,
      setSourcesForMessage,
      setDocumentSourcesForMessage,
      setStreamingState,
      updateMessage,
      upsertConversation,
    ]
  );

  const sendMessage = useCallback(
    async (rawText) => {
      const state = useChatStore.getState();
      if (state.isStreaming || state.isLoading) {
        return;
      }

      const text = String(rawText ?? state.draftInput).trim();
      if (!text) return;

      if (
        state.authStatus === "guest" &&
        (state.guestUsage.requiresAuthentication ||
          state.guestUsage.remainingRequests <= 0)
      ) {
        // Keep unsent draft intact and prompt login
        openAuthModal("login", "GUEST_LIMIT_REACHED");
        return;
      }

      const convId = state.activeConversationId;
      const convKey = convId || DRAFT_CONVERSATION_KEY;
      const tempUserId = createId("tmp_u");
      const tempAssistantId = createId("tmp_a");
      const requestId = createId("req");

      const currentPending = useChatStore.getState().pendingAttachments || [];
      if (currentPending.some((a) => a.status === "uploading" || a.status === "processing")) {
        setError({
          code: "DOCUMENT_PROCESSING_PENDING",
          message: "Please wait until file processing finishes before sending.",
          retryable: true,
        });
        return;
      }

      const readyAttachments = currentPending.filter(
        (a) => a.status === "ready" && a.attachmentId
      );
      const attachmentIds = readyAttachments.map((a) => a.attachmentId);

      const userMessage = createMessage({
        id: tempUserId,
        clientKey: tempUserId,
        conversationId: convId,
        role: "user",
        text,
        attachments: readyAttachments.map((a) => ({
          id: a.attachmentId,
          originalName: a.name,
          sizeBytes: a.size,
        })),
        status: "completed",
      });

      const assistantPlaceholder = createMessage({
        id: tempAssistantId,
        clientKey: tempAssistantId,
        conversationId: convId,
        role: "assistant",
        text: "",
        status: "streaming",
      });

      addMessage(convKey, userMessage);
      addMessage(convKey, assistantPlaceholder);
      setDraftInput("");
      clearPendingAttachments();

      await streamEndpoint({
        url: "/api/chat",
        body: {
          conversationId: convId,
          message: {
            content: [{ type: "text", text }],
          },
          attachmentIds,
          searchMode: state.searchMode || "auto",
          isTemporary: Boolean(state.isTemporaryMode),
          requestId,
        },
        initialConvKey: convKey,
        tempUserId,
        tempAssistantId,
        originalDraftText: text,
      });
    },
    [addMessage, clearPendingAttachments, openAuthModal, setDraftInput, setError, streamEndpoint]
  );

  const processSingleAttachment = useCallback(
    async (localId, file, existingAttachmentId = null) => {
      const state = useChatStore.getState();
      if (state.authStatus !== "authenticated") {
        openAuthModal("login", "GUEST_ATTACHMENT_RESTRICTED");
        return;
      }

      try {
        let attachmentId = existingAttachmentId;

        if (!attachmentId) {
          updatePendingAttachment(localId, {
            status: "uploading",
            progress: 10,
            errorMessage: null,
          });

          const uploadResult = await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", "/api/attachments");

            xhr.upload.onprogress = (ev) => {
              if (ev.lengthComputable) {
                const pct = Math.min(95, Math.max(10, Math.round((ev.loaded / ev.total) * 100)));
                updatePendingAttachment(localId, { progress: pct });
              }
            };

            xhr.onload = () => {
              let parsed = {};
              try {
                parsed = JSON.parse(xhr.responseText || "{}");
              } catch {
                parsed = {};
              }
              if (xhr.status >= 200 && xhr.status < 300 && parsed?.attachment?.id) {
                resolve(parsed.attachment);
              } else {
                reject(new Error(parsed?.error?.message || `Upload failed (${xhr.status}).`));
              }
            };

            xhr.onerror = () => reject(new Error("Network error while uploading file."));

            const form = new FormData();
            form.append("file", file);
            if (state.activeConversationId) {
              form.append("conversationId", state.activeConversationId);
            }
            if (state.isTemporaryMode) {
              form.append("isTemporary", "true");
            }
            xhr.send(form);
          });

          attachmentId = uploadResult.id;
          updatePendingAttachment(localId, {
            attachmentId,
            name: uploadResult.originalName || file.name,
            status: "processing",
            progress: 100,
          });
        } else {
          updatePendingAttachment(localId, {
            status: "processing",
            progress: 100,
            errorMessage: null,
          });
        }

        const procRes = await fetch(`/api/attachments/${attachmentId}/process`, {
          method: "POST",
        });
        const procData = await procRes.json().catch(() => ({}));
        if (!procRes.ok || !procData?.attachment) {
          throw new Error(procData?.error?.message || "Document processing failed.");
        }

        updatePendingAttachment(localId, {
          attachmentId,
          status: "ready",
          chunkCount: procData.attachment.chunkCount || 0,
          pageCount: procData.attachment.pageCount ?? null,
          isTruncated: Boolean(procData.attachment.isTruncated),
          errorMessage: null,
        });
      } catch (err) {
        updatePendingAttachment(localId, {
          status: "failed",
          errorMessage: err?.message || "Attachment upload failed.",
        });
      }
    },
    [openAuthModal, updatePendingAttachment]
  );

  const addAttachmentFiles = useCallback(
    async (fileList) => {
      const state = useChatStore.getState();
      if (state.authStatus !== "authenticated") {
        openAuthModal("login", "GUEST_ATTACHMENT_RESTRICTED");
        return;
      }

      const files = Array.from(fileList || []).filter(Boolean);
      if (files.length === 0) return;

      const availableSlots = Math.max(0, 3 - state.pendingAttachments.length);
      if (availableSlots === 0) {
        setError({
          code: "ATTACHMENT_LIMIT_EXCEEDED",
          message: "Maximum of 3 attachments per message reached.",
          retryable: false,
        });
        return;
      }

      const selected = files.slice(0, availableSlots);
      for (const file of selected) {
        const localId = createId("att");
        addPendingAttachment({
          localId,
          attachmentId: null,
          file,
          name: file.name,
          size: file.size,
          status: "uploading",
          progress: 5,
          errorMessage: null,
        });
        void processSingleAttachment(localId, file);
      }
    },
    [addPendingAttachment, openAuthModal, processSingleAttachment, setError]
  );

  const retryPendingAttachment = useCallback(
    async (localId) => {
      const item = (useChatStore.getState().pendingAttachments || []).find(
        (a) => a.localId === localId
      );
      if (!item?.file) return;
      await processSingleAttachment(localId, item.file, item.attachmentId || null);
    },
    [processSingleAttachment]
  );

  const removeAttachmentItem = useCallback(
    async (localId) => {
      const item = (useChatStore.getState().pendingAttachments || []).find(
        (a) => a.localId === localId
      );
      removePendingAttachment(localId);
      if (item?.attachmentId) {
        await fetch(`/api/attachments/${item.attachmentId}`, {
          method: "DELETE",
        }).catch(() => {});
      }
    },
    [removePendingAttachment]
  );

  const regenerateResponse = useCallback(
    async (assistantMessageId) => {
      const state = useChatStore.getState();
      if (state.isStreaming || state.isLoading) return;

      if (
        state.authStatus === "guest" &&
        (state.guestUsage.requiresAuthentication ||
          state.guestUsage.remainingRequests <= 0)
      ) {
        openAuthModal("login", "GUEST_LIMIT_REACHED");
        return;
      }

      const convId = state.activeConversationId;
      if (!convId) return;

      const items = state.messagesByConversation[convId]?.items || [];
      const target = items.find((m) => m.id === assistantMessageId);
      if (!target || target.role !== "assistant") return;

      if (String(assistantMessageId).startsWith("tmp_")) {
        const idx = items.findIndex((m) => m.id === assistantMessageId);
        const prevUser = idx > 0 ? items[idx - 1] : null;
        if (!prevUser) return;
        const text = getMessageText(prevUser).trim();
        removeMessagesFrom(convId, prevUser.id);
        await sendMessage(text);
        return;
      }

      removeMessagesFrom(convId, assistantMessageId);
      const tempAssistantId = createId("tmp_a");
      const placeholder = createMessage({
        id: tempAssistantId,
        clientKey: tempAssistantId,
        conversationId: convId,
        role: "assistant",
        text: "",
        status: "streaming",
      });
      addMessage(convId, placeholder);

      await streamEndpoint({
        url: `/api/conversations/${convId}/messages/${assistantMessageId}/regenerate`,
        body: {
          searchMode: state.searchMode || "auto",
          requestId: createId("regen"),
        },
        initialConvKey: convId,
        tempAssistantId,
      });
    },
    [addMessage, openAuthModal, removeMessagesFrom, sendMessage, streamEndpoint]
  );

  const editAndResubmit = useCallback(
    async (userMessageId, newText) => {
      const state = useChatStore.getState();
      if (state.isStreaming || state.isLoading) return;

      if (
        state.authStatus === "guest" &&
        (state.guestUsage.requiresAuthentication ||
          state.guestUsage.remainingRequests <= 0)
      ) {
        openAuthModal("login", "GUEST_LIMIT_REACHED");
        return;
      }

      const trimmed = String(newText || "").trim();
      if (!trimmed) return;

      const convId = state.activeConversationId;
      if (!convId) return;

      replaceUserMessageAndTruncate(convId, userMessageId, trimmed);
      const tempAssistantId = createId("tmp_a");
      const placeholder = createMessage({
        id: tempAssistantId,
        clientKey: tempAssistantId,
        conversationId: convId,
        role: "assistant",
        text: "",
        status: "streaming",
      });
      addMessage(convId, placeholder);

      await streamEndpoint({
        url: `/api/conversations/${convId}/messages/${userMessageId}/edit`,
        body: {
          content: [{ type: "text", text: trimmed }],
          searchMode: state.searchMode || "auto",
          requestId: createId("edit"),
        },
        initialConvKey: convId,
        tempAssistantId,
      });
    },
    [addMessage, openAuthModal, replaceUserMessageAndTruncate, streamEndpoint]
  );

  const retryLastRequest = useCallback(async () => {
    const state = useChatStore.getState();
    if (state.isStreaming || state.isLoading) return;

    const convKey = state.activeConversationId || DRAFT_CONVERSATION_KEY;
    const items = state.messagesByConversation[convKey]?.items || [];
    if (items.length === 0) return;

    const lastMessage = items[items.length - 1];
    if (
      lastMessage.role === "assistant" &&
      (lastMessage.status === "failed" || lastMessage.status === "error")
    ) {
      await regenerateResponse(lastMessage.id);
    }
  }, [regenerateResponse]);

  const switchConversation = useCallback(
    async (conversationId) => {
      if (useChatStore.getState().isStreaming) {
        stopGeneration();
      }
      setActiveConversationId(conversationId);
      if (conversationId) {
        await loadMessages(conversationId);
      }
    },
    [loadMessages, setActiveConversationId, stopGeneration]
  );

  const startNewChat = useCallback(async () => {
    const state = useChatStore.getState();
    if (state.isStreaming) {
      stopGeneration();
    }

    if (state.authStatus === "guest") {
      if (state.guestUsage.requiresAuthentication || state.guestUsage.remainingRequests <= 0) {
        openAuthModal("login", "GUEST_LIMIT_REACHED");
        return;
      }

      try {
        const res = await fetch("/api/guest/conversation", { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (data?.guestUsage) {
          setGuestUsage(data.guestUsage);
        }
      } catch {
        // Ignore transient network errors on guest clear
      }

      setGuestConversation(null, []);
      setDraftInput("");
      clearError();
      return;
    }

    useChatStore.setState((prev) => {
      const next = { ...prev.messagesByConversation };
      delete next[DRAFT_CONVERSATION_KEY];
      if (prev.temporaryConversation?.id) {
        delete next[prev.temporaryConversation.id];
      }
      return {
        messagesByConversation: next,
        activeConversationId: null,
        isTemporaryMode: false,
        temporaryConversation: null,
        searchMode: "auto",
        draftInput: "",
        error: null,
      };
    });
  }, [
    clearError,
    openAuthModal,
    setDraftInput,
    setGuestConversation,
    setGuestUsage,
    stopGeneration,
  ]);

  const startTemporaryChat = useCallback(() => {
    const state = useChatStore.getState();
    if (state.authStatus !== "authenticated") return;
    if (state.isStreaming) {
      stopGeneration();
    }
    setTemporaryMode(true);
    setDraftInput("");
    clearError();
  }, [clearError, setDraftInput, setTemporaryMode, stopGeneration]);

  const exitTemporaryChat = useCallback(() => {
    const state = useChatStore.getState();
    if (state.isStreaming) {
      stopGeneration();
    }
    setTemporaryMode(false);
    setDraftInput("");
    clearError();
  }, [clearError, setDraftInput, setTemporaryMode, stopGeneration]);

  const migrateGuestConversation = useCallback(
    async (authenticatedUser) => {
      try {
        const response = await fetch("/api/guest/migrate", {
          method: "POST",
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          return {
            ok: false,
            error:
              data?.error?.message ||
              "Unable to save your guest conversation. Please retry.",
          };
        }

        setUser(authenticatedUser);
        await loadConversations({ page: 1 });

        if (data.conversation?.id) {
          upsertConversation(data.conversation);
          setActiveConversationId(data.conversation.id);
          await loadMessages(data.conversation.id);
        }

        closeAuthModal();
        router.refresh();
        return { ok: true, conversation: data.conversation };
      } catch {
        return {
          ok: false,
          error: "Network error while saving your guest conversation.",
        };
      }
    },
    [
      closeAuthModal,
      loadConversations,
      loadMessages,
      router,
      setActiveConversationId,
      setUser,
      upsertConversation,
    ]
  );

  const completeAuthWithoutMigration = useCallback(
    async (authenticatedUser) => {
      setUser(authenticatedUser);
      clearGuestState();
      setActiveConversationId(null);
      await loadConversations({ page: 1 });
      closeAuthModal();
      router.refresh();
    },
    [
      clearGuestState,
      closeAuthModal,
      loadConversations,
      router,
      setActiveConversationId,
      setUser,
    ]
  );

  const renameConversation = useCallback(
    async (conversationId, title) => {
      if (useChatStore.getState().authStatus !== "authenticated") return false;
      const trimmed = String(title || "").trim();
      if (!trimmed) return false;
      const response = await fetch(`/api/conversations/${conversationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      if (response.status === 401) {
        handleAuthExpired();
        return false;
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError({
          code: data?.error?.code || "UPDATE_FAILED",
          message: data?.error?.message || "Unable to rename conversation.",
          retryable: false,
        });
        return false;
      }
      upsertConversation(data.conversation);
      return true;
    },
    [handleAuthExpired, setError, upsertConversation]
  );

  const togglePinConversation = useCallback(
    async (conversationId, isPinned) => {
      if (useChatStore.getState().authStatus !== "authenticated") return;
      const response = await fetch(`/api/conversations/${conversationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned }),
      });
      if (response.status === 401) {
        handleAuthExpired();
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.conversation) {
        upsertConversation(data.conversation);
      }
    },
    [handleAuthExpired, upsertConversation]
  );

  const toggleArchiveConversation = useCallback(
    async (conversationId, isArchived) => {
      if (useChatStore.getState().authStatus !== "authenticated") return;
      const response = await fetch(`/api/conversations/${conversationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived }),
      });
      if (response.status === 401) {
        handleAuthExpired();
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.conversation) {
        upsertConversation(data.conversation);
      }
    },
    [handleAuthExpired, upsertConversation]
  );

  const deleteConversation = useCallback(
    async (conversationId) => {
      if (useChatStore.getState().authStatus === "guest") {
        await startNewChat();
        return true;
      }
      if (
        useChatStore.getState().isStreaming &&
        useChatStore.getState().activeConversationId === conversationId
      ) {
        stopGeneration();
      }
      const response = await fetch(`/api/conversations/${conversationId}`, {
        method: "DELETE",
      });
      if (response.status === 401) {
        handleAuthExpired();
        return false;
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError({
          code: data?.error?.code || "DELETE_FAILED",
          message: data?.error?.message || "Unable to delete conversation.",
          retryable: false,
        });
        return false;
      }
      removeConversationFromState(conversationId);
      return true;
    },
    [handleAuthExpired, removeConversationFromState, setError, startNewChat, stopGeneration]
  );

  const loadArchivedConversations = useCallback(async () => {
    if (useChatStore.getState().authStatus !== "authenticated") return [];
    const response = await fetch("/api/conversations?archived=true&limit=50");
    if (response.status === 401) {
      handleAuthExpired();
      return [];
    }
    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      setArchivedConversations(data.conversations || []);
      return data.conversations || [];
    }
    return [];
  }, [handleAuthExpired, setArchivedConversations]);

  const searchConversations = useCallback(
    async (query, page = 1) => {
      if (useChatStore.getState().authStatus !== "authenticated") {
        return { conversations: [], pagination: null };
      }
      const params = new URLSearchParams({
        search: query,
        page: String(page),
        limit: "20",
        archived: "false",
      });
      const response = await fetch(`/api/conversations?${params.toString()}`);
      if (response.status === 401) {
        handleAuthExpired();
        return { conversations: [], pagination: null };
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return { conversations: [], pagination: null };
      }
      return data;
    },
    [handleAuthExpired]
  );

  const updateProfile = useCallback(
    async (payload) => {
      if (useChatStore.getState().authStatus !== "authenticated") {
        return { ok: false, error: "Authentication required." };
      }
      const response = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.status === 401) {
        handleAuthExpired();
        return { ok: false, error: "Session expired." };
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          ok: false,
          error: data?.error?.message || "Unable to update profile.",
        };
      }
      setUser(data.user);
      return { ok: true, user: data.user };
    },
    [handleAuthExpired, setUser]
  );

  const updateSettings = useCallback(
    async (payload) => {
      if (payload.theme) {
        setTheme(payload.theme);
      }
      if (useChatStore.getState().authStatus !== "authenticated") {
        return { ok: true, settings: payload };
      }
      const response = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.status === 401) {
        handleAuthExpired();
        return { ok: false, error: "Session expired." };
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          ok: false,
          error: data?.error?.message || "Unable to update settings.",
        };
      }
      const currentUser = useChatStore.getState().user;
      if (currentUser) {
        setUser({ ...currentUser, preferences: data.settings });
      }
      return { ok: true, settings: data.settings };
    },
    [handleAuthExpired, setTheme, setUser]
  );

  const submitFeedback = useCallback(
    async (messageId, rating) => {
      const state = useChatStore.getState();
      if (state.authStatus !== "authenticated" || !messageId) return;
      const convKey = state.activeConversationId || DRAFT_CONVERSATION_KEY;

      updateMessage(convKey, messageId, (msg) => ({
        ...msg,
        feedback: rating ? { rating, reason: "" } : null,
      }));

      try {
        if (!rating) {
          await fetch(`/api/messages/${messageId}/feedback`, { method: "DELETE" });
        } else {
          await fetch(`/api/messages/${messageId}/feedback`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rating }),
          });
        }
      } catch {
        // Silent fallback; next fetch restores authoritative server feedback
      }
    },
    [updateMessage]
  );

  const logout = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Proceed with local cleanup
    }
    resetAllUserState({ guestMaxRequests });
    await loadGuestState();
    router.refresh();
  }, [guestMaxRequests, loadGuestState, resetAllUserState, router]);

  return {
    authStatus,
    user,
    guestUsage,
    authModal,
    conversations,
    archivedConversations,
    conversationsPagination,
    activeConversation,
    activeConversationId,
    isTemporaryMode,
    temporaryConversation,
    activeMessages,
    draftInput,
    searchMode,
    pendingAttachments,
    addAttachmentFiles,
    retryPendingAttachment,
    removeAttachmentItem,
    isLoadingConversations,
    isLoadingMessages,
    isStreaming,
    isLoading,
    streamingMessageId,
    error,
    openAuthModal,
    closeAuthModal,
    setAuthModalMode,
    setDraftInput,
    setSearchMode,
    sendMessage,
    stopGeneration,
    regenerateResponse,
    editAndResubmit,
    retryLastRequest,
    clearError,
    switchConversation,
    startNewChat,
    startTemporaryChat,
    exitTemporaryChat,
    loadConversations,
    migrateGuestConversation,
    completeAuthWithoutMigration,
    renameConversation,
    togglePinConversation,
    toggleArchiveConversation,
    deleteConversation,
    loadArchivedConversations,
    searchConversations,
    updateProfile,
    updateSettings,
    submitFeedback,
    logout,
  };
}
