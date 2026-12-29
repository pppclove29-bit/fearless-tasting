/** 저메추 화면 조각. 메뉴 이름과 한마디는 모르는 사람이 쓴 글이라 반드시 esc로 감싼다 */
import type { Meal, MenuQuestionDetail, MenuQuestionToAnswer, MenuReportReason, MyMenu, MyMenuQuestion } from '@repo/types';
import { foodIcon } from './food-icons';
import { MEALS, mealInfo, withObject } from './meals';
import { esc } from './room-view';

export const MENU_MAX = 12;
export const COMMENT_MAX = 30;

export const REPORT_REASONS: { reason: MenuReportReason; label: string }[] = [
  { reason: 'abuse', label: '욕설이나 비하' },
  { reason: 'sexual', label: '성적인 말' },
  { reason: 'ad', label: '광고나 연락처' },
  { reason: 'nonsense', label: '메뉴가 아닌 말' },
];

const envelope = (mark: string) =>
  `<div class="mn-env"><svg viewBox="0 0 190 136" aria-hidden="true"><rect x="3" y="12" width="184" height="121" rx="16" fill="#ffd98a"/><path d="M6 126l72-58M184 126l-72-58" stroke="#f0bd5c" stroke-width="4" stroke-linecap="round"/><path d="M6 20l78 60a18 18 0 0 0 22 0l78-60a16 16 0 0 0-13-8H19a16 16 0 0 0-13 8z" fill="#ffe7b3"/><circle cx="95" cy="84" r="17" fill="#f04b3a"/>${mark}</svg></div>`;
const CHECK = '<path d="M88 84l5 5 9-10" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
const HEART = '<path d="M95 93c-6-5-9-8-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 4-3 7-9 12z" fill="#fff"/>';

export function agoText(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60000);
  if (minutes < 5) return '방금';
  if (minutes < 60) return `${minutes}분 전에`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}시간 전에` : `${Math.floor(hours / 24)}일 전에`;
}

/** 큰 단추 하나와 작은 단추 넷 */
export function askButtonsHtml(main: Meal): string {
  const m = mealInfo(main);
  return `<button type="button" class="mn-now" data-ask="${m.meal}"><span><b>${m.nick}?</b><small>${m.name} 메뉴 추천받기</small></span>${foodIcon(m.art)}</button>
    <div class="mn-other">${MEALS.filter((x) => x.meal !== main).map((x) => `<button type="button" data-ask="${x.meal}">${x.nick}<small>${x.name}</small></button>`).join('')}</div>`;
}

const row = (art: string, title: string, sub: string, action = '', attr = '') => {
  const inner = `<span class="rv-tile">${foodIcon(art)}</span><span class="rv-text"><b>${esc(title)}</b><span>${esc(sub)}</span></span>${action && `<span class="mn-go">${action}</span>`}`;
  return attr ? `<button type="button" class="rv-row" ${attr}>${inner}</button>` : `<div class="rv-row mn-still">${inner}</div>`;
};

function questionRow(q: MyMenuQuestion): string {
  const m = mealInfo(q.meal);
  const open = `data-open="${esc(q.id)}"`;
  if (q.newCount > 0) return row(m.art, m.nick, `답이 ${q.newCount}개 왔어요`, '열어보기', open);
  if (q.pickedMenu) return row(q.pickedMenu, m.nick, `${withObject(q.pickedMenu)} 먹기로 했어요`, '보기', open);
  if (q.answerCount > 0) return row(m.art, m.nick, `답 ${q.answerCount}개 중에 고르고 있어요`, '보기', open);
  return row(m.art, m.nick, q.isOpen ? '아직 기다리는 중이에요' : '아쉽게도 답을 못 받았어요');
}

/** 묻기 화면에서 단추 아래에 오는 것들 */
export function myMenuHtml(mine: MyMenu): string {
  const limited = mine.limit === 'none' ? '' : `<p class="mn-limit">신고가 여러 번 들어와서 지금은 ${mine.limit === 'all' ? '물어보거나 골라줄' : '골라줄'} 수 없어요. 잘못된 신고라면 <a href="/cs">문의</a>해 주세요.</p>`;
  const waiting = mine.waiting
    ? `<h2>지금 기다리는 사람이 있어요</h2>${row(mealInfo(mine.waiting.meal).art, mealInfo(mine.waiting.meal).nick, `${agoText(mine.waiting.createdAt)} 물었어요`, '골라주기', 'data-act="answer"')}`
    : '';
  const asked = mine.questions.length > 0 ? `<h2>물어본 것</h2>${mine.questions.map(questionRow).join('')}` : '';
  const given = mine.answers.length > 0
    ? `<h2>골라준 것</h2>${mine.answers.map((a) => row(a.menu, a.menu, a.picked ? '누군가 이걸 먹기로 했어요' : `누군가의 ${mealInfo(a.meal).nick}에 답했어요`)).join('')}`
    : '';
  const hasNew = mine.questions.some((q) => q.newCount > 0);
  return limited + (hasNew ? asked + waiting : waiting + asked) + given;
}

const cta = (...buttons: string[]) => `<div class="rv-cta mn-cta">${buttons.join('')}</div>`;
const button = (act: string, label: string, kind = '', attr = '') => `<button type="button" class="rv-btn${kind && ` rv-btn--${kind}`}" data-act="${act}" ${attr}>${label}</button>`;
const middle = (html: string) => `<div class="mn-mid">${html}</div>`;

export const sentHtml = (meal: Meal, canNotify: boolean) =>
  middle(`${envelope(CHECK)}<h1 tabindex="-1">${mealInfo(meal).nick}를 보냈어요</h1><p>최대 세 명이 골라줘요.<br>답은 오늘 올 수도, 내일 올 수도 있어요.</p>`)
  + cta(button('answer', '기다리는 동안 메뉴 골라주기'), canNotify ? button('notify', '답이 오면 알림 받기', 'text') : button('home', '처음으로', 'text'));

export const arrivedHtml = (q: MyMenuQuestion) =>
  middle(`${envelope(HEART)}<h1 tabindex="-1">${mealInfo(q.meal).nick}에 답이 왔어요</h1><p>${agoText(q.createdAt)} 물어본 거예요.</p>`)
  + cta(`<button type="button" class="rv-btn" data-open="${esc(q.id)}">열어보기</button>`);

export function answerFormHtml(q: MenuQuestionToAnswer): string {
  return `<form id="mn-form" class="mn-form" novalidate>
    <h1 tabindex="-1">누군가 ${mealInfo(q.meal).nick}를<br>기다리고 있어요</h1><p>${agoText(q.createdAt)} 물었어요</p>
    <label>메뉴 <small data-count="menu">0/${MENU_MAX}</small><input name="menu" class="mn-menu" maxlength="${MENU_MAX}" placeholder="김치찌개" autocomplete="off" enterkeyhint="next" /></label>
    <label>한마디 <small data-count="comment">안 써도 돼요 · 0/${COMMENT_MAX}</small><input name="comment" class="mn-comment" maxlength="${COMMENT_MAX}" placeholder="예: 비 오잖아요" autocomplete="off" enterkeyhint="send" /></label>
    <p class="mn-hint">한마디는 받는 사람만 보고, 신고되면 운영자도 확인해요. 메뉴 이름은 순위에 쓰여요.</p>
    <p class="mn-error" role="alert"></p>
  </form>${cta('<button type="submit" form="mn-form" class="rv-btn" disabled>보내기</button>', button('skip', '다음 질문 보기', 'text'))}`;
}

export const gaveHtml = (menu: string) =>
  middle(`<p>누군가의 메뉴는</p><h1 class="mn-big" tabindex="-1">${esc(menu)}</h1><p>잘 보냈어요. 누가 받았는지는 비밀이에요.<br>진짜 먹기로 하면 여기에 알려드릴게요.</p>`)
  + cta(button('answer', '다른 사람도 골라주기'), button('home', '그만하기', 'text'));

export const nobodyHtml = (hasSkipped: boolean) =>
  middle(`<h1 tabindex="-1">${hasSkipped ? '더 기다리는 사람이 없어요' : '지금은 기다리는 사람이 없어요'}</h1><p>먼저 물어보면 누군가 골라줄 거예요.</p>`)
  + cta(button('home', '물어보러 가기'));

export const reportedHtml = (q: MenuQuestionDetail) =>
  middle(`<h1 tabindex="-1">신고했어요</h1><p>받은 답은 숨겼어요.${q.isOpen ? '<br>다른 사람의 답을 더 기다릴게요.' : ''}</p>`)
  + (q.isOpen ? cta(button('home', '확인')) : cta(button('again', '다른 사람에게 다시 묻기', '', `data-meal="${q.meal}"`), button('home', '처음으로', 'text')));

export const eatHtml = (menu: string) =>
  middle(`<div class="mn-art">${foodIcon(menu)}</div><h1 tabindex="-1">맛있게 먹어요</h1><p>추천한 사람에게<br>${esc(withObject(menu))} 먹는다고 알려줬어요.</p>`)
  + cta(button('answer', '나도 골라주기'), '<a class="rv-btn rv-btn--text" href="/rooms">먹은 곳 점수 남기기</a>');

/** 받은 답. 하나면 크게, 여럿이면 하나를 고른다 */
export function answersHtml(q: MenuQuestionDetail, justReported = false): string {
  const nick = mealInfo(q.meal).nick;
  if (q.answers.length === 0) return middle(`<h1 tabindex="-1">지금은 볼 답이 없어요</h1><p>${nick}에 온 답이 없거나 신고해서 숨겼어요.</p>`) + cta(button('home', '처음으로'));
  const picked = q.answers.find((a) => a.picked);
  const notes = [justReported && '신고한 답은 숨겼어요.', q.isOpen && !picked && '답이 더 올 수도 있어요.'].filter(Boolean);
  const more = notes.length > 0 ? `<p class="mn-hint" role="status">${notes.join(' ')}</p>` : '';
  const again = !q.isOpen || picked ? button('again', '다른 사람에게 다시 묻기', 'sub', `data-meal="${q.meal}"`) : button('home', '조금 더 기다리기', 'sub');
  const foot = picked ? cta(again) : cta(button('eat', '이걸로 먹을래요', '', q.answers.length > 1 ? 'disabled' : ''), again);
  if (q.answers.length === 1) {
    const [a] = q.answers;
    return `<div class="mn-top"><button type="button" class="mn-report" data-report="${esc(a.id)}">신고</button></div>`
      + middle(`<div class="mn-art">${foodIcon(a.menu)}</div><p>${picked ? '먹기로 한 메뉴' : '누군가의 추천'}</p><h1 class="mn-big" tabindex="-1">${esc(a.menu)}</h1>${a.comment ? `<p class="mn-why">${esc(a.comment)}</p>` : ''}${more}`) + foot;
  }
  return `<div class="mn-list"><h1 tabindex="-1">${picked ? '먹기로 한 메뉴예요' : `${q.answers.length}명이 골라줬어요`}</h1>${picked ? '' : '<p>마음에 드는 걸 하나 골라주세요.</p>'}
    <div class="mn-answers"${picked ? '' : ' role="radiogroup" aria-label="받은 메뉴"'}>${q.answers.map((a) => `<div class="mn-answer${a.picked ? ' is-on' : ''}">
      <label>${picked ? '' : `<input type="radio" name="mn-pick" value="${esc(a.id)}" /><i class="mn-dot" aria-hidden="true"></i>`}<span class="rv-tile">${foodIcon(a.menu)}</span><span class="mn-words"><b>${esc(a.menu)}</b>${a.comment ? `<small>${esc(a.comment)}</small>` : ''}</span></label>
      <button type="button" class="mn-report" data-report="${esc(a.id)}" aria-label="${esc(a.menu)} 신고">신고</button></div>`).join('')}</div>${more}</div>${foot}`;
}
