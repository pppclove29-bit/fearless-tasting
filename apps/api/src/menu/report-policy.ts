/**
 * 저메추 신고 정책.
 *
 * 제한은 신고 횟수가 아니라 신고한 사람 수로 정한다. 한 사람이 여러 번 신고해서 남을 막을 수 없게 한다.
 * 답을 받은 사람만 신고할 수 있고 누가 답할지는 정할 수 없어서, 여러 명이 짜고 한 사람을 막기도 어렵다.
 */
import type { MenuLimit } from '@repo/types';

/** 이 사람 수가 신고하면 더는 답할 수 없다 */
export const ANSWER_LIMIT_REPORTERS = 3;
/** 이 사람 수가 신고하면 물어보지도 못한다 */
export const ALL_LIMIT_REPORTERS = 5;

export function limitFor(reporters: number): MenuLimit {
  if (reporters >= ALL_LIMIT_REPORTERS) return 'all';
  return reporters >= ANSWER_LIMIT_REPORTERS ? 'answer' : 'none';
}

/** 신고를 많이 하는 사람을 볼 때 세는 기간 */
export const REPORT_WINDOW_DAYS = 7;
const MANY_REPORTS = 5;
const MANY_DISMISSED = 3;

/**
 * 신고를 지나치게 많이 하는지. 이상한 답을 정말 많이 받았을 수도 있어 자동으로 벌하지 않는다.
 * 운영자에게 알리고, 확인할 때까지 이 사람의 신고만 제한 계산에서 뺀다.
 */
export function reportsTooMuch(recent: { sent: number; received: number }, dismissed: number): boolean {
  return dismissed >= MANY_DISMISSED || (recent.sent >= MANY_REPORTS && recent.sent * 2 >= recent.received);
}
