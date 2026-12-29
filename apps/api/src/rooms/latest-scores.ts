interface VisitWithReviews {
  id: string;
  visitedAt: Date;
  createdAt: Date;
  reviews: { userId: string; rating: number }[];
}

const newestFirst = (a: VisitWithReviews, b: VisitWithReviews) =>
  b.visitedAt.getTime() - a.visitedAt.getTime() || b.createdAt.getTime() - a.createdAt.getTime();

/** 남이 점수를 남겼지만 내 점수가 아직 없으면 가린다. 보고 따라 매기면 비교하는 재미가 없다 */
export function hidesScores(reviews: { userId: string }[], userId: string): boolean {
  return reviews.length > 0 && !reviews.some((r) => r.userId === userId);
}

/** 식당 하나에 멤버마다 가장 최근 방문에서 준 점수와, 점수를 남길 최근 방문. 가릴 때는 누가 남겼는지만 알려준다 */
export function latestScores(visits: VisitWithReviews[], visible: boolean) {
  const sorted = [...visits].sort(newestFirst);
  const byUser = new Map<string, number>();
  for (const visit of sorted) {
    for (const { userId, rating } of visit.reviews) {
      if (!byUser.has(userId)) byUser.set(userId, rating);
    }
  }
  return {
    scores: [...byUser].map(([userId, rating]) => ({ userId, rating: visible ? rating : null })),
    latestVisitId: sorted[0]?.id ?? null,
  };
}
