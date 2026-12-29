import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { MenuAnswer, MenuQuestion, MenuUser } from '@prisma/client';
import type { Meal, MenuLimit, MenuQuestionDetail, MenuQuestionToAnswer, MenuRankingItem, MyMenu, MyMenuQuestion } from '@repo/types';
import { FcmService } from '../fcm/fcm.service';
import { PrismaService } from '../prisma/prisma.service';
import { menuKey, rejectComment, rejectMenu, tidy } from './menu-text';
import { isOpen, openWhere } from './question-policy';
import { MenuViewerService } from './menu-viewer';
import type { MenuCaller } from './menu-viewer';

export const MEAL_NAMES: Record<Meal, string> = {
  breakfast: '아메추', lunch: '점메추', dinner: '저메추', snack: '간메추', night: '야메추',
};

const DAY = 24 * 60 * 60 * 1000;
const QUESTIONS_PER_DAY = 20;
const ANSWERS_PER_DAY = 50;
const LIST_SIZE = 20;
const RANKING_SIZE = 10;
/** 한 사람만 적은 메뉴는 순위에 싣지 않는다. 장난으로 적은 말이 공개 페이지에 나오지 않게 한다 */
const RANKING_MIN_PEOPLE = 2;
const RANKING_CACHE = 5 * 60 * 1000;

type QuestionWithAnswers = MenuQuestion & { answers: MenuAnswer[] };

@Injectable()
export class MenuService {
  private readonly logger = new Logger(MenuService.name);
  private readonly rankings = new Map<Meal, { at: number; items: MenuRankingItem[] }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly viewer: MenuViewerService,
    private readonly fcm: FcmService,
  ) {}

  async getMine(caller: MenuCaller): Promise<MyMenu> {
    const me = await this.viewer.find(caller);
    const [questions, answers, waiting] = await Promise.all([
      me ? this.prisma.write.menuQuestion.findMany({
        where: { askerId: me.id },
        include: { answers: { where: { hidden: false } } },
        orderBy: { createdAt: 'desc' },
        take: LIST_SIZE,
      }) : [],
      me ? this.prisma.write.menuAnswer.findMany({
        where: { answererId: me.id, hidden: false },
        include: { question: { select: { meal: true } } },
        orderBy: { createdAt: 'desc' },
        take: LIST_SIZE,
      }) : [],
      !me || me.limit === 'none' ? this.oldestWaiting(me?.id, []) : null,
    ]);
    return {
      limit: (me?.limit ?? 'none') as MenuLimit,
      questions: questions.map((q) => this.toMyQuestion(q)),
      answers: answers.map((a) => ({
        id: a.id, meal: a.question.meal as Meal, menu: a.menu, picked: !!a.pickedAt, createdAt: a.createdAt.toISOString(),
      })),
      waiting: waiting && { meal: waiting.meal, createdAt: waiting.createdAt },
    };
  }

  async ask(caller: MenuCaller, meal: Meal): Promise<MyMenuQuestion> {
    const me = await this.viewer.findOrCreate(caller);
    if (me.limit === 'all') throw new ForbiddenException('신고가 여러 번 들어와서 지금은 추천을 받을 수 없어요.');
    const question = await this.prisma.write.$transaction(async (tx) => {
      // 단추를 여러 번 눌러 요청이 겹쳐도 질문이 하나만 생기게, 이 사람의 요청을 차례로 처리한다
      await tx.$queryRaw`SELECT id FROM MenuUser WHERE id = ${me.id} FOR UPDATE`;
      const open = await tx.menuQuestion.findFirst({
        where: { askerId: me.id, meal, ...openWhere() },
        include: { answers: { where: { hidden: false } } },
      });
      if (open) return open;
      const today = await tx.menuQuestion.count({ where: { askerId: me.id, createdAt: { gt: new Date(Date.now() - DAY) } } });
      if (today >= QUESTIONS_PER_DAY) throw new HttpException('오늘은 많이 물어봤어요. 내일 다시 물어봐 주세요.', 429);
      return tx.menuQuestion.create({ data: { askerId: me.id, meal }, include: { answers: true } });
    }, { isolationLevel: 'ReadCommitted' });
    return this.toMyQuestion(question);
  }

  /** 골라줄 질문을 하나 준다. 없으면 null. 같은 질문을 여러 사람이 함께 볼 수 있다 */
  async next(caller: MenuCaller, skipped: string[]): Promise<MenuQuestionToAnswer | null> {
    const me = await this.viewer.find(caller);
    if (me) this.assertCanAnswer(me);
    return this.oldestWaiting(me?.id, skipped);
  }

  async answer(caller: MenuCaller, questionId: string, input: { menu: string; comment?: string }): Promise<{ id: string; menu: string }> {
    const me = await this.viewer.findOrCreate(caller);
    this.assertCanAnswer(me);
    const [menu, comment] = [tidy(input.menu), tidy(input.comment)];
    const problem = rejectMenu(menu) ?? (comment ? rejectComment(comment) : null);
    if (problem) throw new BadRequestException(problem);

    const { answer, asker, meal } = await this.prisma.write.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM MenuUser WHERE id = ${me.id} FOR UPDATE`;
      const today = await tx.menuAnswer.count({ where: { answererId: me.id, createdAt: { gt: new Date(Date.now() - DAY) } } });
      if (today >= ANSWERS_PER_DAY) throw new HttpException('오늘은 정말 많이 골라줬어요. 내일 다시 골라주세요.', 429);
      // 마지막 한 자리에 여럿이 동시에 답해도 정해진 수를 넘지 않게, 이 질문의 답을 차례로 받는다
      await tx.$queryRaw`SELECT id FROM MenuQuestion WHERE id = ${questionId} FOR UPDATE`;
      const question = await tx.menuQuestion.findUnique({
        where: { id: questionId },
        include: { asker: true, answers: { where: { answererId: me.id }, select: { id: true } } },
      });
      if (!question) throw new NotFoundException('질문을 찾을 수 없어요.');
      if (question.askerId === me.id) throw new ForbiddenException('내가 물어본 것에는 답할 수 없어요.');
      if (question.answers.length > 0) throw new ConflictException('이미 골라준 질문이에요. 다른 사람을 골라주세요.');
      if (!isOpen(question)) throw new ConflictException('그 사이 마감됐어요. 다른 사람을 골라주세요.');
      await tx.menuQuestion.update({ where: { id: questionId }, data: { answerCount: { increment: 1 } } });
      return {
        answer: await tx.menuAnswer.create({
          data: { questionId, answererId: me.id, menu, menuKey: menuKey(menu), comment: comment || null },
        }),
        asker: question.asker,
        meal: question.meal as Meal,
      };
    }, { isolationLevel: 'ReadCommitted' });
    this.push(asker, `${MEAL_NAMES[meal]}에 답이 왔어요`, '누군가 메뉴를 골라줬어요. 열어보세요.');
    return { id: answer.id, menu: answer.menu };
  }

  /** 받은 답을 열어본다 */
  async open(caller: MenuCaller, questionId: string): Promise<MenuQuestionDetail> {
    const me = await this.viewer.find(caller);
    const question = me && await this.prisma.write.menuQuestion.findFirst({
      where: { id: questionId, askerId: me.id },
      include: { answers: { where: { hidden: false }, orderBy: { createdAt: 'asc' } } },
    });
    if (!question) throw new NotFoundException('질문을 찾을 수 없어요.');
    await this.prisma.write.menuAnswer.updateMany({
      where: { id: { in: question.answers.map((a) => a.id) }, openedAt: null },
      data: { openedAt: new Date() },
    });
    return {
      ...this.toMyQuestion(question),
      newCount: 0,
      answers: question.answers.map((a) => ({ id: a.id, menu: a.menu, comment: a.comment, picked: !!a.pickedAt })),
    };
  }

  /** "이걸로 먹을래요". 질문마다 하나만 고를 수 있고, 골라준 사람에게 알려준다 */
  async pick(caller: MenuCaller, answerId: string): Promise<void> {
    const { answer } = await this.received(caller, answerId);
    const isNew = await this.prisma.write.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM MenuQuestion WHERE id = ${answer.questionId} FOR UPDATE`;
      const picked = await tx.menuAnswer.findFirst({ where: { questionId: answer.questionId, hidden: false, pickedAt: { not: null } } });
      if (picked && picked.id !== answerId) throw new ConflictException(`이미 ${picked.menu} 먹기로 했어요.`);
      if (picked) return false;
      await tx.menuAnswer.update({ where: { id: answerId }, data: { pickedAt: new Date() } });
      await tx.menuQuestion.update({ where: { id: answer.questionId }, data: { closedAt: new Date() } });
      return true;
    }, { isolationLevel: 'ReadCommitted' });
    if (!isNew) return;
    const answerer = await this.prisma.read.menuUser.findUnique({ where: { id: answer.answererId } });
    if (answerer) this.push(answerer, '누군가 내 추천대로 먹는대요', `골라준 메뉴: ${answer.menu}`);
  }

  /** 끼니별로 많이 고른 메뉴. 한 사람이 여러 번 적어도 한 명으로 센다 */
  async getRanking(meal: Meal): Promise<MenuRankingItem[]> {
    const cached = this.rankings.get(meal);
    if (cached && Date.now() - cached.at < RANKING_CACHE) return cached.items;
    const rows = await this.prisma.read.menuAnswer.groupBy({
      by: ['menuKey', 'menu', 'answererId'],
      where: { hidden: false, question: { meal }, answerer: { limit: 'none' } },
      _count: { _all: true },
    });
    const byKey = new Map<string, { people: Set<string>; names: Map<string, number> }>();
    for (const row of rows) {
      const entry = byKey.get(row.menuKey) ?? { people: new Set<string>(), names: new Map<string, number>() };
      entry.people.add(row.answererId);
      entry.names.set(row.menu, (entry.names.get(row.menu) ?? 0) + 1);
      byKey.set(row.menuKey, entry);
    }
    const items = [...byKey.values()]
      .filter(({ people }) => people.size >= RANKING_MIN_PEOPLE)
      .map(({ people, names }) => ({ menu: [...names].sort((a, b) => b[1] - a[1])[0][0], count: people.size }))
      .sort((a, b) => b.count - a.count || a.menu.localeCompare(b.menu, 'ko'))
      .slice(0, RANKING_SIZE);
    this.rankings.set(meal, { at: Date.now(), items });
    return items;
  }

  /** 내가 받은 답인지 확인한다 */
  async received(caller: MenuCaller, answerId: string): Promise<{ me: MenuUser; answer: MenuAnswer }> {
    const me = await this.viewer.find(caller);
    const answer = me && await this.prisma.write.menuAnswer.findFirst({
      where: { id: answerId, hidden: false, question: { askerId: me.id } },
    });
    if (!me || !answer) throw new NotFoundException('답을 찾을 수 없어요.');
    return { me, answer };
  }

  private assertCanAnswer(me: MenuUser): void {
    if (me.limit !== 'none') throw new ForbiddenException('신고가 여러 번 들어와서 지금은 골라줄 수 없어요.');
  }

  /** 답을 적게 받은 질문부터, 그중 오래 기다린 것부터 */
  private async oldestWaiting(myId: string | undefined, skipped: string[]): Promise<MenuQuestionToAnswer | null> {
    const question = await this.prisma.write.menuQuestion.findFirst({
      where: {
        ...openWhere(),
        asker: { limit: { not: 'all' } },
        ...(skipped.length > 0 && { id: { notIn: skipped } }),
        // 내가 물은 것과 이미 답한 것은 빼고 준다
        ...(myId && { askerId: { not: myId }, answers: { none: { answererId: myId } } }),
      },
      orderBy: [{ answerCount: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, meal: true, createdAt: true },
    });
    return question && { id: question.id, meal: question.meal as Meal, createdAt: question.createdAt.toISOString() };
  }

  private toMyQuestion(q: QuestionWithAnswers): MyMenuQuestion {
    return {
      id: q.id,
      meal: q.meal as Meal,
      createdAt: q.createdAt.toISOString(),
      isOpen: isOpen(q),
      answerCount: q.answers.length,
      newCount: q.answers.filter((a) => !a.openedAt).length,
      pickedMenu: q.answers.find((a) => a.pickedAt)?.menu ?? null,
    };
  }

  /** 로그인한 사람에게만 보낼 수 있다. 실패해도 저장한 답은 그대로다 */
  private push(to: MenuUser, title: string, body: string): void {
    if (!to.userId) return;
    this.fcm.sendToUsers([to.userId], title, body, { link: '/menu' })
      .catch((err: unknown) => this.logger.error('저메추 알림 발송 실패', err));
  }
}
