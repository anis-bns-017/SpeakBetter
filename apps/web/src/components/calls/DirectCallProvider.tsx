// apps/web/src/components/calls/DirectCallProvider.tsx
/**
 * Voice and video calls in private chats, for the whole signed-in app: an incoming call rings on any page, and a
 * call keeps going while you move around the app. Signalling arrives through the notifications socket (forwarded
 * by NotificationsLive as "sb:call" events); sound and picture go through LiveKit with the same speech settings
 * as voice rooms.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ConnectionQuality, LocalVideoTrack, RemoteVideoTrack, Room } from "livekit-client";
import { toast } from "sonner";
import { useAuth } from "../../contexts/useAuth";
import { microphoneErrorMessage, microphoneSupport, microphoneUnavailableMessage } from "../../lib/microphone";
import { tr } from "../../i18n/core";
import { API_URL } from "../../lib/api/serverUrl";
import {
  callApi,
  callErrorMessage,
  isLiveStatus,
  playCallTone,
  type CallConnection,
  type CallKind,
  type CallPerson,
  type DirectCall,
} from "./callApi";
import { DirectCallScreen } from "./DirectCallScreen";

export type CallPhase = "idle" | "outgoing" | "incoming" | "connecting" | "active" | "ended";

/** How long the other person may be gone (a dropped connection) before the call ends */
const PEER_AWAY_MS = 20_000;
/** How long "Call ended" stays on screen */
const ENDED_SCREEN_MS = 1800;

export interface CallMedia {
  muted: boolean;
  cameraOn: boolean;
  facing: "user" | "environment";
  localVideo: LocalVideoTrack | null;
  remoteVideo: RemoteVideoTrack | null;
  remoteCameraOn: boolean;
  quality: ConnectionQuality;
  reconnecting: boolean;
  peerAway: boolean;
}

export interface CallContextValue {
  phase: CallPhase;
  call: DirectCall | null;
  kind: CallKind;
  peer: CallPerson | null;
  /** Why the call ended, shown for a moment ("No answer", "Call ended · 3:05") */
  endedText: string;
  media: CallMedia;
  minimized: boolean;
  setMinimized: (value: boolean) => void;
  startCall: (chatId: string, kind: CallKind, peer: CallPerson) => Promise<void>;
  accept: () => Promise<void>;
  decline: () => Promise<void>;
  hangUp: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  flipCamera: () => Promise<void>;
}

const INITIAL_MEDIA: CallMedia = {
  muted: false,
  cameraOn: false,
  facing: "user",
  localVideo: null,
  remoteVideo: null,
  remoteCameraOn: true,
  quality: "unknown" as ConnectionQuality,
  reconnecting: false,
  peerAway: false,
};

const CallContext = createContext<CallContextValue | null>(null);

/** Calls in the current page: null outside the signed-in app */
// eslint-disable-next-line react-refresh/only-export-components
export const useDirectCall = () => useContext(CallContext);

export const DirectCallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const myId = user?.id ?? "";

  const [phase, setPhase] = useState<CallPhase>("idle");
  const [call, setCall] = useState<DirectCall | null>(null);
  const [kind, setKind] = useState<CallKind>("AUDIO");
  const [peer, setPeer] = useState<CallPerson | null>(null);
  const [endedText, setEndedText] = useState("");
  const [media, setMedia] = useState<CallMedia>(INITIAL_MEDIA);
  const [minimized, setMinimized] = useState(false);

  const roomRef = useRef<Room | null>(null);
  const audioEls = useRef<HTMLMediaElement[]>([]);
  const peerTimer = useRef<number | null>(null);
  const endedTimer = useRef<number | null>(null);
  const callRef = useRef<DirectCall | null>(null);
  const phaseRef = useRef<CallPhase>("idle");
  useEffect(() => {
    callRef.current = call;
    phaseRef.current = phase;
  });

  const patchMedia = useCallback((patch: Partial<CallMedia>) => setMedia((m) => ({ ...m, ...patch })), []);

  // ------------------------------------------------------------------ media

  const teardown = useCallback(() => {
    if (peerTimer.current) window.clearTimeout(peerTimer.current);
    peerTimer.current = null;
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      room.removeAllListeners();
      void room.disconnect().catch(() => undefined);
    }
    for (const el of audioEls.current) {
      try {
        el.pause();
        (el as HTMLMediaElement & { srcObject: MediaStream | null }).srcObject = null;
        el.remove();
      } catch {
        /* already gone */
      }
    }
    audioEls.current = [];
    setMedia(INITIAL_MEDIA);
  }, []);

  /** Shows why it ended for a moment, then closes the call screen */
  const finish = useCallback(
    (text: string) => {
      teardown();
      setEndedText(text);
      setPhase("ended");
      phaseRef.current = "ended";
      setMinimized(false);
      if (endedTimer.current) window.clearTimeout(endedTimer.current);
      endedTimer.current = window.setTimeout(() => {
        setPhase("idle");
        setCall(null);
        setPeer(null);
        setEndedText("");
      }, ENDED_SCREEN_MS);
    },
    [teardown],
  );

  const hangUpRef = useRef<() => Promise<void>>(async () => undefined);

  const connect = useCallback(
    async (connection: CallConnection, callKind: CallKind) => {
      teardown();
      // The voice library loads only now, the first time a call starts or rings
      const { joinCallRoom } = await import("./callRoom");
      const joined = await joinCallRoom(
        connection,
        callKind,
        {
          onRemoteAudio: (el) => audioEls.current.push(el),
          onRemoteAudioGone: () => {
            audioEls.current = audioEls.current.filter((el) => el.isConnected);
          },
          onRemoteVideo: (track, cameraOn) => patchMedia(track ? { remoteVideo: track, remoteCameraOn: cameraOn } : { remoteVideo: null }),
          onRemoteCamera: (on) => patchMedia({ remoteCameraOn: on }),
          onPeerJoined: () => {
            if (peerTimer.current) window.clearTimeout(peerTimer.current);
            peerTimer.current = null;
            patchMedia({ peerAway: false });
            // They are in the room, so they answered, even if the "answered" message got lost on the way
            if (phaseRef.current === "outgoing") setPhase("active");
          },
          onPeerLeft: () => {
            if (phaseRef.current !== "active") return;
            patchMedia({ peerAway: true, remoteVideo: null });
            // They may come back (a network change); if not, the call is over
            peerTimer.current = window.setTimeout(() => void hangUpRef.current(), PEER_AWAY_MS);
          },
          onReconnecting: (reconnecting) => patchMedia({ reconnecting }),
          onQuality: (quality) => patchMedia({ quality }),
          onDisconnected: () => {
            // LiveKit gave up reconnecting: the call can't go on from this device
            if (phaseRef.current === "active" || phaseRef.current === "outgoing") void hangUpRef.current();
          },
        },
        (room) => {
          roomRef.current = room;
        },
        (room) => roomRef.current === room,
      );
      if (!joined) return;
      // Hung up (or the call ended) while the microphone and camera were starting: nothing may stay on
      if (roomRef.current !== joined.room) {
        joined.room.removeAllListeners();
        void joined.room.disconnect().catch(() => undefined);
        return;
      }
      if (joined.micFailed) {
        patchMedia({ muted: true });
        toast.error(microphoneErrorMessage(joined.micFailed));
      }
      if (joined.localVideo) patchMedia({ cameraOn: true, localVideo: joined.localVideo });
      if (joined.cameraFailed) toast.error(tr("Your camera isn't available, so this call continues with voice only."));
    },
    [patchMedia, teardown],
  );

  // ------------------------------------------------------------------ actions

  const startCall = useCallback(
    async (chatId: string, callKind: CallKind, person: CallPerson) => {
      if (phaseRef.current !== "idle" && phaseRef.current !== "ended") {
        toast.error(tr("Finish your current call first"));
        return;
      }
      const support = microphoneSupport();
      if (support !== "ok") {
        toast.error(microphoneUnavailableMessage(support));
        return;
      }
      setKind(callKind);
      setPeer(person);
      setCall(null);
      setMinimized(false);
      setPhase("outgoing");
      // Read by the awaits below before React has re-rendered
      phaseRef.current = "outgoing";
      try {
        const started = await callApi.start(chatId, callKind);
        // Hung up before the server answered: the call it just made must not ring on the other side
        if (phaseRef.current !== "outgoing") {
          await callApi.end(started.call.id).catch(() => undefined);
          return;
        }
        setCall(started.call);
        callRef.current = started.call;
        // The caller joins right away (and sees their own camera) while it rings on the other side
        await connect(started.liveKit, callKind);
      } catch (error) {
        teardown();
        setPhase("idle");
        setPeer(null);
        toast.error(callErrorMessage(error, tr("Couldn't start the call. Please try again.")));
      }
    },
    [connect, teardown],
  );

  const accept = useCallback(async () => {
    const current = callRef.current;
    if (!current) return;
    setPhase("connecting");
    phaseRef.current = "connecting";
    try {
      const answered = await callApi.accept(current.id);
      setCall(answered.call);
      await connect(answered.liveKit, answered.call.kind);
      // Still answering (not hung up or ended by the other side meanwhile)
      if (phaseRef.current === "connecting") setPhase("active");
    } catch (error) {
      finish(callErrorMessage(error, tr("Couldn't answer the call")));
    }
  }, [connect, finish]);

  const decline = useCallback(async () => {
    const current = callRef.current;
    if (!current) return;
    finish(tr("Call declined"));
    await callApi.decline(current.id).catch(() => undefined);
  }, [finish]);

  const hangUp = useCallback(async () => {
    const current = callRef.current;
    const answeredAt = current?.answeredAt ? new Date(current.answeredAt).getTime() : null;
    finish(answeredAt ? tr("Call ended") : tr("Call cancelled"));
    if (current) await callApi.end(current.id).catch(() => undefined);
  }, [finish]);
  useEffect(() => {
    hangUpRef.current = hangUp;
  });

  const toggleMute = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !media.muted;
    try {
      await room.localParticipant.setMicrophoneEnabled(!next);
      patchMedia({ muted: next });
    } catch (error) {
      toast.error(microphoneErrorMessage(error));
    }
  }, [media.muted, patchMedia]);

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !media.cameraOn;
    try {
      const { setCamera } = await import("./callRoom");
      const local = await setCamera(room, next, media.facing);
      patchMedia({ cameraOn: next, localVideo: local });
    } catch {
      toast.error(tr("Your camera isn't available. Check that no other app is using it and that it's allowed for this site."));
    }
  }, [media.cameraOn, media.facing, patchMedia]);

  const flipCamera = useCallback(async () => {
    const track = media.localVideo;
    if (!track) return;
    const facing = media.facing === "user" ? "environment" : "user";
    try {
      await track.restartTrack({ facingMode: facing });
      patchMedia({ facing });
    } catch {
      toast.error(tr("This device has only one camera"));
    }
  }, [media.localVideo, media.facing, patchMedia]);

  // ------------------------------------------------------------------ signalling

  const handleUpdate = useCallback(
    (update: DirectCall) => {
      const current = callRef.current;
      if (!current || update.id !== current.id) return;
      const iAmCaller = update.caller.id === myId;
      if (update.status === "ACTIVE") {
        setCall(update);
        if (phaseRef.current === "outgoing") setPhase("active");
        // Answered on another of my devices: this one stops ringing
        else if (phaseRef.current === "incoming") finish(tr("Answered on another device"));
        return;
      }
      if (isLiveStatus(update.status)) return;
      const text =
        update.status === "DECLINED"
          ? iAmCaller
            ? tr("They can't answer right now")
            : tr("Call declined")
          : update.status === "MISSED"
            ? iAmCaller
              ? tr("No answer")
              : tr("Missed call")
            : update.status === "CANCELLED"
              ? iAmCaller
                ? tr("Call cancelled")
                : tr("Missed call")
              : tr("Call ended");
      if (phaseRef.current !== "idle" && phaseRef.current !== "ended") finish(text);
    },
    [finish, myId],
  );

  const handleIncoming = useCallback(
    (incoming: DirectCall) => {
      if (incoming.callee.id !== myId) return;
      if (phaseRef.current !== "idle" && phaseRef.current !== "ended") return;
      if (endedTimer.current) window.clearTimeout(endedTimer.current);
      setCall(incoming);
      setKind(incoming.kind);
      setPeer(incoming.caller);
      setEndedText("");
      setMinimized(false);
      setPhase("incoming");
      if (document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          const note = new Notification(tr("{name} is calling", { name: incoming.caller.name }), {
            body: incoming.kind === "VIDEO" ? tr("Video call") : tr("Voice call"),
            tag: `call:${incoming.id}`,
          });
          note.onclick = () => window.focus();
        } catch {
          /* some browsers only allow this from a service worker */
        }
      }
    },
    [myId],
  );

  /** After a reload or a dropped socket: ring again, or go back into the call */
  const sync = useCallback(async () => {
    if (!myId || (phaseRef.current !== "idle" && phaseRef.current !== "ended")) return;
    const current = await callApi.current().catch(() => null);
    if (!current || !isLiveStatus(current.status)) return;
    if (current.status === "RINGING" && current.callee.id === myId) {
      handleIncoming(current);
      return;
    }
    const other = current.caller.id === myId ? current.callee : current.caller;
    setCall(current);
    setKind(current.kind);
    setPeer(other);
    const resuming = current.status === "ACTIVE" ? "connecting" : "outgoing";
    setPhase(resuming);
    phaseRef.current = resuming;
    try {
      const joined = await callApi.join(current.id);
      setCall(joined.call);
      await connect(joined.liveKit, joined.call.kind);
      if (phaseRef.current === "connecting" || phaseRef.current === "outgoing") {
        setPhase(joined.call.status === "ACTIVE" ? "active" : "outgoing");
      }
    } catch {
      teardown();
      setPhase("idle");
      setCall(null);
      setPeer(null);
    }
  }, [connect, handleIncoming, myId, teardown]);

  useEffect(() => {
    const onCall = (event: Event) => {
      const detail = (event as CustomEvent<{ type: "incoming" | "update"; call: DirectCall }>).detail;
      if (!detail?.call) return;
      if (detail.type === "incoming") handleIncoming(detail.call);
      else handleUpdate(detail.call);
    };
    const onSync = () => void sync();
    window.addEventListener("sb:call", onCall);
    window.addEventListener("sb:call-sync", onSync);
    return () => {
      window.removeEventListener("sb:call", onCall);
      window.removeEventListener("sb:call-sync", onSync);
    };
  }, [handleIncoming, handleUpdate, sync]);

  // Once signed in: anything ringing or going on for us?
  useEffect(() => {
    if (!myId) return;
    const t = window.setTimeout(() => void sync(), 800);
    return () => window.clearTimeout(t);
  }, [myId, sync]);

  // Ringing sounds
  useEffect(() => {
    if (phase !== "incoming" && phase !== "outgoing") return;
    // The caller hears ringing only once the call exists on the server
    if (phase === "outgoing" && !call) return;
    return playCallTone(phase === "incoming" ? "incoming" : "outgoing");
  }, [phase, call]);

  // Signing out or closing the page ends the call properly
  useEffect(() => {
    const onLeave = (event: PageTransitionEvent) => {
      // Kept for "back": the page (and the call) comes back as it was
      if (event.persisted) return;
      const current = callRef.current;
      if (current && phaseRef.current !== "idle" && phaseRef.current !== "ended") {
        // keepalive: the request still goes out while the page closes
        void fetch(`${API_URL}/calls/${current.id}/end`, { method: "POST", credentials: "include", keepalive: true }).catch(() => undefined);
      }
    };
    window.addEventListener("pagehide", onLeave);
    return () => window.removeEventListener("pagehide", onLeave);
  }, []);
  useEffect(() => {
    if (!myId && phaseRef.current !== "idle") {
      teardown();
      // Signed out: the call screen must close
      setPhase("idle");
    }
  }, [myId, teardown]);
  useEffect(() => () => teardown(), [teardown]);

  const value = useMemo<CallContextValue>(
    () => ({
      phase,
      call,
      kind,
      peer,
      endedText,
      media,
      minimized,
      setMinimized,
      startCall,
      accept,
      decline,
      hangUp,
      toggleMute,
      toggleCamera,
      flipCamera,
    }),
    [phase, call, kind, peer, endedText, media, minimized, startCall, accept, decline, hangUp, toggleMute, toggleCamera, flipCamera],
  );

  return (
    <CallContext.Provider value={value}>
      {children}
      {phase !== "idle" && <DirectCallScreen />}
    </CallContext.Provider>
  );
};

export default DirectCallProvider;
