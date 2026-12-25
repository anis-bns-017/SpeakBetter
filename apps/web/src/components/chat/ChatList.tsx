import React, { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../contexts/useAuth";
import {
  apiErrorMessage,
  chatApi,
  isMutedNow,
  useChatPrivacy,
  useUpdateChatState,
  type Chat,
} from "../../hooks/useChat";
import { getDraft, onDraftChange } from "../../lib/chatDrafts";
import { relockChat } from "../../lib/chatUnlock";
import { ChatPinDialog, ReportDialog } from "./ChatDialogs";
import { MUTE_OPTIONS } from "./chatOptions";
import {
  Lock,
  Unlock,
  Bell,
  Timer,
  ArchiveRestore,
  Eraser,
  Users,
  User,
  Image as ImageIcon,
  Mic,
  FileText,
  Sticker,
  MapPin,
  Pin,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  MoreVertical,
  Star,
  StarOff,
  Archive,
  EyeOff,
  Flag,
  MessageCircle,
} from "lucide-react";
import { conversationName } from "./inbox";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { tr, msg } from "../../i18n/core";

interface ChatListProps {
  chats: Chat[];
  selectedChatId?: string;
  onSelectChat: (chatId: string) => void;
  onlineUserIds?: Set<string>;
  /** Pinned section (each chat's own isPinned drives its menu and badge) */
  isPinned?: boolean;
}

function formatRelativeTime(dateStr: string) {
  const date = new Date(dateStr);
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "Yesterday";
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const MEDIA_PREVIEW: Record<
  string,
  { icon: React.ElementType; label: string; color: string }
> = {
  IMAGE: { icon: ImageIcon, label: msg("Photo"), color: "text-blue-500" },
  VIDEO: { icon: ImageIcon, label: msg("Video"), color: "text-red-500" },
  AUDIO: { icon: Mic, label: msg("Audio"), color: "text-purple-500" },
  VOICE_NOTE: { icon: Mic, label: msg("Voice note"), color: "text-indigo-500" },
  FILE: { icon: FileText, label: msg("File"), color: "text-orange-500" },
  GIF: { icon: ImageIcon, label: "GIF", color: "text-pink-500" },
  STICKER: { icon: Sticker, label: msg("Sticker"), color: "text-emerald-500" },
  LOCATION: { icon: MapPin, label: msg("Location"), color: "text-green-500" },
};

// Animation variants
const listItemVariants = {
  hidden: { opacity: 0, x: -20 },
  visible: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 20 },
};

export const ChatList: React.FC<ChatListProps> = ({
  chats,
  selectedChatId,
  onSelectChat,
  onlineUserIds,
}) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const updateState = useUpdateChatState();
  const { data: privacy } = useChatPrivacy();
  const reduced = useReducedMotion();
  const activeRow = useRef<HTMLDivElement>(null);
  const [showContextMenu, setShowContextMenu] = useState<string | null>(null);
  const [muteMenuFor, setMuteMenuFor] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ type: "USER"; id: string; label: string } | null>(null);
  /** Chat to lock once a PIN has been set */
  const [pinSetupFor, setPinSetupFor] = useState<string | null>(null);
  // Re-render "Draft:" previews when a draft changes in the composer
  const [, setDraftVersion] = useState(0);
  useEffect(() => onDraftChange(() => setDraftVersion((v) => v + 1)), []);

  const getOtherParticipant = (chat: Chat) =>
    chat.participants?.find((p) => p.userId !== user?.id)?.user;

  const getMyParticipant = (chat: Chat) =>
    chat.participants?.find((p) => p.userId === user?.id);

  useEffect(() => {
    if (!showContextMenu && !muteMenuFor) return;
    const close = () => {
      setShowContextMenu(null);
      setMuteMenuFor(null);
    };
    const outside = (event: Event) => {
      if (!activeRow.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      activeRow.current?.querySelector<HTMLButtonElement>("[aria-expanded]")?.focus();
      close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [showContextMenu, muteMenuFor]);

  const getChatName = (chat: Chat) => conversationName(chat, user?.id);

  const getChatAvatar = (chat: Chat) => {
    if (chat.type === "PRIVATE") return getOtherParticipant(chat)?.avatarUrl;
    return chat.avatarUrl;
  };

  const isOnline = (chat: Chat) => {
    if (chat.type !== "PRIVATE" || !onlineUserIds) return false;
    const other = getOtherParticipant(chat);
    return other ? onlineUserIds.has(other.id) : false;
  };

  const getUnreadCount = (chat: Chat) => {
    if (chat.unreadCount != null) return chat.unreadCount;
    const lastMsg = chat.messages?.[0];
    if (!lastMsg || lastMsg.senderId === user?.id) return 0;
    const me = getMyParticipant(chat);
    if (!me?.lastReadAt) return 1;
    return new Date(lastMsg.createdAt) > new Date(me.lastReadAt) ? 1 : 0;
  };

  const renderLastMessage = (chat: Chat) => {
    if (chat.isLocked) {
      return (
        <span className="inline-flex items-center gap-1 italic">
          <Lock className="w-3 h-3" /> {" "}{tr("Locked chat")}</span>
      );
    }
    const draft = chat.id !== selectedChatId ? getDraft(chat.id) : "";
    if (draft) {
      return (
        <span className="line-clamp-1">
          <span className="font-semibold text-rose-500">{tr("Draft:")}{" "}</span>
          {draft}
        </span>
      );
    }
    const msg = chat.messages?.[0];
    if (!msg) return <span className="italic">{tr("No messages yet")}</span>;
    if (msg.type === "SYSTEM") return <span className="line-clamp-1 italic">{msg.content}</span>;
    if (msg.isDeleted) return <span className="italic">{tr("Message deleted")}</span>;

    const isOwn = msg.senderId === user?.id;
    const prefix =
      chat.type !== "PRIVATE" && !isOwn
        ? `${msg.sender?.name?.split(" ")[0] || "Someone"}: `
        : isOwn
          ? "You: "
          : "";

    // Message status
    // The server stores the sender's own receipt too, so only count other people
    const readByOthers = msg.readReceipts?.some((r) => r.userId !== msg.senderId) ?? false;
    const statusIcon = isOwn ? (
      readByOthers ? (
        <CheckCheck className="w-3 h-3 text-sky-400 inline-block mr-0.5" />
      ) : msg.delivered ? (
        <CheckCheck className="w-3 h-3 text-slate-400 inline-block mr-0.5" />
      ) : (
        <Check className="w-3 h-3 text-slate-300 inline-block mr-0.5" />
      )
    ) : null;

    if (msg.type === "CORRECTION") {
      return (
        <>
          {statusIcon}
          {prefix}
          <span className="line-clamp-1">✏️ {isOwn ? tr("Sent a correction") : tr("Corrected your message")}</span>
        </>
      );
    }

    if (msg.content) {
      return (
        <>
          {statusIcon}
          <span className="min-w-0 truncate">{prefix}{msg.content}</span>
        </>
      );
    }

    const media = MEDIA_PREVIEW[msg.type] || MEDIA_PREVIEW.FILE;
    const Icon = media.icon;
    return (
      <>
        {statusIcon}
        {prefix}
        <span className="inline-flex items-center gap-1">
          <Icon className={`w-3 h-3 shrink-0 ${media.color}`} />
          {tr(media.label)}
        </span>
      </>
    );
  };

  const handleChatAction = async (action: string, chatId: string) => {
    const chat = chats.find((c) => c.id === chatId);
    if (!chat) return;
    const name = getChatName(chat);
    setShowContextMenu(null);
    try {
      switch (action) {
        case "pin":
          await updateState.mutateAsync({ chatId, isPinned: !chat.isPinned });
          toast.success(`${name} ${chat.isPinned ? "unpinned" : "pinned"}`);
          break;
        case "archive":
          await updateState.mutateAsync({ chatId, isArchived: !chat.isArchived });
          toast.success(`${name} ${chat.isArchived ? "moved back to chats" : "archived"}`);
          break;
        case "mute":
          if (isMutedNow(chat.mutedUntil)) {
            await updateState.mutateAsync({ chatId, mutedUntil: null });
            toast.success(tr("{name} unmuted", { name }));
          } else {
            setMuteMenuFor(chatId);
          }
          break;
        case "lock":
          if (chat.isLocked) {
            relockChat(chatId);
            await updateState.mutateAsync({ chatId, isLocked: false });
            toast.success(tr("{name} unlocked", { name }));
          } else if (!privacy?.hasChatLockPin) {
            setPinSetupFor(chatId);
          } else {
            relockChat(chatId);
            await updateState.mutateAsync({ chatId, isLocked: true });
            toast.success(tr("{name} locked", { name }));
          }
          break;
        case "mark-read":
          await chatApi.markChatRead(chatId);
          queryClient.setQueryData<Chat[]>(["chats"], (old) =>
            old?.map((c) => (c.id === chatId ? { ...c, unreadCount: 0 } : c)),
          );
          toast.success(tr("{name} marked as read", { name }));
          break;
        case "clear":
          if (!window.confirm(`Clear all messages in ${name} for you? Others keep their copy.`)) break;
          await chatApi.clearHistory(chatId);
          queryClient.setQueryData(["messages", chatId], []);
          queryClient.invalidateQueries({ queryKey: ["chats"] });
          toast.success(tr("{name} cleared for you", { name }));
          break;
        case "report": {
          const other = getOtherParticipant(chat);
          if (other) setReportTarget({ type: "USER", id: other.id, label: other.name });
          break;
        }
      }
    } catch (error) {
      toast.error(apiErrorMessage(error, "Something went wrong"));
    }
  };

  const contextMenuItems = (chat: Chat) => [
    { icon: chat.isPinned ? StarOff : Star, label: chat.isPinned ? "Unpin" : "Pin", action: "pin" },
    { icon: chat.isArchived ? ArchiveRestore : Archive, label: chat.isArchived ? "Unarchive" : "Archive", action: "archive" },
    { icon: isMutedNow(chat.mutedUntil) ? Bell : BellOff, label: isMutedNow(chat.mutedUntil) ? "Unmute" : "Mute", action: "mute" },
    { icon: chat.isLocked ? Unlock : Lock, label: chat.isLocked ? "Unlock chat" : "Lock chat", action: "lock" },
    ...((chat.unreadCount ?? 0) > 0 ? [{ icon: EyeOff, label: msg("Mark as read"), action: "mark-read" }] : []),
    { icon: Eraser, label: msg("Clear history"), action: "clear", danger: true },
    ...(chat.type === "PRIVATE" ? [{ icon: Flag, label: msg("Report"), action: "report", danger: true }] : []),
  ];

  if (chats.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", damping: 20 }}
          className="w-16 h-16 rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200 flex items-center justify-center"
        >
          <MessageCircle className="w-7 h-7 text-slate-400" />
        </motion.div>
        <div>
          <p className="text-sm font-semibold text-slate-600">{tr("No conversations")}</p>
          <p className="text-xs text-slate-400 mt-0.5">{tr("Start a new chat to connect")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="px-2 space-y-1">
      <AnimatePresence mode="popLayout">
        {chats.map((chat, index) => {
          const isSelected = selectedChatId === chat.id;
          const avatarUrl = getChatAvatar(chat);
          const name = getChatName(chat);
          const isGroup = chat.type !== "PRIVATE";
          const online = isOnline(chat);
          const unreadCount = getUnreadCount(chat);
          const lastMsg = chat.messages?.[0];
          const unread = unreadCount > 0;
          const isContextOpen = showContextMenu === chat.id;

          // Generate avatar colors
          const avatarColors = [
            "from-indigo-500 to-violet-600",
            "from-pink-500 to-rose-600",
            "from-emerald-500 to-teal-600",
            "from-blue-500 to-cyan-600",
            "from-purple-500 to-pink-600",
            "from-amber-500 to-orange-600",
          ];
          const colorIndex = Array.from(chat.id).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0) % avatarColors.length;

          return (
            <motion.div
              key={chat.id}
              layout
              initial="hidden"
              animate="visible"
              exit="exit"
              variants={listItemVariants}
              transition={{ duration: reduced ? 0 : 0.16, delay: reduced ? 0 : Math.min(index, 5) * 0.015 }}
              ref={isContextOpen || muteMenuFor === chat.id ? activeRow : undefined}
              className="relative"
            >
              <div className={`relative flex items-center gap-3 rounded-xl border py-3 pl-3 pr-10 transition-colors ${
                isSelected
                  ? "border-indigo-200 bg-indigo-50 dark:border-indigo-400/30 dark:bg-indigo-500/15"
                  : "border-transparent hover:bg-slate-50 dark:hover:bg-white/5"
              }`}>
                <button type="button" onClick={() => onSelectChat(chat.id)}
                  aria-label={unread ? tr("{name}, {count} unread", { name, count: unreadCount }) : name}
                  aria-current={isSelected ? "page" : undefined}
                  className="absolute inset-0 z-10 rounded-xl focus-visible:outline-2 focus-visible:outline-indigo-500" />
                {/* Selection Indicator */}
                {isSelected && (
                  <motion.div
                    layoutId="selectedIndicator"
                    className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-10 bg-gradient-to-b from-indigo-500 to-violet-600 rounded-r-full shadow-md shadow-indigo-500/15"
                  />
                )}

                {/* Avatar */}
                <div className="relative shrink-0">
                  <motion.div
                    whileHover={{ scale: 1.05 }}
                    className="relative"
                  >
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={name}
                        className="w-11 h-11 rounded-full object-cover border-2 border-white shadow-sm"
                      />
                    ) : (
                      <div
                        className={`w-11 h-11 rounded-full font-bold text-base flex items-center justify-center bg-gradient-to-br ${avatarColors[colorIndex]} text-white shadow-sm`}
                      >
                        {name.charAt(0).toUpperCase()}
                      </div>
                    )}

                    {/* Chat Type Badge */}
                    <div
                      className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-lg flex items-center justify-center border-2 border-white shadow-sm ${
                        isGroup
                          ? "bg-indigo-100 text-indigo-700 border-indigo-200"
                          : "bg-white text-slate-500 border-slate-200"
                      }`}
                    >
                      {isGroup ? (
                        <Users className="w-2.5 h-2.5" />
                      ) : (
                        <User className="w-2.5 h-2.5" />
                      )}
                    </div>

                    {/* Online Status */}
                    {online && (
                      <motion.span
                        aria-label={tr("Online")}
                        className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white shadow-sm"
                      />
                    )}
                  </motion.div>
                </div>

                {/* Chat Info */}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {chat.isPinned && (
                        <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                      )}
                      <h4
                        className={`font-semibold text-sm truncate ${
                          isSelected
                            ? "text-indigo-950 dark:text-indigo-100"
                            : unread
                              ? "text-slate-900 dark:text-white"
                              : "text-slate-700 dark:text-slate-200"
                        }`}
                      >
                        {name}
                      </h4>
                      {isGroup && (
                        <span className="text-[11px] font-medium text-slate-600 bg-slate-100 dark:text-slate-200 dark:bg-white/10 px-1.5 py-0.5 rounded-full">
                          {chat.participants?.length || 0}
                        </span>
                      )}
                      {isMutedNow(chat.mutedUntil) && (
                        <BellOff className="w-3 h-3 text-slate-300 shrink-0" aria-label={tr("Muted")} />
                      )}
                      {chat.disappearingSeconds ? (
                        <Timer className="w-3 h-3 text-indigo-300 shrink-0" aria-label={tr("Disappearing messages on")} />
                      ) : null}
                      {chat.isLocked && <Lock className="w-3 h-3 text-slate-300 shrink-0" aria-label={tr("Locked")} />}
                    </div>
                    {lastMsg && (
                      <motion.span
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className={`text-[11px] shrink-0 flex items-center gap-1 ${
                          unread
                            ? "text-indigo-600 font-semibold"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        <Clock className="w-2.5 h-2.5 opacity-50" />
                        {formatRelativeTime(lastMsg.createdAt)}
                      </motion.span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`min-w-0 text-xs truncate flex-1 flex items-center gap-0.5 ${
                        unread
                          ? "text-slate-800 font-medium dark:text-slate-100"
                          : isSelected
                            ? "text-indigo-700 font-medium dark:text-indigo-200"
                            : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {renderLastMessage(chat)}
                    </div>

                    {/* Unread Badge */}
                    {unreadCount > 0 && (
                      <motion.div
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="shrink-0"
                      >
                        {unreadCount > 1 ? (
                          <span className="px-1.5 py-0.5 text-[11px] font-bold text-white bg-gradient-to-r from-indigo-600 to-violet-600 rounded-full min-w-[1.25rem] text-center shadow-md shadow-indigo-500/15">
                            {unreadCount > 99 ? "99+" : unreadCount}
                          </span>
                        ) : (
                          <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 block shadow-md shadow-indigo-500/15" />
                        )}
                      </motion.div>
                    )}
                  </div>
                </div>

                {/* Context Menu Trigger */}
                <button
                  type="button"
                  aria-label={tr("Actions for {name}", { name })}
                  aria-expanded={isContextOpen || muteMenuFor === chat.id}
                  onClick={() => {
                    setMuteMenuFor(null);
                    setShowContextMenu(isContextOpen || muteMenuFor === chat.id ? null : chat.id);
                  }}
                  className="absolute right-0.5 top-1/2 z-10 flex h-10 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 focus-visible:ring-2 focus-visible:ring-indigo-400 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </div>

                {/* Context Menu */}
                <AnimatePresence>
                  {isContextOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.9, y: -5 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.9, y: -5 }}
                      transition={{ type: "spring", damping: 20 }}
                      className="relative mt-1 mx-1 bg-white dark:bg-panel backdrop-blur-xl rounded-2xl border border-line/80 shadow-sm overflow-hidden"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="grid grid-cols-2 gap-1 p-1.5">
                        {contextMenuItems(chat).map((item) => (
                          <motion.button
                            key={item.action}
                            whileHover={{ x: 4 }}
                            onClick={() => void handleChatAction(item.action, chat.id)}
                            className={`flex items-center gap-2 w-full rounded-lg px-2 py-2.5 text-left text-xs font-medium transition-colors ${
                              item.danger
                                ? "text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
                                : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/10"
                            }`}
                          >
                            <item.icon className={`w-3.5 h-3.5 ${item.danger ? "text-red-400" : "text-slate-400"}`} />
                            {tr(item.label)}
                          </motion.button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Mute duration picker */}
                <AnimatePresence>
                  {muteMenuFor === chat.id && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.9, y: -5 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.9, y: -5 }}
                      className="relative mt-1 mx-1 bg-white dark:bg-panel backdrop-blur-xl rounded-2xl border border-line/80 shadow-sm overflow-hidden py-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <p className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{tr("Mute for")}</p>
                      {MUTE_OPTIONS.map((o) => (
                        <button
                          key={o.label}
                          type="button"
                          onClick={() => {
                            updateState.mutate({ chatId: chat.id, mutedUntil: o.value() });
                            toast.success(tr("{name} muted", { name }));
                            setMuteMenuFor(null);
                          }}
                          className="block w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/10"
                        >
                          {tr(o.label)}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
            </motion.div>
          );
        })}
      </AnimatePresence>

      <AnimatePresence>
        {pinSetupFor && (
          <ChatPinDialog
            hasPin={false}
            onClose={() => setPinSetupFor(null)}
            onSaved={() => {
              updateState.mutate({ chatId: pinSetupFor, isLocked: true });
              toast.success(tr("Chat locked"));
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {reportTarget && <ReportDialog target={reportTarget} onClose={() => setReportTarget(null)} />}
      </AnimatePresence>
    </div>
  );
};