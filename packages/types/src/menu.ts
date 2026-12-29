/** 끼니: 아메추, 점메추, 저메추, 간메추, 야메추 */
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'night';

/** 신고가 쌓였을 때의 제한. answer = 답할 수 없음, all = 묻지도 답하지도 못함 */
export type MenuLimit = 'none' | 'answer' | 'all';

export type MenuReportReason = 'abuse' | 'sexual' | 'ad' | 'nonsense';

export interface MenuAnswerView {
  id: string;
  menu: string;
  comment: string | null;
  picked: boolean;
}

/** 목록에 보이는 내 질문. 답의 내용은 열어볼 때만 내려온다 */
export interface MyMenuQuestion {
  id: string;
  meal: Meal;
  createdAt: string;
  /** 아직 답을 더 받을 수 있는지 */
  isOpen: boolean;
  answerCount: number;
  /** 아직 열어보지 않은 답의 수 */
  newCount: number;
  pickedMenu: string | null;
}

export interface MenuQuestionDetail extends MyMenuQuestion {
  answers: MenuAnswerView[];
}

export interface MyMenuAnswer {
  id: string;
  meal: Meal;
  menu: string;
  picked: boolean;
  createdAt: string;
}

/** 내가 골라줄 질문. 누가 물었는지는 알려주지 않는다 */
export interface MenuQuestionToAnswer {
  id: string;
  meal: Meal;
  createdAt: string;
}

export interface MyMenu {
  limit: MenuLimit;
  questions: MyMenuQuestion[];
  answers: MyMenuAnswer[];
  /** 가장 오래 기다린 질문의 끼니 (없으면 null) */
  waiting: { meal: Meal; createdAt: string } | null;
}

export interface MenuRankingItem {
  menu: string;
  /** 고른 사람 수 (답한 횟수가 아니다) */
  count: number;
}

export interface MenuReportItem {
  id: string;
  status: 'open' | 'kept' | 'dismissed';
  reason: MenuReportReason;
  createdAt: string;
  menu: string;
  comment: string | null;
  meal: Meal;
  answerer: { id: string; limit: MenuLimit; limitLocked: boolean; reportedBy: number };
  reporter: { id: string; reportMuted: boolean; sent: number; dismissed: number };
}
