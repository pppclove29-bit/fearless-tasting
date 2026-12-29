import { hidesScores, latestScores } from './latest-scores';

const day = (d: string) => new Date(`2026-12-${d}T00:00:00Z`);
const visit = (id: string, visited: string, created: string, reviews: [string, number][]) => ({
  id,
  visitedAt: day(visited),
  createdAt: day(created),
  reviews: reviews.map(([userId, rating]) => ({ userId, rating })),
});

describe('latestScores', () => {
  it('입력 순서와 상관없이 가장 최근에 먹은 날의 점수를 쓴다', () => {
    const result = latestScores([
      visit('old', '01', '20', [['a', 2], ['b', 3]]),
      visit('new', '10', '11', [['a', 5]]),
    ], true);
    expect(result).toEqual({
      scores: [{ userId: 'a', rating: 5 }, { userId: 'b', rating: 3 }],
      latestVisitId: 'new',
    });
  });

  it('같은 날 두 번이면 나중에 만든 방문을 쓴다', () => {
    const result = latestScores([visit('v1', '05', '05', [['a', 1]]), visit('v2', '05', '06', [['a', 4]])], true);
    expect(result).toEqual({ scores: [{ userId: 'a', rating: 4 }], latestVisitId: 'v2' });
  });

  it('방문이 없으면 비어 있다', () => {
    expect(latestScores([], true)).toEqual({ scores: [], latestVisitId: null });
  });

  it('가릴 때는 누가 남겼는지만 알려주고 점수는 뺀다', () => {
    expect(latestScores([visit('v1', '05', '05', [['a', 1]])], false).scores).toEqual([{ userId: 'a', rating: null }]);
  });
});

describe('hidesScores', () => {
  it('남의 점수만 있을 때만 가린다', () => {
    expect(hidesScores([{ userId: 'a' }], 'me')).toBe(true);
    expect(hidesScores([{ userId: 'a' }, { userId: 'me' }], 'me')).toBe(false);
    expect(hidesScores([], 'me')).toBe(false);
  });
});
