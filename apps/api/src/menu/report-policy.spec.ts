import { limitFor, reportsTooMuch } from './report-policy';

it('신고한 사람 수에 따라 단계를 나눠 막는다', () => {
  expect([0, 2, 3, 4, 5, 9].map(limitFor)).toEqual(['none', 'none', 'answer', 'answer', 'all', 'all']);
});

describe('reportsTooMuch', () => {
  it('받은 답의 절반 넘게, 5번 이상 신고하면 알린다', () => {
    expect(reportsTooMuch({ sent: 5, received: 10 }, 0)).toBe(true);
    expect(reportsTooMuch({ sent: 5, received: 11 }, 0)).toBe(false);
    expect(reportsTooMuch({ sent: 4, received: 4 }, 0)).toBe(false);
  });
  it('문제 없던 신고가 3번 쌓여도 알린다', () => {
    expect(reportsTooMuch({ sent: 1, received: 20 }, 3)).toBe(true);
  });
});
