import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

let mongod;
let connectToDatabase;
let disconnectFromDatabase;
let User;
let Conversation;
let Message;
let upsertMessageFeedback;
let deleteMessageFeedback;
let exportOwnedConversation;
let createConversationShareLink;
let getPublicSharedSnapshot;
let revokeConversationShares;
let updateUserSettings;
let getSystemPrompt;

describe("Milestone 6C — Feedback, Export, Sharing & Custom Instructions", () => {
  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.APP_URL = "http://localhost:3000";

    ({ connectToDatabase, disconnectFromDatabase } = await import("@/lib/mongodb"));
    await connectToDatabase();

    User = (await import("@/models/User")).default;
    Conversation = (await import("@/models/Conversation")).default;
    Message = (await import("@/models/Message")).default;
    ({ upsertMessageFeedback, deleteMessageFeedback } = await import(
      "@/services/feedback/feedback.service"
    ));
    ({ exportOwnedConversation } = await import(
      "@/services/export/conversationExport.service"
    ));
    ({
      createConversationShareLink,
      getPublicSharedSnapshot,
      revokeConversationShares,
    } = await import("@/services/share/share.service"));
    ({ updateUserSettings } = await import("@/services/user/user.service"));
    ({ getSystemPrompt } = await import("@/prompts/systemPrompt"));
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    if (mongod) await mongod.stop();
  });

  beforeEach(async () => {
    const collections = await (await import("mongoose")).default.connection.db.collections();
    for (const col of collections) {
      await col.deleteMany({});
    }
  });

  it("creates, updates, isolates, and deletes assistant message feedback without duplicates", async () => {
    const alice = await User.create({
      name: "Alice",
      email: "alice-fb@example.com",
      passwordHash: "hash",
    });
    const bob = await User.create({
      name: "Bob",
      email: "bob-fb@example.com",
      passwordHash: "hash",
    });

    const conv = await Conversation.create({
      userId: alice._id,
      ownerType: "user",
      title: "Feedback Test",
    });
    const assistantMsg = await Message.create({
      conversationId: conv._id,
      ownerType: "user",
      userId: alice._id,
      role: "assistant",
      content: [{ type: "text", text: "Answer text" }],
      sequence: 1,
      status: "completed",
    });

    const pos = await upsertMessageFeedback(String(alice._id), String(assistantMsg._id), {
      rating: "positive",
      reason: "Clear explanation",
    });
    expect(pos.rating).toBe("positive");

    const updated = await upsertMessageFeedback(String(alice._id), String(assistantMsg._id), {
      rating: "negative",
      reason: "Too brief",
    });
    expect(updated.rating).toBe("negative");
    expect(updated.id).toBe(pos.id);

    // Cross-user rejection
    await expect(
      upsertMessageFeedback(String(bob._id), String(assistantMsg._id), { rating: "positive" })
    ).rejects.toMatchObject({ status: 404 });

    await deleteMessageFeedback(String(alice._id), String(assistantMsg._id));
  });

  it("exports conversations as Markdown, TXT, and JSON without leaking system prompts and enforces temp confirmation", async () => {
    const alice = await User.create({
      name: "Alice",
      email: "alice-exp@example.com",
      passwordHash: "hash",
    });

    const conv = await Conversation.create({
      userId: alice._id,
      ownerType: "user",
      title: "Architecture Discussion",
    });
    await Message.create([
      {
        conversationId: conv._id,
        ownerType: "user",
        userId: alice._id,
        role: "user",
        content: [
          { type: "attachments", attachments: [{ id: "64b000000000000000000001", originalName: "spec.pdf" }] },
          { type: "text", text: "Summarize spec.pdf" },
        ],
        sequence: 1,
        status: "completed",
      },
      {
        conversationId: conv._id,
        ownerType: "user",
        userId: alice._id,
        role: "assistant",
        content: [
          { type: "text", text: "Here is the summary [D1]." },
          {
            type: "document_sources",
            document_sources: [{ id: "D1", attachmentId: "64b000000000000000000001", fileName: "spec.pdf", pageStart: 2 }],
          },
        ],
        sequence: 2,
        status: "completed",
      },
    ]);

    const md = await exportOwnedConversation(String(alice._id), String(conv._id), {
      format: "md",
    });
    expect(md.content).toContain("# Architecture Discussion");
    expect(md.content).toContain("spec.pdf (Page 2)");
    expect(md.content).not.toContain("Priy Mavani"); // internal system prompt excluded

    const json = await exportOwnedConversation(String(alice._id), String(conv._id), {
      format: "json",
    });
    const parsed = JSON.parse(json.content);
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[1].documentSources[0].fileName).toBe("spec.pdf");

    // Temporary chat export requires explicit confirmation
    const tempConv = await Conversation.create({
      userId: alice._id,
      ownerType: "user",
      title: "Private Temp",
      isTemporary: true,
    });
    await expect(
      exportOwnedConversation(String(alice._id), String(tempConv._id), { format: "txt" })
    ).rejects.toMatchObject({ status: 400 });

    const confirmed = await exportOwnedConversation(String(alice._id), String(tempConv._id), {
      format: "txt",
      confirmTemporary: true,
    });
    expect(confirmed.content).toContain("Private Temp");
  });

  it("gates sharing behind CHAT_SHARING_ENABLED, strips private attachments, and revokes share snapshots", async () => {
    const alice = await User.create({
      name: "Alice",
      email: "alice-share@example.com",
      passwordHash: "hash",
    });

    const conv = await Conversation.create({
      userId: alice._id,
      ownerType: "user",
      title: "Public Walkthrough",
    });
    await Message.create({
      conversationId: conv._id,
      ownerType: "user",
      userId: alice._id,
      role: "user",
      content: [
        { type: "attachments", attachments: [{ id: "64b000000000000000000001", originalName: "secret.pdf" }] },
        { type: "text", text: "Hello world" },
      ],
      sequence: 1,
      status: "completed",
    });

    await expect(
      createConversationShareLink(String(alice._id), String(conv._id), {
        featureConfig: { chatSharingEnabled: false, appUrl: "http://localhost:3000" },
      })
    ).rejects.toMatchObject({ status: 403 });

    const share = await createConversationShareLink(String(alice._id), String(conv._id), {
      featureConfig: { chatSharingEnabled: true, appUrl: "http://localhost:3000" },
    });
    expect(share.shareUrl).toContain("/share/");

    const loaded = await getPublicSharedSnapshot(share.token);
    expect(loaded.title).toBe("Public Walkthrough");
    expect(JSON.stringify(loaded)).not.toContain("secret.pdf");

    await revokeConversationShares(String(alice._id), String(conv._id));
    await expect(getPublicSharedSnapshot(share.token)).rejects.toMatchObject({ status: 404 });
  });

  it("saves bounded custom instructions and embeds them safely without overriding NovaChat identity", async () => {
    const alice = await User.create({
      name: "Alice",
      email: "alice-ci@example.com",
      passwordHash: "hash",
    });

    const prefs = await updateUserSettings(String(alice._id), {
      responseStyle: "concise",
      customInstructions: "Use bullet points for architectural comparisons.",
    });
    expect(prefs.responseStyle).toBe("concise");

    const prompt = getSystemPrompt({
      customInstructions: `Preferred response style: ${prefs.responseStyle}.\n${prefs.customInstructions}`,
    });
    expect(prompt).toContain("NovaChat");
    expect(prompt).toContain("UNTRUSTED USER CUSTOM INSTRUCTIONS");
    expect(prompt).toContain("Use bullet points for architectural comparisons.");
  });
});
