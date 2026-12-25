import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useRoomHotkeys } from "./useRoomHotkeys";
import { useRemoteAudioOutput } from "../../../hooks/useRemoteAudioOutput";

describe("room controls", () => {
  it("leaves Enter to chat and ignores held, consumed and composing keys", () => {
    const mute = vi.fn();
    const { unmount } = renderHook(() => useRoomHotkeys({
      onToggleMute: mute, onToggleHand: vi.fn(), onToggleChat: vi.fn(),
      onShowShortcuts: vi.fn(), onEscape: () => false, onToggleDeafen: vi.fn(),
    }));
    const press = (options: KeyboardEventInit) =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "m", cancelable: true, ...options }));
    expect(press({ key: "Enter" })).toBe(true);
    press({ repeat: true });
    press({ isComposing: true });
    const consumed = new KeyboardEvent("keydown", { key: "m", cancelable: true });
    consumed.preventDefault();
    window.dispatchEvent(consumed);
    expect(mute).not.toHaveBeenCalled();
    press({});
    unmount();
    press({});
    expect(mute).toHaveBeenCalledTimes(1);
  });

  it("applies deafen to late arrivals and isolates other rooms and released tracks", () => {
    const room = renderHook(({ level, muted }) => useRemoteAudioOutput(level, muted),
      { initialProps: { level: 80, muted: true } });
    const other = renderHook(() => useRemoteAudioOutput());
    const a = document.createElement("audio");
    const b = document.createElement("audio");
    other.result.current.add(b);
    room.result.current.add(a);
    expect(a.muted).toBe(true);
    expect(a.volume).toBe(0.8);
    room.rerender({ level: 25, muted: false });
    expect(a.muted).toBe(false);
    expect(a.volume).toBe(0.25);
    expect(b.volume).toBe(1);
    room.result.current.remove(a);
    room.rerender({ level: 100, muted: true });
    expect(a.muted).toBe(false);
    expect(b.muted).toBe(false);
  });
});
