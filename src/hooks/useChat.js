"use client";

import { useCallback, useEffect, useRef } from "react";
import { readSseStream, SSE_EVENTS } from "@/lib/stream";
import {
  createId,
  createMessage,
  getMessageText,
  useChatStore,
} from "@/store/chatStore";

export function useChat() {
  const abortControllerRef = useRef(null);

  const conversations = useChatStore((s) => s.conversations);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const draftInput = useChatStore((s) => s.draftInput);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const isLoading = useChatStore((s) => s.isLoading);
  const streamingMessageId = useChatStore((s) => s.streamingMessageId);
  const error = useChatStore((s) => s.error);

  const setDraftInput = useChatStore((s) => s.setDraftInput);
  const createConversation = useChatStore((s) => s.createConversation);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const clearConversations = useChatStore((s) => s.clearConversations);
  const addMessage = useChatStore((s) => s.addMessage);
  const appendDeltaToMessage = useChatStore((s) => s.appendDeltaToMessage);
  const updateMessage = useChatStore((s) => s.updateMessage);
  const replaceUserMessageAndTruncate = useChatStore(
    (s) => s.replaceUserMessageAndTruncate
  );
  const removeMessagesFrom = useChatStore((s) => s.removeMessagesFrom);
  const setStreamingState = useChatStore((s) => s.setStreamingState);
  const setError = useChatStore((s) => s.setError);
  const clearError = useChatStore((s) => s.clearError);

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) || conversations[0] || null;

  const stopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    const state = useChatStore.getState();
    const convId = state.activeConversationId;
    const msgId = state.streamingMessageId;

    if (convId && msgId) {
      state.updateMessage(convId, msgId, (msg) => ({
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

  const streamAssistantTurn = useCallback(
    async (conversationId, historyMessages) => {
      const assistantMessageId = createId("msg");
      const assistantPlaceholder = createMessage({
        id: assistantMessageId,
        conversationId,
        role: "assistant",
        text: "",
        status: "streaming",
      });

      addMessage(conversationId, assistantPlaceholder);
      clearError();
      setStreamingState({
        isStreaming: true,
        isLoading: true,
        streamingMessageId: assistantMessageId,
      });

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let completedNormally = false;
      let receivedStreamError = false;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          signal: controller.signal,
          body: JSON.stringify({
            conversationId,
            messages: historyMessages.map((msg) => ({
              id: msg.id,
              role: msg.role,
              content: msg.content,
            })),
          }),
        });

        if (!response.ok) {
          let errorPayload = null;
          try {
            const json = await response.json();
            errorPayload = json?.error || null;
          } catch {
            // Non-JSON error response
          }

          const friendlyError = {
            code: errorPayload?.code || "REQUEST_FAILED",
            message:
              errorPayload?.message ||
              `Request failed with status ${response.status}. Please try again.`,
            retryable: errorPayload?.retryable ?? response.status >= 500,
          };

          updateMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            status: "error",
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

            if (event === SSE_EVENTS.MESSAGE_START) {
              updateMessage(conversationId, assistantMessageId, (msg) => ({
                ...msg,
                metadata: {
                  ...msg.metadata,
                  model: data?.model || msg.metadata?.model || null,
                  serverMessageId: data?.messageId || null,
                },
              }));
            } else if (event === SSE_EVENTS.TEXT_DELTA) {
              const delta = typeof data?.text === "string" ? data.text : "";
              if (delta) {
                setStreamingState({
                  isStreaming: true,
                  isLoading: false,
                  streamingMessageId: assistantMessageId,
                });
                appendDeltaToMessage(conversationId, assistantMessageId, delta);
              }
            } else if (event === SSE_EVENTS.USAGE) {
              updateMessage(conversationId, assistantMessageId, (msg) => ({
                ...msg,
                metadata: {
                  ...msg.metadata,
                  usage: data?.usage || null,
                },
              }));
            } else if (event === SSE_EVENTS.MESSAGE_COMPLETED) {
              completedNormally = true;
              updateMessage(conversationId, assistantMessageId, (msg) => ({
                ...msg,
                status: "completed",
                metadata: {
                  ...msg.metadata,
                  model: data?.model || msg.metadata?.model || null,
                },
              }));
            } else if (event === SSE_EVENTS.ERROR) {
              receivedStreamError = true;
              const streamError = {
                code: data?.code || "STREAM_ERROR",
                message:
                  data?.message || "An error occurred while streaming the response.",
                retryable: data?.retryable ?? true,
              };
              updateMessage(conversationId, assistantMessageId, (msg) => ({
                ...msg,
                status: "error",
                metadata: {
                  ...msg.metadata,
                  error: streamError,
                },
              }));
              setError(streamError);
            } else if (event === SSE_EVENTS.DONE) {
              if (!receivedStreamError && !completedNormally) {
                completedNormally = true;
                updateMessage(conversationId, assistantMessageId, (msg) => ({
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
          updateMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            status: "error",
            metadata: {
              ...msg.metadata,
              error: interruptedError,
            },
          }));
          setError(interruptedError);
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === "AbortError") {
          updateMessage(conversationId, assistantMessageId, (msg) => ({
            ...msg,
            status: "stopped",
          }));
          return;
        }

        const networkError = {
          code: "NETWORK_ERROR",
          message:
            "Unable to reach the server. Check your connection and try again.",
          retryable: true,
        };
        updateMessage(conversationId, assistantMessageId, (msg) => ({
          ...msg,
          status: "error",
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
      }
    },
    [
      addMessage,
      appendDeltaToMessage,
      clearError,
      setError,
      setStreamingState,
      updateMessage,
    ]
  );

  const sendMessage = useCallback(
    async (rawText) => {
      const state = useChatStore.getState();
      if (state.isStreaming || state.isLoading) {
        return;
      }

      const text = String(rawText ?? state.draftInput).trim();
      if (!text) {
        return;
      }

      const conversationId = state.activeConversationId || state.createConversation();
      const userMessage = createMessage({
        conversationId,
        role: "user",
        text,
        status: "completed",
      });

      addMessage(conversationId, userMessage);
      setDraftInput("");

      const updatedConv = useChatStore
        .getState()
        .conversations.find((c) => c.id === conversationId);
      const historyForApi = (updatedConv?.messages || []).filter(
        (m) => m.status !== "error" && getMessageText(m).trim().length > 0
      );

      await streamAssistantTurn(conversationId, historyForApi);
    },
    [addMessage, setDraftInput, streamAssistantTurn]
  );

  const regenerateResponse = useCallback(
    async (assistantMessageId) => {
      const state = useChatStore.getState();
      if (state.isStreaming || state.isLoading) {
        return;
      }

      const convId = state.activeConversationId;
      const conv = state.conversations.find((c) => c.id === convId);
      if (!conv) return;

      const target = conv.messages.find((m) => m.id === assistantMessageId);
      if (!target || target.role !== "assistant") return;

      removeMessagesFrom(convId, assistantMessageId);

      const updatedConv = useChatStore
        .getState()
        .conversations.find((c) => c.id === convId);
      const historyForApi = (updatedConv?.messages || []).filter(
        (m) => m.status !== "error" && getMessageText(m).trim().length > 0
      );

      if (historyForApi.length === 0) return;
      const lastMsg = historyForApi[historyForApi.length - 1];
      if (lastMsg.role !== "user") return;

      await streamAssistantTurn(convId, historyForApi);
    },
    [removeMessagesFrom, streamAssistantTurn]
  );

  const editAndResubmit = useCallback(
    async (userMessageId, newText) => {
      const state = useChatStore.getState();
      if (state.isStreaming || state.isLoading) {
        return;
      }

      const trimmed = String(newText || "").trim();
      if (!trimmed) return;

      const convId = state.activeConversationId;
      replaceUserMessageAndTruncate(convId, userMessageId, trimmed);

      const updatedConv = useChatStore
        .getState()
        .conversations.find((c) => c.id === convId);
      const historyForApi = (updatedConv?.messages || []).filter(
        (m) => m.status !== "error" && getMessageText(m).trim().length > 0
      );

      await streamAssistantTurn(convId, historyForApi);
    },
    [replaceUserMessageAndTruncate, streamAssistantTurn]
  );

  const retryLastRequest = useCallback(async () => {
    const state = useChatStore.getState();
    if (state.isStreaming || state.isLoading) return;

    const conv = state.conversations.find((c) => c.id === state.activeConversationId);
    if (!conv || conv.messages.length === 0) return;

    const lastMessage = conv.messages[conv.messages.length - 1];
    if (lastMessage.role === "assistant" && lastMessage.status === "error") {
      await regenerateResponse(lastMessage.id);
      return;
    }

    if (lastMessage.role === "user") {
      const historyForApi = conv.messages.filter(
        (m) => m.status !== "error" && getMessageText(m).trim().length > 0
      );
      await streamAssistantTurn(conv.id, historyForApi);
    }
  }, [regenerateResponse, streamAssistantTurn]);

  const switchConversation = useCallback(
    (conversationId) => {
      if (useChatStore.getState().isStreaming) {
        stopGeneration();
      }
      selectConversation(conversationId);
    },
    [selectConversation, stopGeneration]
  );

  const startNewChat = useCallback(() => {
    if (useChatStore.getState().isStreaming) {
      stopGeneration();
    }
    return createConversation();
  }, [createConversation, stopGeneration]);

  return {
    conversations,
    activeConversation,
    activeConversationId,
    draftInput,
    isStreaming,
    isLoading,
    streamingMessageId,
    error,
    setDraftInput,
    sendMessage,
    stopGeneration,
    regenerateResponse,
    editAndResubmit,
    retryLastRequest,
    clearError,
    switchConversation,
    startNewChat,
    deleteConversation,
    clearConversations,
  };
}
