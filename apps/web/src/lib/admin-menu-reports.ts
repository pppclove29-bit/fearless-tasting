/** 관리자: 저메추 신고 목록. 신고를 확인하고 이용 제한을 바꾼다 */
import { formatDate } from '@repo/utils';
import type { MenuLimit, MenuReportItem } from '@repo/types';
import { apiFetch, showToast } from './api';
import { mealInfo } from './meals';
import { REPORT_REASONS } from './menu-view';
import { esc } from './room-view';

const BASE = `${import.meta.env.PUBLIC_API_URL || 'http://localhost:4000'}/admin/menu`;
const STATUS: Record<MenuReportItem['status'], string> = { open: '확인 전', kept: '문제 있음', dismissed: '문제 없음' };
const LIMITS: Record<MenuLimit, string> = { none: '제한 없음', answer: '답하기 막기', all: '묻기와 답하기 막기' };

async function patch(path: string, body: object): Promise<void> {
  const res = await apiFetch(`${BASE}/${path}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('저장하지 못했습니다.');
}

function limitOptions({ limit, limitLocked }: MenuReportItem['answerer']): string {
  const options = (Object.keys(LIMITS) as MenuLimit[])
    .map((key) => `<option value="${key}"${limitLocked && limit === key ? ' selected' : ''}>${LIMITS[key]}</option>`);
  return `<option value="auto"${limitLocked ? '' : ' selected'}>자동 (지금: ${LIMITS[limit]})</option>${options.join('')}`;
}

function cardHtml(r: MenuReportItem): string {
  const reason = REPORT_REASONS.find((x) => x.reason === r.reason)?.label ?? r.reason;
  const button = (status: 'kept' | 'dismissed') =>
    `<button type="button" class="btn-outline-sm" data-review="${status}" data-id="${r.id}"${r.status === status ? ' disabled' : ''}>${STATUS[status]}</button>`;
  return `<div class="inquiry-card">
    <div class="inquiry-header"><span class="inquiry-category">${reason} · ${STATUS[r.status]}</span><span class="inquiry-date">${formatDate(r.createdAt)}</span></div>
    <div class="inquiry-subject">${esc(r.menu)}</div>
    ${r.comment ? `<div class="inquiry-content">${esc(r.comment)}</div>` : ''}
    <div class="inquiry-meta">${mealInfo(r.meal).nick}에 온 답</div>
    <p style="margin:0.75rem 0;display:flex;gap:0.5rem">${button('kept')}${button('dismissed')}</p>
    <div class="mr-who"><b>답한 사람</b>${r.answerer.reportedBy}명이 신고${r.answerer.limit === 'none' ? '' : ` · ${LIMITS[r.answerer.limit]}`}
      <label>이용 제한 <select data-user="${r.answerer.id}">${limitOptions(r.answerer)}</select></label></div>
    <div class="mr-who"><b>신고한 사람</b>모두 ${r.reporter.sent}번 신고, 문제 없던 신고 ${r.reporter.dismissed}번${r.reporter.reportMuted ? ' · 신고 반영 안 함' : ''}
      <label><input type="checkbox" data-mute="${r.reporter.id}"${r.reporter.reportMuted ? ' checked' : ''} /> 신고를 제한에 반영하지 않기</label></div>
  </div>`;
}

export function initMenuReports(panel: HTMLElement): void {
  async function load() {
    const res = await apiFetch(`${BASE}/reports`);
    if (!res.ok) {
      panel.innerHTML = '<p class="empty-msg">신고 목록을 불러오지 못했습니다.</p>';
      return;
    }
    const reports = await res.json() as MenuReportItem[];
    const waiting = reports.filter((r) => r.status === 'open').length;
    panel.innerHTML = reports.length === 0
      ? '<p class="empty-msg">신고가 없습니다.</p>'
      : `<p class="inquiry-meta">확인할 신고 ${waiting}건. 3명이 신고하면 답하기가, 5명이 신고하면 묻기도 자동으로 막힙니다.</p>${reports.map(cardHtml).join('')}`;
  }

  async function save(path: string, body: object) {
    try {
      await patch(path, body);
    } catch (err) {
      showToast((err as Error).message);
    }
    await load();
  }

  panel.innerHTML = '<p class="empty-msg">로딩 중...</p>';
  panel.addEventListener('click', (e) => {
    const { id, review } = (e.target as HTMLElement).closest<HTMLElement>('[data-review]')?.dataset ?? {};
    if (id) save(`reports/${id}`, { status: review });
  });
  panel.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    if (el.dataset.user) save(`users/${el.dataset.user}`, { limit: el.value });
    else if (el.dataset.mute) save(`users/${el.dataset.mute}`, { reportMuted: (el as HTMLInputElement).checked });
  });
  load();
}
