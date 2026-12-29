/** 방 화면의 목록 줄·시트처럼 상태 없이 그리는 조각들 */
import type { RoomDetailResponse, RoomMemberInfo, RoomRestaurantInfo } from '@repo/types';
import { foodIcon } from './food-icons';

const line = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const RV_ICON = {
  back: line('<path d="M15 5l-7 7 7 7"/>'),
  find: line('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20.5 20.5"/>'),
  share: line('<path d="M12 15V4M8 7.5L12 3.5l4 4M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7"/>'),
  more: line('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.2"/>'),
  map: line('<path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5zM9 4v13.5M15 6.5V20"/>'),
  list: line('<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>'),
  down: line('<path d="M7 10l5 5 5-5"/>'),
  timeline: line('<path d="M3 12h4l3 8 4-16 3 8h4"/>'),
  region: line('<path d="M12 21c-5-5.5-7-8.5-7-11.5a7 7 0 0 1 14 0c0 3-2 6-7 11.5z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  poll: line('<path d="M4 12.5l5 5L20 6.5"/>'),
  stats: line('<path d="M5 20V11M12 20V4M19 20v-6"/>'),
  members: line(
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.3.8 3.5 2.7 3.5 5.5"/>',
  ),
  settings: line('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
  leave: line('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
};

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const FACE_COLORS = 6;

/** 색은 방에 들어온 순서로 정한다. 방을 나간 사람은 마지막 색 */
export function face(room: RoomDetailResponse, m: Pick<RoomMemberInfo, 'userId'> & { user: { nickname: string; profileImageUrl: string | null } }): string {
  const order = room.members.findIndex((x) => x.userId === m.userId);
  const color = order < 0 ? FACE_COLORS - 1 : order % FACE_COLORS;
  return m.user.profileImageUrl
    ? `<i class="rv-face"><img src="${esc(m.user.profileImageUrl)}" alt="" /></i>`
    : `<i class="rv-face rv-face--${color}">${esc([...m.user.nickname][0] ?? '?')}</i>`;
}

/** 겹친 멤버 얼굴. 5명까지는 모두, 그보다 많으면 4명과 "+N" */
export function facesHtml(room: RoomDetailResponse, myId: string): string {
  const count = room.members.length;
  const shown = membersMeFirst(room, myId).slice(0, count > 5 ? 4 : 5);
  return shown.map((m) => face(room, m)).join('') + (count > 5 ? `<i class="rv-face rv-face--more">+${count - 4}</i>` : '');
}

/** 나를 맨 앞에 두고 나머지는 방의 멤버 순서를 지킨다 (줄마다 자리가 바뀌지 않게) */
export function membersMeFirst(room: RoomDetailResponse, myId: string): RoomMemberInfo[] {
  return [...room.members].sort((a, b) => Number(b.userId === myId) - Number(a.userId === myId));
}

const ratingOf = (r: RoomRestaurantInfo, userId: string) => r.scores?.find((s) => s.userId === userId)?.rating ?? null;

/** 지금 방에 있는 멤버 가운데 점수를 남긴 사람 */
function scoredMembers(room: RoomDetailResponse, r: RoomRestaurantInfo): RoomMemberInfo[] {
  return room.members.filter((m) => r.scores?.some((s) => s.userId === m.userId));
}

const isUnscored = (r: RoomRestaurantInfo) => !r.isWishlist && r.hasMyReview === false;

function placeText(r: RoomRestaurantInfo): string {
  return [r.isClosed ? '폐점' : '', r.neighborhood || r.city, r.category].filter(Boolean).join(' · ');
}

function subText(room: RoomDetailResponse, r: RoomRestaurantInfo): string {
  if (!isUnscored(r)) return placeText(r);
  const scored = scoredMembers(room, r);
  if (scored.length === 0) return placeText(r);
  const closed = r.isClosed ? '폐점 · ' : '';
  if (room.members.length > 2) return `${closed}${scored.length}명이 점수를 남겼어요`;
  const name = scored[0].user.nickname;
  return `${closed}${[...name].length > 4 ? '상대가' : `${name}님이`} 점수를 남겼어요`;
}

function scoreHtml(room: RoomDetailResponse, r: RoomRestaurantInfo, myId: string): string {
  if (r.isWishlist) return '';
  if (isUnscored(r)) return '<span class="rv-give">점수 남기기</span>';
  const col = (label: string, value: string | null, cls = '') =>
    `<span class="${cls}${value === null ? ' is-none' : ''}"><u>${esc(label)}</u><b>${value ?? '–'}</b></span>`;
  const text = (rating: number | null) => (rating === null ? null : String(rating));
  const members = membersMeFirst(room, myId);
  const mine = col('나', text(ratingOf(r, myId)), 'is-me');
  if (members.length < 4) {
    return `<span class="rv-scores">${mine}${members.slice(1).map((m) => col(m.user.nickname, text(ratingOf(r, m.userId)))).join('')}</span>`;
  }
  const got = members.map((m) => ratingOf(r, m.userId)).filter((v): v is number => v !== null);
  const average = got.length > 0 ? String(Math.round((got.reduce((a, b) => a + b, 0) / got.length) * 10) / 10) : null;
  return `<span class="rv-scores">${mine}${col('평균', average)}</span>`;
}

/** showPlace: 점수 안내 대신 동네·분류를 항상 보여준다 (검색 결과는 왜 걸렸는지 보여야 한다) */
export function rowHtml(room: RoomDetailResponse, r: RoomRestaurantInfo, myId: string, showPlace = false): string {
  const photo = r.images?.[0];
  return `
    <button type="button" class="rv-row" data-open="${esc(r.id)}">
      <span class="rv-tile">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy" decoding="async" />` : foodIcon(r.category)}</span>
      <span class="rv-text"><b>${esc(r.name)}</b><span>${esc(showPlace ? placeText(r) : subText(room, r))}</span></span>
      ${scoreHtml(room, r, myId)}
    </button>`;
}

export const SORTS = [
  { value: 'latest', label: '최신순' },
  { value: 'rating-high', label: '평점 높은순' },
  { value: 'rating-low', label: '평점 낮은순' },
  { value: 'visits', label: '많이 간 순' },
  { value: 'name', label: '이름순' },
];

export function sortPlaces(places: RoomRestaurantInfo[], sort: string): RoomRestaurantInfo[] {
  // 점수가 없거나 가려진 곳은 높은순·낮은순 모두 뒤로 보낸다
  const byRating = (dir: 1 | -1) => (a: RoomRestaurantInfo, b: RoomRestaurantInfo) =>
    a.avgRating === null || b.avgRating === null
      ? Number(a.avgRating === null) - Number(b.avgRating === null)
      : (a.avgRating - b.avgRating) * dir;
  switch (sort) {
    case 'rating-high': return [...places].sort(byRating(-1));
    case 'rating-low': return [...places].sort(byRating(1));
    case 'visits': return [...places].sort((a, b) => b._count.visits - a._count.visits);
    case 'name': return [...places].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    default: return places; // 서버가 최신순으로 준다
  }
}

/** 줄을 눌렀을 때 여는 시트: 멤버 모두의 점수, 또는 내 점수 남기기 */
export function scoreSheetHtml(room: RoomDetailResponse, r: RoomRestaurantInfo, myId: string, scoreUrl: string): string {
  const detailUrl = `/room/restaurant?roomId=${encodeURIComponent(room.id)}&id=${encodeURIComponent(r.id)}`;
  if (isUnscored(r)) {
    const message = scoredMembers(room, r).length > 0
      ? '내 점수를 남기면 모두의 점수가 보여요.'
      : '아직 아무도 점수를 남기지 않았어요.';
    return `
      <p class="rv-sheet-text">${message}</p>
      <a class="rv-btn" href="${esc(scoreUrl)}">점수 남기기</a>
      <a class="rv-btn rv-btn--text" href="${esc(detailUrl)}">가게 자세히 보기</a>`;
  }
  const rows = membersMeFirst(room, myId).map((m) => {
    const rating = ratingOf(r, m.userId);
    return `<li>${face(room, m)}<span>${esc(m.user.nickname)}${m.userId === myId ? ' (나)' : ''}</span><em>${rating === null ? '아직이에요' : `<b>${rating}</b>점`}</em></li>`;
  });
  return `<ul class="rv-sheet-scores">${rows.join('')}</ul><a class="rv-btn" href="${esc(detailUrl)}">가게 자세히 보기</a>`;
}

let closeOpenSheet: (() => void) | null = null;

export function closeSheet(): void {
  closeOpenSheet?.();
}

/** 아래에서 올라오는 시트. 바깥이나 Esc로 닫고, 닫으면 원래 있던 자리로 초점을 돌려준다. 입력하는 시트(form)는 쓰던 것이 날아가지 않게 바깥을 눌러도 닫지 않는다 */
export function openSheet(title: string, bodyHtml: string, { form = false } = {}): { el: HTMLElement; close: () => void } {
  closeSheet();
  const before = document.activeElement as HTMLElement | null;
  const dim = document.createElement('div');
  dim.className = 'rv-dim';
  dim.dataset.sheet = '';
  dim.innerHTML = `<div class="rv-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1"><h2>${esc(title)}</h2>${bodyHtml}</div>`;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  // 시트가 떠 있는 동안 뒤 화면으로 초점이 넘어가지 않게 한다
  const behind = Array.from(document.body.children).filter((el) => el instanceof HTMLElement && !el.inert) as HTMLElement[];
  function close() {
    closeOpenSheet = null;
    dim.remove();
    for (const el of behind) el.inert = false;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('astro:before-swap', close);
    before?.focus({ preventScroll: true });
  }
  dim.addEventListener('click', (e) => {
    if (e.target === dim && !form) close();
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('astro:before-swap', close);
  for (const el of behind) el.inert = true;
  document.body.append(dim);
  closeOpenSheet = close;
  dim.querySelector<HTMLElement>('.rv-sheet')?.focus({ preventScroll: true });
  return { el: dim, close };
}
