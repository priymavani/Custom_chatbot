import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

import { AuthModal } from "@/components/auth/AuthModal";
import { LoginForm } from "@/components/auth/LoginForm";
import { SignupForm } from "@/components/auth/SignupForm";
import { AssistantMessage } from "@/components/chat/AssistantMessage";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { ChatInput } from "@/components/chat/ChatInput";
import { EmptyState } from "@/components/chat/EmptyState";
import { SettingsDialog } from "@/components/common/SettingsDialog";
import { CodeBlock } from "@/components/renderers/CodeBlock";
import { MarkdownRenderer, sanitizeUrl } from "@/components/renderers/MarkdownRenderer";
import { Sidebar } from "@/components/sidebar/Sidebar";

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

  it("preserves draft and reopens auth modal when guest limit is reached", () => {
    const onSend = vi.fn();
    const onRequireAuth = vi.fn();
    render(
      <ChatInput
        value="Follow up draft"
        onChange={() => {}}
        onSend={onSend}
        onStop={() => {}}
        guestLimitReached={true}
        onRequireAuth={onRequireAuth}
      />
    );

    expect(
      screen.getByText(/log in to continue chatting and save your conversation/i)
    ).toBeInTheDocument();
    const textarea = screen.getByRole("textbox", { name: /message input/i });
    expect(textarea).toHaveValue("Follow up draft");

    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    expect(onSend).not.toHaveBeenCalled();
    expect(onRequireAuth).toHaveBeenCalledTimes(1);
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

  it("displays NovaChat identity in header, welcome screen, assistant messages, and settings", () => {
    render(
      <>
        <ChatHeader
          title="NovaChat"
          authStatus="authenticated"
          sidebarOpen={true}
          onToggleSidebar={() => {}}
        />
        <EmptyState onSelectPrompt={() => {}} />
        <AssistantMessage
          message={{
            id: "a1",
            role: "assistant",
            status: "completed",
            content: [{ type: "text", text: "I'm NovaChat." }],
          }}
          isBusy={false}
          onRegenerate={() => {}}
        />
        <SettingsDialog
          open={true}
          onOpenChange={() => {}}
          user={{
            id: "u1",
            name: "Priy",
            email: "priy@example.com",
            preferences: { theme: "system", preferredLanguage: "en" },
          }}
          providerName="Groq"
          modelId="openai/gpt-oss-20b"
          modelName="GPT-OSS 20B"
        />
      </>
    );

    // Header should not display provider/model clutter in normal view
    expect(screen.queryByText(/Groq · GPT-OSS 20B/i)).toBeNull();
    expect(screen.getByText(/welcome to novachat/i)).toBeInTheDocument();
    expect(screen.getByText(/I'm NovaChat\./i)).toBeInTheDocument();
    expect(screen.getByText("Priy Mavani")).toBeInTheDocument();
    expect(screen.getByText("Developer settings")).toBeInTheDocument();
  });

  it("validates LoginForm and SignupForm inputs before submission", async () => {
    const { unmount } = render(<LoginForm />);
    fireEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      /please enter both your email address and password/i
    );
    unmount();

    render(<SignupForm />);
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: "Priy" } });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: "priy@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "different123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/passwords do not match/i);
  });

  it("renders AuthModal in login mode by default, allows switching to signup, and supports save opt-out", () => {
    const onSwitchMode = vi.fn();
    const { rerender } = render(
      <AuthModal
        open={true}
        mode="login"
        reason="GUEST_LIMIT_REACHED"
        hasGuestConversation={true}
        onOpenChange={() => {}}
        onSwitchMode={onSwitchMode}
      />
    );

    expect(screen.getByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    const saveCheckbox = screen.getByRole("checkbox", {
      name: /save this conversation to my account/i,
    });
    expect(saveCheckbox).toBeChecked();

    fireEvent.click(saveCheckbox);
    expect(saveCheckbox).not.toBeChecked();
    expect(
      screen.getByText(/temporary guest conversation will not be added to your account/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /sign up/i }));
    expect(onSwitchMode).toHaveBeenCalledWith("signup");

    rerender(
      <AuthModal
        open={true}
        mode="signup"
        reason="GUEST_LIMIT_REACHED"
        hasGuestConversation={true}
        onOpenChange={() => {}}
        onSwitchMode={onSwitchMode}
      />
    );
    expect(screen.getByRole("heading", { name: /create your account/i })).toBeInTheDocument();
  });

  it("renders guest sidebar with Login/Signup buttons and hides authenticated features", () => {
    const onOpenAuthModal = vi.fn();
    render(
      <Sidebar
        authStatus="guest"
        user={null}
        guestUsage={{ requestsUsed: 1, maxRequests: 2, remainingRequests: 1 }}
        conversations={[]}
        archivedConversations={[]}
        pagination={{ page: 1, hasMore: false }}
        activeConversationId={null}
        isLoadingConversations={false}
        isOpen={true}
        onCloseMobile={() => {}}
        onToggleDesktop={() => {}}
        onNewChat={() => {}}
        onSelectConversation={() => {}}
        onOpenAuthModal={onOpenAuthModal}
      />
    );

    expect(screen.getByText(/1 of 2 free messages left/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^search$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^archived$/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(onOpenAuthModal).toHaveBeenCalledWith("login");

    fireEvent.click(screen.getByRole("button", { name: /sign up/i }));
    expect(onOpenAuthModal).toHaveBeenCalledWith("signup");
  });

  it("renders authenticated sidebar with user account info, grouped conversations, and logout button", () => {
    const onLogout = vi.fn();
    render(
      <Sidebar
        authStatus="authenticated"
        user={{ id: "u1", name: "Priy Mavani", email: "priy@example.com" }}
        conversations={[
          {
            id: "c1",
            title: "Pinned Chat",
            isPinned: true,
            lastMessageAt: new Date().toISOString(),
          },
          {
            id: "c2",
            title: "Recent Chat",
            isPinned: false,
            lastMessageAt: new Date().toISOString(),
          },
        ]}
        archivedConversations={[]}
        pagination={{ page: 1, hasMore: false }}
        activeConversationId="c1"
        isLoadingConversations={false}
        isOpen={true}
        onCloseMobile={() => {}}
        onToggleDesktop={() => {}}
        onNewChat={() => {}}
        onSelectConversation={() => {}}
        onRenameConversation={vi.fn()}
        onTogglePinConversation={vi.fn()}
        onArchiveConversation={vi.fn()}
        onDeleteConversation={vi.fn()}
        onLoadMore={() => {}}
        onLoadArchived={vi.fn()}
        onSearchConversations={vi.fn().mockResolvedValue({ conversations: [] })}
        onOpenSettings={() => {}}
        onLogout={onLogout}
      />
    );

    expect(screen.getByText("Priy Mavani")).toBeInTheDocument();
    expect(screen.getByText("Pinned")).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /log out/i }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("renders ChatContainer publicly in guest mode without auto-opening AuthModal", async () => {
    const fetchMock = vi.fn().mockImplementation((url) => {
      if (String(url).includes("/api/guest/session")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            mode: "guest",
            requestsUsed: 0,
            completedResponses: 0,
            maxRequests: 2,
            remainingRequests: 2,
            requiresAuthentication: false,
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ conversation: null, messages: [] }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { ChatContainer } = await import("@/components/chat/ChatContainer");
    await act(async () => {
      render(
        <ChatContainer
          initialUser={null}
          guestEnabled={true}
          guestMaxRequests={2}
          providerName="Groq"
          modelId="openai/gpt-oss-20b"
          modelName="GPT-OSS 20B"
        />
      );
    });

    expect(screen.getByText(/welcome to novachat/i)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    vi.unstubAllGlobals();
  });
});
