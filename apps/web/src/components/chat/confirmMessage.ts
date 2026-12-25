import type { Socket } from "socket.io-client";

type Expected = { chatId: string } | { communityId: string } | { id: string };
type Receipt = { id: string; chatId?: string; communityId?: string; content?: string; type?: string };
type Outcome = "confirmed" | "rejected" | "unknown";

// Only the sender gets message:sent. Edits are broadcast, so also match the message ID.
export function confirmMessage(
  socket: Socket,
  expected: Expected,
  content: string,
  emit: () => void,
  type?: string,
): Promise<Outcome> {
  const event = "id" in expected ? "message:edited" : "message:sent";
  return new Promise((resolve) => {
    const finish = (outcome: Outcome) => {
      clearTimeout(timer);
      socket.off(event, received);
      socket.off("message:error", rejected);
      socket.off("disconnect", unknown);
      resolve(outcome);
    };
    const received = (message: Receipt) => {
      if ("id" in expected && message.id !== expected.id) return;
      if ("chatId" in expected && message.chatId !== expected.chatId) return;
      if ("communityId" in expected && message.communityId !== expected.communityId) return;
      if (type && message.type !== type) return;
      if (message.type === "TEXT" && message.content?.trim() !== content.trim()) return;
      finish("confirmed");
    };
    const unknown = () => finish("unknown");
    const rejected = () => finish("rejected");
    const timer = setTimeout(unknown, 12000);
    socket.on(event, received);
    socket.on("message:error", rejected);
    socket.on("disconnect", unknown);
    try {
      emit();
    } catch {
      unknown();
    }
  });
}
