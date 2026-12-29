/** 사이트맵에 넣을 끼니별 검색 페이지. meals.ts의 slug와 같아야 한다 */
export const MENU_PATHS = ['breakfast', 'lunch', 'dinner', 'snack', 'late-night'].map((slug) => `/menu/${slug}`);
