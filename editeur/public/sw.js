// Garde sur l'appareil une petite page à montrer quand la machine est éteinte. Rien d'autre n'est gardé.
const CACHE = 'naticod-hors-ligne';
const FILES = ['/hors-ligne.html', '/hors-ligne.js'];
const keep = async () => (await caches.open(CACHE)).addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));

addEventListener('install', (e) => { skipWaiting(); e.waitUntil(keep()); });
addEventListener('activate', (e) => e.waitUntil(clients.claim()));

async function open(request) {
  const saved = await caches.match('/hors-ligne.html');
  if (!saved) return fetch(request);
  // Une machine éteinte ne refuse pas : elle ne répond jamais. On n'attend donc pas longtemps.
  const late = new Promise((done) => { setTimeout(done, 4000); });
  const answer = await Promise.race([fetch(request).catch(() => null), late]);
  return answer && answer.status < 500 ? answer : saved;
}

addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.mode === 'navigate' && url.pathname === '/') {
    const page = open(e.request);
    e.respondWith(page);
    e.waitUntil(page.then((r) => (r.url.endsWith(FILES[0]) ? null : keep())).catch(() => {}));
  } else if (url.pathname === '/hors-ligne.js') {
    e.respondWith(caches.match(FILES[1]).then((r) => r || fetch(e.request)));
  }
});
