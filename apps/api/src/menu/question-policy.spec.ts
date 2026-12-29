import { MAX_ANSWERS, OPEN_TIME, WAIT_TIME, isOpen } from './question-policy';

const now = Date.now();
const question = (answerCount: number, age: number) => ({ answerCount, createdAt: new Date(now - age), closedAt: null });

it('선착순으로 다 차면 바로 마감한다', () => {
  expect(isOpen(question(MAX_ANSWERS - 1, 0), now)).toBe(true);
  expect(isOpen(question(MAX_ANSWERS, 0), now)).toBe(false);
});

it('먹을 메뉴를 고르면 마감한다', () => {
  expect(isOpen({ ...question(1, 0), closedAt: new Date(now) }, now)).toBe(false);
});

it('답이 있으면 시간이 지났을 때 마감한다', () => {
  expect(isOpen(question(1, OPEN_TIME - 1), now)).toBe(true);
  expect(isOpen(question(1, OPEN_TIME), now)).toBe(false);
});

it('답이 하나도 없으면 더 오래 기다린다', () => {
  expect(isOpen(question(0, OPEN_TIME), now)).toBe(true);
  expect(isOpen(question(0, WAIT_TIME), now)).toBe(false);
});
