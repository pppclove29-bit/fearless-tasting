/** 가게 상세 화면을 그리는 조각들. 상태 없이 문자열만 만든다 */
import type { RoomDetailResponse, RoomRestaurantDetailResponse, RoomReviewWithUser, RoomVisitWithDetails } from '@repo/types';
import { scorePath } from './ask-score';
import { esc, face, membersMeFirst } from './room-view';

export const REVISIT_LABELS: Record<number, string> = {
  5: '꼭 다시 갈 거예요',
  4: '또 가고 싶어요',
  3: '가까우면 갈만해요',
  2: '사주면 갈게요',
  1: '안 갈 것 같아요',
};

export const DETAIL_ITEMS = [
  { key: 'tasteRating', label: '맛' },
  { key: 'valueRating', label: '가성비' },
  { key: 'serviceRating', label: '서비스' },
  { key: 'cleanlinessRating', label: '청결' },
  { key: 'accessibilityRating', label: '접근성' },
] as const;

/** 날짜를 모르는 방문은 메모 앞에 이 표시를 붙여 저장한다 */
export const UNKNOWN_DATE = '(날짜 미상)';
/** 이보다 큰 방에서는 점수를 안 남긴 사람을 한 줄로 줄인다 */
const SMALL_ROOM = 5;

export interface DetailContext {
  room: RoomDetailResponse;
  detail: RoomRestaurantDetailResponse;
  myId: string;
  canManage: boolean;
}

export const isDateUnknown = (visit: RoomVisitWithDetails) => visit.memo?.startsWith(UNKNOWN_DATE) ?? false;
export const memoText = (visit: RoomVisitWithDetails) =>
  (isDateUnknown(visit) ? visit.memo!.slice(UNKNOWN_DATE.length) : visit.memo ?? '').trim();

export function dateText(visit: RoomVisitWithDetails): string {
  if (isDateUnknown(visit)) return '날짜를 모르는 방문';
  const [year, month, day] = visit.visitedAt.slice(0, 10).split('-').map(Number);
  return `${year === new Date().getFullYear() ? '' : `${year}년 `}${month}월 ${day}일`;
}

/** 최근 방문이 먼저. 같은 날이면 나중에 남긴 기록이 먼저 */
export function sortVisits(visits: RoomVisitWithDetails[]): RoomVisitWithDetails[] {
  return [...visits].sort((a, b) => b.visitedAt.localeCompare(a.visitedAt) || b.createdAt.localeCompare(a.createdAt));
}

export const myReview = (visit: RoomVisitWithDetails | undefined, myId: string) => visit?.reviews.find((r) => r.userId === myId);

const round1 = (n: number) => Math.round(n * 10) / 10;
const average = (values: number[]) => round1(values.reduce((a, b) => a + b, 0) / values.length);

/** 이 방문에 같이 있었을 사람 가운데 아직 점수를 안 남긴 멤버. 함께 간 사람을 표시했으면 그 사람들만 센다 */
function waitingMembers({ room, myId }: DetailContext, visit: RoomVisitWithDetails) {
  const joined = new Set(visit.participants.map((p) => p.user.id));
  return membersMeFirst(room, myId).filter(
    (m) => !visit.reviews.some((r) => r.userId === m.userId) && (joined.size === 0 || joined.has(m.userId)),
  );
}

function headline(ctx: DetailContext, visit: RoomVisitWithDetails): string {
  const ratings = visit.reviews.map((r) => r.rating);
  const waiting = waitingMembers(ctx, visit).filter((m) => m.userId !== ctx.myId);
  if (ratings.length === 0) return '아직 아무도 점수를 안 남겼어요';
  if (ratings.length === 1) {
    if (!myReview(visit, ctx.myId)) return '1명이 점수를 남겼어요';
    return waiting.length === 1 ? `${waiting[0].user.nickname}님 점수를 기다리고 있어요` : `${ratings[0]}점을 줬어요`;
  }
  const min = Math.min(...ratings);
  const max = Math.max(...ratings);
  if (ratings.length === 2) return min === max ? '둘이 똑같은 점수를 줬어요' : `둘이 ${max - min}점 차이가 나요`;
  return min === max ? `${ratings.length}명 모두 ${min}점을 줬어요` : `${ratings.length}명 평균 ${average(ratings)}점, ${min}점부터 ${max}점까지`;
}

function reviewRow({ room, myId, canManage }: DetailContext, review: RoomReviewWithUser): string {
  const mine = review.userId === myId;
  const words = review.content
    ? `<span class="rd-words">${esc(review.content)}</span>`
    : mine ? '<span class="rd-words rd-words--add">한마디 남기기</span>' : '';
  const menu = review.favoriteMenu ? `<span class="rd-dish">또 먹고 싶은 메뉴: ${esc(review.favoriteMenu)}</span>` : '';
  const inner = `
    ${face(room, review)}
    <span class="rd-said"><span class="rd-name"><b>${mine ? '나' : esc(review.user.nickname)}</b>${REVISIT_LABELS[review.wouldRevisit] ?? ''}</span>${words}${menu}</span>
    <strong${mine ? ' class="is-me"' : ''}>${review.rating}<span class="rd-sr">점${mine ? ', 고치기' : canManage ? ', 지우기 메뉴' : ''}</span></strong>`;
  const cls = `rd-who${words || menu ? '' : ' rd-who--short'}`;
  // 내 점수는 고치고, 매니저는 남의 점수를 지울 수 있다
  return mine || canManage
    ? `<li><button type="button" class="${cls}" data-review="${esc(review.id)}">${inner}</button></li>`
    : `<li class="${cls}">${inner}</li>`;
}

export function peopleHtml(ctx: DetailContext, visit: RoomVisitWithDetails): string {
  if (visit.reviews.length === 0) return '';
  const order = new Map(membersMeFirst(ctx.room, ctx.myId).map((m, i) => [m.userId, i]));
  const reviews = [...visit.reviews].sort((a, b) => (order.get(a.userId) ?? 99) - (order.get(b.userId) ?? 99));
  const waiting = waitingMembers(ctx, visit);
  const rest = ctx.room.members.length > SMALL_ROOM
    ? (waiting.length > 0 ? `<li class="rd-rest">${waiting.length}명은 아직 안 남겼어요</li>` : '')
    : waiting.map((m) => `
      <li class="rd-who rd-who--short">${face(ctx.room, m)}<span class="rd-said"><span class="rd-name"><b>${m.userId === ctx.myId ? '나' : esc(m.user.nickname)}</b>아직 안 남겼어요</span></span><strong class="is-none" aria-hidden="true">–</strong></li>`).join('');
  return `<ul class="rd-people">${reviews.map((r) => reviewRow(ctx, r)).join('')}${rest}</ul>`;
}

export function visitFacts(visit: RoomVisitWithDetails, date = ''): string {
  const facts = [date, visit.waitTime ? `웨이팅 ${visit.waitTime}` : '', visit.isDelivery ? '배달' : ''].filter(Boolean);
  const joined = visit.participants.map((p) => p.user.nickname).join(', ');
  const memo = memoText(visit);
  return [
    facts.length > 0 ? `<p>${esc(facts.join(' · '))}</p>` : '',
    joined ? `<p>함께 간 사람 ${esc(joined)}</p>` : '',
    memo ? `<p class="rd-memo">${esc(memo)}</p>` : '',
  ].join('');
}

/** 두 사람이면 나란히, 셋부터는 나와 모두의 평균. 반 점 차이로 "갈렸다"고 하지 않는다 */
function compareHtml({ myId }: DetailContext, visit: RoomVisitWithDetails): string {
  const mine = myReview(visit, myId);
  const others = visit.reviews.filter((r) => r.userId !== myId);
  const pair = visit.reviews.length === 2 ? [mine ?? others[0], others[others.length - 1]] : null;
  const rows = DETAIL_ITEMS.flatMap(({ key, label }) => {
    const all = visit.reviews.map((r) => r[key]).filter((v): v is number => v != null && v > 0);
    if (all.length === 0) return [];
    const values = pair ? pair.map((r) => r[key] ?? null) : [
      ...(mine ? [mine[key] ?? null] : []),
      ...(others.length > 0 ? [average(all)] : []),
    ];
    return [{ label, values }];
  });
  if (rows.length === 0) return '';
  const heads = pair
    ? pair.map((r) => (r.userId === myId ? '나' : r.user.nickname))
    : [...(mine ? ['나'] : []), ...(others.length > 0 ? ['모두 평균'] : [])];
  const gap = ({ values: [a, b] }: { values: (number | null)[] }) => (a != null && b != null ? Math.abs(a - b) : 0);
  const widest = pair ? [...rows].sort((a, b) => gap(b) - gap(a))[0] : null;
  const title = widest && gap(widest) >= 1 ? `${widest.label}에서 가장 갈렸어요` : '항목별 점수';
  return `
    <section class="rd-sec"><h2>${title}</h2>
      <table class="rd-compare">
        <thead><tr><td></td>${heads.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r) => `<tr><th scope="row">${r.label}</th>${r.values.map((v) => `<td>${v ?? '–'}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </section>`;
}

function pastHtml({ myId }: DetailContext, visits: RoomVisitWithDetails[]): string {
  if (visits.length === 0) return '';
  const rows = visits.map((v) => {
    const mine = myReview(v, myId);
    const others = v.reviews.filter((r) => r.userId !== myId);
    const all = v.reviews.map((r) => r.rating);
    const cells = [
      ...(mine ? [['나', mine.rating]] : []),
      ...(others.length === 1 ? [[others[0].user.nickname, others[0].rating]] : others.length > 1 ? [['평균', average(all)]] : []),
    ];
    const scores = cells.map(([name, n]) => `<span class="rd-cell"><small>${esc(String(name))}</small><b>${n}</b></span>`).join('');
    return `<li><button type="button" class="rd-visit" data-visit="${esc(v.id)}"><span>${esc(dateText(v))}</span>${scores || '<small>점수 없음</small>'}</button></li>`;
  });
  return `<section class="rd-sec"><h2>지난 방문</h2><ul class="rd-visits">${rows.join('')}</ul></section>`;
}

function placeHtml(detail: RoomRestaurantDetailResponse, hasMap: boolean): string {
  const name = encodeURIComponent(detail.name);
  const kakao = detail.latitude != null && detail.longitude != null
    ? `https://map.kakao.com/link/map/${name},${detail.latitude},${detail.longitude}`
    : `https://map.kakao.com/link/search/${name}`;
  const links = [
    [kakao, '카카오맵'],
    [`https://map.naver.com/p/search/${name}`, '네이버 지도'],
    ...(detail.isClosed ? [] : [[`https://m.booking.naver.com/search?query=${name}`, '예약']]),
  ];
  return `
    <section class="rd-sec"><h2>위치</h2>
      ${hasMap ? '<div id="rd-map" class="rd-map"></div>' : ''}
      ${detail.address ? `<p class="rd-address">${esc(detail.address)}</p>` : ''}
      <div class="rd-links">${links.map(([href, label]) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`).join('')}</div>
    </section>`;
}

/** 내 점수를 남기기 전: 누가 남겼는지만 알려준다 */
function hiddenHtml({ room, detail, myId }: DetailContext): string {
  const scores = room.restaurants.find((r) => r.id === detail.id)?.scores ?? [];
  const scored = room.members.filter((m) => m.userId !== myId && scores.some((s) => s.userId === m.userId));
  const who = scored.length === 1 ? `${scored[0].user.nickname}님이` : scored.length > 1 ? `${scored.length}명이` : '다른 사람이';
  return `
    <div class="rd-card">
      <span class="rv-faces">${scored.slice(0, 5).map((m) => face(room, m)).join('')}</span>
      <h2>${esc(who)} 점수를 남겼어요</h2>
      <p>내 점수를 남기면 같이 볼 수 있어요.</p>
    </div>`;
}

export function askLabel(ctx: DetailContext, visit: RoomVisitWithDetails): string {
  const waiting = waitingMembers(ctx, visit).filter((m) => m.userId !== ctx.myId);
  const name = waiting.length === 1 ? waiting[0].user.nickname : '';
  return name && [...name].length <= 6 ? `${name}님에게` : '친구에게';
}

export function detailHtml(ctx: DetailContext, hasMap: boolean): string {
  const { detail, room, myId } = ctx;
  const visits = sortVisits(detail.visits);
  const latest = visits[0];
  const summary = [detail.isClosed ? '폐점' : '', detail.neighborhood || detail.city, detail.category].filter(Boolean);
  if (latest && detail.scoresHidden) summary.push(isDateUnknown(latest) ? '' : `${dateText(latest)} 방문`);
  const photos = detail.images ?? [];

  let body: string;
  if (detail.isWishlist) {
    const by = detail.addedBy ? (detail.addedBy.id === myId ? '내가 담았어요. ' : `${detail.addedBy.nickname}님이 담았어요. `) : '';
    body = `<div class="rd-card"><h2>아직 안 가본 곳이에요</h2><p>${esc(by)}다녀오면 점수를 남겨요.</p></div>`;
  } else if (!latest) {
    body = '<div class="rd-card"><h2>아직 방문 기록이 없어요</h2><p>다녀온 날을 남기면 점수를 매길 수 있어요.</p></div>';
  } else if (detail.scoresHidden) {
    body = hiddenHtml(ctx);
  } else {
    const date = visits.length > 1 && !isDateUnknown(latest) ? `최근 방문 ${dateText(latest)}` : isDateUnknown(latest) ? dateText(latest) : `${dateText(latest)}에 다녀왔어요`;
    const people = room.members.length === 1 || waitingMembers(ctx, latest).some((m) => m.userId !== myId);
    const canAsk = myReview(latest, myId) && people && !asksInCta(ctx, latest);
    body = `
      <div class="rd-sum"><h2>${esc(headline(ctx, latest))}</h2>${visitFacts(latest, date)}</div>
      ${peopleHtml(ctx, latest)}
      ${canAsk ? `<a class="rd-ask" href="${esc(scorePath(room.id, latest.id))}">${esc(askLabel(ctx, latest))} 점수 물어보기</a>` : ''}
      ${compareHtml(ctx, latest)}
      ${pastHtml(ctx, visits.slice(1))}`;
  }
  return `
    <div class="rd-head"><h1>${esc(detail.name)}</h1><p>${esc(summary.filter(Boolean).join(' · '))}</p></div>
    <div class="rd-photos" id="rd-photos"${photos.length > 0 ? '' : ' hidden'}>${photos.map((url, i) => `<button type="button" data-photo="${i}" aria-label="사진 ${i + 1} 크게 보기"><img src="${esc(url)}" alt="" loading="lazy" decoding="async" /></button>`).join('')}</div>
    ${body}
    ${placeHtml(detail, hasMap)}`;
}

/** 둘이 쓰는 방에서 상대 점수만 기다릴 때는 물어보기가 가장 큰 단추다 */
function asksInCta(ctx: DetailContext, visit: RoomVisitWithDetails): boolean {
  return ctx.room.members.length === 2 && visit.reviews.length === 1 && !!myReview(visit, ctx.myId)
    && waitingMembers(ctx, visit).length === 1;
}

export function addVisitUrl({ room, detail }: DetailContext): string {
  const base = `/room/add?roomId=${encodeURIComponent(room.id)}&restaurantId=${encodeURIComponent(detail.id)}`;
  return detail.isWishlist ? `${base}&fromWishlist=1` : `${base}&name=${encodeURIComponent(detail.name)}`;
}

/** 내가 이 방문에 점수를 남길 차례인지. 함께 간 사람에 내가 없으면 재촉하지 않는다 */
export function shouldScore({ detail, myId }: DetailContext, visit: RoomVisitWithDetails | undefined): boolean {
  if (!visit) return false;
  if (detail.scoresHidden) return true;
  if (myReview(visit, myId)) return false;
  return visit.participants.length === 0 || visit.participants.some((p) => p.user.id === myId);
}

export function ctaHtml(ctx: DetailContext): string {
  const { detail, room } = ctx;
  const link = (href: string, label: string, cls = '') => `<a class="rv-btn${cls}" href="${esc(href)}">${label}</a>`;
  const latest = sortVisits(detail.visits)[0];
  if (detail.isWishlist || !latest) return link(addVisitUrl(ctx), '다녀왔어요');
  if (shouldScore(ctx, latest)) return link(scorePath(room.id, latest.id), '점수 남기기');
  if (!asksInCta(ctx, latest)) return link(addVisitUrl(ctx), '또 다녀왔어요');
  return link(addVisitUrl(ctx), '또 다녀왔어요', ' rv-btn--sub')
    + link(scorePath(room.id, latest.id), `<span class="rd-wide">${esc(askLabel(ctx, latest))}&nbsp;</span>점수 물어보기`);
}
