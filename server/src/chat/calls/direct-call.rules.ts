// server/src/chat/calls/direct-call.rules.ts
/**
 * The rules of a call between the two people of a private chat: who may do what, when ringing gives up, and what
 * the call leaves behind in the chat. Pure, so they can be tested without a database or LiveKit.
 */

export type CallKind = 'AUDIO' | 'VIDEO';
export type CallStatus = 'RINGING' | 'ACTIVE' | 'ENDED' | 'MISSED' | 'DECLINED' | 'CANCELLED';
export type CallAction = 'accept' | 'decline' | 'end';

export const CALL_KINDS: readonly CallKind[] = ['AUDIO', 'VIDEO'];
/** How long a call rings before it counts as missed */
export const RING_TIMEOUT_MS = 45_000;
/** An answered call with no end this old was cut off (a crash, a closed laptop) */
export const STALE_ACTIVE_MS = 4 * 60 * 60 * 1000;

export interface CallRecord {
  id: string;
  chatId: string;
  callerId: string;
  calleeId: string;
  kind: string;
  status: string;
  createdAt: Date;
  answeredAt: Date | null;
  endedAt: Date | null;
}

export const isCallKind = (value: unknown): value is CallKind => value === 'AUDIO' || value === 'VIDEO';
export const isLive = (status: string) => status === 'RINGING' || status === 'ACTIVE';

/** The status as it really is now: a call nobody answered in time was missed, a forgotten one has ended */
export function effectiveStatus(call: CallRecord, now = Date.now()): CallStatus {
  if (call.status === 'RINGING' && now - call.createdAt.getTime() >= RING_TIMEOUT_MS) return 'MISSED';
  if (call.status === 'ACTIVE' && call.answeredAt && now - call.answeredAt.getTime() >= STALE_ACTIVE_MS) return 'ENDED';
  return call.status as CallStatus;
}

/**
 * What `userId` doing `action` turns the call into, or why not. Ending a call that still rings means cancelling it
 * (the caller) or declining it (the person called).
 */
export function nextStatus(call: CallRecord, userId: string, action: CallAction, now = Date.now()): { status: CallStatus } | { error: string } {
  const status = effectiveStatus(call, now);
  const isCaller = call.callerId === userId;
  const isCallee = call.calleeId === userId;
  if (!isCaller && !isCallee) return { error: 'not-yours' };
  if (!isLive(status)) return { error: 'over' };

  if (action === 'accept') {
    if (!isCallee) return { error: 'not-yours' };
    if (status !== 'RINGING') return { error: 'over' };
    return { status: 'ACTIVE' };
  }
  if (action === 'decline') {
    if (!isCallee || status !== 'RINGING') return { error: 'not-yours' };
    return { status: 'DECLINED' };
  }
  // end
  if (status === 'RINGING') return { status: isCaller ? 'CANCELLED' : 'DECLINED' };
  return { status: 'ENDED' };
}

/** Whole seconds the two people talked */
export function talkSeconds(call: Pick<CallRecord, 'answeredAt' | 'endedAt'>): number {
  if (!call.answeredAt || !call.endedAt) return 0;
  return Math.max(0, Math.round((call.endedAt.getTime() - call.answeredAt.getTime()) / 1000));
}

/** "3:05", "1:02:09" */
export function formatTalkTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The line the call leaves in the chat (the app words it for each side from the metadata) */
export function historyLine(call: CallRecord & { status: CallStatus }): { content: string; metadata: Record<string, unknown> } {
  const what = call.kind === 'VIDEO' ? 'Video call' : 'Voice call';
  const seconds = talkSeconds(call);
  const content =
    call.status === 'ENDED'
      ? `${what} · ${formatTalkTime(seconds)}`
      : call.status === 'DECLINED'
        ? `${what} declined`
        : `Missed ${what.toLowerCase()}`;
  return {
    content,
    metadata: { call: { id: call.id, kind: call.kind, status: call.status, seconds, callerId: call.callerId } },
  };
}
