import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { isInviteRequired, SOLO_RESTAURANT_LIMIT } from '../invite-gate';

/**
 * 혼자인 새 방이 식당 SOLO_RESTAURANT_LIMIT곳을 채운 뒤 "새 식당 추가"를 막는다 (소프트 게이트).
 * 이미 있는 식당에 방문·리뷰를 남기는 것은 막지 않는다 — 기록 경험은 충분히 해보게 한다.
 * 새 식당을 만드는 라우트에만 붙인다: @UseGuards(RoomMemberGuard, RoomUnlockedGuard)
 */
@Injectable()
export class RoomUnlockedGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const roomId = request.params.id as string | undefined;
    if (!roomId) throw new ForbiddenException('방 ID가 필요합니다');

    // 기록 위저드(POST :id/records)가 기존 식당에 기록하는 경우는 식당이 늘지 않으므로 통과
    const body = request.body as
      | { restaurantId?: string; restaurant?: object; isWishlist?: boolean; requestId?: unknown }
      | undefined;
    // 다른 추가 경로에 같은 필드를 끼워 넣어 한도를 넘지 못하게 경로까지 확인한다
    const isRecord = request.path.endsWith('/records');
    if (isRecord && body?.restaurantId && !body.restaurant) return true;
    // 위시리스트 추가는 한도에 세지 않는다. 기록 위저드는 언제나 가본 식당을 만들므로 제외
    if (body?.isWishlist === true && !body.restaurant) return true;

    // 멤버 수는 방금 친구가 입장한 직후에도 정확해야 하므로 writer에서 읽는다
    const room = await this.prisma.write.room.findUnique({
      where: { id: roomId },
      select: {
        createdAt: true,
        _count: { select: { members: true, restaurants: { where: { isWishlist: false } } } },
      },
    });
    if (!room) throw new NotFoundException('방을 찾을 수 없습니다');

    if (isInviteRequired(room.createdAt, room._count.members, room._count.restaurants)) {
      // 응답을 못 받아 다시 보낸 요청이면 이미 저장된 기록이 있다. 새로 만들지 않으므로 통과 (서비스가 그 기록을 돌려준다)
      if (isRecord && typeof body?.requestId === 'string') {
        const saved = await this.prisma.write.roomVisit.findFirst({
          where: { id: body.requestId, restaurant: { roomId } },
          select: { id: true },
        });
        if (saved) return true;
      }
      throw new ForbiddenException({
        message: `혼자서는 식당 ${SOLO_RESTAURANT_LIMIT}곳까지 기록할 수 있어요. 같이 먹을 사람을 초대하면 계속 기록할 수 있어요`,
        code: 'INVITE_REQUIRED',
      });
    }
    return true;
  }
}
