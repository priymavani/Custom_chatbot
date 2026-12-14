import { beforeEach, describe, expect, it } from "vitest";
import {
  createMessage,
  DRAFT_CONVERSATION_KEY,
  useChatStore,
} from "@/store/chatStore";

describe("chatStore (Phase 2.1 Guest + Authenticated State)", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    useChatStore.getState().resetAllUserState();
  });

  it("initializes guest mode, tracks guest usage, and controls AuthModal state", () => {
    const store = useChatStore.getState();
    store.initAuthState({ user: null, guestMaxRequests: 2 });

    expect(useChatStore.getState().authStatus).toBe("guest");
    expect(useChatStore.getState().guestUsage.remainingRequests).toBe(2);

    store.setGuestUsage({ requestsUsed: 2, completedResponses: 2, maxRequests: 2 });
    expect(useChatStore.getState().guestUsage.requiresAuthentication).toBe(true);

    store.openAuthModal("login", "GUEST_LIMIT_REACHED");
    expect(useChatStore.getState().authModal).toEqual({
      isOpen: true,
      mode: "login",
      reason: "GUEST_LIMIT_REACHED",
    });

    store.setAuthModalMode("signup");
    expect(useChatStore.getState().authModal.mode).toBe("signup");

    store.closeAuthModal();
    expect(useChatStore.getState().authModal.isOpen).toBe(false);
  });

  it("promotes draft conversation messages when server creates a conversation", () => {
    const store = useChatStore.getState();
    store.addMessage(
      DRAFT_CONVERSATION_KEY,
      createMessage({
        id: "tmp_u1",
        conversationId: null,
        role: "user",
        text: "My name is Priy.",
      })
    );

    const serverConv = {
      id: "507f1f77bcf86cd799439011",
      ownerType: "guest",
      title: "My name is Priy.",
      isPinned: false,
      isArchived: false,
      messageCount: 1,
      lastMessageAt: new Date().toISOString(),
    };

    store.promoteDraftConversation(serverConv);
    store.reconcileMessageIds(serverConv.id, {
      tempUserId: "tmp_u1",
      realUserId: "507f1f77bcf86cd799439022",
    });

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBe(serverConv.id);
    expect(state.messagesByConversation[DRAFT_CONVERSATION_KEY]).toBeUndefined();
    const items = state.messagesByConversation[serverConv.id].items;
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("507f1f77bcf86cd799439022");
    expect(items[0].clientKey).toBe("tmp_u1");
  });

  it("truncates subsequent messages on edit and removes assistant message on regenerate", () => {
    const convId = "507f1f77bcf86cd799439011";
    const store = useChatStore.getState();
    store.setMessagesForConversation(convId, [
      createMessage({ id: "u1", conversationId: convId, role: "user", text: "First" }),
      createMessage({ id: "a1", conversationId: convId, role: "assistant", text: "Reply 1" }),
      createMessage({ id: "u2", conversationId: convId, role: "user", text: "Second" }),
    ]);

    store.replaceUserMessageAndTruncate(convId, "u1", "Edited First");
    let items = useChatStore.getState().messagesByConversation[convId].items;
    expect(items).toHaveLength(1);
    expect(items[0].content[0].text).toBe("Edited First");

    store.addMessage(
      convId,
      createMessage({ id: "a2", conversationId: convId, role: "assistant", text: "Old reply" })
    );
    store.removeMessagesFrom(convId, "a2");
    items = useChatStore.getState().messagesByConversation[convId].items;
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("u1");
  });

  it("resets all user state to guest mode and clears leftover sessionStorage on logout", () => {
    window.sessionStorage.setItem("ai-chatbot-session-v1", "legacy");
    const store = useChatStore.getState();
    store.setUser({ id: "u1", name: "Priy", email: "priy@example.com" });
    store.setConversations([
      { id: "c1", ownerType: "user", title: "Secret Chat", lastMessageAt: new Date().toISOString() },
    ]);
    store.setActiveConversationId("c1");
    store.setDraftInput("draft");

    store.resetAllUserState({ guestMaxRequests: 2 });

    const cleared = useChatStore.getState();
    expect(cleared.authStatus).toBe("guest");
    expect(cleared.user).toBeNull();
    expect(cleared.conversations).toHaveLength(0);
    expect(cleared.activeConversationId).toBeNull();
    expect(cleared.draftInput).toBe("");
    expect(window.sessionStorage.getItem("ai-chatbot-session-v1")).toBeNull();
  });
});
