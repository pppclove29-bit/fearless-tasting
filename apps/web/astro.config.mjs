import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import cloudflare from '@astrojs/cloudflare';
import { MENU_PATHS } from './src/lib/menu-paths.mjs';
import { GUIDE_DATES } from './src/lib/guide-dates.mjs';

// 배포를 구분하는 값. 열어둔 화면이 예전 버전인지 알아보는 데 쓴다 (BaseLayout)
const BUILD_ID = (process.env.CF_PAGES_COMMIT_SHA || String(Date.now())).slice(0, 13);

const SITE = process.env.SITE_URL || 'http://localhost:4321';

export default defineConfig({
  vite: { define: { __BUILD_ID__: JSON.stringify(BUILD_ID) } },
  site: SITE,
  trailingSlash: 'never',
  // 디렉터리 형식(about/index.html)으로 내보내면 Cloudflare Pages가 /about → /about/ 로
  // 308 리다이렉트한다. sitemap·canonical은 슬래시 없는 URL을 쓰므로 신호가 어긋나고,
  // Search Console에 "리디렉션이 포함된 페이지"로 잡힌다. 파일 형식(about.html)이면
  // /about 이 그대로 200 이다.
  build: { format: 'file' },
  adapter: cloudflare(),
  integrations: [
    sitemap({
      // 요청할 때 만드는 페이지는 빌드가 알지 못해 직접 넣는다
      customPages: MENU_PATHS.map((path) => new URL(path, SITE).href),
      filter: (page) => {
        const path = new URL(page).pathname;
        if (path === '/rooms/public') return true;
        // 진입점을 숨긴 기능 페이지는 noindex 라 사이트맵에서도 뺀다 (src/lib/features.ts).
        // /discover 는 추천 데이터가 쌓이면 스스로 색인 허용으로 바뀌지만, 빌드 시점엔 알 수 없어 일단 제외.
        if (['/community', '/rankings', '/discover'].includes(path) || path.startsWith('/community/')) return false;
        return (
          !path.startsWith('/admin') &&
          !path.startsWith('/login') &&
          !path.startsWith('/room') &&
          !path.startsWith('/rooms') &&
          !path.startsWith('/profile') &&
          !path.startsWith('/join') &&
          !path.startsWith('/404') &&
          !path.startsWith('/map') &&
          !path.startsWith('/privacy') &&
          !path.startsWith('/cs') &&
          !path.startsWith('/start')
        );
      },
      serialize: (item) => {
        const url = item.url;
        const guide = GUIDE_DATES[new URL(url).pathname];
        if (guide) item.lastmod = guide.modified;
        if (url.endsWith('/') || url.endsWith('/about')) {
          item.priority = 1.0;
          item.changefreq = 'weekly';
        } else if (url.includes('/use/') || url.includes('/menu')) {
          item.priority = 0.9;
          item.changefreq = 'weekly';
        } else if (url.includes('/discover') || url.includes('/rankings')) {
          item.priority = 0.8;
          item.changefreq = 'daily';
        } else {
          item.priority = 0.5;
          item.changefreq = 'monthly';
        }
        return item;
      },
    }),
  ],
});
