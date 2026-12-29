/**
 * 질문이 언제 마감되는지.
 *
 * 먹을 메뉴를 고르거나, 선착순 MAX_ANSWERS명이 답하거나, OPEN_TIME이 지나면 마감한다.
 * 쓰는 사람이 적을 때도 "언젠가 누군가 답해준다"는 약속을 지키려고, 답이 하나도 없으면 WAIT_TIME까지 첫 답을 기다린다.
 */
import type { Prisma } from '@prisma/client';

const HOUR = 60 * 60 * 1000;
export const MAX_ANSWERS = 3;
export const OPEN_TIME = 24 * HOUR;
export const WAIT_TIME = 7 * 24 * HOUR;

export function isOpen(q: { answerCount: number; createdAt: Date; closedAt: Date | null }, now = Date.now()): boolean {
  if (q.closedAt || q.answerCount >= MAX_ANSWERS) return false;
  return now - q.createdAt.getTime() < (q.answerCount === 0 ? WAIT_TIME : OPEN_TIME);
}

/** isOpen과 같은 조건 */
export function openWhere(now = Date.now()): Prisma.MenuQuestionWhereInput {
  return {
    closedAt: null,
    OR: [
      { answerCount: 0, createdAt: { gt: new Date(now - WAIT_TIME) } },
      { answerCount: { lt: MAX_ANSWERS }, createdAt: { gt: new Date(now - OPEN_TIME) } },
    ],
  };
}
