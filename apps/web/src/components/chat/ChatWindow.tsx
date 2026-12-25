import { confirmMessage } from "./confirmMessage";
import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import {
  useMessages,
  useCommunityMessages,
  useSendMessage,
  useSendCommunityMessage,
  useChat,
  useChatSocket,
  useDeleteMessage,
  useEditMessage,
  usePinMessage,
  useScheduledMessages,
  chatApi,
  apiErrorMessage,
  patchMessage,
  removeMessagesFromCaches,
  isMutedNow,
  type Message,
} from "../../hooks/useChat";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../contexts/useAuth";
import { MessageBubble } from "./MessageBubble";
import { MessageInput, type MessageInputHandle, type SendExtra } from "./MessageInput";
import { CorrectionComposer } from "./CorrectionCard";
import { ChatInfoPanel } from "./ChatInfoPanel";
import {
  ChatLockGate,
  ChatPrivacyDialog,
  ForwardDialog,
  MessageInfoDialog,
  ReportDialog,
} from "./ChatDialogs";
import { disappearingLabel } from "./chatOptions";
import { isChatUnlocked, unlockChat } from "../../lib/chatUnlock";
import {
  Reply,
  X,
  Loader2,
  MoreVertical,
  Search,
  Pin,
  PinOff,
  Phone,
  Video,
  ChevronDown,
  ChevronUp,
  Copy,
  Trash2,
  Edit,
  Flag,
  Forward,
  MessageCircle,
  Check,
  ArrowLeft,
  Clock,
  Bookmark,
  BookmarkX,
  Info,
  Lock,
  Timer,
  BellOff,
  CalendarClock,
  UploadCloud,
  EyeOff,
  CheckSquare,
} from "lucide-react";
import { toast } from "sonner";
import { format, isToday, isYesterday, formatDistanceToNowStrict } from "date-fns";
import { motion, AnimatePresence, LayoutGroup } from "framer-motion";
import { WordLookup, readSelection, type WordSelection } from "./WordLookup";
import { tr, msg } from "../../i18n/core";
import { useDirectCall } from "../calls/DirectCallProvider";
import { CallHistoryLine, type CallHistory } from "../calls/CallHistoryLine";
import { API_URL } from "../../lib/api/serverUrl";

/** Openers for an empty conversation — friendly, easy, good English practice */
const CONVERSATION_STARTERS = [
  "👋 Hi! Nice to meet you. Where are you from?",
  "What do you like to do on weekends?",
  "Could you help me practise my English? Feel free to correct me!",
];

interface ChatWindowProps {
  chatId?: string;
  communityId?: string;
  onBack?: () => void;
}

// ─── Styled Components ─────────────────────────────────────────────


export const ChatWindow: React.FC<ChatWindowProps> = ({
  chatId,
  communityId,
  onBack,
}) => {
  const { user } = useAuth();
  const isCommunity = !!communityId;
  const targetId = chatId || communityId || "";

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  /** Partner's message being corrected (inline correction composer) */
  const [correcting, setCorrecting] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Message[]>([]);
  const [searchIndex, setSearchIndex] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [showMessageActions, setShowMessageActions] = useState<string | null>(
    null,
  );
  const [selectedMessages, setSelectedMessages] = useState<Set<string>>(
    new Set(),
  );
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [, setIsHovering] = useState(false);
  // Premium features
  const [forwardIds, setForwardIds] = useState<string[] | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ type: "USER" | "MESSAGE"; id: string; label: string } | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [unlocked, setUnlocked] = useState(() => (chatId ? isChatUnlocked(chatId) : true));
  const [isDragging, setIsDragging] = useState(false);
  const [showScheduled, setShowScheduled] = useState(false);
  /** Message briefly highlighted after jumping to it */
  const [flashId, setFlashId] = useState<string | null>(null);
  const inputRef = useRef<MessageInputHandle>(null);
  const dragDepthRef = useRef(0);
  const queryClient = useQueryClient();

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const lastReadIdRef = useRef<string | null>(null);
  const searchHighlightRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);

  const { data: chat } = useChat(chatId || "");
  const {
    data: chatMessages,
    isLoading: isLoadingChat,
    isError: failedChat,
    refetch: retryChat,
    fetchNextPage,
    hasNextPage,
  } = useMessages(chatId || "");
  const {
    data: communityMessages,
    isLoading: isLoadingCommunity,
    isError: failedCommunity,
    refetch: retryCommunity,
    fetchNextPage: fetchNextCommunityPage,
    hasNextPage: hasNextCommunityPage,
  } = useCommunityMessages(communityId || "");

  const rawMessages = isCommunity ? communityMessages : chatMessages;
  const isLoading = isCommunity ? isLoadingCommunity : isLoadingChat;
  const hasMore = isCommunity ? hasNextCommunityPage : hasNextPage;

  const messages = useMemo(() => {
    if (!rawMessages?.length) return [];
    return [...rawMessages].sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
  }, [rawMessages]);

  const sendMessageRest = useSendMessage();
  const sendCommunityMessageRest = useSendCommunityMessage();
  const deleteMessageMutation = useDeleteMessage();
  const editMessageMutation = useEditMessage();
  const pinMessageMutation = usePinMessage();

  useEffect(() => {
    isNearBottomRef.current = isNearBottom;
  }, [isNearBottom]);

  const onNewMessage = useCallback(() => {
    if (isNearBottomRef.current) {
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      });
    }
  }, []);

  const socketOptions = useMemo(() => ({ onNewMessage }), [onNewMessage]);

  const {
    socket,
    isConnected,
    typingUsers,
    onlineUsers,
    sendMessage: sendSocketMessage,
    sendTyping,
    emitRead,
    deleteMessage: deleteSocketMessage,
    editMessage: editSocketMessage,
    pinMessage: pinSocketMessage,
    acceptCorrection,
  } = useChatSocket(targetId, user?.id || "", socketOptions);

  const chatName = useMemo(() => {
    if (isCommunity) return "Community Chat";
    if (!chat) return "Loading…";
    if (chat.type === "PRIVATE") {
      const other = chat.participants.find((p) => p.userId !== user?.id)?.user;
      return other?.name || "Unknown";
    }
    return chat.name || "Group Chat";
  }, [chat, isCommunity, user?.id]);

  const chatAvatar = useMemo(() => {
    if (isCommunity || !chat) return null;
    if (chat.type === "PRIVATE") {
      return chat.participants.find((p) => p.userId !== user?.id)?.user
        ?.avatarUrl;
    }
    return chat.avatarUrl;
  }, [chat, isCommunity, user?.id]);

  const otherUser =
    !isCommunity && chat?.type === "PRIVATE"
      ? chat.participants.find((p) => p.userId !== user?.id)?.user
      : null;
  const isOnline = otherUser ? onlineUsers.has(otherUser.id) : false;
  const isGroup = !isCommunity && chat?.type !== "PRIVATE";

  // Voice and video calls with the other person of a private chat
  const calls = useDirectCall();
  const startCall = (kind: "AUDIO" | "VIDEO") => {
    if (!calls || !chatId || !otherUser) return;
    void calls.startCall(chatId, kind, { id: otherUser.id, name: otherUser.name || tr("Someone"), avatarUrl: otherUser.avatarUrl ?? null });
  };

  /** "Last seen 5 minutes ago" from the partner's profile (updated when they disconnect) */
  const lastSeenText = useMemo(() => {
    const lastActive = (otherUser as { profile?: { lastActive?: string } } | null | undefined)?.profile?.lastActive;
    if (!lastActive) return "Last seen recently";
    const date = new Date(lastActive);
    if (Number.isNaN(date.getTime())) return "Last seen recently";
    if (Date.now() - date.getTime() < 60_000) return "Last seen just now";
    return `Last seen ${formatDistanceToNowStrict(date, { addSuffix: true })}`;
  }, [otherUser]);

  /** Locked chat that hasn't been opened with the PIN in this tab yet */
  const isLocked = !isCommunity && !!chat?.isLocked && !unlocked;
  const isMutedChat = isMutedNow(chat?.mutedUntil);
  const { data: scheduled = [] } = useScheduledMessages(isCommunity ? "" : chatId || "");

  /** Group members I can @mention */
  const mentionCandidates = useMemo(
    () =>
      isGroup && chat
        ? chat.participants
            .filter((p) => p.userId !== user?.id && p.user?.name)
            .map((p) => ({ id: p.userId, name: p.user.name }))
        : undefined,
    [isGroup, chat, user?.id],
  );

  // Select a word or phrase in a message → dictionary, pronunciation, save to flashcards
  const [lookup, setLookup] = useState<WordSelection | null>(null);
  const handleSelectionEnd = useCallback(() => {
    // Let the browser finish updating the selection first
    window.setTimeout(() => {
      const next = readSelection(messagesContainerRef.current);
      if (next) setLookup(next);
    }, 0);
  }, []);

  useEffect(() => {
    if (!searchQuery.trim() || !messages) {
      setSearchResults([]);
      setSearchIndex(0);
      return;
    }
    const q = searchQuery.toLowerCase();
    setSearchResults(
      messages.filter((m) => m.content?.toLowerCase().includes(q)),
    );
    setSearchIndex(0);
  }, [searchQuery, messages]);

  useEffect(() => {
    if (searchResults.length === 0 || !searchHighlightRef.current) return;
    searchHighlightRef.current.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [searchIndex, searchResults]);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  useEffect(() => {
    if (!messages.length) return;
    if (isNearBottom) scrollToBottom(messages.length > 5);
  }, [messages.length, isNearBottom, scrollToBottom]);

  useEffect(() => {
    // A locked chat isn't "read" until it's opened with the PIN
    if (!messages?.length || !user?.id || isLocked) return;
    const last = messages[messages.length - 1];
    if (last.senderId === user.id || lastReadIdRef.current === last.id) return;
    lastReadIdRef.current = last.id;
    emitRead?.(last.id);
  }, [messages, user?.id, emitRead, isLocked]);

  const handleScroll = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    const nearBottom = scrollHeight - scrollTop - clientHeight < 100;
    setIsNearBottom(nearBottom);
    setShowScrollButton(!nearBottom);

    if (scrollTop < 80 && hasMore && !isLoadingMore) {
      setIsLoadingMore(true);
      const prevHeight = scrollHeight;
      const promise = isCommunity ? fetchNextCommunityPage() : fetchNextPage();
      Promise.resolve(promise)
        .then(() => {
          requestAnimationFrame(() => {
            if (messagesContainerRef.current) {
              const newHeight = messagesContainerRef.current.scrollHeight;
              messagesContainerRef.current.scrollTop = newHeight - prevHeight;
            }
          });
        })
        .finally(() => setIsLoadingMore(false));
    }
  }, [
    hasMore,
    isLoadingMore,
    isCommunity,
    fetchNextPage,
    fetchNextCommunityPage,
  ]);

  const handleSend = useCallback(
    async (
      content: string,
      type?: string,
      mediaUrl?: string,
      fileUrl?: string,
      extra?: SendExtra,
    ) => {
      const trimmed = content.trim();
      if (!trimmed && !mediaUrl && !fileUrl) return;

      const confirmed = (outcome: Awaited<ReturnType<typeof confirmMessage>>) => {
        if (outcome === "unknown") {
          toast.warning(tr("Delivery unconfirmed. Check the conversation before retrying."));
        }
        return outcome === "confirmed";
      };

      if (editingMessage) {
        try {
          if (socket?.connected && isConnected) {
            const outcome = await confirmMessage(socket, { id: editingMessage.id }, trimmed,
              () => editSocketMessage(editingMessage.id, trimmed));
            if (!confirmed(outcome)) return false;
          } else {
            await editMessageMutation.mutateAsync({
              messageId: editingMessage.id,
              content: trimmed,
            });
          }
          toast.success(tr("Message updated ✨"), { id: "chat-edit-ok" });
        } catch {
          toast.error(tr("Failed to update message"), { id: "chat-edit-failed" });
          return false;
        }
        setEditingMessage(null);
        setReplyTo(null);
        return true;
      }

      const payload = {
        content: trimmed,
        type: type || "TEXT",
        mediaUrl,
        fileUrl,
        replyToId: replyTo?.id,
        // Voice notes keep their recorded length so the player can show it
        ...(extra?.duration ? { metadata: { duration: extra.duration } } : {}),
        // Files keep their name / size / type so the bubble can show them
        ...(type === "FILE" && extra?.fileName
          ? {
              metadata: {
                fileName: extra.fileName,
                fileSize: extra.fileSize,
                mimeType: extra.mimeType,
              },
            }
          : {}),
        ...(extra?.isViewOnce ? { isViewOnce: true } : {}),
        ...(extra?.attachments?.length ? { attachments: extra.attachments } : {}),
      };

      try {
        if (socket?.connected && isConnected) {
          const destination = isCommunity ? { communityId: communityId! } : { chatId: chatId! };
          const outcome = await confirmMessage(socket, destination, trimmed,
            () => sendSocketMessage({ ...destination, ...payload }), payload.type);
          if (!confirmed(outcome)) return false;
        } else if (isCommunity) {
          await sendCommunityMessageRest.mutateAsync({
            communityId: communityId!,
            ...payload,
          });
        } else {
          await sendMessageRest.mutateAsync({ chatId: chatId!, ...payload });
        }
      } catch {
        toast.error(tr("Failed to send message"), { id: "chat-send-failed" });
        return false;
      }

      setReplyTo(null);
      setEditingMessage(null);
      setTimeout(() => scrollToBottom(true), 50);
      return true;
    },
    [
      editingMessage,
      socket,
      isConnected,
      editSocketMessage,
      editMessageMutation,
      replyTo?.id,
      isCommunity,
      communityId,
      chatId,
      sendSocketMessage,
      sendCommunityMessageRest,
      sendMessageRest,
      scrollToBottom,
    ],
  );

  const handleVoiceBlob = useCallback(
    async (blob: Blob, duration: number) => {
      if (!blob || blob.size === 0) {
        toast.error(tr("Empty recording"));
        return;
      }
      if (blob.size > 5 * 1024 * 1024) {
        toast.error(tr("Voice message too large (max 5MB)"));
        return;
      }

      try {
        const formData = new FormData();
        formData.append("file", blob, `voice-${Date.now()}.webm`);

        const uploadRes = await fetch(
          `${API_URL}/voice/upload-audio`,
          {
            method: "POST",
            credentials: "include",
            body: formData,
          },
        );

        if (!uploadRes.ok) {
          const errorData = await uploadRes.json().catch(() => ({}));
          throw new Error(errorData.message || "Upload failed");
        }

        const uploadData = await uploadRes.json();
        const mediaUrl = uploadData.url;
        if (!mediaUrl) throw new Error("Upload response missing url");

        const payload = {
          content: "",
          type: "VOICE_NOTE" as const,
          mediaUrl,
          fileUrl: mediaUrl,
          duration: Math.max(1, Math.floor(duration || 1)),
          replyToId: replyTo?.id,
        };

        if (socket?.connected) {
          sendSocketMessage(
            isCommunity ? { communityId, ...payload } : { chatId, ...payload },
          );
        } else if (isCommunity) {
          await sendCommunityMessageRest.mutateAsync({
            communityId: communityId!,
            ...payload,
          });
        } else {
          await sendMessageRest.mutateAsync({ chatId: chatId!, ...payload });
        }

        toast.success(tr("Voice message sent 🎙️"));
        setReplyTo(null);
        setTimeout(() => scrollToBottom(true), 50);
      } catch (err: unknown) {
        console.error("Voice upload error:", err);
        toast.error(
          err instanceof Error ? err.message : tr("Failed to send voice message"),
          { id: "chat-send-failed" },
        );
      }
    },
    [
      socket,
      sendSocketMessage,
      isCommunity,
      communityId,
      chatId,
      replyTo?.id,
      sendCommunityMessageRest,
      sendMessageRest,
      scrollToBottom,
    ],
  );

  const handleDelete = useCallback(
    (id: string) => {
      if (socket?.connected) deleteSocketMessage(id);
      else deleteMessageMutation.mutate(id);
      setShowMessageActions(null);
      setSelectedMessages((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
    [socket, deleteSocketMessage, deleteMessageMutation],
  );

  const handlePin = useCallback(
    (id: string, pinned: boolean) => {
      if (socket?.connected) pinSocketMessage(id, pinned);
      else pinMessageMutation.mutate({ messageId: id, pinned });
      setShowMessageActions(null);
    },
    [socket, pinSocketMessage, pinMessageMutation],
  );

  const handleReact = useCallback(
    (id: string, emoji: string) => {
      if (socket?.connected) {
        socket.emit("reaction:add", { messageId: id, emoji });
      }
      setShowMessageActions(null);
    },
    [socket],
  );

  const handleCopy = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
    toast.success(tr("Copied to clipboard 📋"));
    setShowMessageActions(null);
  }, []);

  const handleToggleSave = useCallback(
    async (message: Message) => {
      const saved = !message.isSaved;
      patchMessage(queryClient, message.id, { isSaved: saved });
      setShowMessageActions(null);
      try {
        await chatApi.saveMessage(message.id, saved);
        queryClient.invalidateQueries({ queryKey: ["chat-gallery", chatId, "saved"] });
        toast.success(saved ? tr("Saved — find it in Chat info → Saved") : tr("Removed from saved"));
      } catch (error) {
        patchMessage(queryClient, message.id, { isSaved: !saved });
        toast.error(apiErrorMessage(error, "Couldn't update saved messages"));
      }
    },
    [queryClient, chatId],
  );

  /** Delete for me: gone from my view only */
  const handleDeleteForMe = useCallback(
    async (ids: string[]) => {
      setShowMessageActions(null);
      try {
        const { data } = await chatApi.hideMessages(ids);
        removeMessagesFromCaches(queryClient, data.messageIds);
        queryClient.invalidateQueries({ queryKey: ["chats"] });
        toast.success(ids.length > 1 ? tr("Deleted {ids} messages for you", { ids: ids.length }) : tr("Deleted for you"));
      } catch (error) {
        toast.error(apiErrorMessage(error, "Couldn't delete"));
      }
    },
    [queryClient],
  );

  const handleSchedule = useCallback(
    async (content: string, sendAt: Date) => {
      if (!chatId) return false;
      try {
        await chatApi.scheduleMessage(chatId, {
          content,
          sendAt: sendAt.toISOString(),
          ...(replyTo?.id ? { replyToId: replyTo.id } : {}),
        });
        queryClient.invalidateQueries({ queryKey: ["scheduled", chatId] });
        setReplyTo(null);
        toast.success(tr("Scheduled for {value}", { value: format(sendAt, "EEE, MMM d 'at' HH:mm") }));
        return true;
      } catch (error) {
        toast.error(apiErrorMessage(error, "Couldn't schedule the message"));
        return false;
      }
    },
    [chatId, replyTo?.id, queryClient],
  );

  const cancelScheduled = useCallback(
    async (id: string) => {
      try {
        await chatApi.cancelScheduled(id);
        queryClient.invalidateQueries({ queryKey: ["scheduled", chatId] });
        toast.success(tr("Scheduled message cancelled"));
      } catch (error) {
        toast.error(apiErrorMessage(error, "Couldn't cancel"));
      }
    },
    [queryClient, chatId],
  );

  /** Scroll to a message (from Saved / Media) and flash it */
  const jumpToMessage = useCallback((messageId: string) => {
    setShowInfo(false);
    window.setTimeout(() => {
      const el = messagesContainerRef.current?.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`);
      if (!el) {
        toast.info(tr("That message is further back — scroll up to load older messages"));
        return;
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setFlashId(messageId);
      window.setTimeout(() => setFlashId(null), 1600);
    }, 250);
  }, []);

  // Drop files anywhere on the chat to attach them
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e) || isLocked) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (hasFiles(e) && !isLocked) e.preventDefault();
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (!dragDepthRef.current) setIsDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e) || isLocked) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      inputRef.current?.addFiles(Array.from(e.dataTransfer.files));
    },
  };

  const handleTyping = useCallback(
    (typing: boolean) => {
      sendTyping?.(typing, targetId, isCommunity);
    },
    [sendTyping, targetId, isCommunity],
  );

  const toggleSelection = useCallback((id: string) => {
    setSelectedMessages((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const exitSelection = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedMessages(new Set());
  }, []);

  const selectedList = useMemo(
    () => messages.filter((m) => selectedMessages.has(m.id)),
    [messages, selectedMessages],
  );

  const formatDateLabel = (date: Date) => {
    if (isToday(date)) return "Today";
    if (isYesterday(date)) return "Yesterday";
    return format(date, "EEEE, MMM d");
  };

  // ─── Message Context Menu ────────────────────────────────────────

  const MessageContextMenu = ({
    message,
    onClose,
  }: {
    message: Message;
    onClose: () => void;
  }) => {
    const isOwn = message.senderId === user?.id;
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: -8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: -8 }}
        transition={{ type: "spring", damping: 25, stiffness: 400 }}
        className="absolute right-3 top-2 z-50 w-56 overflow-hidden rounded-2xl border border-white/20 bg-white/95 shadow-2xl backdrop-blur-xl"
      >
        <div className="flex items-center justify-around gap-0.5 border-b border-slate-100/60 px-2 py-2.5">
          {["❤️", "👍", "😂", "😮", "😢"].map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                handleReact(message.id, emoji);
                onClose();
              }}
              className="rounded-xl p-2 text-lg transition-all hover:scale-125 hover:bg-slate-50/80"
            >
              {emoji}
            </button>
          ))}
        </div>
        <div className="py-1.5">
          <MenuItem
            icon={<Reply className="h-4 w-4" />}
            label={tr("Reply")}
            onClick={() => {
              setReplyTo(message);
              onClose();
            }}
          />
          {message.content && !message.isViewOnce && (
            <MenuItem
              icon={<Copy className="h-4 w-4" />}
              label={tr("Copy text")}
              onClick={() => handleCopy(message.content!)}
            />
          )}
          {!isCommunity && !message.isViewOnce && (
            <MenuItem
              icon={<Forward className="h-4 w-4" />}
              label={tr("Forward")}
              onClick={() => {
                setForwardIds([message.id]);
                onClose();
              }}
            />
          )}
          {!isCommunity && (
            <MenuItem
              icon={message.isSaved ? <BookmarkX className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
              label={message.isSaved ? tr("Remove from saved") : tr("Save message")}
              onClick={() => handleToggleSave(message)}
            />
          )}
          {isOwn && !isCommunity && (
            <MenuItem
              icon={<Info className="h-4 w-4" />}
              label={tr("Message info")}
              onClick={() => {
                setInfoMessageId(message.id);
                onClose();
              }}
            />
          )}
          <MenuItem
            icon={<CheckSquare className="h-4 w-4" />}
            label={tr("Select")}
            onClick={() => {
              setIsSelectionMode(true);
              setSelectedMessages(new Set([message.id]));
              onClose();
            }}
          />
          {isOwn && (
            <>
              <div className="my-1.5 border-t border-slate-100/60" />
              {message.type === "TEXT" && (
                <MenuItem
                  icon={<Edit className="h-4 w-4" />}
                  label={tr("Edit")}
                  onClick={() => {
                    setEditingMessage(message);
                    setReplyTo(null);
                    onClose();
                  }}
                />
              )}
              <MenuItem
                icon={
                  message.isPinned ? (
                    <PinOff className="h-4 w-4" />
                  ) : (
                    <Pin className="h-4 w-4" />
                  )
                }
                label={message.isPinned ? tr("Unpin") : tr("Pin")}
                onClick={() => handlePin(message.id, !message.isPinned)}
              />
            </>
          )}
          <div className="my-1.5 border-t border-slate-100/60" />
          {!isCommunity && (
            <MenuItem
              icon={<EyeOff className="h-4 w-4" />}
              label={tr("Delete for me")}
              danger
              onClick={() => handleDeleteForMe([message.id])}
            />
          )}
          {isOwn && (
            <MenuItem
              icon={<Trash2 className="h-4 w-4" />}
              label={tr("Delete for everyone")}
              danger
              onClick={() => handleDelete(message.id)}
            />
          )}
          {!isOwn && !isCommunity && (
            <MenuItem
              icon={<Flag className="h-4 w-4" />}
              label={tr("Report")}
              danger
              onClick={() => {
                setReportTarget({ type: "MESSAGE", id: message.id, label: msg("message") });
                onClose();
              }}
            />
          )}
        </div>
      </motion.div>
    );
  };

  const MenuItem = ({
    icon,
    label,
    onClick,
    danger,
  }: {
    icon: React.ReactNode;
    label: string;
    onClick: () => void;
    danger?: boolean;
  }) => (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-4 py-2.5 text-[13px] transition-all ${
        danger
          ? "text-red-600 hover:bg-red-50/60"
          : "text-slate-700 hover:bg-slate-50/60"
      }`}
    >
      <span className="opacity-70">{icon}</span>
      {tr(label)}
    </button>
  );

  if (!rawMessages && (isCommunity ? failedCommunity : failedChat)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center text-slate-700 dark:text-slate-200">
        <p role="alert">{tr("Couldn’t load messages.")}</p>
        <button className="rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white"
          onClick={() => void (isCommunity ? retryCommunity() : retryChat())}>{tr("Try again")}</button>
        {onBack && <button onClick={onBack} className="p-2 text-sm underline">{tr("Back to conversations")}</button>}
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100/80">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
        >
          <Loader2 className="h-8 w-8 text-indigo-500" />
        </motion.div>
        <p className="mt-4 text-sm font-medium text-slate-400">
          {tr("Loading conversation…")}</p>
        {onBack && <button onClick={onBack} className="mt-3 p-2 text-sm text-indigo-600 md:hidden">{tr("Back to conversations")}</button>}
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full flex-col overflow-hidden bg-slate-50 dark:bg-canvas"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      {...dropHandlers}
    >
      {/* ─── Drop zone overlay ───────────────────────────────────── */}
      <AnimatePresence>
        {isDragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-3 z-50 flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-indigo-400 bg-indigo-50/90 text-indigo-600 backdrop-blur-sm"
          >
            <UploadCloud className="h-10 w-10" />
            <p className="text-sm font-semibold">{tr("Drop photos, videos or files to send")}</p>
            <p className="text-xs text-indigo-400">{tr("Up to 10 photos and videos as one album")}</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Animated Background ─────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 h-80 w-80 rounded-full bg-indigo-400/5 blur-3xl" />
        <div className="absolute -bottom-40 -left-40 h-80 w-80 rounded-full bg-violet-400/5 blur-3xl" />
        <div className="absolute top-1/2 left-1/2 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-400/3 blur-3xl" />
      </div>

      {/* ─── Header ────────────────────────────────────────────────── */}
      <header className="relative z-20 flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-2 py-2.5 sm:px-4 dark:border-white/10 dark:bg-panel">
        {onBack && (
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={onBack}
            aria-label={tr("Back to conversations")}
            className="rounded-full p-2.5 text-slate-600 transition-colors hover:bg-slate-100/80 md:hidden dark:text-slate-200"
          >
            <ArrowLeft className="h-5 w-5" />
          </motion.button>
        )}

        <button
          type="button"
          onClick={() => setShowInfo(true)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-1 text-left transition-all hover:bg-slate-100/50"
        >
          <div className="relative shrink-0">
            {chatAvatar ? (
              <img
                src={chatAvatar}
                alt=""
                className="h-11 w-11 rounded-full object-cover ring-2 ring-white/50"
              />
            ) : (
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-sm font-semibold text-white shadow-md shadow-indigo-500/15">
                {chatName.charAt(0).toUpperCase()}
              </div>
            )}
            {!isCommunity && !isGroup && (
              <motion.span
                animate={{ scale: isOnline ? 1 : 0.8 }}
                className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white ${
                  isOnline ? "bg-emerald-500" : "bg-slate-300"
                }`}
              />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold leading-tight text-slate-900">
              <span className="truncate">{chatName}</span>
              {chat?.disappearingSeconds ? (
                <span
                  title={tr("Disappearing messages: {value}", { value: disappearingLabel(chat.disappearingSeconds) })}
                  className="flex shrink-0 items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-600"
                >
                  <Timer className="h-3 w-3" />
                  {disappearingLabel(chat.disappearingSeconds)}
                </span>
              ) : null}
              {isMutedChat && <BellOff className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label={tr("Muted")} />}
              {chat?.isLocked && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label={tr("Locked chat")} />}
            </h2>
            <p className="truncate text-[12px] leading-tight text-slate-500">
              {!isConnected ? (
                <span className="flex items-center gap-1 text-amber-600">
                  <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                  {tr("Connecting…")}</span>
              ) : isCommunity ? (
                tr("Community")
              ) : isGroup ? (
                tr("{value} members", { value: chat?.participants?.length || 0 })
              ) : isOnline ? (
                <span className="flex items-center gap-1 text-emerald-600">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {tr("Active now")}</span>
              ) : (
                lastSeenText
              )}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-0.5">
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            className={`rounded-full p-2.5 transition-all ${
              showSearch
                ? "bg-indigo-100 text-indigo-600"
                : "text-slate-500 hover:bg-slate-100/80"
            }`}
          >
            <Search className="h-5 w-5" />
          </motion.button>
          {!isCommunity && !isGroup && (
            <>
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => startCall("AUDIO")}
                aria-label={tr("Voice call")}
                title={tr("Voice call")}
                className="inline-flex rounded-full p-2.5 text-slate-500 transition-colors hover:bg-slate-100/80"
              >
                <Phone className="h-5 w-5" />
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => startCall("VIDEO")}
                aria-label={tr("Video call")}
                title={tr("Video call")}
                className="inline-flex rounded-full p-2.5 text-slate-500 transition-colors hover:bg-slate-100/80"
              >
                <Video className="h-5 w-5" />
              </motion.button>
            </>
          )}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={() => setShowInfo(true)}
            className="rounded-full p-2.5 text-slate-500 transition-colors hover:bg-slate-100/80"
          >
            <MoreVertical className="h-5 w-5" />
          </motion.button>
        </div>
      </header>

      {/* ─── Search Bar ────────────────────────────────────────────── */}
      <AnimatePresence>
        {showSearch && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-b border-white/20 bg-white/50 backdrop-blur-sm"
          >
            <div className="flex items-center gap-2 px-4 py-3">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={tr("Search messages…")}
                  className="w-full rounded-full border-0 bg-slate-100/80 py-2.5 pl-10 pr-4 text-sm outline-none ring-1 ring-slate-200/50 transition-all focus:ring-2 focus:ring-indigo-500/50"
                />
              </div>
              {searchResults.length > 0 && (
                <div className="flex items-center gap-0.5 text-xs text-slate-500">
                  <span className="px-1.5 font-medium">
                    {searchIndex + 1}/{searchResults.length}
                  </span>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    type="button"
                    onClick={() => setSearchIndex((i) => Math.max(0, i - 1))}
                    className="rounded-full p-1.5 transition-colors hover:bg-slate-100"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </motion.button>
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    type="button"
                    onClick={() =>
                      setSearchIndex((i) =>
                        Math.min(searchResults.length - 1, i + 1),
                      )
                    }
                    className="rounded-full p-1.5 transition-colors hover:bg-slate-100"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </motion.button>
                </div>
              )}
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                type="button"
                onClick={() => {
                  setShowSearch(false);
                  setSearchQuery("");
                }}
                className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100/80"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Messages ────────────────────────────────────────────── */}
      {isLocked ? (
        <div className="relative flex-1 overflow-hidden">
          <ChatLockGate
            chatName={chatName}
            onUnlock={() => {
              if (chatId) unlockChat(chatId);
              setUnlocked(true);
            }}
          />
        </div>
      ) : (
      <div
        ref={messagesContainerRef}
        onScroll={handleScroll}
        onMouseUp={handleSelectionEnd}
        onTouchEnd={handleSelectionEnd}
        className="custom-scrollbar relative flex-1 overflow-y-auto px-2 py-4 sm:px-6"
      >
        {isLoadingMore && (
          <div className="flex justify-center py-3">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
            >
              <Loader2 className="h-5 w-5 text-indigo-400" />
            </motion.div>
          </div>
        )}

        <LayoutGroup>
          {messages.length > 0 ? (
            messages.map((msg, index) => {
              const prev = messages[index - 1];
              const showDate =
                index === 0 ||
                new Date(msg.createdAt).toDateString() !==
                  new Date(prev.createdAt).toDateString();
              const isOwn = msg.senderId === user?.id;
              const isSearchHit =
                searchResults[searchIndex]?.id === msg.id && !!searchQuery;

              // Chat events (e.g. disappearing messages turned on) are centred notices
              if (msg.type === "SYSTEM" && msg.metadata?.call) {
                return (
                  <div key={msg.id} data-message-id={msg.id}>
                    {showDate && (
                      <div className="my-4 flex justify-center">
                        <span className="rounded-full bg-white/80 px-4 py-1.5 text-[11px] font-medium text-slate-500 shadow-sm ring-1 ring-black/5 backdrop-blur-sm">
                          {formatDateLabel(new Date(msg.createdAt))}
                        </span>
                      </div>
                    )}
                    <CallHistoryLine
                      call={msg.metadata.call as CallHistory}
                      at={msg.createdAt}
                      myId={user?.id ?? ""}
                      onCallBack={otherUser ? (kind) => startCall(kind) : undefined}
                    />
                  </div>
                );
              }

              if (msg.type === "SYSTEM") {
                return (
                  <div key={msg.id} data-message-id={msg.id}>
                    {showDate && (
                      <div className="my-4 flex justify-center">
                        <span className="rounded-full bg-white/80 px-4 py-1.5 text-[11px] font-medium text-slate-500 shadow-sm ring-1 ring-black/5 backdrop-blur-sm">
                          {formatDateLabel(new Date(msg.createdAt))}
                        </span>
                      </div>
                    )}
                    <div className="my-3 flex justify-center px-6">
                      <span className="flex max-w-md items-center gap-1.5 rounded-2xl bg-amber-50/90 px-3.5 py-1.5 text-center text-[11px] font-medium text-amber-800 shadow-sm ring-1 ring-amber-200/60">
                        {msg.metadata?.event === "disappearing" && <Timer className="h-3.5 w-3.5 shrink-0" />}
                        {msg.content}
                      </span>
                    </div>
                  </div>
                );
              }

              return (
                <motion.div
                  key={msg.id}
                  layout
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                >
                  {showDate && (
                    <div className="my-4 flex justify-center">
                      <span className="rounded-full bg-white/80 px-4 py-1.5 text-[11px] font-medium text-slate-500 shadow-sm ring-1 ring-black/5 backdrop-blur-sm">
                        {formatDateLabel(new Date(msg.createdAt))}
                      </span>
                    </div>
                  )}
                  <div
                    ref={isSearchHit ? searchHighlightRef : undefined}
                    data-message-id={msg.id}
                    className={`group relative transition-colors duration-500 ${
                      isSelectionMode ? "cursor-pointer" : ""
                    } ${
                      isSearchHit
                        ? "rounded-2xl ring-2 ring-indigo-400/50 ring-offset-2 ring-offset-transparent"
                        : flashId === msg.id
                          ? "rounded-2xl bg-amber-100/60"
                          : ""
                    }`}
                    onClick={() => isSelectionMode && toggleSelection(msg.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!isSelectionMode) {
                        setShowMessageActions(
                          showMessageActions === msg.id ? null : msg.id,
                        );
                      }
                    }}
                  >
                    {isSelectionMode && (
                      <div className="absolute left-0 top-1/2 z-10 -translate-y-1/2">
                        <motion.div
                          initial={{ scale: 0.8 }}
                          animate={{ scale: 1 }}
                          className={`flex h-5 w-5 items-center justify-center rounded-full border-2 transition-all ${
                            selectedMessages.has(msg.id)
                              ? "border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-500/15"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {selectedMessages.has(msg.id) && (
                            <Check className="h-3 w-3" />
                          )}
                        </motion.div>
                      </div>
                    )}
                    <div className={isSelectionMode ? "pl-8" : ""}>
                      <MessageBubble
                        message={msg}
                        isOwn={isOwn}
                        onReply={() => setReplyTo(msg)}
                        onEdit={() => {
                          setEditingMessage(msg);
                          setReplyTo(null);
                        }}
                        onDelete={() => handleDelete(msg.id)}
                        onPin={(pinned) => handlePin(msg.id, pinned)}
                        onReact={(emoji) => handleReact(msg.id, emoji)}
                        onCorrect={
                          isCommunity
                            ? undefined
                            : () => {
                                setCorrecting(msg);
                                setReplyTo(null);
                                setEditingMessage(null);
                              }
                        }
                        onAcceptCorrection={() => acceptCorrection(msg.id)}
                        onForward={isCommunity ? undefined : () => setForwardIds([msg.id])}
                        onToggleSave={isCommunity ? undefined : () => handleToggleSave(msg)}
                        onInfo={isCommunity ? undefined : () => setInfoMessageId(msg.id)}
                        isPinned={!!msg.isPinned}
                        isSelected={selectedMessages.has(msg.id)}
                        isSelectionMode={isSelectionMode}
                      />
                    </div>
                    <AnimatePresence>
                      {showMessageActions === msg.id && (
                        <MessageContextMenu
                          message={msg}
                          onClose={() => setShowMessageActions(null)}
                        />
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              );
            })
          ) : (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <motion.div
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", damping: 20 }}
                className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-indigo-100 to-violet-100 shadow-inner"
              >
                <MessageCircle className="h-10 w-10 text-indigo-500" />
              </motion.div>
              <p className="text-[16px] font-semibold text-slate-700">
                {tr("No messages yet")}</p>
              <p className="mt-1.5 max-w-xs text-[13px] text-slate-400">
                {tr("Start the conversation with a message or voice note")}</p>
              {!isCommunity && (
                <div className="mt-5 flex w-full max-w-sm flex-col gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {tr("Tap to send an opener")}</p>
                  {CONVERSATION_STARTERS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      disabled={!isConnected}
                      onClick={() => sendSocketMessage({ content: starter, type: "TEXT" })}
                      className="rounded-2xl border border-indigo-100 bg-white/80 px-4 py-2.5 text-left text-[13.5px] text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md disabled:opacity-50"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </LayoutGroup>
        <div ref={messagesEndRef} className="h-2" />
      </div>
      )}

      {/* ─── Scroll to Bottom ────────────────────────────────────── */}
      <AnimatePresence>
        {showScrollButton && (
          <motion.button
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => scrollToBottom(true)}
            className="absolute bottom-28 right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white text-slate-600 shadow-lg ring-1 ring-black/5 transition-all hover:bg-slate-50 hover:shadow-xl"
          >
            <ChevronDown className="h-5 w-5" />
          </motion.button>
        )}
      </AnimatePresence>

      {/* ─── Selection Bar ────────────────────────────────────────── */}
      <AnimatePresence>
        {isSelectionMode && selectedMessages.size > 0 && (
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            className="flex items-center justify-between border-t border-white/20 bg-white/80 px-4 py-3 backdrop-blur-sm"
          >
            <span className="text-sm font-medium text-slate-700">
              {selectedMessages.size} {" "}{tr("selected")}</span>
            <div className="flex items-center gap-0.5">
              {!isCommunity && (
                <SelectionAction
                  label={tr("Forward")}
                  icon={<Forward className="h-4 w-4" />}
                  onClick={() => {
                    const ids = selectedList.filter((m) => !m.isViewOnce).map((m) => m.id);
                    if (!ids.length) return toast.info(tr("View-once media can't be forwarded"));
                    setForwardIds(ids);
                  }}
                />
              )}
              <SelectionAction
                label={tr("Copy")}
                icon={<Copy className="h-4 w-4" />}
                onClick={() => {
                  const text = selectedList
                    .filter((m) => m.content && !m.isViewOnce)
                    .map((m) => `[${format(new Date(m.createdAt), "HH:mm")}] ${m.sender?.name ?? ""}: ${m.content}`)
                    .join("\n");
                  if (!text) return toast.info(tr("Nothing to copy"));
                  handleCopy(text);
                  exitSelection();
                }}
              />
              {!isCommunity && (
                <SelectionAction
                  label={tr("Save")}
                  icon={<Bookmark className="h-4 w-4" />}
                  onClick={() => {
                    selectedList.filter((m) => !m.isSaved).forEach((m) => void handleToggleSave(m));
                    exitSelection();
                  }}
                />
              )}
              {!isCommunity && (
                <SelectionAction
                  label={tr("Delete for me")}
                  icon={<EyeOff className="h-4 w-4" />}
                  danger
                  onClick={() => {
                    void handleDeleteForMe([...selectedMessages]);
                    exitSelection();
                  }}
                />
              )}
              {selectedList.length > 0 && selectedList.every((m) => m.senderId === user?.id) && (
                <SelectionAction
                  label={tr("Delete for everyone")}
                  icon={<Trash2 className="h-4 w-4" />}
                  danger
                  onClick={() => {
                    selectedMessages.forEach((id) => handleDelete(id));
                    exitSelection();
                  }}
                />
              )}
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={exitSelection}
                className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100/80"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Reply / Edit Bar ────────────────────────────────────── */}
      <AnimatePresence>
        {(replyTo || editingMessage) && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div
              className={`mx-3 mb-1 flex items-center gap-3 rounded-2xl border-l-[3px] bg-white/80 px-4 py-2.5 shadow-sm backdrop-blur-sm ring-1 ring-black/5 ${
                editingMessage ? "border-amber-500" : "border-indigo-500"
              }`}
            >
              {editingMessage ? (
                <Edit className="h-4 w-4 shrink-0 text-amber-500" />
              ) : (
                <Reply className="h-4 w-4 shrink-0 text-indigo-500" />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={`text-[11px] font-semibold ${
                    editingMessage ? "text-amber-600" : "text-indigo-600"
                  }`}
                >
                  {editingMessage
                    ? tr("Editing message")
                    : tr("Replying to {value}", { value: replyTo?.senderId === user?.id ? "yourself" : "message" })}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {(editingMessage || replyTo)?.content || tr("Media content")}
                </p>
              </div>
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                type="button"
                onClick={() => {
                  setReplyTo(null);
                  setEditingMessage(null);
                }}
                className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100/80"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Word lookup popup (select text in a message) ─────────────── */}
      <AnimatePresence>
        {lookup && (
          <WordLookup
            key={`${lookup.text}-${lookup.rect.top}`}
            selection={lookup}
            onClose={() => setLookup(null)}
          />
        )}
      </AnimatePresence>

      {/* ─── Correction composer (tap "Correct" on a partner's message) ── */}
      <AnimatePresence>
        {correcting && (
          <CorrectionComposer
            key={correcting.id}
            target={correcting}
            onCancel={() => setCorrecting(null)}
            onSend={(corrected, note) => {
              sendSocketMessage({
                type: "CORRECTION",
                content: corrected,
                replyToId: correcting.id,
                metadata: note ? { note } : {},
              });
              setCorrecting(null);
            }}
          />
        )}
      </AnimatePresence>

      {/* ─── Scheduled messages ───────────────────────────────────── */}
      {!isLocked && scheduled.length > 0 && (
        <div className="mx-3 mb-1">
          <button
            type="button"
            onClick={() => setShowScheduled((v) => !v)}
            className="flex w-full items-center gap-2 rounded-2xl bg-indigo-50/80 px-3.5 py-2 text-left text-xs font-medium text-indigo-700 ring-1 ring-indigo-100 transition hover:bg-indigo-50"
          >
            <CalendarClock className="h-4 w-4" />
            <span className="flex-1">
              {scheduled.length} {" "}{tr("scheduled message{value} · next{value2}", { value: scheduled.length > 1 ? "s" : "", value2: " " })}{format(new Date(scheduled[0].sendAt), "EEE HH:mm")}
            </span>
            {showScheduled ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
          <AnimatePresence>
            {showScheduled && (
              <motion.ul
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="mt-1 max-h-48 space-y-1 overflow-y-auto"
              >
                {scheduled.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 rounded-xl bg-white/90 px-3 py-2 text-xs shadow-sm ring-1 ring-black/5">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-slate-700">{s.content}</span>
                      <span className="text-[11px] text-slate-400">{format(new Date(s.sendAt), "EEE, MMM d 'at' HH:mm")}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => cancelScheduled(s.id)}
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-red-500 hover:bg-red-50"
                    >
                      {tr("Cancel")}</button>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* ─── Composer ─────────────────────────────────────────────── */}
      {!isLocked && (
      <div className="relative shrink-0 border-t border-white/20 bg-white/70 px-2 py-2.5 backdrop-blur-sm sm:px-4">
        <MessageInput
          ref={inputRef}
          draftKey={targetId || undefined}
          mentionCandidates={mentionCandidates}
          onSchedule={isCommunity ? undefined : handleSchedule}
          onSend={handleSend}
          onTyping={handleTyping}
          onVoiceRecording={handleVoiceBlob}
          editingMessage={
            editingMessage
              ? {
                  id: editingMessage.id,
                  content: editingMessage.content || "",
                }
              : null
          }
          onCancelEdit={() => setEditingMessage(null)}
          isConnected={isConnected}
          onSelectMessages={() => {
            setIsSelectionMode((v) => !v);
            if (isSelectionMode) setSelectedMessages(new Set());
          }}
          isSelectionMode={isSelectionMode}
        />
      </div>
      )}

      {/* ─── Typing Indicator ────────────────────────────────────── */}
      <AnimatePresence>
        {typingUsers.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="absolute bottom-[4.5rem] left-4 z-10 flex items-center gap-2.5 rounded-full bg-white/90 px-3.5 py-2 text-xs text-slate-600 shadow-lg backdrop-blur-sm ring-1 ring-black/5"
          >
            <span className="flex gap-1">
              <motion.span
                animate={{ y: [0, -4, 0] }}
                transition={{ duration: 0.6, repeat: Infinity, delay: 0 }}
                className="h-1.5 w-1.5 rounded-full bg-indigo-500"
              />
              <motion.span
                animate={{ y: [0, -4, 0] }}
                transition={{ duration: 0.6, repeat: Infinity, delay: 0.15 }}
                className="h-1.5 w-1.5 rounded-full bg-indigo-500"
              />
              <motion.span
                animate={{ y: [0, -4, 0] }}
                transition={{ duration: 0.6, repeat: Infinity, delay: 0.3 }}
                className="h-1.5 w-1.5 rounded-full bg-indigo-500"
              />
            </span>
            <span className="font-medium">{tr("typing…")}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Chat info panel ──────────────────────────────────────── */}
      <AnimatePresence>
        {showInfo && (
          <ChatInfoPanel
            chat={chat}
            chatId={isCommunity ? undefined : chatId}
            chatName={chatName}
            chatAvatar={chatAvatar}
            subtitle={
              isGroup
                ? tr("{value} members", { value: chat?.participants?.length || 0 })
                : isCommunity
                  ? tr("Community")
                  : isOnline
                    ? tr("🟢 Online")
                    : lastSeenText
            }
            isGroup={isGroup}
            otherUser={otherUser ? { id: otherUser.id, name: otherUser.name } : null}
            onClose={() => setShowInfo(false)}
            onJumpTo={jumpToMessage}
            onReport={setReportTarget}
            onOpenPrivacy={() => setShowPrivacy(true)}
            onCleared={() => setShowInfo(false)}
            members={
                isGroup && chat?.participants ? (
                  <div>
                    <h5 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      {tr("Members")}</h5>
                    <div className="space-y-1.5">
                      {chat.participants.map((p) => (
                        <motion.div
                          key={p.userId}
                          whileHover={{ x: 4 }}
                          className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-slate-50/80"
                        >
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-slate-200 to-slate-300 text-xs font-semibold text-slate-600">
                            {p.user.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-slate-800">
                              {p.user.name}
                            </p>
                            <p className="text-[11px] capitalize text-slate-400">
                              {p.role.toLowerCase()}
                            </p>
                          </div>
                          {p.userId === user?.id && (
                            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-medium text-indigo-600">
                              {tr("You")}</span>
                          )}
                        </motion.div>
                      ))}
                    </div>
                  </div>
                ) : undefined
            }
          />
        )}
      </AnimatePresence>

      {/* ─── Dialogs ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {forwardIds && (
          <ForwardDialog messageIds={forwardIds} onClose={() => setForwardIds(null)} onForwarded={exitSelection} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {infoMessageId && <MessageInfoDialog messageId={infoMessageId} onClose={() => setInfoMessageId(null)} />}
      </AnimatePresence>
      <AnimatePresence>
        {reportTarget && <ReportDialog target={reportTarget} onClose={() => setReportTarget(null)} />}
      </AnimatePresence>
      <AnimatePresence>{showPrivacy && <ChatPrivacyDialog onClose={() => setShowPrivacy(false)} />}</AnimatePresence>
    </div>
  );
};

// ─── Selection bar button ─────────────────────────────────────────

const SelectionAction = ({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) => (
  <motion.button
    whileHover={{ scale: 1.05 }}
    whileTap={{ scale: 0.95 }}
    type="button"
    onClick={onClick}
    title={tr(label)}
    aria-label={tr(label)}
    className={`rounded-full p-2 transition-colors ${
      danger ? "text-red-500 hover:bg-red-50/80" : "text-slate-600 hover:bg-slate-100/80"
    }`}
  >
    {icon}
  </motion.button>
);