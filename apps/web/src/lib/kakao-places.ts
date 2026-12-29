/** 카카오 장소 검색 공용 모듈. 추천(recommend-ui)과 홈의 별점 매기기(QuickRateBox)가 함께 쓴다 */

import type { RecordRestaurantInput } from './api';

export interface KakaoPlace {
  id: string;
  place_name: string;
  category_name: string;
  category_group_code: string;
  address_name: string;
  road_address_name: string;
  x: string;
  y: string;
  place_url: string;
}

export interface KakaoPlaces {
  keywordSearch(
    q: string,
    cb: (data: KakaoPlace[], status: string, pagination?: { hasNextPage?: boolean }) => void,
    opts: Record<string, string | number | object>,
  ): void;
  categorySearch(
    code: string,
    cb: (data: KakaoPlace[], status: string) => void,
    opts: Record<string, string | number | object>,
  ): void;
}

export interface KakaoMaps {
  load(cb: () => void): void;
  LatLng: new (lat: number, lng: number) => object;
  services: { Places: new () => KakaoPlaces; Status: { OK: string; ZERO_RESULT: string } };
}

let kakaoReady: Promise<KakaoMaps | null> | null = null;

/** 카카오 지도 SDK 준비. 도메인 제한(앱 웹뷰 등)이나 로드 실패면 null — 무한 대기하지 않는다 */
export function loadKakao(timeoutMs = 6000): Promise<KakaoMaps | null> {
  if (kakaoReady) return kakaoReady;
  const ready = new Promise<KakaoMaps | null>((resolve) => {
    const started = Date.now();
    const tick = () => {
      const maps = (window as unknown as { kakao?: { maps?: KakaoMaps } }).kakao?.maps;
      if (maps?.load) {
        // load 콜백이 안 오는 경우(서브모듈 로드 실패)도 타임아웃으로 끝낸다
        const timer = setTimeout(
          () => resolve(null),
          Math.max(1000, timeoutMs - (Date.now() - started)),
        );
        maps.load(() => {
          clearTimeout(timer);
          resolve(maps.services ? maps : null);
        });
        return;
      }
      if (Date.now() - started > timeoutMs) {
        resolve(null);
        return;
      }
      setTimeout(tick, 150);
    };
    tick();
  }).then((m) => {
    if (!m) kakaoReady = null; // 다음에 다시 시도할 수 있게
    return m;
  });
  kakaoReady = ready;
  return ready;
}

const PROVINCE: Record<string, string> = {
  서울: '서울특별시',
  부산: '부산광역시',
  대구: '대구광역시',
  인천: '인천광역시',
  광주: '광주광역시',
  대전: '대전광역시',
  울산: '울산광역시',
  세종: '세종특별자치시',
  경기: '경기도',
  강원: '강원특별자치도',
  충북: '충청북도',
  충남: '충청남도',
  전북: '전북특별자치도',
  전남: '전라남도',
  경북: '경상북도',
  경남: '경상남도',
  제주: '제주특별자치도',
};

export function lastCategory(p: KakaoPlace): string {
  const parts = (p.category_name || '').split(' > ');
  const last = parts[parts.length - 1] || '';
  return last && last !== '음식점' ? last : '음식점';
}

/** 사람이 적는 "서울시", "강원도", "전라북도"도 알아듣는다. 시/도가 아니면 null */
function toProvince(word: string): string | null {
  if (word === '전라북도') return PROVINCE['전북'] ?? null;
  if (Object.values(PROVINCE).includes(word)) return word;
  return PROVINCE[word] ?? (/^..[시도]$/.test(word) ? PROVINCE[word.slice(0, 2)] : undefined) ?? null;
}

export const hasRegion = (address: string) => {
  const [first = '', second] = address.split(' ').filter(Boolean);
  return !!second && toProvince(first) !== null;
};

/** "서울 마포구 망원동 57" → 시/도, 시/군/구, 읍/면/동 */
export function splitAddress(address: string): Pick<RecordRestaurantInput, 'province' | 'city' | 'neighborhood'> {
  const parts = address.split(' ').filter(Boolean);
  return {
    province: toProvince(parts[0] ?? '') || parts[0] || '',
    city: parts[1] || '',
    neighborhood: parts[2] || '',
  };
}

/** 카카오 검색 결과 → 식당 등록 입력값. 주소·좌표 저장은 정리 대상이다 (docs/kakao-data-compliance.md) */
export function toRestaurantInput(p: KakaoPlace): RecordRestaurantInput {
  return {
    name: p.place_name,
    address: p.address_name,
    ...splitAddress(p.address_name),
    category: lastCategory(p),
    latitude: Number(p.y) || undefined,
    longitude: Number(p.x) || undefined,
  };
}

/** 음식점·카페를 이름으로 검색. null = 검색 자체가 실패(도메인 미등록·네트워크), 빈 배열 = 결과 없음 */
export async function searchEateries(query: string, size = 5): Promise<KakaoPlace[] | null> {
  return (await searchEateryPage(query))?.places.slice(0, size) ?? null;
}

/** 한 쪽(15곳)씩 검색한다. null = 검색 자체가 실패 */
export async function searchEateryPage(query: string, page = 1): Promise<{ places: KakaoPlace[]; hasMore: boolean } | null> {
  const maps = await loadKakao();
  if (!maps) return null;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 6000);
    const { OK, ZERO_RESULT } = maps.services.Status;
    new maps.services.Places().keywordSearch(
      query,
      (data, status, pagination) => {
        clearTimeout(timer);
        if (status === ZERO_RESULT) return resolve({ places: [], hasMore: false });
        if (status !== OK) return resolve(null);
        // 카테고리는 한 번에 하나만 지정할 수 있어(둘을 주면 400) 받은 뒤 거른다: FD6 음식점, CE7 카페
        resolve({
          places: data.filter((p) => ['FD6', 'CE7'].includes(p.category_group_code)),
          hasMore: !!pagination?.hasNextPage,
        });
      },
      { page },
    );
  });
}
