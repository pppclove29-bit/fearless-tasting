/** 식당 추가 화면을 그리는 조각: 가게 찾기, 점수, 직접 적기 */
import type { RoomDetailResponse, RoomRestaurantInfo } from '@repo/types';
import type { RecordRestaurantInput } from './api';
import { foodIcon } from './food-icons';
import { GUIDES, WAIT_TIMES, chips } from './restaurant-forms';
import { DETAIL_ITEMS, REVISIT_LABELS } from './restaurant-view';
import { RV_ICON, esc } from './room-view';
import { starInputHtml } from './star-input';

export interface FindState {
  room: RoomDetailResponse;
  myId: string;
  /** 가고 싶은 곳에 담으러 왔는지 */
  wish: boolean;
  query: string;
  status: 'idle' | 'loading' | 'done' | 'failed';
  owned: RoomRestaurantInfo[];
  found: RecordRestaurantInput[];
  hasMore: boolean;
  /** 검색 결과 일부를 못 받았는지 */
  partial: boolean;
  /** 방금 담은 곳 (found의 자리) */
  added: Set<RecordRestaurantInput>;
}

const rowHtml = (attrs: string, category: string, name: string, sub: string, side = '') => `
  <button type="button" class="rv-row" ${attrs}>
    <span class="rv-tile">${foodIcon(category)}</span>
    <span class="rv-text"><b>${esc(name)}</b>${sub}</span>${side}
  </button>`;
const text = (parts: (string | null | undefined | false)[]) => `<span>${esc(parts.filter(Boolean).join(' · '))}</span>`;

export const myRating = (r: RoomRestaurantInfo, myId: string) => r.scores?.find((s) => s.userId === myId)?.rating ?? null;

function ownedRow({ myId }: FindState, r: RoomRestaurantInfo): string {
  const place = r.neighborhood || r.city;
  const mine = myRating(r, myId);
  const by = r.addedBy ? (r.addedBy.id === myId ? '내가 담았어요' : `${r.addedBy.nickname}님이 담았어요`) : r.category;
  const note = r.isWishlist ? by : mine !== null ? `${mine}점 줬어요` : '아직 내 점수가 없어요';
  return rowHtml(`data-owned="${esc(r.id)}"`, r.category, r.name, text([r.isClosed && '폐점', place, note]));
}

const foundRow = ({ added, wish }: FindState, p: RecordRestaurantInput, i: number) =>
  rowHtml(`data-found="${i}"`, p.category, p.name, added.has(p) ? '<span class="rc-added">가고 싶은 곳에 담았어요</span>' : text([p.category, p.address]), wish && !added.has(p) ? '<span class="rv-give">담기</span>' : '');

export function resultsHtml(state: FindState): string {
  const { room, wish, query, status, owned, found, hasMore, partial } = state;
  if (!query) {
    const wished = wish || !room.tabWishlistEnabled ? [] : room.restaurants.filter((r) => r.isWishlist && !r.isClosed);
    return wished.length ? `<h2 class="rc-group">가고 싶은 곳</h2>${wished.map((r) => ownedRow(state, r)).join('')}` : '';
  }
  const mine = owned.length ? `<h2 class="rc-group">우리 방에 있어요</h2>${owned.map((r) => ownedRow(state, r)).join('')}` : '';
  if (status === 'loading' && !found.length) return `${mine}<p class="rc-wait">찾는 중이에요</p>`;
  if (status === 'failed') {
    return `${mine}<div class="rc-none"><h2>지금은 검색할 수 없어요</h2><p>연결을 확인하고 다시 찾아보세요.</p>
      <button type="button" class="rv-give" data-act="retry">다시 찾기</button> <button type="button" class="rv-give" data-act="manual">직접 적기</button></div>`;
  }
  if (!owned.length && !found.length && !hasMore) {
    return `<div class="rc-none"><h2>검색 결과가 없어요</h2><p>이름을 짧게 줄이거나 동네를 같이 적어보세요.</p><button type="button" class="rv-give" data-act="manual">직접 적기</button></div>`;
  }
  return `${mine}
    ${owned.length && found.length ? '<h2 class="rc-group">검색 결과</h2>' : ''}
    ${found.map((p, i) => foundRow(state, p, i)).join('')}
    ${partial ? '<p class="rc-hint">일부 결과를 불러오지 못했어요.</p>' : ''}
    ${hasMore ? `<button type="button" class="rc-more" data-act="more"${status === 'loading' ? ' disabled' : ''}>${status === 'loading' ? '찾는 중이에요' : '더 보기'}</button>` : ''}
    <button type="button" class="rc-manual" data-act="manual">찾는 가게가 없나요?<b>직접 적기</b></button>`;
}

export const findHtml = (wish: boolean) => `
  <h1>${wish ? '어디 가고 싶어요?' : '어디 다녀왔어요?'}</h1>
  <div class="rc-search">${RV_ICON.find}<input type="search" id="rc-query" placeholder="가게 이름이나 동네" aria-label="가게 검색" autocomplete="off" enterkeyhint="search" /></div>
  <div id="rc-results" aria-live="polite"></div>`;

export interface ScoreTarget {
  name: string;
  sub: string;
  /** 지난번에 준 내 점수 */
  before: number | null;
}

const radio = (name: string, options: [string, string][], picked = '') => `<div class="rd-chips">${chips(name, options, picked)}</div>`;

/** picksToday가 아니면 날짜를 비워 둔다. 이어서 남길 때는 지난 방문인 경우가 많아 오늘로 잘못 저장되기 쉽다 */
export function scoreHtml(target: ScoreTarget, today: string, picksToday: boolean): string {
  return `
    <h1>${esc(target.name)}</h1>
    <p class="rc-sub">${esc(target.before === null ? target.sub : `지난번에는 ${target.before}점 줬어요`)}</p>
    <form id="rc-form" novalidate>
      <h2 class="rc-ask">${target.before === null ? '몇 점이에요?' : '이번에는 몇 점이에요?'}</h2>
      ${starInputHtml('rating', '점수', 0, { empty: '별 왼쪽을 누르면 반 점이에요' })}
      <fieldset class="rd-field"><legend>언제 다녀왔어요?</legend>
        ${radio('when', [['today', '오늘'], ['yesterday', '어제'], ['pick', '날짜 고르기'], ['unknown', '기억 안 나요']], picksToday ? 'today' : '')}
        <input type="date" name="date" max="${today}" aria-label="다녀온 날짜" hidden />
        ${picksToday ? '' : '<p class="rc-hint" id="rc-no-date">안 고르면 날짜 없이 저장돼요.</p>'}
      </fieldset>
      <label class="rd-field"><span>한마디</span><textarea name="content" rows="2" maxlength="2000" placeholder="어떤 점이 기억에 남아요?"></textarea></label>
      <details class="rc-fold" data-fold="detail"><summary>항목별 점수<small></small></summary>
        <p class="rd-hint">같은 점수를 다시 누르면 지워져요.</p>
        ${DETAIL_ITEMS.map(({ key, label }) => starInputHtml(key, label, 0, { optional: true, guides: GUIDES[key] })).join('')}
      </details>
      <details class="rc-fold" data-fold="more"><summary>더 남기기<small></small></summary>
        <fieldset class="rd-field"><legend>또 갈 거예요?</legend>${radio('revisit', [5, 4, 3, 2, 1].map((n) => [String(n), REVISIT_LABELS[n]]))}</fieldset>
        <fieldset class="rd-field"><legend>얼마나 기다렸어요?</legend>${radio('wait', WAIT_TIMES.map((w) => [w, w === '없음' ? '안 기다림' : w]))}</fieldset>
        <label class="rd-field"><span>또 먹고 싶은 메뉴</span><input type="text" name="menu" maxlength="200" placeholder="예: 봉골레" /></label>
      </details>
    </form>`;
}

export const manualHtml = (name: string, categories: string[]) => `
  <h1>어떤 가게예요?</h1>
  <form id="rc-manual-form" novalidate>
    <label class="rd-field"><span>가게 이름</span><input type="text" name="name" maxlength="200" value="${esc(name)}" /></label>
    <label class="rd-field"><span>주소</span><input type="text" name="address" maxlength="300" placeholder="예: 서울 마포구 망원동" autocomplete="off" /></label>
    <p class="rc-hint">구까지는 꼭 적어주세요. 번지까지 적으면 지도에도 보여요.</p>
    <fieldset class="rd-field"><legend>종류</legend>${radio('category', categories.map((c) => [c, c]))}</fieldset>
  </form>`;
