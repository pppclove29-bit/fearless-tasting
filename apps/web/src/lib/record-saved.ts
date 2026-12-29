/** 식당 추가에서 저장한 기록을 방 화면으로 넘긴다. 방에서 "저장했어요" 시트를 한 번 띄우는 데 쓴다 */
const KEY = 'record_saved';

export interface SavedRecord {
  roomId: string;
  visitId: string;
  name: string;
  rating: number;
}

export function keepSaved(record: SavedRecord): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    /* 저장소를 못 쓰면 시트만 안 뜬다. 기록은 이미 저장됐다 */
  }
}

export function takeSaved(roomId: string): SavedRecord | null {
  try {
    const record = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as SavedRecord | null;
    sessionStorage.removeItem(KEY);
    return record?.roomId === roomId ? record : null;
  } catch {
    return null;
  }
}
