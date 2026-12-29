import { Injectable, Logger } from '@nestjs/common';
import type { MenuLimit } from '@repo/types';
import { FcmService } from '../fcm/fcm.service';
import { InquiriesService } from '../inquiries/inquiries.service';
import { PrismaService } from '../prisma/prisma.service';
import { limitFor } from './report-policy';

const LIMIT_TEXT: Record<MenuLimit, string> = { none: '제한 없음', answer: '답할 수 없음', all: '묻기와 답하기 모두 막힘' };

/** 신고가 쌓인 사람의 이용을 제한하고 운영자에게 알린다 */
@Injectable()
export class MenuLimitsService {
  private readonly logger = new Logger(MenuLimitsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fcm: FcmService,
    private readonly inquiries: InquiriesService,
  ) {}

  /** 문제 없다고 확인한 신고와 반영하지 않기로 한 사람의 신고는 빼고, 신고한 사람 수를 센다 */
  async countReporters(answererId: string, db: Pick<PrismaService['write'], 'menuReport'> = this.prisma.write): Promise<number> {
    const reporters = await db.menuReport.findMany({
      where: {
        answer: { answererId },
        reporterId: { not: answererId },
        OR: [{ status: 'kept' }, { status: 'open', reporter: { reportMuted: false } }],
      },
      distinct: ['reporterId'],
      select: { reporterId: true },
    });
    return reporters.length;
  }

  async update(answererId: string): Promise<void> {
    const changed = await this.prisma.write.$transaction(async (tx) => {
      // 신고가 동시에 들어와도 나중에 센 수로 정해지게, 이 사람의 제한은 차례로 계산한다
      await tx.$queryRaw`SELECT id FROM MenuUser WHERE id = ${answererId} FOR UPDATE`;
      const reporters = await this.countReporters(answererId, tx);
      const limit = limitFor(reporters);
      const { count } = await tx.menuUser.updateMany({
        where: { id: answererId, limitLocked: false, limit: { not: limit } },
        data: { limit },
      });
      return count > 0 ? { reporters, limit } : null;
    }, { isolationLevel: 'ReadCommitted' });
    if (changed && changed.limit !== 'none') {
      this.alertAdmins('저메추 이용을 제한했어요', `${changed.reporters}명이 신고한 사람: ${LIMIT_TEXT[changed.limit]}`);
    }
  }

  /** 이 사람이 신고했던 사람들의 제한을 다시 계산한다 */
  async updateReportedBy(reporterId: string): Promise<void> {
    const answers = await this.prisma.write.menuAnswer.findMany({
      where: { report: { reporterId } }, distinct: ['answererId'], select: { answererId: true },
    });
    for (const { answererId } of answers) await this.update(answererId);
  }

  alertAdmins(title: string, body: string): void {
    const send = async () => {
      const admins = await this.prisma.read.user.findMany({ where: { role: 'admin' }, select: { id: true } });
      await Promise.all([
        this.fcm.sendToUsers(admins.map((a) => a.id), title, body, { link: '/admin?tab=menu' }),
        this.inquiries.mailAdmin(title, `${body}\n\n관리자 페이지의 "저메추 신고"에서 확인할 수 있어요.`),
      ]);
    };
    send().catch((err: unknown) => this.logger.error('운영자 알림 발송 실패', err));
  }
}
