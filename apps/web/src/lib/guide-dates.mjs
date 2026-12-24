/**
 * 가이드 글의 발행일·수정일. 화면 표시, Article 구조화 데이터, 사이트맵 lastmod 가 함께 쓴다.
 * 본문 내용을 실제로 바꿨을 때만 modified 를 올린다 (스타일·빌드 변경은 아님).
 * @type {Record<string, { published: string; modified: string }>}
 */
export const GUIDE_DATES = {
  '/guide/company-lunch-vote': { published: '2026-04-21', modified: '2026-11-09' },
  '/guide/couple-app-comparison': { published: '2026-04-21', modified: '2026-11-09' },
  '/guide/couple-restaurant-list': { published: '2026-04-21', modified: '2026-12-24' },
  '/guide/friends-restaurant-share': { published: '2026-07-10', modified: '2026-11-09' },
  '/guide/how-to-record': { published: '2026-04-21', modified: '2026-12-24' },
  '/guide/kakaomap-restaurant-list': { published: '2026-07-10', modified: '2026-12-24' },
  '/guide/restaurant-map-share': { published: '2026-07-10', modified: '2026-12-24' },
};
