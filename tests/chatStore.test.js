import { beforeEach, describe, expect, it } from "vitest";
import { createMessage, useChatStore } from "@/store/chatStore";

describe("chatStore", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    useChatStore.getState().clearConversations();
  });

  it("creates isolated conversations and switches context cleanly", () => {
    const store = useChatStore.getState();
    const firstId = store.activeConversationId;

    store.addMessage(
      firstId,
      createMessage({
        id: "u1",
        conversationId: firstId,
        role: "user",
        text: "My name is Priy.",
      })
    );

    const secondId = useChatStore.getState().createConversation();
    expect(secondId).not.toBe(firstId);

    const stateAfterNew = useChatStore.getState();
    const secondConv = stateAfterNew.conversations.find((c) => c.id === secondId);
    expect(secondConv.messages).toHaveLength(0);

    stateAfterNew.selectConversation(firstId);
    const restoredConv = useChatStore
      .getState()
      .conversations.find((c) => c.id === firstId);
    expect(restoredConv.messages).toHaveLength(1);
    expect(restoredConv.messages[0].content[0].text).toBe("My name is Priy.");
  });

  it("truncates subsequent messages when editing an earlier user message", () => {
    const store = useChatStore.getState();
    const convId = store.activeConversationId;

    store.addMessage(
      convId,
      createMessage({ id: "u1", conversationId: convId, role: "user", text: "First" })
    );
    store.addMessage(
      convId,
      createMessage({ id: "a1", conversationId: convId, role: "assistant", text: "Reply 1" })
    );
    store.addMessage(
      convId,
      createMessage({ id: "u2", conversationId: convId, role: "user", text: "Second" })
    );

    store.replaceUserMessageAndTruncate(convId, "u1", "Edited First");

    const updated = useChatStore
      .getState()
      .conversations.find((c) => c.id === convId);
    expect(updated.messages).toHaveLength(1);
    expect(updated.messages[0].id).toBe("u1");
    expect(updated.messages[0].content[0].text).toBe("Edited First");
  });

  it("removes assistant message without duplicating preceding user message for regeneration", () => {
    const store = useChatStore.getState();
    const convId = store.activeConversationId;

    store.addMessage(
      convId,
      createMessage({ id: "u1", conversationId: convId, role: "user", text: "Explain AI" })
    );
    store.addMessage(
      convId,
      createMessage({ id: "a1", conversationId: convId, role: "assistant", text: "Old reply" })
    );

    store.removeMessagesFrom(convId, "a1");

    const updated = useChatStore
      .getState()
      .conversations.find((c) => c.id === convId);
    expect(updated.messages).toHaveLength(1);
    expect(updated.messages[0].id).toBe("u1");
  });

  it("persists conversations in sessionStorage across tab rehydration", async () => {
    const store = useChatStore.getState();
    const convId = store.activeConversationId;
    store.addMessage(
      convId,
      createMessage({ id: "u1", conversationId: convId, role: "user", text: "Persist me" })
    );

    const raw = window.sessionStorage.getItem("ai-chatbot-session-v1");
    expect(raw).toBeTruthy();
    expect(raw).toContain("Persist me");

    await useChatStore.persist.rehydrate();
    const conv = useChatStore.getState().conversations.find((c) => c.id === convId);
    expect(conv.messages[0].content[0].text).toBe("Persist me");
  });
});
