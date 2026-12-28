/** 로그인 전에 매긴 별점을 로그인 뒤로 넘기기 위한 임시 저장 (이 브라우저에만, 하루) */
import type { RecordRestaurantInput } from './api';

const KEY = 'pending_rating';
const TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingRating {
  place: RecordRestaurantInput;
  rating: number;
  /** 먹은 날 (YYYY-MM-DD) */
  visitedAt?: string;
  /** 저장 요청 ID. 다시 시도해도 같은 기록이 두 번 저장되지 않게 한다 */
  requestId?: string;
  source: string;
  savedAt: number;
  /** 저장할 방. 재시도할 때 방을 또 만들거나 다른 방에 저장하지 않게 한다 */
  roomId?: string;
}

/** 오늘 날짜 (이 기기 시간대, YYYY-MM-DD) */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
