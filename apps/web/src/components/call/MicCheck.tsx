// apps/web/src/components/call/MicCheck.tsx
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Loader2 } from "lucide-react";
import { COLORS } from "../voice/lobby/lobbyTheme";
import { tr } from "../../i18n/core";
import { getMicrophone, isMicrophoneUnavailable } from "../../lib/microphone";

type State = "idle" | "starting" | "listening" | "heard" | "denied" | "missing" | "unavailable";

/** Listens to your microphone for a few seconds and shows a level meter before you queue */
export const MicCheck: React.FC = () => {
  const [state, setState] = useState<State>("idle");
  const [level, setLevel] = useState(0);
  const [label, setLabel] = useState("");
  /** Why this page can't use the microphone at all (plain http, old browser) */
  const [unavailable, setUnavailable] = useState("");
  const stopRef = useRef<(() => void) | null>(null);

  const attempt = useRef(0);
  const stop = useCallback(() => {
    attempt.current++;
    stopRef.current?.();
    stopRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  const start = async () => {
    stop();
    const current = attempt.current;
    setState("starting");
    setLevel(0);
    let stream: MediaStream;
    try {
      stream = await getMicrophone(true);
    } catch (error) {
      if (current !== attempt.current) return;
      if (isMicrophoneUnavailable(error)) {
        setUnavailable(error.message);
        setState("unavailable");
        return;
      }
      const name = (error as DOMException)?.name;
      setState(name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "denied");
      return;
    }
    if (current !== attempt.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    setLabel(stream.getAudioTracks()[0]?.label ?? "");

    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    let context: AudioContext | undefined;
    let analyser: AnalyserNode;
    try {
      context = new AudioCtx();
      analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      void context?.close().catch(() => undefined);
      setUnavailable(tr("This browser can’t display the microphone level."));
      setState("unavailable");
      return;
    }
    const data = new Uint8Array(analyser.fftSize);

    let frame = 0;
    let heard = false;
    const startedAt = performance.now();
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const sample of data) peak = Math.max(peak, Math.abs(sample - 128));
      const value = Math.min(1, peak / 64);
      setLevel(value);
      if (value > 0.18 && !heard) {
        heard = true;
        cleanup();
        return;
      }
      if (performance.now() - startedAt < 12_000) frame = requestAnimationFrame(tick);
      else cleanup();
    };
    const cleanup = () => {
      stopRef.current = null;
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((t) => t.stop());
      void context?.close().catch(() => undefined);
      setLevel(0);
      setState(heard ? "heard" : "idle");
    };
    stopRef.current = cleanup;
    setState("listening");
    frame = requestAnimationFrame(tick);
  };

  const failed = state === "denied" || state === "missing" || state === "unavailable";

  return (
    <div className="mt-5 rounded-2xl border p-4" style={{ borderColor: COLORS.border }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium" style={{ color: COLORS.textPrimary }}>
            {tr("Check your microphone")}</p>
          <p className={`${state === "unavailable" ? "" : "truncate "}text-xs`} style={{ color: failed ? COLORS.danger : COLORS.textMuted }} role={failed ? "alert" : undefined}>
            {state === "idle" && tr("Make sure your partner can hear you.")}
            {state === "starting" && tr("Waiting for permission...")}
            {state === "listening" && tr("Say something, like “hello, how are you?”")}
            {state === "heard" && tr("Your microphone works{value}", { value: label ? `: ${label}` : "." })}
            {state === "denied" && tr("Microphone access is blocked. Allow it in your browser's address bar.")}
            {state === "missing" && tr("No microphone found. Plug one in or pick another device.")}
            {state === "unavailable" && unavailable}
          </p>
        </div>
        <button
          onClick={state === "listening" ? stop : start}
          disabled={state === "starting"}
          className="inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-colors hover:bg-white/5 disabled:opacity-60"
          style={{ borderColor: COLORS.borderLight, color: COLORS.textPrimary }}
        >
          {state === "starting" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : failed ? (
            <MicOff className="h-4 w-4" style={{ color: COLORS.danger }} />
          ) : (
            <Mic className="h-4 w-4" style={{ color: COLORS.live }} />
          )}
          {state === "listening" ? tr("Stop") : state === "idle" || failed ? tr("Test") : tr("Test again")}
        </button>
      </div>
      {state === "listening" && (
        <div
          className="mt-3 h-2 overflow-hidden rounded-full"
          style={{ background: COLORS.border }}
          role="meter"
          aria-label={tr("Microphone level")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
        >
          <div
            className="h-full rounded-full"
            style={{
              width: `${Math.round(level * 100)}%`,
              background: level > 0.85 ? COLORS.danger : COLORS.live,
              transition: "width 60ms linear",
            }}
          />
        </div>
      )}
    </div>
  );
};
