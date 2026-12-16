import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) =>
      name === "novachat_session" ? { value: globalThis.__testCookieToken || "" } : undefined,
  }),
}));

let mongod;
let connectToDatabase;
let disconnectFromDatabase;
let User;
let Attachment;
let createSession;
let uploadUserAttachment;
let downloadOwnedAttachment;
let deleteOwnedAttachment;
let POST_ATTACHMENTS;
let GET_ATTACHMENT;
let DELETE_ATTACHMENT;
let GET_DOWNLOAD;

async function setupUser(email, name = "Test User") {
  const user = await User.create({
    name,
    email,
    passwordHash: "hash-placeholder",
  });
  const { token } = await createSession(user._id);
  return { user, token };
}

describe("Milestone 6A — Attachment Validation, GridFS Storage & API Security", () => {
  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongod.getUri();
    process.env.FILE_MAX_SIZE_MB = "1";
    process.env.FILE_MAX_STORAGE_MB_PER_USER = "5";

    ({ connectToDatabase, disconnectFromDatabase } = await import("@/lib/mongodb"));
    await connectToDatabase();

    User = (await import("@/models/User")).default;
    Attachment = (await import("@/models/Attachment")).default;
    ({ createSession } = await import("@/services/auth/session.service"));
    ({ uploadUserAttachment, downloadOwnedAttachment, deleteOwnedAttachment } =
      await import("@/services/attachments/attachment.service"));
    ({ POST: POST_ATTACHMENTS } = await import("@/app/api/attachments/route"));
    ({ GET: GET_ATTACHMENT, DELETE: DELETE_ATTACHMENT } = await import(
      "@/app/api/attachments/[id]/route"
    ));
    ({ GET: GET_DOWNLOAD } = await import("@/app/api/attachments/[id]/download/route"));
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

  it("uploads a valid text file to GridFS, sanitizes path-traversal filenames, downloads it, and deletes cleanly", async () => {
    const { user } = await setupUser("owner@example.com");

    const attachment = await uploadUserAttachment({
      userId: String(user._id),
      filename: "../../secrets/../notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("NovaChat architecture notes\nLine 2", "utf8"),
    });

    expect(attachment.originalName).toBe("notes.txt");
    expect(attachment.extension).toBe("txt");
    expect(attachment.status).toBe("uploaded");

    const { stream } = await downloadOwnedAttachment(String(user._id), attachment.id);
    const reader = stream.getReader();
    const chunks = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value));
    }
    expect(Buffer.concat(chunks).toString("utf8")).toBe("NovaChat architecture notes\nLine 2");

    await deleteOwnedAttachment(String(user._id), attachment.id);
    const count = await Attachment.countDocuments({ _id: attachment.id });
    expect(count).toBe(0);
  });

  it("rejects unsupported executables, binary NUL payloads, fake PDFs, and oversized files", async () => {
    const { user } = await setupUser("guard@example.com");
    const uid = String(user._id);

    await expect(
      uploadUserAttachment({
        userId: uid,
        filename: "malware.exe",
        mimeType: "application/octet-stream",
        buffer: Buffer.from("MZ...", "utf8"),
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_FILE_TYPE", status: 400 });

    await expect(
      uploadUserAttachment({
        userId: uid,
        filename: "fake.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("Not actually a PDF header", "utf8"),
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_FILE_TYPE", status: 400 });

    await expect(
      uploadUserAttachment({
        userId: uid,
        filename: "binary.txt",
        mimeType: "text/plain",
        buffer: Buffer.from([0x41, 0x00, 0x42]),
      })
    ).rejects.toMatchObject({ code: "UNSUPPORTED_FILE_TYPE", status: 400 });

    await expect(
      uploadUserAttachment({
        userId: uid,
        filename: "big.txt",
        mimeType: "text/plain",
        buffer: Buffer.alloc(1024 * 1024 + 10, 0x41),
      })
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE", status: 413 });
  });

  it("enforces per-user storage quota and rejects unauthorized cross-user access across attachment routes", async () => {
    const alice = await setupUser("alice@example.com", "Alice");
    const bob = await setupUser("bob@example.com", "Bob");

    // 5 MB quota in env, max 1 MB per file -> upload 5 x 1MB files, 6th must fail
    for (let i = 0; i < 5; i += 1) {
      await uploadUserAttachment({
        userId: String(alice.user._id),
        filename: `part-${i}.txt`,
        mimeType: "text/plain",
        buffer: Buffer.alloc(1024 * 1024, 0x41),
      });
    }

    await expect(
      uploadUserAttachment({
        userId: String(alice.user._id),
        filename: "part-5.txt",
        mimeType: "text/plain",
        buffer: Buffer.alloc(1024, 0x41),
      })
    ).rejects.toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED", status: 413 });

    const created = await Attachment.findOne({ userId: alice.user._id }).lean();
    const bobCookie = `novachat_session=${bob.token}`;

    globalThis.__testCookieToken = bob.token;
    const bobGet = await GET_ATTACHMENT(
      new Request(`http://localhost:3000/api/attachments/${created._id}`, {
        headers: { cookie: bobCookie },
      }),
      { params: Promise.resolve({ id: String(created._id) }) }
    );
    expect(bobGet.status).toBe(404);

    const bobDownload = await GET_DOWNLOAD(
      new Request(`http://localhost:3000/api/attachments/${created._id}/download`, {
        headers: { cookie: bobCookie },
      }),
      { params: Promise.resolve({ id: String(created._id) }) }
    );
    expect(bobDownload.status).toBe(404);

    const bobDelete = await DELETE_ATTACHMENT(
      new Request(`http://localhost:3000/api/attachments/${created._id}`, {
        method: "DELETE",
        headers: { origin: "http://localhost:3000", cookie: bobCookie },
      }),
      { params: Promise.resolve({ id: String(created._id) }) }
    );
    expect(bobDelete.status).toBe(404);

    // Unauthenticated POST /api/attachments rejects guests cleanly
    globalThis.__testCookieToken = "";
    const form = new FormData();
    form.append("file", new File(["hello"], "hello.txt", { type: "text/plain" }));
    const guestPost = await POST_ATTACHMENTS(
      new Request("http://localhost:3000/api/attachments", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: form,
      })
    );
    expect(guestPost.status).toBe(401);
  });
});
