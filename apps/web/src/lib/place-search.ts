/** 식당 추가의 가게 찾기: 카카오와 네이버 결과를 한 목록으로 합치고, 우리 방에 이미 있는 곳을 가려낸다 */
import type { RoomRestaurantInfo } from '@repo/types';
import { searchNaverPlaces } from './api';
import type { NaverPlaceResult, RecordRestaurantInput } from './api';
import { searchEateryPage, splitAddress, toRestaurantInput } from './kakao-places';

type Place = Pick<RecordRestaurantInput, 'name' | 'address'> & { latitude?: number | null; longitude?: number | null };

const NAVER_PAGE_SIZE = 5;
const NEAR_METERS = 150;

/** 띄어쓰기와 기호 차이는 같은 이름으로 본다 */
export const plain = (text: string) => text.replace(/[\s()[\]·.,'"&-]/g, '').toLowerCase();
/** 주소에서 동네 뒤에 처음 나오는 번지 ("망원동 57-1 2층" → "57-1") */
const lotNumber = (address: string) => address.split(' ').slice(3).join(' ').match(/\d+(-\d+)?/)?.[0];

function metersBetween(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const x = (b.longitude! - a.longitude!) * rad * Math.cos(((a.latitude! + b.latitude!) / 2) * rad);
  const y = (b.latitude! - a.latitude!) * rad;
  return Math.hypot(x, y) * 6371000;
}

/** 이름과 번지가 같거나, 이름이 같고 바로 옆이면 같은 가게다. 번지가 다른 같은 동네의 지점은 합치지 않는다 */
export function isSamePlace(a: Place, b: Place): boolean {
  if (plain(a.name) !== plain(b.name)) return false;
  const [areaA, areaB] = [splitAddress(a.address), splitAddress(b.address)];
  const sameArea = areaA.province === areaB.province && areaA.city === areaB.city && areaA.neighborhood === areaB.neighborhood;
  const [lotA, lotB] = [lotNumber(a.address), lotNumber(b.address)];
  if (sameArea && lotA && lotA === lotB) return true;
  if (a.latitude && a.longitude && b.latitude && b.longitude) return metersBetween(a, b) < NEAR_METERS;
  return sameArea && (!lotA || !lotB);
}

function fromNaver(p: NaverPlaceResult): RecordRestaurantInput {
  // 지번 주소를 먼저 쓴다. 도로명으로 저장하면 동네가 "연희로"처럼 길 이름이 된다
  const address = p.address || p.roadAddress;
  return { name: p.name, address, ...splitAddress(address), category: (p.category.split('>').pop() || '기타').trim() };
}

export interface SearchPage {
  places: RecordRestaurantInput[];
  hasMore: boolean;
  /** 결과가 없는 게 아니라 검색을 못 한 것 */
  failed: boolean;
  /** 네이버 결과만 있고 카카오 검색은 못 한 것 */
  partial: boolean;
}

export async function searchPlaces(query: string, page = 1): Promise<SearchPage> {
  const [kakao, naver] = await Promise.all([
    searchEateryPage(query, page),
    searchNaverPlaces(query, (page - 1) * NAVER_PAGE_SIZE + 1),
  ]);
  const fromKakao = (kakao?.places ?? []).map(toRestaurantInput);
  const rest = naver.items.map(fromNaver).filter((p) => !fromKakao.some((k) => isSamePlace(k, p)));
  return {
    places: [...fromKakao, ...rest],
    hasMore: !!kakao?.hasMore || naver.hasMore,
    failed: kakao === null && naver.items.length === 0,
    partial: kakao === null && naver.items.length > 0,
  };
}

/** 검색어나 검색 결과와 맞는, 우리 방에 이미 있는 곳 */
export function findOwned(owned: RoomRestaurantInfo[], query: string, found: RecordRestaurantInput[]): RoomRestaurantInfo[] {
  const q = plain(query);
  return owned.filter((r) => plain(r.name).includes(q) || found.some((p) => isSamePlace(r, p)));
}
