/** 가게 상세에서 여는 고치기 시트: 점수, 방문 기록, 가게 정보 */
import type { RoomRestaurantDetailResponse, RoomReviewWithUser, RoomVisitWithDetails } from '@repo/types';
import { showToast, updateRoomRestaurant, updateRoomReview, updateRoomVisit } from './api';
import { DETAIL_ITEMS, REVISIT_LABELS, UNKNOWN_DATE, isDateUnknown, memoText } from './restaurant-view';
import { esc, openSheet } from './room-view';
import { bindStarInputs, starInputHtml, starValue } from './star-input';

export const GUIDES: Record<(typeof DETAIL_ITEMS)[number]['key'], string[]> = {
  tasteRating: ['남겼다', '억지로 먹었다', '다 먹었다', '한 그릇 더 먹고 싶었다', '먹는 내내 감탄했다'],
  valueRating: ['돈 줘도 안 먹는다', '좀 비싸다', '적당하다', '가격 대비 만족', '사장님 남는 거 맞아요?'],
  serviceRating: ['손님이 죄인인 줄', '좀 불친절', '보통', '친절하다', '사장님이 내 팬인가보다'],
  cleanlinessRating: ['나오면 안 될 게 나왔다', '좀 지저분', '보통', '깨끗하다', '수술실인가?'],
  accessibilityRating: ['등산인가 식사인가', '한참 헤맸다', '무난하게 도착', '찾기 쉬움', '눈 감고도 감'],
};
export const WAIT_TIMES = ['없음', '~10분', '~30분', '~1시간', '1시간+'];

interface FormOptions {
  title: string;
  html: string;
  /** 저장한 뒤 보여줄 말을 돌려준다. 입력이 모자라면 안내하고 null */
  save: (el: HTMLElement) => Promise<string | null>;
  onSaved: () => Promise<void>;
  remove?: { label: string; run: () => void };
}

function openForm({ title, html, save, onSaved, remove }: FormOptions): HTMLElement {
  const sheet = openSheet(title, `
    <form class="rd-form" novalidate>
      ${html}
      <button type="submit" class="rv-btn">저장</button>
      <div class="rd-form-foot">
        <button type="button" data-close>닫기</button>
        ${remove ? `<button type="button" class="is-danger" data-remove>${remove.label}</button>` : ''}
      </div>
    </form>`, { form: true });
  const form = sheet.el.querySelector('form')!;
  form.querySelector('[data-close]')!.addEventListener('click', sheet.close);
  form.querySelector('[data-remove]')?.addEventListener('click', () => remove!.run());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = '저장하는 중';
    try {
      const message = await save(form);
      if (message === null) return;
      sheet.close();
      await onSaved();
      showToast(message, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '저장하지 못했어요. 다시 시도해 주세요.');
    } finally {
      btn.disabled = false;
      btn.textContent = '저장';
    }
  });
  return form;
}

export const chips = (name: string, options: [string, string][], picked: string, type: 'radio' | 'checkbox' = 'radio') =>
  options.map(([value, label]) => `<label class="rd-chip"><input type="${type}" name="${name}" value="${esc(value)}"${value === picked ? ' checked' : ''} /><span>${esc(label)}</span></label>`).join('');

export function openReviewForm(roomId: string, review: RoomReviewWithUser, onSaved: () => Promise<void>, onRemove: () => void): void {
  const hasDetails = DETAIL_ITEMS.some(({ key }) => review[key] != null);
  const form = openForm({
    title: '내 점수 고치기',
    html: `
      ${starInputHtml('rating', '점수', review.rating)}
      <label class="rd-field"><span>한마디</span><textarea name="content" rows="2" maxlength="2000" placeholder="어땠는지 한마디로 남겨보세요">${esc(review.content)}</textarea></label>
      <fieldset class="rd-field"><legend>다시 갈 마음</legend><div class="rd-chips">${chips('revisit', [5, 4, 3, 2, 1].map((n) => [String(n), REVISIT_LABELS[n]]), String(review.wouldRevisit))}</div></fieldset>
      <details class="rd-more"${hasDetails ? ' open' : ''}><summary>항목별 점수</summary>
        <p class="rd-hint">같은 점수를 다시 누르면 지워져요.</p>
        ${DETAIL_ITEMS.map(({ key, label }) => starInputHtml(key, label, review[key] ?? 0, { optional: true, guides: GUIDES[key] })).join('')}
      </details>`,
    save: async (el) => {
      const data = new FormData(el as HTMLFormElement);
      await updateRoomReview(roomId, review.id, {
        rating: starValue(el, 'rating'),
        content: String(data.get('content') ?? '').trim(),
        wouldRevisit: Number(data.get('revisit') ?? review.wouldRevisit),
        ...Object.fromEntries(DETAIL_ITEMS.map(({ key }) => [key, starValue(el, key) || null])),
      });
      return '점수를 고쳤어요.';
    },
    onSaved,
    remove: { label: '내 점수 지우기', run: onRemove },
  });
  bindStarInputs(form);
}

export function openVisitForm(roomId: string, visit: RoomVisitWithDetails, onSaved: () => Promise<void>, onRemove: () => void): void {
  const unknown = isDateUnknown(visit);
  const form = openForm({
    title: '방문 기록 고치기',
    html: `
      <label class="rd-field"><span>날짜</span><input type="date" name="date" value="${visit.visitedAt.slice(0, 10)}"${unknown ? ' disabled' : ''} /></label>
      <label class="rd-check"><input type="checkbox" name="unknown"${unknown ? ' checked' : ''} />날짜를 몰라요</label>
      <label class="rd-field"><span>메모</span><input type="text" name="memo" maxlength="480" value="${esc(memoText(visit))}" placeholder="기억해 두고 싶은 것" /></label>
      <fieldset class="rd-field"><legend>웨이팅</legend><div class="rd-chips">${chips('wait', [['', '안 적음'], ...WAIT_TIMES.map((w): [string, string] => [w, w])], visit.waitTime ?? '')}</div></fieldset>
      <label class="rd-check"><input type="checkbox" name="delivery"${visit.isDelivery ? ' checked' : ''} />배달로 먹었어요</label>`,
    save: async (el) => {
      const data = new FormData(el as HTMLFormElement);
      const noDate = data.get('unknown') !== null;
      const date = String(data.get('date') ?? '');
      if (!noDate && !date) {
        showToast('날짜를 골라주세요.', 'info');
        return null;
      }
      const memo = String(data.get('memo') ?? '').trim();
      // 비운 메모와 웨이팅도 빈 글자로 보내야 지워진다
      await updateRoomVisit(roomId, visit.id, {
        ...(noDate ? {} : { visitedAt: date }),
        memo: noDate ? `${UNKNOWN_DATE} ${memo}`.trim() : memo,
        waitTime: String(data.get('wait') ?? ''),
        isDelivery: data.get('delivery') !== null,
      });
      return '방문 기록을 고쳤어요.';
    },
    onSaved,
    remove: { label: '방문 기록 지우기', run: onRemove },
  });
  const dateInput = form.querySelector<HTMLInputElement>('[name="date"]')!;
  form.querySelector<HTMLInputElement>('[name="unknown"]')!.addEventListener('change', (e) => {
    dateInput.disabled = (e.target as HTMLInputElement).checked;
  });
}

interface KakaoGeo {
  load(cb: () => void): void;
  services?: {
    Geocoder: new () => { addressSearch(address: string, cb: (result: { x: string; y: string }[], status: string) => void): void };
    Status: { OK: string };
  };
}

/** 주소로 지도 위치를 찾는다. 못 찾거나 지도가 응답하지 않으면 null */
export function findCoords(address: string): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    const maps = (window as unknown as { kakao?: { maps?: KakaoGeo } }).kakao?.maps;
    if (!maps) return resolve(null);
    setTimeout(() => resolve(null), 4000);
    maps.load(() => {
      const { services } = maps;
      if (!services) return resolve(null);
      new services.Geocoder().addressSearch(address, (result, status) => {
        resolve(status === services.Status.OK && result[0] ? { lat: Number(result[0].y), lng: Number(result[0].x) } : null);
      });
    });
  });
}

export function openPlaceForm(roomId: string, detail: RoomRestaurantDetailResponse, onSaved: () => Promise<void>): void {
  openForm({
    title: '가게 정보 고치기',
    html: `
      <label class="rd-field"><span>가게 이름</span><input type="text" name="name" value="${esc(detail.name)}" /></label>
      <label class="rd-field"><span>분류</span><input type="text" name="category" value="${esc(detail.category)}" /></label>
      <label class="rd-field"><span>주소</span><input type="text" name="address" value="${esc(detail.address)}" /></label>
      <label class="rd-check"><input type="checkbox" name="closed"${detail.isClosed ? ' checked' : ''} />문 닫은 가게예요</label>`,
    save: async (el) => {
      const data = new FormData(el as HTMLFormElement);
      const text = (key: string) => String(data.get(key) ?? '').trim();
      const [name, category, address] = [text('name'), text('category'), text('address')];
      if (!name || !category) {
        showToast('가게 이름과 분류를 적어주세요.', 'info');
        return null;
      }
      if (!address && detail.address) {
        showToast('주소를 적어주세요.', 'info');
        return null;
      }
      const moved = address !== '' && address !== detail.address;
      const coords = moved ? await findCoords(address) : null;
      await updateRoomRestaurant(roomId, detail.id, {
        name,
        category,
        isClosed: data.get('closed') !== null,
        // 주소를 그대로 다시 보내면 서버가 동네를 새로 뽑아 "연희동"이 "연희로"로 바뀐다
        ...(moved && { address }),
        // 새 주소를 못 찾으면 예전 위치를 지운다 (다른 곳을 가리키지 않게)
        ...(moved && { latitude: coords?.lat ?? null, longitude: coords?.lng ?? null }),
      });
      return moved && !coords ? '저장했어요. 주소를 찾지 못해 지도에서는 빠졌어요.' : '가게 정보를 고쳤어요.';
    },
    onSaved,
  });
}
