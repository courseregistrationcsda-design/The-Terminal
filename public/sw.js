const CACHE_NAME = 'the-terminal-network-v2';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(Promise.resolve());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const isNavigation = request.mode === 'navigate';
  const isNextRequest = url.pathname.startsWith('/_next/');
  const isApiRequest = url.pathname.startsWith('/api/');
  const acceptsHtml = request.headers.get('accept')?.includes('text/html') || false;
  if (!isNavigation && !isNextRequest && !isApiRequest && !acceptsHtml) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request, { cache: 'no-store' });
      if (response.ok && !isApiRequest && (isNavigation || url.pathname.startsWith('/_next/static/'))) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (isNavigation) {
        const shell = await caches.match('/');
        if (shell) return shell;
      }
      return new Response(JSON.stringify({ error: 'Offline and no cached response is available.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  })());
});
