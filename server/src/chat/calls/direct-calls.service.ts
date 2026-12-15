// server/src/chat/calls/direct-calls.service.ts
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma.service';
import { LiveKitService } from '../../voice/livekit.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PushService } from '../../push/push.service';
import { ChatBroadcaster } from '../realtime/chat-broadcaster';
import { MESSAGE_INCLUDE, presentMessage } from '../chat.presenter';
import {
  effectiveStatus,
  historyLine,
  isLive,
  nextStatus,
  RING_TIMEOUT_MS,
  STALE_ACTIVE_MS,
  type CallAction,
  type CallKind,
  type CallRecord,
  type CallStatus,
} from './direct-call.rules';

const userSelect = { id: true, name: true, avatarUrl: true } as const;

/** The LiveKit room of a call: one per call, for exactly two people */
export const callRoomName = (callId: string) => `dm-call-${callId}`;

/**
 * Voice and video calls between the two people of a private chat. Signalling goes over the notifications socket
 * that every signed-in page keeps open, so a call rings wherever you are in the app. The sound and picture go
 * through LiveKit, like voice rooms.
 */
@Injectable()
export class DirectCallsService implements OnModuleDestroy {
  private readonly logger = new Logger(DirectCallsService.name);
  /** Ring timeouts of calls started on this server */
  private readonly ringTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private prisma: PrismaService,
    private liveKit: LiveKitService,
    private notifications: NotificationsService,
    private broadcaster: ChatBroadcaster,
    @Optional() private push?: PushService,
  ) {}

  onModuleDestroy() {
    for (const timer of this.ringTimers.values()) clearTimeout(timer);
    this.ringTimers.clear();
  }

  private view(call: CallRecord & { caller?: { id: string; name: string; avatarUrl: string | null }; callee?: { id: string; name: string; avatarUrl: string | null } }) {
    return {
      id: call.id,
      chatId: call.chatId,
      kind: call.kind as CallKind,
      status: effectiveStatus(call),
      caller: call.caller ?? { id: call.callerId, name: 'Someone', avatarUrl: null },
      callee: call.callee ?? { id: call.calleeId, name: 'Someone', avatarUrl: null },
      createdAt: call.createdAt,
      answeredAt: call.answeredAt,
    };
  }

  private async connection(callId: string, userId: string, name: string) {
    const room = callRoomName(callId);
    const token = await this.liveKit.getParticipantToken(room, userId, userId, { canPublish: true });
    return { url: this.liveKit.getWebSocketUrl() || 'ws://localhost:18080', token, room, name };
  }

  /** The call you are in or being rung for right now, if any (to restore the screen after a reload) */
  async current(userId: string) {
    const calls = await this.prisma.directCall.findMany({
      where: { OR: [{ callerId: userId }, { calleeId: userId }], status: { in: ['RINGING', 'ACTIVE'] } },
      include: { caller: { select: userSelect }, callee: { select: userSelect } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    for (const call of calls) {
      const status = effectiveStatus(call);
      if (isLive(status)) return this.view(call);
      // Rang out or was cut off while nobody was looking: settle it now
      await this.finish(call, status);
    }
    return null;
  }

  async start(userId: string, chatId: string, kind: CallKind) {
    const chat = await this.prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: { select: { userId: true } } },
    });
    if (!chat || !chat.participants.some((p) => p.userId === userId)) throw new NotFoundException('Chat not found');
    if (chat.type !== 'PRIVATE') throw new ForbiddenException('Calls are for one-to-one chats');
    const calleeId = chat.participants.find((p) => p.userId !== userId)?.userId;
    if (!calleeId) throw new ForbiddenException('There is nobody to call in this chat');

    const blocked = await this.prisma.block.findFirst({
      where: { OR: [{ blockerId: userId, blockedId: calleeId }, { blockerId: calleeId, blockedId: userId }] },
      select: { id: true },
    });
    if (blocked) throw new ForbiddenException("You can't call this person");

    // Someone already in a call can't take another; old calls left open are settled first
    for (const id of [userId, calleeId]) {
      const busy = await this.current(id);
      if (busy) {
        throw new ConflictException(id === userId ? 'Finish your current call first' : 'They are on another call. Try again in a little while.');
      }
    }

    const call = await this.prisma.directCall.create({
      data: { chatId, callerId: userId, calleeId, kind },
      include: { caller: { select: userSelect }, callee: { select: userSelect } },
    });
    let liveKit;
    try {
      liveKit = await this.connection(call.id, userId, call.caller.name);
    } catch (error) {
      this.logger.warn(`Call ${call.id} could not get a LiveKit token: ${(error as Error)?.message}`);
      await this.prisma.directCall.update({ where: { id: call.id }, data: { status: 'CANCELLED', endedAt: new Date() } });
      throw new ServiceUnavailableException('Calls are not available right now. Please try again later.');
    }

    const view = this.view(call);
    this.notifications.send(calleeId, 'call:incoming', view);
    // A closed app still hears about it (the service worker stays quiet while a window is open)
    void this.push
      ?.sendToUser(calleeId, {
        title: `${call.caller.name} is calling`,
        body: kind === 'VIDEO' ? 'Video call · tap to answer' : 'Voice call · tap to answer',
        url: `/chat/${chatId}?call=${call.id}`,
        tag: `call:${call.id}`,
      })
      .catch(() => undefined);

    this.ringTimers.set(
      call.id,
      setTimeout(() => void this.ringOut(call.id), RING_TIMEOUT_MS),
    );
    return { call: view, liveKit };
  }

  async accept(userId: string, callId: string) {
    const call = await this.load(callId, userId);
    const next = nextStatus(call, userId, 'accept');
    if ('error' in next) return this.refuse(call, next.error);
    // Only one device can answer: the first one wins
    const { count } = await this.prisma.directCall.updateMany({
      where: { id: callId, status: 'RINGING' },
      data: { status: 'ACTIVE', answeredAt: new Date() },
    });
    if (!count) throw new ConflictException('This call was already answered or has ended');
    this.clearTimer(callId);
    const updated = await this.load(callId, userId);
    const view = this.view(updated);
    this.notifications.send(call.callerId, 'call:update', view);
    // Your other devices stop ringing
    this.notifications.send(call.calleeId, 'call:update', view);
    return { call: view, liveKit: await this.connection(callId, userId, updated.callee.name) };
  }

  /**
   * Back into a call after a reload or a dropped connection: the caller while it rings, either person once it
   * is answered.
   */
  async rejoin(userId: string, callId: string) {
    const call = await this.load(callId, userId);
    const status = effectiveStatus(call);
    const allowed = status === 'ACTIVE' || (status === 'RINGING' && call.callerId === userId);
    if (!allowed) {
      if (!isLive(status)) await this.finish(call, status);
      throw new ConflictException('This call has already ended');
    }
    const name = call.callerId === userId ? call.caller.name : call.callee.name;
    return { call: this.view(call), liveKit: await this.connection(callId, userId, name) };
  }

  /** Decline (the person called), cancel (the caller, while ringing) or hang up */
  async act(userId: string, callId: string, action: Exclude<CallAction, 'accept'>) {
    const call = await this.load(callId, userId);
    const next = nextStatus(call, userId, action);
    if ('error' in next) {
      // Already over: tell the app so its screen closes, instead of an error
      if (next.error === 'over') return { call: this.view(call) };
      return this.refuse(call, next.error);
    }
    const ended = await this.finish(call, next.status);
    return { call: ended ? this.view(ended) : this.view(call) };
  }

  /** A call that rang for the whole timeout */
  async ringOut(callId: string) {
    this.ringTimers.delete(callId);
    const call = await this.prisma.directCall.findUnique({ where: { id: callId }, include: { caller: { select: userSelect }, callee: { select: userSelect } } });
    if (!call || call.status !== 'RINGING') return;
    const ended = await this.finish(call, 'MISSED');
    if (!ended) return;
    void this.notifications.notify([call.calleeId], {
      type: 'MESSAGE',
      title: `Missed ${call.kind === 'VIDEO' ? 'video' : 'voice'} call from ${call.caller.name}`,
      message: 'Call them back from your chat.',
      actionUrl: `/chat/${call.chatId}`,
      data: { actor: call.caller, callId: call.id, kind: 'missed-call' },
      dedupeKey: `missed-call:${call.id}`,
    });
  }

  // ---------------------------------------------------------------- helpers

  private async load(callId: string, userId: string) {
    const call = await this.prisma.directCall.findUnique({
      where: { id: callId },
      include: { caller: { select: userSelect }, callee: { select: userSelect } },
    });
    // The same answer for a call that isn't yours, so ids can't be probed
    if (!call || (call.callerId !== userId && call.calleeId !== userId)) throw new NotFoundException('Call not found');
    return call;
  }

  private refuse(call: CallRecord, error: string): never {
    if (error === 'over') throw new ConflictException('This call has already ended');
    throw new ForbiddenException(call ? 'You can’t do that in this call' : 'Call not found');
  }

  private clearTimer(callId: string) {
    const timer = this.ringTimers.get(callId);
    if (timer) clearTimeout(timer);
    this.ringTimers.delete(callId);
  }

  /**
   * Moves a live call to its final status once (two people hanging up together can't both do it), tells both
   * sides, closes the LiveKit room and leaves a line in the chat. Returns the call, or null if it was already over.
   */
  private async finish(call: CallRecord, status: CallStatus) {
    const endedAt = new Date(
      // A call that rang out or was cut off ends when that happened, not when someone noticed
      status === 'MISSED'
        ? call.createdAt.getTime() + RING_TIMEOUT_MS
        : status === 'ENDED' && call.answeredAt && Date.now() - call.answeredAt.getTime() >= STALE_ACTIVE_MS
          ? call.answeredAt.getTime() + STALE_ACTIVE_MS
          : Date.now(),
    );
    const { count } = await this.prisma.directCall.updateMany({
      where: { id: call.id, status: { in: ['RINGING', 'ACTIVE'] } },
      data: { status, endedAt },
    });
    this.clearTimer(call.id);
    if (!count) return null;

    const ended = await this.prisma.directCall.findUnique({
      where: { id: call.id },
      include: { caller: { select: userSelect }, callee: { select: userSelect } },
    });
    if (!ended) return null;
    const view = this.view(ended);
    this.notifications.send(ended.callerId, 'call:update', view);
    this.notifications.send(ended.calleeId, 'call:update', view);
    void this.liveKit.endRoom(callRoomName(call.id)).catch(() => undefined);
    await this.leaveHistory({ ...ended, status }).catch((error) =>
      this.logger.warn(`Could not add call ${call.id} to the chat: ${(error as Error)?.message}`),
    );
    return ended;
  }

  /** The call's line in the chat, from the caller, shown to both */
  private async leaveHistory(call: CallRecord & { status: CallStatus }) {
    const { content, metadata } = historyLine(call);
    const message = await this.prisma.message.create({
      data: {
        chatId: call.chatId,
        senderId: call.callerId,
        type: 'SYSTEM',
        content,
        metadata: metadata as Prisma.InputJsonValue,
        // Nobody needs a "new message" badge for their own call
        deliveredAt: new Date(),
      },
      include: MESSAGE_INCLUDE,
    });
    await this.prisma.chat.update({ where: { id: call.chatId }, data: { updatedAt: new Date() } });
    this.broadcaster.emitToChat(call.chatId, 'message:new', presentMessage(message));
  }
}
