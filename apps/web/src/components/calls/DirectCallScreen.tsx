// apps/web/src/components/calls/DirectCallScreen.tsx
/**
 * The call screen: full screen while ringing or talking (picture edge to edge on video calls, your own camera in a
 * corner), or a small floating bar when minimised so you can keep using the app.
 */

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import type { LocalVideoTrack, RemoteVideoTrack } from "livekit-client";
import { ChevronDown, Loader2, Maximize2, Mic, MicOff, Phone, PhoneOff, SwitchCamera, Video, VideoOff, WifiOff } from "lucide-react";
import { useDirectCall } from "./DirectCallProvider";
import { formatCallTime } from "./callApi";
import { tr } from "../../i18n/core";

/** Plays a camera track in a <video>; sound is played separately */
const TrackVideo: React.FC<{ track: LocalVideoTrack | RemoteVideoTrack; mirror?: boolean; className?: string }> = ({ track, mirror, className }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className={className} style={mirror ? { transform: "scaleX(-1)" } : undefined} />;
};

const Avatar: React.FC<{ name: string; url: string | null; size: number; ringing?: boolean }> = ({ name, url, size, ringing }) => (
  <div className="relative" style={{ width: size, height: size }}>
    {ringing && (
      <>
        <span className="absolute inset-0 rounded-full bg-white/20 animate-ping" style={{ animationDuration: "1.8s" }} />
        <span className="absolute -inset-3 rounded-full border border-white/15" />
      </>
    )}
    {url ? (
      <img src={url} alt="" className="relative h-full w-full rounded-full object-cover ring-4 ring-white/15" />
    ) : (
      <span
        className="relative flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-indigo-400 to-violet-600 font-semibold text-white ring-4 ring-white/15"
        style={{ fontSize: size * 0.38 }}
      >
        {(name || "?").charAt(0).toUpperCase()}
      </span>
    )}
  </div>
);

const RoundButton: React.FC<{
  label: string;
  onClick: () => void;
  tone?: "glass" | "on" | "danger" | "accept";
  big?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ label, onClick, tone = "glass", big, disabled, children }) => (
  <div className="flex flex-col items-center gap-1.5">
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={`flex items-center justify-center rounded-full transition-transform active:scale-95 disabled:opacity-50 ${big ? "h-16 w-16" : "h-14 w-14"} ${
        tone === "danger"
          ? "bg-rose-500 text-white shadow-lg shadow-rose-500/30 hover:bg-rose-600"
          : tone === "accept"
            ? "bg-emerald-500 text-white shadow-lg shadow-emerald-500/30 hover:bg-emerald-600"
            : tone === "on"
              ? "bg-white text-slate-900"
              : "bg-white/15 text-white backdrop-blur-md hover:bg-white/25"
      }`}
    >
      {children}
    </button>
    <span className="text-[11px] font-medium text-white/80">{label}</span>
  </div>
);

/** Seconds since the call was answered, ticking */
function useElapsed(since: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [since]);
  return since ? Math.max(0, (now - new Date(since).getTime()) / 1000) : 0;
}

export const DirectCallScreen: React.FC = () => {
  const ctx = useDirectCall();
  const elapsed = useElapsed(ctx?.phase === "active" ? ctx.call?.answeredAt : null);
  if (!ctx || ctx.phase === "idle" || !ctx.peer) return null;
  const { phase, kind, peer, media, minimized } = ctx;

  const isVideo = kind === "VIDEO" || media.cameraOn;
  const showRemoteVideo = phase === "active" && !!media.remoteVideo && media.remoteCameraOn && !media.peerAway;
  const status =
    phase === "incoming"
      ? kind === "VIDEO"
        ? tr("Incoming video call")
        : tr("Incoming voice call")
      : phase === "outgoing"
        ? ctx.call
          ? tr("Ringing…")
          : tr("Calling…")
        : phase === "connecting"
          ? tr("Connecting…")
          : phase === "ended"
            ? ctx.endedText
            : media.peerAway
              ? tr("{name} lost connection. Waiting…", { name: peer.name.split(" ")[0] })
              : media.reconnecting
                ? tr("Reconnecting…")
                : formatCallTime(elapsed);
  const weak = media.quality === "poor" || media.quality === "lost";

  // ---------------------------------------------------------------- minimised
  if (minimized && phase !== "incoming" && phase !== "ended") {
    return createPortal(
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="fixed bottom-[calc(var(--tabbar-h,0px)+16px)] right-4 z-[200] flex items-center gap-3 rounded-full bg-slate-900/95 py-2 pl-2 pr-2 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-xl lg:bottom-6"
        role="region"
        aria-label={tr("Call in progress")}
      >
        <button type="button" onClick={() => ctx.setMinimized(false)} className="flex items-center gap-3 pr-1" aria-label={tr("Open the call")}>
          {showRemoteVideo && media.remoteVideo ? (
            <TrackVideo track={media.remoteVideo} className="h-11 w-11 rounded-full object-cover" />
          ) : (
            <Avatar name={peer.name} url={peer.avatarUrl} size={44} />
          )}
          <span className="text-left">
            <span className="block max-w-[9rem] truncate text-sm font-semibold">{peer.name}</span>
            <span className="block text-xs tabular-nums text-emerald-300">{status}</span>
          </span>
          <Maximize2 className="h-4 w-4 text-white/60" />
        </button>
        <button type="button" onClick={() => void ctx.toggleMute()} aria-label={media.muted ? tr("Unmute") : tr("Mute")} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
          {media.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => void ctx.hangUp()} aria-label={tr("End call")} className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-500">
          <PhoneOff className="h-4 w-4" />
        </button>
      </motion.div>,
      document.body,
    );
  }

  // ---------------------------------------------------------------- full screen
  return createPortal(
    <AnimatePresence>
      <motion.div
        key="call"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[200] overflow-hidden bg-slate-950 text-white"
        role="dialog"
        aria-modal="true"
        aria-label={tr("Call with {name}", { name: peer.name })}
      >
        {/* Background: their camera, or a soft blurred picture of them */}
        {showRemoteVideo && media.remoteVideo ? (
          <TrackVideo track={media.remoteVideo} className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0">
            {peer.avatarUrl && <img src={peer.avatarUrl} alt="" className="h-full w-full scale-125 object-cover opacity-40 blur-3xl" />}
            <div className="absolute inset-0 bg-gradient-to-b from-indigo-950/80 via-slate-950/85 to-slate-950" />
          </div>
        )}
        {/* Darkened top and bottom so the text and buttons read on any picture */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/60 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/70 to-transparent" />

        {/* Top bar */}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),16px)]">
          {phase !== "incoming" && phase !== "ended" ? (
            <button type="button" onClick={() => ctx.setMinimized(true)} aria-label={tr("Minimise the call")} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 backdrop-blur-md hover:bg-white/20">
              <ChevronDown className="h-5 w-5" />
            </button>
          ) : (
            <span />
          )}
          {weak && phase === "active" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-xs font-medium text-amber-200 backdrop-blur-md">
              <WifiOff className="h-3.5 w-3.5" /> {tr("Weak connection")}
            </span>
          )}
        </div>

        {/* Who and how long */}
        <div className={`absolute inset-x-0 flex flex-col items-center px-6 text-center ${showRemoteVideo ? "top-[max(env(safe-area-inset-top),16px)] mt-2" : "top-[18%]"}`}>
          {!showRemoteVideo && <Avatar name={peer.name} url={peer.avatarUrl} size={128} ringing={phase === "incoming" || (phase === "outgoing" && !!ctx.call)} />}
          <h2 className={`font-semibold tracking-tight drop-shadow ${showRemoteVideo ? "text-lg" : "mt-6 text-3xl"}`}>{peer.name}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm tabular-nums text-white/80 drop-shadow" aria-live="polite">
            {(phase === "connecting" || (phase === "outgoing" && !ctx.call)) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {status}
          </p>
          {phase === "active" && !showRemoteVideo && kind === "VIDEO" && !media.peerAway && (
            <p className="mt-2 text-xs text-white/60">{tr("Their camera is off")}</p>
          )}
        </div>

        {/* Your own camera, in the corner */}
        {media.cameraOn && media.localVideo && phase !== "ended" && (
          <motion.div
            drag
            dragMomentum={false}
            className="absolute right-4 top-[calc(max(env(safe-area-inset-top),16px)+56px)] h-44 w-28 cursor-grab overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/20 active:cursor-grabbing sm:h-56 sm:w-40"
          >
            <TrackVideo track={media.localVideo} mirror={media.facing === "user"} className="h-full w-full object-cover" />
          </motion.div>
        )}

        {/* Controls */}
        <div className="absolute inset-x-0 bottom-0 px-6 pb-[max(env(safe-area-inset-bottom),28px)]">
          {phase === "incoming" ? (
            <div className="mx-auto flex max-w-xs items-start justify-between">
              <RoundButton label={tr("Decline")} tone="danger" big onClick={() => void ctx.decline()}>
                <PhoneOff className="h-7 w-7" />
              </RoundButton>
              <RoundButton label={tr("Accept")} tone="accept" big onClick={() => void ctx.accept()}>
                {kind === "VIDEO" ? <Video className="h-7 w-7" /> : <Phone className="h-7 w-7" />}
              </RoundButton>
            </div>
          ) : phase === "ended" ? (
            <div className="flex justify-center">
              <span className="rounded-full bg-white/10 px-4 py-2 text-sm text-white/80 backdrop-blur-md">{ctx.endedText}</span>
            </div>
          ) : (
            <div className="mx-auto flex max-w-md items-start justify-center gap-5 sm:gap-7">
              <RoundButton label={media.muted ? tr("Unmute") : tr("Mute")} tone={media.muted ? "on" : "glass"} onClick={() => void ctx.toggleMute()} disabled={phase === "connecting"}>
                {media.muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
              </RoundButton>
              <RoundButton label={media.cameraOn ? tr("Camera off") : tr("Camera")} tone={media.cameraOn ? "glass" : "glass"} onClick={() => void ctx.toggleCamera()} disabled={phase === "connecting"}>
                {media.cameraOn ? <Video className="h-6 w-6" /> : <VideoOff className="h-6 w-6" />}
              </RoundButton>
              {isVideo && media.cameraOn && (
                <RoundButton label={tr("Flip")} onClick={() => void ctx.flipCamera()}>
                  <SwitchCamera className="h-6 w-6" />
                </RoundButton>
              )}
              <RoundButton label={tr("End")} tone="danger" onClick={() => void ctx.hangUp()}>
                <PhoneOff className="h-6 w-6" />
              </RoundButton>
            </div>
          )}
        </div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
};

export default DirectCallScreen;
