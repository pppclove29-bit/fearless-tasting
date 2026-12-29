import { Injectable, NotFoundException } from '@nestjs/common';
import type { MenuUser } from '@prisma/client';
import type { Meal, MenuLimit, MenuReportItem, MenuReportReason } from '@repo/types';
import { PrismaService } from '../prisma/prisma.service';
import { MenuLimitsService } from './menu-limits.service';
import { MenuService } from './menu.service';
import type { MenuCaller } from './menu-viewer';
import { OPEN_TIME } from './question-policy';
import { REPORT_WINDOW_DAYS, reportsTooMuch } from './report-policy';

const LIST_SIZE = 100;

@Injectable()
export class MenuReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly menu: MenuService,
    private readonly limits: MenuLimitsService,
  ) {}

  /** 받은 답을 신고한다. 답은 바로 사라지고, 마감 전이면 그만큼 답을 더 받는다 */
  async report(caller: MenuCaller, answerId: string, reason: MenuReportReason): Promise<void> {
    const { me, answer } = await this.menu.received(caller, answerId);
    await this.prisma.write.$transaction(async (tx) => {
      const hidden = await tx.menuAnswer.updateMany({ where: { id: answerId, hidden: false }, data: { hidden: true } });
      if (hidden.count === 0) return;
      await tx.menuReport.create({ data: { answerId, reporterId: me.id, reason } });
      // 시간이 지나 마감된 질문은 다시 열지 않는다
      await tx.menuQuestion.updateMany({
        where: { id: answer.questionId, createdAt: { gt: new Date(Date.now() - OPEN_TIME) } },
        data: { answerCount: { decrement: 1 } },
      });
    });
    // 신고를 많이 하는 사람인지 먼저 본다. 그런 신고로 남을 막지 않기 위해서다
    await this.checkReporter(me);
    await this.limits.update(answer.answererId);
  }

  async findAll(): Promise<MenuReportItem[]> {
    const reports = await this.prisma.write.menuReport.findMany({
      // 'open'이 이름순으로 마지막이라 거꾸로 세우면 확인하지 않은 신고가 먼저 온다
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
      take: LIST_SIZE,
      include: { reporter: true, answer: { include: { answerer: true, question: { select: { meal: true } } } } },
    });
    const [sent, reporterCounts] = await Promise.all([
      this.prisma.write.menuReport.groupBy({
        by: ['reporterId', 'status'],
        where: { reporterId: { in: [...new Set(reports.map((r) => r.reporterId))] } },
        _count: { _all: true },
      }),
      Promise.all([...new Set(reports.map((r) => r.answer.answererId))].map(async (id) => [id, await this.limits.countReporters(id)] as const)),
    ]);
    const reportedBy = new Map(reporterCounts);
    const sum = (reporterId: string, status?: string) => sent
      .filter((s) => s.reporterId === reporterId && (!status || s.status === status))
      .reduce((total, s) => total + s._count._all, 0);
    return reports.map((r) => ({
      id: r.id,
      status: r.status as MenuReportItem['status'],
      reason: r.reason as MenuReportReason,
      createdAt: r.createdAt.toISOString(),
      menu: r.answer.menu,
      comment: r.answer.comment,
      meal: r.answer.question.meal as Meal,
      answerer: {
        id: r.answer.answererId,
        limit: r.answer.answerer.limit as MenuLimit,
        limitLocked: r.answer.answerer.limitLocked,
        reportedBy: reportedBy.get(r.answer.answererId) ?? 0,
      },
      reporter: {
        id: r.reporterId, reportMuted: r.reporter.reportMuted, sent: sum(r.reporterId), dismissed: sum(r.reporterId, 'dismissed'),
      },
    }));
  }

  /** 운영자가 신고를 확인한다 */
  async review(reportId: string, status: 'kept' | 'dismissed'): Promise<void> {
    const report = await this.prisma.write.menuReport.findUnique({ where: { id: reportId }, include: { answer: true, reporter: true } });
    if (!report) throw new NotFoundException('신고를 찾을 수 없습니다');
    await this.prisma.write.menuReport.update({ where: { id: reportId }, data: { status, reviewedAt: new Date() } });
    if (status === 'dismissed') await this.checkReporter(report.reporter);
    await this.limits.update(report.answer.answererId);
  }

  async updateUser(id: string, input: { limit?: MenuLimit | 'auto'; reportMuted?: boolean }): Promise<void> {
    const user = await this.prisma.write.menuUser.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('참여자를 찾을 수 없습니다');
    const { limit, reportMuted } = input;
    await this.prisma.write.menuUser.update({
      where: { id },
      data: { reportMuted, ...(reportMuted === false && { reportsClearedAt: new Date() }), ...(limit === 'auto' ? { limitLocked: false } : limit && { limit, limitLocked: true }) },
    });
    if (limit === 'auto') await this.limits.update(id);
    if (reportMuted !== undefined && reportMuted !== user.reportMuted) await this.limits.updateReportedBy(id);
  }

  /** 신고를 지나치게 많이 하면 운영자에게 한 번 알린다 */
  private async checkReporter(reporter: MenuUser): Promise<void> {
    const cleared = reporter.reportsClearedAt ?? new Date(0);
    const since = new Date(Math.max(cleared.getTime(), Date.now() - REPORT_WINDOW_DAYS * 24 * 60 * 60 * 1000));
    const [sent, received, dismissed] = await Promise.all([
      this.prisma.write.menuReport.count({ where: { reporterId: reporter.id, createdAt: { gt: since } } }),
      this.prisma.write.menuAnswer.count({ where: { question: { askerId: reporter.id }, createdAt: { gt: since } } }),
      this.prisma.write.menuReport.count({ where: { reporterId: reporter.id, status: 'dismissed', reviewedAt: { gt: cleared } } }),
    ]);
    if (!reportsTooMuch({ sent, received }, dismissed)) return;
    const muted = await this.prisma.write.menuUser.updateMany({ where: { id: reporter.id, reportMuted: false }, data: { reportMuted: true } });
    if (muted.count === 0) return;
    await this.limits.updateReportedBy(reporter.id);
    this.limits.alertAdmins(
      '신고를 지나치게 많이 하는 사람이 있어요',
      `최근 ${REPORT_WINDOW_DAYS}일 동안 답 ${received}개를 받아 ${sent}개를 신고했어요. 문제 없던 신고는 모두 ${dismissed}개예요. 확인할 때까지 이 사람의 신고는 제한에 반영하지 않아요.`,
    );
  }
}
