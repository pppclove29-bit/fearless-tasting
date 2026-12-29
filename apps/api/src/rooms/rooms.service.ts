import { hidesScores, latestScores } from './latest-scores';
import { Injectable, NotFoundException, ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { FcmService } from '../fcm/fcm.service';
import { StorageService } from '../storage/storage.service';
import { CategoriesService } from '../categories/categories.service';
import { measure } from '../common/perf';

/** 평균 평점 계산 (소수점 1자리 반올림). 빈 배열이면 null 반환. */
function calcAvgRating(ratings: number[]): number | null {
  if (ratings.length === 0) return null;
  return Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratings.length) * 10) / 10;
}

const MAX_ROOMS_PER_USER = 30;
const CODE_GEN_MAX_RETRIES = 10;

import { toImageUrl, withProfileImage } from '../common/image-url';
import { isInviteRequired, soloRestaurantsLeft, SOLO_RESTAURANT_LIMIT } from './invite-gate';


@Injectable()
export class RoomsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fcmService: FcmService,
    private readonly storageService: StorageService,
    private readonly categoriesService: CategoriesService,
  ) {}

  private isOwnerOrManager(role: string): boolean {
    return role === 'owner' || role === 'manager';
  }

  /** 고유 8자 초대 코드 생성 */
  private async generateInviteCode(): Promise<string> {
    for (let i = 0; i < CODE_GEN_MAX_RETRIES; i++) {
      const code = randomBytes(4).toString('hex');
      const existing = await this.prisma.read.room.findUnique({ where: { inviteCode: code } });
      if (!existing) return code;
    }
    throw new ConflictException('초대 코드 생성에 실패했습니다. 다시 시도해 주세요.');
  }

  /** 방 생성 (생성자 = owner) */
  async create(
    name: string,
    ownerId: string,
    options?: {
      isPublic?: boolean;
      maxMembers?: number;
      tabWishlistEnabled?: boolean;
      tabRegionEnabled?: boolean;
      tabPollEnabled?: boolean;
      tabStatsEnabled?: boolean;
    },
  ) {
    const joinedCount = await measure('room.create.countRooms', () =>
      this.prisma.read.roomMember.count({ where: { userId: ownerId } }),
    );
    if (joinedCount >= MAX_ROOMS_PER_USER) {
      throw new ForbiddenException(`참여할 수 있는 방은 최대 ${MAX_ROOMS_PER_USER}개입니다.`);
    }

    const inviteCode = await this.generateInviteCode();
    const o = options ?? {};

    return measure('room.create.transaction', () =>
      this.prisma.write.$transaction(async (tx) => {
        const room = await tx.room.create({
          data: {
            name,
            inviteCode,
            ownerId,
            ...(o.isPublic !== undefined && { isPublic: o.isPublic }),
            ...(o.maxMembers !== undefined && { maxMembers: o.maxMembers }),
            ...(o.tabWishlistEnabled !== undefined && { tabWishlistEnabled: o.tabWishlistEnabled }),
            ...(o.tabRegionEnabled !== undefined && { tabRegionEnabled: o.tabRegionEnabled }),
            ...(o.tabPollEnabled !== undefined && { tabPollEnabled: o.tabPollEnabled }),
            ...(o.tabStatsEnabled !== undefined && { tabStatsEnabled: o.tabStatsEnabled }),
          },
        });

        await tx.roomMember.create({
          data: { role: 'owner', roomId: room.id, userId: ownerId },
        });

        return room;
      }),
    );
  }

  /** 내 방 목록 */
  async findMyRooms(userId: string) {
    // writer에서 읽어 생성/삭제 직후 재조회 시 replication lag 방지
    const memberships = await this.prisma.write.roomMember.findMany({
      where: { userId },
      include: {
        room: {
          include: {
            _count: { select: { members: true, restaurants: true } },
            // 한도 판정용: 가본 식당만, 한도까지만 센다 (표시용 식당 수는 위시리스트 포함)
            restaurants: { where: { isWishlist: false }, select: { id: true }, take: SOLO_RESTAURANT_LIMIT },
          },
        },
      },
      orderBy: { joinedAt: 'desc' },
    });

    return memberships.map(({ room: { restaurants: visited, ...room }, role }) => ({
      ...room,
      myRole: role,
      memberCount: room._count.members,
      restaurantCount: room._count.restaurants,
      inviteRequired: isInviteRequired(room.createdAt, room._count.members, visited.length),
      soloRestaurantsLeft: soloRestaurantsLeft(room.createdAt, room._count.members, visited.length),
    }));
  }

  /** 방 상세 조회 */
  async findOne(roomId: string, userId?: string) {
    const room = await measure('room.findOne.query', () =>
      // writer에서 읽어 수정 직후 재조회 시 replication lag 방지
      this.prisma.write.room.findUnique({
        where: { id: roomId },
        include: {
          members: {
            include: {
              user: { select: { id: true, nickname: true, profileImageUrl: true, profileImageVersion: true } },
            },
            orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
          },
          restaurants: {
            include: {
              addedBy: { select: { id: true, nickname: true } },
              images: { select: { url: true }, orderBy: { sortOrder: 'asc' } },
              visits: {
                include: {
                  reviews: { select: { rating: true, userId: true } },
                },
              },
              _count: { select: { visits: true } },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
    );

    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    const visitedCount = room.restaurants.filter((r) => !r.isWishlist).length;

    return {
      ...room,
      // 초대 필수 방이 아직 혼자면 프론트가 기록 화면 대신 초대 화면을 보여준다
      inviteRequired: isInviteRequired(room.createdAt, room.members.length, visitedCount),
      // 혼자인 새 방에서 더 추가할 수 있는 식당 수 (null = 제한 없음)
      soloRestaurantsLeft: soloRestaurantsLeft(room.createdAt, room.members.length, visitedCount),
      members: room.members.map((m) => ({ ...m, user: withProfileImage(m.user) })),
      restaurants: room.restaurants.map(({ visits, images, ...rest }) => {
        const allReviews = visits.flatMap((v) => v.reviews);
        const allRatings = allReviews.map((r) => r.rating);
        const hasMyReview = userId ? allReviews.some((r) => r.userId === userId) : false;
        return {
          ...rest,
          images: images.map((img) => toImageUrl(img.url)),
          avgRating: hasMyReview ? calcAvgRating(allRatings) : null,
          hasMyReview,
          ...latestScores(visits, hasMyReview),
          _count: { ...rest._count, reviews: allRatings.length },
        };
      }),
    };
  }

  /** 초대 코드로 입장 */
  /** 공개 방 참여 (초대 코드 불필요, 방이 isPublic인 경우만 허용) */
  async joinPublicRoom(roomId: string, userId: string) {
    const room = await this.prisma.read.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (!room.isPublic) throw new ForbiddenException('공개된 방이 아닙니다');

    const [kicked, existing, userRoomCount, memberCount] = await Promise.all([
      this.prisma.read.roomKick.findUnique({
        where: { roomId_userId: { roomId: room.id, userId } },
      }),
      this.prisma.read.roomMember.findUnique({
        where: { roomId_userId: { roomId: room.id, userId } },
      }),
      this.prisma.read.roomMember.count({ where: { userId } }),
      this.prisma.read.roomMember.count({ where: { roomId: room.id } }),
    ]);

    if (kicked) throw new ForbiddenException('이 방에서 강퇴되어 재입장할 수 없습니다.');
    if (existing) return room;
    if (userRoomCount >= MAX_ROOMS_PER_USER) {
      throw new ForbiddenException(`참여할 수 있는 방은 최대 ${MAX_ROOMS_PER_USER}개입니다.`);
    }
    if (memberCount >= room.maxMembers) {
      throw new ForbiddenException(`방 인원이 가득 찼습니다 (최대 ${room.maxMembers}명)`);
    }

    await this.prisma.write.roomMember.create({
      data: { role: 'member', roomId: room.id, userId },
    });

    const joinedUser = await this.prisma.read.user.findUnique({ where: { id: userId }, select: { nickname: true } });
    if (joinedUser) {
      this.createNotificationForRoom(room.id, userId, 'member_joined', `${joinedUser.nickname}님이 방에 참여했습니다.`).catch(() => {});
    }

    return room;
  }

  async join(inviteCode: string, userId: string) {
    const room = await this.prisma.read.room.findUnique({ where: { inviteCode } });
    if (!room) throw new NotFoundException('유효하지 않은 초대 코드입니다');

    // 4개 검증 쿼리 병렬 실행
    const [kicked, existing, userRoomCount, memberCount] = await Promise.all([
      this.prisma.read.roomKick.findUnique({
        where: { roomId_userId: { roomId: room.id, userId } },
      }),
      this.prisma.read.roomMember.findUnique({
        where: { roomId_userId: { roomId: room.id, userId } },
      }),
      this.prisma.read.roomMember.count({ where: { userId } }),
      this.prisma.read.roomMember.count({ where: { roomId: room.id } }),
    ]);

    if (kicked) throw new ForbiddenException('이 방에서 강퇴되어 재입장할 수 없습니다.');
    // 이미 멤버면 에러 대신 방을 돌려줘 초대 링크를 다시 눌러도 방으로 들어가게 한다
    if (existing) return { ...room, alreadyMember: true };
    if (userRoomCount >= MAX_ROOMS_PER_USER) {
      throw new ForbiddenException(`참여할 수 있는 방은 최대 ${MAX_ROOMS_PER_USER}개입니다.`);
    }
    if (memberCount >= room.maxMembers) {
      throw new ForbiddenException(`방 인원이 가득 찼습니다 (최대 ${room.maxMembers}명)`);
    }

    try {
      await this.prisma.write.roomMember.create({
        data: { role: 'member', roomId: room.id, userId },
      });
    } catch (err) {
      // 링크 연타·복제 지연으로 이미 멤버가 된 경우 (unique 위반) → 에러 대신 입장 성공으로 처리
      if ((err as { code?: string }).code === 'P2002') return { ...room, alreadyMember: true };
      throw err;
    }

    // 알림: 새 멤버 참여
    const joinedUser = await this.prisma.read.user.findUnique({ where: { id: userId }, select: { nickname: true } });
    if (joinedUser) {
      this.createNotificationForRoom(room.id, userId, 'member_joined', `${joinedUser.nickname}님이 방에 참여했습니다.`).catch(() => {});
    }

    return { ...room, alreadyMember: false };
  }

  /**
   * 초대 링크 미리보기 (비로그인).
   * 초대 코드를 가진 사람은 어차피 입장할 수 있으므로 방 이름·방장·식당 이름 수준만 노출하고,
   * 리뷰 본문·멤버 목록·방 ID는 내려주지 않는다.
   */
  async getInvitePreview(inviteCode: string, visitId?: string) {
    const room = await this.prisma.read.room.findUnique({
      where: { inviteCode },
      select: {
        name: true,
        maxMembers: true,
        owner: { select: { nickname: true, profileImageUrl: true, profileImageVersion: true } },
        _count: { select: { members: true, restaurants: true } },
        restaurants: {
          select: {
            name: true,
            category: true,
            neighborhood: true,
            visits: { select: { reviews: { select: { rating: true } } } },
          },
          orderBy: { createdAt: 'desc' },
          take: 3,
        },
      },
    });
    if (!room) throw new NotFoundException('유효하지 않은 초대 코드입니다');

    const [reviewCount, askedVisit] = await Promise.all([
      this.prisma.read.roomReview.count({
        where: { visit: { restaurant: { room: { inviteCode } } } },
      }),
      // 이 방의 방문일 때만 식당 이름을 알려준다. 점수는 내려주지 않는다 (보고 따라 매기지 않게)
      visitId
        ? this.prisma.read.roomVisit.findFirst({
            where: { id: visitId, restaurant: { room: { inviteCode } } },
            select: { restaurant: { select: { name: true } } },
          })
        : null,
    ]);

    const owner = withProfileImage(room.owner);
    return {
      roomName: room.name,
      owner: { nickname: owner.nickname, profileImageUrl: owner.profileImageUrl },
      memberCount: room._count.members,
      maxMembers: room.maxMembers,
      isFull: room._count.members >= room.maxMembers,
      restaurantCount: room._count.restaurants,
      reviewCount,
      askedRestaurant: askedVisit?.restaurant.name ?? null,
      recentRestaurants: room.restaurants.map((r) => ({
        name: r.name,
        category: r.category,
        neighborhood: r.neighborhood,
        avgRating: calcAvgRating(r.visits.flatMap((v) => v.reviews.map((rev) => rev.rating))),
      })),
    };
  }

  /** 방 설정 수정 (owner만) */
  async updateRoom(
    roomId: string,
    userId: string,
    updates: {
      name?: string;
      maxMembers?: number;
      isPublic?: boolean;
      announcement?: string | null;
      tabWishlistEnabled?: boolean;
      tabRegionEnabled?: boolean;
      tabPollEnabled?: boolean;
      tabStatsEnabled?: boolean;
    },
  ) {
    const room = await this.prisma.read.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId !== userId) throw new ForbiddenException('방장만 방 설정을 변경할 수 있습니다');

    // maxMembers 변경 시 현재 멤버 수보다 작게 설정할 수 없음
    if (updates.maxMembers !== undefined) {
      const currentMemberCount = await this.prisma.read.roomMember.count({ where: { roomId } });
      if (updates.maxMembers < currentMemberCount) {
        throw new ForbiddenException(`현재 멤버 수(${currentMemberCount}명)보다 작게 설정할 수 없습니다`);
      }
    }

    const data: Record<string, unknown> = {};
    if (updates.name !== undefined) data.name = updates.name;
    if (updates.maxMembers !== undefined) data.maxMembers = updates.maxMembers;
    if (updates.isPublic !== undefined) data.isPublic = updates.isPublic;
    if (updates.announcement !== undefined) data.announcement = updates.announcement;
    if (updates.tabWishlistEnabled !== undefined) data.tabWishlistEnabled = updates.tabWishlistEnabled;
    if (updates.tabRegionEnabled !== undefined) data.tabRegionEnabled = updates.tabRegionEnabled;
    if (updates.tabPollEnabled !== undefined) data.tabPollEnabled = updates.tabPollEnabled;
    if (updates.tabStatsEnabled !== undefined) data.tabStatsEnabled = updates.tabStatsEnabled;

    return this.prisma.write.room.update({
      where: { id: roomId },
      data,
    });
  }

  /** 초대 코드 재생성 (owner만) */
  async regenerateInviteCode(roomId: string, userId: string) {
    const room = await this.prisma.read.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId !== userId) throw new ForbiddenException('방장만 초대 코드를 재생성할 수 있습니다');

    const newCode = await this.generateInviteCode();
    return this.prisma.write.room.update({
      where: { id: roomId },
      data: { inviteCode: newCode },
      select: { inviteCode: true },
    });
  }

  /** 방 삭제 (owner만) */
  async remove(roomId: string, userId: string) {
    const room = await this.prisma.read.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId !== userId) throw new ForbiddenException('방장만 방을 삭제할 수 있습니다');

    return this.prisma.write.room.delete({ where: { id: roomId } });
  }

  /** 멤버 역할 변경 (owner만) */
  async updateMemberRole(roomId: string, targetUserId: string, role: string, requesterId: string) {
    const [room, member] = await Promise.all([
      this.prisma.read.room.findUnique({ where: { id: roomId } }),
      this.prisma.read.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId: targetUserId } },
      }),
    ]);
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId !== requesterId) throw new ForbiddenException('방장만 역할을 변경할 수 있습니다');
    if (targetUserId === requesterId) throw new ForbiddenException('본인의 역할은 변경할 수 없습니다');
    if (!member) throw new NotFoundException('해당 멤버를 찾을 수 없습니다');

    return this.prisma.write.roomMember.update({
      where: { id: member.id },
      data: { role },
    });
  }

  /** 멤버 강퇴 (owner만) */
  async kickMember(roomId: string, targetUserId: string, requesterId: string) {
    const [room, member] = await Promise.all([
      this.prisma.read.room.findUnique({ where: { id: roomId } }),
      this.prisma.read.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId: targetUserId } },
      }),
    ]);
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId !== requesterId) throw new ForbiddenException('방장만 멤버를 강퇴할 수 있습니다');
    if (targetUserId === requesterId) throw new ForbiddenException('본인을 강퇴할 수 없습니다');
    if (!member) throw new NotFoundException('해당 멤버를 찾을 수 없습니다');

    await this.prisma.write.$transaction(async (tx) => {
      // 1. 이 방에 강퇴된 멤버가 만든 방문 삭제 (cascade로 RoomReview, RoomVisitParticipant 동반 삭제)
      await tx.roomVisit.deleteMany({
        where: { createdById: targetUserId, restaurant: { roomId } },
      });
      // 2. 다른 사람의 방문에 참여자로 태그된 흔적 삭제
      await tx.roomVisitParticipant.deleteMany({
        where: { userId: targetUserId, visit: { restaurant: { roomId } } },
      });
      // 3. 멤버십 삭제 + 재입장 차단 기록
      await tx.roomMember.delete({ where: { id: member.id } });
      await tx.roomKick.upsert({
        where: { roomId_userId: { roomId, userId: targetUserId } },
        create: { roomId, userId: targetUserId },
        update: {},
      });
    });
  }

  /** 방장 위임 (owner만) */
  async transferOwnership(roomId: string, targetUserId: string, requesterId: string) {
    const room = await this.prisma.read.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId !== requesterId) throw new ForbiddenException('방장만 위임할 수 있습니다');
    if (targetUserId === requesterId) throw new ForbiddenException('본인에게 위임할 수 없습니다');

    const [targetMember, requesterMember] = await Promise.all([
      this.prisma.read.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId: targetUserId } },
      }),
      this.prisma.read.roomMember.findUnique({
        where: { roomId_userId: { roomId, userId: requesterId } },
      }),
    ]);
    if (!targetMember) throw new NotFoundException('해당 멤버를 찾을 수 없습니다');
    if (!requesterMember) throw new NotFoundException('멤버를 찾을 수 없습니다');

    return this.prisma.write.$transaction([
      this.prisma.write.room.update({ where: { id: roomId }, data: { ownerId: targetUserId } }),
      this.prisma.write.roomMember.update({ where: { id: targetMember.id }, data: { role: 'owner' } }),
      this.prisma.write.roomMember.update({ where: { id: requesterMember.id }, data: { role: 'member' } }),
    ]);
  }

  /** 방 나가기 (owner는 나갈 수 없음) */
  async leave(roomId: string, userId: string) {
    const room = await this.prisma.read.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId === userId) throw new ForbiddenException('방장은 방을 나갈 수 없습니다. 방을 삭제하거나 방장을 위임해 주세요.');

    const member = await this.prisma.read.roomMember.findUnique({
      where: { roomId_userId: { roomId, userId } },
    });
    if (!member) throw new NotFoundException('이 방의 멤버가 아닙니다');

    return this.prisma.write.roomMember.delete({ where: { id: member.id } });
  }

  // ─── 방 내 식당 ───

  /** 방 내 식당 목록 */
  async findRestaurants(
    roomId: string,
    userId: string | undefined,
    options: {
      page?: number;
      pageSize?: number;
      search?: string;
      category?: string;
      sort?: string;
      wishlist?: string;
      unreviewedOnly?: string;
    } = {},
  ) {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 10));
    const skip = (page - 1) * pageSize;

    const where: Record<string, unknown> = { roomId };
    if (options.search) {
      where.OR = [
        { name: { contains: options.search } },
        { address: { contains: options.search } },
        { category: { contains: options.search } },
      ];
    }
    if (options.category) {
      where.category = options.category;
    }
    if (options.wishlist === 'true') {
      where.isWishlist = true;
    } else if (options.wishlist === 'false') {
      where.isWishlist = false;
    }

    // DB 레벨 정렬 가능한 필드만 orderBy로 설정
    const isDbSort = !options.sort || options.sort === 'name' || options.sort === 'oldest';
    const wantsUnreviewedOnly = options.unreviewedOnly === 'true' && !!userId;
    // hasMyReview는 visits를 메모리에서 집계해야 하므로 unreviewedOnly 필터 시엔 전체 fetch
    const useDbPagination = isDbSort && !wantsUnreviewedOnly;
    let orderBy: Record<string, string> = { createdAt: 'desc' };
    switch (options.sort) {
      case 'name': orderBy = { name: 'asc' }; break;
      case 'oldest': orderBy = { createdAt: 'asc' }; break;
    }

    // 계산 필드 정렬 시 전체 fetch 후 메모리 정렬 → 페이지네이션
    const [restaurants, totalRaw] = await measure('restaurants.list.query', () =>
      Promise.all([
        this.prisma.read.roomRestaurant.findMany({
          where,
          include: {
            addedBy: { select: { id: true, nickname: true } },
            images: { select: { url: true }, orderBy: { sortOrder: 'asc' } },
            visits: { include: { reviews: { select: { rating: true, userId: true } } } },
            _count: { select: { visits: true } },
          },
          orderBy,
          ...(useDbPagination ? { skip, take: pageSize } : {}),
        }),
        this.prisma.read.roomRestaurant.count({ where }),
      ]),
    );

    let data = restaurants.map(({ visits, images, ...rest }) => {
      const allReviews = visits.flatMap((v) => v.reviews);
      const allRatings = allReviews.map((r) => r.rating);
      const hasMyReview = userId ? allReviews.some((r) => r.userId === userId) : false;
      return {
        ...rest,
        images: images.map((img) => toImageUrl(img.url)),
        // 내 점수를 남기기 전에는 가린다. 정렬보다 먼저 가려야 순서로도 드러나지 않는다
        avgRating: hasMyReview ? calcAvgRating(allRatings) : null,
        hasMyReview,
        _count: { ...rest._count, reviews: allRatings.length },
      };
    });

    // unreviewedOnly 필터: 내 리뷰가 없는 식당만
    if (wantsUnreviewedOnly) {
      data = data.filter((r) => !r.hasMyReview);
    }

    // 계산 필드 정렬: 전체 데이터에서 정렬 후 페이지네이션 적용
    if (!isDbSort) {
      switch (options.sort) {
        case 'rating-high': data.sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0)); break;
        case 'rating-low': data.sort((a, b) => (a.avgRating ?? 0) - (b.avgRating ?? 0)); break;
        case 'reviews': data.sort((a, b) => b._count.reviews - a._count.reviews); break;
        case 'visits': data.sort((a, b) => b._count.visits - a._count.visits); break;
      }
    }

    const total = wantsUnreviewedOnly ? data.length : totalRaw;
    if (!useDbPagination) {
      data = data.slice(skip, skip + pageSize);
    }

    return { data, total, page, pageSize };
  }

  /** 방 내 식당 등록 */
  async createRestaurant(
    roomId: string,
    addedById: string,
    name: string,
    address: string,
    province: string,
    city: string,
    neighborhood: string,
    category: string,
    images?: string[],
    latitude?: number,
    longitude?: number,
    isWishlist?: boolean,
  ) {
    // 중복 방지: 같은 방에 (이름, 주소) 동일한 식당이 이미 있으면 409 (위시리스트 여부 무관)
    const duplicate = await this.prisma.read.roomRestaurant.findFirst({
      where: { roomId, name, address },
      select: { id: true, isWishlist: true },
    });
    if (duplicate) {
      throw new ConflictException({
        message: duplicate.isWishlist
          ? '이미 가고 싶은 곳에 담은 식당이에요.'
          : '이미 등록된 식당입니다.',
        existingId: duplicate.id,
        isWishlist: duplicate.isWishlist,
      });
    }

    const imageList = (images ?? []).slice(0, 3);
    const resolved = await this.categoriesService.resolve(category);
    const restaurant = await this.prisma.write.roomRestaurant.create({
      data: {
        roomId, addedById, name, address, province, city, neighborhood,
        category: resolved.displayName || category,
        categoryId: resolved.categoryId,
        latitude, longitude,
        isWishlist: isWishlist ?? false,
        images: imageList.length > 0 ? { create: imageList.map((url, i) => ({ url, sortOrder: i })) } : undefined,
      },
    });

    // 알림: 식당 등록
    const user = await this.prisma.read.user.findUnique({ where: { id: addedById }, select: { nickname: true } });
    if (user) {
      this.createNotificationForRoom(roomId, addedById, 'restaurant_added', `${user.nickname}님이 "${name}" 식당을 등록했습니다.`, { restaurantId: restaurant.id }).catch(() => {});
    }

    return restaurant;
  }

  /** 방 내 식당 수정 (본인 or manager+) */
  async updateRestaurant(
    roomId: string,
    restaurantId: string,
    userId: string,
    memberRole: 'owner' | 'manager' | 'member',
    data: { name?: string; category?: string; address?: string; latitude?: number | null; longitude?: number | null; isClosed?: boolean; images?: string[] },
  ) {
    const restaurant = await this.prisma.read.roomRestaurant.findUnique({ where: { id: restaurantId } });
    if (!restaurant || restaurant.roomId !== roomId) {
      throw new NotFoundException('식당을 찾을 수 없습니다');
    }
    const isOwnerOrManager = this.isOwnerOrManager(memberRole);
    if ((!restaurant.addedById || restaurant.addedById !== userId) && !isOwnerOrManager) {
      throw new ForbiddenException('본인이 등록한 식당이거나 매니저 이상만 수정할 수 있습니다');
    }

    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.category !== undefined) {
      const resolved = await this.categoriesService.resolve(data.category);
      updateData.category = resolved.displayName || data.category;
      updateData.categoryId = resolved.categoryId;
    }
    if (data.address !== undefined) {
      updateData.address = data.address;
      // 주소에서 시/도, 시/군/구, 읍/면/동 파싱
      const parts = data.address.split(' ');
      updateData.province = parts[0] || '';
      updateData.city = parts[1] || '';
      updateData.neighborhood = parts[2] || '';
    }
    if (data.latitude !== undefined) updateData.latitude = data.latitude;
    if (data.longitude !== undefined) updateData.longitude = data.longitude;
    if (data.isClosed !== undefined) updateData.isClosed = data.isClosed;

    // 이미지는 트랜잭션으로 delete-all + insert 패턴
    if (data.images !== undefined) {
      const newImages = data.images.slice(0, 3);
      const result = await this.prisma.write.$transaction(async (tx) => {
        if (Object.keys(updateData).length > 0) {
          await tx.roomRestaurant.update({ where: { id: restaurantId }, data: updateData });
        }
        await tx.roomRestaurantImage.deleteMany({ where: { restaurantId } });
        if (newImages.length > 0) {
          await tx.roomRestaurantImage.createMany({
            data: newImages.map((url, i) => ({ restaurantId, url, sortOrder: i })),
          });
        }
        return tx.roomRestaurant.findUnique({
          where: { id: restaurantId },
          include: { images: { select: { url: true }, orderBy: { sortOrder: 'asc' } } },
        });
      });
      if (!result) return null;
      const { images, ...rest } = result;
      return { ...rest, images: images.map((img) => toImageUrl(img.url)) };
    }

    return this.prisma.write.roomRestaurant.update({
      where: { id: restaurantId },
      data: updateData,
    });
  }

  /** 방 내 식당 삭제 (본인 or manager+) */
  async removeRestaurant(roomId: string, restaurantId: string, userId: string, memberRole: 'owner' | 'manager' | 'member') {
    const restaurant = await this.prisma.read.roomRestaurant.findUnique({
      where: { id: restaurantId },
    });
    if (!restaurant || restaurant.roomId !== roomId) {
      throw new NotFoundException('식당을 찾을 수 없습니다');
    }

    const isOwnerOrManager = this.isOwnerOrManager(memberRole);
    if ((!restaurant.addedById || restaurant.addedById !== userId) && !isOwnerOrManager) {
      throw new ForbiddenException('본인이 등록한 식당이거나 매니저 이상만 삭제할 수 있습니다');
    }

    return this.prisma.write.roomRestaurant.delete({ where: { id: restaurantId } });
  }

  /** 식당 위시리스트 토글 (방별, 가고 싶은 식당) */
  async toggleWishlist(roomId: string, restaurantId: string) {
    const restaurant = await this.prisma.read.roomRestaurant.findFirst({
      where: { id: restaurantId, roomId },
      select: { id: true, isWishlist: true },
    });
    if (!restaurant) throw new NotFoundException('식당을 찾을 수 없습니다.');

    const updated = await this.prisma.write.roomRestaurant.update({
      where: { id: restaurantId },
      data: { isWishlist: !restaurant.isWishlist },
      select: { isWishlist: true },
    });
    return { isWishlist: updated.isWishlist };
  }

  /** 방 내 식당 상세 (방문 기록 + 리뷰 포함). 내 점수를 남기기 전에는 리뷰 내용을 빼고 개수만 알려준다 */
  async findRestaurantDetail(roomId: string, restaurantId: string, userId: string) {
    const restaurant = await measure('restaurant.detail.query', () =>
      // writer에서 읽어 수정 직후 재조회 시 replication lag 방지
      this.prisma.write.roomRestaurant.findUnique({
        where: { id: restaurantId },
        include: {
          addedBy: { select: { id: true, nickname: true } },
          images: { select: { url: true }, orderBy: { sortOrder: 'asc' } },
          visits: {
            include: {
              createdBy: { select: { id: true, nickname: true } },
              participants: {
                include: { user: { select: { id: true, nickname: true, profileImageUrl: true, profileImageVersion: true } } },
              },
              reviews: {
                include: { user: { select: { id: true, nickname: true, profileImageUrl: true, profileImageVersion: true } } },
                orderBy: { createdAt: 'desc' },
              },
              _count: { select: { reviews: true } },
            },
            orderBy: { visitedAt: 'desc' },
          },
        },
      }),
    );

    if (!restaurant || restaurant.roomId !== roomId) {
      throw new NotFoundException('식당을 찾을 수 없습니다');
    }

    const { images, ...rest } = restaurant;
    const scoresHidden = hidesScores(rest.visits.flatMap((v) => v.reviews), userId);
    return {
      ...rest,
      images: images.map((img) => toImageUrl(img.url)),
      scoresHidden,
      visits: rest.visits.map((v) => ({
        ...v,
        participants: v.participants.map((p) => ({ ...p, user: withProfileImage(p.user) })),
        reviews: scoresHidden ? [] : v.reviews.map((r) => ({ ...r, user: withProfileImage(r.user) })),
      })),
    };
  }

  // ─── 방문 기록 ───

  /** 방문 기록 생성 */
  async createVisit(roomId: string, restaurantId: string, userId: string, visitedAt: string, memo?: string, waitTime?: string, isDelivery?: boolean, participantIds?: string[]) {
    const restaurant = await this.prisma.read.roomRestaurant.findUnique({ where: { id: restaurantId } });
    if (!restaurant || restaurant.roomId !== roomId) {
      throw new NotFoundException('식당을 찾을 수 없습니다');
    }

    const taggedIds = [...new Set(participantIds ?? [])];
    await this.assertRoomMembers(roomId, taggedIds);

    const visit = await measure('visit.create.write', () =>
      this.prisma.write.roomVisit.create({
        data: {
          restaurantId,
          createdById: userId,
          visitedAt: new Date(visitedAt),
          memo,
          waitTime,
          isDelivery: isDelivery ?? false,
          participants: taggedIds.length > 0
            ? { create: taggedIds.map((uid) => ({ userId: uid })) }
            : undefined,
        },
        include: {
          createdBy: { select: { id: true, nickname: true } },
          participants: {
            include: { user: { select: { id: true, nickname: true, profileImageUrl: true, profileImageVersion: true } } },
          },
          reviews: {
            include: { user: { select: { id: true, nickname: true, profileImageUrl: true, profileImageVersion: true } } },
          },
          _count: { select: { reviews: true } },
        },
      }),
    );

    // 알림: 방문 기록 추가
    if (visit.createdBy) {
      this.createNotificationForRoom(roomId, userId, 'visit_added', `${visit.createdBy.nickname}님이 "${restaurant.name}" 방문을 기록했습니다.`, { restaurantId }).catch(() => {});
    }

    return visit;
  }

  /** 방문 기록 수정 (생성자 or manager+) */
  async updateVisit(
    roomId: string,
    visitId: string,
    userId: string,
    memberRole: 'owner' | 'manager' | 'member',
    data: { visitedAt?: string; memo?: string | null; waitTime?: string | null; isDelivery?: boolean },
  ) {
    // 다른 방의 방문 기록은 존재 여부도 드러내지 않도록 404로 처리 (memberRole은 이 방 기준)
    const visit = await this.prisma.read.roomVisit.findFirst({ where: { id: visitId, restaurant: { roomId } } });
    if (!visit) throw new NotFoundException('방문 기록을 찾을 수 없습니다');

    const isOwnerOrManager = this.isOwnerOrManager(memberRole);
    if ((!visit.createdById || visit.createdById !== userId) && !isOwnerOrManager) {
      throw new ForbiddenException('본인이 생성한 방문 기록이거나 매니저 이상만 수정할 수 있습니다');
    }

    return this.prisma.write.roomVisit.update({
      where: { id: visitId },
      data: {
        ...(data.visitedAt !== undefined && { visitedAt: new Date(data.visitedAt) }),
        ...(data.memo !== undefined && { memo: data.memo }),
        ...(data.waitTime !== undefined && { waitTime: data.waitTime }),
        ...(data.isDelivery !== undefined && { isDelivery: data.isDelivery }),
      },
    });
  }

  /** 방문 기록 삭제 (생성자 or manager+) */
  async removeVisit(roomId: string, visitId: string, userId: string, memberRole: 'owner' | 'manager' | 'member') {
    const visit = await this.prisma.read.roomVisit.findFirst({ where: { id: visitId, restaurant: { roomId } } });
    if (!visit) throw new NotFoundException('방문 기록을 찾을 수 없습니다');

    const isOwnerOrManager = this.isOwnerOrManager(memberRole);
    if ((!visit.createdById || visit.createdById !== userId) && !isOwnerOrManager) {
      throw new ForbiddenException('본인이 생성한 방문 기록이거나 매니저 이상만 삭제할 수 있습니다');
    }

    return this.prisma.write.roomVisit.delete({ where: { id: visitId } });
  }

  /** 참여자 태그는 이 방 멤버만 가능 (방 밖 사용자의 닉네임·프로필이 붙지 않게) */
  private async assertRoomMembers(roomId: string, userIds: string[]) {
    if (userIds.length === 0) return;
    const count = await this.prisma.write.roomMember.count({ where: { roomId, userId: { in: userIds } } });
    if (count !== userIds.length) throw new BadRequestException('방 멤버만 함께 간 사람으로 선택할 수 있습니다');
  }

  /**
   * "친구에게 점수 물어보기" 화면용: 한 방문의 멤버별 점수.
   * 내 점수를 남기기 전에는 몇 명이 남겼는지만 알려준다.
   */
  async getVisitScores(roomId: string, visitId: string, userId: string) {
    // 방금 저장한 기록을 바로 여는 화면이라 writer에서 읽는다
    const visit = await this.prisma.write.roomVisit.findFirst({
      where: { id: visitId, restaurant: { roomId } },
      select: {
        visitedAt: true,
        restaurant: {
          select: {
            id: true, name: true, category: true,
            room: { select: { name: true, inviteCode: true, _count: { select: { members: true } } } },
          },
        },
        reviews: {
          select: { userId: true, rating: true, user: { select: { nickname: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!visit) throw new NotFoundException('방문 기록을 찾을 수 없습니다');

    const { room, ...restaurant } = visit.restaurant;
    const mine = visit.reviews.find((r) => r.userId === userId);
    return {
      restaurant,
      visitedAt: visit.visitedAt,
      room: { name: room.name, inviteCode: room.inviteCode, memberCount: room._count.members },
      myRating: mine?.rating ?? null,
      scoredCount: visit.reviews.length,
      scores: mine
        ? visit.reviews.map((r) => ({ nickname: r.user.nickname, rating: r.rating, isMe: r.userId === userId }))
        : [],
    };
  }

  // ─── 방 내 리뷰 ───

  /** 방문 기록에 리뷰 작성 (방문당 1인 1리뷰) */
  async createReview(
    roomId: string,
    visitId: string,
    userId: string,
    rating: number,
    content?: string,
    wouldRevisit = 4,
    tasteRating?: number,
    valueRating?: number,
    serviceRating?: number,
    cleanlinessRating?: number,
    accessibilityRating?: number,
    favoriteMenu?: string,
    tryNextMenu?: string,
    images?: string,
  ) {
    const [visit, existing] = await Promise.all([
      this.prisma.read.roomVisit.findFirst({
        where: { id: visitId, restaurant: { roomId } },
        include: { restaurant: { select: { name: true, roomId: true } } },
      }),
      this.prisma.read.roomReview.findUnique({
        where: { visitId_userId: { visitId, userId } },
      }),
    ]);
    if (!visit) throw new NotFoundException('방문 기록을 찾을 수 없습니다');
    if (existing) {
      throw new ConflictException('이 방문에 이미 리뷰를 작성했습니다. 기존 리뷰를 수정해 주세요.');
    }

    const review = await measure('review.create.write', () =>
      this.prisma.write.roomReview.create({
        data: {
          visitId, userId, rating, content: content ?? '', wouldRevisit,
          tasteRating, valueRating, serviceRating, cleanlinessRating, accessibilityRating,
          favoriteMenu, tryNextMenu, images,
        },
      }),
    );

    // 알림: 리뷰 작성
    const reviewer = await this.prisma.read.user.findUnique({ where: { id: userId }, select: { nickname: true } });
    if (reviewer) {
      this.createNotificationForRoom(visit.restaurant.roomId, userId, 'review_added', `${reviewer.nickname}님이 "${visit.restaurant.name}"에 점수를 남겼어요. 내 점수와 비교해 보세요.`, { restaurantId: visit.restaurantId }).catch(() => {});
    }

    return review;
  }

  /**
   * 식당 등록 위저드 한 번에 저장: (새 식당) + 방문 + 리뷰를 하나의 트랜잭션으로.
   * 따로 호출하면 리뷰만 실패했을 때 식당·방문이 남아 "리뷰 없는 방문"이 쌓인다.
   * 알림은 커밋 후에 보낸다 (롤백된 기록에 대한 알림 방지).
   */
  async createRecord(
    roomId: string,
    userId: string,
    input: {
      restaurantId?: string;
      restaurant?: {
        name: string; address: string; province: string; city: string; neighborhood: string;
        category: string; images?: string[]; latitude?: number; longitude?: number;
      };
      clearWishlist?: boolean;
      requestId?: string;
      visit: { visitedAt: string; memo?: string; waitTime?: string; isDelivery?: boolean };
      review: {
        rating: number; content?: string; wouldRevisit?: number;
        tasteRating?: number; valueRating?: number; serviceRating?: number;
        cleanlinessRating?: number; accessibilityRating?: number;
        favoriteMenu?: string; tryNextMenu?: string; images?: string;
      };
    },
  ) {
    const { restaurantId, restaurant: newRestaurant, visit: v, review: r } = input;
    if (!!restaurantId === !!newRestaurant) {
      throw new BadRequestException('restaurantId와 restaurant 중 하나만 보내야 합니다');
    }

    // 저장은 됐는데 응답을 못 받아 다시 보낸 요청이면 이미 저장된 기록을 돌려준다
    const saved = await this.findSavedRecord(roomId, userId, input.requestId);
    if (saved) return saved;

    // 카테고리 매핑은 트랜잭션 밖에서 (외부 조회 + 트랜잭션 시간 단축)
    const resolved = newRestaurant ? await this.categoriesService.resolve(newRestaurant.category) : null;

    const result = await measure('record.create.transaction', () =>
      this.prisma.write.$transaction(async (tx) => {
        let restaurant: { id: string; name: string };
        if (newRestaurant) {
          const duplicate = await tx.roomRestaurant.findFirst({
            where: { roomId, name: newRestaurant.name, address: newRestaurant.address },
            select: { id: true, isWishlist: true },
          });
          if (duplicate) {
            throw new ConflictException({
              message: duplicate.isWishlist ? '이미 가고 싶은 곳에 담은 식당이에요.' : '이미 등록된 식당입니다.',
              existingId: duplicate.id,
              isWishlist: duplicate.isWishlist,
            });
          }
          const imageList = (newRestaurant.images ?? []).slice(0, 3);
          restaurant = await tx.roomRestaurant.create({
            data: {
              roomId, addedById: userId,
              name: newRestaurant.name, address: newRestaurant.address,
              province: newRestaurant.province, city: newRestaurant.city, neighborhood: newRestaurant.neighborhood,
              category: resolved?.displayName || newRestaurant.category,
              categoryId: resolved?.categoryId,
              latitude: newRestaurant.latitude, longitude: newRestaurant.longitude,
              images: imageList.length > 0 ? { create: imageList.map((url, i) => ({ url, sortOrder: i })) } : undefined,
            },
            select: { id: true, name: true },
          });
        } else {
          const existing = await tx.roomRestaurant.findFirst({
            where: { id: restaurantId, roomId },
            select: { id: true, name: true, isWishlist: true },
          });
          if (!existing) throw new NotFoundException('식당을 찾을 수 없습니다');
          if (input.clearWishlist && existing.isWishlist) {
            await tx.roomRestaurant.update({ where: { id: existing.id }, data: { isWishlist: false } });
          }
          restaurant = existing;
        }

        const visit = await tx.roomVisit.create({
          data: {
            // 요청 ID를 방문 ID로 써서 같은 요청이 동시에 두 번 와도 하나만 저장되게 한다 (기본키 중복)
            ...(input.requestId && { id: input.requestId }),
            restaurantId: restaurant.id, createdById: userId,
            visitedAt: new Date(v.visitedAt), memo: v.memo, waitTime: v.waitTime,
            isDelivery: v.isDelivery ?? false,
          },
          select: { id: true },
        });

        const review = await tx.roomReview.create({
          data: {
            visitId: visit.id, userId, rating: r.rating, content: r.content ?? '', wouldRevisit: r.wouldRevisit ?? 4,
            tasteRating: r.tasteRating, valueRating: r.valueRating, serviceRating: r.serviceRating,
            cleanlinessRating: r.cleanlinessRating, accessibilityRating: r.accessibilityRating,
            favoriteMenu: r.favoriteMenu, tryNextMenu: r.tryNextMenu, images: r.images,
          },
          select: { id: true },
        });

        return { restaurantId: restaurant.id, restaurantName: restaurant.name, visitId: visit.id, reviewId: review.id };
      }),
    ).catch(async (err: unknown) => {
      // 같은 요청 두 개가 동시에 들어와 나중 것이 중복으로 실패한 경우
      const raced = await this.findSavedRecord(roomId, userId, input.requestId);
      if (raced) return raced;
      throw err;
    });
    if (!('restaurantName' in result)) return result;

    // 알림: 기존 3단계 호출과 같은 알림을 커밋 후에 보낸다
    const user = await this.prisma.read.user.findUnique({ where: { id: userId }, select: { nickname: true } });
    if (user) {
      // 점수는 알림에 쓰지 않는다 (내 점수를 남기기 전에는 가린다)
      // 기록 1건 = 알림 1개 (식당·방문·리뷰를 따로 보내면 멤버마다 푸시가 3개씩 간다)
      const message = newRestaurant
        ? `${user.nickname}님이 새 식당 "${result.restaurantName}"을 기록했어요. 내 점수도 남겨보세요.`
        : `${user.nickname}님이 "${result.restaurantName}"에 점수를 남겼어요. 내 점수와 비교해 보세요.`;
      this.createNotificationForRoom(roomId, userId, 'review_added', message, { restaurantId: result.restaurantId }).catch(() => {});
    }

    return {
      restaurantId: result.restaurantId,
      visitId: result.visitId,
      reviewId: result.reviewId,
      isNewRestaurant: !!newRestaurant,
    };
  }

  /** 같은 요청 ID로 이미 저장된 내 기록. 없으면 null */
  private async findSavedRecord(roomId: string, userId: string, requestId?: string) {
    if (!requestId) return null;
    const visit = await this.prisma.write.roomVisit.findFirst({
      where: { id: requestId, createdById: userId, restaurant: { roomId } },
      select: { id: true, restaurantId: true, reviews: { where: { userId }, select: { id: true } } },
    });
    if (!visit?.reviews[0]) return null;
    return { restaurantId: visit.restaurantId, visitId: visit.id, reviewId: visit.reviews[0].id, isNewRestaurant: false };
  }

  /** 리뷰 수정 (본인만) */
  async updateReview(
    roomId: string,
    reviewId: string,
    userId: string,
    data: {
      rating?: number;
      content?: string;
      wouldRevisit?: number;
      tasteRating?: number | null;
      valueRating?: number | null;
      serviceRating?: number | null;
      cleanlinessRating?: number | null;
      accessibilityRating?: number | null;
      favoriteMenu?: string | null;
      tryNextMenu?: string | null;
    },
  ) {
    const review = await this.prisma.read.roomReview.findFirst({
      where: { id: reviewId, visit: { restaurant: { roomId } } },
    });
    if (!review) throw new NotFoundException('리뷰를 찾을 수 없습니다');
    if (review.userId !== userId) throw new ForbiddenException('본인의 리뷰만 수정할 수 있습니다');

    return this.prisma.write.roomReview.update({
      where: { id: reviewId },
      data: {
        ...(data.rating !== undefined && { rating: data.rating }),
        ...(data.content !== undefined && { content: data.content }),
        ...(data.wouldRevisit !== undefined && { wouldRevisit: data.wouldRevisit }),
        ...(data.tasteRating !== undefined && { tasteRating: data.tasteRating }),
        ...(data.valueRating !== undefined && { valueRating: data.valueRating }),
        ...(data.serviceRating !== undefined && { serviceRating: data.serviceRating }),
        ...(data.cleanlinessRating !== undefined && { cleanlinessRating: data.cleanlinessRating }),
        ...(data.accessibilityRating !== undefined && { accessibilityRating: data.accessibilityRating }),
        ...(data.favoriteMenu !== undefined && { favoriteMenu: data.favoriteMenu }),
        ...(data.tryNextMenu !== undefined && { tryNextMenu: data.tryNextMenu }),
      },
    });
  }

  /** 리뷰 삭제 (본인 or manager+) — R2 이미지도 정리 */
  async removeReview(roomId: string, reviewId: string, userId: string, memberRole: 'owner' | 'manager' | 'member') {
    const review = await this.prisma.read.roomReview.findFirst({
      where: { id: reviewId, visit: { restaurant: { roomId } } },
    });
    if (!review) throw new NotFoundException('리뷰를 찾을 수 없습니다');

    const isOwnerOrManager = this.isOwnerOrManager(memberRole);
    if (review.userId !== userId && !isOwnerOrManager) {
      throw new ForbiddenException('본인의 리뷰이거나 매니저 이상만 삭제할 수 있습니다');
    }

    // R2 이미지 정리 (fire-and-forget)
    if (review.images) {
      try {
        const urls = JSON.parse(review.images) as string[];
        for (const url of urls) {
          // URL에서 key 추출: https://pub-xxx.r2.dev/reviews/userId/xxx.webp → reviews/userId/xxx.webp
          const key = url.split('/').slice(3).join('/');
          if (key) this.storageService.deleteImage(key).catch(() => {});
        }
      } catch { /* 파싱 실패 무시 */ }
    }

    return this.prisma.write.roomReview.delete({ where: { id: reviewId } });
  }

  // ─── 공개 맛집 추천 ───

  /** 공개 맛집 추천 리스트 (비로그인 가능) */
  async getDiscoverRestaurants() {
    // 공개 방의 식당만 조회
    const publicRooms = await this.prisma.read.room.findMany({
      where: { isPublic: true },
      select: { id: true },
    });
    const publicRoomIds = publicRooms.map((r) => r.id);
    if (publicRoomIds.length === 0) return { topRated: [], topRooms: [] };

    // 1) 공개 방 고평점 식당
    const restaurants = await this.prisma.read.roomRestaurant.findMany({
      where: { roomId: { in: publicRoomIds } },
      select: {
        id: true,
        name: true,
        address: true,
        category: true,
        roomId: true,
        room: { select: { name: true } },
        _count: { select: { visits: true } },
        visits: {
          select: {
            reviews: { select: { rating: true } },
          },
        },
      },
    });

    const topRated = restaurants
      .map((r) => {
        const ratings = r.visits.flatMap((v) => v.reviews.map((rev) => rev.rating));
        const avg = ratings.length > 0 ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : 0;
        return {
          restaurantId: r.id,
          name: r.name,
          address: r.address,
          category: r.category,
          avgRating: avg,
          reviewCount: ratings.length,
          visitCount: r._count.visits,
          roomId: r.roomId,
          roomName: r.room.name,
        };
      })
      // 리뷰 1개짜리 ★5가 상위를 점령하던 문제 → 최소 리뷰 수 + 베이지안 보정.
      // 표본이 적을수록 평균이 사전값(3.5)으로 끌려가 신뢰도 낮은 식당이 밀린다.
      .filter((r) => r.reviewCount >= RoomsService.DISCOVER_MIN_REVIEWS)
      .map((r) => ({
        ...r,
        score:
          (r.avgRating * r.reviewCount + 3.5 * RoomsService.DISCOVER_PRIOR_WEIGHT) /
          (r.reviewCount + RoomsService.DISCOVER_PRIOR_WEIGHT),
      }))
      .sort((a, b) => b.score - a.score || b.reviewCount - a.reviewCount)
      .slice(0, 20)
      .map(({ score: _score, ...rest }) => rest);

    // 2) 공개 방 TOP (식당 수·리뷰 수 기준)
    const roomStats = await this.prisma.read.room.findMany({
      where: { isPublic: true },
      select: {
        id: true,
        name: true,
        _count: { select: { restaurants: true, members: true } },
      },
    });

    const topRooms = roomStats
      .map((r) => ({ id: r.id, name: r.name, restaurantCount: r._count.restaurants, memberCount: r._count.members }))
      .filter((r) => r.restaurantCount > 0)
      .sort((a, b) => b.restaurantCount - a.restaurantCount)
      .slice(0, 10);

    return { topRated, topRooms };
  }

  // ──────────────── 투표 ────────────────

  /** 투표 생성 */
  async createPoll(roomId: string, userId: string, title: string, options: { label: string; restaurantId?: string }[], endsAt?: string) {
    // 공유 링크는 생성 시점에 발급한다. 링크를 아는 사람만 접근 가능한 랜덤 토큰이고,
    // 응답에는 투표 제목·선택지·득표수만 담긴다 (방 이름·멤버·식당 목록은 노출 안 함).
    const restaurantIds = [...new Set(options.flatMap((o) => (o.restaurantId ? [o.restaurantId] : [])))];
    if (restaurantIds.length > 0) {
      const count = await this.prisma.write.roomRestaurant.count({ where: { id: { in: restaurantIds }, roomId } });
      if (count !== restaurantIds.length) throw new BadRequestException('이 방에 있는 식당만 선택지로 넣을 수 있습니다');
    }

    const shareToken = randomBytes(12).toString('hex');
    const shareExpiresAt = new Date(Date.now() + RoomsService.POLL_SHARE_TTL_DAYS * 24 * 60 * 60 * 1000);

    const { poll, recipientIds } = await this.prisma.write.$transaction(async (tx) => {
      const created = await tx.roomPoll.create({
        data: {
          title,
          roomId,
          createdById: userId,
          endsAt: endsAt ? new Date(endsAt) : null,
          shareToken,
          expiresAt: shareExpiresAt,
          options: {
            create: options.map((o) => ({
              label: o.label,
              restaurantId: o.restaurantId || null,
            })),
          },
        },
        include: { options: { include: { votes: true } } },
      });

      const members = await tx.roomMember.findMany({ where: { roomId }, select: { userId: true } });
      const recipients = members.filter((m) => m.userId !== userId);
      if (recipients.length > 0) {
        await tx.roomNotification.createMany({
          data: recipients.map((m) => ({ roomId, userId: m.userId, type: 'poll_created', message: `새 투표: ${title}` })),
        });
      }

      return { poll: created, recipientIds: recipients.map((m) => m.userId) };
    });

    // FCM 푸시 발송 (트랜잭션 바깥, fire-and-forget)
    if (recipientIds.length > 0) {
      const room = await this.prisma.read.room.findUnique({ where: { id: roomId }, select: { name: true } });
      this.fcmService.sendToUsers(
        recipientIds,
        room?.name ?? '무모한 시식가',
        `🗳️ 새 투표: ${title}`,
        { roomId, link: `/room?id=${roomId}&tab=poll` },
      ).catch(() => {});
    }

    return poll;
  }

  /** 투표 목록 조회 */
  async getPolls(roomId: string) {
    // 만료된 투표 자동 마감
    await this.prisma.write.roomPoll.updateMany({
      where: { roomId, status: 'active', endsAt: { lte: new Date() } },
      data: { status: 'closed' },
    });

    return this.prisma.read.roomPoll.findMany({
      where: { roomId },
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: { select: { id: true, nickname: true } },
        options: {
          include: {
            votes: { include: { user: { select: { id: true, nickname: true } } } },
            // 공유 링크로 참여한 게스트 표 (이름만 노출, 식별자는 내보내지 않음)
            guestVotes: { select: { id: true, guestName: true } },
            restaurant: { select: { id: true, name: true } },
          },
        },
      },
    });
  }

  /** 투표 참여 (선택지에 투표) */
  async votePoll(roomId: string, pollId: string, optionId: string, userId: string) {
    const poll = await this.prisma.read.roomPoll.findFirst({
      where: { id: pollId, roomId },
      include: { options: true },
    });
    if (!poll) throw new NotFoundException('투표를 찾을 수 없습니다.');
    if (poll.status !== 'active') throw new ForbiddenException('이미 마감된 투표입니다.');

    const option = poll.options.find((o) => o.id === optionId);
    if (!option) throw new NotFoundException('선택지를 찾을 수 없습니다.');

    // 이 투표에서 기존 투표 삭제 후 새로 투표 (변경 가능)
    const allOptionIds = poll.options.map((o) => o.id);
    await this.prisma.write.$transaction(async (tx) => {
      await tx.roomPollVote.deleteMany({
        where: { optionId: { in: allOptionIds }, userId },
      });
      await tx.roomPollVote.create({
        data: { optionId, userId },
      });
    });

    return { success: true };
  }

  /**
   * 공유 링크로 여는 투표 (비로그인).
   * 방 정보·멤버·식당 목록은 절대 포함하지 않는다 — 투표 제목·선택지·득표수만.
   */
  async getSharedPoll(shareToken: string) {
    const poll = await this.prisma.read.roomPoll.findUnique({
      where: { shareToken },
      include: {
        options: {
          orderBy: { createdAt: 'asc' },
          include: {
            _count: { select: { votes: true, guestVotes: true } },
          },
        },
      },
    });
    if (!poll) throw new NotFoundException('투표를 찾을 수 없습니다.');
    if (poll.expiresAt && poll.expiresAt < new Date()) {
      throw new NotFoundException('만료된 투표 링크입니다.');
    }

    // 마감 시각이 지난 투표는 조회 시점에 닫힌 것으로 취급 (방 내 목록과 동일한 규칙)
    const isClosed = poll.status !== 'active'
      || (poll.endsAt != null && poll.endsAt <= new Date());

    const options = poll.options.map((o) => ({
      id: o.id,
      label: o.label,
      voteCount: o._count.votes + o._count.guestVotes,
    }));

    return {
      title: poll.title,
      status: isClosed ? 'closed' : 'active',
      endsAt: poll.endsAt,
      expiresAt: poll.expiresAt,
      totalVotes: options.reduce((sum, o) => sum + o.voteCount, 0),
      options,
    };
  }

  /**
   * 공유 링크를 통한 비로그인 투표.
   * guestKey는 브라우저가 만들어 보관하는 랜덤 토큰이다. 완벽한 중복 방지는 불가능하지만
   * (쿠키 삭제·시크릿창) 점심 메뉴 투표에 그 이상의 방어는 UX만 해친다.
   */
  async voteSharedPoll(shareToken: string, optionId: string, guestKey: string, guestName?: string) {
    const poll = await this.prisma.read.roomPoll.findUnique({
      where: { shareToken },
      include: { options: { select: { id: true } } },
    });
    if (!poll) throw new NotFoundException('투표를 찾을 수 없습니다.');
    if (poll.expiresAt && poll.expiresAt < new Date()) {
      throw new NotFoundException('만료된 투표 링크입니다.');
    }
    if (poll.status !== 'active' || (poll.endsAt != null && poll.endsAt <= new Date())) {
      throw new ForbiddenException('이미 마감된 투표입니다.');
    }
    if (!poll.options.some((o) => o.id === optionId)) {
      throw new NotFoundException('선택지를 찾을 수 없습니다.');
    }

    // 한 투표당 1표 (변경 가능) — 멤버 투표와 동일한 규칙
    const allOptionIds = poll.options.map((o) => o.id);
    await this.prisma.write.$transaction(async (tx) => {
      await tx.roomPollGuestVote.deleteMany({
        where: { optionId: { in: allOptionIds }, guestKey },
      });
      await tx.roomPollGuestVote.create({
        data: { optionId, guestKey, guestName: guestName?.trim().slice(0, 30) || null },
      });
    });

    return this.getSharedPoll(shareToken);
  }

  /** 투표 마감 */
  async closePoll(roomId: string, pollId: string, userId: string) {
    const poll = await this.prisma.read.roomPoll.findFirst({ where: { id: pollId, roomId } });
    if (!poll) throw new NotFoundException('투표를 찾을 수 없습니다.');
    if (poll.createdById !== userId) throw new ForbiddenException('투표 생성자만 마감할 수 있습니다.');

    await this.prisma.write.roomPoll.update({
      where: { id: pollId },
      data: { status: 'closed' },
    });
    return { success: true };
  }

  // ──────────────── 타임라인 ────────────────

  /** 방 활동 타임라인 */
  async getTimeline(roomId: string, userId: string) {
    const [restaurants, visits, reviews, members, myReviews] = await Promise.all([
      this.prisma.read.roomRestaurant.findMany({
        where: { roomId },
        select: { id: true, name: true, createdAt: true, addedBy: { select: { id: true, nickname: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.read.roomVisit.findMany({
        where: { restaurant: { roomId } },
        select: { id: true, visitedAt: true, createdAt: true, restaurant: { select: { id: true, name: true } }, createdBy: { select: { id: true, nickname: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.read.roomReview.findMany({
        where: { visit: { restaurant: { roomId } } },
        select: { id: true, rating: true, content: true, createdAt: true, visit: { select: { restaurant: { select: { id: true, name: true } } } }, user: { select: { id: true, nickname: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.read.roomMember.findMany({
        where: { roomId },
        select: { id: true, joinedAt: true, user: { select: { id: true, nickname: true } } },
        orderBy: { joinedAt: 'desc' },
        take: 20,
      }),
      this.prisma.read.roomReview.findMany({
        where: { userId, visit: { restaurant: { roomId } } },
        select: { visit: { select: { restaurantId: true } } },
      }),
    ]);
    const scoredByMe = new Set(myReviews.map((r) => r.visit.restaurantId));

    const timeline = [
      ...restaurants.map((r) => ({ type: 'restaurant_added' as const, date: r.createdAt, data: { restaurantId: r.id, restaurantName: r.name, user: r.addedBy } })),
      ...visits.map((v) => ({ type: 'visit_added' as const, date: v.createdAt, data: { restaurantId: v.restaurant.id, restaurantName: v.restaurant.name, visitedAt: v.visitedAt, user: v.createdBy } })),
      ...reviews.map((r) => {
        const visible = scoredByMe.has(r.visit.restaurant.id);
        return {
          type: 'review_added' as const,
          date: r.createdAt,
          data: {
            restaurantId: r.visit.restaurant.id,
            restaurantName: r.visit.restaurant.name,
            rating: visible ? r.rating : null,
            content: visible ? (r.content?.slice(0, 50) ?? '') : '',
            user: r.user,
          },
        };
      }),
      ...members.map((m) => ({ type: 'member_joined' as const, date: m.joinedAt, data: { user: m.user } })),
    ];

    timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return timeline.slice(0, 50);
  }

  // ──────────────── 알림 ────────────────

  /** 내 알림 목록 */
  async getNotifications(userId: string) {
    return this.prisma.read.roomNotification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { room: { select: { id: true, name: true } } },
    });
  }

  /** 알림 읽음 처리 */
  async markNotificationsRead(userId: string) {
    await this.prisma.write.roomNotification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return { success: true };
  }

  /** 안 읽은 알림 수 */
  async getUnreadNotificationCount(userId: string) {
    const count = await this.prisma.read.roomNotification.count({
      where: { userId, isRead: false },
    });
    return { count };
  }

  /** 알림 생성 헬퍼 (방 멤버 전체에게, 본인 제외). link/restaurantId로 deep link 커스터마이즈 가능 */
  async createNotificationForRoom(
    roomId: string, excludeUserId: string, type: string, message: string,
    opts?: { members?: { userId: string }[]; restaurantId?: string; tab?: string },
  ) {
    const memberList = opts?.members ?? await this.prisma.read.roomMember.findMany({ where: { roomId }, select: { userId: true } });
    const recipients = memberList.filter((m) => m.userId !== excludeUserId);
    const data = recipients.map((m) => ({ roomId, userId: m.userId, type, message }));
    if (data.length > 0) {
      await this.prisma.write.roomNotification.createMany({ data });

      // FCM 푸시 발송 (fire-and-forget)
      const room = await this.prisma.read.room.findUnique({ where: { id: roomId }, select: { name: true } });
      const link = opts?.restaurantId
        ? `/room/restaurant?roomId=${roomId}&id=${opts.restaurantId}`
        : opts?.tab
          ? `/room?id=${roomId}&tab=${opts.tab}`
          : `/room?id=${roomId}`;
      this.fcmService.sendToUsers(
        recipients.map((m) => m.userId),
        room?.name ?? '무모한 시식가',
        message,
        { roomId, link },
      ).catch(() => {});
    }
  }

  // ──────────────── 재방문 추천 ────────────────

  /**
   * 유저가 예전에 다녀온 식당 중 재방문할 만한 후보 추천.
   * 조건: 내 방의 식당 + 본인 또는 멤버가 방문한 지 60일 이상 경과 + 폐점 아님 + 평점 4점 이상.
   */
  async getRevisitSuggestions(userId: string, limit = 6) {
    const sixtyDaysAgo = new Date();
    sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

    // 내가 속한 방 목록
    const myRooms = await this.prisma.read.roomMember.findMany({
      where: { userId },
      select: { roomId: true },
    });
    const roomIds = myRooms.map((m) => m.roomId);
    if (roomIds.length === 0) return [];

    // 내가 방문 기록을 만든 식당들
    const restaurants = await this.prisma.read.roomRestaurant.findMany({
      where: {
        roomId: { in: roomIds },
        isClosed: false,
        visits: { some: { createdById: userId } },
      },
      select: {
        id: true,
        name: true,
        address: true,
        category: true,
        roomId: true,
        room: { select: { name: true } },
        visits: {
          where: { createdById: userId },
          select: { visitedAt: true },
          orderBy: { visitedAt: 'desc' },
          take: 1,
        },
        _count: { select: { visits: true } },
      },
      take: 100,
    });

    // 각 식당의 평균 평점 조회 (전체 방문 기준)
    const restIds = restaurants.map((r) => r.id);
    const ratingStats = await this.prisma.read.roomReview.groupBy({
      by: ['visitId'],
      where: { visit: { restaurantId: { in: restIds } } },
      _avg: { rating: true },
    });
    const visitRatingMap = new Map(ratingStats.map((r) => [r.visitId, r._avg.rating ?? 0]));

    // 식당별 모든 방문에 대한 평균
    const allVisits = await this.prisma.read.roomVisit.findMany({
      where: { restaurantId: { in: restIds } },
      select: { id: true, restaurantId: true },
    });
    const restRatings = new Map<string, number[]>();
    for (const v of allVisits) {
      const avg = visitRatingMap.get(v.id);
      if (avg !== undefined) {
        if (!restRatings.has(v.restaurantId)) restRatings.set(v.restaurantId, []);
        restRatings.get(v.restaurantId)!.push(avg);
      }
    }

    const suggestions = restaurants
      .map((r) => {
        const lastVisit = r.visits[0]?.visitedAt;
        if (!lastVisit || lastVisit > sixtyDaysAgo) return null;
        const ratings = restRatings.get(r.id) ?? [];
        const avgRating = ratings.length > 0
          ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
          : 0;
        if (avgRating < 4) return null;
        const daysAgo = Math.floor((Date.now() - lastVisit.getTime()) / (24 * 60 * 60 * 1000));
        return {
          restaurantId: r.id,
          name: r.name,
          address: r.address,
          category: r.category,
          roomId: r.roomId,
          roomName: r.room.name,
          lastVisit: lastVisit.toISOString(),
          daysAgo,
          avgRating,
          visitCount: r._count.visits,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => b.daysAgo - a.daysAgo)
      .slice(0, limit);

    return suggestions;
  }

  // ──────────────── 리뷰 비교 ────────────────

  /** 같은 식당에 대한 멤버별 리뷰 비교 (내 점수를 남기기 전에는 비어 있다) */
  async compareReviews(roomId: string, restaurantId: string, userId: string) {
    const [restaurant, reviews] = await Promise.all([
      this.prisma.read.roomRestaurant.findFirst({
        where: { id: restaurantId, roomId },
        select: { id: true, name: true, roomId: true },
      }),
      this.prisma.read.roomReview.findMany({
        where: { visit: { restaurantId, restaurant: { roomId } } },
        include: {
          user: { select: { id: true, nickname: true } },
          visit: { select: { visitedAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    if (!restaurant) throw new NotFoundException('식당을 찾을 수 없습니다.');
    if (hidesScores(reviews, userId)) return { restaurant, comparisons: [] };

    // 유저별로 그룹핑
    const byUser = new Map<string, { user: { id: string; nickname: string }; reviews: typeof reviews }>();
    for (const review of reviews) {
      const key = review.user.id;
      if (!byUser.has(key)) {
        byUser.set(key, { user: review.user, reviews: [] });
      }
      byUser.get(key)!.reviews.push(review);
    }

    const comparisons = Array.from(byUser.values()).map((entry) => {
      const ratings = entry.reviews.map((r) => r.rating);
      return {
        user: entry.user,
        reviewCount: entry.reviews.length,
        avgRating: calcAvgRating(ratings),
        latestReview: entry.reviews[0] ? {
          rating: entry.reviews[0].rating,
          content: entry.reviews[0].content,
          visitedAt: entry.reviews[0].visit.visitedAt,
          tasteRating: entry.reviews[0].tasteRating,
          valueRating: entry.reviews[0].valueRating,
          serviceRating: entry.reviews[0].serviceRating,
          cleanlinessRating: entry.reviews[0].cleanlinessRating,
          accessibilityRating: entry.reviews[0].accessibilityRating,
          wouldRevisit: entry.reviews[0].wouldRevisit,
        } : null,
      };
    });

    return { restaurant, comparisons };
  }

  // ──────────────── 공개 방 ────────────────

  /** 공개 여부 토글 (owner만) */
  async togglePublic(roomId: string, userId: string, isPublic: boolean) {
    const room = await this.prisma.read.room.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');
    if (room.ownerId !== userId) throw new ForbiddenException('방장만 공개 설정을 변경할 수 있습니다');

    return this.prisma.write.room.update({
      where: { id: roomId },
      data: { isPublic },
      select: { id: true, isPublic: true },
    });
  }

  /** 공개 방 목록 (비로그인 가능, 품질 필터 적용) */
  /**
   * 품질 필터(식당 3+·리뷰 3+·90일 내) 통과한 공개 방 목록 아이템.
   * findPublicRooms(페이지네이션) / findRelatedPublicRooms(관련 방)에서 공용.
   */
  private async getQualityPublicRoomItems() {
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    const rooms = await this.prisma.read.room.findMany({
      where: {
        isPublic: true,
        updatedAt: { gte: ninetyDaysAgo },
      },
      select: {
        id: true,
        name: true,
        createdAt: true,
        updatedAt: true,
        restaurants: {
          select: {
            id: true,
            category: true,
            visits: {
              select: {
                reviews: { select: { rating: true } },
              },
            },
          },
        },
        _count: { select: { members: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });

    // 품질 필터: 식당 3개 이상 AND 리뷰 3개 이상
    return rooms
      .map((room) => {
        const restaurantCount = room.restaurants.length;
        const allRatings = room.restaurants.flatMap((r) =>
          r.visits.flatMap((v) => v.reviews.map((rev) => rev.rating)),
        );
        const reviewCount = allRatings.length;

        if (restaurantCount < 3 || reviewCount < 3) return null;

        // 카테고리 빈도 상위 3개
        const categoryMap = new Map<string, number>();
        for (const r of room.restaurants) {
          if (r.category) {
            categoryMap.set(r.category, (categoryMap.get(r.category) ?? 0) + 1);
          }
        }
        const topCategories = Array.from(categoryMap.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([cat]) => cat);

        return {
          id: room.id,
          name: room.name,
          createdAt: room.createdAt,
          updatedAt: room.updatedAt,
          memberCount: room._count.members,
          restaurantCount,
          reviewCount,
          avgRating: calcAvgRating(allRatings),
          topCategories,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }

  async findPublicRooms(page: number, pageSize: number) {
    const filtered = await this.getQualityPublicRoomItems();
    const total = filtered.length;
    const skip = (page - 1) * pageSize;
    const data = filtered.slice(skip, skip + pageSize);

    return { data, total, page, pageSize };
  }

  /**
   * 관련 공개 방 추천 — 현재 방과 카테고리 겹침 순.
   * 품질 필터 통과 방 중 현재 방 제외, 카테고리 교집합 많은 순 + 평점 tie-break.
   */
  async findRelatedPublicRooms(roomId: string, limit = 4) {
    const current = await this.prisma.read.room.findFirst({
      where: { id: roomId, isPublic: true },
      select: { restaurants: { select: { category: true } } },
    });
    if (!current) return [];

    const currentCats = new Set(
      current.restaurants.map((r) => r.category).filter((c): c is string => !!c),
    );
    if (currentCats.size === 0) return [];

    const items = await this.getQualityPublicRoomItems();
    return items
      .filter((it) => it.id !== roomId)
      .map((it) => ({
        it,
        overlap: it.topCategories.filter((c) => currentCats.has(c)).length,
      }))
      .filter((x) => x.overlap > 0)
      .sort((a, b) => b.overlap - a.overlap || (b.it.avgRating ?? 0) - (a.it.avgRating ?? 0))
      .slice(0, limit)
      .map((x) => x.it);
  }

  /** 허브(카테고리·지역) 페이지 sitemap/색인 최소 식당 수 — thin content 방지 */
  private static readonly HUB_MIN_RESTAURANTS = 3;
  /** 맛집 추천 노출 최소 리뷰 수 (신뢰도 없는 단일 리뷰 식당 제외) */
  private static readonly DISCOVER_MIN_REVIEWS = 3;
  /** 베이지안 평균 사전 표본 수 — 클수록 리뷰 적은 식당에 보수적 */
  private static readonly DISCOVER_PRIOR_WEIGHT = 3;
  /** 투표 공유 링크 유효 기간(일) — 지나면 비로그인 열람·투표 차단 */
  private static readonly POLL_SHARE_TTL_DAYS = 14;

  /**
   * 품질 필터 통과 공개 방의 리뷰 있는 식당(허브 집계용).
   * 카테고리/지역 허브 페이지·facet 목록의 공통 소스.
   */
  private async getPublicQualityRestaurants() {
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    const rooms = await this.prisma.read.room.findMany({
      where: { isPublic: true, updatedAt: { gte: ninetyDaysAgo } },
      select: {
        id: true,
        _count: { select: { restaurants: true } },
        restaurants: {
          select: {
            id: true,
            name: true,
            address: true,
            category: true,
            city: true,
            neighborhood: true,
            images: { select: { url: true }, orderBy: { sortOrder: 'asc' }, take: 1 },
            visits: { select: { reviews: { select: { rating: true } } } },
          },
        },
      },
    });

    const out: {
      roomId: string;
      id: string;
      name: string;
      address: string;
      category: string;
      city: string;
      neighborhood: string;
      reviewCount: number;
      avgRating: number | null;
      image: string | null;
    }[] = [];

    for (const room of rooms) {
      const roomReviewCount = room.restaurants.reduce(
        (s, r) => s + r.visits.reduce((a, v) => a + v.reviews.length, 0),
        0,
      );
      if (room._count.restaurants < 3 || roomReviewCount < 3) continue;

      for (const r of room.restaurants) {
        const ratings = r.visits.flatMap((v) => v.reviews.map((rv) => rv.rating));
        if (ratings.length < 1) continue;
        out.push({
          roomId: room.id,
          id: r.id,
          name: r.name,
          address: r.address,
          category: r.category,
          city: r.city,
          neighborhood: r.neighborhood,
          reviewCount: ratings.length,
          avgRating: Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10,
          image: r.images[0] ? toImageUrl(r.images[0].url) : null,
        });
      }
    }
    return out;
  }

  /** 카테고리/지역 허브 — 해당 facet의 식당 목록 (평점순) */
  async findPublicRestaurantsByFacet(type: 'category' | 'region', value: string) {
    const all = await this.getPublicQualityRestaurants();
    const matched = all.filter((r) => (type === 'category' ? r.category === value : r.city === value));
    return matched.sort(
      (a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0) || b.reviewCount - a.reviewCount,
    );
  }

  /**
   * 허브 facet 목록 (sitemap·색인용). thin content 방지로 식당 HUB_MIN 이상만.
   */
  async findPublicFacets(): Promise<{ type: 'category' | 'region'; value: string; count: number }[]> {
    const all = await this.getPublicQualityRestaurants();
    const catMap = new Map<string, number>();
    const regionMap = new Map<string, number>();
    for (const r of all) {
      if (r.category) catMap.set(r.category, (catMap.get(r.category) ?? 0) + 1);
      if (r.city) regionMap.set(r.city, (regionMap.get(r.city) ?? 0) + 1);
    }
    const min = RoomsService.HUB_MIN_RESTAURANTS;
    const facets: { type: 'category' | 'region'; value: string; count: number }[] = [];
    for (const [value, count] of catMap) if (count >= min) facets.push({ type: 'category', value, count });
    for (const [value, count] of regionMap) if (count >= min) facets.push({ type: 'region', value, count });
    return facets;
  }

  /** 공개 방 상세 (비로그인 가능, 멤버 정보 미포함) */
  async findPublicRoomDetail(roomId: string) {
    const room = await this.prisma.read.room.findFirst({
      where: { id: roomId, isPublic: true },
      select: {
        id: true,
        name: true,
        restaurants: {
          select: {
            id: true,
            name: true,
            address: true,
            province: true,
            city: true,
            neighborhood: true,
            category: true,
            images: { select: { url: true }, orderBy: { sortOrder: 'asc' } },
            latitude: true,
            longitude: true,
            visits: {
              select: {
                reviews: {
                  select: {
                    id: true,
                    rating: true,
                    content: true,
                    favoriteMenu: true,
                    createdAt: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!room) throw new NotFoundException('공개 방을 찾을 수 없습니다');

    // 방 전역 인기 메뉴 집계용 (AEO 자연어 요약에 사용)
    const allFavoriteMenus: string[] = [];

    const restaurants = room.restaurants.map(({ visits, images, ...r }) => {
      const reviews = visits.flatMap((v) => v.reviews);
      const ratings = reviews.map((rv) => rv.rating);
      const avgRating = ratings.length > 0
        ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
        : null;
      for (const rv of reviews) {
        if (rv.favoriteMenu) allFavoriteMenus.push(rv.favoriteMenu.trim());
      }
      // 구조화 데이터(Review 마크업)용: 본문 있는 리뷰 평점순 상위 2개
      const topReviews = reviews
        .filter((rv) => rv.content && rv.content.trim().length > 0)
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 2)
        .map((rv) => ({
          rating: rv.rating,
          content: rv.content,
          createdAt: rv.createdAt.toISOString(),
        }));
      return {
        ...r,
        images: images.map((img) => toImageUrl(img.url)),
        reviewCount: ratings.length,
        avgRating,
        topReviews,
      };
    });

    // 방 요약 통계 (공유 카드용)
    const totalReviews = restaurants.reduce((s, r) => s + r.reviewCount, 0);
    const ratedRestaurants = restaurants.filter((r) => r.avgRating !== null);
    const avgRating = ratedRestaurants.length > 0
      ? Math.round(
          (ratedRestaurants.reduce((s, r) => s + (r.avgRating ?? 0), 0) / ratedRestaurants.length) * 10,
        ) / 10
      : null;

    // 대표 카테고리·지역 (빈도 상위 3)
    const pickTop = (values: string[], n: number) => {
      const counts = new Map<string, number>();
      for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
    };
    const topCategories = pickTop(restaurants.map((r) => r.category), 3);
    const topRegions = pickTop(
      restaurants.map((r) => [r.city, r.neighborhood].filter(Boolean).join(' ').trim()),
      3,
    );
    const topMenus = pickTop(allFavoriteMenus, 3);

    // AEO(답변 엔진 최적화)용 자연어 요약 — AI 검색이 그대로 발췌·인용하기 쉬운 문단.
    // 규칙 기반 생성(LLM 불필요). 데이터 없는 항목은 문장에서 자연스럽게 생략.
    const summaryText = this.buildPublicRoomSummaryText({
      name: room.name,
      restaurantCount: restaurants.length,
      totalReviews,
      avgRating,
      topCategories,
      topRegions,
      topMenus,
    });

    return {
      ...room,
      restaurants,
      summary: {
        restaurantCount: restaurants.length,
        totalReviews,
        avgRating,
        topCategories,
        topRegions,
        topMenus,
        summaryText,
      },
    };
  }

  /** 공개 방 자연어 요약 문장 생성 (AEO) — 규칙 기반, 빈 데이터는 생략 */
  private buildPublicRoomSummaryText(s: {
    name: string;
    restaurantCount: number;
    totalReviews: number;
    avgRating: number | null;
    topCategories: string[];
    topRegions: string[];
    topMenus: string[];
  }): string {
    const parts: string[] = [];
    const region = s.topRegions[0];
    const cats = s.topCategories.slice(0, 3).join('·');
    const lead =
      region && cats
        ? `'${s.name}'은(는) ${region} 등지의 ${cats} 맛집 ${s.restaurantCount}곳을 모은 리스트입니다.`
        : cats
          ? `'${s.name}'은(는) ${cats} 맛집 ${s.restaurantCount}곳을 모은 리스트입니다.`
          : `'${s.name}'은(는) 맛집 ${s.restaurantCount}곳을 모은 리스트입니다.`;
    parts.push(lead);

    if (s.totalReviews > 0) {
      const ratingStr = s.avgRating != null ? `, 평균 평점은 ★${s.avgRating.toFixed(1)}점` : '';
      parts.push(`실제 방문자가 직접 남긴 리뷰는 ${s.totalReviews}개${ratingStr}입니다.`);
    }
    if (s.topMenus.length > 0) {
      parts.push(`인기 메뉴로는 ${s.topMenus.join(', ')} 등이 꼽힙니다.`);
    }
    return parts.join(' ');
  }

  /** 공개 방 식당 상세 (비로그인 가능, 유저 정보 미포함) */
  async findPublicRoomRestaurantDetail(roomId: string, restaurantId: string) {
    const room = await this.prisma.read.room.findFirst({
      where: { id: roomId, isPublic: true },
      select: { id: true },
    });
    if (!room) throw new NotFoundException('공개 방을 찾을 수 없습니다');

    const restaurant = await this.prisma.read.roomRestaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        address: true,
        province: true,
        city: true,
        neighborhood: true,
        category: true,
        images: { select: { url: true }, orderBy: { sortOrder: 'asc' } },
        latitude: true,
        longitude: true,
        roomId: true,
        visits: {
          select: {
            id: true,
            visitedAt: true,
            memo: true,
            reviews: {
              select: {
                id: true, rating: true, content: true, wouldRevisit: true,
                tasteRating: true, valueRating: true, serviceRating: true,
                cleanlinessRating: true, accessibilityRating: true,
                favoriteMenu: true, tryNextMenu: true, createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
            },
          },
          orderBy: { visitedAt: 'desc' },
        },
      },
    });

    if (!restaurant || restaurant.roomId !== room.id) {
      throw new NotFoundException('식당을 찾을 수 없습니다');
    }

    const allReviews = restaurant.visits.flatMap((v) => v.reviews);
    return {
      id: restaurant.id,
      name: restaurant.name,
      address: restaurant.address,
      province: restaurant.province,
      city: restaurant.city,
      neighborhood: restaurant.neighborhood,
      category: restaurant.category,
      images: restaurant.images.map((img) => toImageUrl(img.url)),
      latitude: restaurant.latitude,
      longitude: restaurant.longitude,
      reviewCount: allReviews.length,
      visits: restaurant.visits,
    };
  }

  /** 공개 방 ID 목록 (sitemap용, 품질 필터 적용) */
  async findPublicRoomIds(): Promise<string[]> {
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    const rooms = await this.prisma.read.room.findMany({
      where: {
        isPublic: true,
        updatedAt: { gte: ninetyDaysAgo },
      },
      select: {
        id: true,
        _count: { select: { restaurants: true } },
        restaurants: {
          select: {
            visits: {
              select: {
                _count: { select: { reviews: true } },
              },
            },
          },
        },
      },
    });

    return rooms
      .filter((room) => {
        const restaurantCount = room._count.restaurants;
        const reviewCount = room.restaurants.reduce(
          (sum, r) => sum + r.visits.reduce((vSum, v) => vSum + v._count.reviews, 0),
          0,
        );
        return restaurantCount >= 3 && reviewCount >= 3;
      })
      .map((room) => room.id);
  }

  /**
   * 공개 방 식당 sitemap 항목 (roomId + restaurantId).
   * 방 품질 필터(식당 3+·리뷰 3+·90일 내) 통과 + 리뷰 1개 이상인 식당만.
   * 식당 단위 색인용(long-tail SEO).
   */
  async findPublicRoomRestaurantSitemapEntries(): Promise<
    { roomId: string; restaurantId: string }[]
  > {
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    const rooms = await this.prisma.read.room.findMany({
      where: {
        isPublic: true,
        updatedAt: { gte: ninetyDaysAgo },
      },
      select: {
        id: true,
        _count: { select: { restaurants: true } },
        restaurants: {
          select: {
            id: true,
            visits: {
              select: {
                _count: { select: { reviews: true } },
              },
            },
          },
        },
      },
    });

    const entries: { roomId: string; restaurantId: string }[] = [];
    for (const room of rooms) {
      const roomReviewCount = room.restaurants.reduce(
        (sum, r) => sum + r.visits.reduce((vSum, v) => vSum + v._count.reviews, 0),
        0,
      );
      if (room._count.restaurants < 3 || roomReviewCount < 3) continue;

      for (const r of room.restaurants) {
        const rReviewCount = r.visits.reduce((s, v) => s + v._count.reviews, 0);
        if (rReviewCount >= 1) entries.push({ roomId: room.id, restaurantId: r.id });
      }
    }
    return entries;
  }
}
