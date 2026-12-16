import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { MongoMemoryServer } from "mongodb-memory-server";

let mongod;
let connectToDatabase;
let disconnectFromDatabase;
let User;
let Attachment;
let DocumentChunk;
let Message;
let Conversation;
let uploadUserAttachment;
let deleteOwnedAttachment;
let processAttachmentDocument;
let retrieveRelevantDocumentChunks;
let startAuthenticatedChatTurn;
let extractDocumentText;

function buildMinimalPdfBuffer(text = "OSI Reference Model Network Layer") {
  const safeText = String(text).replace(/[()\\]/g, "");
  const streamContent = `BT /F1 12 Tf 72 720 Td (${safeText}) Tj ET`;
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

async function buildMinimalDocxBuffer(heading = "Architecture", paragraph = "NovaChat uses Groq.") {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${heading}</w:t></w:r></w:p><w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p></w:body></w:document>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("Milestone 6B — Document Extraction, Chunking, RAG & Citations", () => {
  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.GROQ_API_KEY = "test-groq-key";
    process.env.DOCUMENT_CHUNK_TOKENS = "100";
    process.env.DOCUMENT_MAX_CHUNKS = "50";

    ({ connectToDatabase, disconnectFromDatabase } = await import("@/lib/mongodb"));
    await connectToDatabase();

    User = (await import("@/models/User")).default;
    Attachment = (await import("@/models/Attachment")).default;
    DocumentChunk = (await import("@/models/DocumentChunk")).default;
    Message = (await import("@/models/Message")).default;
    Conversation = (await import("@/models/Conversation")).default;
    ({ uploadUserAttachment, deleteOwnedAttachment } = await import(
      "@/services/attachments/attachment.service"
    ));
    ({ extractDocumentText } = await import("@/services/documents/documentExtraction.service"));
    ({ processAttachmentDocument } = await import(
      "@/services/documents/documentProcessing.service"
    ));
    ({ retrieveRelevantDocumentChunks } = await import(
      "@/services/documents/documentRetrieval.service"
    ));
    ({ startAuthenticatedChatTurn } = await import("@/services/ai/orchestrator"));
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

  it("extracts PDF text with page citations and rejects scanned empty PDFs", async () => {
    const validPdf = buildMinimalPdfBuffer("The OSI Reference Model defines 7 network layers.");
    const pdfResult = await extractDocumentText(validPdf, { extension: "pdf" });
    expect(pdfResult.pageCount).toBe(1);
    expect(pdfResult.segments[0].pageStart).toBe(1);
    expect(pdfResult.segments[0].text).toContain("OSI Reference Model");

    const scannedPdf = buildMinimalPdfBuffer("");
    await expect(
      extractDocumentText(scannedPdf, { extension: "pdf" })
    ).rejects.toMatchObject({ code: "SCANNED_PDF_UNSUPPORTED", status: 422 });
  });

  it("extracts DOCX, computes deterministic CSV aggregates, and rejects deep JSON bombs", async () => {
    const docxBuffer = await buildMinimalDocxBuffer(
      "System Overview",
      "NovaChat connects Next.js with MongoDB GridFS."
    );
    const docxResult = await extractDocumentText(docxBuffer, { extension: "docx" });
    expect(docxResult.segments.some((s) => s.text.includes("GridFS"))).toBe(true);

    const csvBuffer = Buffer.from("item,amount\nalpha,10\nbeta,20\ngamma,30\n", "utf8");
    const csvResult = await extractDocumentText(csvBuffer, { extension: "csv" });
    expect(csvResult.csvSummary.rowCount).toBe(3);
    expect(csvResult.csvSummary.numericStats[0]).toMatchObject({
      column: "amount",
      sum: 60,
      min: 10,
      max: 30,
      mean: 20,
    });

    // Deeply nested JSON (>24 levels) must fail cleanly
    let deep = "1";
    for (let i = 0; i < 30; i += 1) deep = `{"a":${deep}}`;
    await expect(
      extractDocumentText(Buffer.from(deep, "utf8"), { extension: "json" })
    ).rejects.toMatchObject({ code: "DOCUMENT_TOO_LARGE", status: 413 });
  });

  it("processes document into MongoDB DocumentChunks, runs RAG with [D1] citations, and enforces user isolation + deletion", async () => {
    const alice = await User.create({
      name: "Alice",
      email: "alice-rag@example.com",
      passwordHash: "hash",
    });
    const bob = await User.create({
      name: "Bob",
      email: "bob-rag@example.com",
      passwordHash: "hash",
    });

    const att = await uploadUserAttachment({
      userId: String(alice._id),
      filename: "Network_Guide.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(
        "# OSI Layer 4\nThe Transport Layer handles reliable end-to-end segments using TCP.\n\n# Security\nAlways validate attachment ownership before retrieval.",
        "utf8"
      ),
    });

    const readyAtt = await processAttachmentDocument(String(alice._id), att.id);
    expect(readyAtt.status).toBe("ready");
    expect(readyAtt.chunkCount).toBeGreaterThan(0);

    // Cross-user isolation: Bob retrieves zero chunks even passing Alice's attachmentId
    const bobRetrieval = await retrieveRelevantDocumentChunks({
      userId: String(bob._id),
      attachmentIds: [att.id],
      query: "Transport Layer TCP",
    });
    expect(bobRetrieval.chunks).toHaveLength(0);

    // Run orchestrator with attached document and verify document_sources persisted + SSE emitted
    const createStreamMock = vi.fn(async () => ({
      stream: (async function* () {
        yield {
          type: "response.output_text.delta",
          delta: "TCP runs at the Transport Layer [D1].",
        };
        yield {
          type: "response.completed",
          response: { usage: { input_tokens: 100, output_tokens: 15, total_tokens: 115 } },
        };
      })(),
      abort: vi.fn(),
    }));

    const turn = await startAuthenticatedChatTurn(
      {
        userId: String(alice._id),
        payload: {
          conversationId: null,
          requestId: "req_doc_rag_1",
          attachmentIds: [att.id],
          message: { content: "Which OSI layer handles TCP?" },
          searchMode: "none",
        },
      },
      { createStream: createStreamMock }
    );

    const emittedEvents = [];
    for await (const ev of turn.streamEvents()) {
      emittedEvents.push(ev);
    }

    expect(emittedEvents.some((e) => e.event === "document.sources")).toBe(true);
    const savedAssistant = await Message.findOne({
      userId: alice._id,
      role: "assistant",
    }).lean();
    const docBlock = savedAssistant.content.find((b) => b.type === "document_sources");
    expect(docBlock?.document_sources?.[0]?.id).toBe("D1");
    expect(docBlock?.document_sources?.[0]?.fileName).toBe("Network_Guide.md");

    // Verify prompt instructions included [UNTRUSTED ATTACHED DOCUMENT EXCERPTS]
    const round0Args = createStreamMock.mock.calls[0][0];
    expect(round0Args.instructions).toContain("[UNTRUSTED ATTACHED DOCUMENT EXCERPTS]");
    expect(round0Args.instructions).toContain("Network_Guide.md");

    // Delete attachment -> removes DocumentChunks and future retrieval excludes it
    await deleteOwnedAttachment(String(alice._id), att.id);
    expect(await DocumentChunk.countDocuments({ attachmentId: att.id })).toBe(0);
    const conv = await Conversation.findOne({ userId: alice._id }).lean();
    const afterDeleteRetrieval = await retrieveRelevantDocumentChunks({
      userId: String(alice._id),
      conversationId: String(conv._id),
      query: "Transport Layer TCP",
    });
    expect(afterDeleteRetrieval.chunks).toHaveLength(0);
  });
});
