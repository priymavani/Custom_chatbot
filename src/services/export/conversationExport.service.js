import "server-only";
import { getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { connectToDatabase, isValidObjectId, toObjectId } from "@/lib/mongodb";
import Conversation from "@/models/Conversation";
import Message from "@/models/Message";
import { AppError, ERROR_CODES } from "@/utils/errorHandler";

function extractSanitizedExportMessages(messages = []) {
  return messages.map((msg) => {
    const blocks = Array.isArray(msg.content) ? msg.content : [];
    const text = blocks
      .filter((b) => b?.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("\n\n");

    const webSources = blocks
      .filter((b) => b?.type === "sources" && Array.isArray(b.sources))
      .flatMap((b) => b.sources)
      .map((s) => ({
        id: s.id,
        title: s.title || s.url,
        url: s.url,
      }));

    const documentSources = blocks
      .filter(
        (b) =>
          b?.type === "document_sources" && Array.isArray(b.document_sources)
      )
      .flatMap((b) => b.document_sources)
      .map((d) => ({
        id: d.id,
        fileName: d.fileName,
        pageStart: d.pageStart ?? null,
        pageEnd: d.pageEnd ?? null,
        sectionTitle: d.sectionTitle || null,
        lineStart: d.lineStart ?? null,
        lineEnd: d.lineEnd ?? null,
      }));

    const attachments = blocks
      .filter((b) => b?.type === "attachments" && Array.isArray(b.attachments))
      .flatMap((b) => b.attachments)
      .map((a) => ({
        fileName: a.originalName || "Attachment",
        extension: a.extension || null,
      }));

    return {
      role: msg.role,
      text,
      createdAt: msg.createdAt ? new Date(msg.createdAt).toISOString() : null,
      attachments,
      webSources,
      documentSources,
    };
  });
}

export async function exportOwnedConversation(
  userId,
  conversationId,
  {
    format = "md",
    confirmTemporary = false,
    featureConfig = getFeatureAndLimitsConfig(),
  } = {}
) {
  if (!featureConfig.chatExportEnabled) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      "Conversation export is currently disabled by server configuration.",
      { status: 403 }
    );
  }

  await connectToDatabase();
  if (!isValidObjectId(conversationId)) {
    throw new AppError(ERROR_CODES.INVALID_REQUEST, "Invalid conversationId.", {
      status: 400,
    });
  }

  const userObjectId = toObjectId(userId, "userId");
  const convObjectId = toObjectId(conversationId, "conversationId");

  const conversation = await Conversation.findOne({
    _id: convObjectId,
    ownerType: "user",
    userId: userObjectId,
  }).lean();

  if (!conversation) {
    throw new AppError(ERROR_CODES.NOT_FOUND, "Conversation not found.", { status: 404 });
  }

  if (conversation.isTemporary && !confirmTemporary) {
    throw new AppError(
      ERROR_CODES.INVALID_REQUEST,
      "Exporting a Temporary Chat requires explicit user confirmation.",
      { status: 400 }
    );
  }

  const messages = await Message.find({
    conversationId: convObjectId,
    ownerType: "user",
    userId: userObjectId,
    status: { $in: ["completed", "stopped"] },
  })
    .sort({ sequence: 1 })
    .limit(500)
    .lean();

  const exportedMessages = extractSanitizedExportMessages(messages);
  const title = String(conversation.title || "NovaChat Conversation").trim();
  const safeBaseName =
    title
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "novachat_export";

  const normalizedFormat = String(format || "md").toLowerCase();

  if (normalizedFormat === "json") {
    const payload = {
      application: "NovaChat",
      title,
      isTemporary: Boolean(conversation.isTemporary),
      exportedAt: new Date().toISOString(),
      messageCount: exportedMessages.length,
      messages: exportedMessages,
    };
    return {
      format: "json",
      mimeType: "application/json; charset=utf-8",
      filename: `${safeBaseName}.json`,
      content: JSON.stringify(payload, null, 2),
    };
  }

  if (normalizedFormat === "txt") {
    const lines = [
      `NovaChat Export: ${title}`,
      `Exported: ${new Date().toISOString()}`,
      "=".repeat(60),
      "",
    ];

    for (const msg of exportedMessages) {
      const label = msg.role === "user" ? "User" : "NovaChat";
      const timeStr = msg.createdAt ? ` (${msg.createdAt})` : "";
      lines.push(`${label}${timeStr}:`);
      if (msg.attachments.length > 0) {
        lines.push(`Attachments: ${msg.attachments.map((a) => a.fileName).join(", ")}`);
      }
      lines.push(msg.text || "");
      if (msg.webSources.length > 0) {
        lines.push(
          "Web Sources:\n" +
            msg.webSources.map((s) => `  [${s.id}] ${s.title} - ${s.url}`).join("\n")
        );
      }
      if (msg.documentSources.length > 0) {
        lines.push(
          "Document Sources:\n" +
            msg.documentSources
              .map(
                (d) =>
                  `  [${d.id}] ${d.fileName}${d.pageStart ? ` (p. ${d.pageStart})` : ""}${d.sectionTitle ? ` - ${d.sectionTitle}` : ""}`
              )
              .join("\n")
        );
      }
      lines.push("", "-".repeat(40), "");
    }

    return {
      format: "txt",
      mimeType: "text/plain; charset=utf-8",
      filename: `${safeBaseName}.txt`,
      content: lines.join("\n"),
    };
  }

  // Default Markdown
  const mdLines = [
    `# ${title}`,
    "",
    `_Exported from NovaChat on ${new Date().toISOString()}_`,
    "",
  ];

  for (const msg of exportedMessages) {
    const heading = msg.role === "user" ? "## User" : "## NovaChat";
    mdLines.push(heading);
    if (msg.createdAt) {
      mdLines.push(`_${msg.createdAt}_`);
    }
    mdLines.push("");
    if (msg.attachments.length > 0) {
      mdLines.push(
        `**Attached Files:** ${msg.attachments.map((a) => `\`${a.fileName}\``).join(", ")}`
      );
      mdLines.push("");
    }
    mdLines.push(msg.text || "");
    if (msg.webSources.length > 0) {
      mdLines.push("", "**Web Sources:**");
      for (const s of msg.webSources) {
        mdLines.push(`- **[${s.id}]** [${s.title}](${s.url})`);
      }
    }
    if (msg.documentSources.length > 0) {
      mdLines.push("", "**Document Sources:**");
      for (const d of msg.documentSources) {
        const loc = d.pageStart ? ` (Page ${d.pageStart})` : d.lineStart ? ` (Line ${d.lineStart})` : "";
        mdLines.push(`- **[${d.id}]** ${d.fileName}${loc}${d.sectionTitle ? ` — ${d.sectionTitle}` : ""}`);
      }
    }
    mdLines.push("", "---", "");
  }

  return {
    format: "md",
    mimeType: "text/markdown; charset=utf-8",
    filename: `${safeBaseName}.md`,
    content: mdLines.join("\n"),
  };
}
