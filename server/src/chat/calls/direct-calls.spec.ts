import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { effectiveStatus, formatTalkTime, historyLine, nextStatus, RING_TIMEOUT_MS, STALE_ACTIVE_MS, type CallRecord } from './direct-call.rules';
import { DirectCallsService } from './direct-calls.service';

const T0 = new Date('2026-11-26T10:00:00Z');
const record = (over: Partial<CallRecord> = {}): CallRecord => ({
  id: 'c1',
  chatId: 'chat1',
  callerId: 'ann',
  calleeId: 'bob',
  kind: 'AUDIO',
  status: 'RINGING',
  createdAt: T0,
  answeredAt: null,
  endedAt: null,
  ...over,
});

describe('call rules', () => {
  it('a call that rings too long is missed, and a forgotten one has ended', () => {
    expect(effectiveStatus(record(), T0.getTime() + 1000)).toBe('RINGING');
    expect(effectiveStatus(record(), T0.getTime() + RING_TIMEOUT_MS)).toBe('MISSED');
    const active = record({ status: 'ACTIVE', answeredAt: T0 });
    expect(effectiveStatus(active, T0.getTime() + 60_000)).toBe('ACTIVE');
    expect(effectiveStatus(active, T0.getTime() + STALE_ACTIVE_MS)).toBe('ENDED');
  });

  it('only the person called can answer or decline; hanging up a ringing call cancels or declines it', () => {
    const now = T0.getTime() + 1000;
    expect(nextStatus(record(), 'bob', 'accept', now)).toEqual({ status: 'ACTIVE' });
    expect(nextStatus(record(), 'ann', 'accept', now)).toEqual({ error: 'not-yours' });
    expect(nextStatus(record(), 'bob', 'decline', now)).toEqual({ status: 'DECLINED' });
    expect(nextStatus(record(), 'ann', 'end', now)).toEqual({ status: 'CANCELLED' });
    expect(nextStatus(record(), 'bob', 'end', now)).toEqual({ status: 'DECLINED' });
    expect(nextStatus(record({ status: 'ACTIVE', answeredAt: T0 }), 'bob', 'end', now)).toEqual({ status: 'ENDED' });
    expect(nextStatus(record(), 'eve', 'end', now)).toEqual({ error: 'not-yours' });
    expect(nextStatus(record({ status: 'ENDED' }), 'ann', 'end', now)).toEqual({ error: 'over' });
    // Rang out already: too late to answer
    expect(nextStatus(record(), 'bob', 'accept', T0.getTime() + RING_TIMEOUT_MS)).toEqual({ error: 'over' });
  });

  it('leaves a line in the chat for each ending', () => {
    const ended = { ...record({ status: 'ENDED', answeredAt: T0, endedAt: new Date(T0.getTime() + 185_000) }), status: 'ENDED' as const };
    expect(historyLine(ended).content).toBe('Voice call · 3:05');
    expect(historyLine(ended).metadata).toEqual({ call: { id: 'c1', kind: 'AUDIO', status: 'ENDED', seconds: 185, callerId: 'ann' } });
    expect(historyLine({ ...record({ kind: 'VIDEO' }), status: 'MISSED' }).content).toBe('Missed video call');
    expect(historyLine({ ...record(), status: 'DECLINED' }).content).toBe('Voice call declined');
    expect(formatTalkTime(3729)).toBe('1:02:09');
  });
});

describe('DirectCallsService', () => {
  function setup(options: { type?: string; blocked?: boolean } = {}) {
    const calls: any[] = [];
    const users: Record<string, any> = { ann: { id: 'ann', name: 'Ann', avatarUrl: null }, bob: { id: 'bob', name: 'Bob', avatarUrl: null } };
    const withPeople = (c: any) => c && { ...c, caller: users[c.callerId], callee: users[c.calleeId] };
    const matches = (c: any, where: any) =>
      (!where.id || c.id === where.id) &&
      (!where.status || (typeof where.status === 'string' ? c.status === where.status : where.status.in.includes(c.status))) &&
      (!where.OR || where.OR.some((o: any) => Object.entries(o).every(([k, v]) => c[k] === v)));
    const prisma: any = {
      chat: {
        findUnique: jest.fn(async () => ({ id: 'chat1', type: options.type ?? 'PRIVATE', participants: [{ userId: 'ann' }, { userId: 'bob' }] })),
        update: jest.fn(async () => ({})),
      },
      block: { findFirst: jest.fn(async () => (options.blocked ? { id: 'b' } : null)) },
      directCall: {
        create: jest.fn(async ({ data }: any) => {
          const c = { id: `c${calls.length + 1}`, status: 'RINGING', createdAt: new Date(), answeredAt: null, endedAt: null, ...data };
          calls.push(c);
          return withPeople(c);
        }),
        findMany: jest.fn(async ({ where }: any) => calls.filter((c) => matches(c, where)).map(withPeople)),
        findUnique: jest.fn(async ({ where }: any) => withPeople(calls.find((c) => c.id === where.id))),
        update: jest.fn(async ({ where, data }: any) => Object.assign(calls.find((c) => c.id === where.id), data)),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const hit = calls.filter((c) => matches(c, where));
          hit.forEach((c) => Object.assign(c, data));
          return { count: hit.length };
        }),
      },
      message: { create: jest.fn(async ({ data }: any) => ({ id: 'm1', ...data })) },
    };
    const liveKit: any = { getParticipantToken: jest.fn(async () => 'token'), getWebSocketUrl: () => 'ws://lk', endRoom: jest.fn(async () => undefined) };
    const notifications: any = { send: jest.fn(), notify: jest.fn(async () => 1) };
    const broadcaster: any = { emitToChat: jest.fn() };
    const push: any = { sendToUser: jest.fn(async () => 1) };
    const service = new DirectCallsService(prisma, liveKit, notifications, broadcaster, push);
    return { service, calls, prisma, notifications, broadcaster, push, liveKit };
  }

  afterEach(() => jest.useRealTimers());

  it('rings the other person on every device, and pushes to a closed app', async () => {
    const { service, notifications, push } = setup();
    const started = await service.start('ann', 'chat1', 'VIDEO');
    expect(started.liveKit).toMatchObject({ token: 'token', room: `dm-call-${started.call.id}` });
    expect(notifications.send).toHaveBeenCalledWith('bob', 'call:incoming', expect.objectContaining({ kind: 'VIDEO', status: 'RINGING' }));
    expect(push.sendToUser).toHaveBeenCalledWith('bob', expect.objectContaining({ title: 'Ann is calling', tag: `call:${started.call.id}` }));
    service.onModuleDestroy();
  });

  it('only calls in private chats, and never someone blocked', async () => {
    await expect(setup({ type: 'GROUP' }).service.start('ann', 'chat1', 'AUDIO')).rejects.toThrow(ForbiddenException);
    await expect(setup({ blocked: true }).service.start('ann', 'chat1', 'AUDIO')).rejects.toThrow(ForbiddenException);
  });

  it("won't ring someone already in a call", async () => {
    const { service } = setup();
    await service.start('ann', 'chat1', 'AUDIO');
    await expect(service.start('bob', 'chat1', 'AUDIO')).rejects.toThrow(ConflictException);
    service.onModuleDestroy();
  });

  it('answering connects both, and only once', async () => {
    const { service, notifications } = setup();
    const { call } = await service.start('ann', 'chat1', 'AUDIO');
    const answered = await service.accept('bob', call.id);
    expect(answered.call.status).toBe('ACTIVE');
    expect(answered.liveKit.token).toBe('token');
    expect(notifications.send).toHaveBeenCalledWith('ann', 'call:update', expect.objectContaining({ status: 'ACTIVE' }));
    await expect(service.accept('bob', call.id)).rejects.toThrow(ConflictException);
    await expect(service.accept('eve', call.id)).rejects.toThrow(NotFoundException);
  });

  it('hanging up ends it for both, closes the room and leaves the call in the chat', async () => {
    const { service, broadcaster, liveKit, notifications } = setup();
    const { call } = await service.start('ann', 'chat1', 'AUDIO');
    await service.accept('bob', call.id);
    const ended = await service.act('ann', call.id, 'end');
    expect(ended.call.status).toBe('ENDED');
    expect(liveKit.endRoom).toHaveBeenCalledWith(`dm-call-${call.id}`);
    expect(notifications.send).toHaveBeenCalledWith('bob', 'call:update', expect.objectContaining({ status: 'ENDED' }));
    expect(broadcaster.emitToChat).toHaveBeenCalledWith('chat1', 'message:new', expect.objectContaining({ type: 'SYSTEM', content: expect.stringMatching(/^Voice call · /) }));
    // Hanging up again is harmless
    expect((await service.act('bob', call.id, 'end')).call.status).toBe('ENDED');
    expect(broadcaster.emitToChat).toHaveBeenCalledTimes(1);
  });

  it('a call nobody answers is missed, and the person called is told', async () => {
    const { service, notifications, broadcaster } = setup();
    const { call } = await service.start('ann', 'chat1', 'VIDEO');
    // What the ring timer runs after RING_TIMEOUT_MS
    service.onModuleDestroy();
    await service.ringOut(call.id);
    expect(notifications.notify).toHaveBeenCalledWith(['bob'], expect.objectContaining({ title: 'Missed video call from Ann' }));
    expect(broadcaster.emitToChat).toHaveBeenCalledWith('chat1', 'message:new', expect.objectContaining({ content: 'Missed video call' }));
  });
});
