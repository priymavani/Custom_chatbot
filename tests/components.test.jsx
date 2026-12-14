import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { ChatInput } from "@/components/chat/ChatInput";
import { SettingsDialog } from "@/components/common/SettingsDialog";
import { CodeBlock } from "@/components/renderers/CodeBlock";
import { MarkdownRenderer, sanitizeUrl } from "@/components/renderers/MarkdownRenderer";

describe("UI components and security", () => {
  it("prevents submitting empty or whitespace-only messages", () => {
    const onSend = vi.fn();
    render(<ChatInput value="   " onChange={() => {}} onSend={onSend} onStop={() => {}} />);

    const sendButton = screen.getByRole("button", { name: /send message/i });
    expect(sendButton).toBeDisabled();

    const textarea = screen.getByRole("textbox", { name: /message input/i });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    expect(onSend).not.toHaveBeenCalled();
  });

  it("copies exact raw code text from CodeBlock", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText },
    });

    render(
      <CodeBlock language="javascript" rawCode={"const x = 42;\n"}>
        <span>const x = 42;</span>
      </CodeBlock>
    );

    const copyBtn = screen.getByRole("button", { name: /copy code/i });
    await act(async () => {
      fireEvent.click(copyBtn);
    });

    expect(writeText).toHaveBeenCalledWith("const x = 42;");
    expect(screen.getByRole("button", { name: /code copied/i })).toBeInTheDocument();
  });

  it("blocks unsafe javascript: URLs and renders safe https: links cleanly", () => {
    expect(sanitizeUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeUrl("data:text/html,<script>alert(1)</script>")).toBe("");
    expect(sanitizeUrl("https://console.groq.com")).toBe("https://console.groq.com");

    render(
      <MarkdownRenderer
        content={
          "Safe [Groq](https://console.groq.com) and unsafe [XSS](javascript:alert(1)) and <script>evil()</script>"
        }
      />
    );

    const safeLink = screen.getByRole("link", { name: "Groq" });
    expect(safeLink).toHaveAttribute("href", "https://console.groq.com");
    expect(safeLink).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.queryByRole("link", { name: "XSS" })).toBeNull();
    expect(document.querySelector("script")).toBeNull();
  });

  it("displays Groq provider and GPT-OSS 20B model labels in header and settings", () => {
    render(
      <>
        <ChatHeader
          title="NovaChat"
          providerName="Groq"
          modelName="GPT-OSS 20B"
          sidebarOpen={true}
          onToggleSidebar={() => {}}
        />
        <SettingsDialog
          open={true}
          onOpenChange={() => {}}
          providerName="Groq"
          modelId="openai/gpt-oss-20b"
          modelName="GPT-OSS 20B"
        />
      </>
    );

    expect(screen.getByText(/Groq · GPT-OSS 20B/i)).toBeInTheDocument();
    expect(screen.getByText("AI Provider")).toBeInTheDocument();
    expect(screen.getByText("Groq")).toBeInTheDocument();
    expect(screen.getByText("openai/gpt-oss-20b")).toBeInTheDocument();
  });
});
