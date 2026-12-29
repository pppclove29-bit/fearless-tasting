/**
 * 로고 원본(아래 mark) 하나에서 파비콘·앱 아이콘·시작 화면·공유 이미지를 모두 만든다.
 *   node brand/make-assets.mjs      (apps/web 에서. Chrome 이 필요하다)
 * 색이나 모양을 바꾸면 이 파일만 고치고 다시 실행한다.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const GREEN = '#17453a';
const CREAM = '#fdf8ec';
const STAR = '#ffc94d';
const RES = 'android/app/src/main/res';

const starPoints = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 === 0 ? 17.5 : 10;
  const a = (i * 36 * Math.PI) / 180;
  return `${(48 + r * Math.sin(a)).toFixed(2)},${(35.5 - r * Math.cos(a)).toFixed(2)}`;
}).join(' ');
/** 그릇에 담긴 별 (96x96 기준) */
const mark = `<clipPath id="s"><path d="M0 0h96v45.5H0z"/></clipPath><polygon clip-path="url(#s)" points="${starPoints}" fill="${STAR}" stroke="${STAR}" stroke-width="9" stroke-linejoin="round"/><path fill="${CREAM}" d="M16 50h64a3 3 0 0 1 3 3.2C81.800 66 73.500 74.500 62.500 77.500V80a3 3 0 0 1-3 3h-23a3 3 0 0 1-3-3v-2.500C22.500 74.500 14.200 66 13 53.200a3 3 0 0 1 3-3.200z"/>`;
const svg = (body, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"${attrs}>${body}</svg>`;
const tile = (rx) => svg(`<rect width="96" height="96" rx="${rx}" fill="${GREEN}"/>${mark}`);
const bare = svg(`<g transform="translate(48 48) scale(.88) translate(-48 -48)">${mark}</g>`);

const jobs = [];
/** svg 를 w×h 캔버스 가운데에 size 크기로 그린다 */
const add = (file, image, w, h = w, size = w, bg = null) => jobs.push({ file, image, w, h, size, bg });

for (const n of [16, 32, 48]) add(`ico:${n}`, tile(20), n);
// 192 는 애플 터치 아이콘도 겸하고, 512 는 maskable 도 겸한다 (둥근 모서리는 기기가 알아서 자른다)
add('public/icons/icon-192.png', tile(0), 192);
add('public/icons/icon-512.png', tile(0), 512);
add('../../docs/store-assets/icon-512.png', tile(0), 512);
for (const [d, k] of Object.entries({ ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  add(`${RES}/mipmap-${d}/ic_launcher.png`, tile(20), 48 * k);
  add(`${RES}/mipmap-${d}/ic_launcher_round.png`, tile(48), 48 * k);
  add(`${RES}/mipmap-${d}/ic_launcher_foreground.png`, bare, 108 * k);
}
const SCREENS = { ldpi: [240, 320], mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
for (const [night, bg] of [['', '#f7f8fa'], ['-night', '#121214']]) {
  for (const [d, [w, h]] of Object.entries(SCREENS)) {
    add(`${RES}/drawable-port${night}-${d}/splash.png`, tile(20), w, h, Math.round(w * 0.24), bg);
    add(`${RES}/drawable-land${night}-${d}/splash.png`, tile(20), h, w, Math.round(w * 0.24), bg);
  }
}
add(`${RES}/drawable/splash.png`, tile(20), 320, 480, 77, '#f7f8fa');
add(`${RES}/drawable-night/splash.png`, tile(20), 320, 240, 58, '#121214');

const dir = mkdtempSync(join(tmpdir(), 'brand-'));
const chrome = (...args) =>
  execFileSync(CHROME, ['--headless=new', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${join(dir, 'profile')}`, ...args], {
    maxBuffer: 1 << 28,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).toString();

const page = `<!doctype html><meta charset="utf-8"><body><script>
const jobs = ${JSON.stringify(jobs)};
(async () => {
  for (const j of jobs) {
    const img = new Image();
    img.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(j.image.replace('<svg ', '<svg width="' + j.size + '" height="' + j.size + '" '));
    await img.decode();
    const c = document.createElement('canvas');
    c.width = j.w; c.height = j.h;
    const x = c.getContext('2d');
    if (j.bg) { x.fillStyle = j.bg; x.fillRect(0, 0, j.w, j.h); }
    x.drawImage(img, Math.round((j.w - j.size) / 2), Math.round((j.h - j.size) / 2), j.size, j.size);
    const p = document.createElement('p');
    p.textContent = c.toDataURL('image/png').split(',')[1];
    document.body.append(p);
  }
})();
</script>`;
writeFileSync(join(dir, 'icons.html'), page);
const pngs = [...chrome('--virtual-time-budget=20000', '--dump-dom', `file://${join(dir, 'icons.html')}`).matchAll(/<p>([^<]+)<\/p>/g)].map((m) =>
  Buffer.from(m[1], 'base64'),
);
if (pngs.length !== jobs.length) throw new Error(`${jobs.length}개 중 ${pngs.length}개만 만들어졌다`);

const ico = [];
jobs.forEach((j, i) => (j.file.startsWith('ico:') ? ico.push([j.w, pngs[i]]) : writeFileSync(j.file, pngs[i])));
// favicon.ico: PNG 를 그대로 담는 ICO
const head = Buffer.alloc(6 + 16 * ico.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(ico.length, 4);
let offset = head.length;
ico.forEach(([n, png], i) => {
  const e = 6 + 16 * i;
  head[e] = n;
  head[e + 1] = n;
  head.writeUInt16LE(1, e + 4);
  head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(png.length, e + 8);
  head.writeUInt32LE(offset, e + 12);
  offset += png.length;
});
writeFileSync('public/favicon.ico', Buffer.concat([head, ...ico.map(([, p]) => p)]));
writeFileSync('public/favicon.svg', `${tile(20)}\n`);

const star = (on) => `<svg viewBox="0 0 24 24" fill="${on ? '#f5a623' : '#e3e6e4'}"><path d="M12 2l3.100 6.300 6.900 1-5 4.900 1.200 6.800L12 17.800 5.800 21 7 14.200 2 9.300l6.900-1z"/></svg>`;
const row = (name, n) => `<div class="r"><span>${name}</span><i>${[1, 2, 3, 4, 5].map((k) => star(k <= n)).join('')}</i><b>${n}</b></div>`;
const card = (w, h, zoom) => `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}body{width:${w}px;height:${h}px;overflow:hidden;background:${GREEN}}
main{zoom:${zoom};width:1200px;height:${h / zoom}px;color:${CREAM};font-family:Pretendard,'Noto Sans KR','Apple SD Gothic Neo',sans-serif;letter-spacing:-.03em;display:flex;align-items:center;justify-content:space-between;padding:0 88px}
.n{display:flex;align-items:center;gap:14px;font-size:34px;font-weight:700}.n svg{width:76px;height:76px;margin-left:-8px}
h1{font-size:80px;line-height:1.24;margin-top:30px;font-weight:800}h1 em{font-style:normal;color:${STAR}}
.c{width:420px;background:#fff;color:#1b1e24;border-radius:36px;padding:38px 36px 24px}.c h2{font-size:34px}.c p{font-size:23px;color:#5d6570;margin:4px 0 20px}
.r{display:flex;align-items:center;height:80px;font-size:27px;font-weight:600;border-top:2px solid #eef0f1}.r i{margin-left:auto;display:flex;gap:3px}.r svg{width:29px;height:29px}.r b{width:44px;text-align:right;font-size:36px}
</style><main><div><div class="n">${svg(mark)}무모한 시식가</div><h1>같이 먹은 맛집,<br><em>별점은 각자</em></h1></div>
<div class="c"><h2>골목 냉면집</h2><p>2점 차이 나요</p>${row('지우', 5)}${row('민호', 3)}</div></main>`;
// 공유 이미지와 Play 스토어 그래픽 이미지
for (const [file, w, h, zoom] of [
  ['public/og-image.png', 1200, 630, 1],
  ['../../docs/store-assets/feature-graphic-1024x500.png', 1024, 500, 1024 / 1200],
]) {
  writeFileSync(join(dir, 'card.html'), card(w, h, zoom));
  chrome(`--window-size=${w},${h}`, `--screenshot=${join(process.cwd(), file)}`, `file://${join(dir, 'card.html')}`);
}
rmSync(dir, { recursive: true, force: true });
console.log(`이미지 ${jobs.length - ico.length + 4}개를 만들었다`);
