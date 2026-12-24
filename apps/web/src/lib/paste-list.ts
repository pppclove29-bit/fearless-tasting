/**
 * 붙여넣은 텍스트에서 식당 이름만 뽑는다 (순수 함수).
 * 메모장·단톡방·엑셀·지도 앱 공유 텍스트를 대상으로 한다.
 * 주소·링크는 버린다: 카카오 정책상 주소·좌표를 저장할 수 없고(docs/kakao-data-compliance.md),
 * 틀리게 뽑힌 이름은 미리보기에서 사용자가 지운다.
 */
export const MAX_PASTE_ITEMS = 100;
const MAX_NAME_LENGTH = 100;

const HEADER = /^(번호|no\.?|식당|식당명|식당 ?이름|상호|상호명|가게|가게명|가게 ?이름|이름|장소|장소명|맛집|맛집 ?리스트|맛집 ?목록|name)$/i;
// '서울 성동구 …', '경기 …로 12' 는 주소. '부산 밀면'처럼 지역명으로 시작하는 가게 이름은 살린다
const REGION =
  /^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|충청[남북]도|전라[남북]도|경상[남북]도)(특별자치시|특별자치도|특별시|광역시|도|시)?\s+(\S+[시군구](\s|$)|.*\S(로|길|동|읍|면|리)\s*\d)/;
const ROAD = /^\S+(로|길|동|읍|면|리)\s*\d+(-\d+)?(번지|번길|길|,|\s|$)/;
const PHONE = /^\+?[\d\s()-]{8,}$/;

function cleanLine(line: string): string {
  // 엑셀·시트는 탭으로 열이 나뉜다 → 번호 열을 건너뛴 첫 열이 이름
  const cell = line.split('\t').map((c) => c.trim()).find((c) => c && !/^\d+$/.test(c)) ?? '';
  return cell
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/^\[(카카오맵|네이버 ?지도|네이버지도)\]\s*/, '')
    .replace(/^[-–—•·*▪◦✔✓☑□■◆▶>]+\s*/, '')
    .replace(/^\(?\d{1,3}[.)]\s+/, '')
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isName(text: string): boolean {
  if (!text || text.length > MAX_NAME_LENGTH) return false;
  if (!/[\p{L}\p{N}]/u.test(text)) return false;
  return !HEADER.test(text) && !REGION.test(text) && !ROAD.test(text) && !PHONE.test(text);
}

export function parsePlaceNames(text: string): string[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  // 한 줄에 쉼표로 적은 경우만 쉼표로 나눈다. 여러 줄이면 쉼표 뒤는 메모일 때가 많다
  const parts = lines.length === 1 && !lines[0].includes('\t') ? lines[0].split(/[,，]/) : lines;
  const seen = new Set<string>();
  const names: string[] = [];
  for (const part of parts) {
    const name = cleanLine(part);
    const key = name.replace(/\s+/g, '').toLowerCase();
    if (!isName(name) || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length === MAX_PASTE_ITEMS) break;
  }
  return names;
}

// ── 로그인 전후로 목록을 들고 가기 위한 임시 저장 (이 브라우저에만) ──

const KEY = 'pending_place_list';
const TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingList {
  names: string[];
  source: string;
  savedAt: number;
  /** 방을 이미 만들었으면 재시도할 때 또 만들지 않는다 */
  roomId?: string;
}

export function savePending(list: PendingList): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function loadPending(): PendingList | null {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PendingList | null;
    if (!list || !Array.isArray(list.names) || list.names.length === 0) return null;
    if (Date.now() - list.savedAt > TTL_MS) {
      clearPending();
      return null;
    }
    return list;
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
