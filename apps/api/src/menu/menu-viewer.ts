import { createHash } from 'crypto';
import { BadRequestException, Injectable, createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import type { MenuUser } from '@prisma/client';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { MenuLimitsService } from './menu-limits.service';

/** 요청한 사람을 알아볼 정보: 브라우저가 만든 키와, 로그인했다면 토큰 */
export interface MenuCaller {
  key?: string;
  token?: string;
}

export const Caller = createParamDecorator((_: unknown, context: ExecutionContext): MenuCaller => {
  const { headers } = context.switchToHttp().getRequest<Request>();
  return {
    key: headers['x-menu-key'] as string | undefined,
    token: headers.authorization?.startsWith('Bearer ') ? headers.authorization.slice(7) : undefined,
  };
});

@Injectable()
export class MenuViewerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly limits: MenuLimitsService,
  ) {}

  /**
   * 묻거나 답한 적이 없으면 null. 로그인 토큰이 만료됐으면 401.
   * 브라우저 키는 로그인하지 않은 기록만 가리킨다. 로그인하면 그 기록을 계정으로 옮기므로,
   * 로그아웃한 뒤 같은 브라우저를 쓰는 사람은 계정의 기록을 볼 수 없다.
   */
  async find(caller: MenuCaller): Promise<MenuUser | null> {
    const { keyHash, userId } = this.identify(caller);
    const [guest, member] = await Promise.all([
      keyHash ? this.prisma.write.menuUser.findUnique({ where: { keyHash } }) : null,
      userId ? this.prisma.write.menuUser.findUnique({ where: { userId } }) : null,
    ]);
    if (!userId || !guest) return member ?? guest;
    return member ? this.merge(guest, member) : this.create(() => this.prisma.write.menuUser.update({ where: { id: guest.id }, data: { userId, keyHash: null } }), { userId });
  }

  async findOrCreate(caller: MenuCaller): Promise<MenuUser> {
    const found = await this.find(caller);
    if (found) return found;
    const { keyHash, userId } = this.identify(caller);
    if (!userId && !keyHash) throw new BadRequestException('새로고침한 뒤 다시 해주세요.');
    const owner = userId ? { userId } : { keyHash: keyHash! };
    return this.create(() => this.prisma.write.menuUser.create({ data: owner }), owner);
  }

  /** 첫 요청이 겹치면 먼저 만들어진 것을 쓴다 */
  private async create(run: () => Promise<MenuUser>, owner: Prisma.MenuUserWhereUniqueInput): Promise<MenuUser> {
    try {
      return await run();
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') throw err;
      return this.prisma.write.menuUser.findUniqueOrThrow({ where: owner });
    }
  }

  private identify({ key, token }: MenuCaller): { keyHash?: string; userId?: string } {
    return {
      keyHash: key && /^[0-9a-f-]{36}$/.test(key) ? createHash('sha256').update(key).digest('hex') : undefined,
      userId: token ? this.authService.verifyAccessToken(token).sub : undefined,
    };
  }

  /** 로그인하지 않고 쓰던 기록을 계정에 합치고, 신고 기록이 달라졌으니 제한을 다시 계산한다 */
  private async merge(guest: MenuUser, member: MenuUser): Promise<MenuUser> {
    // 운영자가 막아 둔 것은 로그인을 바꿔도 풀리지 않는다
    const locked = guest.limitLocked && guest.limit !== 'none' ? guest : member;
    await this.prisma.write.$transaction([
      this.prisma.write.menuQuestion.updateMany({ where: { askerId: guest.id }, data: { askerId: member.id } }),
      this.prisma.write.menuAnswer.updateMany({ where: { answererId: guest.id }, data: { answererId: member.id } }),
      this.prisma.write.menuReport.updateMany({ where: { reporterId: guest.id }, data: { reporterId: member.id } }),
      this.prisma.write.menuUser.update({
        where: { id: member.id },
        data: { limit: locked.limit, limitLocked: locked.limitLocked, reportMuted: guest.reportMuted || member.reportMuted },
      }),
      this.prisma.write.menuUser.deleteMany({ where: { id: guest.id } }),
    ]);
    await this.limits.update(member.id);
    await this.limits.updateReportedBy(member.id);
    return this.prisma.write.menuUser.findUniqueOrThrow({ where: { id: member.id } });
  }
}
