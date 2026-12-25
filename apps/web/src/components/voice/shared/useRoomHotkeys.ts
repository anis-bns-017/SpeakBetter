import { useEffect, useRef } from "react";

const isTypingTarget = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable
  );
};

export interface RoomHotkeyHandlers {
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleHand: () => void;
  onToggleChat: () => void;
  onShowShortcuts: () => void;
  onEscape: () => boolean;
  onQuickReaction?: (slot: number) => void;
  onClap?: () => void;
}

export function useRoomHotkeys(handlers: RoomHotkeyHandlers) {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing) return;
      const h = ref.current;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "Escape") {
        if (h.onEscape()) e.preventDefault();
        return;
      }

      if (mod && e.shiftKey) {
        if (key === "m") {
          e.preventDefault();
          h.onToggleMute();
        } else if (key === "h") {
          e.preventDefault();
          h.onToggleHand();
        } else if (key === "d") {
          e.preventDefault();
          h.onToggleDeafen();
        }
        return;
      }

      if (mod || e.altKey || isTypingTarget(e.target)) return;

      if (h.onQuickReaction && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        h.onQuickReaction(Number(e.key));
        return;
      }
      if (key === "a" && h.onClap) {
        e.preventDefault();
        h.onClap();
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        h.onShowShortcuts();
      } else if (key === "m") {
        h.onToggleMute();
      } else if (key === "c") {
        e.preventDefault();
        h.onToggleChat();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
