// Privacy rules around people's messages and presence: a deleted message keeps nothing, and someone's online time
// is only shown when they (and the viewer) allow it.
jest.mock('./cloudinary-assets', () => ({ destroyCloudinaryUrl: jest.fn().mockResolvedValue(undefined) }));

import { ChatService } from './chat.service';
import { FriendsService } from '../friends/friends.service';
import { destroyCloudinaryUrl } from './cloudinary-assets';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('deleting a message', () => {
  function setup(options: { stillUsedElsewhere?: boolean } = {}) {
    const message = {
      id: 'm1',
      chatId: 'c1',
      communityId: null,
      senderId: 'me',
      mediaUrl: 'https://res.cloudinary.com/x/voice.mp3',
      fileUrl: null,
      chat: { participants: [{ userId: 'me', role: 'MEMBER' }, { userId: 'them', role: 'MEMBER' }] },
    };
    const prisma: any = {
      message: {
        findUnique: jest.fn().mockResolvedValue(message),
        update: jest.fn((args: unknown) => ({ op: 'update', args })),
        count: jest.fn().mockResolvedValue(options.stillUsedElsewhere ? 1 : 0),
      },
      messageAttachment: {
        findMany: jest.fn().mockResolvedValue([{ url: 'https://res.cloudinary.com/x/photo.jpg' }]),
        deleteMany: jest.fn(() => ({ op: 'attachments' })),
      },
      messageTranslation: { deleteMany: jest.fn(() => ({ op: 'translations' })) },
      reaction: { deleteMany: jest.fn(() => ({ op: 'reactions' })) },
      $transaction: jest.fn((ops: unknown[]) => Promise.resolve(ops.map((op, i) => (i === 3 ? { id: 'm1', isDeleted: true } : op)))),
    };
    const service = new ChatService(prisma, {} as any, {} as any);
    return { service, prisma };
  }

  beforeEach(() => (destroyCloudinaryUrl as jest.Mock).mockClear());

  it('clears the text, links, data, files, translations and reactions', async () => {
    const { service, prisma } = setup();
    const result = await service.deleteMessage('me', 'm1');
    expect(result).toEqual({ id: 'm1', isDeleted: true });

    const data = prisma.message.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ isDeleted: true, mediaUrl: null, fileUrl: null, isPinned: false });
    expect(data.content).toBe('Message deleted');
    expect(data.metadata).toBeDefined();
    expect(prisma.messageAttachment.deleteMany).toHaveBeenCalledWith({ where: { messageId: 'm1' } });
    expect(prisma.messageTranslation.deleteMany).toHaveBeenCalledWith({ where: { messageId: 'm1' } });
    expect(prisma.reaction.deleteMany).toHaveBeenCalledWith({ where: { messageId: 'm1' } });

    await flush();
    expect(destroyCloudinaryUrl).toHaveBeenCalledWith('https://res.cloudinary.com/x/voice.mp3');
    expect(destroyCloudinaryUrl).toHaveBeenCalledWith('https://res.cloudinary.com/x/photo.jpg');
  });

  it('keeps a file that a forwarded copy still shows', async () => {
    const { service } = setup({ stillUsedElsewhere: true });
    await service.deleteMessage('me', 'm1');
    await flush();
    expect(destroyCloudinaryUrl).not.toHaveBeenCalled();
  });

  it("refuses someone else's message", async () => {
    const { service, prisma } = setup();
    await expect(service.deleteMessage('them', 'm1')).rejects.toThrow('permission');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('online status', () => {
  const recent = new Date(Date.now() - 60_000);
  function setup(options: { theyHide?: boolean; iHide?: boolean; blocked?: boolean } = {}) {
    const prisma: any = {
      profile: { findUnique: jest.fn().mockResolvedValue({ lastActive: recent }) },
      settings: {
        findUnique: jest.fn(({ where }: { where: { userId: string } }) =>
          Promise.resolve({
            showOnlineStatus: where.userId === 'them' ? !options.theyHide : !options.iHide,
          }),
        ),
      },
      block: { findFirst: jest.fn().mockResolvedValue(options.blocked ? { id: 'b' } : null) },
    };
    return new FriendsService(prisma);
  }

  it('shows when someone was last active if both allow it', async () => {
    expect(await setup().getOnlineStatus('them', 'me')).toEqual({ online: true, lastActive: recent });
  });

  it.each([
    ['they hide their status', { theyHide: true }],
    ['the viewer hides theirs (the rule is mutual)', { iHide: true }],
    ['either of them blocked the other', { blocked: true }],
  ])('says nothing when %s', async (_label, options) => {
    expect(await setup(options).getOnlineStatus('them', 'me')).toEqual({ online: false, lastActive: null });
  });
});
