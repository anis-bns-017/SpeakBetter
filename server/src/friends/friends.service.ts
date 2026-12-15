import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  SendFriendRequestDto,
  RespondFriendRequestDto,
  BlockUserDto,
} from './dto/friend-request.dto';
import { rankSuggestions } from './friend-suggestions';

/** How many recently active people are scored before the best few are returned */
const SUGGESTION_CANDIDATE_POOL = 200;

@Injectable()
export class FriendsService {
  constructor(
    private prisma: PrismaService,
    @Optional() private notifications?: NotificationsService,
  ) {}

  // ============ FRIEND REQUESTS ============

  async sendFriendRequest(userId: string, dto: SendFriendRequestDto) {
    const { toUserId } = dto;

    if (userId === toUserId) {
      throw new BadRequestException('Cannot send friend request to yourself');
    }

    // Check if user exists
    const targetUser = await this.prisma.user.findUnique({
      where: { id: toUserId },
      select: { id: true, settings: { select: { allowFriendRequests: true } } },
    });
    if (!targetUser) {
      throw new NotFoundException('User not found');
    }

    // Check if already friends
    const existingFriend = await this.prisma.friend.findFirst({
      where: {
        OR: [
          { fromUserId: userId, toUserId },
          { fromUserId: toUserId, toUserId: userId },
        ],
        status: 'ACCEPTED',
      },
    });
    if (existingFriend) {
      throw new ConflictException('Already friends with this user');
    }

    // Check if request already exists
    const existingRequest = await this.prisma.friendRequest.findFirst({
      where: {
        OR: [
          { fromUserId: userId, toUserId },
          { fromUserId: toUserId, toUserId: userId },
        ],
        status: 'PENDING',
      },
    });
    if (existingRequest) {
      throw new ConflictException('Friend request already exists');
    }

    // Check if blocked
    const blocked = await this.prisma.block.findFirst({
      where: {
        OR: [
          { blockerId: userId, blockedId: toUserId },
          { blockerId: toUserId, blockedId: userId },
        ],
      },
    });
    if (blocked) {
      throw new BadRequestException(
        'You cannot send a friend request to this user',
      );
    }

    // Settings: "Allow friend requests"
    if (targetUser.settings?.allowFriendRequests === false) {
      throw new ForbiddenException('This person is not accepting friend requests');
    }

    const request = await this.prisma.friendRequest.create({
      data: {
        fromUserId: userId,
        toUserId,
        status: 'PENDING',
      },
    });
    const sender = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, avatarUrl: true } });
    void this.notifications?.notify([toUserId], {
      type: 'FRIEND_REQUEST',
      title: `${sender?.name ?? 'Someone'} wants to be friends`,
      message: 'Accept to practise together and chat any time.',
      actionUrl: '/friends',
      data: { actor: sender, requestId: request.id },
      dedupeKey: `friend:${request.id}`,
      preference: 'friendRequests',
    });
    return request;
  }

  async respondFriendRequest(userId: string, dto: RespondFriendRequestDto) {
    const { requestId, action } = dto;

    const request = await this.prisma.friendRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Friend request not found');
    }

    if (request.toUserId !== userId) {
      throw new BadRequestException(
        'You are not the recipient of this request',
      );
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException(
        'This request has already been responded to',
      );
    }

    if (action === 'accepted') {
      // Update request status
      await this.prisma.friendRequest.update({
        where: { id: requestId },
        data: { status: 'ACCEPTED' },
      });

      // Create friend relationship
      await this.prisma.friend.create({
        data: {
          fromUserId: request.fromUserId,
          toUserId: request.toUserId,
          status: 'ACCEPTED',
        },
      });

      return { message: 'Friend request accepted' };
    } else {
      // Reject
      await this.prisma.friendRequest.update({
        where: { id: requestId },
        data: { status: 'REJECTED' },
      });

      return { message: 'Friend request rejected' };
    }
  }

  async cancelFriendRequest(userId: string, requestId: string) {
    const request = await this.prisma.friendRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Friend request not found');
    }

    if (request.fromUserId !== userId) {
      throw new BadRequestException('You are not the sender of this request');
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException(
        'This request has already been responded to',
      );
    }

    await this.prisma.friendRequest.delete({
      where: { id: requestId },
    });

    return { message: 'Friend request cancelled' };
  }

  // ============ FRIEND LIST ============

  async getFriends(userId: string) {
    const friends = await this.prisma.friend.findMany({
      where: {
        OR: [{ fromUserId: userId }, { toUserId: userId }],
        status: 'ACCEPTED',
      },
      include: {
        fromUser: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            profile: {
              select: {
                nativeLanguage: true,
                learningLanguages: true,
                lastActive: true,
              },
            },
          },
        },
        toUser: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
            profile: {
              select: {
                nativeLanguage: true,
                learningLanguages: true,
                lastActive: true,
              },
            },
          },
        },
      },
    });

    // Format response: return the friend user object
    return friends.map((friend) => {
      const friendUser =
        friend.fromUserId === userId ? friend.toUser : friend.fromUser;
      return {
        ...friendUser,
        friendSince: friend.createdAt,
      };
    });
  }

  async getFriendRequests(userId: string) {
    const requests = await this.prisma.friendRequest.findMany({
      where: {
        toUserId: userId,
        status: 'PENDING',
      },
      include: {
        fromUser: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return requests;
  }

  async getSentFriendRequests(userId: string) {
    const requests = await this.prisma.friendRequest.findMany({
      where: {
        fromUserId: userId,
        status: 'PENDING',
      },
      include: {
        toUser: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return requests;
  }

  // ============ BLOCKING ============

  async blockUser(userId: string, dto: BlockUserDto) {
    const { userId: targetUserId, reason } = dto;

    if (userId === targetUserId) {
      throw new BadRequestException('Cannot block yourself');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
    });
    if (!targetUser) {
      throw new NotFoundException('User not found');
    }

    // Check if already blocked
    const existing = await this.prisma.block.findUnique({
      where: {
        blockerId_blockedId: {
          blockerId: userId,
          blockedId: targetUserId,
        },
      },
    });
    if (existing) {
      throw new ConflictException('User already blocked');
    }

    // Remove friend relationship if exists
    await this.prisma.friend.deleteMany({
      where: {
        OR: [
          { fromUserId: userId, toUserId: targetUserId },
          { fromUserId: targetUserId, toUserId: userId },
        ],
      },
    });

    // Remove friend requests
    await this.prisma.friendRequest.deleteMany({
      where: {
        OR: [
          { fromUserId: userId, toUserId: targetUserId },
          { fromUserId: targetUserId, toUserId: userId },
        ],
      },
    });

    // Neither of them keeps following the other (no live alerts, no shared leaderboard)
    await this.prisma.follow.deleteMany({
      where: {
        OR: [
          { followerId: userId, followingId: targetUserId },
          { followerId: targetUserId, followingId: userId },
        ],
      },
    });
    for (const id of [userId, targetUserId]) {
      const [followers, following] = await Promise.all([
        this.prisma.follow.count({ where: { followingId: id } }),
        this.prisma.follow.count({ where: { followerId: id } }),
      ]);
      await this.prisma.profile.updateMany({
        where: { userId: id },
        data: { followersCount: followers, followingCount: following },
      });
    }

    // Create block
    return this.prisma.block.create({
      data: {
        blockerId: userId,
        blockedId: targetUserId,
        reason,
      },
    });
  }

  async unblockUser(userId: string, targetUserId: string) {
    const block = await this.prisma.block.findUnique({
      where: {
        blockerId_blockedId: {
          blockerId: userId,
          blockedId: targetUserId,
        },
      },
    });

    if (!block) {
      throw new NotFoundException('Block not found');
    }

    await this.prisma.block.delete({
      where: {
        blockerId_blockedId: {
          blockerId: userId,
          blockedId: targetUserId,
        },
      },
    });

    return { message: 'User unblocked' };
  }

  async getBlockedUsers(userId: string) {
    const blocks = await this.prisma.block.findMany({
      where: { blockerId: userId },
      include: {
        blocked: {
          select: {
            id: true,
            name: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return blocks.map((block) => ({
      ...block.blocked,
      blockedAt: block.createdAt,
      reason: block.reason,
    }));
  }

  // ============ SEARCH ============

  async searchUsers(userId: string, query: string, limit = 20) {
    const text = (query ?? '').trim().slice(0, 100);
    if (text.length < 2) {
      return [];
    }

    // Names match on any part. An email only matches when typed in full, so nobody can fish for addresses,
    // and it is never sent back. People who blocked you don't appear.
    const users = await this.prisma.user.findMany({
      where: {
        AND: [
          {
            OR: [
              { name: { contains: text, mode: 'insensitive' } },
              ...(text.includes('@')
                ? [{ email: { equals: text, mode: 'insensitive' as const } }]
                : []),
            ],
          },
          { id: { not: userId } },
          { blockedUsers: { none: { blockedId: userId } } },
        ],
      },
      select: {
        id: true,
        name: true,
        avatarUrl: true,
        profile: {
          select: {
            nativeLanguage: true,
            learningLanguages: true,
          },
        },
      },
      take: limit,
    });

    // For each result, check friendship status
    const results = await Promise.all(
      users.map(async (user) => {
        const isFriend = await this.prisma.friend.findFirst({
          where: {
            OR: [
              { fromUserId: userId, toUserId: user.id },
              { fromUserId: user.id, toUserId: userId },
            ],
            status: 'ACCEPTED',
          },
        });

        const isRequested = await this.prisma.friendRequest.findFirst({
          where: {
            OR: [
              { fromUserId: userId, toUserId: user.id },
              { fromUserId: user.id, toUserId: userId },
            ],
            status: 'PENDING',
          },
        });

        const isBlocked = await this.prisma.block.findFirst({
          where: {
            OR: [
              { blockerId: userId, blockedId: user.id },
              { blockerId: user.id, blockedId: userId },
            ],
          },
        });

        return {
          ...user,
          isFriend: !!isFriend,
          isRequested: !!isRequested,
          isBlocked: !!isBlocked,
        };
      }),
    );

    return results;
  }

  // ============ SUGGESTIONS ============

  /**
   * People to practice with, best language-exchange match first. Leaves out friends,
   * anyone with a pending request either way, blocks either way, and people who turned
   * off friend requests or their public profile.
   */
  async getSuggestions(userId: string, limit = 20) {
    const take = Math.min(Math.max(Math.floor(limit) || 20, 1), 50);

    const [me, friends, requests, blocks] = await Promise.all([
      this.prisma.profile.findUnique({
        where: { userId },
        select: {
          nativeLanguage: true,
          learningLanguages: true,
          interests: true,
        },
      }),
      this.prisma.friend.findMany({
        where: { OR: [{ fromUserId: userId }, { toUserId: userId }] },
        select: { fromUserId: true, toUserId: true },
      }),
      this.prisma.friendRequest.findMany({
        where: {
          OR: [{ fromUserId: userId }, { toUserId: userId }],
          status: 'PENDING',
        },
        select: { fromUserId: true, toUserId: true },
      }),
      this.prisma.block.findMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
        select: { blockerId: true, blockedId: true },
      }),
    ]);

    const excluded = new Set<string>([userId]);
    for (const f of friends) excluded.add(f.fromUserId).add(f.toUserId);
    for (const r of requests) excluded.add(r.fromUserId).add(r.toUserId);
    for (const b of blocks) excluded.add(b.blockerId).add(b.blockedId);

    // Rank among the most recently active people rather than the whole user table
    const candidates = await this.prisma.user.findMany({
      where: {
        id: { notIn: [...excluded] },
        profile: { isNot: null },
        OR: [
          { settings: { is: null } },
          {
            settings: {
              is: { allowFriendRequests: true, showProfilePublic: true },
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        avatarUrl: true,
        profile: {
          select: {
            nativeLanguage: true,
            learningLanguages: true,
            interests: true,
            country: true,
            level: true,
            lastActive: true,
          },
        },
      },
      orderBy: { profile: { lastActive: 'desc' } },
      take: SUGGESTION_CANDIDATE_POOL,
    });

    return rankSuggestions(me, candidates, take);
  }

  // ============ ONLINE STATUS (Basic) ============

  /**
   * Whether someone was active in the last 5 minutes. Hidden (always "offline", no time) when they turned off
   * "show online status", when either of you blocked the other, or when the viewer hides their own status
   * (the rule is mutual, as in chat).
   */
  async getOnlineStatus(userId: string, viewerId: string) {
    const hidden = { online: false, lastActive: null };
    if (userId === viewerId) {
      const own = await this.prisma.profile.findUnique({ where: { userId }, select: { lastActive: true } });
      return own ? { online: true, lastActive: own.lastActive } : hidden;
    }

    const [profile, settings, viewerSettings, block] = await Promise.all([
      this.prisma.profile.findUnique({ where: { userId }, select: { lastActive: true } }),
      this.prisma.settings.findUnique({ where: { userId }, select: { showOnlineStatus: true } }),
      this.prisma.settings.findUnique({ where: { userId: viewerId }, select: { showOnlineStatus: true } }),
      this.prisma.block.findFirst({
        where: {
          OR: [
            { blockerId: userId, blockedId: viewerId },
            { blockerId: viewerId, blockedId: userId },
          ],
        },
        select: { id: true },
      }),
    ]);

    if (!profile || block || settings?.showOnlineStatus === false || viewerSettings?.showOnlineStatus === false) {
      return hidden;
    }

    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    return { online: profile.lastActive > fiveMinutesAgo, lastActive: profile.lastActive };
  }

  async updateLastActive(userId: string) {
    await this.prisma.profile.update({
      where: { userId },
      data: { lastActive: new Date() },
    });
    return { success: true };
  }

  // ============ HELPERS ============

  async checkFriendship(userId1: string, userId2: string) {
    const friend = await this.prisma.friend.findFirst({
      where: {
        OR: [
          { fromUserId: userId1, toUserId: userId2 },
          { fromUserId: userId2, toUserId: userId1 },
        ],
        status: 'ACCEPTED',
      },
    });

    return !!friend;
  }

  async getFriendCount(userId: string) {
    return this.prisma.friend.count({
      where: {
        OR: [{ fromUserId: userId }, { toUserId: userId }],
        status: 'ACCEPTED',
      },
    });
  }
}
