// apps/web/src/components/calls/CallHistoryLine.tsx
/** A finished call in the chat: "Voice call · 3:05", "Missed video call", with a way to call back */

import React from "react";
import { format } from "date-fns";
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from "lucide-react";
import { tr } from "../../i18n/core";
import { formatCallTime } from "./callApi";

export interface CallHistory {
  id: string;
  kind: "AUDIO" | "VIDEO";
  status: "ENDED" | "MISSED" | "DECLINED" | "CANCELLED";
  seconds: number;
  callerId: string;
}

export const CallHistoryLine: React.FC<{
  call: CallHistory;
  at: string;
  myId: string;
  onCallBack?: (kind: "AUDIO" | "VIDEO") => void;
}> = ({ call, at, myId, onCallBack }) => {
  const mine = call.callerId === myId;
  const video = call.kind === "VIDEO";
  const talked = call.status === "ENDED" && call.seconds > 0;
  // Worded from your side: you missed it, you declined it, or they didn't answer
  const declinedByMe = !mine && call.status === "DECLINED";
  const missedByMe = !mine && !talked && !declinedByMe;
  const title = talked
    ? video
      ? tr("Video call")
      : tr("Voice call")
    : mine
      ? call.status === "DECLINED"
        ? tr("Call declined")
        : tr("No answer")
      : declinedByMe
        ? video
          ? tr("You declined a video call")
          : tr("You declined a voice call")
        : video
          ? tr("Missed video call")
          : tr("Missed voice call");
  const Icon = talked ? (mine ? PhoneOutgoing : PhoneIncoming) : missedByMe ? PhoneMissed : PhoneOutgoing;

  return (
    <div className={`my-2 flex px-4 ${mine ? "justify-end" : "justify-start"}`}>
      <div className="flex items-center gap-3 rounded-2xl bg-white px-3.5 py-2.5 shadow-sm ring-1 ring-black/5 dark:bg-white/[0.06] dark:ring-white/10">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
            missedByMe ? "bg-rose-500/10 text-rose-500" : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          }`}
        >
          {video ? <Video className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
        </span>
        <span className="min-w-0">
          <span className={`block text-sm font-semibold ${missedByMe ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-slate-100"}`}>{title}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            {format(new Date(at), "HH:mm")}
            {talked ? ` · ${formatCallTime(call.seconds)}` : ""}
          </span>
        </span>
        {onCallBack && (
          <button
            type="button"
            onClick={() => onCallBack(call.kind)}
            aria-label={tr("Call back")}
            title={tr("Call back")}
            className="ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300"
          >
            {video ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  );
};

export default CallHistoryLine;
