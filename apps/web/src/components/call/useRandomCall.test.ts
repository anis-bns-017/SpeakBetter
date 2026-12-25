import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRandomCall } from "./useRandomCall";

const fakes = vi.hoisted(() => {
  class Events {
    handlers = new Map<string, (data: unknown) => void>();
    on(name: string, fn: (data: unknown) => void) { this.handlers.set(name, fn); }
    receive(name: string, data?: unknown) { this.handlers.get(name)?.(data); }
    removeAllListeners() { this.handlers.clear(); }
    disconnect = vi.fn();
    emit = vi.fn();
    connected = true;
  }
  const rooms: FakeRoom[] = [];
  const connect = vi.fn(async () => {});
  class FakeRoom extends Events {
    constructor() { super(); rooms.push(this); }
    connect = connect;
    localParticipant = { setMicrophoneEnabled: vi.fn(async (_enabled: boolean) => {}) };
    canPlaybackAudio = true;
    startAudio = vi.fn(async () => { this.canPlaybackAudio = true; });
  }
  return { socket: new Events(), rooms, FakeRoom, connect };
});

vi.mock("socket.io-client", () => ({ io: () => fakes.socket }));
vi.mock("../../lib/api/client", () => ({ ensureFreshSession: vi.fn() }));
vi.mock("../../lib/voiceAudio", () => ({ speechRoomOptions: () => ({}) }));
vi.mock("../../lib/microphone", () => ({ microphoneSupport: () => "ok", isMicrophoneUnavailable: () => false }));
vi.mock("./callApi", () => ({ callSocketUrl: () => "test", callApi: {} }));
vi.mock("livekit-client", () => ({
  Room: fakes.FakeRoom,
  Track: { Kind: { Audio: "audio" } },
  RoomEvent: new Proxy({}, { get: (_, name) => name }),
}));

const match = {
  callId: "one", partner: { id: "b", name: "Sam" },
  endsAt: new Date(Date.now() + 300000).toISOString(), liveKit: { url: "test", token: "test" },
};
const receive = async (event: string, data: unknown = match) => {
  await act(async () => { fakes.socket.receive(event, data); });
};
beforeEach(() => { fakes.rooms.length = 0; vi.clearAllMocks(); });
afterEach(cleanup);

describe("Random Call", () => {
  it("preserves mute and the current card across a signaling reconnect", async () => {
    const { result } = renderHook(useRandomCall);
    await receive("rc:matched");
    await act(() => result.current.toggleMute());
    await receive("rc:card", { callId: "one", card: { id: "new" } });
    await receive("rc:resume");
    expect(result.current.card?.id).toBe("new");
    expect(result.current.muted).toBe(true);
    expect(fakes.rooms).toHaveLength(1);
    expect(fakes.rooms[0].localParticipant.setMicrophoneEnabled.mock.calls).toEqual([[true], [false]]);
  });

  it("resumes on a new page with the microphone off", async () => {
    const { result } = renderHook(useRandomCall);
    await receive("rc:resume");
    expect(result.current.muted).toBe(true);
    expect(fakes.rooms[0].localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
  });

  it("releases the room locally and accepts final totals without reopening the call", async () => {
    const { result } = renderHook(useRandomCall);
    await receive("rc:matched");
    act(() => result.current.endCall());
    expect(fakes.rooms[0].disconnect).toHaveBeenCalledOnce();
    expect(result.current.phase).toBe("ended");
    await receive("rc:resume");
    await receive("rc:ended", { callId: "one", reason: "LEFT", endedByYou: true, xp: 7, seconds: 63 });
    await receive("rc:ready", { waiting: 1 });
    expect(result.current.ended).toMatchObject({ xp: 7, seconds: 63 });
    expect(result.current.phase).toBe("ended");
    expect(fakes.rooms).toHaveLength(1);
  });

  it("ignores stale queue events and extensions during a call", async () => {
    const { result } = renderHook(useRandomCall);
    await receive("rc:matched");
    await receive("rc:timeout");
    await receive("rc:left");
    await receive("rc:extend-requested", { callId: "old" });
    await receive("rc:extended", { callId: "old", extensions: 2 });
    expect(result.current.phase).toBe("in-call");
    expect(result.current.partnerWantsExtend).toBe(false);
    expect(result.current.justExtended).toBe(false);
  });

  it("does not open a microphone for a match after cancellation", async () => {
    const { result } = renderHook(useRandomCall);
    act(() => result.current.cancel());
    await receive("rc:matched");
    expect(fakes.rooms).toHaveLength(0);
    expect(fakes.socket.emit).toHaveBeenCalledWith("rc:end", { callId: "one" });
  });

  it("supports retry after a connection failure and clears a resolved mic error", async () => {
    fakes.connect.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(useRandomCall);
    await receive("rc:matched");
    expect(result.current.mediaState).toBe("failed");
    await act(async () => result.current.retryAudio());
    expect(result.current.mediaState).toBe("connected");
    expect(result.current.muted).toBe(true);
    fakes.rooms[1].localParticipant.setMicrophoneEnabled.mockRejectedValueOnce(new Error("permission"));
    await act(() => result.current.toggleMute());
    expect(result.current.micError).toBeTruthy();
    await act(() => result.current.toggleMute());
    expect(result.current.micError).toBeNull();
    expect(result.current.muted).toBe(false);
  });

  it("deduplicates tracks, detaches on unsubscribe and recovers blocked playback", async () => {
    const { result } = renderHook(useRandomCall);
    await receive("rc:matched");
    const room = fakes.rooms[0];
    const el = document.createElement("audio");
    el.pause = vi.fn();
    const track = { kind: "audio", attach: vi.fn(() => el), detach: vi.fn() };
    act(() => {
      room.receive("TrackSubscribed", track);
      room.receive("TrackSubscribed", track);
      room.canPlaybackAudio = false;
      room.receive("AudioPlaybackStatusChanged");
    });
    expect(track.attach).toHaveBeenCalledOnce();
    expect(result.current.playbackBlocked).toBe(true);
    await act(() => result.current.startAudio());
    expect(result.current.playbackBlocked).toBe(false);
    act(() => room.receive("TrackUnsubscribed", track));
    expect(track.detach).toHaveBeenCalledWith(el);
    expect(el.isConnected).toBe(false);
    expect(el.muted).toBe(true);
  });
});
