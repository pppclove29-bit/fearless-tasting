/** 반 점까지 고르는 별점 입력. 손가락·마우스는 별 위 위치로, 키보드는 숨은 range 입력으로 고른다 */
import { esc } from './room-view';

const STAR = 'M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.27 5.82 22 7 14.14l-5-4.87 6.91-1.01L12 2z';
const row = `<svg viewBox="0 0 120 24" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<path transform="translate(${i * 24})" d="${STAR}"/>`).join('')}</svg>`;

/** guides가 있으면 고른 점수에 맞는 한마디를 아래에 보여준다. optional이면 같은 점수를 다시 눌러 지운다. empty는 아직 안 골랐을 때 숫자 자리에 보여줄 말. 값이 바뀌면 starchange 이벤트를 낸다 */
export function starInputHtml(name: string, label: string, value: number, opts: { optional?: boolean; guides?: string[]; empty?: string } = {}): string {
  return `
    <div class="si${opts.optional ? ' si--small' : ''}" data-stars="${name}"${opts.optional ? ' data-optional' : ''} data-empty="${esc(opts.empty ?? '–')}" data-guides="${esc(JSON.stringify(opts.guides ?? []))}">
      <span class="si-label">${label}</span>
      <span class="si-stars">${row}<span class="si-on">${row}</span><input type="range" min="0" max="5" step="0.5" value="${value}" aria-label="${label} 별점" /></span>
      <output class="si-num"></output>
      <span class="si-guide"></span>
    </div>`;
}

export function bindStarInputs(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-stars]'))) {
    const input = el.querySelector('input')!;
    const track = el.querySelector<HTMLElement>('.si-stars')!;
    const optional = 'optional' in el.dataset;
    const guides = JSON.parse(el.dataset.guides || '[]') as string[];
    const paint = () => {
      const value = Number(input.value);
      el.querySelector<HTMLElement>('.si-on')!.style.width = `${value * 20}%`;
      el.querySelector('output')!.textContent = value > 0 ? String(value) : el.dataset.empty ?? '';
      el.classList.toggle('is-empty', value === 0);
      el.querySelector('.si-guide')!.textContent = guides[Math.ceil(value) - 1] ?? '';
      input.setAttribute('aria-valuetext', value > 0 ? `${value}점` : '아직 안 골랐어요');
      el.dispatchEvent(new CustomEvent('starchange', { bubbles: true }));
    };
    const set = (value: number) => {
      input.value = String(value);
      paint();
    };
    const at = (e: PointerEvent) => {
      const box = track.getBoundingClientRect();
      return Math.min(5, Math.max(0.5, Math.ceil(((e.clientX - box.left) / box.width) * 10) / 2));
    };
    let before = 0;
    let moved = false;
    track.addEventListener('pointerdown', (e) => {
      before = Number(input.value);
      moved = false;
      track.setPointerCapture(e.pointerId);
      set(at(e));
    });
    track.addEventListener('pointermove', (e) => {
      if (!track.hasPointerCapture(e.pointerId) || at(e) === Number(input.value)) return;
      moved = true;
      set(at(e));
    });
    track.addEventListener('pointerup', (e) => {
      if (optional && !moved && at(e) === before) set(0);
    });
    // 화면을 위아래로 넘기려던 손짓이면 고른 것을 되돌린다
    track.addEventListener('pointercancel', () => set(before));
    input.addEventListener('input', () => {
      if (!optional && Number(input.value) === 0) input.value = '0.5';
      paint();
    });
    paint();
  }
}

export function starValue(root: HTMLElement, name: string): number {
  return Number(root.querySelector<HTMLInputElement>(`[data-stars="${name}"] input`)?.value ?? 0);
}
