// apps/web/src/pages/ChatPage.tsx
import { onlineContacts, searchInbox, sortInbox, type SortKey } from "../components/chat/inbox";
import { useTheme } from "../contexts/ThemeContext";
import { useChooseTheme } from "../hooks/useChooseTheme";
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { chatApi, useChats } from "../hooks/useChat";
import { useQueryClient } from "@tanstack/react-query";
import { isChatMuted, setChatMuted } from "../lib/chatMute";
import { ChatPrivacyDialog } from "../components/chat/ChatDialogs";
import { ChatList } from "../components/chat/ChatList";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import { ChatWindow } from "../components/chat/ChatWindow";
import {
  MessageSquare,
  MessagesSquare,
  Plus,
  Search,
  Users,
  Bell,
  BellOff,
  Settings,
  Keyboard,
  Moon,
  Sun,
  Hash,
  Pin,
  Star,
  X,
  CheckCheck,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from "framer-motion";
import { useAuth } from "../contexts/useAuth";
import { toast } from "sonner";
import { tr, msg } from "../i18n/core";

// ============================================================
// Static color map for quick actions — Tailwind needs literal
// class names or it purges them at build time.
// ============================================================

type ActionColor = "indigo" | "violet" | "pink" | "amber";

const ACTION_STYLES: Record<
  ActionColor,
  { container: string; icon: string }
> = {
  indigo: {
    container:
      "bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-400 dark:hover:bg-indigo-500/20",
    icon: "text-indigo-500 dark:text-indigo-400",
  },
  violet: {
    container:
      "bg-violet-50 text-violet-600 hover:bg-violet-100 dark:bg-violet-500/10 dark:text-violet-300 dark:hover:bg-violet-500/20",
    icon: "text-violet-500 dark:text-violet-300",
  },
  pink: {
    container:
      "bg-pink-50 text-pink-600 hover:bg-pink-100 dark:bg-pink-500/10 dark:text-pink-300 dark:hover:bg-pink-500/20",
    icon: "text-pink-500 dark:text-pink-300",
  },
  amber: {
    container:
      "bg-amber-50 text-amber-600 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20",
    icon: "text-amber-500 dark:text-amber-300",
  },
};

// The theme is app-wide (contexts/ThemeContext); the toggle in the header flips between light and dark

// ============================================================
// Shimmer skeleton — gradient sweep loader
// ============================================================

const ShimmerBox: React.FC<{ className?: string }> = ({ className = "" }) => (
  <div
    className={`relative overflow-hidden rounded bg-slate-200/70 dark:bg-white/5 ${className}`}
  >
    <div
      className="absolute inset-0"
      style={{
        background:
          "linear-gradient(90deg, transparent, rgba(167,139,250,0.12), transparent)",
        backgroundSize: "200% 100%",
        animation: "chat-shimmer 1.6s linear infinite",
      }}
    />
    <style>{`
      @keyframes chat-shimmer {
        0% { background-position: 200% 0; }
        100% { background-position: -200% 0; }
      }
    `}</style>
  </div>
);

// ============================================================
// Filter tabs
// ============================================================

type FilterTab = "all" | "unread" | "groups" | "direct" | "archived";

const FILTER_TABS: { key: FilterTab; label: string }[] = [
  { key: "all", label: msg("All") },
  { key: "unread", label: msg("Unread") },
  { key: "groups", label: msg("Groups") },
  { key: "direct", label: msg("Direct") },
  { key: "archived", label: msg("Archived") },
];

// ============================================================
// Sort options
// ============================================================



const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "recent", label: msg("Most Recent") },
  { value: "unread", label: msg("Unread First") },
  { value: "name", label: msg("Name (A–Z)") },
];

// ============================================================
// Main component
// ============================================================

export const ChatPage: React.FC = () => {
  const { user } = useAuth();
  const { chatId: urlChatId } = useParams<{ chatId?: string }>();
  const { data: chats, isLoading, isError, refetch, isFetching } = useChats();
  const location = useLocation();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const { resolved: theme } = useTheme();
  const chooseTheme = useChooseTheme();
  const toggleTheme = () => chooseTheme(theme === "light" ? "dark" : "light");

  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => !isChatMuted());
  const queryClient = useQueryClient();
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [sortKey, setSortKey] = useState<SortKey>("recent");
  const [markingRead, setMarkingRead] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  const hasSelection = useMemo(
    () => !!(selectedChatId || selectedCommunityId),
    [selectedChatId, selectedCommunityId],
  );

  // ----------------------------------------------------------
  // Sync selection from URL
  // ----------------------------------------------------------
  const urlKey = `${location.search}|${urlChatId ?? ""}`;
  const [syncedUrlKey, setSyncedUrlKey] = useState<string | null>(null);
  if (urlKey !== syncedUrlKey) {
    setSyncedUrlKey(urlKey);
    const params = new URLSearchParams(location.search);
    const chatId = params.get("chatId");
    const communityId = params.get("communityId");

    if (chatId) {
      setSelectedChatId(chatId);
      setSelectedCommunityId(null);
    } else if (communityId) {
      setSelectedCommunityId(communityId);
      setSelectedChatId(null);
    } else if (urlChatId) {
      setSelectedChatId(urlChatId);
      setSelectedCommunityId(null);
    } else {
      setSelectedChatId(null);
      setSelectedCommunityId(null);
    }
  }

  // ----------------------------------------------------------
  // Real counts — computed from chats data
  // ----------------------------------------------------------
  const unreadCount = useMemo(
    () =>
      (chats || []).filter((c) => (c.unreadCount || 0) > 0).length,
    [chats],
  );

  const online = useMemo(() => onlineContacts(chats ?? [], user?.id), [chats, user?.id]);
  const searchFiltered = useMemo(
    () => searchInbox(chats ?? [], searchQuery, user?.id),
    [chats, searchQuery, user?.id],
  );

  // ----------------------------------------------------------
  // Apply filter tab
  // ----------------------------------------------------------
  const tabFiltered = useMemo(() => {
    // Archived chats live only in the Archived tab
    if (filterTab === "archived") return searchFiltered.filter((c) => c.isArchived);
    const active = searchFiltered.filter((c) => !c.isArchived);
    switch (filterTab) {
      case "unread":
        return active.filter((c) => (c.unreadCount || 0) > 0);
      case "groups":
        return active.filter((c) => c.type === "GROUP");
      case "direct":
        return active.filter((c) => c.type === "PRIVATE");
      default:
        return active;
    }
  }, [searchFiltered, filterTab]);

  // ----------------------------------------------------------
  // Sort
  // ----------------------------------------------------------
  const sorted = useMemo(
    () => sortInbox(tabFiltered, sortKey, user?.id),
    [tabFiltered, sortKey, user?.id],
  );

  // ----------------------------------------------------------
  // Split into pinned + recent
  // ----------------------------------------------------------
  const pinnedChats = useMemo(
    () => sorted.filter((c) => c.isPinned),
    [sorted],
  );
  const recentChats = useMemo(
    () => sorted.filter((c) => !c.isPinned),
    [sorted],
  );

  // ----------------------------------------------------------
  // Handlers
  // ----------------------------------------------------------
  const handleSelectChat = useCallback(
    (chatId: string) => {
      setSelectedChatId(chatId);
      setSelectedCommunityId(null);
      navigate(`/chat?chatId=${chatId}`, { replace: true });
    },
    [navigate],
  );

  const handleBack = useCallback(() => {
    setSelectedChatId(null);
    setSelectedCommunityId(null);
    navigate("/chat", { replace: true });
  }, [navigate]);

  const handleCreateNewChat = useCallback(() => {
    navigate("/chat/new");
  }, [navigate]);

  const handleToggleNotifications = useCallback(() => {
    const next = !notificationsEnabled;
    setNotificationsEnabled(next);
    setChatMuted(!next);
    toast.success(next ? tr("Notifications enabled") : tr("Notifications muted"), { id: "chat-mute", duration: 1500 });
  }, [notificationsEnabled]);

  const handleMarkAllRead = useCallback(async () => {
    if (markingRead) return;
    setMarkingRead(true);
    const unread = (chats || []).filter((c) => (c.unreadCount || 0) > 0);
    const results = await Promise.allSettled(unread.map((c) => chatApi.markChatRead(c.id)));
    await queryClient.invalidateQueries({ queryKey: ["chats"] }).finally(() => setMarkingRead(false));
    if (results.some((r) => r.status === "rejected")) {
      toast.error(tr("Some conversations couldn't be marked as read."), { id: "chat-read-all" });
    } else {
      toast.success(tr("Marked all conversations as read"), { id: "chat-read-all", duration: 1500 });
    }
  }, [chats, queryClient, markingRead]);

  // ----------------------------------------------------------
  // Quick actions — now with static color map
  // ----------------------------------------------------------
  const quickActions: {
    icon: LucideIcon;
    label: string;
    action: () => void;
    color: ActionColor;
  }[] = [
    {
      icon: Users,
      label: msg("New Group"),
      action: () => navigate("/chat/new?group=1"),
      color: "violet",
    },
    {
      icon: Hash,
      label: msg("Channels"),
      action: () => navigate("/communities"),
      color: "pink",
    },
    {
      icon: Star,
      label: msg("Saved"),
      action: () => navigate("/chat/saved"),
      color: "amber",
    },
  ];

  // ----------------------------------------------------------
  // Keyboard shortcuts
  //   Cmd/Ctrl+K → focus search
  //   Esc        → clear search / blur
  //   N          → new chat (when not typing)
  //   [ / ]      → cycle filter tabs left/right
  // ----------------------------------------------------------
  useEffect(() => {
    const isTypingTarget = (el: EventTarget | null) => {
      const e = el as HTMLElement | null;
      if (!e) return false;
      const tag = e.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        e.isContentEditable
      );
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || showPrivacy) return;
      if (!searchInputRef.current?.getClientRects().length) return;
      const mod = e.ctrlKey || e.metaKey;

      // Cmd/Ctrl+K → focus search
      if ((mod && e.key.toLowerCase() === "k") || (!mod && e.key === "/" && !isTypingTarget(e.target))) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      // Esc → clear search or blur
      if (e.key === "Escape") {
        if (showSortMenu) {
          setShowSortMenu(false);
          sortMenuRef.current?.querySelector("button")?.focus();
          return;
        }
        if (document.activeElement === searchInputRef.current) {
          if (searchQuery) {
            setSearchQuery("");
          } else {
            searchInputRef.current?.blur();
          }
        }
        return;
      }

      if (mod || isTypingTarget(e.target)) return;

      // N → new chat
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleCreateNewChat();
        return;
      }

      // [ / ] → cycle filter tabs
      if (e.key === "[") {
        setFilterTab((prev) => {
          const idx = FILTER_TABS.findIndex((t) => t.key === prev);
          return FILTER_TABS[(idx - 1 + FILTER_TABS.length) % FILTER_TABS.length].key;
        });
      } else if (e.key === "]") {
        setFilterTab((prev) => {
          const idx = FILTER_TABS.findIndex((t) => t.key === prev);
          return FILTER_TABS[(idx + 1) % FILTER_TABS.length].key;
        });
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleCreateNewChat, searchQuery, showPrivacy, showSortMenu]);

  // Close sort menu on outside click
  useEffect(() => {
    if (!showSortMenu) return;
    const onClick = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setShowSortMenu(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [showSortMenu]);

  // ----------------------------------------------------------
  // Filter tab counts
  // ----------------------------------------------------------
  const tabCounts = useMemo(() => {
    const active = searchFiltered.filter((c) => !c.isArchived);
    return {
      all: active.length,
      unread: active.filter((c) => (c.unreadCount || 0) > 0).length,
      groups: active.filter((c) => c.type === "GROUP").length,
      direct: active.filter((c) => c.type === "PRIVATE").length,
      archived: searchFiltered.length - active.length,
    };
  }, [searchFiltered]);

  if (isLoading) return <ChatPageSkeleton />;

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      className="h-[calc(100dvh-64px)] min-h-0 bg-slate-50 md:p-3 dark:bg-canvas"
    >
      <div className="max-w-[1440px] mx-auto h-full min-h-0 bg-white md:rounded-2xl md:border border-slate-200 shadow-sm overflow-hidden flex flex-col md:flex-row dark:bg-white/5 dark:border-white/10 dark:shadow-black/40">
        {/* =================================================
            SIDEBAR
        ================================================== */}
        <motion.div
          layout
          className={`w-full md:w-[21rem] lg:w-96 border-b md:border-b-0 md:border-r border-slate-200/50 bg-white/50 backdrop-blur-sm flex-col shrink-0 transition-all ${
            hasSelection ? "hidden md:flex" : "flex"
          } h-full dark:border-white/5 dark:bg-white/[0.02]`}
        >
          {/* Sidebar Header */}
          <div className="px-4 py-3 flex items-center justify-between gap-2 dark:border-white/5">
            <motion.div
              whileHover={reduced ? undefined : { scale: 1.02 }}
              className="flex items-center gap-3 min-w-0"
            >
              <div className="min-w-0">
                <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{tr("Messages")}</h1>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300" role="status">
                  {searchQuery.trim() ? (sorted.length === 1 ? tr("1 result") : tr("{count} results", { count: sorted.length })) :
                    tr("{count} unread", { count: tabCounts.unread })}
                </p>
              </div>
            </motion.div>
            <div className="flex items-center gap-1">
              {/* Mark all read */}
              {unreadCount > 0 && (
                <motion.button
                  whileHover={reduced ? undefined : { scale: 1.05 }}
                  whileTap={reduced ? undefined : { scale: 0.9 }}
                  type="button"
                  disabled={markingRead}
                  aria-busy={markingRead}
                  onClick={() => void handleMarkAllRead()}
                  className="p-2.5 rounded-xl text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-all dark:hover:text-emerald-400 dark:hover:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
                  title={tr("Mark all as read")}
                >
                  <CheckCheck className="w-4 h-4" />
                </motion.button>
              )}
              {/* Notifications toggle */}
              <motion.button
                whileHover={reduced ? undefined : { scale: 1.05 }}
                whileTap={reduced ? undefined : { scale: 0.9 }}
                type="button"
                onClick={handleToggleNotifications}
                className="p-2.5 rounded-xl text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all dark:hover:text-indigo-400 dark:hover:bg-indigo-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                title={notificationsEnabled ? tr("Mute notifications") : tr("Enable notifications")}
              >
                {notificationsEnabled ? (
                  <Bell className="w-4 h-4" />
                ) : (
                  <BellOff className="w-4 h-4" />
                )}
              </motion.button>
              {/* New chat */}
              <motion.button
                whileHover={reduced ? undefined : { scale: 1.05 }}
                whileTap={reduced ? undefined : { scale: 0.9 }}
                type="button"
                onClick={handleCreateNewChat}
                className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-500/15 hover:shadow-indigo-500/40 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                title={tr("New Conversation (N)")}
              >
                <Plus className="w-4 h-4" />
              </motion.button>
            </div>
          </div>

          {/* Search Bar */}
          <div className="p-3 border-b border-slate-200/50 dark:border-white/5">
            <motion.div
              animate={
                reduced
                  ? undefined
                  : { scale: isSearchFocused ? 1.01 : 1 }
              }
              className="relative"
            >
              <Search
                className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors ${
                  isSearchFocused
                    ? "text-indigo-500 dark:text-indigo-400"
                    : "text-slate-400 dark:text-slate-500"
                }`}
              />
              <input
                ref={searchInputRef}
                type="text"
                aria-label={tr("Search conversations")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.repeat && searchQuery.trim()) {
                    const first = pinnedChats[0] ?? recentChats[0];
                    if (first) {
                      e.preventDefault();
                      e.currentTarget.blur();
                      handleSelectChat(first.id);
                    }
                  }
                }}
                placeholder={tr("Search conversations…")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setIsSearchFocused(false)}
                className="w-full pl-9 pr-12 py-2.5 bg-slate-50/80 border border-slate-200/60 rounded-xl text-sm transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white placeholder:text-slate-400 dark:bg-white/5 dark:border-white/10 dark:text-slate-100 dark:focus:bg-white/10"
              />
              {/* Keyboard shortcut hint */}
              {!searchQuery && (
                <kbd
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-400 pointer-events-none dark:border-white/10 dark:bg-white/5 dark:text-slate-500"
                >
                  /
                </kbd>
              )}
              {searchQuery && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  type="button"
                  onClick={() => { setSearchQuery(""); searchInputRef.current?.focus(); }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition-colors dark:hover:text-slate-200 dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                  aria-label={tr("Clear search")}
                >
                  <X className="w-3.5 h-3.5" />
                </motion.button>
              )}
            </motion.div>
          </div>

          {/* Filter Tabs */}
          <div className="px-3 py-2 border-b border-slate-200/50 dark:border-white/5">
            <div
              className="flex flex-wrap items-center gap-1 bg-slate-100/80 dark:bg-white/5 rounded-xl p-1"
              role="group"
              aria-label={tr("Filter conversations")}
            >
              {FILTER_TABS.map((tab) => {
                const isActive = filterTab === tab.key;
                const count = tabCounts[tab.key];
                return (
                  <button
                    key={tab.key}
                    aria-pressed={isActive}
                    type="button"
                    onClick={() => setFilterTab(tab.key)}
                    className="relative grow px-1 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                    style={{
                      color: isActive
                        ? "#fff"
                        : undefined,
                    }}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="chat-filter-active"
                        className="absolute inset-0 rounded-lg bg-indigo-600 shadow-sm"
                        transition={
                          reduced
                            ? { duration: 0 }
                            : { type: "spring", stiffness: 400, damping: 30 }
                        }
                      />
                    )}
                    <span
                      className="relative z-10 flex items-center justify-center gap-1"
                      style={{
                        color: isActive ? "#fff" : "inherit",
                      }}
                    >
                      {tr(tab.label)}
                      {count > 0 && isActive && (
                        <span
                          className={`text-[9px] tabular-nums px-1 rounded-full ${
                            isActive
                              ? "bg-white/20"
                              : "bg-slate-200 dark:bg-white/10"
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Actions + Sort */}
          <div className="px-3 py-2 border-b border-slate-200/50 flex items-center justify-between gap-1 dark:border-white/5">
            <div className="flex flex-wrap items-center gap-1">
              {quickActions.map((action, index) => {
                const styles = ACTION_STYLES[action.color];
                const Icon = action.icon;
                return (
                  <motion.button
                    key={action.label}
                    whileHover={reduced ? undefined : { scale: 1.05, y: -2 }}
                    whileTap={reduced ? undefined : { scale: 0.9 }}
                    initial={reduced ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    type="button"
                    onClick={action.action}
                    className={`flex items-center gap-1 px-1.5 py-2 rounded-lg text-xs font-medium transition-all shrink-0 ${styles.container} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${styles.icon}`} />
                    {tr(action.label)}
                  </motion.button>
                );
              })}
            </div>
            {/* Sort dropdown */}
            <div className="relative shrink-0" ref={sortMenuRef}>
              <button
                type="button"
                onClick={() => setShowSortMenu(!showSortMenu)}
                className="flex min-h-8 min-w-8 items-center justify-center gap-1 px-1.5 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors dark:text-slate-400 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                aria-label={tr("Sort conversations")}
                aria-expanded={showSortMenu}
                title={tr("Sort conversations")}
              >
                <span className="max-[349px]:sr-only">{tr("Sort")}</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${showSortMenu ? "rotate-180" : ""}`}
                />
              </button>
              <AnimatePresence>
                {showSortMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: -4, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-full mt-1 w-40 rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 overflow-hidden z-30 dark:border-white/10 dark:bg-panel dark:shadow-black/40"
                  >
                    {SORT_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setSortKey(option.value);
                          setShowSortMenu(false);
                        }}
                        className={`flex items-center justify-between w-full px-3 py-2 text-xs font-medium transition-colors ${
                          sortKey === option.value
                            ? "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400"
                            : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-white/5"
                        }`}
                      >
                        {tr(option.label)}
                        {sortKey === option.value && (
                          <CheckCheck className="w-3 h-3" />
                        )}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Chat List */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
            {isError && (
              <div role="alert" className="m-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                <p>{tr("Couldn’t refresh conversations.")}</p>
                <button disabled={isFetching} onClick={() => void refetch()} className="mt-2 font-semibold underline">
                  {isFetching ? tr("Retrying…") : tr("Try again")}
                </button>
              </div>
            )}
            {sorted.length > 0 ? (
              <LayoutGroup>
                {/* Pinned Chats */}
                {pinnedChats.length > 0 && (
                  <div className="py-2">
                    <div className="px-4 py-1.5 flex items-center gap-2">
                      <Pin className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-300">
                        {tr("Pinned")}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {pinnedChats.length}
                      </span>
                    </div>
                    <ChatList
                      chats={pinnedChats}
                      selectedChatId={selectedChatId || undefined}
                      onlineUserIds={online}
                      onSelectChat={handleSelectChat}
                      isPinned
                    />
                  </div>
                )}

                {/* Recent Chats */}
                {recentChats.length > 0 && (
                  <div className="py-2">
                    {pinnedChats.length > 0 && (
                      <div className="px-4 py-1.5 flex items-center gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-300">
                          {tr(sortKey === "recent" ? "Recent" : "Conversations")}</span>
                      </div>
                    )}
                    <ChatList
                      chats={recentChats}
                      selectedChatId={selectedChatId || undefined}
                      onlineUserIds={online}
                      onSelectChat={handleSelectChat}
                    />
                  </div>
                )}
              </LayoutGroup>
            ) : isError ? null : (
              <div className="p-8 text-center space-y-4">
                <motion.div
                  initial={reduced ? false : { scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", damping: 20 }}
                  className="w-16 h-16 rounded-3xl bg-gradient-to-br from-slate-100 to-slate-200 text-slate-400 flex items-center justify-center mx-auto dark:from-white/5 dark:to-white/10 dark:text-slate-500"
                >
                  {searchQuery ? (
                    <Search className="w-7 h-7" />
                  ) : (
                    <MessagesSquare className="w-7 h-7" />
                  )}
                </motion.div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                    {searchQuery
                      ? tr("No conversations match your search")
                      : filterTab !== "all"
                        ? tr("No {filterTab} conversations", { filterTab })
                        : tr("Start a new conversation")}
                  </p>
                  <p className="text-xs text-slate-400 dark:text-slate-500">
                    {searchQuery
                      ? tr("Try adjusting your search terms")
                      : tr("Connect with friends and colleagues")}
                  </p>
                </div>
                {searchQuery && (
                  <button className="rounded-lg px-3 py-2 text-sm font-semibold text-indigo-600 dark:text-indigo-300"
                    onClick={() => { setSearchQuery(""); setFilterTab("all"); searchInputRef.current?.focus(); }}>
                    {tr("Reset search")}
                  </button>
                )}
                {!searchQuery && filterTab === "all" && (
                  <motion.button
                    whileHover={reduced ? undefined : { scale: 1.05 }}
                    whileTap={reduced ? undefined : { scale: 0.95 }}
                    type="button"
                    onClick={handleCreateNewChat}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-xl shadow-md shadow-indigo-500/15 hover:shadow-indigo-500/40 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                  >
                    <Plus className="w-4 h-4" />
                    {tr("New Conversation")}</motion.button>
                )}
                {filterTab !== "all" && !searchQuery && (
                  <button
                    type="button"
                    onClick={() => setFilterTab("all")}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 rounded"
                  >
                    {tr("Show all conversations →")}</button>
                )}
              </div>
            )}
          </div>

          {/* Sidebar Footer */}
          <div className="p-3 border-t border-slate-200/50 flex items-center justify-between dark:border-white/5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-xs font-bold shadow-md shadow-indigo-500/15">
                  {user?.name?.charAt(0)?.toUpperCase() || "U"}
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-canvas" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-700 truncate dark:text-slate-200">
                  {user?.name || tr("User")}
                </p>
                <p className="text-[11px] text-slate-400 flex items-center gap-1 dark:text-slate-500">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {tr("Online")}</p>
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              {/* Theme toggle */}
              <motion.button
                whileHover={reduced ? undefined : { scale: 1.05 }}
                whileTap={reduced ? undefined : { scale: 0.9 }}
                type="button"
                onClick={toggleTheme}
                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 transition-colors dark:hover:text-indigo-400 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                title={theme !== "light" ? tr("Switch to light") : tr("Switch to dark")}
              >
                {theme !== "light" ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </motion.button>
              <motion.button
                whileHover={reduced ? undefined : { scale: 1.05 }}
                whileTap={reduced ? undefined : { scale: 0.9 }}
                type="button"
                onClick={() => setShowPrivacy(true)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors dark:hover:text-slate-200 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                title={tr("Chat privacy settings")}
              >
                <Settings className="w-4 h-4" />
              </motion.button>
              <motion.button
                whileHover={reduced ? undefined : { scale: 1.05 }}
                whileTap={reduced ? undefined : { scale: 0.9 }}
                type="button"
                onClick={() =>
                  toast.info(tr("Press / to search, N for a new chat, [ or ] to switch filters and Esc to clear."))
                }
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors dark:hover:text-slate-200 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                title={tr("Keyboard shortcuts")}
              >
                <Keyboard className="w-4 h-4" />
              </motion.button>
            </div>
          </div>
        </motion.div>

        <AnimatePresence>
          {showPrivacy && <ChatPrivacyDialog onClose={() => setShowPrivacy(false)} />}
        </AnimatePresence>

        {/* =================================================
            MAIN CONTENT
        ================================================== */}
        <motion.div
          layout
          className={`flex-1 min-w-0 min-h-0 bg-gradient-to-br from-slate-50/30 to-indigo-50/20 flex-col h-full ${
            !hasSelection ? "hidden md:flex" : "flex"
          } dark:from-white/[0.02] dark:to-indigo-950/10`}
        >
          {selectedChatId ? (
            <motion.div
              initial={reduced ? false : { opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="flex flex-col h-full"
            >
              <div className="flex-1 overflow-hidden">
                <ChatWindow
                  key={selectedChatId}
                  chatId={selectedChatId}
                  onBack={handleBack}
                />
              </div>
            </motion.div>
          ) : selectedCommunityId ? (
            <motion.div
              initial={reduced ? false : { opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="flex flex-col h-full"
            >
              <div className="flex-1 overflow-hidden">
                <ChatWindow
                  key={selectedCommunityId}
                  communityId={selectedCommunityId}
                  onBack={handleBack}
                />
              </div>
            </motion.div>
          ) : (
            <div className="flex flex-1 flex-col items-center overflow-y-auto p-6">
              <section className="my-auto w-full max-w-md py-6">
                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200">
                  <MessageSquare className="h-7 w-7" />
                </div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {tr("Continue a conversation")}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  {tr("Choose a chat or start a new one. Press / to search by name.")}
                </p>
                <button onClick={handleCreateNewChat} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700">
                  <Plus className="h-4 w-4" />{tr("New conversation")}
                </button>
                <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200 dark:divide-white/10 dark:border-white/10">
                  {([
                    ["unread", tr("Unread"), tabCounts.unread],
                    ["direct", tr("Direct messages"), tabCounts.direct],
                    ["groups", tr("Groups"), tabCounts.groups],
                  ] as const).map(([key, label, count]) => (
                    <button key={key} onClick={() => setFilterTab(key)} aria-pressed={filterTab === key}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-sm font-medium text-slate-700 hover:bg-indigo-50 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 dark:text-slate-200 dark:hover:bg-white/5 dark:aria-pressed:bg-indigo-500/20 dark:aria-pressed:text-indigo-200">
                      {label}<span className="font-semibold tabular-nums">{count}</span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}
        </motion.div>
      </div>

    </motion.div>
  );
};

// ============================================================
// Skeleton — shimmer gradient sweep
// ============================================================

const ChatPageSkeleton: React.FC = () => (
  <div className="min-h-[calc(100vh-64px)] bg-gradient-to-br from-slate-50 via-slate-50/80 to-indigo-50/30 p-3 sm:p-4 lg:p-6 dark:from-canvas dark:via-canvas dark:to-indigo-950/20">
    <div className="max-w-7xl mx-auto h-[calc(100vh-80px)] min-h-[500px] bg-white/80 backdrop-blur-xl rounded-3xl border border-white/20 shadow-2xl shadow-indigo-500/5 overflow-hidden flex dark:bg-white/5 dark:border-white/10">
      <div className="w-full md:w-80 lg:w-96 border-r border-slate-200/50 bg-white/50 backdrop-blur-sm p-5 space-y-4 dark:border-white/5 dark:bg-white/[0.02]">
        {/* Header */}
        <div className="flex items-center gap-3 pb-4 border-b border-slate-200/50 dark:border-white/5">
          <ShimmerBox className="w-11 h-11 rounded-2xl" />
          <div className="space-y-2 flex-1">
            <ShimmerBox className="w-24 h-5" />
            <ShimmerBox className="w-32 h-3" />
          </div>
          <ShimmerBox className="w-10 h-10 rounded-xl" />
        </div>

        {/* Search */}
        <ShimmerBox className="w-full h-11 rounded-xl" />

        {/* Filter tabs */}
        <ShimmerBox className="w-full h-9 rounded-xl" />

        {/* Quick actions */}
        <div className="flex gap-1">
          {[1, 2, 3, 4].map((i) => (
            <ShimmerBox key={i} className="flex-1 h-8 rounded-lg" />
          ))}
        </div>

        {/* Chat items */}
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 py-2.5">
            <ShimmerBox className="w-12 h-12 rounded-2xl shrink-0" />
            <div className="space-y-2 flex-1">
              <ShimmerBox className="w-28 h-4" />
              <ShimmerBox className="w-40 h-3" />
            </div>
            <ShimmerBox className="w-5 h-5 rounded-full" />
          </div>
        ))}
      </div>

      {/* Empty state */}
      <div className="hidden md:flex flex-1 bg-gradient-to-br from-slate-50/30 to-indigo-50/20 items-center justify-center p-8 dark:from-white/[0.02] dark:to-indigo-950/10">
        <div className="space-y-4 text-center">
          <ShimmerBox className="w-24 h-24 rounded-3xl mx-auto" />
          <div className="space-y-2">
            <ShimmerBox className="w-48 h-7 mx-auto" />
            <ShimmerBox className="w-64 h-4 mx-auto" />
          </div>
          <div className="flex gap-3 justify-center">
            <ShimmerBox className="w-36 h-12 rounded-2xl" />
            <ShimmerBox className="w-36 h-12 rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  </div>
);

export default ChatPage;