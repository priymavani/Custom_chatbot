import { describe, expect, it } from "vitest";
import { formatSseEvent, parseSseFrame, readSseStream } from "@/lib/stream";

describe("stream utilities", () => {
  it("formats and parses SSE frames accurately", () => {
    const raw = formatSseEvent("text.delta", { text: "Hello" });
    const parsed = parseSseFrame(raw);
    expect(parsed).toEqual({
      event: "text.delta",
      data: { text: "Hello" },
    });
  });

  it("handles partial chunks and multiple events inside a single chunk", async () => {
    const encoder = new TextEncoder();
    const frame1 = formatSseEvent("message.start", { messageId: "m1" });
    const frame2 = formatSseEvent("text.delta", { text: "Hello " });
    const frame3 = formatSseEvent("text.delta", { text: "world" });
    const frame4 = formatSseEvent("done", {});

    const combined = frame1 + frame2 + frame3 + frame4;
    const splitA = combined.slice(0, 22); // cuts mid-frame
    const splitB = combined.slice(22, 75); // contains remainder + multiple frames
    const splitC = combined.slice(75);

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(splitA));
        controller.enqueue(encoder.encode(splitB));
        controller.enqueue(encoder.encode(splitC));
        controller.close();
      },
    });

    const received = [];
    await readSseStream(stream, (event) => received.push(event));

    expect(received).toEqual([
      { event: "message.start", data: { messageId: "m1" } },
      { event: "text.delta", data: { text: "Hello " } },
      { event: "text.delta", data: { text: "world" } },
      { event: "done", data: {} },
    ]);
  });
});
