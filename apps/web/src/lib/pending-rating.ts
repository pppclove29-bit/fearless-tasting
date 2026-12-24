/** 로그인 전에 매긴 별점을 로그인 뒤로 넘기기 위한 임시 저장 (이 브라우저에만, 하루) */
import type { RecordRestaurantInput } from './api';

const KEY = 'pending_rating';
const TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingRating {
  place: RecordRestaurantInput;
  rating: number;
  source: string;
  savedAt: number;
  /** 방을 이미 만들었으면 재시도할 때 또 만들지 않는다 */
  roomId?: string;
}

export function savePending(value: PendingRating): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadPending(): PendingRating | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PendingRating | null;
    if (!value?.place?.name || !(value.rating >= 1 && value.rating <= 5)) return null;
    if (Date.now() - value.savedAt > TTL_MS) {
      clearPending();
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

export function clearPending(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 저장소를 못 쓰면 지울 것도 없다 */
  }
}
