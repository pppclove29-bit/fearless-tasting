import type { Meal, MenuQuestionDetail, MenuQuestionToAnswer, MenuReportReason, MyMenu, MyMenuQuestion } from '@repo/types';
import { apiFetch } from './api';

const API_BASE = import.meta.env.PUBLIC_API_URL || 'http://localhost:4000';
const KEY = 'menu_key';
/** 다른 페이지에서 "물어보기"를 누르고 넘어올 때 끼니를 잠깐 적어 둔다. 주소에 넣으면 검색 로봇이 열어도 질문이 생긴다 */
const START_KEY = 'menu_start';

/** 로그인하지 않아도 같은 브라우저인 것을 알아보는 랜덤 값 */
function browserKey(): string {
  let key = localStorage.getItem(KEY);
  if (!key) {
    key = crypto.randomUUID();
    localStorage.setItem(KEY, key);
  }
  return key;
}

async function call<T>(path: string, body?: object): Promise<T> {
  const send = () => apiFetch(`${API_BASE}/menu/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Menu-Key': browserKey() },
    body: body && JSON.stringify(body),
  });
  let res = await send();
  // 로그인이 풀렸으면 로그인하지 않은 사람으로 다시 보낸다 (apiFetch가 만료된 토큰을 지운 뒤다)
  if (res.status === 401) res = await send();
  if (!res.ok) {
    const { message } = await res.json().catch(() => ({})) as { message?: string };
    const readable = res.status < 500 && res.status !== 429 && typeof message === 'string';
    throw new Error(readable || /[가-힣]/.test(message ?? '') ? message : '잠시 뒤에 다시 해주세요.');
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const fetchMyMenu = () => call<MyMenu>('me');
export const askMenu = (meal: Meal) => call<MyMenuQuestion>('questions', { meal });
export const openQuestion = (id: string) => call<MenuQuestionDetail>(`questions/${id}/open`, {});
export const nextQuestion = async (skipped: string[]) =>
  (await call<{ question: MenuQuestionToAnswer | null }>(`next?skip=${skipped.join(',')}`)).question;
export const answerQuestion = (id: string, menu: string, comment: string) =>
  call<{ id: string; menu: string }>(`questions/${id}/answer`, { menu, ...(comment && { comment }) });
export const pickAnswer = (id: string) => call<void>(`answers/${id}/pick`, {});
export const reportAnswer = (id: string, reason: MenuReportReason) => call<void>(`answers/${id}/report`, { reason });

/** 저메추 화면으로 가서 바로 할 일. 끼니면 물어보고, 'answer'면 골라준다 */
export type MenuStart = Meal | 'answer';

/** data-menu-start가 있는 링크를 누르면 할 일을 적어 두고 /menu로 간다 */
export function bindMenuStart(root: ParentNode = document): void {
  root.querySelectorAll<HTMLAnchorElement>('[data-menu-start]').forEach((link) => {
    link.addEventListener('click', () => sessionStorage.setItem(START_KEY, link.dataset.menuStart!));
  });
}

export function takeMenuStart(): MenuStart | null {
  const start = sessionStorage.getItem(START_KEY) as MenuStart | null;
  sessionStorage.removeItem(START_KEY);
  return start;
}
