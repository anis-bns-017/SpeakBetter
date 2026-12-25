import type { Chat } from "../../hooks/useChat";

export type SortKey = "recent" | "unread" | "name";

export function conversationName(chat: Chat, me?: string) {
  if (chat.type !== "PRIVATE") return chat.name || "Group Chat";
  return chat.participants?.find((p) => p.userId !== me)?.user?.name || chat.name || "Unknown User";
}

export function searchInbox(chats: Chat[], input: string, me?: string) {
  const terms = input.trim().toLowerCase().split(/\s+/);
  if (!terms[0]) return chats;
  return chats.filter((chat) => {
    const name = conversationName(chat, me).toLowerCase();
    return terms.every((term) => name.includes(term));
  });
}

export function sortInbox(chats: Chat[], sort: SortKey, me?: string) {
  const time = (c: Chat) => Date.parse(c.lastMessageAt || c.messages?.[0]?.createdAt || c.updatedAt) || 0;
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return [...chats].sort((a, b) => {
    if (sort === "name") {
      const order = names.compare(conversationName(a, me), conversationName(b, me));
      if (order) return order;
    }
    if (sort === "unread") {
      const order = (b.unreadCount ?? 0) - (a.unreadCount ?? 0);
      if (order) return order;
    }
    return time(b) - time(a);
  });
}

export function onlineContacts(chats: Chat[], me?: string) {
  const ids = new Set<string>();
  for (const chat of chats) {
    if (chat.isArchived || chat.type !== "PRIVATE") continue;
    for (const person of chat.participants ?? []) {
      if (person.userId !== me && person.isOnline) ids.add(person.userId);
    }
  }
  return ids;
}
