import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatPage } from "../../pages/ChatPage";
import { type Chat } from "../../hooks/useChat";
import { MessageInput } from "./MessageInput";
import { getDraft } from "../../lib/chatDrafts";
import { onlineContacts, searchInbox, sortInbox } from "./inbox";

const state = vi.hoisted(() => ({
  chats: [] as Chat[], error: false, refetch: vi.fn(), update: vi.fn(),
}));
vi.mock("../../contexts/useAuth", () => ({ useAuth: () => ({ user: { id: "me", name: "Taylor" } }) }));
vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ resolved: "light" }) }));
vi.mock("../../hooks/useChooseTheme", () => ({ useChooseTheme: () => vi.fn() }));
vi.mock("../../lib/api/client", () => ({ apiClient: {} }));
vi.mock("../../hooks/useChat", () => ({
  useChats: () => ({ data: state.chats, isError: state.error, refetch: state.refetch }),
  useChatPrivacy: () => ({}),
  useUpdateChatState: () => ({ mutateAsync: state.update }),
  isMutedNow: () => false,
  chatApi: {},
}));
vi.mock("./ChatDialogs", () => ({ ChatPrivacyDialog: () => null, ScheduleDialog: () => null,
  ChatPinDialog: () => null, ReportDialog: () => null }));
vi.mock("./ChatWindow", () => ({ ChatWindow: ({ chatId }: { chatId: string }) => <div>Opened {chatId}</div> }));

const direct = (id: string, name: string, day: number, unreadCount = 0): Chat => ({
  id, type: "PRIVATE", unreadCount, updatedAt: new Date(2026, 1, day).toISOString(),
  participants: ["me", id].map((userId) => ({
    userId, role: "MEMBER", joinedAt: "", isOnline: true,
    user: { id: userId, name: userId === "me" ? "Taylor" : name, email: "" },
  })),
});
function inbox() {
  return render(<MemoryRouter initialEntries={["/chat"]}>
    <QueryClientProvider client={new QueryClient()}><ChatPage /></QueryClientProvider>
  </MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  state.error = false;
  state.chats = [direct("z", "Zara", 3), direct("a", "Alex Kim", 1, 2), direct("b", "Ben", 2, 5)];
});
afterEach(() => { vi.useRealTimers(); });

describe("conversation inbox", () => {
  it("sorts by the displayed name, unread count or activity without changing cached data", () => {
    const ids = (rows: Chat[]) => rows.map((row) => row.id).join("");
    expect(ids(sortInbox(state.chats, "name", "me"))).toBe("abz");
    expect(ids(sortInbox(state.chats, "unread", "me"))).toBe("baz");
    expect(ids(sortInbox(state.chats, "recent", "me"))).toBe("zba");
    expect(ids(state.chats)).toBe("zab");
  });

  it("normalizes names and excludes the current user and archived contacts from presence", () => {
    state.chats[0].isArchived = true;
    expect(searchInbox(state.chats, "  KIM   alEX ", "me").map((c) => c.id)).toEqual(["a"]);
    expect(onlineContacts(state.chats, "me")).toEqual(new Set(["a", "b"]));
  });

  it("keeps the requested order through the list and opens the top search result", () => {
    inbox();
    fireEvent.click(screen.getByRole("button", { name: "Sort conversations" }));
    fireEvent.click(screen.getByText("Name (A–Z)"));
    const actions = screen.getAllByRole("button", { name: /^Actions for/ });
    expect(actions[0]).toHaveAccessibleName("Actions for Alex Kim");
    const search = screen.getByRole("textbox");
    fireEvent.change(search, { target: { value: "  kim " } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByText("Opened a")).toBeInTheDocument();
  });

  it("offers actions without hover, supports Escape and pins without opening the conversation", async () => {
    inbox();
    const menu = screen.getByRole("button", { name: "Actions for Zara" });
    fireEvent.click(menu);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(menu).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(menu);
    fireEvent.click(screen.getByRole("button", { name: "Pin" }));
    await waitFor(() => expect(state.update).toHaveBeenCalledWith({ chatId: "z", isPinned: true }));
    expect(screen.queryByText("Opened z")).toBeNull();
  });

  it("offers a retry when conversations fail to load", () => {
    state.chats = [];
    state.error = true;
    inbox();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(state.refetch).toHaveBeenCalledOnce();
  });
});

describe("composer", () => {
  it("keeps failed drafts, ignores composition and repeats, then clears on success", async () => {
    const send = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<MessageInput onSend={send} draftKey="room" />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Hello" } });
    for (const options of [{ isComposing: true }, { repeat: true }, { shiftKey: true }]) {
      fireEvent.keyDown(input, { key: "Enter", ...options });
    }
    expect(send).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
    expect(input).toHaveValue("Hello");
    expect(getDraft("room")).toBe("Hello");
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
    expect(input).toHaveValue("");
    expect(getDraft("room")).toBe("");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("stops typing after a single key and on unmount", () => {
    vi.useFakeTimers();
    const typing = vi.fn();
    const { unmount } = render(<MessageInput onSend={vi.fn()} onTyping={typing} />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "a" } });
    act(() => vi.advanceTimersByTime(2000));
    expect(typing.mock.calls).toEqual([[true], [false]]);
    fireEvent.change(input, { target: { value: "ab" } });
    unmount();
    expect(typing.mock.calls).toEqual([[true], [false], [true], [false]]);
  });
});
