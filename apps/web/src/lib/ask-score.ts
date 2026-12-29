/** "친구에게 점수 물어보기": 한 방문의 점수를 모으는 링크와 공유 */
import type { VisitScores } from '@repo/types';
import { shareNative, shareOrigin } from './native';
import { trackEvent } from './analytics';

/** 별점만 받았으므로 재방문 의사는 별점에서 정한다 (기본값 "또 가고 싶어요"가 낮은 별점에 붙지 않게) */
export function revisitFrom(rating: number): number {
  return Math.min(5, Math.max(1, Math.round(rating)));
}

export function scorePath(roomId: string, visitId: string): string {
  return `/room/score?roomId=${encodeURIComponent(roomId)}&visit=${encodeURIComponent(visitId)}`;
}

function askLink(inviteCode: string, visitId: string): string {
  return `${shareOrigin()}/join?code=${encodeURIComponent(inviteCode)}&visit=${encodeURIComponent(visitId)}`;
}

/** 내 점수는 메시지에 넣지 않는다. 보고 따라 매기면 비교하는 재미가 없다 */
const askTitle = (data: VisitScores) => `${data.restaurant.name}, 몇 점이었어?`;
const ASK_TEXT = '점수를 남기면 내 점수도 볼 수 있어';

export async function copyAsk(data: VisitScores, visitId: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(`${askTitle(data)}\n${ASK_TEXT}\n\n${askLink(data.room.inviteCode, visitId)}`);
  } catch {
    return false;
  }
  trackEvent('score_asked', { method: 'copy_link', member_count: data.room.memberCount });
  return true;
}

/** 카카오톡(앱은 공유 시트)으로 물어본다. 공유 창을 열지 못하면 false */
export async function sendAsk(data: VisitScores, visitId: string): Promise<boolean> {
  const url = askLink(data.room.inviteCode, visitId);
  if (await shareNative({ title: askTitle(data), text: `${askTitle(data)}\n${ASK_TEXT}`, url })) {
    trackEvent('score_asked', { method: 'native_share', member_count: data.room.memberCount });
    return true;
  }
  const kakao = (window as unknown as { Kakao?: {
    isInitialized: () => boolean;
    init: (key: string) => void;
    Share?: { sendDefault: (options: object) => void };
  } }).Kakao;
  if (!kakao) return false;
  try {
    const key = document.querySelector<HTMLMetaElement>('meta[name="kakao-app-key"]')?.content;
    if (!kakao.isInitialized() && key) kakao.init(key);
    if (!kakao.Share) return false;
    const link = { webUrl: url, mobileWebUrl: url };
    kakao.Share.sendDefault({
      objectType: 'feed',
      content: { title: askTitle(data), description: ASK_TEXT, imageUrl: `${shareOrigin()}/og-image.png?v=2`, link },
      buttons: [{ title: '점수 남기기', link }],
    });
  } catch {
    return false;
  }
  trackEvent('score_asked', { method: 'kakao', member_count: data.room.memberCount });
  return true;
}
