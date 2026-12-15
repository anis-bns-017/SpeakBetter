// apps/web/src/components/calls/callApi.ts
import { apiClient } from "../../lib/api/client";

export type CallKind = "AUDIO" | "VIDEO";
export type CallStatus = "RINGING" | "ACTIVE" | "ENDED" | "MISSED" | "DECLINED" | "CANCELLED";

export interface CallPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface DirectCall {
  id: string;
  chatId: string;
  kind: CallKind;
  status: CallStatus;
  caller: CallPerson;
  callee: CallPerson;
  createdAt: string;
  answeredAt: string | null;
}

export interface CallConnection {
  url: string;
  token: string;
  room: string;
}

interface WithConnection {
  call: DirectCall;
  liveKit: CallConnection;
}

export const isLiveStatus = (status: CallStatus) => status === "RINGING" || status === "ACTIVE";

export const callApi = {
  start: async (chatId: string, kind: CallKind) => (await apiClient.post<WithConnection>(`/chat/${chatId}/calls`, { kind })).data,
  current: async () => (await apiClient.get<{ call: DirectCall | null }>("/calls/current")).data.call,
  accept: async (id: string) => (await apiClient.post<WithConnection>(`/calls/${id}/accept`)).data,
  join: async (id: string) => (await apiClient.post<WithConnection>(`/calls/${id}/join`)).data,
  decline: async (id: string) => (await apiClient.post<{ call: DirectCall }>(`/calls/${id}/decline`)).data,
  end: async (id: string) => (await apiClient.post<{ call: DirectCall }>(`/calls/${id}/end`)).data,
};

/** The server's message for a failed request, or a fallback */
export const callErrorMessage = (error: unknown, fallback: string): string => {
  const message = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof message === "string" ? message : fallback;
};

/** "3:05", "1:02:09" */
export function formatCallTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * A soft tone made in the browser (no sound files to download): the ring of an incoming call, or the "it's
 * ringing" tone the caller hears. Returns a function that stops it.
 */
export function playCallTone(kind: "incoming" | "outgoing"): () => void {
  const Ctx =
    typeof window !== "undefined"
      ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;
  if (!Ctx) return () => undefined;
  let context: AudioContext;
  try {
    context = new Ctx();
  } catch {
    return () => undefined;
  }
  void context.resume().catch(() => undefined);
  const master = context.createGain();
  master.gain.value = kind === "incoming" ? 0.22 : 0.08;
  master.connect(context.destination);

  const note = (frequency: number, at: number, length: number) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(1, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(master);
    osc.start(at);
    osc.stop(at + length + 0.05);
  };
  const ring = () => {
    const t = context.currentTime + 0.05;
    if (kind === "incoming") {
      // A rising three-note chime, twice
      [0, 0.9].forEach((offset) => {
        note(659.25, t + offset, 0.22);
        note(830.61, t + offset + 0.18, 0.22);
        note(987.77, t + offset + 0.36, 0.35);
      });
    } else {
      // A gentle double beep, like a phone ringing on the other end
      note(440, t, 0.4);
      note(480, t, 0.4);
      note(440, t + 0.5, 0.4);
      note(480, t + 0.5, 0.4);
    }
    if (kind === "incoming") navigator.vibrate?.([400, 200, 400]);
  };
  ring();
  const timer = window.setInterval(ring, kind === "incoming" ? 2600 : 3000);
  return () => {
    window.clearInterval(timer);
    navigator.vibrate?.(0);
    void context.close().catch(() => undefined);
  };
}
