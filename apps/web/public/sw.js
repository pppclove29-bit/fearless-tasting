const CACHE_NAME = 'fearless-tasting-v10';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(['/'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // API 요청은 캐시하지 않음
  if (request.url.includes('/api/') || request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  // favicon, manifest, icons: 항상 네트워크 우선 + 캐시 갱신
  if (request.url.includes('favicon') || request.url.includes('manifest') || request.url.includes('/icons/')) {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      }).catch(() => caches.match(request))
    );
    return;
  }

  // 화면(HTML) 요청: 항상 네트워크. 저장해 둔 화면을 먼저 주면 배포 뒤 예전 화면과 새 코드가 섞여 깨진다.
  // 페이지 안의 링크 이동은 Astro 라우터가 fetch로 받아 mode가 'navigate'가 아니므로 여기 걸리지 않고
  // 아래로 내려간다. 그래서 아래에서도 이름에 버전이 들어간 파일 말고는 저장하지 않는다.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then((response) => {
        // 오프라인일 때 보여줄 첫 화면을 최신으로 유지한다
        if (response.ok && !response.redirected && new URL(request.url).pathname === '/') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/', clone));
        }
        return response;
      }).catch(() => caches.match('/').then((cached) => cached || Response.error()))
    );
    return;
  }

  // 빌드 파일(/_astro/)은 내용이 바뀌면 이름도 바뀌므로 저장해 둔 것을 그대로 쓴다. 나머지는 브라우저에 맡긴다
  if (!new URL(request.url).pathname.startsWith('/_astro/')) return;
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
      }
      return response;
    }))
  );
});

// ─── FCM 푸시 알림 ───

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: '무모한 시식가', body: event.data.text() } };
  }

  const { title, body } = payload.notification || {};
  const data = payload.data || {};

  event.waitUntil(
    self.registration.showNotification(title || '무모한 시식가', {
      body: body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: 'fearless-' + (data.roomId || 'general'),
      data,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const rawUrl = data.link || '/';
  // iOS Safari PWA 등 일부 환경은 clients.openWindow에 상대경로를 주면
  // 빈 페이지 / 에러 페이지로 빠지는 경우가 있어 SW scope 기준 절대 URL로 정규화.
  let url;
  try {
    url = new URL(rawUrl, self.registration.scope).toString();
  } catch {
    url = self.registration.scope;
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url === url && 'focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
