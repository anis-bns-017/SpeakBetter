// apps/web/src/components/calls/callRoom.ts
/**
 * The LiveKit side of a call. Kept in its own file and loaded only when a call starts or rings, so the voice
 * library (several hundred KB) is not part of every page the app opens.
 */

import {
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type ConnectionQuality,
  type LocalVideoTrack,
  type Participant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteVideoTrack,
  type TrackPublication,
} from "livekit-client";
import { speechRoomOptions } from "../../lib/voiceAudio";
import type { CallConnection, CallKind } from "./callApi";

export interface CallRoomEvents {
  onRemoteAudio: (element: HTMLMediaElement) => void;
  onRemoteAudioGone: () => void;
  onRemoteVideo: (track: RemoteVideoTrack | null, cameraOn: boolean) => void;
  onRemoteCamera: (on: boolean) => void;
  onPeerJoined: () => void;
  onPeerLeft: () => void;
  onReconnecting: (reconnecting: boolean) => void;
  onQuality: (quality: ConnectionQuality) => void;
  /** LiveKit gave up reconnecting */
  onDisconnected: () => void;
}

export interface JoinedCall {
  room: Room;
  localVideo: LocalVideoTrack | null;
  micFailed: unknown;
  cameraFailed: boolean;
}

/** Your camera track, if it is on */
const cameraTrack = (room: Room) =>
  (room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack as LocalVideoTrack | undefined) ?? null;

/** Joins the call's room with the same speech settings as voice rooms, and turns on the mic (and camera) */
export async function joinCallRoom(
  connection: CallConnection,
  kind: CallKind,
  events: CallRoomEvents,
  /** Called with the room before it connects, so hanging up meanwhile can close it */
  onCreated: (room: Room) => void,
  isCurrent: (room: Room) => boolean,
): Promise<JoinedCall | null> {
  const base = speechRoomOptions();
  const room = new Room({
    ...base,
    adaptiveStream: true,
    dynacast: true,
    videoCaptureDefaults: { resolution: VideoPresets.h720.resolution, facingMode: "user" },
  });
  onCreated(room);

  room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
    if (track.kind === Track.Kind.Audio) {
      const el = track.attach();
      el.style.display = "none";
      document.body.appendChild(el);
      events.onRemoteAudio(el);
    } else if (track.kind === Track.Kind.Video) {
      events.onRemoteVideo(track as RemoteVideoTrack, !track.isMuted);
    }
  });
  room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
    track.detach().forEach((el) => el.remove());
    if (track.kind === Track.Kind.Video) events.onRemoteVideo(null, false);
    else events.onRemoteAudioGone();
  });
  const cameraChanged = (on: boolean) => (publication: TrackPublication, participant: Participant) => {
    if (!participant.isLocal && publication.kind === Track.Kind.Video) events.onRemoteCamera(on);
  };
  room.on(RoomEvent.TrackMuted, cameraChanged(false));
  room.on(RoomEvent.TrackUnmuted, cameraChanged(true));
  room.on(RoomEvent.TrackPublished, (publication: RemoteTrackPublication) => {
    if (publication.kind === Track.Kind.Video) events.onRemoteCamera(!publication.isMuted);
  });
  room.on(RoomEvent.ParticipantConnected, () => events.onPeerJoined());
  room.on(RoomEvent.ParticipantDisconnected, () => events.onPeerLeft());
  room.on(RoomEvent.Reconnecting, () => events.onReconnecting(true));
  room.on(RoomEvent.Reconnected, () => events.onReconnecting(false));
  room.on(RoomEvent.ConnectionQualityChanged, (quality: ConnectionQuality, participant: Participant) => {
    if (participant.isLocal) events.onQuality(quality);
  });
  room.on(RoomEvent.Disconnected, () => events.onDisconnected());

  await room.connect(connection.url, connection.token);
  if (!isCurrent(room)) {
    room.removeAllListeners();
    void room.disconnect();
    return null;
  }

  let micFailed: unknown = null;
  try {
    await room.localParticipant.setMicrophoneEnabled(true);
  } catch (error) {
    micFailed = error ?? new Error("microphone");
  }
  let localVideo: LocalVideoTrack | null = null;
  let cameraFailed = false;
  if (kind === "VIDEO") {
    try {
      await room.localParticipant.setCameraEnabled(true);
      localVideo = cameraTrack(room);
    } catch {
      cameraFailed = true;
    }
  }
  return { room, localVideo, micFailed, cameraFailed };
}

/** Turns your camera on or off; returns the camera track when it is on */
export async function setCamera(room: Room, on: boolean, facing: "user" | "environment"): Promise<LocalVideoTrack | null> {
  await room.localParticipant.setCameraEnabled(on, { facingMode: facing });
  return on ? cameraTrack(room) : null;
}
