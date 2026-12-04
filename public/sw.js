const SHELL_CACHE = 'kostbar-shell-134';
const IMAGE_CACHE = 'kostbar-bilder-1';
const API_CACHE = 'kostbar-api-1';
const META_CACHE = 'kostbar-api-meta-1';
const ACCOUNT_STATE = '/__kostbar-cache/account';
const IMAGE_LIMIT = 120 * 1024 * 1024;
const PERSONAL_TTL = 2 * 60 * 1000;
const PUBLIC_TTL = 60 * 60 * 1000;
const SHELL = ['/kospa/style.css', '/components/karte/styles.css', '/components/karte/index.js', '/kospa/nutrition-view.css', '/kospa/swipe-view.css', '/kospa/photo-capture.css',
  '/app.js', '/sprache.js', '/sprechknopf.js', '/kospa/orb.js', '/kospa/orb.css', '/chat-bilder.js', '/profil-zentrale.css', '/benachrichtigungen.js', '/abmelden.js', '/offline-warteschlange.js', '/dialog-viewport.js', '/dialog-viewport.css', '/components/kopfzeile/index.js', '/components/kopfzeile/styles.css', '/nutrition-view.js', '/swipe-view.js', '/photo-capture.js', '/components/markdown/index.js', '/components/markdown/styles.css',
  '/wizard.js', '/kospa/wizard.css', '/kospa/heute.css', '/kospa/darstellung.css', '/kospa/darstellung.js', '/components/tab-leiste/styles.css',
  '/components/tab-leiste/index.js', '/manifest.webmanifest', '/icon.svg', '/icon.png', '/icon-192.png?v=kostbar-134', '/icon-512.png?v=kostbar-134', '/logo.svg',
  '/android/bootstrap.js', '/android/bridge.js', '/widgets/index.js', ...[
    'aktionen', 'aktivitaet', 'bilanz', 'blutzucker', 'budget', 'fasten', 'geplant', 'gewicht', 'glp1', 'liste',
    'notiz', 'schlaf', 'schritte', 'statistik', 'supplements', 'tagebuch', 'verlauf', 'woche', 'ziele',
  ].map(name => `/widgets/${name}/index.js`)];

const katalog = /^\/api\/(?:recipes|products|product-categories|katalog|ingredients)(?:\/|$)/;
const persoenlich = /^\/api\/(?:diary|me|profile|stats|progress|einstellungen|water|notiz|schritte|konto\/ich|user-context)(?:\/|$)/;
const anmeldung = /^\/api\/(?:zugang\/(?:login|logout)|konto\/(?:logout|app-anmelden|google\/callback))$/;
const schreibt = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const aktuell = new Set([SHELL_CACHE, IMAGE_CACHE, API_CACHE, META_CACHE]);
let generation = 0;
let authLaeuft = 0;
let kontowechsel = Promise.resolve();
let bildWarteschlange = Promise.resolve();
let bildGroessen;

function gueltigesKonto(value) { return /^[1-9][0-9]*$/.test(value ?? '') ? value : null; }

async function kontoLesen() {
  const meta = await caches.open(META_CACHE);
  return gueltigesKonto(await (await meta.match(ACCOUNT_STATE))?.text());
}

async function apiLeeren() {
  generation++;
  await caches.delete(API_CACHE);
  const alle = await self.clients.matchAll({ type: 'window' });
  for (const client of alle) client.postMessage({ type: 'API_INVALIDATED' });
}

function kontoSetzen(neu, erwartet = generation, zuruecksetzen = false) {
  const arbeit = kontowechsel.then(async () => {
    if (!zuruecksetzen && (erwartet !== generation || await kontoLesen() === neu)) return;
    await apiLeeren();
    const meta = await caches.open(META_CACHE);
    if (neu) await meta.put(ACCOUNT_STATE, new Response(neu));
    else await meta.delete(ACCOUNT_STATE);
  });
  kontowechsel = arbeit.catch(() => {});
  return arbeit;
}

function apiSchluessel(url, konto) {
  return new URL(`/__kostbar-cache/${konto}${url.pathname}${url.search}`, self.location.origin).href;
}

function antwortMitStatus(response, status, gespeichert = new Date().toISOString()) {
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  headers.set('X-Kostbar-Cache', status);
  headers.set('X-Kostbar-Cached-At', gespeichert);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function apiNetz(request, url, konto, stand, identitaet) {
  const response = await fetch(request, { cache: 'no-store' });
  const serverKonto = gueltigesKonto(response.headers.get('X-Kostbar-Account'));
  if (identitaet && response.ok && stand === generation) {
    await kontoSetzen(serverKonto, stand);
    stand = generation;
    konto = await kontoLesen();
  }
  if (!response.ok || !konto || serverKonto !== konto || stand !== generation
      || (request.cache === 'no-store' && !identitaet)) return response;
  const cache = await caches.open(API_CACHE);
  if (stand === generation) {
    await cache.put(apiSchluessel(url, konto), antwortMitStatus(response.clone(), 'hit')).catch(() => {});
  }
  return antwortMitStatus(response, 'miss');
}

function apiLesen(event, url) {
  const job = (async () => {
    await kontowechsel;
    const konto = await kontoLesen();
    const stand = generation;
    const identitaet = url.pathname === '/api/konto/ich';
    // Synchronisierungen brauchen den bestätigten Serverstand, auch bei frischem Offline-Cache.
    const nurNetz = event.request.cache === 'no-store' && !identitaet;
    const cache = konto && !nurNetz ? await caches.open(API_CACHE) : null;
    const hit = cache && await cache.match(apiSchluessel(url, konto));
    if (identitaet && authLaeuft) {
      return { antwort: Response.json({ angemeldet: false }), netz: Promise.resolve() };
    }
    const netz = apiNetz(event.request, url, konto, stand, identitaet);
    const alt = () => {
      const zeit = hit.headers.get('X-Kostbar-Cached-At');
      const alter = Date.now() - Date.parse(zeit);
      const status = !identitaet && alter <= (persoenlich.test(url.pathname) ? PERSONAL_TTL : PUBLIC_TTL) ? 'hit' : 'stale';
      return antwortMitStatus(hit, status, zeit);
    };
    // Nur innerhalb der TTL sofort aus dem Cache antworten. Ein älterer Treffer
    // darf die Ansicht nicht mehr blockieren, sonst bleibt nach einer Änderung
    // minutenlang der alte Stand stehen, bis zufällig neu geladen wird.
    if (hit && !identitaet && stand === generation) {
      const zeit = hit.headers.get('X-Kostbar-Cached-At');
      const alter = Date.now() - Date.parse(zeit);
      const frisch = Number.isFinite(alter) && alter <= (persoenlich.test(url.pathname) ? PERSONAL_TTL : PUBLIC_TTL);
      if (frisch) return { antwort: alt(), netz };
    }
    return { antwort: netz.then(response => hit && response.status >= 500 && stand === generation ? alt() : response,
      error => { if (hit && stand === generation) return alt(); throw error; }), netz };
  })();
  event.respondWith(job.then(({ antwort }) => antwort));
  event.waitUntil(job.then(({ netz }) => netz).catch(() => {}));
}

// Nach einem Schreibzugriff nur die betroffene Familie verwerfen. Ein komplettes
// Leeren riss bisher auch den Tagesstand weg, sodass offline nichts mehr da war.
async function apiTeilLeeren(pfad) {
  const wurzel = new URL(pfad, self.location.origin).pathname.split('/').slice(0, 3).join('/');
  // Der Chat kann alles aendern: Tagebuch, Gewicht, Blutzucker, Notiz, Vorrat.
  // Deshalb nach einem Chat-Schreibvorgang den ganzen API-Cache verwerfen.
  if (wurzel === '/api/chat') return apiLeeren();
  const familien = [wurzel];
  if (['/api/diary', '/api/water', '/api/progress', '/api/schritte'].includes(wurzel)) {
    familien.push('/api/stats', '/api/me');
  }
  // Ziele und Profil hängen am Tagesbild. Wurde hier bisher nur die eigene
  // Adresse verworfen, kam der Zielwert noch bis zu zwei Minuten aus dem Cache —
  // im Fenster sah es aus, als müsste man denselben Wert zweimal eintragen.
  if (['/api/goals', '/api/profile', '/api/konto', '/api/einstellungen'].includes(wurzel)) {
    familien.push('/api/profile', '/api/goals', '/api/diary', '/api/stats', '/api/me', '/api/user-context');
  }
  const cache = await caches.open(API_CACHE);
  const keys = await cache.keys();
  await Promise.all(keys.filter((schluessel) => {
    const rest = new URL(schluessel.url).pathname.replace(/^\/__kostbar-cache\/[^/]+\//, '/');
    return familien.some((familie) => rest === familie || rest.startsWith(familie + '/') || rest.startsWith(familie + '?'));
  }).map((schluessel) => cache.delete(schluessel)));
  for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'API_INVALIDATED' });
}

async function apiSchreiben(request, auth) {
  if (auth) authLaeuft++;
  try {
    if (auth) await kontoSetzen(null, generation, true);
    const response = await fetch(request, auth ? { signal: AbortSignal.timeout(8000) } : undefined);
    if (schreibt.has(request.method) && response.ok) await apiTeilLeeren(request.url);
    return response;
  } finally {
    if (auth) {
      try { await kontoSetzen(null, generation, true); }
      finally { authLaeuft--; }
    }
  }
}

async function shellFuellen() {
  const cache = await caches.open(SHELL_CACHE);
  let versioniert = [];
  try {
    const seite = await fetch('/', { cache: 'reload' });
    if (seite.ok) {
      const html = await seite.clone().text();
      await cache.put('/', seite);
      versioniert = [...html.matchAll(/(?:src|href)="(\/[^"?#]*\?v=[^"]+)"/g)].map(match => match[1]);
    }
  } catch { /* Einzeldateien trotzdem vorbereiten */ }
  await Promise.all([...new Set([...SHELL, ...versioniert])].map(url =>
    cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
}

async function shellAntwort(request) {
  const cache = await caches.open(SHELL_CACHE);
  const url = new URL(request.url);
  // Versionierte Dateien (?v=…) immer frisch holen. Sonst bleibt nach einem Deploy die
  // alte Fassung im Cache hängen, obwohl index.html längst eine neue Version anfordert.
  if (url.search) {
    try { return await fetch(request); } catch { /* offline: weiter unten aus dem Cache */ }
  }
  const ersatz = async () => await cache.match(request) || await cache.match(request, { ignoreSearch: true })
    || (request.mode === 'navigate' && url.pathname === '/' && await cache.match('/'));
  try {
    const response = await fetch(request);
    if (response.status >= 500) return await ersatz() || response;
    if (response.ok && (request.mode === 'navigate' && url.pathname === '/' || shellDatei(request, url.pathname))) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return await ersatz() || Response.error();
  }
}

function shellDatei(request, path) {
  return SHELL.includes(path) || ['script', 'style', 'font', 'manifest'].includes(request.destination);
}

function bildSpeichern(cache, url, response) {
  const save = bildWarteschlange.then(async () => {
    if (!bildGroessen) {
      const eintraege = await cache.keys();
      bildGroessen = new Map(await Promise.all(eintraege.map(async key =>
        [key.url, Number((await cache.match(key)).headers.get('X-Kostbar-Image-Bytes')) || 0])));
    }
    if (bildGroessen.has(url)) return;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > IMAGE_LIMIT) return;
    let summe = [...bildGroessen.values()].reduce((total, size) => total + size, bytes.byteLength);
    for (const [alt, size] of bildGroessen) {
      if (summe <= IMAGE_LIMIT) break;
      await cache.delete(alt);
      bildGroessen.delete(alt);
      summe -= size;
    }
    const headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.set('content-length', bytes.byteLength);
    headers.set('X-Kostbar-Image-Bytes', bytes.byteLength);
    await cache.put(url, new Response(bytes, { headers }));
    bildGroessen.set(url, bytes.byteLength);
  });
  bildWarteschlange = save.catch(() => {});
  return save;
}

function bildAntwort(event) {
  const job = (async () => {
    const cache = await caches.open(IMAGE_CACHE);
    const hit = await cache.match(event.request);
    if (hit) return { antwort: hit };
    const response = await fetch(event.request);
    const speichern = response.status === 200 && response.headers.get('content-type')?.startsWith('image/')
      ? bildSpeichern(cache, event.request.url, response.clone()) : null;
    return { antwort: response, speichern };
  })();
  event.respondWith(job.then(({ antwort }) => antwort));
  event.waitUntil(job.then(({ speichern }) => speichern).catch(() => {}));
}

self.addEventListener('install', e => e.waitUntil(shellFuellen().then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => (name.startsWith('kostbar-') || name.startsWith('tellerkreis-')) && !aktuell.has(name)).map(name => caches.delete(name)));
  await self.clients.claim();
})()));
self.addEventListener('message', e => {
  if (e.data?.type === 'LOGOUT') {
    e.waitUntil(kontoSetzen(null, generation, true).finally(() => e.ports[0]?.postMessage({ cleared: true })));
  } else if (e.data?.type === 'CLEAR_API') {
    e.waitUntil(apiLeeren().finally(() => e.ports[0]?.postMessage({ cleared: true })));
  }
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith('/api/')) {
    if (anmeldung.test(path) || schreibt.has(e.request.method)) {
      e.respondWith(apiSchreiben(e.request, anmeldung.test(path)));
    } else if (e.request.method === 'GET' && (katalog.test(path) || persoenlich.test(path))) {
      apiLesen(e, url);
    }
    return;
  }
  if (e.request.method !== 'GET' || /^\/(?:fotos|medien)\//.test(path)) return;
  if (/^\/(?:bilder|extern\/bilder|ki-bilder)\//.test(path)) bildAntwort(e);
  else if (e.request.mode === 'navigate' || shellDatei(e.request, path)) e.respondWith(shellAntwort(e.request));
});
