import type { Socket } from "socket.io-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmMessage } from "./confirmMessage";

function socketFixture() {
  const handlers = new Map<string, (data?: unknown) => void>();
  const socket = {
    on: (event: string, fn: (data?: unknown) => void) => handlers.set(event, fn),
    off: (event: string) => handlers.delete(event),
  } as unknown as Socket;
  return { socket, handlers };
}

afterEach(() => { vi.useRealTimers(); });

describe("chat delivery confirmation", () => {
  it("listens before emitting and ignores unrelated conversations, content and attachments", async () => {
    const { socket, handlers } = socketFixture();
    const sent = confirmMessage(socket, { chatId: "a" }, "Hi", () => {
      const receive = handlers.get("message:sent")!;
      receive({ chatId: "b", type: "TEXT", content: "Hi" });
      receive({ chatId: "a", type: "TEXT", content: "other" });
      receive({ chatId: "a", type: "IMAGE" });
      expect(handlers.size).toBe(3);
      receive({ chatId: "a", type: "TEXT", content: "Hi" });
    }, "TEXT");
    await expect(sent).resolves.toBe("confirmed");
    expect(handlers.size).toBe(0);
  });

  it("waits for the edited message's own ID", async () => {
    const { socket, handlers } = socketFixture();
    const sent = confirmMessage(socket, { id: "a" }, "Hi", vi.fn());
    handlers.get("message:edited")!({ id: "b" });
    expect(handlers.size).toBe(3);
    handlers.get("message:edited")!({ id: "a" });
    await expect(sent).resolves.toBe("confirmed");
  });

  it.each(["disconnect", "message:error", "timeout"])("cleans up after %s without resending", async (event) => {
    vi.useFakeTimers();
    const { socket, handlers } = socketFixture();
    const emit = vi.fn();
    const sent = confirmMessage(socket, { communityId: "c" }, "Hi", emit);
    if (event === "timeout") vi.advanceTimersByTime(12000);
    else handlers.get(event)!();
    await expect(sent).resolves.toBe(event === "message:error" ? "rejected" : "unknown");
    expect(emit).toHaveBeenCalledOnce();
    expect(handlers.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
