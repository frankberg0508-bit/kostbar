// Oberfläche: vorerst Rezepte und Produkte. Alle Texte per textContent gesetzt (kein innerHTML mit Nutzerdaten).

import { chartNode, formatDate, formatKcal, formatNumber, lineChartGeometry, normalizeDiary, renderToday, renderStats, todayIso } from './nutrition-view.js?v=20261130-1';
import { createSwipeView } from './swipe-view.js?v=20261123-128';
import { mountPhotoCapture, openCameraStream } from './photo-capture.js';
import { WIDGETS, homeKacheln } from './widgets/index.js?v=20261130-4';
import { markdownFeld } from './components/markdown/index.js?v=20261128-20';
import { tabLeiste } from './components/tab-leiste/index.js?v=20261123-94';
import { kopfzeileEinrichten, kopfInhalt, seitenKopf } from './components/kopfzeile/index.js';
import { karte } from './components/karte/index.js';
import { STILE, stilLesen, stilSetzen, stilKontoSetzen } from './kospa/darstellung.js';
import { warteschlange, abspielen, autostart, angepassteAnzeige } from './offline-warteschlange.js?v=7';
import { abmelden, istAbgemeldet } from './abmelden.js';
import { erinnerungen } from './benachrichtigungen.js';
import { chatBildFehler, chatBildName, chatBilderVorbereiten } from './chat-bilder.js?v=20261201-01';
import { sprachApp, sprachBereit, sprachAufnahme, sprachAufnahmeStoppen, sprachFehlerText, ausgabe } from './sprache.js?v=20261202-07';
import { sprechKnopf } from './sprechknopf.js?v=20261202-02';
import { orbBauen } from './kospa/orb.js?v=20261202-20';

const ROLLEN = { fruehstueck: 'Frühstück', mittag: 'Mittag', abend: 'Abend', snack: 'Zwischendurch' };
const istGetraenk = r => /milkshake|\bshake\b|smoothie|lemonade|kompot|spiced hot cocoa|kakao korzenne|\bdrink\b/i.test(r.title);
const istDessert = r => r.category === 'Genuss' || r.tags?.includes('suess') || r.tags?.includes('dessert');
const istSuppe = r => r.category === 'Suppe' || r.category === 'Eintopf' || /suppe|soup|eintopf|borsch|borscht|czorba|chorba/i.test(r.title);
const istSalatBeilage = r => r.category === 'Salat' || r.category === 'Dip' || r.category === 'Vorspeise' || /sauce|dressing|pesto|chutney|\bdip\b|salsa|relish|pickle|eingelegt|beilage/i.test(r.title);
const istBrotBackware = r => !istDessert(r) && (r.category === 'Brot' || /\bbread\b|\bbrot\b|brötchen|baguette|rusk/i.test(r.title));
const REZEPTKATEGORIEN = [
  { key: 'fruehstueck', label: 'Frühstück', passt: r => r.role === 'fruehstueck' },
  { key: 'mittag', label: 'Mittagessen', passt: r => r.role === 'mittag' },
  { key: 'abend', label: 'Abendessen', passt: r => r.role === 'abend' && !istGetraenk(r) && !istDessert(r) && !istSuppe(r) && !istSalatBeilage(r) && !istBrotBackware(r) },
  { key: 'dessert', label: 'Desserts', passt: istDessert },
  { key: 'suppen', label: 'Suppen & Eintöpfe', passt: r => istSuppe(r) && !istDessert(r) && !istGetraenk(r) },
  { key: 'salate', label: 'Salate & Beilagen', passt: r => istSalatBeilage(r) && !istDessert(r) && !istGetraenk(r) && !istSuppe(r) },
  { key: 'brot', label: 'Brot & Backwaren', passt: istBrotBackware },
  { key: 'snack', label: 'Zwischendurch', passt: r => r.role === 'snack' && !istDessert(r) && !istGetraenk(r) },
  { key: 'drinks', label: 'Getränke', passt: istGetraenk },
  { key: 'cocktails', label: 'Cocktails', passt: r => /cocktail|bowle|punsch|mojito|margarita|negroni/i.test(r.title) },
];
const QUELLEN = { eigen: 'eigene Werte', off: 'Open Food Facts', schaetzung: 'Schätzung', berechnet: 'aus Zutaten berechnet' };
const main = document.getElementById('main');

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style' && v != null) n.style.cssText = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) n.append(k instanceof Node ? k : document.createTextNode(k ?? ''));
  return n;
};
// Netzfehler (offline, Server weg) und kaputte Antworten werden zu einem Satz, den man versteht.
const NETZ_TEXT = 'Keine Verbindung — bitte prüfe dein Netz und versuche es noch einmal.';
// Listen, die sich kaum ändern, kurz halten: jeder Wechsel auf Rezepte oder Produkte
// holte sonst erneut ~1,8 MB bzw. 90 KB über die Leitung. Nach jeder Änderung wird geleert.
const apiCache = new Map();
const CACHE_REGELN = [
  [/^\/recipes(\?|$)/, 30000],
  [/^\/ingredients(\?|$)/, 300000],
  [/^\/product-categories(\?|$)/, 300000],
  // Heute: nur ein paar Sekunden, damit Hin und Zurück sofort steht. Jede Änderung leert den Cache.
  [/^\/diary(\?|$)/, 3000],
  [/^\/water(\?|$)/, 3000],
];
const cacheDauer = (pfad) => {
  for (const [muster, ms] of CACHE_REGELN) if (muster.test(pfad)) return ms;
  return 0;
};
// Oberflächen-Einstellungen (Widget-Auswahl, Reihenfolge, Farben, Schalter) gehören zum Konto und
// liegen auf dem Server in User/<slug>/einstellungen.json. Der Browser hält nur eine Kopie für offline.
let KONTO_SCHLUESSEL = null;
let ICH_AELTESTES = false;
let ERINNERUNGS_KONTO = null;
let uiWerte = {};
let uiGeladen = false;
let uiSicherung = null;
const uiLokalSchluessel = () => KONTO_SCHLUESSEL ? `kostbar:ui:${KONTO_SCHLUESSEL}` : null;
const uiLokalLesen = () => {
  if (!KONTO_SCHLUESSEL) return {};
  try {
    const roh = JSON.parse(localStorage.getItem(uiLokalSchluessel()) ?? 'null');
    return roh && typeof roh === 'object' && !Array.isArray(roh) ? roh : {};
  } catch { return {}; }
};
const uiLokalSchreiben = () => {
  if (!KONTO_SCHLUESSEL) return;
  try { localStorage.setItem(uiLokalSchluessel(), JSON.stringify(uiWerte)); } catch { /* privater Modus */ }
};
const uiSenden = () => {
  clearTimeout(uiSicherung);
  if (!KONTO_SCHLUESSEL) return;
  uiSicherung = setTimeout(() => {
    api('/einstellungen', { method: 'PUT', body: { werte: uiWerte } }).catch(() => { /* offline: lokale Kopie bleibt */ });
  }, 400);
};
const ls = {
  get(key) { const wert = uiWerte[key]; return typeof wert === 'string' ? wert : null; },
  set(key, wert) {
    uiWerte[key] = String(wert);
    if (!uiGeladen) return; // vor dem Laden gilt nur der Kontostand vom Server
    uiLokalSchreiben();
    uiSenden();
  },
};
// Edge-Stimmen haben Namen wie de-DE-KatjaNeural. VoiceStudio-IDs sind kurze Hex-Werte.
const istEdgeStimme = (id) => /^de-(DE|AT|CH)-.+Neural$/i.test(String(id ?? ''));

// Schlüssel der alten, browserweiten Ablage (vor der Kontotrennung).
const ALTLASTEN = ['home', 'notiz', 'tagebuch.bereiche', 'budget-ampel', 'farben', 'schrift', 'fotos', 'tonfall',
  'foto-direkt', 'einheiten', 'akzent', 'kostbar.stil', 'kostbar-akzent', 'kostbar-farben', 'kostbar-schrift', 'kostbar-einheiten'];
// Alte, browserweite Einstellungen werden verworfen: sie gehörten keinem Konto und waren genau
// der Grund, warum ein neues Konto die Einrichtung des ersten übernommen hat.
const altlastenLoeschen = () => {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || key.startsWith('kostbar:ui:') || key.startsWith('kostbar.stil:')) continue;
      if (ALTLASTEN.includes(key) || key.startsWith('budget-') || key.startsWith('erinnerung-') || key.startsWith('kostbar.')) {
        localStorage.removeItem(key);
      }
    }
  } catch { /* privater Modus */ }
};

// Schlüssel, die der Vorgänger-Build schon pro Konto abgelegt hat (kostbar:<email>:home).
const kontoAltLesen = () => {
  if (!KONTO_SCHLUESSEL) return {};
  const praefix = `kostbar:${KONTO_SCHLUESSEL}:`;
  const gefunden = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(praefix)) continue;
      gefunden[key.slice(praefix.length)] = localStorage.getItem(key);
    }
  } catch { /* privater Modus */ }
  return gefunden;
};
const kontoAltLoeschen = () => {
  if (!KONTO_SCHLUESSEL) return;
  const praefix = `kostbar:${KONTO_SCHLUESSEL}:`;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith(praefix)) localStorage.removeItem(key);
    }
  } catch { /* privater Modus */ }
};

const altlastenLesen = () => {
  const gefunden = {};
  try {
    for (const key of ALTLASTEN) {
      const wert = localStorage.getItem(key);
      if (wert == null) continue;
      gefunden[key.startsWith('kostbar.') ? key.slice('kostbar.'.length) : key] = wert;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !(key.startsWith('budget-') || key.startsWith('erinnerung-'))) continue;
      gefunden[key] = localStorage.getItem(key);
    }
  } catch { /* privater Modus */ }
  return gefunden;
};

async function uiLaden() {
  let vomServer = {};
  try { vomServer = (await api('/einstellungen'))?.werte ?? {}; } catch { /* offline */ }
  const lokal = uiLokalLesen();
  const alt = kontoAltLesen();
  uiWerte = { ...lokal, ...vomServer };
  // Ältere Schlüssel dieses Kontos füllen nur Lücken, sie überschreiben nichts.
  for (const [key, wert] of Object.entries(alt)) if (!(key in uiWerte)) uiWerte[key] = wert;
  const leer = !Object.keys(vomServer).length && !Object.keys(lokal).length && !Object.keys(alt).length;
  // Nur der älteste Zugang übernimmt einmalig die alten browserweiten Einstellungen.
  if (leer && ICH_AELTESTES) uiWerte = altlastenLesen();
  kontoAltLoeschen();
  const serverLeer = !Object.keys(vomServer).length;
  if (serverLeer && KONTO_SCHLUESSEL) altlastenLoeschen();
  uiGeladen = true;
  uiLokalSchreiben();
  // Was lokal dazugekommen ist, geht einmal ins Konto — danach gilt der Server.
  if (Object.keys(uiWerte).length && JSON.stringify(uiWerte) !== JSON.stringify(vomServer)) uiSenden();
}

async function kontoSchluesselSetzen() {
  let ich;
  try {
    ich = await api('/konto/ich');
    KONTO_SCHLUESSEL = ich?.email ? String(ich.email).toLowerCase()
      : ich?.accountKey ? `konto:${ich.accountKey}` : null;
    ICH_AELTESTES = Boolean(ich?.aeltestes && KONTO_SCHLUESSEL);
  } catch {
    KONTO_SCHLUESSEL = null;
    ICH_AELTESTES = false;
  }
  await warteschlange.kontoSetzen(ich?.accountKey).catch(() => {});
  autostart();
  await androidDatenUebernehmen(ich);
  await uiLaden();
  ERINNERUNGS_KONTO = ich?.angemeldet ? ich.accountKey : null;
  await erinnerungen.kontoSetzen(ERINNERUNGS_KONTO, {
    eintragen: erinnerungLesen('eintragen'), trinken: erinnerungLesen('trinken'),
  }).catch(error => console.warn('Kostbar-Erinnerungen:', error));
  // Darstellung hängt am selben Schlüssel und wird nach dem Login neu gesetzt.
  stilKontoSetzen(KONTO_SCHLUESSEL);
  stilSetzen(ls.get('stil') ?? stilLesen());
  akzentSetzen(akzentLesen());
  farbenAnwenden(farbenLesen());
  schriftAnwenden(schriftLesen());
}

async function androidDatenUebernehmen(konto) {
  if (!konto?.angemeldet || !konto.accountKey || !window.Capacitor?.isNativePlatform?.()) return;
  try {
    await window.Capacitor.Plugins.Filesystem.stat({ path: 'kostbar.sqlite', directory: 'DATA' });
  } catch (error) {
    if (/does not exist|not found|no such file/i.test(error?.message ?? '')) return;
    throw error;
  }
  const { legacyBackup, legacyProgress, migrateLegacy, exportLegacyBackup } = await import('./android/legacy-import.js');
  const backup = await legacyBackup();
  if (!backup) return;
  const profiles = await Promise.all(backup.tables.users.map(async user => ({ user, progress: await legacyProgress(user.id) })));
  const active = profiles.find(({ progress }) => progress.account === konto.accountKey);
  if (active?.progress.finished) return;
  const choices = profiles.filter(({ progress }) => !progress.account);
  if (!active && !choices.length) return;

  await new Promise(resolve => {
    const select = el('select', { 'aria-label': 'Lokales Android-Profil' }, ...(active ? [active] : choices)
      .map(({ user }) => el('option', { value: String(user.id) }, user.name)));
    const status = el('p', { role: 'status', 'aria-live': 'polite' }, 'Die lokale Sicherung ist erstellt.');
    const start = el('button', { type: 'button', class: 'btn' }, 'Daten übernehmen');
    const save = el('button', { type: 'button', class: 'btn sek' }, 'JSON-Sicherung exportieren');
    let running = false;
    const dialog = dialogOeffnen(el('section', {},
      el('h2', {}, 'Android-Daten übernehmen'),
      el('p', {}, `Zielkonto: ${konto.name ?? konto.email}. Die App zeigt die Serverdaten, sobald die Übernahme bestätigt ist.`),
      el('label', {}, 'Lokales Android-Profil', select), status,
      el('div', { class: 'row' }, save, start)), 'Android-Daten übernehmen');
    dialog.addEventListener('cancel', event => event.preventDefault());
    dialog.addEventListener('click', event => {
      if (event.target === dialog) event.stopImmediatePropagation();
    }, true);
    select.disabled = Boolean(active);
    save.addEventListener('click', async () => {
      try { if ((await exportLegacyBackup()).saved) status.textContent = 'Sicherung exportiert.'; }
      catch { status.textContent = 'Sicherung konnte nicht exportiert werden.'; }
    });
    const run = async () => {
      if (running) return;
      running = true;
      start.disabled = true;
      select.disabled = true;
      try {
        await migrateLegacy(backup, Number(select.value), konto.accountKey, (done, total) => {
          status.textContent = `${done} von ${total} Datensätzen bestätigt.`;
        });
        window.removeEventListener('online', resume);
        dialog.close();
        resolve();
      } catch (error) {
        status.textContent = navigator.onLine ? error.message : 'Offline. Die Übernahme wird bei Verbindung fortgesetzt.';
        start.textContent = 'Fortsetzen';
        start.disabled = false;
      } finally { running = false; }
    };
    const resume = () => { if (select.disabled) run(); };
    start.addEventListener('click', run);
    window.addEventListener('online', resume);
    if (active) run();
  });
}

const api = async (path, opt) => {
  const ziel = path.startsWith('/api/') ? path : '/api' + path;
  const methode = String(opt?.method ?? 'GET').toUpperCase();
  const dauer = methode === 'GET' && !navigator.serviceWorker?.controller ? cacheDauer(ziel.slice(4)) : 0;
  if (dauer) {
    const treffer = apiCache.get(ziel);
    if (treffer && Date.now() - treffer.zeit < dauer) return treffer.daten;
  } else if (methode !== 'GET') {
    apiCache.clear(); // Anlegen, Ändern, Löschen kann jede Liste betreffen
  }
  let r;
  try {
    r = await fetch(ziel, opt && { ...opt, headers: { 'content-type': 'application/json', ...opt.headers }, body: opt.body && JSON.stringify(opt.body) });
  } catch (fehler) {
    netzWeg = true;
    // Kein Netz bei einem Schreibauftrag: als Absicht merken und später senden.
    if (methode !== 'GET' && methode !== 'HEAD' && opt?.offline === true) {
      const art = methode === 'POST' && /^\/api\/diary$/.test(ziel) ? 'tagebuch' : 'schreiben';
      await warteschlange.anhaengen({ methode, pfad: ziel, rumpf: opt.body, art, anzeige: opt.anzeige ?? null });
      return { offline: true, wartet: true };
    }
    throw Object.assign(new Error(NETZ_TEXT), { offline: true });
  }
  if (netzWeg) { netzWeg = false; offlineStatusAnzeigen(); }
  offlineStandLesen(r);
  const d = await r.json().catch(() => ({}));
  // S-02: Daten gibt es nur mit Konto. Ohne Konto führt der Weg zur Anmeldung, statt eine tote Kachel zu zeigen.
  if (r.status === 401 && !/^\/api\/konto\//.test(ziel)) {
    await erinnerungen.abstellen().catch(() => {});
    if (location.pathname !== '/login.html') location.href = '/login.html';
  }
  if (!r.ok) throw Object.assign(new Error(d.error || `Der Server hat nicht geantwortet (${r.status}).`), { errors: d.errors, status: r.status });
  if (methode !== 'GET' && methode !== 'HEAD') {
    apiCache.clear();
    const pfad = ziel.slice(4);
    if (/^\/diary(\?|$)/.test(pfad)) window.dispatchEvent(new CustomEvent('kostbar-daten-geaendert', { detail: { art: 'tagebuch' } }));
    else if (/^\/products(\/|$|\?)/.test(pfad)) window.dispatchEvent(new CustomEvent('kostbar-daten-geaendert', { detail: { art: 'produkt' } }));
  }
  if (dauer) apiCache.set(ziel, { zeit: Date.now(), daten: d });
  return d;
};

let letzterOfflineStand = null;
let alterOfflineStand = false;
// navigator.onLine kann lügen (im eingebetteten Chromium dauerhaft false). Deshalb
// entscheidet der letzte echte Abruf, ob wir offline sind.
let netzWeg = false;
let wartendeEintraege = 0;
let unzugeordneteEintraege = 0;
window.addEventListener('kostbar-warteschlange', (ereignis) => {
  wartendeEintraege = ereignis.detail?.anzahl ?? 0;
  unzugeordneteEintraege = ereignis.detail?.unzugeordnet ?? 0;
  offlineStatusAnzeigen();
});
window.addEventListener('kostbar-synchronisiert', () => {
  const ansicht = new URLSearchParams(location.search).get('view');
  if (aktuelleAnsicht === 'heute' && (!ansicht || ansicht === 'heute')) {
    heute({ date: angezeigtesDatum, ohneScroll: true }).catch(() => {});
  }
});
warteschlange.melden().catch(() => {});

async function warteschlangeZeigen() {
  const offen = await warteschlange.offene();
  const liste = el('div', { class: 'warteschlange' });
  const dlg = dialogOeffnen(el('div', {}, el('h2', {}, 'Wartende Einträge'), liste), 'Wartende Einträge');
  const zeichnen = async () => {
    const jetzt = await warteschlange.offene();
    const unzugeordnet = await warteschlange.unzugeordnete();
    liste.replaceChildren(...(jetzt.length ? jetzt.map((eintrag) => el('div', { class: 'row' },
      el('span', {}, `${eintrag.rumpf?.title ?? eintrag.pfad} · ${new Date(eintrag.zeit).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`),
      el('button', { class: 'btn sek klein', type: 'button', onclick: async () => { try { await warteschlange.entfernen(eintrag.id); await zeichnen(); } catch (error) { fehler(error); } } }, 'Verwerfen'),
    )) : [el('p', { class: 'meta' }, 'Nichts offen.')]),
    ...unzugeordnet.map(eintrag => el('div', { class: 'row' },
      el('span', {}, `Nicht zugeordnet · ${eintrag.rumpf?.title ?? eintrag.pfad}`),
      el('button', { class: 'btn sek klein', type: 'button', onclick: async () => {
        if (!confirm('Gehört dieser Eintrag zu deinem aktuell angemeldeten Konto?')) return;
        try { await warteschlange.zuordnen(eintrag.id); await zeichnen(); }
        catch (error) { fehler(error); }
      } }, 'Diesem Konto zuordnen'))));
  };
  await zeichnen();
  dlg.append(el('div', { class: 'row' },
    el('button', { class: 'btn sek', type: 'button', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { class: 'btn', type: 'button', onclick: async () => { await abspielen(); zeichnen(); } }, 'Jetzt senden')));
  return offen.length;
}

function offlineStatusAnzeigen() {
  const status = document.getElementById('offline-status');
  if (!status) return;
  const auftraege = wartendeEintraege + unzugeordneteEintraege;
  status.style.cursor = auftraege > 0 ? 'pointer' : '';
  if (auftraege > 0 && !status.dataset.anklickbar) {
    status.dataset.anklickbar = '1';
    status.addEventListener('click', () => { warteschlangeZeigen().catch(() => {}); });
  }
  const offline = netzWeg;
  const wartet = auftraege > 0;
  status.hidden = !offline && !alterOfflineStand && !wartet;
  const stand = letzterOfflineStand ? ` · Stand von ${letzterOfflineStand.toLocaleString('de-DE')}` : '';
  const schlange = wartet ? ` · ${wartendeEintraege} ${wartendeEintraege === 1 ? 'Eintrag wartet' : 'Einträge warten'} auf Übertragung` : '';
  const zuordnung = unzugeordneteEintraege > 0 ? ` · ${unzugeordneteEintraege} nicht zugeordnet` : '';
  status.textContent = (offline ? 'Offline' : 'Gespeicherter Stand') + stand + schlange + zuordnung;
}

function offlineStandLesen(response) {
  const status = response.headers.get('X-Kostbar-Cache');
  const zeit = Date.parse(response.headers.get('X-Kostbar-Cached-At'));
  if ((status === 'hit' || status === 'stale') && Number.isFinite(zeit)) {
    letzterOfflineStand = new Date(zeit);
    alterOfflineStand = status === 'stale';
    offlineStatusAnzeigen();
  }
}

async function rezepteOfflineVorbereiten() {
  const [liste, kategorien] = await Promise.all([api('/recipes'), api('/recipes/categories')]);
  const resourcen = (kategorien.categories ?? []).flatMap(({ key, image_url }) => [
    '/api/recipes?' + new URLSearchParams({ kategorie: key }), image_url,
  ]);
  for (const rezept of liste) resourcen.push(`/api/recipes/${rezept.id}`, rezept.image_url);
  const urls = [...new Set(resourcen.filter(Boolean).map(url => new URL(url, location.origin))
    .filter(url => url.origin === location.origin).map(url => url.href))];
  let index = 0;
  const laden = async () => {
    while (navigator.onLine && index < urls.length) {
      const url = urls[index++];
      await fetch(url).then(response => response.arrayBuffer()).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: 4 }, laden));
}

async function serviceWorkerStarten() {
  if (istAbgemeldet()) return;
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  // Bei jedem Start nach einer neuen Fassung suchen; liegt eine bereit, sofort übernehmen.
  registration.update().catch(() => {});
  registration.addEventListener('updatefound', () => {
    const neu = registration.installing;
    if (!neu) return;
    neu.addEventListener('statechange', () => {
      if (neu.state === 'installed' && navigator.serviceWorker.controller) neu.postMessage({ typ: 'uebernehmen' });
    });
  });
  console.info('Kostbar Service Worker registriert', registration.scope);
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  }
  console.info('Kostbar Service Worker aktiv');
  if (!navigator.onLine) return;
  const konto = await api('/konto/ich');
  if (!konto?.angemeldet) return;
  const heute = `/diary?date=${encodeURIComponent(todayIso())}`;
  api(heute).catch(() => {});
  rezepteOfflineVorbereiten().catch(() => {});
}

window.addEventListener('offline', () => { netzWeg = true; offlineStatusAnzeigen(); });
window.addEventListener('online', async () => {
  apiCache.clear();
  const worker = navigator.serviceWorker?.controller;
  if (worker) {
    await new Promise(resolve => {
      const channel = new MessageChannel();
      const timeout = setTimeout(resolve, 1200);
      channel.port1.onmessage = () => { clearTimeout(timeout); resolve(); };
      worker.postMessage({ type: 'CLEAR_API' }, [channel.port2]);
    });
  }
  location.reload();
});
navigator.serviceWorker?.addEventListener('message', event => {
  if (event.data?.type === 'API_INVALIDATED') apiCache.clear();
});

const nativeIstAktiv = () => Boolean(window.__kostbarAndroid?.isActive);
async function nativeModul(name) {
  const android = window.__kostbarAndroid;
  if (!android?.isActive) return null;
  try { await android.ready; } catch { return null; }
  return android?.[name] ?? null;
}
const nativeHealth = () => nativeModul('health');

const healthEinstellungAn = (key) => { try { return ls.get(`health-${key}`) !== '0'; } catch { return true; } };
const healthGewichtKg = (wert) => {
  const kg = wert == null ? NaN : Number(wert);
  return Number.isFinite(kg) && kg >= 20 && kg <= 400 ? Math.round(kg * 10) / 10 : null;
};
const healthGewichtRevision = (wert) => JSON.stringify([
  wert?.measured_at ?? null, wert?.modified_at ?? null, wert?.origin ?? null,
  wert?.client_record_id ?? null, wert?.client_record_version ?? null,
]);
let healthGewichtKette = Promise.resolve();
let healthGewichtLauf = null;
function healthGewichtNacheinander(arbeit) {
  const lauf = healthGewichtKette.then(arbeit);
  healthGewichtKette = lauf.catch(() => {});
  return lauf;
}
const healthGewichtAktuell = (konto, tag) => Boolean(konto) && konto === ERINNERUNGS_KONTO
  && tag === todayIso() && !istAbgemeldet() && healthEinstellungAn('gewicht');
function healthGewichtMerker(key, konto, tag) {
  try {
    const wert = JSON.parse(localStorage.getItem(`kostbar:health:${konto}:${key}`));
    return wert?.konto === konto && wert?.date === tag ? wert : null;
  } catch { return null; }
}
function healthGewichtMerken(konto, tag, appKg, healthWert) {
  if (!healthGewichtAktuell(konto, tag)) return;
  try {
    const stand = JSON.stringify({ version: 1, konto, date: tag, app: appKg,
      health: healthGewichtKg(healthWert?.weight_kg), revision: healthGewichtRevision(healthWert) });
    if (localStorage.getItem(`kostbar:health:${konto}:gewicht-sync`) !== stand) localStorage.setItem(`kostbar:health:${konto}:gewicht-sync`, stand);
    if (localStorage.getItem(`kostbar:health:${konto}:gewicht-absicht`)) localStorage.removeItem(`kostbar:health:${konto}:gewicht-absicht`);
  } catch { /* Ohne lokalen Merker bleibt der naechste uneindeutige Konflikt unangetastet. */ }
}
async function healthGewichtAbgleichen(konto, tag) {
  const abgebrochen = { ok: false, text: 'Gewicht wurde nicht aktualisiert. Konto, Tag oder Freigabe haben sich geändert.' };
  if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
  const wartend = await warteschlange.offene();
  if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
  if (wartend.some(e => e.pfad === '/api/progress/weight' && e.rumpf?.date === tag)) {
    return { ok: false, text: 'Das Gewicht wartet noch auf die Übertragung. Danach wird Health Connect aktualisiert.' };
  }
  const health = await nativeHealth();
  if (!health || !healthGewichtAktuell(konto, tag)) return abgebrochen;
  const ausHealth = await health.readWeight(tag);
  if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
  if (!ausHealth?.granted) return { ok: false, text: 'Gewicht ist nicht freigegeben.' };
  if (ausHealth.weight_kg != null && healthGewichtKg(ausHealth.weight_kg) == null) {
    return { ok: false, text: 'Health Connect hat kein gültiges Gewicht geliefert.' };
  }
  const pfad = `/progress/weight?from=${encodeURIComponent(tag)}&end=${encodeURIComponent(tag)}`;
  const headers = { 'X-Kostbar-Expected-Account': String(konto) };
  const appStand = await api(pfad, { cache: 'no-store', headers });
  if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
  if (!Array.isArray(appStand?.entries)) throw new Error('Gewicht konnte nicht sicher geladen werden.');
  const appHeute = appStand.entries.find(e => String(e.date) === tag) ?? null;
  const appKg = healthGewichtKg(appHeute?.weight_kg);
  const healthKg = healthGewichtKg(ausHealth.weight_kg);
  const gespeichert = healthGewichtMerker('gewicht-sync', konto, tag);
  const stand = gespeichert?.version === 1 && (gespeichert.app === null || healthGewichtKg(gespeichert.app) === gespeichert.app)
    && (gespeichert.health === null || healthGewichtKg(gespeichert.health) === gespeichert.health)
    && typeof gespeichert.revision === 'string' ? gespeichert : null;
  const absicht = healthGewichtMerker('gewicht-absicht', konto, tag);
  const explizit = appKg != null && absicht?.kg === appKg && Number.isSafeInteger(absicht.version)
    && absicht.version >= 0 && Number.isFinite(Date.parse(absicht.measured_at));
  const konflikt = () => ({ ok: false, text: `Unterschiedliche Gewichte: Kostbar ${appKg == null ? 'kein Eintrag' : `${String(appKg).replace('.', ',')} kg`}, Health Connect ${healthKg == null ? 'kein Eintrag' : `${String(healthKg).replace('.', ',')} kg`}. Bitte den gewünschten Wert in der Gewicht-Kachel speichern.` });
  if (appKg === healthKg) {
    healthGewichtMerken(konto, tag, appKg, ausHealth);
    return { ok: true, text: appKg == null ? 'Heute ist noch kein Gewicht erfasst.' : 'Gewicht ist synchronisiert.' };
  }
  const appGeaendert = stand ? appKg !== stand.app : appKg != null;
  const healthGeaendert = stand ? healthKg !== stand.health || healthGewichtRevision(ausHealth) !== stand.revision : healthKg != null;
  const healthZeit = Date.parse(ausHealth.modified_at ?? ausHealth.measured_at);
  if (explizit && healthKg != null && Number.isFinite(healthZeit) && healthZeit > absicht.version) return konflikt();
  if (!explizit && appGeaendert && healthGeaendert) return konflikt();
  // Loeschungen werden gemerkt, damit ein unveraenderter Gegenwert sie nicht rueckgaengig macht.
  if ((!explizit && appGeaendert && appKg == null) || (!appGeaendert && healthGeaendert && healthKg == null)
      || (!appGeaendert && !healthGeaendert)) {
    healthGewichtMerken(konto, tag, appKg, ausHealth);
    return { ok: true, text: 'Gewichtsstand ist unverändert. Gelöschte Einträge werden nicht wiederhergestellt.' };
  }
  // Vor dem Schreiben beide Quellen erneut pruefen. Parallel geaenderte Werte bleiben erhalten.
  const appNeu = await api(pfad, { cache: 'no-store', headers });
  if (!Array.isArray(appNeu?.entries)) throw new Error('Gewicht konnte nicht sicher erneut geladen werden.');
  const appJetzt = appNeu?.entries?.find(e => String(e.date) === tag) ?? null;
  if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
  const healthJetzt = await health.readWeight(tag);
  if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
  if (JSON.stringify(appJetzt) !== JSON.stringify(appHeute) || !healthJetzt?.granted
      || healthGewichtKg(healthJetzt.weight_kg) !== healthKg || healthGewichtRevision(healthJetzt) !== healthGewichtRevision(ausHealth)) {
    return { ok: false, text: 'Das Gewicht hat sich während der Aktualisierung geändert. Beide Werte bleiben erhalten.' };
  }
  if (explizit || appGeaendert) {
    const version = explizit ? absicht.version : Date.now();
    const measured_at = explizit ? absicht.measured_at : new Date(version).toISOString();
    const geschrieben = await health.writeWeight(tag, appKg, { measured_at, version });
    if (!geschrieben?.written) throw new Error('Gewicht konnte nicht in Health Connect geschrieben werden.');
    if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
    const bestaetigt = await health.readWeight(tag);
    if (!healthGewichtAktuell(konto, tag)) return abgebrochen;
    if (!bestaetigt?.granted || healthGewichtKg(bestaetigt.weight_kg) !== appKg) return konflikt();
    healthGewichtMerken(konto, tag, appKg, bestaetigt);
  } else {
    await api('/progress/weight', { method: 'POST', headers, body: { date: tag, weight_kg: healthKg,
      body_fat_pct: appHeute?.body_fat_pct ?? null, note: appHeute?.note ?? null, expected_entry: appHeute } });
    healthGewichtMerken(konto, tag, healthKg, ausHealth);
  }
  return { ok: true, text: 'Gewicht ist synchronisiert.' };
}
function healthGewichtSynchronisieren() {
  if (healthGewichtLauf) return healthGewichtLauf;
  const konto = ERINNERUNGS_KONTO;
  const tag = todayIso();
  healthGewichtLauf = healthGewichtNacheinander(() => healthGewichtAbgleichen(konto, tag))
    .finally(() => { healthGewichtLauf = null; });
  return healthGewichtLauf;
}
async function healthGewichtZuHealth(date, kg) {
  const konto = ERINNERUNGS_KONTO;
  const wert = healthGewichtKg(kg);
  if (wert == null || !healthGewichtAktuell(konto, String(date))) return false;
  const version = Date.now();
  try { localStorage.setItem(`kostbar:health:${konto}:gewicht-absicht`, JSON.stringify({ konto, date: String(date), kg: wert,
    measured_at: new Date(version).toISOString(), version })); } catch { return false; }
  const result = await healthGewichtNacheinander(() => healthGewichtAbgleichen(konto, String(date)));
  return result.ok;
}
async function healthZusatzwerteLesen(health, key, tag = todayIso()) {
  if (key === 'aktivitaet') {
    const r = await health.readActiveCalories(tag);
    if (!r?.granted) throw new Error('Aktivitätskalorien sind nicht freigegeben.');
    const kcal = Number(r.kcal);
    if (!Number.isFinite(kcal) || kcal < 0) throw new Error('Health Connect hat keine gültigen Aktivitätskalorien geliefert.');
    return { ok: true, text: `Aktivitätskalorien heute: ${Math.round(kcal).toLocaleString('de-DE')} kcal.` };
  }
  const r = await health.readWorkouts(tag);
  if (!r?.granted) throw new Error('Workouts sind nicht freigegeben.');
  const liste = Array.isArray(r.workouts) ? r.workouts : [];
  return { ok: true, text: liste.length
    ? `Workouts heute: ${liste.slice(0, 8).map(w => `${w.title || w.sport || 'Sport'} · ${Math.round(Number(w.duration_min) || 0)} Min`).join(', ')}`
    : 'Heute ist kein Workout in Health Connect hinterlegt.' };
}

const nativeMedia = () => nativeModul('media');
const istAbbruch = (error) => /cancel|abbrechen|abgebrochen|user cancelled|dismiss/i.test(String(error?.message ?? error ?? ''));

function dataUrlAlsDatei(dataUrl, name = 'foto.jpg') {
  const treffer = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/i.exec(String(dataUrl ?? ''));
  if (!treffer) throw new Error('Bilddaten konnten nicht gelesen werden.');
  const roh = atob(treffer[2].replace(/\s+/g, ''));
  const bytes = new Uint8Array(roh.length);
  for (let i = 0; i < roh.length; i += 1) bytes[i] = roh.charCodeAt(i);
  return new File([bytes], name, { type: treffer[1] });
}
const zahl = (v, est) => (est ? '≈ ' : '') + Math.round(v);
const werte = r => `${zahl(r.kcal, r.estimated)} kcal · ${zahl(r.carbs, r.estimated)} g KH · ${zahl(r.protein, r.estimated)} g Eiweiß · ${zahl(r.fat, r.estimated)} g Fett je Portion`;

// Bild aus dem Katalog (lazy) oder Platzhalter mit Initiale der Kategorie; kaputtes Bild → Platzhalter.
const initiale = (x) => ((x.category || x.title || x.name || '?').trim().charAt(0) || '?').toUpperCase();
const platzhalter = (x, cls) => el('div', { class: `bild platzhalter ${cls}`, 'aria-hidden': 'true' }, initiale(x));
// Remote-Bilder (Open Food Facts) werden nur verlinkt, nie heruntergeladen; ohne Referrer an fremde Server.
const bildRoh = (x, cls = '', alt = '') => x.image_url
  ? el('img', { class: `bild ${cls}`, src: x.image_url, alt, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: e => e.target.replaceWith(platzhalter(x, cls)) })
  : platzhalter(x, cls);
// KI-Bilder (R1) bekommen klein „KI-Bild" aufs Bild (bei Mini-Bildern „KI").
const bild = (x, cls = '', alt = '') => (x.image_url && x.image_ai
  ? el('span', { class: `bildrahmen ${cls}` }, bildRoh(x, cls, alt), el('span', { class: 'ki-badge', title: 'KI-generiertes Bild, kein Foto' }, /mini|tag-bild|hk-bild/.test(cls) ? 'KI' : 'KI-Bild'))
  : bildRoh(x, cls, alt));
// Mengen in Alltagsmaß: ½ statt 0,5
const menge = (a) => { const g = Math.floor(a), r = a - g; return Math.abs(r - 0.5) < 1e-9 ? (g ? `${g}½` : '½') : String(Math.round(a * 100) / 100).replace('.', ','); };
const faktorText = (f) => '×' + (Math.round(f * 100) / 100).toLocaleString('de-DE');

// 👍/👎 (P2): „schmeckt mir" / „nicht mehr vorschlagen"; nochmal tippen nimmt die Bewertung zurück.
function bewertung(r, onChange) {
  const box = el('span', { class: 'bewertung', role: 'group', 'aria-label': 'Wie schmeckt dir das?' });
  const setze = async (neu) => {
    try { const x = await api(`/recipes/${r.id}/rating`, { method: 'POST', body: { rating: neu } }); r.rating = x.rating; zeichne(); onChange?.(x.rating); }
    catch (e) { box.append(el('span', { class: 'err', role: 'alert' }, e.message)); }
  };
  const zeichne = () => box.replaceChildren(
    el('button', { class: 'btn sek klein' + (r.rating === 1 ? ' an' : ''), type: 'button', 'aria-pressed': String(r.rating === 1), 'aria-label': 'Schmeckt mir', title: 'Schmeckt mir', onclick: () => setze(r.rating === 1 ? 0 : 1) }, '👍'),
    el('button', { class: 'btn sek klein' + (r.rating === -1 ? ' an' : ''), type: 'button', 'aria-pressed': String(r.rating === -1), 'aria-label': 'Nicht mehr vorschlagen', title: 'Nicht mehr vorschlagen', onclick: () => setze(r.rating === -1 ? 0 : -1) }, '👎'));
  zeichne();
  return box;
}
const istLink = (s) => typeof s === 'string' && /^https?:\/\//i.test(s);
// Bildnachweis: „Bild: Autor · Lizenz · Quelle" (Quelle als Link, wenn URL)
function nachweis(autor, lizenz, quelle) {
  const teile = [autor, lizenz].filter(Boolean);
  if (!teile.length && !quelle) return '';
  return el('p', { class: 'nachweis' }, 'Bild: ', teile.join(' · '), quelle ? (teile.length ? ' · ' : '') : '',
    istLink(quelle) ? el('a', { href: quelle, target: '_blank', rel: 'noopener noreferrer' }, 'Quelle') : (quelle ?? ''));
}
// Externe Rezepte (Wikibooks-Kochbuch, TheMealDB): Badge auf der Karte, Quellenangabe unter den Schritten.
const QUELLE_NAME = { wikibooks: 'Wikibooks', themealdb: 'TheMealDB' };
const quelleBadge = (r) => (QUELLE_NAME[r.source_name] ? el('span', { class: 'pill quelle-badge', title: 'Rezept nach ' + QUELLE_NAME[r.source_name] }, QUELLE_NAME[r.source_name]) : '');
function quellenangabe(r) {
  const link = (text) => (istLink(r.source_url) ? el('a', { href: r.source_url, target: '_blank', rel: 'noopener noreferrer' }, text) : text);
  const teile = [];
  if (r.source_name === 'wikibooks') teile.push(el('p', { class: 'quelle' }, 'Quelle: ', link('Wikibooks-Kochbuch'),
    r.text_license ? `, Lizenz ${r.text_license}` : '', r.text_authors ? `, Autoren: ${r.text_authors}` : ''));
  else if (r.source_name === 'themealdb') teile.push(el('p', { class: 'quelle' }, 'Zutaten nach ', link('TheMealDB'), ', Text eigene Fassung'));
  if (r.adapted) teile.push(el('p', { class: 'angepasst' }, 'Angepasst für Diabetes', r.tolerance_note ? ': ' + r.tolerance_note : ''));
  return teile;
}
const tagsZeile = (tags) => (tags?.length ? el('div', { class: 'tags' }, ...tags.map(t => el('span', { class: 'pill' }, t))) : '');

let filter = { q: '', role: '', maxMin: '' };

// Kategorien kommen einmal vom Server — Name, Anzahl und ein festes Bild. Danach werden sie aus dem
// Speicher bedient, damit die Übersicht nicht bei jedem Öffnen alle Rezepte laden muss.
let kategorienCache = null;
async function kategorien() {
  if (!kategorienCache) kategorienCache = (await api('/recipes/categories')).categories ?? [];
  return kategorienCache;
}

async function liste({ scroll = true } = {}) {
  const kats = await kategorien();
  if (scroll) window.scrollTo(0, 0);
  const q = el('input', { type: 'search', placeholder: 'Suche: Titel oder Zutat', value: filter.q, 'aria-label': 'Suche' });
  const zeit = el('input', { type: 'number', min: 0, placeholder: 'max. Minuten', value: filter.maxMin, 'aria-label': 'Maximale Zeit' });
  let timer;
  let lauf = 0;
  // Der Kopf mit dem Suchfeld bleibt stehen. Nur der Bereich darunter wird ersetzt,
  // sonst verliert das Feld bei jedem Zeichen den Fokus und die Handy-Tastatur klappt zu.
  const inhaltHost = el('div', { class: 'rezept-inhalt' });
  const pfad = el('nav', { class: 'brotkrumen', 'aria-label': 'Rezeptpfad' });
  const anzahl = el('p', { class: 'meta', 'aria-live': 'polite' });
  const pfadZeile = el('div', { class: 'pfadzeile' }, pfad, anzahl);
  let anzahlRezepte = 0;
  const pfadSetzen = (name) => {
    anzahl.textContent = name ? `${anzahlRezepte} ${anzahlRezepte === 1 ? 'Rezept' : 'Rezepte'}` : '';
    if (!name) {
      pfad.replaceChildren(el('span', { 'aria-current': 'page' }, 'Rezepte'));
      return;
    }
    pfad.replaceChildren(
      el('button', { type: 'button', onclick: () => zurueckEbene(() => { filter = { q: '', role: '', maxMin: '' }; liste(); }) }, 'Rezepte'),
      el('span', {}, '›'),
      el('span', { 'aria-current': 'page' }, name));
  };
  const fuerDich = el('div', { class: 'fuer-dich-reihe' },
    el('button', { type: 'button', class: 'kategorie-gross swipe-kategorie', onclick: () => swipeAnsicht().catch(fehler) },
      bildRoh({ image_url: (kats.find(k => k.key === 'abend') ?? kats[0])?.image_url ?? null, title: 'Für dich' }, 'kategorie-bild', ''),
      el('span', { class: 'kategorie-overlay' }, el('strong', {}, 'Für dich'), el('span', {}, 'Nach Geschmack entdecken'))));
  const kachelnBauen = () => el('div', { class: 'kategorie-grid', role: 'group', 'aria-label': 'Rezeptkategorien' },
    ...kats.map(k => el('button', { type: 'button', class: 'kategorie-gross', 'aria-pressed': String(k.key === filter.role), onclick: () => waehlen(k.key) },
      bildRoh({ image_url: k.image_url, title: k.label }, 'kategorie-bild', ''),
      el('span', { class: 'kategorie-overlay' }, el('strong', {}, k.label),
        el('span', {}, `${k.count.toLocaleString('de-DE')} ${k.count === 1 ? 'Rezept' : 'Rezepte'}`)))));
  const kartenBauen = (rezepte) => el('div', { class: 'karten' }, ...rezepte.map(r => el('div', { class: 'card', tabindex: 0, role: 'button', onclick: () => detail(r.id), onkeydown: e => e.key === 'Enter' && detail(r.id) },
    bild(r),
    el('div', { class: 'inhalt' },
      el('h3', {}, r.title),
      el('div', {}, el('span', { class: 'pill' }, ROLLEN[r.role]), quelleBadge(r), r.prep_min ? el('span', { class: 'meta' }, `${r.prep_min} Min.`) : ''),
      el('div', { class: 'meta' + (r.estimated ? ' est' : '') }, werte(r)),
      tagsZeile(r.tags.slice(0, 4))))));
  const zeichnen = async () => {
    const meiner = ++lauf;
    const params = new URLSearchParams(Object.entries({ q: filter.q, maxMin: filter.maxMin, kategorie: filter.role })
      .filter(([, v]) => v));
    const gesucht = params.toString().length > 0;
    let rezepte = [];
    if (gesucht) {
      try {
        rezepte = await api('/recipes?' + params.toString());
      } catch (error) {
        if (meiner !== lauf) return;
        anzahlRezepte = 0;
        pfadSetzen('Suchergebnisse');
        inhaltHost.replaceChildren(el('p', { class: 'err', role: 'alert' }, fehlerText(error)));
        return;
      }
      if (meiner !== lauf) return;
    }
    const kategorie = kats.find(k => k.key === filter.role) ?? null;
    anzahlRezepte = rezepte.length;
    if (!kategorie && !gesucht) {
      pfadSetzen(null);
      inhaltHost.replaceChildren(fuerDich, kachelnBauen());
      return;
    }
    pfadSetzen(kategorie ? kategorie.label : 'Suchergebnisse');
    inhaltHost.replaceChildren(rezepte.length ? kartenBauen(rezepte) : el('p', { class: 'hinweisbox' }, 'Keine Rezepte gefunden.'));
  };
  const go = () => {
    filter = { q: q.value.trim(), role: filter.role, maxMin: zeit.value };
    zeichnen().catch(fehler);
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(go, 250); });
  zeit.addEventListener('change', go);
  const waehlen = (role) => {
    filter = { q: q.value.trim(), role, maxMin: zeit.value };
    zustandInUrl();
    zeichnen().catch(fehler);
  };
  const kopf = seitenKopf('Rezepte', [kiKopfKnopf(angezeigtesDatum), homeMenueKnopf(angezeigtesDatum, { widgets: false })], { datum: angezeigtesDatum });
  const werkzeuge = el('div', { class: 'rezept-toolbar' }, q, zeit,
    el('button', { class: 'btn', onclick: () => formular() }, '+ Neues Rezept'));
  main.replaceChildren(kopf, werkzeuge, pfadZeile, inhaltHost);
  await zeichnen();
}

// Die Rezept-API liefert bei vorhandenem Profil auch die persönliche Portion.
async function detail(id, { merken = true } = {}) {
  if (merken) urlRezept(id);
  let r = await api('/recipes/' + id);
  try {
    profilDaten ??= await api('/profile');
    const t = profilDaten?.targets;
    if (t?.kcal > 0 && r.kcal > 0) {
      const anteil = t.shares?.[r.role] ?? 0.30;
      const f = Math.round(Math.min(1.5, Math.max(0.75, (t.kcal * anteil) / r.kcal)) * 1000) / 1000;
      r = await api(`/recipes/${id}?factor=${f}`);
    }
  } catch { /* ohne Profil bleibt die Standardportion */ }
  const p = r.portion;
  const zutaten = p ? p.ingredients : r.ingredients;
  window.scrollTo(0, 0);
  main.replaceChildren(
    r.image_url ? bild(r, 'gross', r.title) : '',
    r.image_url ? nachweis(r.image_author, r.image_license, r.image_source) : '',
    el('h2', {}, r.title),
    el('div', {}, el('span', { class: 'pill' }, ROLLEN[r.role]), r.genuss ? el('span', { class: 'pill genuss' }, 'Genuss') : '', quelleBadge(r),
      el('span', { class: 'meta' }, [(r.tags?.length ? r.tags.join(', ') : r.category), r.prep_min ? `${r.prep_min} Min.` : '', `${r.servings} Portion(en)`, r.schwierigkeit].filter(Boolean).join(' · '))),
    el('div', { class: 'row' }, bewertung(r)),
    tagsZeile(r.tags),
    p?.hinweis ? el('p', { class: 'meta bz-hinweis' }, 'Blutzucker: ', p.hinweis) : '',
    p ? el('p', { class: 'fuerdich' }, `Deine Portion (${faktorText(p.factor)}): `, werte(p))
      : el('p', { class: r.estimated ? 'est' : '' }, werte(r), r.estimated ? ' (Schätzung)' : ` (${QUELLEN[r.nutrition_source]})`),
    r.sugar_free > 0 ? el('p', { class: 'meta' }, `Davon freier Zucker: ${zahl(p ? p.sugar_free : r.sugar_free)} g je Portion`) : '',
    r.tolerance_note && !r.adapted ? el('p', {}, '⚠ ', r.tolerance_note) : '', // angepasst: Hinweis steht unter den Schritten
    zutaten.length ? el('h3', {}, p ? 'Zutaten für deine Portion' : 'Zutaten') : '',
    el('ul', {}, ...zutaten.map(i => el('li', {}, `${menge(i.amount)} ${i.unit} ${i.name}`))),
    r.steps.length ? el('h3', {}, 'Zubereitung') : '',
    el('ol', {}, ...r.steps.map(s => el('li', {}, s))),
    ...quellenangabe(r),
    el('div', { class: 'row' },
      el('button', { class: 'btn sek', onclick: () => formular(r) }, 'Bearbeiten'),
      el('button', { class: 'btn gef', onclick: async () => { if (!confirm('Rezept löschen?')) return; try { await api('/recipes/' + id, { method: 'DELETE' }); liste(); } catch (x) { fehler(x); } } }, 'Löschen'),
      el('button', { class: 'btn', onclick: () => rezeptMengeDialog(r, p) }, 'Hinzufügen')));
}

  // Handyfotos sind oft 4–8 MB. 2560 px JPEG hält die Details und passt trotzdem bequem ins Limit.
const alsDatenUrl = (datei, maxKante = 2560) => new Promise((ok, fehler) => {
  const leser = new FileReader();
  leser.onerror = fehler;
  leser.onload = () => {
    const bild = new Image();
    bild.onerror = fehler;
    bild.onload = () => {
      const faktor = Math.min(1, maxKante / Math.max(bild.width || 1, bild.height || 1));
      if (faktor === 1 && datei.size <= 700 * 1024) { ok(leser.result); return; }
      const leinwand = document.createElement('canvas');
      leinwand.width = Math.max(1, Math.round(bild.width * faktor));
      leinwand.height = Math.max(1, Math.round(bild.height * faktor));
      leinwand.getContext('2d').drawImage(bild, 0, 0, leinwand.width, leinwand.height);
      ok(leinwand.toDataURL('image/jpeg', 0.82));
    };
    bild.src = String(leser.result);
  };
  leser.readAsDataURL(datei);
});

function formular(r = null, { merken = true } = {}) {
  // Der Editor ist ein Dialog über der Liste: kein URL-Wechsel beim Öffnen.
  const f = (name, label, type = 'text', extra = {}) => {
    const kopf = el('span', { class: 'p-label' }, label);
    if (extra.hilfe) kopf.append(el('small', { class: 'p-hilfe' }, extra.hilfe));
    return [el('label', { class: 'p-zeile p-feld', for: name }, kopf,
      el('input', { id: name, name, type, value: r?.[name] ?? extra.def ?? '', step: type === 'number' ? 'any' : null, min: type === 'number' ? 0 : null }))];
  };
  const rolle = el('select', { id: 'role', name: 'role' }, ...Object.entries(ROLLEN).map(([k, v]) => el('option', { value: k, selected: (r?.role ?? 'abend') === k }, v)));
  const quelle = el('select', { id: 'nutrition_source', name: 'nutrition_source' }, ...Object.entries(QUELLEN).map(([k, v]) => el('option', { value: k, selected: (r?.nutrition_source ?? 'eigen') === k }, v)));
  const schwierigkeit = el('select', { id: 'schwierigkeit', name: 'schwierigkeit' },
    el('option', { value: '', selected: !r?.schwierigkeit }, '—'),
    ...['einfach', 'mittel', 'anspruchsvoll'].map(v => el('option', { value: v, selected: r?.schwierigkeit === v }, v)));
  // Zutaten und Zubereitung genau wie im Tagebucheintrag: Anzeige mit "Bearbeiten", darunter ein Textfeld.
  const zutatenFeld = el('textarea', { rows: '6', id: 'zutaten', class: 'eintrag-edit-text', 'aria-label': 'Zutaten, eine pro Zeile' });
  zutatenFeld.value = (r?.ingredients ?? []).map(z => '- ' + zutatenZeile(z)).join('\n');
  const schritte = el('textarea', { rows: '6', id: 'steps', class: 'eintrag-edit-text', 'aria-label': 'Zubereitung, ein Schritt pro Zeile' });
  schritte.value = (r?.steps ?? []).map((t, i) => `${i + 1}. ${t}`).join('\n');
  const zutatenAnsicht = el('div');
  const zutatenRender = () => {
    const liste = zutatenAusText(zutatenFeld.value);
    zutatenAnsicht.replaceChildren(liste.length
      ? el('ul', { class: 'eintrag-zutaten' }, ...liste.map(z => el('li', {},
        el('b', {}, [z.amount != null ? String(z.amount).replace('.', ',') : '', z.unit || ''].filter(Boolean).join(' ') + (z.amount != null || z.unit ? ' ' : '')), z.name)))
      : el('p', { class: 'meta' }, 'Noch keine Zutaten.'));
  };
  const schritteAnsicht = el('div');
  const schritteRender = () => {
    const liste = schritteAusText(schritte.value);
    schritteAnsicht.replaceChildren(liste.length
      ? el('ol', { class: 'eintrag-schritte' }, ...liste.map(t => el('li', {}, t)))
      : el('p', { class: 'meta' }, 'Noch keine Zubereitung.'));
  };
  zutatenRender(); schritteRender();
  zutatenFeld.hidden = true; schritte.hidden = true;
  const umschalter = (feld, ansicht, rendern) => {
    const knopf = el('button', { type: 'button', class: 'eintrag-edit-knopf' }, 'Bearbeiten');
    knopf.addEventListener('click', () => {
      const bearbeiten = feld.hidden;
      feld.hidden = !bearbeiten; ansicht.hidden = bearbeiten;
      knopf.textContent = bearbeiten ? 'Fertig' : 'Bearbeiten';
      if (bearbeiten) feld.focus(); else rendern();
    });
    return knopf;
  };
  const zutatenKnopf = umschalter(zutatenFeld, zutatenAnsicht, zutatenRender);
  const schritteKnopf = umschalter(schritte, schritteAnsicht, schritteRender);

  // Einstellungen und Naehrwerte genauso wie Zutaten und Zubereitung:
  // erst die Werte als Liste, Felder erst nach "Bearbeiten".
  // Alle Werte liegen an einer Stelle und werden ueber "Bearbeiten >" in der Kopfkarte
  // geoeffnet - genau wie im Gegessen-Dialog. Keine eigenen Kaesten mehr.
  // Feste Kategorien fuer Rezepte. Eine bereits gesetzte, unbekannte Kategorie bleibt
  // als eigene Option erhalten, damit beim Bearbeiten nichts verloren geht.
  const KATEGORIEN = ['Frühstück', 'Mittagessen', 'Abendessen', 'Dessert', 'Suppe', 'Eintöpfe',
    'Salat', 'Beilagen', 'Brot', 'Backwaren', 'Zwischendurch', 'Getränke & Cocktails'];
  const kategorieWahl = el('select', { id: 'category', name: 'category' },
    el('option', { value: '' }, '–'),
    ...KATEGORIEN.map(k => el('option', { value: k, selected: r?.category === k }, k)));
  if (r?.category && !KATEGORIEN.includes(r.category)) {
    kategorieWahl.append(el('option', { value: r.category, selected: true }, r.category));
  }
  const werteFelder = el('div', { class: 'dialog-felder werte-zeilen' },
    el('div', { class: 'werte-gruppe' },
      el('h3', { class: 'werte-gruppe-titel' }, 'Einstellungen'),
      ...f('title', 'Titel', 'text', { hilfe: 'Name des Gerichts' }),
      el('label', { class: 'p-zeile p-feld' },
        el('span', { class: 'p-label' }, 'Kategorie', el('small', { class: 'p-hilfe' }, 'Einordnung, z. B. Pfanne oder Suppe')), kategorieWahl),
      el('label', { class: 'p-zeile p-feld', for: 'filter' },
        el('span', { class: 'p-label' }, 'Filter', el('small', { class: 'p-hilfe' }, 'Schlagwörter, mit Komma getrennt')),
        el('input', { id: 'filter', name: 'filter', type: 'text',
          value: (r?.tags ?? []).filter(t => t !== r?.category).join(', '),
          placeholder: 'Fisch, Kartoffeln' })),
      el('input', { type: 'hidden', name: 'role', value: r?.role ?? 'abend' }),
      ...f('prep_min', 'Zubereitung', 'number', { def: 0, hilfe: 'Dauer in Minuten' }),
      ...f('servings', 'Portionen', 'number', { def: 1, hilfe: 'Für wie viele Personen' }),
      el('label', { class: 'p-zeile p-feld' }, el('span', { class: 'p-label' }, 'Schwierigkeit', el('small', { class: 'p-hilfe' }, 'Von einfach bis anspruchsvoll')), schwierigkeit)),
    el('div', { class: 'werte-gruppe' },
      el('h3', { class: 'werte-gruppe-titel' }, 'N\u00e4hrwerte je Portion'),
      ...f('kcal', 'Kalorien (kcal)', 'number', { def: 0, hilfe: 'Brennwert je Portion' }),
      ...f('carbs', 'Kohlenhydrate (g)', 'number', { def: 0, hilfe: 'Gramm je Portion' }),
      ...f('protein', 'Eiweiß (g)', 'number', { def: 0, hilfe: 'Gramm je Portion' }),
      ...f('fat', 'Fett (g)', 'number', { def: 0, hilfe: 'Gramm je Portion' }),
      el('label', { class: 'p-zeile p-feld' }, el('span', { class: 'p-label' }, 'Quelle der Werte', el('small', { class: 'p-hilfe' }, 'Woher die Nährwerte stammen')), quelle)));
  werteFelder.hidden = true;
  const feldWert = n => ((form.elements[n] ?? document.getElementById(n))?.value ?? '');
  // Wie im Gegessen-Dialog: ein eigenes Fenster mit Zeilen links Label, rechts Feld.
  const bearbeitenOeffnen = () => {
    const halter = document.createComment('werte');
    werteFelder.replaceWith(halter);
    werteFelder.hidden = false;
    const zurueck = () => {
      if (!halter.isConnected) return;
      werteFelder.hidden = true;
      halter.replaceWith(werteFelder);
      vorschauAktualisieren();
    };
    const fenster = dialogOeffnen(el('form', { class: 'p-form eintrag-edit', onsubmit: (e) => {
      e.preventDefault();
      zurueck();
      fenster.close();
      form.requestSubmit();
    } },
      el('h2', {}, r ? 'Rezept bearbeiten' : 'Neues Rezept'),
      werteFelder,
      el('div', { class: 'row dialog-knoepfe' },
        el('button', { type: 'button', class: 'btn sek', onclick: () => fenster.close() }, 'Schließen'),
        el('button', { type: 'submit', class: 'btn' }, 'Speichern'))),
      r ? 'Rezept bearbeiten' : 'Neues Rezept');
    fenster.classList.add('eintrag-edit-fenster', 'profil-fenster', 'rezept-werte-fenster');
    fenster.addEventListener('close', zurueck, { once: true });
  };
  const notiz = el('textarea', { rows: '2', id: 'tolerance_note', class: 'eintrag-edit-text' });
  notiz.value = r?.tolerance_note ?? '';
  const notizAnsicht = el('div');
  const notizRender = () => {
    const text = notiz.value.trim();
    notizAnsicht.replaceChildren(el('p', { class: text ? '' : 'meta' }, text || 'Keine Hinweise.'));
  };
  notizRender(); notiz.hidden = true;
  const notizKnopf = umschalter(notiz, notizAnsicht, notizRender);
  const fehler = el('div', { class: 'err', role: 'alert' });
  let dlg = null;
  const form = el('form', { class: 'eintrag-detail rezept-editor', onsubmit: async e => {
    e.preventDefault();
    const g = n => form.elements[n].value;
    const kategorie = String(g('category') ?? '').trim();
    const filterListe = String(g('filter') ?? '').split(',').map(x => x.trim()).filter(Boolean);
    const tags = [...new Set([kategorie, ...filterListe].filter(Boolean))];
    const body = { title: g('title'), category: kategorie, tags, role: g('role'), prep_min: Number(g('prep_min')), servings: Number(g('servings')),
      schwierigkeit: g('schwierigkeit') || null,
      kcal: Number(g('kcal')), carbs: Number(g('carbs')), protein: Number(g('protein')), fat: Number(g('fat')), nutrition_source: g('nutrition_source'),
      tolerance_note: notiz.value,
      ingredients: zutatenAusText(zutatenFeld.value),
      steps: schritteAusText(schritte.value) };
    try {
      const s = await api(r ? '/recipes/' + r.id : '/recipes', { method: r ? 'PUT' : 'POST', body });
      // Nach dem Speichern zum Detail wechseln. Der Dialog schließt sich vorher, ohne den
      // History-Eintrag zurückzunehmen — sonst landet man wieder auf der Liste.
      if (fotoDaten) {
        try { await api('/recipes/' + s.id + '/foto', { method: 'POST', body: { daten: fotoDaten } }); }
        catch { /* Rezept steht trotzdem, das Foto fehlt dann nur */ }
      }
      if (dlg) { dlg.dataset.ohneHistory = '1'; dlg.close(); }
      const u = new URL(location.href);
      u.searchParams.set('view', 'recipes');
      u.searchParams.set('rezept', String(s.id));
      u.searchParams.delete('formular');
      history.replaceState({ view: 'recipes', rezept: s.id, tiefe: tiefeJetzt() }, '', `${u.pathname}${u.search}${u.hash}`);
      await detail(s.id, { merken: false });
    }
    catch (x) { fehler.textContent = (x.errors?.length ? x.errors.map(e => `${e.field}: ${e.message}`) : [x.message]).join(' · '); }
  } },
    el('div', { class: 'eintrag-karte rezept-karte' },
      el('div', { class: 'eintrag-karte-kopf' }, el('h3', {}, 'Verträglichkeits-Hinweise'), notizKnopf),
      notizAnsicht, notiz),
    werteFelder,
    el('div', { class: 'eintrag-karte' },
      el('div', { class: 'eintrag-karte-kopf' }, el('h3', {}, 'Zutaten'), zutatenKnopf),
      zutatenAnsicht, zutatenFeld),
    el('div', { class: 'eintrag-karte eintrag-zubereitung' },
      el('div', { class: 'eintrag-karte-kopf' }, el('h3', {}, 'Zubereitung'), schritteKnopf),
      schritteAnsicht, schritte),
    fehler,
    el('div', { class: 'row dialog-knoepfe' },
      el('button', { class: 'btn sek', type: 'button', onclick: () => { if (dlg) dlg.close(); else if (r) detail(r.id, { merken: false }); else liste(); } }, 'Abbrechen'),
      el('button', { class: 'btn', type: 'submit' }, 'Speichern')));

  // Kopfkarte wie im „Gegessen“-Detail: Titel, Eckdaten und die vier Hauptwerte.
  const vorschauName = el('div', { class: 'p-name' });
  const vorschauMeta = el('div', { class: 'p-ziel' });
  const vorschauWerte = el('div', { class: 'p-werte' },
    el('span', { class: 'kcal' }, el('b', {}), el('i', {}, 'kcal')),
    el('span', { class: 'kh' }, el('b', {}), el('i', {}, 'g KH')),
    el('span', { class: 'ew' }, el('b', {}), el('i', {}, 'g Eiweiß')),
    el('span', { class: 'fett' }, el('b', {}), el('i', {}, 'g Fett')));
  const vorschauBearbeiten = el('button', {
    type: 'button', class: 'p-bearbeiten', onclick: () => bearbeitenOeffnen(),
  }, 'Bearbeiten ›');
  // Foto wie im Tagebucheintrag: als Hintergrund der Kopfkarte, Kamera oben rechts.
  const setzeFoto = (url) => {
    if (!url) return;
    vorschau.classList.add('hat-foto');
    vorschau.style.setProperty('--eintrag-foto', `url("${url}")`);
  };
  // el() kennt kein innerHTML — das Kamera-Symbol wird deshalb direkt gesetzt.
  // Foto auch beim neuen Rezept: das Bild bleibt zuerst lokal und wird erst nach dem
  // Speichern hochgeladen, weil es vorher noch keine Rezept-ID gibt.
  let fotoDaten = null;
  const fotoKnopf = el('button', { type: 'button', class: 'eintrag-foto-knopf', title: 'Foto aufnehmen', 'aria-label': 'Foto aufnehmen' });
  fotoKnopf.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h2.2l1.3-2h9l1.3 2H20a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 20 18.5H4A1.5 1.5 0 0 1 2.5 17v-7A1.5 1.5 0 0 1 4 8.5z"/><path d="M12 15.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/></svg>';
  fotoKnopf.addEventListener('click', () => fotoKamera({ onFoto: async f => {
    try {
      fotoDaten = await alsDatenUrl(f);
      setzeFoto(fotoDaten);
    } catch (x) { fehler.textContent = fehlerText(x); }
  } }));
  const vorschau = el('div', { class: 'p-kopf p-kopf-statisch eintrag-kopf rezept-kopf' },
    vorschauName, vorschauMeta, vorschauWerte,
    el('div', { class: 'p-fuss' }, vorschauBearbeiten),
    fotoKnopf);
  if (r?.image) setzeFoto(r.image.startsWith('/') ? r.image : '/' + r.image);
  const vorschauAktualisieren = () => {
    const g = feldWert;
    vorschauName.textContent = g('title').trim() || (r ? 'Rezept bearbeiten' : 'Neues Rezept');
    vorschauMeta.textContent = [
      ROLLEN[g('role')],
      g('prep_min') ? `${g('prep_min')} Min.` : '',
      g('servings') ? `${g('servings')} Portion(en)` : '',
      g('schwierigkeit') || 'Schwierigkeit –',
    ].filter(Boolean).join(' · ');
    const werte = [g('kcal'), g('carbs'), g('protein'), g('fat')];
    [...vorschauWerte.querySelectorAll('b')].forEach((b, i) => {
      b.textContent = werte[i] === '' ? '–' : String(Math.round(Number(werte[i]) || 0));
    });
  };
  for (const name of ['title', 'role', 'prep_min', 'servings', 'schwierigkeit', 'kcal', 'carbs', 'protein', 'fat']) {
    form.elements[name]?.addEventListener('input', vorschauAktualisieren);
    form.elements[name]?.addEventListener('change', vorschauAktualisieren);
  }
  vorschauAktualisieren();

  dlg = dialogOeffnen(el('div', { class: 'rezept-editor-halter' }, vorschau, form),
    r ? 'Rezept bearbeiten' : 'Neues Rezept');
  return dlg;
}

// ---------- Gemeinsame Datumshelfer ----------
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const montag = (d = new Date()) => { const m = new Date(d.getFullYear(), d.getMonth(), d.getDate()); m.setDate(m.getDate() - (m.getDay() + 6) % 7); return iso(m); };
const plusTage = (ws, n) => { const [y, m, t] = ws.split('-').map(Number); return iso(new Date(y, m - 1, t + n)); };
const kurz = s => { const [, m, t] = s.split('-'); return `${t}.${m}.`; };
const kw = ws => { // ISO-Kalenderwoche (Donnerstag der Woche bestimmt das Jahr)
  const [y, m, t] = ws.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1, t + 3));
  const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - j) / 86400000 - 3 + (j.getUTCDay() + 6) % 7) / 7);
};
const fehlerText = x => (x.errors?.length ? x.errors.map(e => `${e.field}: ${e.message}`) : [x.message]).join(' · ');

// ---------- Ernährungs-App V3: Heute, Statistik, Foto und Swipe ----------
let statistikPeriode = 'week';
const ROLLEN_LANG = { fruehstueck: 'Frühstück', mittag: 'Mittag', abend: 'Abend', snack: 'Zwischendurch', getraenk: 'Getränk', dessert: 'Dessert' };

function ansichtKopf(titel, unter, ...aktionen) {
  return el('div', { class: 'v3-head' },
    el('div', { class: 'v3-head-copy' }, el('p', { class: 'v3-kicker' }, 'Kostbar'), el('h2', {}, titel), unter ? el('p', { class: 'meta' }, unter) : ''),
    aktionen.length ? el('div', { class: 'v3-head-actions' }, ...aktionen) : '');
}

// Wird gesetzt, wenn ein Dialog selbst history.back() auslöst: dann nur schließen,
// nicht die ganze Ansicht neu aufbauen (sonst springt die Seite an den Anfang).
let dialogRueckkehr = false;
let dialogAbbruchRueckkehr = false;

function dialogOeffnen(inhalt, label = 'Dialog') {
  const dlg = el('dialog', { class: 'mz-dialog', 'aria-label': label });
  dlg.dataset.history = '1';
  dlg.append(inhalt);
  // Grundordnung der Knopfleisten: Sekundäres (Schließen, Abbrechen, Zurück) links, Speichern rechts.
  const ordneKnoepfe = (wurzel) => {
    wurzel.querySelectorAll('.row').forEach((zeile) => {
      // Einmal geordnet bleibt geordnet. Sonst dreht der Observer seine eigene Mutation
      // endlos weiter, sobald zwei gleichrangige Knöpfe nebeneinander stehen.
      if (zeile.dataset.ordnung) return;
      const kinder = [...zeile.children];
      if (kinder.length < 2 || !kinder.every((k) => k.tagName === 'BUTTON')) return;
      if (!kinder[kinder.length - 1].classList.contains('sek')) return;
      // Sind alle Knöpfe sekundär, bleibt "Schließen" links stehen.
      if (kinder.every((k) => k.classList.contains('sek'))) return;
      zeile.dataset.ordnung = '1';
      zeile.replaceChildren(...kinder.reverse());
    });
  };
  const beobachter = new MutationObserver(() => ordneKnoepfe(dlg));
  beobachter.observe(dlg, { childList: true, subtree: true });
  dlg.addEventListener('click', (event) => { if (event.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    beobachter.disconnect();
    dlg.remove();
    // Per Zurück-Taste geschlossen? Dann den Eintrag nicht doppelt zurücknehmen.
    if (!dlg.dataset.ohneHistory && history.state?.dialog) { dialogRueckkehr = true; history.back(); }
  }, { once: true });
  document.body.append(dlg);
  dlg.showModal();
  history.pushState({ dialog: true, tiefe: tiefeJetzt() + 1 }, '');
  return dlg;
}

// Offene Fenster laden nach einer Änderung von außen ihren eigenen Stand neu.
// Die Fenster hängen dafür ihre vorhandene Lade-Funktion beim Öffnen an dlg.aktualisieren.
function dialogeAktualisieren() {
  for (const dlg of document.querySelectorAll('dialog[open]')) {
    if (typeof dlg.aktualisieren !== 'function') continue;
    // Wer gerade tippt, soll durch einen Eintrag aus dem Chat nichts verlieren.
    const aktiv = document.activeElement;
    if (aktiv && typeof dlg.contains === 'function' && dlg.contains(aktiv)
      && /^(INPUT|TEXTAREA|SELECT)$/.test(aktiv.tagName ?? '')) continue;
    try {
      const lauf = dlg.aktualisieren();
      if (lauf && typeof lauf.catch === 'function') lauf.catch(() => {});
    } catch { /* ein Fenster darf die übrigen nicht blockieren */ }
  }
}

const LEBENSMITTEL_TYPEN = { recipe: 'Rezept', product: 'Produkt', ingredient: 'Grundzutat', custom: 'Eigenes Lebensmittel' };
const PORTIONS_EINHEITEN = { g: 'g', ml: 'ml', stk: 'Stück', portion: 'Portion' };

function portionsEinheiten(type, selected, portions = []) {
  if (type === 'recipe' || type === 'custom') return [selected];
  const units = ['g', 'ml'];
  if (selected === 'stk' || portions.some(portion => portion.unit === 'stk')) units.push('stk');
  if (selected === 'portion') units.push('portion');
  return units;
}

function lebensmittelDialog({ date = todayIso(), meal = 'snack', query = '', modus = 'suche', autoKamera = false, onSaved = () => heute({ date }) } = {}) {
  const future = date > todayIso();
  meal ??= 'snack';
  const geplant = el('input', { type: 'checkbox', checked: future, disabled: future });
  const entryStatus = () => geplant.checked ? 'planned' : 'eaten';
  const inhalt = el('div', { class: 'mz-dialog-inhalt' });
  const titel = el('h2', {}, future ? 'Mahlzeit planen' : 'Eintrag hinzufügen');
  const unter = el('p', { class: 'meta' }, 'Suche in Produkten, Rezepten und Grundzutaten. Nährwerte werden erst nach deiner Bestätigung als Snapshot gespeichert.');
  const suche = el('input', { type: 'search', maxlength: 100, value: query, placeholder: 'z. B. Quark, Apfel oder ein Rezept', 'aria-label': 'Lebensmittel suchen' });
  const status = el('p', { class: 'v3-status', role: 'status', 'aria-live': 'polite' });
  const meldung = el('p', { class: 'err', role: 'alert' });
  const treffer = el('div', { class: 'v3-suche-liste' });
  const detail = el('section', { class: 'v3-portion', hidden: true });
  const fotoHost = el('div');
  let lebensmittelAnsicht = 'suche';
  const zurSuche = () => {
    lebensmittelAnsicht = 'suche';
    detail.hidden = true;
    inhalt.replaceChildren(...suchAnsicht);
    suche.focus();
  };
  const zurueck = () => el('button', { type: 'button', class: 'btn sek', onclick: zurSuche }, 'Zur Suche');

  const fotoBtn = el('button', { type: 'button', class: 'btn sek' }, 'Foto prüfen');
  fotoBtn.addEventListener('click', () => {
    lebensmittelAnsicht = 'foto';
    inhalt.replaceChildren(
      zurueck(),
      fotoHost,
      el('p', { class: 'meta' }, `Datum: ${formatDate(date)} · ${ROLLEN_LANG[meal]} · ${geplant.checked ? 'Geplant' : 'Gegessen'}`),
    );
    mountPhotoCapture(fotoHost, {
      endpoint: '/api/photo-estimation', searchEndpoint: '/api/products', mode: 'dataurl', autoKamera,
      openCamera: onFoto => fotoKamera({ onFoto }),
      onConfirm: async p => {
        try {
          await api('/diary', { method: 'POST', offline: true, body: {
            date, status: entryStatus(), role: meal, source_type: 'product', source_id: p.barcode,
            amount: p.amount_g, unit: 'g', preparation: 'verzehrfertig',
          } });
          dialog.close();
          await onSaved();
        } catch (e) { alert(fehlerText(e)); }
      },
    });
  });

  const zeigeAuswahl = (item) => {
    lebensmittelAnsicht = 'portion';
    const speicherfehler = el('p', { class: 'err', role: 'alert' });
    const portions = item.portions?.length ? item.portions : [{ label: '100 g', amount: 100, unit: item.nutrition?.basis === 'portion' ? 'portion' : 'g' }];
    const portionSelect = el('select', { 'aria-label': 'Portion' }, ...portions.map((p, i) => el('option', { value: String(i) }, p.label)));
    const menge = el('input', { type: 'number', min: '0.000001', max: '10000', step: 'any', required: true, value: String(portions[0].amount), 'aria-label': 'Menge', inputmode: 'decimal' });
    const einheit = el('select', { 'aria-label': 'Einheit' },
      ...portionsEinheiten(item.type, portions[0].unit, portions)
        .map(unit => el('option', { value: unit, selected: unit === portions[0].unit }, PORTIONS_EINHEITEN[unit])));
    const rolle = el('select', { 'aria-label': 'Mahlzeit' }, ...Object.entries(ROLLEN_LANG).map(([k, v]) => el('option', { value: k, selected: k === meal }, v)));
    const zubereitung = el('select', { 'aria-label': 'Zubereitung' }, ...['unbekannt', 'roh', 'gekocht', 'verzehrfertig'].map(v => el('option', { value: v, selected: v === (item.type === 'recipe' ? 'verzehrfertig' : 'unbekannt') }, v)));
    const portion = () => portions[Number(portionSelect.value)] ?? portions[0];
    portionSelect.addEventListener('change', () => {
      const p = portion();
      menge.value = String(p.amount);
      einheit.value = p.unit;
    });
    const basis = item.nutrition?.basis === 'entry'
      ? `${dez(portions[0].amount)} ${PORTIONS_EINHEITEN[portions[0].unit]}`
      : item.nutrition?.basis === 'portion' ? 'Portion' : '100 g';
    const nutrition = item.nutrition ?? {};
    const werte = [['kcal', 'kcal'], ['protein', 'g Eiweiß'], ['carbs', 'g Kohlenhydrate'], ['fat', 'g Fett'], ['salt', 'g Salz']]
      .map(([key, label]) => Number.isFinite(nutrition[key]) ? `${dez(nutrition[key])} ${label}` : null).filter(Boolean);
    const speichern = el('button', { type: 'submit', class: 'btn' }, geplant.checked ? 'Als geplant speichern' : 'Eintrag speichern');
    geplant.onchange = () => { speichern.textContent = geplant.checked ? 'Als geplant speichern' : 'Eintrag speichern'; };
    const form = el('form', { onsubmit: async event => {
      event.preventDefault();
      speichern.disabled = true;
      speicherfehler.textContent = '';
      try {
        await api('/diary', { method: 'POST', offline: true, body: {
          date, status: entryStatus(), role: rolle.value, source_type: item.type, source_id: item.source_id,
          amount: Number(menge.value), unit: einheit.value, preparation: zubereitung.value,
        } });
        dialog.close();
        await onSaved();
      } catch (e) { speicherfehler.textContent = fehlerText(e); speichern.disabled = false; }
    } },
      el('h3', {}, item.title),
      el('p', { class: 'meta' }, [LEBENSMITTEL_TYPEN[item.type], item.subtitle].filter(Boolean).join(' · ')),
      el('div', { class: 'v3-form-grid' },
        el('label', {}, 'Portion', portionSelect), el('label', {}, 'Menge', menge), el('label', {}, 'Einheit', einheit),
        el('label', {}, 'Mahlzeit', rolle), el('label', {}, 'Zubereitung', zubereitung)),
      el('p', { class: 'meta' }, werte.length ? `Je ${basis}: ${werte.join(' · ')}` : 'Nährwerte fehlen.'),
      speicherfehler, speichern);
    detail.replaceChildren(form);
    detail.hidden = false;
    form.querySelector('h3').tabIndex = -1;
    form.querySelector('h3').focus();
  };

  const suchen = async q => {
    lebensmittelAnsicht = 'suche';
    detail.hidden = true;
    meldung.textContent = '';
    if (q.length < 2) {
      status.textContent = 'Tippe mindestens zwei Zeichen ein – oder prüfe ein Foto.';
      treffer.replaceChildren();
      return;
    }
    status.textContent = 'Suche läuft …';
    try {
      const data = await api('/foods?limit=30&q=' + encodeURIComponent(q));
      if (q !== suche.value.trim()) return;
      status.textContent = data.items?.length ? `${data.items.length} Treffer` : 'Keine Treffer.';
      treffer.replaceChildren(...(data.items ?? []).map(item => el('button', {
        type: 'button', class: 'v3-treffer', onclick: () => zeigeAuswahl(item),
      },
        el('span', { class: 'v3-treffer-art' }, LEBENSMITTEL_TYPEN[item.type]),
        el('span', { class: 'v3-treffer-text' }, el('strong', {}, item.title), el('span', { class: 'meta' }, item.subtitle || '')),
        el('span', { class: 'v3-treffer-kcal' }, `${Math.round(item.nutrition?.kcal ?? 0)} kcal`))));
    } catch (e) { status.textContent = ''; meldung.textContent = fehlerText(e); }
  };
  let timer;
  suche.addEventListener('input', () => {
    clearTimeout(timer);
    detail.hidden = true;
    treffer.replaceChildren();
    timer = setTimeout(() => suchen(suche.value.trim()), 220);
  });

  function zurPortionspruefung(item) {
    inhalt.replaceChildren(...suchAnsicht);
    treffer.replaceChildren();
    status.textContent = '';
    meldung.textContent = '';
    zeigeAuswahl(item);
  }

  function eigenesLebensmittel() {
    lebensmittelAnsicht = 'manuell';
    const name = el('input', { type: 'text', required: true, maxlength: 200 });
    const amount = el('input', { type: 'number', inputmode: 'decimal', value: 100, min: 0.000001, max: 10000, step: 'any', required: true });
    const unit = el('select', { 'aria-label': 'Einheit' }, Object.entries(PORTIONS_EINHEITEN).map(([key, label]) => el('option', { value: key }, label)));
    const nutrition = [
      ['kcal', 'Kalorien (kcal)'], ['protein', 'Eiweiß (g)'], ['carbs', 'Kohlenhydrate (g)'],
      ['fat', 'Fett (g)'], ['fiber', 'Ballaststoffe (g, optional)'], ['salt', 'Salz (g, optional)'],
    ].map(([key, label]) => [key, label, el('input', {
      type: 'number', inputmode: 'decimal', min: 0, max: 5000, step: 'any', required: key !== 'fiber' && key !== 'salt',
    })]);
    const speichern = el('button', { type: 'submit', class: 'btn' }, 'Lebensmittel speichern und prüfen');
    const feedback = el('p', { role: 'alert', class: 'err' });
    const form = el('form', { onsubmit: async event => {
      event.preventDefault();
      speichern.disabled = true;
      feedback.textContent = '';
      try {
        const item = await api('/foods', { method: 'POST', body: {
          name: name.value.trim(), serving_amount: amount.valueAsNumber, serving_unit: unit.value,
          nutrition: Object.fromEntries(nutrition.map(([key, , input]) => [key, input.value === '' ? null : input.valueAsNumber])),
        } });
        if (dialog.open) zurPortionspruefung(item);
      } catch (error) {
        feedback.textContent = fehlerText(error);
        speichern.disabled = false;
      }
    } },
      el('h2', {}, 'Eigenes Lebensmittel'),
      el('label', {}, 'Name', name),
      el('div', { class: 'v3-form-grid' }, el('label', {}, 'Bezugsmenge', amount), el('label', {}, 'Einheit', unit)),
      el('p', {}, 'Gib die Nährwerte für diese Bezugsmenge ein.'),
      el('div', { class: 'v3-form-grid' }, nutrition.map(([, label, input]) => el('label', {}, label, input))),
      feedback, speichern);
    inhalt.replaceChildren(zurueck(), form);
    name.focus();
  }

  function barcodeEingeben() {
    lebensmittelAnsicht = 'barcode';
    const code = el('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]{4,20}', maxlength: 20, required: true });
    const meldung = el('p', { class: 'meta', role: 'status' });
    const finden = el('button', { type: 'submit', class: 'btn' }, 'Produkt suchen');
    const manuell = el('button', { type: 'button', class: 'btn sek', hidden: true, onclick: eigenesLebensmittel }, 'Eigenes Lebensmittel anlegen');
    const zurSucheKnopf = zurueck();
    const form = el('form', { onsubmit: async event => {
      event.preventDefault();
      finden.disabled = code.disabled = zurSucheKnopf.disabled = true;
      manuell.hidden = true;
      meldung.textContent = 'Produkt wird gesucht …';
      try {
        const product = await api('/products/' + encodeURIComponent(code.value));
        if (!dialog.open) return;
        const portions = [{ amount: 100, unit: 'g', label: '100 g' }];
        if (product.pack_amount > 0 && ['g', 'ml', 'kg', 'l'].includes(product.pack_unit) &&
            (product.pack_amount !== 100 || product.pack_unit !== 'g')) {
          // Liter und Kilo werden für die Rechnung in ml bzw. g umgesetzt, angezeigt bleibt die Packungsangabe.
          const gross = product.pack_unit === 'l' || product.pack_unit === 'kg';
          portions.push({
            amount: gross ? product.pack_amount * 1000 : product.pack_amount,
            unit: product.pack_unit === 'l' ? 'ml' : product.pack_unit === 'kg' ? 'g' : product.pack_unit,
            label: `Packung · ${dez(product.pack_amount)} ${EINHEIT[product.pack_unit] ?? product.pack_unit}`,
          });
        }
        zurPortionspruefung({
          type: 'product', source_id: product.barcode, title: product.name, subtitle: product.brand,
          nutrition: { ...product, basis: '100g' }, portions,
        });
      } catch (error) {
        meldung.textContent = fehlerText(error);
        manuell.hidden = error.status !== 404;
      } finally {
        finden.disabled = code.disabled = zurSucheKnopf.disabled = false;
      }
    } },
      el('h2', {}, 'Barcode eingeben'),
      el('label', {}, 'Barcode (4 bis 20 Ziffern)', code),
      el('p', { class: 'meta' }, 'Unbekannte Barcodes können bei Open Food Facts nachgeschlagen werden.'),
      finden, meldung, manuell);
    inhalt.replaceChildren(zurSucheKnopf, form);
    code.focus();
  }

  const suchAnsicht = [titel, el('p', { class: 'meta' }, formatDate(date)), unter,
    future ? '' : el('label', { class: 'check' }, geplant, ' Als geplant speichern'),
    suche, el('div', { class: 'heute-plan-aktionen' },
      el('button', { type: 'button', class: 'btn sek', onclick: barcodeEingeben }, 'Barcode eingeben'),
      fotoBtn, el('button', { type: 'button', class: 'btn sek', onclick: eigenesLebensmittel }, 'Eigenes Lebensmittel')),
    status, meldung, treffer, detail].filter(Boolean);
  inhalt.append(...suchAnsicht);
  const dialog = dialogOeffnen(inhalt, future ? 'Mahlzeit planen' : 'Lebensmittel erfassen');
  dialog.addEventListener('cancel', event => {
    if (lebensmittelAnsicht === 'suche') return;
    event.preventDefault();
    zurSuche();
  });
  if (modus === 'barcode') return barcodeEingeben();
  if (modus === 'foto') return fotoBtn.click();
  if (modus === 'manuell') return eigenesLebensmittel();
  if (query.trim()) suchen(query);
  else status.textContent = 'Tippe mindestens zwei Zeichen ein – oder prüfe ein Foto.';
}

// Markdown darf im Feld stehen: "- " und "1. " werden beim Auslesen entfernt, damit die Liste sauber bleibt.
const ohnePunkt = zeile => String(zeile).replace(/^\s*(?:[-*\u2022]|\d+[.)])\s+/, '').trim();
const zutatenZeile = z => [z.amount != null ? String(z.amount).replace('.', ',') : '', z.unit || '', z.name].filter(Boolean).join(' ');
const zutatenAusText = text => String(text ?? '').split('\n').map(ohnePunkt).filter(Boolean).slice(0, 40).map(zeile => {
  const treffer = zeile.match(/^([0-9]+(?:[.,][0-9]+)?)\s*([^\s0-9]+)?\s+(.+)$/);
  if (!treffer) return { name: zeile, amount: null, unit: null };
  return { name: treffer[3].trim(), amount: Number(treffer[1].replace(',', '.')), unit: treffer[2] || null };
});
const schritteAusText = text => String(text ?? '').split('\n').map(ohnePunkt).filter(Boolean).slice(0, 30);

function eintragBearbeitenDialog(entry, { date = entry.raw?.date ?? todayIso(), geplant = false, bestätigen = false,
  onSaved = () => heute({ date }) } = {}) {
  const raw = entry.raw ?? entry;
  // Einträge aus der Warteschlange existieren nur lokal. Änderungen müssen die
  // Absicht treffen; ein PATCH an eine erfundene Server-ID liefe ins Leere.
  const offlineNr = (entry.offline || String(entry.id ?? '').startsWith('offline-'))
    ? Number(String(entry.id ?? '').slice('offline-'.length)) : NaN;
  const offline = Number.isInteger(offlineNr);
  const speichernAendern = async (felder) => {
    if (!offline) return api('/diary/' + entry.id, { method: 'PATCH', body: felder });
    const absicht = await warteschlange.nachId(offlineNr);
    if (!absicht) throw new Error('Der Eintrag wurde inzwischen übertragen. Bitte öffne ihn erneut.');
    const alteMenge = Number(absicht?.rumpf?.amount) || 0;
    const neueMenge = Number(felder.amount ?? alteMenge) || 0;
    await warteschlange.aendern(offlineNr, {
      rumpf: felder,
      anzeige: angepassteAnzeige(absicht?.anzeige, alteMenge, neueMenge),
    });
    return { offline: true, wartet: true };
  };
  const menge = el('input', { type: 'number', min: '0.000001', max: '10000', step: 'any', required: true, 'aria-label': 'Menge' });
  menge.value = String(raw.amount ?? entry.amount ?? 1);
  const einheit = el('select', { 'aria-label': 'Einheit' },
    ...portionsEinheiten(raw.source_type, raw.unit).map(unit =>
      el('option', { value: unit, selected: unit === raw.unit }, PORTIONS_EINHEITEN[unit])));
  const rolle = el('select', { 'aria-label': 'Mahlzeit' }, ...Object.entries(ROLLEN_LANG).map(([k, v]) => el('option', { value: k, selected: k === raw.role }, v)));
  const uhrzeit = el('input', { type: 'time', 'aria-label': 'Uhrzeit', value: bestätigen ? HEUTE_UHR.format(new Date()) : raw.time });
  const zubereitung = el('select', { 'aria-label': 'Zubereitung' }, ...['unbekannt', 'roh', 'gekocht', 'verzehrfertig'].map(v => el('option', { value: v, selected: v === (raw.preparation || 'unbekannt') }, v)));
  const meldung = el('p', { class: 'err', role: 'alert' });
  const nw = raw.nutrition ?? entry.nutrition
    ?? (entry.offline ? { kcal: entry.kcal, carbs: entry.carbs, protein: entry.protein, fat: entry.fat } : {});
  const zutaten = (Array.isArray(raw.ingredients) ? raw.ingredients
    : Array.isArray(raw.snapshot?.ingredients) ? raw.snapshot.ingredients : []).filter(z => z?.name);
  const schritte = (Array.isArray(raw.steps) ? raw.steps
    : Array.isArray(raw.snapshot?.steps) ? raw.snapshot.steps : []).map(t => String(t ?? '').trim()).filter(Boolean);
  const speichern = el('button', { type: 'submit', class: 'btn' }, bestätigen ? 'Als gegessen bestätigen' : 'Speichern');
  const feldZeile = (label, feld) => el('label', { class: 'p-zeile p-feld' },
    el('span', { class: 'p-label' }, label), feld);

  // Restliche Nährwerte unten in der Karte, mit eigenem kleinen Fenster zum Nachtragen.
  const zahlText = (wert, einheit) => (wert == null || wert === '' ? '—' : `${String(Math.round(Number(wert) * 100) / 100).replace('.', ',')} ${einheit}`);
  const werteBearbeiten = () => {
    const fehler2 = el('p', { class: 'err', role: 'alert' });
    const speichern2 = el('button', { type: 'submit', class: 'btn' }, 'Speichern');
    const form2 = el('form', { class: 'p-form eintrag-edit', onsubmit: async (ereignis) => {
      ereignis.preventDefault(); fehler2.textContent = ''; speichern2.disabled = true;
      try {
        await speichernAendern({
          amount: Number(menge.value), unit: einheit.value, role: rolle.value, preparation: zubereitung.value,
          time: uhrzeit.value || undefined,
        });
        fenster2.close();
        dialog.close();
        await onSaved();
      } catch (x) { fehler2.textContent = fehlerText(x); speichern2.disabled = false; }
    } },
      el('h2', {}, 'Eintrag bearbeiten'),
      el('p', { class: 'meta' }, entry.title),
      el('div', { class: 'dialog-felder' },
        feldZeile('Menge', menge), feldZeile('Einheit', einheit),
        feldZeile('Mahlzeit', rolle), feldZeile('Uhrzeit', uhrzeit), feldZeile('Zubereitung', zubereitung)),
      fehler2,
      el('div', { class: 'row dialog-knoepfe' },
        el('button', { type: 'button', class: 'btn sek', onclick: () => fenster2.close() }, 'Schließen'),
        speichern2));
    const fenster2 = dialogOeffnen(form2, 'Eintrag bearbeiten');
    // Gleiche Optik wie im Profil-/Einstellungsfenster: Zeilen mit Label links, Feld rechts.
    fenster2.classList.add('eintrag-edit-fenster', 'profil-fenster');
  };

  const infoZeile = (label, wert) => el('div', { class: 'p-zeile p-info' },
    el('span', { class: 'p-label' }, label), el('span', { class: 'p-wert' }, wert));
  // Bild der Karte: eigenes Foto vor dem Rezeptbild. Antippen zeigt es groß, die Kamera ersetzt es.
  let kartenBild = raw.foto_url || raw.image_url || null;
  const kopfKarte = el('div', { class: 'p-kopf p-kopf-statisch eintrag-kopf' },
    el('div', { class: 'p-name' }, entry.title),
    el('div', { class: 'p-mail' }, [formatDate(date), geplant ? 'Geplant' : 'Gegessen'].join(' · ')),
    el('div', { class: 'p-ziel' }, [
      `${String(raw.amount ?? entry.amount ?? 1).replace('.', ',')} ${PORTIONS_EINHEITEN[raw.unit] ?? raw.unit ?? ''}`.trim(),
      ROLLEN_LANG[raw.role] ?? '',
      raw.time ? `${raw.time} Uhr` : '',
      raw.preparation ? `Zubereitung ${raw.preparation}` : 'Zubereitung unbekannt',
    ].filter(Boolean).join(' · ')),
    el('div', { class: 'p-werte' },
      el('span', { class: 'kcal' }, el('b', {}, formatKcal(nw.kcal ?? entry.kcal ?? 0)), el('i', {}, 'kcal')),
      el('span', { class: 'kh' }, el('b', {}, String(Math.round(nw.carbs ?? 0))), el('i', {}, 'g KH')),
      el('span', { class: 'ew' }, el('b', {}, String(Math.round(nw.protein ?? 0))), el('i', {}, 'g Eiweiß')),
      el('span', { class: 'fett' }, el('b', {}, String(Math.round(nw.fat ?? 0))), el('i', {}, 'g Fett'))),
    el('div', { class: 'p-fuss' },
      el('button', { type: 'button', class: 'p-bearbeiten', onclick: werteBearbeiten }, 'Bearbeiten ›')));
  const bildSetzen = () => {
    if (!kartenBild) {
      kopfKarte.classList.remove('hat-foto');
      kopfKarte.style.removeProperty('--eintrag-foto');
      return;
    }
    kopfKarte.classList.add('hat-foto');
    kopfKarte.style.setProperty('--eintrag-foto', `url("${String(kartenBild).replace(/"/g, '%22')}")`);
  };
  bildSetzen();

  const fotoKnopf = el('button', { type: 'button', class: 'eintrag-foto-knopf',
    'aria-label': 'Foto aufnehmen', title: 'Foto aufnehmen' }, svgKameraKlein());
  fotoKnopf.addEventListener('click', (ereignis) => {
    ereignis.stopPropagation();
    fotoKamera({ confirmLabel: 'Speichern', onFoto: (datei) => {
      // Sofort die lokale Vorschau zeigen, damit das Bild nicht erst nach dem Upload auftaucht.
      const vorschau = URL.createObjectURL(datei);
      kartenBild = vorschau;
      bildSetzen();
      const leser = new FileReader();
      leser.addEventListener('load', async () => {
        try {
          const { foto_url } = await api('/diary/' + entry.id + '/foto', { method: 'POST', body: { daten: String(leser.result) } });
          // Foto am Eintrag selbst hinterlegen. Sonst kennt nur diese Karte das Bild,
          // und beim Schließen und erneuten Öffnen wäre es wieder weg.
          const frisch = foto_url + (String(foto_url).includes('?') ? '&' : '?') + 'v=' + Date.now();
          raw.foto_url = frisch;
          kartenBild = frisch;
          bildSetzen();
          zeigeGespeichert('Foto gespeichert.');
        } catch (x) {
          kartenBild = raw.foto_url || raw.image_url || null;
          bildSetzen();
          meldung.textContent = fehlerText(x);
        } finally {
          // Erst freigeben, wenn der Browser die Vorschau sicher gezeichnet hat.
          setTimeout(() => URL.revokeObjectURL(vorschau), 5000);
        }
      });
      leser.readAsDataURL(datei);
    } });
  });
  if (!offline) kopfKarte.append(fotoKnopf);

  // Tipp aufs Bild öffnet es groß — wie bei den Produktbildern.
  kopfKarte.addEventListener('click', (ereignis) => {
    if (ereignis.target.closest('button')) return;
    bildGrossZeigen(kartenBild, entry.title);
  });
  const alsRezept = el('button', { type: 'button', class: 'btn sek', onclick: async () => {
    alsRezept.disabled = true;
    try {
      const treffer = await api('/recipes?q=' + encodeURIComponent(entry.title)).catch(() => null);
      const liste = Array.isArray(treffer) ? treffer : [];
      if (liste.some(r => String(r.title ?? '').trim().toLowerCase() === String(entry.title).trim().toLowerCase())) {
        zeigeGespeichert('Existiert schon.');
        return;
      }
      const rolleRezept = ['fruehstueck', 'mittag', 'abend', 'snack'].includes(raw.role) ? raw.role : 'abend';
      await api('/recipes', { method: 'POST', body: {
        title: String(entry.title).trim(), category: 'Eigene Rezepte', role: rolleRezept,
        prep_min: Number(raw.prep_min ?? 0) || 0, servings: Number(raw.portionen ?? 1) || 1,
        schwierigkeit: raw.schwierigkeit || null,
        kcal: Number(nw.kcal ?? 0), carbs: Number(nw.carbs ?? 0), protein: Number(nw.protein ?? 0), fat: Number(nw.fat ?? 0),
        nutrition_source: 'eigen',
        ingredients: zutaten.map(z => ({ name: String(z.name), amount: Number(z.amount ?? 0), unit: z.unit || 'g' })),
        steps: schritte,
        image: raw.image_url ? String(raw.image_url).replace(/^\//, '') : undefined,
      } });
      zeigeGespeichert('Als Rezept gespeichert.');
    } catch (x) {
      meldung.textContent = fehlerText(x);
    } finally { if (!alsRezept.dataset.fest) alsRezept.disabled = false; }
  } }, 'Zu Rezepten hinzufügen');

  // Kommt der Eintrag aus dem Rezeptkatalog, gibt es das Rezept schon — Knopf bleibt ausgegraut.
  if (raw.source_type === 'recipe') {
    alsRezept.disabled = true;
    alsRezept.dataset.fest = '1';
    alsRezept.textContent = 'Rezept existiert schon';
    alsRezept.title = 'Dieses Rezept steht schon in deiner Sammlung';
  }
  // Zutaten und Zubereitung hängen am Eintrag: hier direkt bearbeiten, eine Zutat bzw. ein Schritt pro Zeile.
  const zutatenFeld = el('textarea', { class: 'eintrag-edit-text', rows: '6', 'aria-label': 'Zutaten, eine pro Zeile' });
  const schritteFeld = el('textarea', { class: 'eintrag-edit-text', rows: '6', 'aria-label': 'Zubereitung, ein Schritt pro Zeile' });
  zutatenFeld.value = zutaten.map(z => '- ' + zutatenZeile(z)).join('\n');
  schritteFeld.value = schritte.map((t, i) => `${i + 1}. ${t}`).join('\n');
  let zutatenGeaendert = false;
  let schritteGeaendert = false;
  zutatenFeld.addEventListener('input', () => { zutatenGeaendert = true; });
  schritteFeld.addEventListener('input', () => { schritteGeaendert = true; });
  const zutatenUl = liste => el('ul', { class: 'eintrag-zutaten' }, ...liste.map(z => el('li', {},
    el('b', {}, [z.amount != null ? String(z.amount).replace('.', ',') : '', z.unit || ''].filter(Boolean).join(' ') + (z.amount != null || z.unit ? ' ' : '')),
    z.name)));
  const schritteOl = liste => el('ol', { class: 'eintrag-schritte' }, ...liste.map(text => el('li', {}, text)));
  const zutatenBlock = () => {
    const liste = zutatenAusText(zutatenFeld.value);
    return liste.length ? zutatenUl(liste) : el('p', { class: 'meta' }, 'Noch keine Zutaten.');
  };
  const schritteBlock = () => {
    const liste = schritteAusText(schritteFeld.value);
    return liste.length ? schritteOl(liste) : el('p', { class: 'meta' }, 'Noch keine Zubereitung.');
  };
  const zutatenAnsicht = el('div', {}, zutatenBlock());
  const schritteAnsicht = el('div', {}, schritteBlock());
  zutatenFeld.hidden = true; schritteFeld.hidden = true;
  const umschalter = (feld, ansicht, knopf, geaendert, rendern) => {
    const bearbeiten = feld.hidden;
    feld.hidden = !bearbeiten;
    ansicht.hidden = bearbeiten;
    knopf.textContent = bearbeiten ? 'Fertig' : 'Bearbeiten';
    if (bearbeiten) feld.focus();
    else { geaendert(); ansicht.replaceChildren(rendern()); }
  };
  const zutatenKnopf = el('button', { type: 'button', class: 'eintrag-edit-knopf' }, 'Bearbeiten');
  const schritteKnopf = el('button', { type: 'button', class: 'eintrag-edit-knopf' }, 'Bearbeiten');
  zutatenKnopf.addEventListener('click', () => umschalter(zutatenFeld, zutatenAnsicht, zutatenKnopf,
    () => { zutatenGeaendert = true; }, zutatenBlock));
  schritteKnopf.addEventListener('click', () => umschalter(schritteFeld, schritteAnsicht, schritteKnopf,
    () => { schritteGeaendert = true; }, schritteBlock));
  const zutatenKarte = el('div', { class: 'eintrag-karte' },
    el('div', { class: 'eintrag-karte-kopf' }, el('h3', {}, 'Zutaten'), zutatenKnopf),
    zutatenAnsicht, zutatenFeld);
  const schritteKarte = el('div', { class: 'eintrag-karte eintrag-zubereitung' },
    el('div', { class: 'eintrag-karte-kopf' }, el('h3', {}, 'Zubereitung'), schritteKnopf),
    schritteAnsicht, schritteFeld);

  const form = el('form', { onsubmit: async e => {
    e.preventDefault(); meldung.textContent = ''; speichern.disabled = true;
    try {
      await speichernAendern({
        amount: Number(menge.value), unit: einheit.value, role: rolle.value, preparation: zubereitung.value,
        time: uhrzeit.value || undefined,
        ...(zutatenGeaendert ? { ingredients: zutatenAusText(zutatenFeld.value) } : {}),
        ...(schritteGeaendert ? { steps: schritteAusText(schritteFeld.value) } : {}),
        ...(bestätigen ? { status: 'eaten' } : {}),
      });
      dialog.close();
      await onSaved();
    } catch (x) { meldung.textContent = fehlerText(x); speichern.disabled = false; }
  } },
    kopfKarte,
    zutatenKarte,
    schritteKarte,
    el('p', { class: 'meta' }, 'Mengenänderungen rechnen aus dem gespeicherten Nährwert-Snapshot und verändern keine Katalogquelle.'),
    meldung,
    el('div', { class: 'row dialog-knoepfe' },
      el('button', { type: 'button', class: 'btn sek', onclick: () => dialog.close() }, 'Schließen'),
      alsRezept,
      bestätigen ? speichern : null));
  const dialog = dialogOeffnen(form, bestätigen ? 'Geplante Mahlzeit bestätigen' : 'Tagebucheintrag bearbeiten');
}

// Grobe Essenszeiten je Mahlzeit — nur Orientierung, kein Zwang.
const ZEITFENSTER = { fruehstueck: [6, 10], mittag: [11, 14], snack: [15, 17], abend: [17, 21] };
const zeitfensterText = (rolle) => {
  const f = ZEITFENSTER[rolle];
  return f ? `${f[0]}–${f[1]} Uhr` : '';
};
const zeitfensterPasst = (rolle) => {
  const f = ZEITFENSTER[rolle];
  if (!f) return false;
  const stunde = new Date().getHours();
  return stunde >= f[0] && stunde <= f[1];
};

function vorschlaege(date, aktualisieren, { knopf: mitKnopf = true } = {}) {
  const status = el('p', { class: 'meta', role: 'status' });
  const mahlzeitenstatus = el('ul', { class: 'heute-mahlzeitenstatus', 'aria-label': 'Frühstück, Mittag und Abend', hidden: true });
  const inhalt = el('div');
  const panel = el('section', { id: 'vorschlaege', class: 'v3-card vorschlaege-panel',
    'aria-label': 'Vorschläge', hidden: true }, status, inhalt);
  // Der grüne Knopf holt bei jedem Druck einen neuen Satz Vorschläge; der separate Knopf darunter entfällt.
  const knopf = el('button', { type: 'button', class: 'btn vorschlaege-start',
    'aria-controls': 'vorschlaege', 'aria-expanded': 'false', onclick: () => zeigeVorschlaege() },
  mitKnopf ? 'Was passt jetzt?' : 'Vorschläge');
  let laedt = false;
  let speichert = false;
  let lauf = 0;
  let ausgewaehlt;

  function zeigeVorschlaege(role) {
    if (laedt || speichert) return;
    ausgewaehlt = role;
    panel.hidden = false;
    knopf.setAttribute('aria-expanded', 'true');
    laden();
  }

  function url(statusOnly) {
    const query = new URLSearchParams({ date, time: HEUTE_UHR.format(new Date()), limit: '6' });
    if (statusOnly) query.set('status_only', '1');
    else {
      if (ausgewaehlt) query.set('meal', ausgewaehlt);
      query.set('seed', String(lauf += 1));
    }
    return `/suggestions?${query}`;
  }

  function zeigeMahlzeiten(meals) {
    if (!Array.isArray(meals) || !meals.length) return;
    const texte = { eaten: 'Gegessen', planned: 'Geplant', open: 'Offen' };
    mahlzeitenstatus.replaceChildren(...meals.map(({ role, status }) => {
      const inhalt = [el('strong', {}, ROLLEN_LANG[role]), el('span', {}, texte[status])];
      return el('li', { 'data-status': status }, status === 'open'
        ? el('button', { type: 'button', 'aria-label': `Vorschläge für ${ROLLEN_LANG[role]}`,
          'aria-controls': panel.id, onclick: () => zeigeVorschlaege(role) }, inhalt) : inhalt);
    }));
    mahlzeitenstatus.hidden = false;
  }

  api(url(true)).then(({ meals }) => zeigeMahlzeiten(meals)).catch(() => {});

  async function laden() {
    if (laedt || speichert) return;
    laedt = true;
    status.textContent = 'Vorschläge werden geladen …';
    inhalt.replaceChildren();
    try {
      const { items, meal, meals, empty_reason } = await api(url(false));
      zeigeMahlzeiten(meals);
      if (!items.length) {
        status.textContent = ({
          allergens: 'Keine passenden Vorschläge mit ausreichenden Allergenangaben.',
          budget: 'Kein Vorschlag passt ins verbleibende Kalorienbudget.',
          meal_recorded: 'Diese Mahlzeit ist bereits gegessen oder geplant.',
        })[empty_reason] ?? 'Keine passenden Vorschläge gefunden.';
        inhalt.append(el('button', { type: 'button', class: 'btn sek',
          onclick: () => lebensmittelDialog({ date }) }, 'Lebensmittel suchen'));
        return;
      }
      const rollen = new Set(items.map(item => item.meal ?? meal).filter(Boolean));
      status.textContent = rollen.size === 1 ? `Vorschläge für ${ROLLEN_LANG[[...rollen][0]] ?? 'diese Mahlzeit'}`
        : 'Vorschläge für offene Mahlzeiten';
      inhalt.append(el('ul', { class: 'vorschlaege-liste' }, ...items.map(karte)));
    } catch (error) {
      status.textContent = '';
      inhalt.append(el('p', { class: 'err', role: 'alert' }, 'Vorschläge konnten nicht geladen werden. ', fehlerText(error)),
        el('button', { type: 'button', class: 'btn sek', onclick: () => { knopf.focus(); laden(); } }, 'Erneut versuchen'));
    } finally {
      laedt = false;
    }
  }

  function karte(item) {
    const { name, kcal, carbs, protein, fat, fiber, salt } = item;
    const produkt = item.source === 'product';
    const portion = produkt ? { amount: 100, unit: 'g' } : { amount: 1, unit: 'portion' };
    const quelle = ({ recipe: 'Rezept', product: 'Produkt' })[item.source] ?? item.source;
    const naehrwert = (wert, einheit) => Number.isFinite(wert) ? `${dez(wert)} ${einheit}` : 'keine Angabe';
    const fehleranzeige = el('p', { class: 'err', role: 'alert' });
    const buchen = async () => {
      if (speichert) return;
      speichert = true;
      const hatteFokus = inhalt.contains(document.activeElement);
      if (hatteFokus) knopf.focus();
      for (const button of inhalt.querySelectorAll('button')) button.disabled = true;
      hinzufuegen.textContent = 'Wird eingetragen …';
      fehleranzeige.textContent = '';
      try {
        const quelleDaten = item.source_id != null && ['recipe', 'product', 'ingredient', 'custom'].includes(item.source)
          ? { source_type: item.source, source_id: String(item.source_id) }
          : { source_type: 'manual', title: name, nutrition: { kcal, carbs, protein, fat, fiber, salt } };
        await api('/diary', { method: 'POST', offline: true, body: {
          date, ...quelleDaten, ...portion, time: HEUTE_UHR.format(new Date()),
          role: Object.hasOwn(ROLLEN_LANG, item.meal) ? item.meal : undefined, ki: true,
        } });
      } catch (error) {
        speichert = false;
        fehleranzeige.textContent = 'Eintrag konnte nicht gespeichert werden. ' + fehlerText(error);
        for (const button of inhalt.querySelectorAll('button')) button.disabled = false;
        hinzufuegen.textContent = 'Erneut versuchen';
        hinzufuegen.setAttribute('aria-label', `${name} erneut hinzufügen versuchen`);
        if (hatteFokus && document.activeElement === knopf) hinzufuegen.focus();
        return;
      }
      if (panel.isConnected) await aktualisieren(`„${name}“ wurde eingetragen.`,
        document.activeElement === knopf);
    };
    const hinzufuegen = el('button', { type: 'button', class: 'btn sek',
      'aria-label': `${name} hinzufügen`, onclick: buchen }, 'Hinzufügen');
    // Schneller Ersatz: holt einen Vorschlag, der noch nicht in der Liste steht.
    const schluessel = (v) => `${v.source}:${v.source_id ?? v.name}`;
    const ersetzen = el('button', { type: 'button', class: 'vorschlag-icon vorschlag-ersetzen',
      title: 'Anderen Vorschlag holen', 'aria-label': `Anderen Vorschlag für ${name}`, onclick: async () => {
        if (laedt || speichert || ersetzen.disabled) return;
        ersetzen.disabled = true;
        ersetzen.classList.add('laedt');
        try {
          const query = new URLSearchParams({ date, time: HEUTE_UHR.format(new Date()), limit: '20', seed: String(lauf += 1) });
          if (item.meal) query.set('meal', item.meal);
          const antwort = await api(`/suggestions?${query}`);
          const vorhanden = new Set([...inhalt.querySelectorAll('li.vorschlag')].map((k) => k.dataset.key));
          const ersatz = (Array.isArray(antwort?.items) ? antwort.items : []).find((k) => !vorhanden.has(schluessel(k)));
          if (!ersatz) { ersetzen.disabled = false; ersetzen.classList.remove('laedt'); ersetzen.title = 'Kein Ersatz gefunden'; return; }
          li.replaceWith(karte(ersatz));
        } catch (error) {
          ersetzen.disabled = false;
          ersetzen.classList.remove('laedt');
          fehleranzeige.textContent = fehlerText(error);
        }
      } }, '↻');
    // Verwerfen blendet nur diese Karte aus, der Vorschlag bleibt sonst unberührt.
    const verwerfen = el('button', { type: 'button', class: 'vorschlag-icon vorschlag-verwerfen',
      title: 'Vorschlag verwerfen', 'aria-label': `${name} verwerfen`, onclick: () => li.remove() }, '✕');
    const fenster = zeitfensterText(item.meal);
    const passtJetzt = zeitfensterPasst(item.meal);
    const li = el('li', { class: `vorschlag${passtJetzt ? ' ist-jetzt' : ''}`, 'data-key': schluessel(item) },
      el('div', { class: 'vorschlag-aktionen' }, ersetzen, verwerfen),
      el('h4', {}, name),
      el('p', { class: 'meta' },
        fenster ? el('span', { class: 'vorschlag-zeit' }, passtJetzt ? `${fenster} · jetzt` : fenster) : null,
        fenster ? ' ' : null,
        [ROLLEN_LANG[item.meal], produkt ? '100 g' : '1 Portion', naehrwert(kcal, 'kcal')].filter(Boolean).join(' · ')),
      el('ul', { class: 'vorschlag-makros', 'aria-label': 'Makros je Portion' },
        ...[['Eiweiß', protein], ['Ballaststoffe', fiber], ['Fett', fat], ['Kohlenhydrate', carbs]]
          .map(([label, wert]) => el('li', {}, `${label}: ${naehrwert(wert, 'g')}`))),
      (() => {
        const zutaten = item.source === 'recipe' && Array.isArray(item.ingredients)
          ? item.ingredients.filter(z => z?.name) : [];
        if (!zutaten.length) return '';
        return el('p', { class: 'meta vorschlag-zutaten' }, 'Zutaten: ',
          zutaten.slice(0, 10).map(z => `${z.amount != null ? `${dez(z.amount)} ${z.unit || 'g'} ` : ''}${z.name}`).join(', '),
          zutaten.length > 10 ? ' …' : '');
      })(),
      (() => {
        const schritte = item.source === 'recipe' && Array.isArray(item.zubereitung) ? item.zubereitung.filter(Boolean) : [];
        if (!schritte.length) return '';
        return el('details', { class: 'vorschlag-zubereitung' },
          el('summary', {}, `Zubereitung (${schritte.length} Schritte)`),
          el('ol', {}, ...schritte.map(schritt => el('li', {}, schritt))));
      })(),
      item.reason ? el('p', { class: 'meta' }, item.reason) : '',
      quelle ? el('p', { class: 'meta' }, `Quelle: ${quelle}`) : '',
      hinzufuegen,
      fehleranzeige);
    return li;
  }

  const bereich = el('div', { class: 'vorschlaege' }, ...[mahlzeitenstatus, mitKnopf ? knopf : null, panel].filter(Boolean));
  bereich.panel = panel;
  if (!mitKnopf) bereich.hidden = true;
  bereich.oeffnen = () => {
    bereich.hidden = false;
    if (panel.hidden) zeigeVorschlaege();
  };
  return bereich;
}

// Fünf Makros teilen sich den Außenring. Bogenlänge exakt nach Gramm-Ziel,
// Füllstand nach gegessenem Anteil.
const RING_MAKROS = [
  ['protein', 'Eiweiß', '#7aa8ff'],
  ['fiber', 'Ballaststoffe', '#8fd694'],
  ['fat', 'Fett', '#ffb27a'],
  ['carbs', 'Kohlenhydrate', '#ffd166'],
  ['salt', 'Salz', '#ff92a8'],
];

function ringVerlauf(segmente) {
  const gesamt = segmente.reduce((summe, s) => summe + s.ziel, 0) || 1;
  const anteile = segmente.map(s => s.ziel / gesamt * 100);
  const stops = [];
  let pos = 0;
  segmente.forEach((segment, index) => {
    const breite = anteile[index];
    const start = pos;
    const ende = pos + breite;
    pos = ende;
    const fuell = segment.ziel > 0 ? Math.max(0, Math.min(1, segment.ist / segment.ziel)) : 0;
    const fuellEnde = start + breite * fuell;
    const luecke = Math.min(.8, breite * .25);
    if (fuell > 0) stops.push(`${segment.farbe} ${start}% ${fuellEnde}%`);
    stops.push(`${segment.farbe}22 ${fuellEnde}% ${ende - luecke}%`);
    stops.push(`transparent ${ende - luecke}% ${ende}%`);
  });
  return `conic-gradient(from 0deg, ${stops.join(', ')})`;
}

function heuteTagesbilanz(bilanz, model, { date, wasserAktualisieren } = {}) {
  const { targets, totals, remaining, raw } = model;
  const hatZiel = targets.kcal > 0;
  const drueber = hatZiel && remaining.kcal < 0;
  const anteil = hatZiel ? Math.max(0, Math.min(100, totals.kcal / targets.kcal * 100)) : 0;
  const segmente = RING_MAKROS
    .map(([key, label, farbe]) => ({
      key, label, farbe,
      ziel: Number(targets[key] ?? raw?.targets?.[key]) || 0,
      ist: Number(totals[key] ?? raw?.totals?.[key]) || 0,
    }))
    .filter(segment => segment.ziel > 0);
  const mitte = el('div', { class: 'heute-ring-mitte' }, heuteWasserRegler(date, wasserAktualisieren));
  const ring = el('div', { class: drueber ? 'heute-ring heute-ring-drueber' : 'heute-ring' }, mitte);
  ring.setAttribute('aria-label', hatZiel
    ? `Tagesbilanz: ${formatNumber(Math.abs(remaining.kcal))} kcal ${drueber ? 'über Tagesziel' : 'übrig'}`
    : `Tagesbilanz: ${formatNumber(totals.kcal)} kcal gegessen`);
  ring.style.setProperty('--heute-fortschritt', `${anteil}%`);
  // Der Aussenring zeigt nur den Kalorienverlauf. Die Makrowerte stehen als
  // Beschriftung daneben, der Ring bleibt ein einziger zusammenhaengender Bogen.

  // Makros als Legende links und rechts vom Ring.
  // Beschriftung sitzt am jeweiligen Bogen: Winkel aus Start und Breite des Segments.
  const gesamtZiel = segmente.reduce((summe, s) => summe + s.ziel, 0) || 1;
  let lauf = 0;
  const beschriftungen = segmente.map(segment => {
    const breite = segment.ziel / gesamtZiel * 100;
    const mitte = lauf + breite / 2;
    lauf += breite;
    const winkel = (-90 + mitte * 3.6) * Math.PI / 180;
    // Salz sitzt am oberen Rand und braucht einen kleinen Versatz nach unten links.
    const versatz = segment.key === 'salt' ? { x: -5, y: -.2 } : { x: 0, y: 0 };
    const x = 50 + 45 * Math.cos(winkel) + versatz.x;
    const y = 50 + 45 * Math.sin(winkel) + versatz.y;
    const ueber = segment.ziel > 0 && segment.ist > segment.ziel;
    const rechts = Math.cos(winkel) >= 0;
    const seite = Math.abs(Math.cos(winkel)) < .35 ? ' ist-mitte' : rechts ? ' ist-rechts' : ' ist-links';
    const punkt = el('span', { class: 'heute-legende-punkt' });
    punkt.style.background = segment.farbe;
    const label = el('div', {
      class: `heute-ring-label${seite}`,
    },
      el('span', { class: 'heute-ring-label-name' },
        punkt,
        segment.label),
      el('strong', { class: ueber ? 'ist-ueber' : '' },
        `${formatNumber(segment.ist)} / ${formatNumber(segment.ziel)} g`));
    // Über CSSOM setzen: ein style-Attribut würde von der CSP blockiert.
    label.style.left = `${x.toFixed(2)}%`;
    label.style.top = `${y.toFixed(2)}%`;
    return label;
  });
  const buehne = el('div', { class: 'heute-ring-buehne' }, ring, ...beschriftungen);

  bilanz.removeAttribute('aria-labelledby');
  bilanz.setAttribute('aria-label', 'Tagesbilanz');
  bilanz.replaceChildren(buehne);
}

const HEUTE_ICONS = {
  heute: 'M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9',
  recipes: 'M4 5h6a2 2 0 0 1 2 2v13a3 3 0 0 0-3-2H4zM20 5h-6a2 2 0 0 0-2 2v13a3 3 0 0 1 3-2h5z',
  products: 'M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10',
  profil: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  suche: 'M21 21l-4.5-4.5M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
  barcode: 'M3 6v12M7 6v12M10 6v12M14 6v12M17 6v12M21 6v12',
  foto: 'M8 5l2-2h4l2 2h4a1 1 0 0 1 1 1v13H3V6a1 1 0 0 1 1-1zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  manuell: 'M12 5v14M5 12h14',
  plus: 'M12 5v14M5 12h14',
  ki: 'M12 3l1.75 5.25L19 10l-5.25 1.75L12 17l-1.75-5.25L5 10l5.25-1.75zM18.8 15.8l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7z',
  menue: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  stats: 'M4 20V11M10 20V5M16 20v-6M21 20H3',
  zurueck: 'M15 6l-6 6 6 6',
};

function heuteSymbol(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'heute-symbol');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', HEUTE_ICONS[name]);
  svg.append(path);
  return svg;
}

const WOCHENTAG = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const HEUTE_DATUM = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const HEUTE_UHR = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// Eigener Kalender statt <input type="date">: Der native Wähler ist im gestreamten Browserbild nicht zu sehen.
const DATUM_MONAT = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const DATUM_WTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

let offenerDatumsWaehler = null;

function datumsWaehler({ anchor, date, onPick, onHeute }) {
  // Zweiter Klick auf dieselbe Stelle schließt den Kalender wieder.
  if (offenerDatumsWaehler?.anchor === anchor) { offenerDatumsWaehler.schliessen(); return null; }
  document.querySelector('.datum-pop')?.remove();
  const gewaehlt = date;
  const start = new Date(`${date}T12:00:00`);
  let sichtbar = new Date(start.getFullYear(), start.getMonth(), 1);
  const pop = el('div', { class: 'datum-pop', role: 'dialog', 'aria-label': 'Datum wählen' });
  const kopf = el('div', { class: 'datum-pop-kopf' });
  const zurueck = el('button', { type: 'button', class: 'datum-pop-pfeil', 'aria-label': 'Voriger Monat' }, '‹');
  const vor = el('button', { type: 'button', class: 'datum-pop-pfeil', 'aria-label': 'Nächster Monat' }, '›');
  const titel = el('strong', { class: 'datum-pop-titel' });
  const raster = el('div', { class: 'datum-pop-raster' });
  kopf.append(zurueck, titel, vor);
  const heuteFeld = el('button', { type: 'button', class: 'datum-pop-heute' }, 'Heute');
  pop.append(kopf, raster, el('div', { class: 'datum-pop-fuss' }, heuteFeld));

  const schliessen = (perHistory = false) => {
    pop.remove();
    document.removeEventListener('pointerdown', aussen, true);
    document.removeEventListener('keydown', tasten, true);
    if (offenerDatumsWaehler?.anchor === anchor) offenerDatumsWaehler = null;
    if (anchor?.isConnected) anchor.focus({ preventScroll: true });
    if (!perHistory && history.state?.overlay === 'datum') {
      overlayRueckkehr = true;
      history.back();
    }
  };
  function aussen(event) { if (!pop.contains(event.target) && !(anchor && anchor.contains(event.target))) schliessen(); }
  function tasten(event) { if (event.key === 'Escape') { event.stopPropagation(); schliessen(); } }

  const zeichnen = () => {
    titel.textContent = DATUM_MONAT.format(sichtbar);
    const jahr = sichtbar.getFullYear();
    const monat = sichtbar.getMonth();
    const versatz = (new Date(jahr, monat, 1).getDay() + 6) % 7;
    const tage = new Date(jahr, monat + 1, 0).getDate();
    const zellen = DATUM_WTAGE.map(t => el('span', { class: 'datum-pop-wtag' }, t));
    for (let i = 0; i < versatz; i += 1) zellen.push(el('span', { class: 'datum-pop-leer' }));
    const heuteIsoTag = todayIso();
    for (let tag = 1; tag <= tage; tag += 1) {
      const iso = `${jahr}-${String(monat + 1).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
      const knopf = el('button', { type: 'button', class: 'datum-pop-tag', 'aria-pressed': String(iso === gewaehlt), 'aria-label': formatDate(iso, { weekday: true, long: true }) }, String(tag));
      if (iso === gewaehlt) knopf.classList.add('ist-gewaehlt');
      if (iso === heuteIsoTag) knopf.classList.add('ist-heute');
      knopf.addEventListener('click', () => { schliessen(); onPick(iso); });
      zellen.push(knopf);
    }
    raster.replaceChildren(...zellen);
  };
  heuteFeld.addEventListener('click', () => {
    schliessen();
    if (onHeute) onHeute();
    else onPick?.(todayIso());
  });
  zurueck.addEventListener('click', () => { sichtbar = new Date(sichtbar.getFullYear(), sichtbar.getMonth() - 1, 1); zeichnen(); });
  vor.addEventListener('click', () => { sichtbar = new Date(sichtbar.getFullYear(), sichtbar.getMonth() + 1, 1); zeichnen(); });
  zeichnen();

  document.body.append(pop);
  const rect = anchor.getBoundingClientRect();
  const breite = pop.offsetWidth || 300;
  const hoehe = pop.offsetHeight || 340;
  const platzUnten = window.innerHeight - rect.bottom - 12;
  pop.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - breite - 8))}px`;
  pop.style.top = `${hoehe + 8 > platzUnten ? Math.max(8, rect.top - hoehe - 8) : rect.bottom + 8}px`;
  document.addEventListener('pointerdown', aussen, true);
  document.addEventListener('keydown', tasten, true);
  offenerDatumsWaehler = { anchor, schliessen };
  history.pushState({ overlay: 'datum', tiefe: tiefeJetzt() + 1 }, '');
  pop.querySelector('.ist-gewaehlt')?.focus({ preventScroll: true });
  return pop;
}

function zeigeUhrzeit(uhr) {
  const zeit = HEUTE_UHR.format(new Date());
  uhr.dateTime = zeit;
  uhr.textContent = zeit;
}

function heuteWochenleiste(date, today) {
  const auswahl = new Date(`${date}T12:00:00`);
  const montag = (auswahl.getDay() + 6) % 7;
  const buttons = Array.from({ length: 7 }, (_, index) => {
    const tag = new Date(auswahl);
    tag.setDate(tag.getDate() - montag + index);
    const iso = todayIso(tag);
    return el('button', { type: 'button', class: 'heute-tag', 'data-datum': iso,
      'aria-label': formatDate(iso, { weekday: true, long: true }),
      'aria-current': iso === today ? 'date' : null,
      'aria-pressed': String(iso === date),
      onclick: () => heute({ date: iso, fokus: true }).catch(fehler),
    }, el('span', {}, WOCHENTAG.format(tag).replace('.', '')), el('span', {}, tag.getDate()));
  });
  const springe = wochen => {
    const ziel = new Date(`${date}T12:00:00`);
    ziel.setDate(ziel.getDate() + wochen * 7);
    const zielIso = todayIso(ziel);
    if (zielIso !== date) heute({ date: zielIso, fokus: true }).catch(fehler);
  };
  const pfeil = (richtung, label) => el('button', {
    type: 'button', class: 'heute-woche-pfeil', 'aria-label': label, title: label,
    onclick: () => springe(richtung),
  }, richtung < 0 ? '‹' : '›');
  const tage = el('div', { class: 'heute-wochenleiste-inner' }, buttons);

  // Kalorienstand je Tag: der Füllstand zeigt, wie viel vom Tagesziel erreicht ist.
  const fuellen = async () => {
    const montag = new Date(`${date}T12:00:00`);
    montag.setDate(montag.getDate() - ((montag.getDay() + 6) % 7));
    const sonntag = new Date(montag);
    sonntag.setDate(sonntag.getDate() + 6);
    try {
      const daten = await api(`/stats?period=week&end=${todayIso(sonntag)}`);
      for (const tag of daten?.days ?? []) {
        const knopf = tage.querySelector(`[data-datum="${tag.date}"]`);
        if (!knopf || !tag.has_data) continue;
        const kcal = Number(tag.kcal) || 0;
        const ziel = Number(tag.target_kcal) || 0;
        const prozent = ziel > 0 ? Math.max(0, Math.min(100, Math.round(kcal / ziel * 100))) : 0;
        const fuell = el('span', { class: 'heute-tag-fuell', 'aria-hidden': 'true' });
        knopf.prepend(fuell);
        requestAnimationFrame(() => knopf.style.setProperty('--fuell', prozent + '%'));
        knopf.title = ziel > 0
          ? `${formatNumber(kcal)} von ${formatNumber(ziel)} kcal`
          : `${formatNumber(kcal)} kcal`;
      }
    } catch { /* Ohne Daten bleibt die Leiste neutral. */ }
  };
  fuellen();
  const leiste = el('div', { class: 'heute-wochenleiste', role: 'group', 'aria-label': 'Tage dieser Woche' },
    pfeil(-1, 'Vorige Woche'), tage, pfeil(1, 'Nächste Woche'));

  // Wischen wechselt die Woche: rechts = zurück, links = vor (wie ein Kalenderblatt).
  let startX = null, startY = null, gewischt = false;
  leiste.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.buttons !== 1) return;
    startX = event.clientX; startY = event.clientY; gewischt = false;
  });
  leiste.addEventListener('pointerup', event => {
    if (startX === null) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    startX = startY = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
    gewischt = true;
    springe(dx < 0 ? 1 : -1);
  });
  leiste.addEventListener('pointercancel', () => { startX = startY = null; });
  leiste.addEventListener('click', event => {
    if (!gewischt) return;
    gewischt = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);
  return leiste;
}

function heuteWasserRegler(date, wasserAktualisieren) {
  const regler = el('div', {
    class: 'heute-wasser-regler',
    role: 'slider',
    tabindex: '0',
    'aria-label': 'Wasser: anklicken oder gedrückt halten und nach oben oder unten ziehen',
    'aria-orientation': 'vertical',
    'aria-valuemin': '0',
    'aria-valuemax': '5000',
  });
  const label = el('span', { class: 'heute-wasser-label' }, 'Wasser');
  const wert = el('strong', { class: 'heute-wasser-wert' }, '0,00 l');
  const ziel = el('span', { class: 'heute-wasser-ziel' }, 'von 2,0 l');
  const delta = el('span', { class: 'heute-wasser-delta', hidden: true, 'aria-hidden': 'true' });
  const blasen = el('span', { class: 'heute-wasser-blasen', 'aria-hidden': 'true' });
  const zufall = (min, max) => Math.random() * (max - min) + min;
  for (let i = 0; i < 14; i++) {
    const klein = i < 9;
    const blase = el('span', { class: `heute-wasser-blase ${klein ? 'ist-klein' : 'ist-gross'}` });
    const groesse = klein ? zufall(4, 5.5) : zufall(8, 11);
    blase.style.left = `${zufall(8, 92).toFixed(1)}%`;
    blase.style.width = `${groesse.toFixed(1)}px`;
    blase.style.height = `${groesse.toFixed(1)}px`;
    // Bewegung per Web Animation API: unabhängig von CSS-Caches und Systemeinstellungen.
    blase.style.setProperty('--blase-y', `${zufall(42, klein ? 86 : 78).toFixed(0)}%`);
    const dauer = zufall(klein ? 7 : 11, klein ? 13 : 19);
    const versatz = zufall(0, dauer);
    // Start am unteren Rand und weit über die Oberkante hinaus, damit die Blasen aufsteigen.
    const strecke = window.matchMedia?.('(max-width: 760px)').matches ? 300 : 420;
    blase.animate?.(
      [{ transform: 'translateY(0) scale(.85)', opacity: 0 },
       { opacity: 1, offset: .12 },
       { transform: `translateY(-${strecke}px) scale(1.06)`, opacity: 0 }],
      { duration: dauer * 1000, delay: -versatz * 1000, iterations: Infinity, easing: 'linear' });
    blasen.append(blase);
  }
  regler.append(blasen, label, wert, ziel, delta);
  regler.title = 'Anklicken oder gedrückt halten und nach oben oder unten ziehen';

  let ml = 0, zielMl = 2000;
  const liter = (n, stellen = 2) => `${(n / 1000).toFixed(stellen).replace('.', ',')} l`;
  const zeichnen = (neu, melden = true) => {
    ml = Math.max(0, Math.min(5000, Math.round(neu / 10) * 10));
    const prozent = zielMl > 0 ? Math.min(100, ml / zielMl * 100) : 0;
    regler.style.setProperty('--wasser', `${prozent.toFixed(1)}%`);
    wert.textContent = liter(ml);
    ziel.textContent = `von ${liter(zielMl, 1)}`;
    regler.setAttribute('aria-valuemax', String(Math.max(5000, zielMl)));
    regler.setAttribute('aria-valuenow', String(ml));
    regler.setAttribute('aria-valuetext', `${liter(ml)} von ${liter(zielMl, 1)}`);
    if (melden) wasserAktualisieren?.(ml, zielMl);
  };

  api(`/water?date=${date}`).then(daten => {
    zielMl = Math.max(1, Number(daten?.target_ml) || 2000);
    zeichnen(Number(daten?.ml) || 0, false);
  }).catch(() => zeichnen(0, false));

  let letzteY = 0, akkumMl = 0, startWert = 0, aktiv = false, timer = null, deltaTimer = null, bewegt = false, sicherung = Promise.resolve();
  const deltaZeigen = unterschied => {
    if (!unterschied) { delta.hidden = true; return; }
    delta.hidden = false;
    delta.textContent = `${unterschied > 0 ? '+' : '−'}${Math.abs(unterschied) >= 1000 ? liter(Math.abs(unterschied)) : `${Math.abs(unterschied)} ml`}`;
  };
  const sichern = () => {
    const stand = ml;
    sicherung = sicherung.catch(() => {}).then(async () => {
      const daten = await api('/water', { method: 'PUT', body: { date, ml: stand }, offline: true });
      zielMl = Math.max(1, Number(daten?.target_ml) || zielMl);
      if (!aktiv) zeichnen(Number(daten?.ml) || stand);
    });
    return sicherung;
  };
  const spaeterSichern = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; sichern().catch(() => {}); }, 450);
  };
  // 5 ml je Pixel: eine Fingerbewegung über den ganzen Ring ergibt rund einen Liter.
  // Der Wert summiert sich auf, statt am Finger zu kleben, damit auch 3-4 l erreichbar sind.
  const ML_PRO_PX = 5;
  const bewegen = event => {
    if (!aktiv) return;
    event.preventDefault();
    const strecke = (letzteY - event.clientY) * ML_PRO_PX;
    letzteY = event.clientY;
    if (!bewegt) {
      akkumMl += strecke;
      if (Math.abs(akkumMl - startWert) < 15) return;
      bewegt = true;
    } else {
      akkumMl += strecke;
    }
    const neu = Math.max(0, Math.min(5000, Math.round(akkumMl / 10) * 10));
    if (neu === ml) { deltaZeigen(ml - startWert); return; }
    zeichnen(neu);
    deltaZeigen(ml - startWert);
    spaeterSichern();
  };
  const aufraeumen = () => {
    window.removeEventListener('pointermove', bewegen);
    window.removeEventListener('pointerup', loslassen);
    window.removeEventListener('pointercancel', loslassen);
    window.removeEventListener('blur', loslassen);
    clearTimeout(timer);
    timer = null;
  };
  const beenden = async () => {
    if (!aktiv) return;
    aktiv = false;
    aufraeumen();
    regler.classList.remove('ist-aktiv');
    clearTimeout(deltaTimer);
    if (!delta.hidden) deltaTimer = setTimeout(() => { delta.hidden = true; deltaTimer = null; }, 2500);
    bewegt = false;
    try { await sichern(); } catch { /* Der zuletzt gezeigte Wert bleibt stehen. */ }
  };
  const loslassen = event => {
    // Ein reiner Klick ohne Ziehen setzt den Stand auf die angetippte Höhe.
    // Beim Ziehen passiert das nicht, damit der Wert nicht unter den Finger springt.
    if (aktiv && !bewegt && event && event.type === 'pointerup') {
      const flaeche = regler.getBoundingClientRect();
      const anteil = Math.max(0, Math.min(1, (flaeche.bottom - event.clientY) / flaeche.height));
      const vorher = ml;
      zeichnen(Math.round(anteil * zielMl / 10) * 10);
      startWert = ml;
      deltaZeigen(ml - vorher);
    }
    beenden();
  };

  regler.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    regler.focus({ preventScroll: true });
    aktiv = true;
    letzteY = event.clientY;
    akkumMl = ml;
    startWert = ml;
    bewegt = false;
    regler.classList.add('ist-aktiv');
    regler.setPointerCapture?.(event.pointerId);
    window.addEventListener('pointermove', bewegen, { passive: false });
    window.addEventListener('pointerup', loslassen);
    window.addEventListener('pointercancel', loslassen);
    window.addEventListener('blur', loslassen);
  });
  regler.addEventListener('keydown', async event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const vorher = ml;
    const schritt = event.shiftKey ? 500 : 100;
    const neu = Math.max(0, Math.min(5000, ml + (event.key === 'ArrowUp' ? schritt : -schritt)));
    if (neu === vorher) return;
    zeichnen(neu);
    try { await sichern(); } catch { zeichnen(vorher); }
  });
  return regler;
}

function heuteWasserMakro(date) {
  const karte = el('div', { class: 'nv-macro', 'data-macro': 'water' });
  const wert = el('strong', {}, 'Wird geladen …');
  const kopf = el('div', { class: 'nv-macro-head' }, el('span', {}, 'Wasser'), wert);
  const fuell = el('span', { class: 'nv-progress-fill' });
  const balken = el('div', { class: 'nv-progress', role: 'progressbar', 'aria-valuemin': 0 }, fuell);
  const hinweis = el('span', { class: 'nv-meta' });
  karte.append(kopf, balken, hinweis);

  let manuell = false;
  const zeichnen = daten => {
    const ml = Math.max(0, Number(daten?.ml) || 0);
    const ziel = Math.max(1, Number(daten?.target_ml) || 2000);
    const prozent = Math.min(100, ml / ziel * 100);
    const aktuell = `${(ml / 1000).toFixed(2).replace('.', ',')} l`;
    const gesamt = `${(ziel / 1000).toFixed(1).replace('.', ',')} l`;
    wert.textContent = `${aktuell} / ${gesamt}`;
    fuell.style.width = `${prozent.toFixed(1)}%`;
    balken.setAttribute('aria-label', `Wasser: ${aktuell} von ${gesamt}`);
    balken.setAttribute('aria-valuemax', String(ziel));
    balken.setAttribute('aria-valuenow', String(Math.min(ml, ziel)));
    balken.setAttribute('aria-valuetext', `${aktuell} von ${gesamt}`);
    hinweis.textContent = prozent >= 100 ? 'Ziel erreicht' : '';
  };

  karte.aktualisieren = (ml, ziel) => { manuell = true; zeichnen({ ml, target_ml: ziel }); };
  api(`/water?date=${date}`).then(daten => { if (!manuell) zeichnen(daten); }).catch(() => { if (!manuell) zeichnen({ ml: 0 }); });
  return karte;
}

function heuteMetriken(model, date) {
  const { optional, weight, entry_count, planned_entries, profileConfigured } = model.raw;
  const gewicht = weight?.latest?.weight_kg;
  const hatGewicht = Number.isFinite(gewicht);
  const anzahl = planned_entries?.length ?? 0;
  const statistikWert = el('strong', {}, 'Letzte 7 Tage');
  const statistikHinweis = el('p', {}, 'Wird geladen …');
  const statistikFeld = el('div', { id: 'heute-statistik', hidden: true, tabindex: '-1' });
  let statistikGeladen = false;
  const statistikKnopf = el('button', { type: 'button', class: 'nv-btn nv-btn-ghost', 'aria-controls': statistikFeld.id,
    'aria-expanded': 'false', onclick: async () => {
      statistikFeld.hidden = !statistikFeld.hidden;
      statistikKnopf.setAttribute('aria-expanded', String(!statistikFeld.hidden));
      if (statistikFeld.hidden) return;
      if (!statistikGeladen) {
        statistikGeladen = true;
        await renderStats(statistikFeld, { end: date, period: statistikPeriode, request: api,
          onPeriodChange: ({ period }) => { statistikPeriode = period; } });
      }
      if (!statistikFeld.hidden && statistikFeld.isConnected) statistikFeld.focus();
    },
  }, 'Statistik ansehen');
  api(`/stats?period=week&end=${encodeURIComponent(date)}`).then(({ aggregate }) => {
    if (aggregate?.days_with_data > 0) {
      statistikWert.textContent = `Ø ${formatKcal(aggregate.avg_kcal)}`;
      statistikHinweis.textContent = `${aggregate.days_with_data} von 7 Tagen erfasst`;
    } else statistikHinweis.textContent = 'Noch keine erfassten Tage';
  }).catch(() => { statistikHinweis.textContent = 'Vorschau gerade nicht verfügbar'; });

  const widgets = el('div', { class: 'heute-metriken' },
    el('section', { class: 'heute-metrik' }, el('h3', {}, 'Ziele'),
      el('strong', {}, formatKcal(model.targets.kcal)), el('p', {}, profileConfigured ? 'Tagesziel' : 'Standardziel'),
      el('button', { type: 'button', class: 'nv-btn nv-btn-ghost', onclick: oeffneAssistent },
        profileConfigured ? 'Ziele bearbeiten' : 'Profil einrichten')),
    el('section', { class: 'heute-metrik' }, el('h3', {}, 'Statistik'), statistikWert, statistikHinweis, statistikKnopf),
    optional?.weightTracking === false ? null : el('section', { class: 'heute-metrik' },
      el('h3', {}, 'Gewicht'), el('strong', {}, hatGewicht ? `${dez(gewicht)} kg` : '–'),
      el('button', { type: 'button', class: 'nv-btn nv-btn-ghost', onclick: () => profilDetails().catch(fehler) }, 'Gewicht eintragen')),
    el('section', { class: 'heute-metrik' }, el('h3', {}, 'Tagebuch'),
      el('strong', {}, `${entry_count ?? model.entries.length} erfasst`),
      el('p', {}, `${anzahl} geplant`)));
  return el('div', { class: 'heute-widgetbereich' }, widgets, statistikFeld);
}

// Home-Kacheln: Reihenfolge und Sichtbarkeit liegen pro Gerät im Browser.
const HOME_WIDGETS = WIDGETS.map(widget => [widget.id, widget.titel, widget.standardAn]);
const WIDGET_SYMBOL = {
  woche: '▦', bilanz: '◔', aktionen: '✚', budget: '◎', gewicht: '⚖', blutzucker: '🩸', fasten: '⏱',
  supplements: '💊', notiz: '📝', tagebuch: '📖', ziele: '🎯', statistik: '📊',
  geplant: '🗓', verlauf: '📋', schritte: '👟', schlaf: '🌙', aktivitaet: '🏃', glp1: '💉',
  liste: '📦',
};

function homeLayoutStandard() {
  return { version: 2, order: HOME_WIDGETS.map(([id]) => id), an: HOME_WIDGETS.filter(([, , an]) => an).map(([id]) => id) };
}

function homeLayoutLaden() {
  const standard = homeLayoutStandard();
  try {
    const roh = JSON.parse(ls.get('home') || 'null');
    if (!roh) return standard;
    const bekannt = HOME_WIDGETS.map(([id]) => id);
    // Ein Layout aus der alten Widget-Liste (Wochenleiste, Ziele, Statistik, Schritte ...) ist nicht mehr
    // sinnvoll und wird einmalig durch den neuen Standard ersetzt.
    if ((roh.order ?? []).some(id => !bekannt.includes(id))) return standard;
    // Alte gespeicherte Reihenfolge einmalig auf die Entwurfs-Reihenfolge ziehen.
    // Die Auswahl (an) bleibt erhalten, nur die Reihenfolge wird neu gesetzt.
    if (roh.version !== 2) {
      return { version: 2, order: standard.order, an: (roh.an ?? standard.an).filter(id => bekannt.includes(id)) };
    }
    const order = [...(roh.order ?? []).filter(id => bekannt.includes(id)),
      ...standard.order.filter(id => !(roh.order ?? []).includes(id))];
    const an = (roh.an ?? standard.an).filter(id => bekannt.includes(id));
    // Neu hinzugekommene Widgets einmalig anzeigen, wenn das gespeicherte Layout sie noch nicht kennt.
    const altReihe = roh.order ?? [];
    for (const id of standard.order) if (!altReihe.includes(id) && !an.includes(id)) an.push(id);
    return { order, an };
  } catch { return standard; }
}

// Widget-Auswahl als eigenes Raster-Fenster: alles auf einen Blick, scrollbar, ohne winziges Popup.
function widgetAuswahl() {
  const layout = homeLayoutLaden();
  const inhalt = el('div');
  const dlg = dialogOeffnen(inhalt, 'Widgets');
  dlg.classList.add('profil-fenster');
  const grid = el('div', { class: 'widget-grid' });

  // Reihenfolge per Griff verschieben: Reihe folgt dem Finger, die anderen rutschen nach.
  let zieh = null;
  let ziehId = null;
  const reihenfolgeMerken = () => {
    layout.order = [...grid.querySelectorAll('.widget-zeile')].map((z) => z.dataset.id).filter(Boolean);
    homeLayoutSpeichern(layout);
  };
  const ziehBewegen = (e) => {
    if (!zieh) return;
    e.preventDefault();
    const ziel = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.widget-zeile');
    if (!ziel || ziel === zieh || !grid.contains(ziel)) return;
    const r = ziel.getBoundingClientRect();
    grid.insertBefore(zieh, e.clientY < r.top + r.height / 2 ? ziel : ziel.nextSibling);
  };
  const ziehEnde = () => {
    if (!zieh) return;
    zieh.classList.remove('zieht');
    try { if (ziehId != null && grid.hasPointerCapture(ziehId)) grid.releasePointerCapture(ziehId); } catch { /* egal */ }
    zieh = null;
    ziehId = null;
    window.removeEventListener('pointermove', ziehBewegen);
    window.removeEventListener('pointerup', ziehEnde);
    window.removeEventListener('pointercancel', ziehEnde);
    reihenfolgeMerken();
  };
  const ziehStart = (e, zeile) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    zieh = zeile;
    ziehId = e.pointerId;
    zeile.classList.add('zieht');
    try { grid.setPointerCapture(ziehId); } catch { /* egal */ }
    window.addEventListener('pointermove', ziehBewegen, { passive: false });
    window.addEventListener('pointerup', ziehEnde);
    window.addEventListener('pointercancel', ziehEnde);
  };

  const zeichnen = () => {
    grid.replaceChildren(...layout.order.map((id) => {
      const label = HOME_WIDGETS.find(([key]) => key === id)?.[1] ?? id;
      const an = layout.an.includes(id);
      const schalter = el('input', { type: 'checkbox', checked: an, 'aria-label': `${label} an oder aus` });
      schalter.addEventListener('change', () => {
        layout.an = schalter.checked ? [...new Set([...layout.an, id])] : layout.an.filter((key) => key !== id);
        homeLayoutSpeichern(layout);
        zeichnen();
      });
      const griff = el('span', {
        class: 'widget-griff', role: 'button', tabindex: '0',
        'aria-label': `${label} verschieben`, title: 'Festhalten und verschieben',
      }, '⠿');
      griff.addEventListener('pointerdown', (e) => ziehStart(e, zeile));
      griff.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const nachbar = e.key === 'ArrowUp' ? zeile.previousElementSibling : zeile.nextElementSibling;
        if (!nachbar) return;
        if (e.key === 'ArrowUp') grid.insertBefore(zeile, nachbar);
        else grid.insertBefore(nachbar, zeile);
        nachbar.focus?.();
        zeile.focus?.();
        reihenfolgeMerken();
      });
      const zeile = el('div', { class: 'widget-zeile' + (an ? ' an' : ''), 'data-id': id },
        griff,
        el('span', { class: 'widget-symbol', 'aria-hidden': 'true' }, WIDGET_SYMBOL[id] ?? '▦'),
        el('span', { class: 'widget-name' }, label),
        el('label', { class: 'p-schalter widget-schalter' }, schalter));
      return zeile;
    }));
  };
  zeichnen();
  inhalt.append(
    grid,
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn sek', onclick: () => { dlg.close(); heute().catch(fehler); } }, 'Fertig')));
  return dlg;
}

function homeLayoutSpeichern(layout) {
  try { ls.set('home', JSON.stringify(layout)); } catch { /* privater Modus */ }
}

function kiKopfKnopf(date, aktualisieren = () => ansichtAktualisieren(), kcal = null) {
  return el('button', {
    type: 'button', class: 'home-menue-knopf heute-ki-knopf',
    'aria-label': 'KI-Chat öffnen', title: 'KI-Chat',
    onclick: () => kiChat({ date: date || todayIso(), aktualisieren, kcal }),
  }, heuteSymbol('ki'));
}

function homeMenueKnopf(date, { widgets = true } = {}) {
  const layout = homeLayoutLaden();
  const knopf = el('button', {
    type: 'button', class: 'home-menue-knopf', 'aria-label': 'Mehr', 'aria-expanded': 'false', title: 'Mehr',
  }, heuteSymbol('menue'));
  const panel = el('div', { class: 'home-menue', hidden: true });
  const schliessen = (perHistory = false, danach = null) => {
    const warOffen = !panel.hidden;
    panel.hidden = true;
    panel.remove();
    document.removeEventListener('pointerdown', aussen);
    knopf.setAttribute('aria-expanded', 'false');
    if (offenesHomeMenue?.panel === panel) offenesHomeMenue = null;
    // Wie beim Datumswaehler: der eigene Eintrag muss weg, bevor es weitergeht.
    if (warOffen && !perHistory && ['menue', 'menue-info'].includes(history.state?.overlay)) {
      overlayRueckkehr = danach || true;
      history.go(history.state.overlay === 'menue-info' ? -2 : -1);
    } else {
      danach?.();
    }
  };
  const speichern = () => {
    homeLayoutSpeichern(layout);
    if (document.body.classList.contains('heute-theme')) heute({ date }).catch(fehler);
  };
  const liste = el('div', { class: 'home-menue-liste' });
  layout.order.forEach((id, index) => {
    const label = HOME_WIDGETS.find(([key]) => key === id)?.[1] ?? id;
    const schalter = el('input', { type: 'checkbox', class: 'home-menue-schalter', checked: layout.an.includes(id), 'aria-label': `${label} an oder aus` });
    schalter.addEventListener('change', () => {
      layout.an = schalter.checked ? [...new Set([...layout.an, id])] : layout.an.filter(key => key !== id);
      speichern();
    });
    const hoch = el('button', { type: 'button', class: 'home-menue-pfeil', 'aria-label': `${label} nach oben`, disabled: index === 0 }, '↑');
    const runter = el('button', { type: 'button', class: 'home-menue-pfeil', 'aria-label': `${label} nach unten`, disabled: index === layout.order.length - 1 }, '↓');
    hoch.addEventListener('click', () => {
      [layout.order[index - 1], layout.order[index]] = [layout.order[index], layout.order[index - 1]];
      speichern();
    });
    runter.addEventListener('click', () => {
      [layout.order[index + 1], layout.order[index]] = [layout.order[index], layout.order[index + 1]];
      speichern();
    });
    liste.append(el('div', { class: 'home-menue-zeile' },
      el('span', { class: 'home-menue-symbol', 'aria-hidden': 'true' }, WIDGET_SYMBOL[id] ?? '▦'),
      el('span', { class: 'home-menue-name' }, label),
      schalter,
      el('span', { class: 'home-menue-pfeile' }, hoch, runter)));
  });
  const zurueck = () => el('button', { type: 'button', class: 'home-menue-eintrag ist-zurueck',
    onclick: () => history.back() }, '← Zurück');
  const kacheln = el('div', { hidden: true }, el('h2', {}, 'Widgets'),
    el('p', { class: 'meta' }, 'An- und ausschalten, mit den Pfeilen sortieren.'), liste);
  const profilMail = el('span', { class: 'home-menue-mail' }, '');
  api('/konto/ich').then((d) => { if (d?.email) profilMail.textContent = d.email; }).catch(() => {});
  const haupt = el('div', {},
    el('button', { type: 'button', class: 'home-menue-eintrag ist-profil',
      onclick: () => schliessen(false, () => profil().catch(fehler)) },
      el('span', { class: 'home-menue-text' }, 'Profil'), profilMail),
    // Einrichtungsassistent jederzeit erneut öffnen (Profil ist dabei vorbelegt).
    el('button', { type: 'button', class: 'home-menue-eintrag', style: 'display:none', onclick: () => {
      schliessen(false, () => oeffneAssistent().catch(fehler));
    } }, 'Einrichtung starten'),
    ...(widgets ? [el('button', { type: 'button', class: 'home-menue-eintrag',
      onclick: () => schliessen(false, () => widgetAuswahl()) }, 'Widgets')] : []),
    el('button', { type: 'button', class: 'home-menue-eintrag ist-abmelden', onclick: async () => {
      try {
        await abmelden();
        apiCache.clear();
        await warteschlange.kontoSetzen(null).catch(() => {});
        location.replace('/login.html?abgemeldet=1');
      } catch (error) { fehler(error); }
    } }, 'Abmelden'));
  kacheln.prepend(zurueck());
  panel.append(haupt, kacheln);
  knopf.addEventListener('click', () => {
    if (!panel.hidden) return schliessen();
    haupt.hidden = false; kacheln.hidden = true;
    panel.hidden = false;
    document.body.append(panel);
    document.addEventListener('pointerdown', aussen);
    const r = knopf.getBoundingClientRect();
    panel.style.position = 'fixed';
    panel.style.top = `${Math.round(r.bottom + 6)}px`;
    panel.style.right = `${Math.round(Math.max(8, window.innerWidth - r.right))}px`;
    panel.style.zIndex = '200';
    knopf.setAttribute('aria-expanded', 'true');
    offenesHomeMenue = { panel, schliessen,
      hauptAnzeigen: () => { haupt.hidden = false; kacheln.hidden = true; } };
    if (history.state?.overlay !== 'menue') {
      history.pushState({ overlay: 'menue', tiefe: tiefeJetzt() + 1 }, '');
    }
  });
  function aussen(event) {
    if (document.querySelector('dialog[open]')) return;
    if (!panel.hidden && !panel.contains(event.target) && !knopf.contains(event.target)) schliessen();
  }
  return el('div', { class: 'home-menue-halter' }, knopf, panel);
}

function homeKachelWert(titel, wert, hinweis) {
  const karte = el('section', { class: 'nv-card home-klein' }, el('h3', {}, titel),
    el('strong', { class: 'home-klein-wert' }, wert), el('p', { class: 'nv-meta' }, hinweis ?? ''));
  karte.wert = karte.querySelector('.home-klein-wert');
  return karte;
}

function homeKachelWasser(date) {
  const karte = homeKachelWert('Wasser', '…', '');
  api(`/water?date=${date}`).then(daten => {
    const ml = Number(daten?.ml) || 0;
    const ziel = Number(daten?.target_ml) || 2000;
    karte.wert.textContent = `${(ml / 1000).toFixed(2).replace('.', ',')} l`;
    karte.querySelector('.nv-meta').textContent = `von ${(ziel / 1000).toFixed(1).replace('.', ',')} l`;
  }).catch(() => { karte.wert.textContent = '–'; });
  return karte;
}

function homeKachelStatistik(date) {
  const karte = homeKachelWert('Statistik', '…', 'Letzte 7 Tage');
  api(`/stats?period=week&end=${encodeURIComponent(date)}`).then(({ aggregate }) => {
    if (aggregate?.days_with_data > 0) {
      karte.wert.textContent = `Ø ${formatKcal(aggregate.avg_kcal)}`;
      karte.querySelector('.nv-meta').textContent = `${aggregate.days_with_data} von 7 Tagen`;
    } else {
      karte.wert.textContent = '–';
      karte.querySelector('.nv-meta').textContent = 'Noch keine erfassten Tage';
    }
  }).catch(() => { karte.wert.textContent = '–'; });
  return karte;
}

function homeKachelNotiz() {
  const feld = el('textarea', { rows: '3', placeholder: 'Besonderheiten des Tages …', 'aria-label': 'Notiz zum Tag' });
  try { feld.value = ls.get('notiz') ?? ''; } catch { /* privater Modus */ }
  feld.addEventListener('input', () => {
    try { ls.set('notiz', feld.value); } catch { /* privater Modus */ }
  });
  return el('section', { class: 'nv-card home-klein home-klein-notiz' }, el('h3', {}, 'Notiz'), feld);
}

// Kamera ohne Chat: nur Bildschirm, Auslösen und Abbrechen.
// Ausschneiden: Rahmen aufziehen, an den Ecken ziehen, übernehmen. Ergebnis als data-URL.
function bildZuschneiden(datenUrl, { maxKante = 1400 } = {}) {
  return new Promise((fertig) => {
    let bild = null;
    let angehaengt = false;
    const buehne = el('div', { class: 'zuschnitt-buehne' });
    const rahmen = el('div', { class: 'zuschnitt-rahmen' });
    const griffe = ['nw', 'no', 'sw', 'so'].map(seite =>
      el('span', { class: 'zuschnitt-griff zuschnitt-' + seite, 'data-seite': seite }));
    const rahmenSetzen = (x, y, w, h) => {
      const bw = buehne.clientWidth, bh = buehne.clientHeight;
      // 9 px Rand, damit die Eckgriffe nicht abgeschnitten werden.
      w = Math.max(40, Math.min(w, bw - 18));
      h = Math.max(40, Math.min(h, bh - 18));
      x = Math.max(9, Math.min(x, bw - w - 9));
      y = Math.max(9, Math.min(y, bh - h - 9));
      rahmen.style.left = x + 'px';
      rahmen.style.top = y + 'px';
      rahmen.style.width = w + 'px';
      rahmen.style.height = h + 'px';
      const pos = { nw: [0, 0], no: [w, 0], sw: [0, h], so: [w, h] };
      for (const griff of griffe) {
        const [gx, gy] = pos[griff.dataset.seite];
        griff.style.left = (x + gx - 9) + 'px';
        griff.style.top = (y + gy - 9) + 'px';
      }
    };
    const masse = () => ({
      x: parseFloat(rahmen.style.left) || 0, y: parseFloat(rahmen.style.top) || 0,
      w: rahmen.offsetWidth, h: rahmen.offsetHeight,
    });
    const laden = () => {
      if (!angehaengt) {
        buehne.append(bild, rahmen, ...griffe);
        angehaengt = true;
        verbinden();
      }
      const b = buehne.getBoundingClientRect();
      rahmenSetzen(b.width * 0.1, b.height * 0.1, b.width * 0.8, b.height * 0.8);
    };
    const ziehen = (art, seite, start) => (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const startX = ev.clientX, startY = ev.clientY;
      const bewegen = (e) => {
        const dx = e.clientX - startX, dy = e.clientY - startY;
        if (art === 'move') { rahmenSetzen(start.x + dx, start.y + dy, start.w, start.h); return; }
        let { x, y, w, h } = start;
        if (seite.includes('w')) { x += dx; w -= dx; }
        if (seite.includes('o')) { w += dx; }
        if (seite.includes('n')) { y += dy; h -= dy; }
        if (seite.includes('s')) { h += dy; }
        if (w < 40) { if (seite.includes('w')) x = start.x + start.w - 40; w = 40; }
        if (h < 40) { if (seite.includes('n')) y = start.y + start.h - 40; h = 40; }
        rahmenSetzen(x, y, w, h);
      };
      const los = () => {
        window.removeEventListener('pointermove', bewegen);
        window.removeEventListener('pointerup', los);
      };
      window.addEventListener('pointermove', bewegen);
      window.addEventListener('pointerup', los);
    };
    const verbinden = () => {
      rahmen.style.touchAction = 'none';
      rahmen.addEventListener('pointerdown', (ev) => ziehen('move', null, masse())(ev));
      for (const griff of griffe) {
        griff.addEventListener('pointerdown', (ev) => ziehen('resize', griff.dataset.seite, masse())(ev));
      }
    };

    const drehen = () => {
      if (!bild.naturalWidth) return;
      const leinwand = document.createElement('canvas');
      leinwand.width = bild.naturalHeight;
      leinwand.height = bild.naturalWidth;
      const stift = leinwand.getContext('2d');
      stift.translate(leinwand.width / 2, leinwand.height / 2);
      stift.rotate(Math.PI / 2);
      stift.drawImage(bild, -bild.naturalWidth / 2, -bild.naturalHeight / 2);
      bild.onload = () => requestAnimationFrame(laden);
      bild.src = leinwand.toDataURL('image/jpeg', 0.92);
    };

    const dlg = dialogOeffnen(el('div', { class: 'zuschnitt' },
      el('p', { class: 'meta' }, 'Rahmen an den Ecken ziehen, innen verschieben. Was im Rahmen steht, bleibt.'),
      buehne,
      el('div', { class: 'produkt-aktionen' },
        el('button', { type: 'button', class: 'btn sek', onclick: drehen }, 'Drehen'),
        el('button', { type: 'button', class: 'btn sek', onclick: () => { dlg.close(); fertig(null); } }, 'Abbrechen'),
        el('button', { type: 'button', class: 'btn', onclick: () => {
          const m = masse();
          if (!m || !bild || !bild.naturalWidth) return;
          const faktor = bild.naturalWidth / buehne.clientWidth;
          const sx = m.x * faktor, sy = m.y * faktor, sw = m.w * faktor, sh = m.h * faktor;
          const raus = document.createElement('canvas');
          const kleiner = Math.min(1, maxKante / Math.max(sw, sh));
          raus.width = Math.round(sw * kleiner);
          raus.height = Math.round(sh * kleiner);
          const stift = raus.getContext('2d');
          stift.imageSmoothingQuality = 'high';
          stift.drawImage(bild, sx, sy, sw, sh, 0, 0, raus.width, raus.height);
          dlg.close();
          fertig(raus.toDataURL('image/jpeg', 0.88));
        } }, 'Übernehmen'))), 'Bild ausschneiden');
    dlg.classList.add('zuschnitt-fenster');
    dlg.querySelector('.mz-dialog-close')?.remove();

    bild = new Image();
    bild.alt = 'Ausschnitt';
    bild.className = 'zuschnitt-bild';
    bild.onerror = () => { dlg.close(); fertig(null); };
    bild.onload = () => requestAnimationFrame(() => { laden(); verbinden(); });
    bild.src = datenUrl;
  });
}

function svgBlitz() {
  const ns = 'http://www.w3.org/2000/svg';
  const bild = document.createElementNS(ns, 'svg');
  bild.setAttribute('viewBox', '0 0 24 24');
  bild.setAttribute('width', '20');
  bild.setAttribute('height', '20');
  bild.setAttribute('fill', 'none');
  bild.setAttribute('stroke', 'currentColor');
  bild.setAttribute('stroke-width', '1.6');
  bild.setAttribute('stroke-linecap', 'round');
  bild.setAttribute('stroke-linejoin', 'round');
  bild.setAttribute('aria-hidden', 'true');
  for (const d of ['M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12z']) {
    const pfad = document.createElementNS(ns, 'path');
    pfad.setAttribute('d', d);
    bild.append(pfad);
  }
  return bild;
}

function svgKameraKlein() {
  const ns = 'http://www.w3.org/2000/svg';
  const bild = document.createElementNS(ns, 'svg');
  bild.setAttribute('viewBox', '0 0 24 24');
  bild.setAttribute('width', '18');
  bild.setAttribute('height', '18');
  bild.setAttribute('fill', 'none');
  bild.setAttribute('stroke', 'currentColor');
  bild.setAttribute('stroke-width', '1.8');
  bild.setAttribute('stroke-linecap', 'round');
  bild.setAttribute('stroke-linejoin', 'round');
  bild.setAttribute('aria-hidden', 'true');
  for (const d of ['M4 8.5h2.2l1.3-2h9l1.3 2H20a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 20 18.5H4A1.5 1.5 0 0 1 2.5 17v-7A1.5 1.5 0 0 1 4 8.5z',
    'M12 15.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z']) {
    const pfad = document.createElementNS(ns, 'path');
    pfad.setAttribute('d', d);
    bild.append(pfad);
  }
  return bild;
}

function svgOrdner() {
  const ns = 'http://www.w3.org/2000/svg';
  const bild = document.createElementNS(ns, 'svg');
  bild.setAttribute('viewBox', '0 0 24 24');
  bild.setAttribute('width', '20');
  bild.setAttribute('height', '20');
  bild.setAttribute('fill', 'none');
  bild.setAttribute('stroke', 'currentColor');
  bild.setAttribute('stroke-width', '1.8');
  bild.setAttribute('stroke-linecap', 'round');
  bild.setAttribute('stroke-linejoin', 'round');
  bild.setAttribute('aria-hidden', 'true');
  const pfad = document.createElementNS(ns, 'path');
  pfad.setAttribute('d', 'M3 7.5A1.5 1.5 0 0 1 4.5 6h4l1.5 2h9.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z');
  bild.append(pfad);
  return bild;
}

// Bild aus dem Dateispeicher wählen (Handy oder PC), ohne Kamera.
async function bildAusDateien(onFoto) {
  const media = await nativeMedia();
  if (media) {
    try {
      const foto = await media.fotoAusGalerie();
      onFoto?.(dataUrlAlsDatei(foto.dataUrl, `galerie-${Date.now()}.jpg`));
      return;
    } catch (error) {
      if (istAbbruch(error)) return;
      // Ohne nativen Dialog bleibt der normale Dateiauswahl-Dialog als Rückfall.
    }
  }
  const feld = document.createElement('input');
  feld.type = 'file';
  feld.accept = 'image/*';
  feld.hidden = true;
  document.body.append(feld);
  feld.addEventListener('change', () => {
    const datei = feld.files?.[0];
    feld.remove();
    if (datei) onFoto?.(datei);
  }, { once: true });
  feld.click();
}

async function fotoKamera({ onFoto, onBarcode, confirmLabel = 'Foto verwenden' } = {}) {
  const wahl = () => {
    const feld = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    document.body.append(feld);
    feld.addEventListener('change', () => {
      const datei = feld.files?.[0];
      if (datei) onFoto?.(datei);
      feld.remove();
    }, { once: true });
    feld.click();
  };
  try {
    const strom = await openCameraStream();
    const video = el('video', { autoplay: true, playsinline: true, class: 'ki-kamera-video' });
    video.muted = true;
    video.srcObject = strom;
    const ausloesen = el('button', { type: 'button', class: 'btn', disabled: true }, onBarcode ? 'Foto (KI)' : 'Auslösen');
    video.addEventListener('loadeddata', () => { ausloesen.disabled = false; }, { once: true });
    const abbrechen = el('button', { type: 'button', class: 'btn sek' }, 'Abbrechen');
    // Kleines Ordner-Kästchen links neben „Abbrechen": Bild aus dem Dateispeicher hochladen.
    const datei = el('button', { type: 'button', class: 'ki-kamera-datei',
      'aria-label': 'Bild aus Dateien wählen', title: 'Bild aus Dateien wählen' }, svgOrdner());
    datei.addEventListener('click', () => bildAusDateien((bild) => { beenden(); onFoto?.(bild); }));
    // Lichtschalter oben rechts über dem Bild — nur wenn die Kamera es kann.
    const spur = strom.getVideoTracks?.()[0] ?? null;
    const faehigkeiten = spur?.getCapabilities?.() ?? {};
    const licht = el('button', {
      type: 'button', class: 'ki-kamera-licht', 'aria-pressed': 'false',
      'aria-label': 'Licht einschalten', title: 'Licht',
    }, svgBlitz());
    if (!faehigkeiten.torch) licht.hidden = true;
    licht.addEventListener('click', async () => {
      if (!spur?.applyConstraints) return;
      const an = licht.getAttribute('aria-pressed') !== 'true';
      try {
        await spur.applyConstraints({ advanced: [{ torch: an }] });
        licht.setAttribute('aria-pressed', String(an));
        licht.setAttribute('aria-label', an ? 'Licht ausschalten' : 'Licht einschalten');
        licht.classList.toggle('ist-an', an);
      } catch { /* Gerät kann kein Licht */ }
    });
    const hinweis = onBarcode ? el('p', { class: 'ki-kamera-hinweis' }, 'Barcode wird automatisch erkannt') : null;
    const dlg = dialogOeffnen(el('div', { class: 'ki-kamera' }, video, licht, hinweis,
      el('div', { class: 'ki-kamera-leiste' }, datei, abbrechen, ausloesen)), 'Foto aufnehmen');
    dlg.classList.add('ki-kamera-dialog');
    dlg.querySelector('.mz-dialog-close')?.remove();
    const stoppen = () => strom.getTracks().forEach(spur => spur.stop());
    const beenden = () => { stoppen(); dlg.close(); };
    let foto = null;
    let fotoUrl = null;
    dlg.addEventListener('close', () => {
      stoppen();
      if (fotoUrl) URL.revokeObjectURL(fotoUrl);
    }, { once: true });

    // Läuft die Kamera für den Einstieg, sucht sie nebenbei nach einem Barcode.
    // Wird einer erkannt, geht es direkt ins Produkt statt in den KI-Chat.
    let fertig = false;
    if (onBarcode && 'BarcodeDetector' in window) {
      let erkennen;
      try { erkennen = new window.BarcodeDetector(); } catch { erkennen = null; }
      if (erkennen) {
        // Kein Überholen: solange eine Erkennung läuft, wird nicht die nächste gestartet.
        let beschaeftigt = false;
        const lauf = setInterval(async () => {
          if (fertig || beschaeftigt) return;
          beschaeftigt = true;
          try {
            const treffer = await erkennen.detect(video);
            const code = treffer.map(t => t.rawValue).find(wert => /^\d{6,14}$/.test(wert));
            if (!code) return;
            fertig = true;
            clearInterval(lauf);
            stoppen();
            dlg.close();
            onBarcode(code);
          } catch { /* noch kein lesbares Bild */ }
          finally { beschaeftigt = false; }
        }, 350);
        dlg.addEventListener('close', () => { fertig = true; clearInterval(lauf); }, { once: true });
      }
    }
    abbrechen.addEventListener('click', beenden);
    ausloesen.addEventListener('click', () => {
      if (foto) { beenden(); onFoto?.(foto); return; }
      if (!video.videoWidth || !video.videoHeight) return;
      fertig = true;
      ausloesen.disabled = true;
      const leinwand = document.createElement('canvas');
      const faktor = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
      leinwand.width = Math.max(1, Math.round(video.videoWidth * faktor));
      leinwand.height = Math.max(1, Math.round(video.videoHeight * faktor));
      leinwand.getContext('2d').drawImage(video, 0, 0, leinwand.width, leinwand.height);
      leinwand.toBlob(bild => {
        if (!dlg.open) return;
        ausloesen.disabled = false;
        if (!bild) { fertig = false; return; }
        foto = new File([bild], 'foto.jpg', { type: 'image/jpeg' });
        // Ein Schritt: aufnehmen, Dialog zu, Foto weiterreichen.
        fertig = true;
        beenden();
        onFoto?.(foto);
      }, 'image/jpeg', 0.88);
    });
  } catch {
    wahl();
  }
}

// Kleine Markdown-Teilmenge für KI-Antworten: fett, kursiv, Listen, Absätze, Links.
// Zuerst escapen, dann formatieren — fremder Text bleibt damit harmlos.
function mdSetzen(node, text) {
  const roh = String(text ?? '').replace(/\r/g, '');
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const inline = (s) => esc(s)
    .replace(/\[([^\]]{1,80})\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*\n]{1,200})\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]{1,200})\*(?=$|[\s).,;!?])/g, '$1<em>$2</em>')
    .replace(/(^|[\s])(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  const stuecke = [];
  let liste = null;
  const schliessen = () => {
    if (!liste) return;
    stuecke.push(`<${liste.tag}>${liste.punkte.map((x) => `<li>${inline(x)}</li>`).join('')}</${liste.tag}>`);
    liste = null;
  };
  for (const zeile of roh.split('\n')) {
    const t = zeile.trim();
    if (!t) { schliessen(); continue; }
    const punkt = /^[-*•]\s+(.*)$/.exec(t);
    const nummer = /^\d+[.)]\s+(.*)$/.exec(t);
    const titel = /^#{1,4}\s+(.*)$/.exec(t);
    if (punkt || nummer) {
      const tag = punkt ? 'ul' : 'ol';
      if (!liste || liste.tag !== tag) { schliessen(); liste = { tag, punkte: [] }; }
      liste.punkte.push((punkt || nummer)[1]);
      continue;
    }
    schliessen();
    stuecke.push(titel ? `<p class="md-titel">${inline(titel[1])}</p>` : `<p>${inline(t)}</p>`);
  }
  schliessen();
  node.innerHTML = stuecke.join('');
}

function kiChat({ date, aktualisieren, kcal = null, autoKamera = false, startFoto = null }) {
  kcal = kcal ?? {};
  let ist = Number(kcal.ist) || 0;
  let ziel = Number(kcal.ziel) || 0;
  const verlauf = el('div', { class: 'ki-chat-verlauf' });

  const eingabe = el('input', { type: 'text', class: 'ki-chat-text', placeholder: 'Was hast du gegessen?', 'aria-label': 'Nachricht an die KI' });
  // Spracheingabe gibt es nur in der Android-App: keine Anzeige und kein Web-Speech-Rückfall im Browser.
  const erkennung = sprachApp();
  let sprachPhase = '';
  let sprachStand = 0;
  let gedrueckt = null;
  let pttKlick = false;
  const orb = erkennung ? orbBauen() : null;
  // Ikonen als SVG: Emojis sehen auf jedem Gerät anders aus, die Wellenform ist das Markenzeichen.
  const IKONE = {
    sprache: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.6" y="9.4" width="2.6" height="5.2" rx="1.3"/><rect x="7.2" y="6.2" width="2.6" height="11.6" rx="1.3"/><rect x="11.8" y="3.4" width="2.6" height="17.2" rx="1.3"/><rect x="16.4" y="6.2" width="2.6" height="11.6" rx="1.3"/><rect x="21" y="9.4" width="2.6" height="5.2" rx="1.3"/></svg>',
    senden: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20.5 21 12 4 3.5l2.8 8.5z"/></svg>',
  };
  const senden = el('button', { type: 'button', class: 'ki-chat-senden ist-composer', 'aria-label': 'Senden' });
  const anhang = el('button', { type: 'button', class: 'ki-chat-foto', 'aria-label': 'Foto oder Datei anhängen' }, '📎');
  const anhangMenue = el('div', { class: 'ki-anhang-menue', hidden: true },
    el('button', { type: 'button', onclick: () => { anhangMenue.hidden = true; kameraOeffnen(); } }, 'Foto aufnehmen'),
    el('button', { type: 'button', onclick: () => { anhangMenue.hidden = true; dateiWahl.click(); } }, 'Aus Datei'));
  const anhangHalter = el('div', { class: 'ki-anhang-halter' }, anhang, anhangMenue);
  const kameraDatei = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const dateiWahl = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const anhaenge = el('div', { class: 'ki-chat-anhaenge' });
  const fotos = [];
  const hatInhalt = () => Boolean(eingabe.value.trim()) || fotos.length > 0;
  const composerAktualisieren = () => {
    const nimmtAuf = sprachPhase === 'aufnahme';
    const zeigtSprache = nimmtAuf || (erkennung && !hatInhalt());
    const modus = zeigtSprache ? 'ki' : 'senden';
    if (senden.dataset.modus !== modus) senden.innerHTML = zeigtSprache ? IKONE.sprache : IKONE.senden;
    senden.dataset.modus = modus;
    senden.setAttribute('aria-label', nimmtAuf ? 'Loslassen zum Senden'
      : zeigtSprache ? (sprachPhase ? 'Sprachantwort läuft' : 'Zum Sprechen halten') : 'Senden');
    senden.classList.toggle('ist-leer', !zeigtSprache && !hatInhalt());
    senden.classList.toggle('ist-aufnahme', nimmtAuf);
  };
  const sprachPhaseSetzen = phase => {
    sprachPhase = phase;
    if (orb) {
      // Beim Aufnehmen bleibt die Kugel weg; sie kommt erst beim Denken und Sprechen.
      orb.sichtbar(phase === 'denkt' || phase === 'spricht');
      orb.hoeren(false);
      orb.denken(phase === 'denkt');
      orb.sprechen(phase === 'spricht');
      if (phase !== 'spricht') orb.mundPegel(0);
    }
    composerAktualisieren();
  };
  const nachricht = (text, art) => {
    const blase = el(art === 'ki' ? 'div' : 'p', { class: `ki-chat-blase ki-chat-${art}` });
    if (text != null && text !== '') {
      if (art === 'ki') { mdSetzen(blase, text); blase.dataset.vorleseText = String(text ?? ''); }
      else blase.textContent = text;
    }
    verlauf.append(blase);
    verlauf.scrollTop = verlauf.scrollHeight;
    return blase;
  };
  const intro = el('div', { class: 'ki-chat-intro' }, el('h2', {}, 'Was hast du gegessen?'), el('p', {}, 'Frag nach einer Mahlzeit, schick ein Foto oder sag, worauf du Lust hast.'));
  const chatVerlauf = [];
  // Bis zu 60 Nachrichten (das Tageskontingent) gehen als Kontext mit. Die ältesten fallen raus,
  // sobald das Zeichenbudget überschritten ist — sonst zahlt man bei jeder Antwort die ganze Datei.
  // Der Server baut den Kontext aus chat.db; hier reicht der sichtbare Verlauf als Rückfall.
  const KONTEXT_ZEICHEN = 40000;
  const KONTEXT_MAX = 60;
  const kontext = () => {
    const alle = chatVerlauf.slice(-KONTEXT_MAX);
    let summe = 0;
    const raus = [];
    for (let i = alle.length - 1; i >= 0; i -= 1) {
      summe += alle[i].content.length;
      if (summe > KONTEXT_ZEICHEN && raus.length) break;
      raus.unshift(alle[i]);
    }
    return raus;
  };
  const dateiHinweis = el('p', { class: 'ki-chat-datei-hinweis', role: 'status' });
  let hinweisUhr = null;
  const dateiHinweisZeigen = text => {
    dateiHinweis.textContent = text;
    clearTimeout(hinweisUhr);
    hinweisUhr = setTimeout(() => { dateiHinweis.textContent = ''; }, 5000);
  };
  // Sichtbare Sprachspur: zeigt in der App jeden Schritt, damit man Fehler ohne Logcat sieht.
  // Sprachmeldungen gehen nur noch in die Konsole, nicht mehr in die Oberfläche.
  const spur = text => { console.log('[kostbar-sprache]', text); };
  if (erkennung) globalThis.__kostbarSpur = spur;

  let bereitGeprueft = false;
  let bereitLaeuft = null;
  const bereitStellen = () => {
    if (bereitGeprueft) return Promise.resolve();
    if (!bereitLaeuft) {
      bereitLaeuft = sprachBereit(erkennung)
        .then(() => { bereitGeprueft = true; })
        .finally(() => { bereitLaeuft = null; });
    }
    return bereitLaeuft;
  };
  // Beim ersten Halten ist die Freigabe dann meistens schon da.
  if (erkennung) bereitStellen().catch(() => { /* beim ersten Halten erneut versuchen */ });
  const sprechTaste = sprechKnopf({
    erkennung, bereit: bereitStellen, aufnahme: sprachAufnahme, stoppen: sprachAufnahmeStoppen,
  });
  const sprachAktuell = stand => stand === sprachStand && chatDlg.open && !document.hidden;
  const aufnahmeStarten = async () => {
    const stand = ++sprachStand;
    ausgabe.stoppen();
    sprachPhaseSetzen('aufnahme');
    dateiHinweisZeigen('Mikrofon wird vorbereitet …');
    const ergebnis = await sprechTaste.starten();
    if (!sprachAktuell(stand)) return;
    if (ergebnis.fehler) {
      sprachPhaseSetzen('');
      dateiHinweisZeigen(sprachFehlerText(ergebnis.fehler));
    } else if (ergebnis.gestartet && sprachPhase === 'aufnahme') {
      dateiHinweisZeigen('Ich höre zu …');
    }
  };
  const druckBeenden = () => {
    const ausloeser = gedrueckt;
    gedrueckt = null;
    chat.classList.remove('ist-gedrueckt');
    if (typeof ausloeser === 'number' && senden.hasPointerCapture(ausloeser)) {
      senden.releasePointerCapture(ausloeser);
    }
  };
  const aufnahmeAbbrechen = () => {
    sprachStand += 1;
    druckBeenden();
    sprechTaste.abbrechen();
    sprachPhaseSetzen('');
    dateiHinweisZeigen('');
  };
  const aufnahmeBeenden = async () => {
    druckBeenden();
    const stand = sprachStand;
    // Ein Startfehler kann die Kugel bereits ausgeblendet haben.
    if (sprachPhase !== 'aufnahme') return;
    const lauf = sprechTaste.beenden();
    if (!lauf) {
      sprachPhaseSetzen('');
      dateiHinweisZeigen('Mikrofon war noch nicht bereit — bitte die Taste noch einmal halten.');
      return;
    }
    sprachPhaseSetzen('denkt');
    dateiHinweisZeigen('');
    try {
      const text = String(await lauf ?? '').trim();
      if (!sprachAktuell(stand)) return;
      if (text) await sendenText(text, stand);
      else sprachPhaseSetzen('');
    } catch (fehler) {
      if (!sprachAktuell(stand)) return;
      sprachPhaseSetzen('');
      dateiHinweisZeigen(sprachFehlerText(fehler));
    }
  };
  composerAktualisieren();
  const anhaengen = datei => {
    // Beim Anhängen nur Anzahl und Typ prüfen: alsDatenUrl verkleinert große Fotos,
    // deshalb werden die Byte-Grenzen erst für die tatsächlich gesendete Daten-URL geprüft.
    const fehler = chatBildFehler({ type: datei?.type, size: null }, fotos.length, 0, chatBildName(datei, fotos.length));
    if (fehler) { dateiHinweisZeigen(fehler); return; }
    fotos.push(datei);
    const bild = el('img', { class: 'ki-chat-anhang', src: URL.createObjectURL(datei), alt: 'Anhang' });
    const halter = el('div', { class: 'ki-anhang' }, bild);
    const weg = el('button', { type: 'button', class: 'ki-anhang-x', 'aria-label': 'Foto entfernen' }, '✕');
    weg.addEventListener('click', () => {
      const stelle = fotos.indexOf(datei);
      if (stelle >= 0) fotos.splice(stelle, 1);
      halter.remove();
      composerAktualisieren();
    });
    halter.append(weg);
    anhaenge.append(halter);
    composerAktualisieren();
  };
  async function kameraOeffnen() {
    anhangMenue.hidden = true;
    await fotoKamera({ onFoto: anhaengen });
  }
  anhang.addEventListener('click', () => { anhangMenue.hidden = !anhangMenue.hidden; });
  document.addEventListener('pointerdown', event => {
    if (!anhangMenue.hidden && !anhangHalter.contains(event.target)) anhangMenue.hidden = true;
  });
  kameraDatei.addEventListener('change', () => { if (kameraDatei.files?.[0]) anhaengen(kameraDatei.files[0]); kameraDatei.value = ''; });
  dateiWahl.addEventListener('change', () => {
    [...(dateiWahl.files ?? [])].forEach(anhaengen);
    dateiWahl.value = '';
  });
  const ROLLE_TEXT = { fruehstueck: 'Frühstück', mittag: 'Mittagessen', abend: 'Abendessen', snack: 'Snack' };
  // Ein Vorschlag der KI wird zur Karte: Werte prüfen, dann mit einem Griff ins Tagebuch.
  const eintragenApi = k => api('/diary', { method: 'POST', offline: true, body: {
    date, status: 'eaten', role: k.rolle ?? 'snack', source_type: 'manual', ki: true,
    title: k.titel, amount: k.menge ?? 1,
    unit: (() => { const e = String(k.einheit ?? 'Portion').toLowerCase(); return e.startsWith('st') ? 'stk' : e.startsWith('ml') ? 'ml' : e.startsWith('g') ? 'g' : 'portion'; })(),
    nutrition: { kcal: k.kcal ?? 0, carbs: k.carbs ?? 0, protein: k.protein ?? 0, fat: k.fat ?? 0 },
    prep_min: k.prep_min ?? null, portionen: k.portionen ?? null, schwierigkeit: k.schwierigkeit ?? null,
    ingredients: (Array.isArray(k.zutaten) ? k.zutaten : []).filter(z => z?.name)
      .map(z => ({ name: z.name, amount: z.menge ?? null, unit: z.einheit ?? null })),
    steps: (Array.isArray(k.zubereitung) ? k.zubereitung : []).filter(Boolean),
    ...(['unbekannt', 'roh', 'gekocht', 'verzehrfertig'].includes(k.preparation) ? { preparation: k.preparation } : {}),
  } });
  const kiKarte = k => {
    const loeschen = k.aktion === 'loeschen';
    const eintragen = el('button', { type: 'button', class: 'btn klein' }, 'Eintragen');
    eintragen.addEventListener('click', async () => {
      eintragen.disabled = true;
      try {
        await eintragenApi(k);
        eintragen.textContent = 'Eingetragen ✓';
        // Im Chat-Tab wird keine aktualisieren-Funktion übergeben. Dann die Heute-Ansicht
        // im Hintergrund neu aufbauen, damit Budget und Einträge sofort stimmen.
        try {
          if (typeof aktualisieren === 'function') await aktualisieren();
          else await heute({ date, meldung: 'Eingetragen.', ohneScroll: true });
        } catch { /* Der Eintrag ist gespeichert; die Anzeige holt sich den Stand beim nächsten Wechsel. */ }
      } catch {
        eintragen.disabled = false;
        eintragen.textContent = 'Nochmal versuchen';
      }
    });
    const zutaten = Array.isArray(k.zutaten) ? k.zutaten.filter(z => z?.name) : [];
    const schritte = Array.isArray(k.zubereitung) ? k.zubereitung.filter(Boolean) : [];
    const links = Array.isArray(k.links) ? k.links.filter(l => l?.url) : [];
    const liste = (zutaten.length || schritte.length || links.length) ? el('details', { class: 'ki-chat-zutaten' },
      el('summary', {}, zutaten.length ? `Zutaten und Zubereitung (${zutaten.length})` : 'Mehr zum Gericht'),
      zutaten.length ? el('ul', {}, ...zutaten.map(z => el('li', {},
        z.menge ? el('b', {}, `${z.menge} ${EINHEIT[String(z.einheit ?? '').toLowerCase()] ?? (z.einheit || 'g')} `) : '', z.name))) : '',
      schritte.length ? el('ol', { class: 'ki-chat-schritte' }, ...schritte.map(s => el('li', {}, s))) : '',
      links.length ? el('div', { class: 'ki-chat-links' },
        ...links.map(l => el('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.label || 'Link'))) : '') : '';
    return el('div', { class: 'ki-chat-karte' },
      k.image_url ? el('img', { class: 'ki-chat-bild', src: k.image_url, alt: '', loading: 'lazy',
        onclick: () => bildGrossZeigen(k.image_url, k.titel) }) : '',
      el('strong', {}, k.titel || 'Eintrag'),
      el('span', { class: 'ki-chat-karte-werte' },
        loeschen ? el('span', { class: 'ki-chat-aktion' }, 'Löschen') : '',
        ROLLE_TEXT[k.rolle] ? el('span', {}, ROLLE_TEXT[k.rolle]) : '',
        el('span', {}, `${k.menge ?? 1} ${EINHEIT[String(k.einheit ?? 'portion').toLowerCase()] ?? (k.einheit || 'Portion')}`),
        k.prep_min != null ? el('span', {}, `${Math.round(k.prep_min)} Min`) : '',
        k.schwierigkeit ? el('span', {}, k.schwierigkeit) : '',
        k.kcal != null ? el('b', { class: 'ki-mk kcal' }, `${Math.round(k.kcal)} kcal`) : '',
        k.carbs != null ? el('b', { class: 'ki-mk kh' }, `${Math.round(k.carbs)} g KH`) : '',
        k.protein != null ? el('b', { class: 'ki-mk ew' }, `${Math.round(k.protein)} g Eiweiß`) : '',
        k.fat != null ? el('b', { class: 'ki-mk fett' }, `${Math.round(k.fat)} g Fett`) : ''),
      k.warum ? el('span', { class: 'ki-chat-karte-grund' }, k.warum) : '',
      k.quelle?.url ? el('a', { class: 'ki-chat-quelle', href: k.quelle.url, target: '_blank', rel: 'noopener' },
        `Quelle: ${k.quelle.label || 'Webseite'}`) : '',
      liste,
      loeschen
        ? el('span', { class: 'ki-chat-karte-hinweis' }, 'Nichts gelöscht – bitte im Tagebuch selbst wählen.')
        : eintragen);
  };
  // Vorlesen: liest den gespeicherten Antworttext (ohne Markdown-Zeichen), nie den Platzhalter.
  const vorleseInhalt = roh => String(roh ?? '')
    .replace(/\[([^\]]{1,80})\]\((https?:\/\/[^)\s]+)\)/g, '$1')
    .replace(/^\s*#{1,4}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*([^*\n]{1,200})\*\*/g, '$1')
    .replace(/\*([^*\n]{1,200})\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const orbZeichnen = () => { if (orb) orb.setzen(ist, ziel); };
  // Der Ring gehört zum angezeigten Tag, nicht automatisch zu heute. Fehlt der Stand
  // beim Öffnen (z. B. aus Rezepte oder Produkte), wird er für dieses Datum nachgeladen.
  const orbWerteLaden = async () => {
    if (!orb) return;
    try {
      const d = await mitWartenden(`/diary?date=${encodeURIComponent(date)}`, {});
      ist = Number(d?.totals?.kcal) || 0;
      ziel = Number(d?.targets?.kcal) || 0;
      orbZeichnen();
    } catch { /* Der Chat bleibt nutzbar; der nächste Öffnen-Vorgang versucht es erneut. */ }
  };
  if (!(ziel > 0)) orbWerteLaden();
  const antwortVorlesen = async (text, stand, perSprache) => {
    let beendet = false;
    const ende = fehler => {
      if (beendet || !sprachAktuell(stand)) return;
      beendet = true;
      if (perSprache) sprachPhaseSetzen('');
      if (fehler) {
        dateiHinweisZeigen(fehlerText(fehler));
        spur('Vorlesen fehlgeschlagen: ' + (fehler?.message ?? fehler));
      }
    };
    try {
      ls.set('sprache.anbieter', 'voicestudio');
      const gespeicherteStimme = ls.get('sprache.stimme') ?? '';
      if (istEdgeStimme(gespeicherteStimme)) ls.set('sprache.stimme', '');
      await ausgabe.spielen(text, {
        anbieter: 'voicestudio',
        stimme: istEdgeStimme(gespeicherteStimme) ? undefined : (gespeicherteStimme || undefined),
        onStimmeAbgelehnt: (stimme, anbieter) => {
          if (anbieter === 'voicestudio' && ls.get('sprache.stimme') === stimme) {
            ls.set('sprache.stimme', '');
          }
        },
        onStart: () => { if (perSprache && sprachAktuell(stand)) sprachPhaseSetzen('spricht'); },
        onEnde: ende,
        onPegel: perSprache ? wert => {
          if (sprachAktuell(stand)) orb?.mundPegel(wert);
        } : null,
      });
    } catch (fehler) { ende(fehler); }
  };
  const sendenText = async (vorgabe = null, sprachAuftrag = null) => {
    const perSprache = sprachAuftrag !== null;
    const text = String(vorgabe ?? eingabe.value).trim();
    if (!text && (perSprache || !fotos.length)) return;
    // Nur eine Sprachrunde liest vor; getippte Antworten bleiben still.
    const vorlesen = erkennung && perSprache;
    const stand = sprachAuftrag ?? sprachStand;
    const direkt = typeof fotoDirektLesen === 'function' ? fotoDirektLesen() : false;
    const dateien = perSprache ? [] : fotos.splice(0);
    if (!perSprache) {
      anhaenge.replaceChildren();
      eingabe.value = '';
      composerAktualisieren();
    }
    const { bilder, dateien: gesendet, hinweise } = await chatBilderVorbereiten(dateien, alsDatenUrl);
    if (perSprache && !sprachAktuell(stand)) return;
    const eigene = el('div', { class: 'ki-chat-blase ki-chat-nutzer' });
    if (text) eigene.append(el('span', {}, text));
    gesendet.forEach(datei => eigene.append(el('img', { class: 'ki-chat-bild', src: URL.createObjectURL(datei), alt: 'Foto' })));
    const bildHinweiseZeigen = liste => liste.forEach(hinweis => eigene.append(el('p', { role: 'status' }, hinweis)));
    bildHinweiseZeigen(hinweise);
    verlauf.append(eigene);
    verlauf.scrollTop = verlauf.scrollHeight;
    if (!text && !bilder.length) return;
    const antwort = nachricht(null, 'ki');
    antwort.textContent = 'Ich schaue mir das an …';
    const nutzerNachricht = { role: 'user', content: text || 'Was ist auf dem Bild?' };
    chatVerlauf.push(nutzerNachricht);
    try {
      const r = await api('/chat', { method: 'POST', body: { date, messages: kontext(), bilder, direkt } });
      if (Array.isArray(r.bildHinweise)) bildHinweiseZeigen(r.bildHinweise);
      if (r.source === 'ollama-cloud') {
        antwort.textContent = String(r.antwort ?? '');
        antwort.style.whiteSpace = 'pre-wrap';
      } else {
        mdSetzen(antwort, r.antwort);
      }
      antwort.dataset.vorleseText = String(r.antwort ?? '');
      if (r.rest != null) kontingentSetzen(r.rest, r.limit);
      chatVerlauf.push({ role: 'assistant', content: r.antwort });
      // Vorratskammer und Einkaufsliste aus dem Chat sofort ins Widget übernehmen.
      if ((r.vorrat && ((r.vorrat.vorrat || []).length || (r.vorrat.einkauf || []).length))
        || (Array.isArray(r.notiz) && r.notiz.length)) {
        if (typeof aktualisieren === 'function') aktualisieren('', false, true);
      }
      if (Array.isArray(r.karten) && r.karten.length) {
        antwort.after(el('div', { class: 'ki-chat-karten' }, ...r.karten.map(kiKarte)));
      }
      // Direkteintragen führt der Server aus; die Quittung steht bereits in der Antwort.
      if (Array.isArray(r.aenderungen) && r.aenderungen.some(a => a?.ok)) {
        try {
          if (typeof aktualisieren === 'function') await aktualisieren();
          else await heute({ date, meldung: '', ohneScroll: true });
        } catch { /* Der Eintrag ist gespeichert; die Anzeige holt sich den Stand beim nächsten Wechsel. */ }
        await orbWerteLaden();
        // Ein offener Widget-Dialog (Gewicht, Blutzucker, Tagebuch) lädt seinen Stand selbst nach.
        dialogeAktualisieren();
      }
    } catch (x) {
      chatVerlauf.splice(chatVerlauf.indexOf(nutzerNachricht), 1);
      antwort.textContent = fehlerText(x);
    }
    verlauf.scrollTop = verlauf.scrollHeight;
    if (!vorlesen || !sprachAktuell(stand)) return;
    const vorlesetext = vorleseInhalt(antwort.dataset.vorleseText);
    if (vorlesetext) await antwortVorlesen(vorlesetext, stand, perSprache);
    else if (perSprache) sprachPhaseSetzen('');
  };
  const druckStarten = ausloeser => {
    gedrueckt = ausloeser;
    chat.classList.add('ist-gedrueckt');
    return aufnahmeStarten();
  };
  senden.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    pttKlick = Boolean(erkennung && !hatInhalt());
    if (!pttKlick) return;
    event.preventDefault();
    if (gedrueckt !== null || sprachPhase || !sprachAktuell(sprachStand)) return;
    try { senden.setPointerCapture(event.pointerId); }
    catch { return; }
    const start = druckStarten(event.pointerId);
    orb?.zumPointerSchauen(event.clientX, event.clientY);
    return start;
  });
  senden.addEventListener('pointermove', event => {
    if (event.pointerId === gedrueckt && sprachPhase === 'aufnahme') {
      orb?.zumPointerSchauen(event.clientX, event.clientY);
    }
  });
  senden.addEventListener('pointerup', event => {
    if (event.pointerId !== gedrueckt || event.button !== 0) return;
    event.preventDefault();
    return aufnahmeBeenden();
  });
  const pointerAbbrechen = event => {
    if (event.pointerId === gedrueckt) aufnahmeAbbrechen();
  };
  senden.addEventListener('pointercancel', pointerAbbrechen);
  senden.addEventListener('lostpointercapture', pointerAbbrechen);

  const sprechTasteGedrueckt = event => event.key === ' ' || event.key === 'Enter';
  senden.addEventListener('keydown', event => {
    if (!sprechTasteGedrueckt(event)) return;
    pttKlick = false;
    if (!erkennung || (hatInhalt() && gedrueckt !== event.key)) return;
    event.preventDefault();
    if (!event.repeat && gedrueckt === null && !sprachPhase && sprachAktuell(sprachStand)) {
      return druckStarten(event.key);
    }
  });
  senden.addEventListener('keyup', event => {
    if (gedrueckt !== event.key) return;
    event.preventDefault();
    return aufnahmeBeenden();
  });
  senden.addEventListener('blur', () => {
    if (typeof gedrueckt === 'string') aufnahmeAbbrechen();
  });
  senden.addEventListener('click', event => {
    if (pttKlick && event.detail > 0) { event.preventDefault(); return; }
    if (gedrueckt === null) return sendenText();
  });
  const auswahlVerhindern = event => event.preventDefault();
  for (const typ of ['contextmenu', 'selectstart']) {
    senden.addEventListener(typ, auswahlVerhindern);
    orb?.knoten.addEventListener(typ, auswahlVerhindern);
  }
  eingabe.addEventListener('input', composerAktualisieren);
  eingabe.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (gedrueckt === null) return sendenText();
  });
  const balken = el('div', { class: 'ki-chat-balken', role: 'img' }, el('span', {}));
  const kcalText = el('span', { class: 'ki-chat-kcal' });
  // S-10: Tageskontingent sichtbar machen — der Server liefert den Rest bei jeder Antwort mit.
  const kontingent = el('span', { class: 'ki-chat-kontingent' });
  const kontingentSetzen = (rest, limit) => {
    const r = Number(rest), l = Number(limit);
    if (!Number.isFinite(r) || !Number.isFinite(l) || l <= 0) { kontingent.textContent = ''; return; }
    kontingent.textContent = `noch ${r} von ${l}`;
    kontingent.classList.toggle('ist-knapp', r > 0 && r <= 5);
    kontingent.classList.toggle('ist-leer', r <= 0);
    kontingent.title = r <= 0
      ? 'Tageslimit verbraucht — ab Mitternacht wieder frei'
      : `Noch ${r} von ${l} KI-Anfragen heute (Chat, Etikett-Scan und Fotos teilen sich das Kontingent)`;
  };
  api('/chat/limit').then(d => kontingentSetzen(d?.rest, d?.limit)).catch(() => {});
  const kopfZeichnen = () => {
    const anteil = ziel > 0 ? Math.min(100, ist / ziel * 100) : 0;
    // Der Ring am KI-Knopf zeigt denselben Tagesstand wie die Kugel.
    senden.style.setProperty('--anteil', (anteil / 100).toFixed(3));
    balken.firstChild.style.width = `${anteil.toFixed(1)}%`;
    balken.setAttribute('aria-label', ziel > 0 ? `${formatKcal(ist)} von ${formatKcal(ziel)} kcal` : `${formatKcal(ist)} kcal`);
    kcalText.textContent = ziel > 0 ? `${formatKcal(ist)} → ${formatKcal(ziel)} kcal` : (ist > 0 ? `${formatKcal(ist)} kcal` : '');
    orbZeichnen();
  };
  kopfZeichnen();
  const kopf = el('div', { class: 'ki-chat-kopf' },
    el('span', { class: 'ki-chat-heute' }, 'Heute'),
    balken,
    kcalText,
    kontingent);
  if (startFoto) anhaengen(startFoto);
  const chat = el('div', { class: 'ki-chat' }, kopf, intro, verlauf, anhaenge, dateiHinweis,
    el('div', { class: 'ki-chat-fuss' }, el('div', { class: 'ki-chat-leiste' }, eingabe, anhangHalter, kameraDatei, dateiWahl), senden),
    orb?.knoten);
  for (const typ of ['contextmenu', 'selectstart']) {
    chat.addEventListener(typ, event => { if (gedrueckt !== null) auswahlVerhindern(event); });
  }
  const chatDlg = dialogOeffnen(chat, 'KI');
  chatDlg.classList.add('ki-chat-dialog');
  if (erkennung) {
    const chatLebensdauer = new AbortController();
    const spracheVerlassen = () => {
      aufnahmeAbbrechen();
      ausgabe.stoppen();
    };
    const optionen = { signal: chatLebensdauer.signal };
    document.addEventListener('visibilitychange', () => { if (document.hidden) spracheVerlassen(); }, optionen);
    window.addEventListener('pagehide', spracheVerlassen, optionen);
    window.addEventListener('blur', () => { if (gedrueckt !== null) aufnahmeAbbrechen(); }, optionen);
    chatDlg.addEventListener('close', () => {
      chatLebensdauer.abort();
      spracheVerlassen();
    }, { once: true });
  }
  // Der Verlauf liegt in der persönlichen chat.db: beim Öffnen die letzten 60 Nachrichten zeigen.
  const verlaufLaden = async () => {
    try {
      const d = await api('/chat/verlauf');
      const alle = Array.isArray(d?.nachrichten) ? d.nachrichten : [];
      if (!alle.length) return;
      intro.hidden = true;
      // Alles in den Kontext, aber nur die letzten 60 als Blasen zeigen — sonst wird das Fenster unlesbar.
      for (const n of alle) chatVerlauf.push({ role: n.rolle === 'user' ? 'user' : 'assistant', content: n.text });
      const liste = alle.slice(-60);
      // Der Server hängt an gesendete Bilder „[Bild: name]" — hier wird daraus wieder ein Bild.
      const BILD_IM_TEXT = /\s*\[Bild: (\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[0-9a-f]{6}\.(?:jpg|png|webp))\]\s*$/;
      for (const n of liste) {
        const rolle = n.rolle === 'user' ? 'nutzer' : 'ki';
        let inhalt = n.text;
        const bildDateien = [];
        let bildTreffer;
        while (rolle === 'nutzer' && (bildTreffer = BILD_IM_TEXT.exec(inhalt))) {
          bildDateien.unshift(bildTreffer[1]);
          inhalt = inhalt.slice(0, bildTreffer.index);
        }
        const blase = nachricht(inhalt, rolle);
        for (const datei of bildDateien) {
          blase.append(el('img', { class: 'ki-chat-bild', src: `/medien/${datei}`, alt: 'Gesendetes Foto', loading: 'lazy' }));
        }
        if (rolle === 'ki' && n.karten) {
          try {
            const k = JSON.parse(n.karten);
            if (Array.isArray(k) && k.length) blase.after(el('div', { class: 'ki-chat-karten' }, ...k.map(kiKarte)));
          } catch { /* Karten sind Beiwerk */ }
        }
      }
      verlauf.scrollTop = verlauf.scrollHeight;
    } catch { /* ohne Verlauf weiter */ }
  };
  verlaufLaden();
  // Kein Autofokus: Der Chat öffnet sich nur, die Tastatur bleibt weg, bis man ins Feld tippt.
  chatDlg.tabIndex = -1;
  requestAnimationFrame(() => chatDlg.focus());
  if (autoKamera) setTimeout(() => kameraOeffnen(), 120);
  // Ohne übergebene Werte (z. B. aus der Tab-Leiste) den Tagesstand selbst holen.
  if (!kcal.ist && !kcal.ziel) {
    api(`/api/diary?date=${encodeURIComponent(date)}`)
      .then(roh => {
        const modell = normalizeDiary(roh, { date });
        ist = Number(modell.totals?.kcal) || 0;
        ziel = Number(modell.targets?.kcal) || 0;
        kopfZeichnen();
      })
      .catch(() => {});
  }
}

function geplanteMahlzeiten(model, { date, future, aktualisieren }) {
  const entries = model.raw.planned_entries ?? [];
  if (!entries.length) return null;
  const titel = el('h3', { id: 'heute-geplant' }, 'Geplant');
  const totals = model.raw.planned_totals;
  const cards = entries.map(raw => {
    const entry = { id: raw.id, title: raw.title, kcal: raw.kcal, raw };
    const bearbeiten = bestätigen => eintragBearbeitenDialog(entry, {
      date, geplant: true, bestätigen, onSaved: () => aktualisieren(bestätigen ? 'Mahlzeit als gegessen bestätigt.' : 'Plan aktualisiert.'),
    });
    const fehleranzeige = el('p', { class: 'err', role: 'alert' });
    const verwerfen = el('button', { type: 'button', class: 'btn gef',
      'aria-label': `Plan „${raw.title}“ verwerfen`, onclick: async () => {
        if (!confirm(`„${raw.title}“ aus dem Plan entfernen?`)) return;
        verwerfen.disabled = true;
        fehleranzeige.textContent = '';
        try {
          await api('/diary/' + encodeURIComponent(raw.id), { method: 'DELETE' });
          await aktualisieren('Plan verworfen.');
        } catch (error) {
          verwerfen.disabled = false;
          fehleranzeige.textContent = fehlerText(error);
        }
      },
    }, 'Plan verwerfen');
    return el('li', { class: 'heute-plan-eintrag' },
      el('strong', {}, raw.title),
      el('p', { class: 'nv-meta' }, [ROLLEN_LANG[raw.role], raw.time, `${dez(raw.amount)} ${EINHEIT[raw.unit] ?? raw.unit}`,
        formatKcal(raw.kcal)].filter(Boolean).join(' · ')),
      el('div', { class: 'heute-plan-aktionen' },
        future ? '' : el('button', { type: 'button', class: 'btn', onclick: () => bearbeiten(true) }, 'Als gegessen bestätigen'),
        el('button', { type: 'button', class: 'btn sek', onclick: () => bearbeiten(false) }, 'Portion anpassen'),
        verwerfen),
      fehleranzeige);
  });
  const kopf = el('div', { class: 'kospa-karte-kopf' }, titel,
    Number.isFinite(totals?.kcal) ? el('span', { class: 'kospa-karte-hinweis' }, `${formatKcal(totals.kcal)} geplant`) : null);
  return karte(el, {
    groesse: 'flaeche',
    klasse: 'heute-geplant',
    direkt: true,
    attribute: { 'aria-labelledby': titel.id },
    inhalt: [kopf, el('ul', {}, ...cards)],
  });
}

// Kurzer Hinweis über dem Kamera-Knopf: bestätigt das Speichern, ohne die Seite zu verschieben.
function zeigeGespeichert(text = 'Gespeichert.') {
  let toast = document.querySelector('.speicher-toast');
  if (!toast) {
    toast = el('div', { class: 'speicher-toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(toast);
  }
  toast.textContent = String(text);
  toast.classList.add('an');
  clearTimeout(zeigeGespeichert.timer);
  zeigeGespeichert.timer = setTimeout(() => toast.classList.remove('an'), 2400);
}

// Ersetzen: neuen Vorschlag buchen, dann den alten Eintrag löschen. Schlägt das Buchen fehl,
// bleibt der alte Eintrag stehen.
async function eintragErsetzen(entry, date, aktualisieren) {
  const roh = entry.raw ?? entry;
  const query = new URLSearchParams({
    date, time: HEUTE_UHR.format(new Date()), limit: '20',
    seed: String(Date.now() % 100000),
  });
  // Nur gueltige Mahlzeiten mitschicken — sonst antwortet /suggestions mit "Ungueltige Mahlzeit".
  const mahlzeit = roh.meal ?? roh.role;
  if (['fruehstueck', 'mittag', 'abend', 'snack'].includes(mahlzeit)) query.set('meal', mahlzeit);
  const { items } = await api(`/suggestions?${query}`);
  const alt = String(entry.title ?? '').trim().toLowerCase();
  const ersatz = (Array.isArray(items) ? items : []).find((i) => String(i.name ?? '').trim().toLowerCase() !== alt);
  if (!ersatz) { zeigeGespeichert('Kein Ersatz gefunden.'); return; }
  const produkt = ersatz.source === 'product';
  const quelle = ersatz.source_id != null && ['recipe', 'product', 'ingredient', 'custom'].includes(ersatz.source)
    ? { source_type: ersatz.source, source_id: String(ersatz.source_id) }
    : { source_type: 'manual', title: ersatz.name,
        nutrition: { kcal: ersatz.kcal, carbs: ersatz.carbs, protein: ersatz.protein, fat: ersatz.fat, fiber: ersatz.fiber, salt: ersatz.salt } };
  await api('/diary', { method: 'POST', offline: true, body: {
    date, ...quelle, amount: produkt ? 100 : 1, unit: produkt ? 'g' : 'portion',
    time: roh.time || HEUTE_UHR.format(new Date()), role: roh.role, ki: true,
  }, offline: true, anzeige: { title: ersatz.name, kcal: ersatz.kcal, carbs: ersatz.carbs, protein: ersatz.protein, fat: ersatz.fat } });
  if (entry.offline || String(entry.id ?? '').startsWith('offline-')) {
    const nummer = Number(String(entry.id).slice('offline-'.length));
    if (Number.isInteger(nummer)) await warteschlange.entfernen(nummer);
  } else {
    await api('/diary/' + encodeURIComponent(entry.id), { method: 'DELETE' });
  }
  await aktualisieren(`„${entry.title}“ ersetzt durch „${ersatz.name}“.`, false, true);
}

let angezeigtesDatum = todayIso();

// Holt den Tag vom Server und hängt noch nicht übertragene Einträge an.
async function mitWartenden(pfad, optionen) {
  // renderToday fragt mit /api/diary?… an, Aufrufe aus app.js mit /diary?…
  const treffer = /^\/(?:api\/)?diary\?date=([^&]+)/.exec(pfad);
  const tag = treffer ? decodeURIComponent(treffer[1]) : null;
  // Vor dem Laden loggen: so ist auch bei einem Fehler sichtbar, dass der Wrapper lief.
  if (tag) console.log('KB-WARTEND', 'Tag', tag);
  const daten = await api(pfad, optionen);
  if (!tag || !daten) return daten;
  let wartend = [];
  try {
    wartend = await warteschlange.eintraegeFuerTag(tag);
  } catch (fehler) {
    // Ohne Warteschlange bleibt der Servertag trotzdem nutzbar.
    console.warn('KB-WARTEND', 'Warteschlange nicht lesbar:', fehler?.message ?? fehler);
  }
  wartend = Array.isArray(wartend) ? wartend.filter((eintrag) => eintrag && typeof eintrag === 'object') : [];
  console.log('KB-WARTEND', wartend.length, 'wartend am', tag);
  if (!wartend.length) return daten;
  // Kopie der Serverliste: die Antwort selbst wird nicht verändert.
  const entries = [...(Array.isArray(daten.entries) ? daten.entries : []), ...wartend];
  const totals = { ...(daten.totals ?? {}) };
  for (const feld of ['kcal', 'carbs', 'protein', 'fat']) {
    const summe = wartend.reduce((wert, eintrag) => wert + (Number(eintrag[feld]) || 0), 0);
    totals[feld] = Number(totals[feld] ?? 0) + summe;
  }
  return { ...daten, entries, totals };
}

async function heute({ date = todayIso(), meldung = '', fokus = false, ohneScroll = false } = {}) {
  angezeigtesDatum = date;
  if (!ohneScroll) window.scrollTo(0, 0);
  const host = el('div', { class: 'v3-heute' });
  main.replaceChildren(host);
  const today = todayIso();
  const future = date > today;
  const aktualisieren = (meldung, fokus = true, ohneScroll = false) => {
    if (!host.isConnected) return undefined;
    // Position merken: Beim Neuaufbau wird die Seite kurz kürzer, sonst springt der Browser nach oben.
    const y = window.scrollY;
    return Promise.resolve(heute({ date, meldung, fokus, ohneScroll })).then(() => {
      if (!ohneScroll) return;
      window.scrollTo(0, y);
      requestAnimationFrame(() => window.scrollTo(0, y));
    });
  };
  const model = await renderToday(host, {
    date, request: mitWartenden, timeline: true,
    onEdit: ({ entry }) => eintragBearbeitenDialog(entry, { date, onSaved: () => aktualisieren('Änderung gespeichert.', true, true) }),
    onReplace: ({ entry }) => eintragErsetzen(entry, date, aktualisieren).catch(fehler),
    onDelete: async ({ entry }) => {
      const id = String(entry.id ?? '');
      // Lokal erzeugte Einträge liegen nur in der Warteschlange, nicht auf dem Server.
      if (id.startsWith('offline-')) {
        const nummer = Number(id.slice('offline-'.length));
        if (Number.isInteger(nummer)) await warteschlange.entfernen(nummer);
        if (!host.isConnected) return;
        await aktualisieren(`„${entry.title}“ gelöscht.`, false, true);
        return;
      }
      await api('/diary/' + encodeURIComponent(entry.id), { method: 'DELETE' });
      if (!host.isConnected) return;
      // Nach dem Löschen an derselben Stelle bleiben, nicht an den Seitenanfang springen.
      const y = window.scrollY;
      await heute({ date, meldung: `„${entry.title}“ gelöscht.`, fokus: true, ohneScroll: true });
      window.scrollTo(0, y);
      requestAnimationFrame(() => window.scrollTo(0, y));
    },
  });
  if (!host.isConnected) return;
  if (!model) {
    // Der erneute Versuch muss auch die Einbettung der Heute-Ansicht wiederherstellen.
    host.querySelector('.nv-error-card button').replaceWith(el('button', {
      type: 'button', class: 'nv-btn', onclick: () => heute({ date, meldung, fokus }).catch(fehler),
    }, 'Erneut versuchen'));
    return;
  }
  // Frisches Konto ohne Profil: der Einrichtungsassistent startet von selbst, statt im Standardziel
  // zu landen. Einmal je Sitzung, danach nie wieder ungefragt.
  if (!assistentAutomatisch && model.raw && model.raw.profileConfigured === false) {
    setTimeout(() => { if (host.isConnected) oeffneAssistent().catch(() => {}); }, 500);
  }
  const head = host.querySelector('.nv-head');
  const title = head.querySelector('h2');
  title.textContent = 'Kostbar';
  title.tabIndex = -1;
  const waehlen = event => datumsWaehler({
    anchor: event.currentTarget, date,
    onPick: iso => { if (iso && iso !== date) heute({ date: iso, fokus: true }).catch(fehler); },
  });
  head.classList.add('heute-kopf', 'seiten-kopf');
  head.replaceChildren(...kopfInhalt({
    titel: 'Kostbar', titelElement: title, datum: date,
    aktionen: [kiKopfKnopf(date, aktualisieren, { ist: model.totals?.kcal ?? 0, ziel: model.targets?.kcal ?? 0 }),
      homeMenueKnopf(date)], onDatum: waehlen,
  }));
  const woche = heuteWochenleiste(date, today);
  const budget = host.querySelector('.nv-budget');
  const macros = host.querySelector('.nv-macros').closest('section');
  macros.classList.add('heute-makros');
  // Zucker-Marke nur bei aktiven erweiterten Nährwerten.
  macros.classList.toggle('ohne-zucker', !budgetLesen('naehrwerte'));
  const wasserKarte = heuteWasserMakro(date);
  macros.querySelector('.nv-macros').append(wasserKarte);
  heuteTagesbilanz(budget, model, { date,
    wasserAktualisieren: (ml, ziel) => wasserKarte.aktualisieren?.(ml, ziel) });
  const bilanz = karte(el, {
    groesse: 'flaeche', klasse: 'heute-bilanz', direkt: true,
    attribute: { 'aria-label': 'Tagesbilanz' },
    inhalt: [budget, macros],
  });
  const timeline = host.querySelector('.heute-verlauf');
  const geplant = geplanteMahlzeiten(model, { date, future, aktualisieren });
  if (future) timeline.remove();
  const basis = { woche, bilanz, verlauf: timeline, geplant };
  const layout = homeLayoutLaden();
  // Ältere Widgets lesen das Zielgewicht noch aus profile.target_weight_kg.
  // Das ist nur ein abgeleitetes UI-Feld, keine gespeicherte Profilquelle.
  const widgetApi = async (pfad, ...args) => {
    const antwort = await api(pfad, ...args);
    if (pfad === '/profile' && antwort?.goals) {
      return { ...antwort, profile: { ...(antwort.profile ?? {}), target_weight_kg: antwort.goals.target_weight_kg ?? null } };
    }
    return antwort;
  };
  const ctx = { el, api: widgetApi, date, model, dez, formatKcal, formatDate, basis: id => basis[id] ?? null,
    aktualisieren: (meldung) => aktualisieren(meldung, false, true), oeffnen: (name) => { widgetDialog(name, ctx); },
    ziel: (name) => { widgetZiel(name, ctx).catch(fehler); }, healthAn: healthEinstellungAn };
  const grid = el('div', { class: 'home-grid' }, ...homeKacheln(ctx, layout));
  // „Was passt jetzt?" als eine Kachel unter den Widgets — Status der Mahlzeiten und Vorschläge gehören zusammen.
  const vorschlaegeBlock = el('div', { class: 'home-vorschlaege' }, vorschlaege(date, m => aktualisieren(m)));
  head.after(grid);
  // Über den Gerichten (Verlauf), nicht darunter.
  const verlaufKachel = grid.querySelector('.home-kachel-verlauf');
  if (verlaufKachel) verlaufKachel.before(vorschlaegeBlock);
  else grid.append(vorschlaegeBlock);
  if (meldung) zeigeGespeichert(/gelöscht|entfernt/i.test(meldung) ? 'Gelöscht.' : 'Gespeichert.');
  if (fokus) title.focus({ preventScroll: true });
}

async function statistik(periode = statistikPeriode) {
  statistikPeriode = periode;
  zeigeAnsicht('stats');
  urlAnsicht('stats');
  const host = el('div');
  // Gleicher Kopf wie auf Rezepte und Produkte: das Drei-Punkte-Menü ist überall dasselbe.
  // Den Zeitraum wählt man im Kartenkopf „Überblick".
  const kopf = seitenKopf('Statistik', [kiKopfKnopf(angezeigtesDatum), homeMenueKnopf(angezeigtesDatum, { widgets: false })], { datum: angezeigtesDatum });
  kopf.classList.add('stats-kopf');
  main.replaceChildren(kopf, host);
  await renderStats(host, { period: periode, end: todayIso(), request: api });
}

function gewichtKurve(werte) {
  const breite = 640;
  const hoehe = 90;
  const min = Math.min(...werte);
  const max = Math.max(...werte);
  const spanne = max - min || 1;
  const punkte = werte.map((wert, i) => {
    const x = werte.length === 1 ? 0 : (i / (werte.length - 1)) * breite;
    const y = hoehe - ((wert - min) / spanne) * (hoehe - 8) - 4;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${breite} ${hoehe}`);
  svg.setAttribute('class', 'gewicht-kurve');
  svg.setAttribute('aria-hidden', 'true');
  const linie = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  linie.setAttribute('points', punkte);
  linie.setAttribute('fill', 'none');
  linie.setAttribute('stroke', 'currentColor');
  linie.setAttribute('stroke-width', '2');
  linie.setAttribute('stroke-linejoin', 'round');
  svg.append(linie);
  return svg;
}

async function swipeAnsicht({ merken = true } = {}) {
  if (merken) urlFuerDich();
  zeigeAnsicht('recipes');
  const host = el('div');
  main.replaceChildren(seitenKopf('Für dich'), host);
  createSwipeView(host, { userId: '1', limit: 10, apiBase: '' });
}

let assistentAutomatisch = false;

async function oeffneAssistent() {
  assistentAutomatisch = true;
  const opener = document.activeElement;
  try {
    profilDaten ??= await api('/profile');
    if (!opener.isConnected) return;
    window.startWizard(async result => {
      profilDaten = result ?? null;
      zeigeAnsicht('heute');
      urlAnsicht('heute');
      await heute({ fokus: true, meldung: 'Profil gespeichert.' });
    }, {
      profile: profilDaten.profile,
      weight: profilDaten.weight?.weight_kg ?? null,
      hasWeightEntries: profilDaten.hasWeightEntries === true,
      goals: profilDaten.goals ?? {},
      widgets: {
        liste: HOME_WIDGETS.map(([id, titel]) => [id, titel, WIDGET_SYMBOL[id] ?? '▦']),
        layout: homeLayoutLaden(),
        speichern: homeLayoutSpeichern,
      },
    });
  } catch (error) {
    if (opener.isConnected) opener.parentElement.append(el('p', { class: 'err', role: 'alert' }, fehlerText(error)));
  }
}

async function gewichtKarte(neu) {
  let gewicht = null;
  try { gewicht = await api('/progress/weight?end=' + todayIso()); } catch { /* optional */ }
  const datum = el('input', { type: 'date', value: todayIso(), required: true, 'aria-label': 'Datum' });
  const kg = el('input', { type: 'number', min: '20', max: '400', step: '0.1', required: true, placeholder: 'z. B. 82,4', 'aria-label': 'Gewicht in Kilogramm' });
  const notiz = el('input', { type: 'text', maxlength: '500', placeholder: 'optional', 'aria-label': 'Notiz' });
  const meldung = el('p', { class: 'err', role: 'alert' });
  const form = el('form', { class: 'v3-form-grid', onsubmit: async e => {
    e.preventDefault(); meldung.textContent = '';
    try {
      await api('/progress/weight', { method: 'POST', body: { date: datum.value, weight_kg: Number(kg.value), note: notiz.value || null }, offline: true });
      await healthGewichtZuHealth(datum.value, Number(kg.value)).catch(() => {});
      await neu('Gewicht gespeichert.');
    } catch (x) { meldung.textContent = fehlerText(x); }
  } }, el('label', {}, 'Datum', datum), el('label', {}, 'Gewicht (kg)', kg), el('label', {}, 'Notiz', notiz),
    el('button', { type: 'submit', class: 'btn' }, 'Gewicht speichern'), meldung);
  const letzte = gewicht?.entries?.slice(-5).reverse() ?? [];
  return el('section', { class: 'v3-card' }, el('div', { class: 'v3-card-head' }, el('h3', {}, 'Gewicht'), el('span', { class: 'meta' }, '7-Tage-Trend')),
    el('p', { class: 'v3-gross' }, gewicht?.summary?.latest ? `${String(gewicht.summary.latest.weight_kg).replace('.', ',')} kg` : 'Noch kein Eintrag'),
    form,
    letzte.length ? el('ul', { class: 'v3-gewicht-liste' }, ...letzte.map(x => el('li', {}, `${kurz(x.date)} · ${String(x.weight_kg).replace('.', ',')} kg${x.note ? ' · ' + x.note : ''}`))) : '');
}

// ---------- Profil: Übersicht im Pop-up ----------
const ALLERGIEN = [
  ['gluten', 'Gluten'], ['krebstiere', 'Krebstiere'], ['eier', 'Eier'], ['fisch', 'Fisch'],
  ['erdnuesse', 'Erdnüsse'], ['soja', 'Soja'], ['milch', 'Milch / Laktose'], ['schalenfruechte', 'Nüsse'],
  ['sellerie', 'Sellerie'], ['senf', 'Senf'], ['sesam', 'Sesam'], ['sulfite', 'Sulfite'],
  ['lupinen', 'Lupinen'], ['weichtiere', 'Weichtiere'],
];
const KOCHLEVEL = [['gern', 'Koche gern'], ['einfach', 'Einfach und schnell'], ['selten', 'Koche selten']];
const FERTIGGERICHTE = [['ja', 'Ja, oft'], ['manchmal', 'Manchmal'], ['nein', 'Nein']];
const listenName = (liste, key, fallback = '–') => liste.find(([k]) => k === key)?.[1] ?? fallback;
const profilListe = (liste) => (Array.isArray(liste) ? liste : [])
  .flatMap((wert) => String(wert ?? '').split(/[,\n]+/))
  .map((wert) => wert.trim())
  .filter(Boolean);

function profilChips(werte, leer, art) {
  return el('div', { class: 'p-chips' }, ...(werte.length
    ? werte.map(w => el('span', { class: 'p-chip' + (art ? ' ' + art : '') }, w))
    : [el('span', { class: 'p-chip leer' }, leer)]));
}

const schalterZeile = (label, an, onchange) => {
  const cb = el('input', { type: 'checkbox', checked: Boolean(an) });
  cb.addEventListener('change', () => { Promise.resolve(onchange(cb.checked)).catch(() => { cb.checked = !cb.checked; }); });
  return el('label', { class: 'p-zeile p-schalter' }, el('span', { class: 'p-label' }, label), cb);
};

const profilZeile = (label, wert, onclick) => el('button', { type: 'button', class: 'p-zeile', onclick },
  el('span', { class: 'p-label' }, label),
  el('span', { class: 'p-wert' }, wert),
  el('span', { class: 'p-pfeil', 'aria-hidden': 'true' }, '›'));

function profilKopf(p, t, bearbeiten, mail = '', gewicht = null, kompakt = false) {
  const initial = ((p.name || 'Du').trim().charAt(0) || 'D').toUpperCase();
  const ziel = listenName(AUSWAHL.goal, p.goal, 'Noch kein Ziel');
  const rechnung = t.rechnung;
  const eckdaten = [p.age ? `${p.age} Jahre` : '', listenName(AUSWAHL.sex, p.sex, '')].filter(Boolean).join(' · ');
  return el('button', { type: 'button', class: 'p-kopf', onclick: bearbeiten, 'aria-label': 'Persönliche Angaben bearbeiten' },
    el('div', { class: 'p-avatar', 'aria-hidden': 'true' }, initial),
    el('div', { class: 'p-name' }, p.name || 'Dein Profil'),
    mail ? el('div', { class: 'p-mail' }, mail) : null,
    el('div', { class: 'p-ziel' }, ziel),
    el('div', { class: 'p-werte' },
      el('span', {}, el('b', {}, formatNumber(t.kcal)), el('i', {}, 'kcal')),
      el('span', {}, el('b', {}, gewicht ? dezDe(gewicht) : '–'), el('i', {}, 'kg')),
      el('span', {}, el('b', {}, p.height_cm ? String(p.height_cm) : '–'), el('i', {}, 'cm'))),
    el('div', { class: 'p-fuss' }, kompakt ? eckdaten : [eckdaten, rechnung ? `Grundumsatz ${rechnung.grundumsatz} · Bedarf ${rechnung.gesamtumsatz} kcal` : 'Standardwerte'].filter(Boolean).join(' · ')),
    el('div', { class: 'p-bearbeiten' }, 'Bearbeiten ›'));
}

async function profilDetails(bereich = 'persoenlich') {
  if (bereich === 'persoenlich') {
    profilDaten = await api('/profile');
    if (profilDaten.profile) return profilBearbeiten('koerper', () => {});
  }
  const inhalt = el('div', { class: 'profil-dialog profil-neu' });
  const titel = bereich === 'essen' ? 'Essen' : 'Persönliche Angaben';
  const dlg = dialogOeffnen(inhalt, titel);
  dlg.classList.add('profil-fenster', 'profil-bereich-fenster');
  inhalt.classList.add('profil-essen');
  dlg.prepend(el('h2', { class: 'profil-bereich-titel' }, titel));
  const neu = async (meldung) => {
    inhalt.replaceChildren(el('p', { class: 'meta' }, 'Wird geladen …'));
    try {
      profilDaten = await api('/profile');
      const p = profilDaten.profile;
      if (!p) {
        inhalt.replaceChildren(
          el('h2', { class: 'dialog-titel' }, 'Profil'),
          el('p', { class: 'meta' }, 'Noch kein Profil hinterlegt. Mit ein paar Angaben rechnet die App deine eigenen Tagesziele aus.'),
          el('button', { type: 'button', class: 'btn', onclick: () => { dlg.close(); oeffneAssistent(); } }, 'Profil einrichten'));
        return;
      }
      const t = profilDaten.targets;
      const allergien = (p.allergies ?? []).map(k => listenName(ALLERGIEN, k, k));
      const abneigungen = (p.dislikes ?? []).map(k => profilDaten.gruppen?.find?.(g => g.key === k)?.label ?? k);
      const favoriten = profilListe(p.favorites);
      const bearbeiten = (bereich) => profilBearbeiten(bereich, neu);
      const speichernFehler = el('p', { class: 'profil-status err', role: 'alert' });
      let speicherung = Promise.resolve();
      const auswahlZeile = (label, feld, optionen) => {
        const wahl = el('select', { class: 'p-textfeld', 'aria-label': label },
          el('option', { value: '', disabled: true, selected: !optionen.some(([key]) => key === p[feld]) }, 'Nicht angegeben'),
          ...optionen.map(([key, text]) => el('option', { value: key, selected: p[feld] === key }, text)));
        wahl.addEventListener('change', async () => {
          const wert = wahl.value;
          wahl.disabled = true;
          const auftrag = speicherung.then(async () => {
            profilDaten = await api('/profile', { method: 'PUT', body: { ...profilDaten.profile, [feld]: wert } });
          });
          speicherung = auftrag.catch(() => {});
          try {
            await auftrag;
            speichernFehler.textContent = '';
          } catch (error) {
            wahl.value = profilDaten.profile?.[feld] ?? '';
            speichernFehler.textContent = fehlerText(error);
          } finally { wahl.disabled = false; }
        });
        return el('label', { class: 'p-zeile p-feld' }, el('span', { class: 'p-label' }, label), wahl);
      };

      let mail = '';
      try { if (bereich !== 'essen') mail = (await api('/konto/ich'))?.email ?? ''; } catch { /* ohne Konto */ }
      inhalt.replaceChildren(
        ...(meldung ? [el('p', { class: 'ok', role: 'status' }, meldung)] : []),
        ...(bereich === 'essen' ? [
          el('section', { class: 'p-gruppe' },
            profilZeile('Lieblingsessen', favoriten.length ? `${favoriten.length} ${favoriten.length === 1 ? 'Eintrag' : 'Einträge'}` : 'noch keine', () => bearbeiten('favoriten')),
            ...(favoriten.length ? [profilChips(favoriten, '', 'gruen')] : []),
            profilZeile('Allergien', allergien.length ? `${allergien.length} hinterlegt` : 'keine hinterlegt', () => bearbeiten('allergien')),
            ...(allergien.length ? [profilChips(allergien, '', 'rot')] : []),
            profilZeile('Mag ich nicht', abneigungen.length ? `${abneigungen.length} hinterlegt` : 'nichts eingetragen', () => bearbeiten('abneigungen')),
            ...(abneigungen.length ? [profilChips(abneigungen, '', 'gelb')] : []),
            auswahlZeile('Kochlevel', 'cooking_level', KOCHLEVEL),
            auswahlZeile('Fertiggerichte', 'convenience', FERTIGGERICHTE)),
          speichernFehler,
        ] : [profilKopf(p, t, () => bearbeiten('koerper'), mail, profilDaten.weight?.weight_kg ?? null, true)]),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen')));
    } catch (error) {
      inhalt.replaceChildren(el('p', { class: 'err', role: 'alert' }, fehlerText(error)));
    }
  };
  await neu();
  return dlg;
}

function profilBearbeiten(bereich, zurueck) {
  const p = profilDaten.profile ?? {};
  const titel = { koerper: 'Körperdaten', allergien: 'Allergien', abneigungen: 'Mag ich nicht', favoriten: 'Lieblingsessen', kochlevel: 'Kochlevel', fertig: 'Fertiggerichte', health: 'Health Connect' }[bereich];
  const felder = [];
  let lesen = () => ({});
  if (bereich === 'koerper') {
    const name = el('input', { type: 'text', maxlength: '60', value: p.name ?? '', placeholder: 'z. B. Max' });
    const groesse = el('input', { type: 'number', min: '120', max: '230', value: p.height_cm ?? '' });
    const alter = el('input', { type: 'number', min: '18', max: '100', value: p.age ?? '' });
    const geschlecht = el('select', {}, ...AUSWAHL.sex.map(([k, v]) => el('option', { value: k, selected: p.sex === k }, v)));
    felder.push(el('label', {}, 'Name (optional)'), name,
      el('label', {}, 'Größe in cm'), groesse,
      el('label', {}, 'Alter in Jahren'), alter, el('label', {}, 'Geschlecht'), geschlecht);
    lesen = () => ({ name: name.value.trim(), height_cm: Number(groesse.value), age: Number(alter.value), sex: geschlecht.value });
  } else if (bereich === 'allergien') {
    const boxen = ALLERGIEN.map(([key, label]) => {
      const cb = el('input', { type: 'checkbox', value: key, checked: (p.allergies ?? []).includes(key) });
      return { key, cb, el: el('label', { class: 'p-check' }, cb, ' ', label) };
    });
    const frei = el('input', { type: 'text', placeholder: 'z. B. Kiwi, Ananas',
      value: (p.allergies ?? []).filter(x => !ALLERGIEN.some(([k]) => k === x)).join(', ') });
    felder.push(el('div', { class: 'p-check-grid' }, ...boxen.map(b => b.el)),
      el('label', {}, 'Weitere Allergien (durch Komma getrennt)'), frei);
    lesen = () => ({ allergies: [...boxen.filter(b => b.cb.checked).map(b => b.key),
      ...frei.value.split(',').map(x => x.trim()).filter(Boolean)] });
  } else if (bereich === 'abneigungen') {
    const gruppen = profilDaten.gruppen ?? [];
    const boxen = gruppen.map(g => {
      const cb = el('input', { type: 'checkbox', value: g.key, checked: (p.dislikes ?? []).includes(g.key) });
      return { key: g.key, cb, el: el('label', { class: 'p-check' }, cb, ' ', g.label) };
    });
    const frei = el('input', { type: 'text', value: (p.dislikes ?? []).filter(x => !gruppen.some(g => g.key === x)).join(', '), placeholder: 'z. B. Leber, Rosenkohl' });
    felder.push(el('div', { class: 'p-check-grid' }, ...boxen.map(b => b.el)),
      el('label', {}, 'Weitere Begriffe (durch Komma getrennt)'), frei);
    lesen = () => {
      const freiListe = frei.value.split(',').map(x => x.trim()).filter(Boolean);
      return { dislikes: [...boxen.filter(b => b.cb.checked).map(b => b.key), ...freiListe] };
    };
  } else if (bereich === 'favoriten') {
    const text = el('textarea', { rows: '4', placeholder: 'Ein Lieblingsgericht pro Zeile' });
    text.value = profilListe(p.favorites).join('\n');
    felder.push(text);
    lesen = () => ({ favorites: profilListe([text.value]) });
  } else if (bereich === 'kochlevel') {
    const wahl = el('select', {}, ...KOCHLEVEL.map(([k, v]) => el('option', { value: k, selected: p.cooking_level === k }, v)));
    felder.push(el('label', {}, 'Wie kochst du?'), wahl);
    lesen = () => ({ cooking_level: wahl.value });
  } else if (bereich === 'fertig') {
    const wahl = el('select', {}, ...FERTIGGERICHTE.map(([k, v]) => el('option', { value: k, selected: p.convenience === k }, v)));
    felder.push(el('label', {}, 'Isst du Fertiggerichte?'), wahl);
    lesen = () => ({ convenience: wahl.value });
  } else if (bereich === 'health') {
    felder.push(
      el('p', { class: 'meta' }, 'Health Connect ist der Weg, über den Schritte, Aktivitätskalorien, Gewicht und Workouts in die App kommen.'),
      el('p', { class: 'meta' }, 'Die einzelnen Freigaben findest du in den Android-Einstellungen unter „Health Connect“. Fehlende Freigaben ändern nichts an den manuellen Funktionen.'));
    lesen = () => ({});
  }

  const meldung = el('p', { class: 'err', role: 'alert' });
  const form = el('form', { class: 'p-form', onsubmit: async e => {
    e.preventDefault(); meldung.textContent = '';
    try {
      profilDaten = await api('/profile', { method: 'PUT', body: { ...p, ...lesen() } });
      dlg.close();
      zurueck('Gespeichert.');
    } catch (x) { meldung.textContent = fehlerText(x); }
  } }, ...felder, meldung, el('div', { class: 'row' },
    bereich === 'health' ? '' : el('button', { type: 'submit', class: 'btn' }, 'Speichern'),
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen')));
  const dlg = dialogOeffnen(form, titel);
  dlg.classList.add('profil-fenster', 'profil-bereich-fenster');
  dlg.prepend(el('h2', { class: 'profil-bereich-titel' }, titel));
  return dlg;
}


// ---------- Widget-Fenster: 1:1 aus dem Entwurf (public/_vorschau/wf-*.html) ----------
const BZ_ANLAESSE = [['nuechtern', 'Nüchtern'], ['vor_mahlzeit', 'Vor dem Essen'], ['nach_fruehstueck', 'Nach dem Frühstück'],
  ['nach_mittag', 'Nach dem Mittag'], ['nach_abend', 'Nach dem Abend'], ['nach_snack', 'Nach dem Snack'], ['sonst', 'Sonst']];

const TJ_STANDARD = { notiz: true, blutzucker: false };
function tjBereiche() {
  try {
    const roh = JSON.parse(ls.get('tagebuch.bereiche') ?? 'null');
    return roh && typeof roh === 'object' ? { ...TJ_STANDARD, ...roh } : { ...TJ_STANDARD };
  } catch { return { ...TJ_STANDARD }; }
}
function tjBereicheSpeichern(werte) {
  try { ls.set('tagebuch.bereiche', JSON.stringify(werte)); } catch { /* privater Modus */ }
}
const tjZeit = (wert) => (wert ? String(wert).slice(11, 16) : '');

const tjVorTagen = (iso, tage) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - tage);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const tagKurz = (iso) => `${String(iso).slice(8, 10)}.${String(iso).slice(5, 7)}.`;
const tagLang = (iso) => `${String(iso).slice(8, 10)}.${String(iso).slice(5, 7)}.${String(iso).slice(0, 4)}`;
const tagWort = (iso) => {
  const d = new Date(`${String(iso)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? String(iso)
    : new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
};
const wfZahl = (wert, stellen = 0) => Number(wert).toLocaleString('de-DE', {
  minimumFractionDigits: stellen, maximumFractionDigits: stellen,
});
const wfKcal = (wert) => `${wfZahl(Math.round(Number(wert) || 0))} kcal`;

// Tages-Schritte: erst Health Connect, sonst der gespeicherte Tageswert.
async function schritteFuerTag(ctx) {
  const health = globalThis.__kostbarAndroid?.health;
  if (health?.readSteps && healthEinstellungAn('schritte')) {
    try {
      const antwort = await health.readSteps(ctx.date);
      if (antwort?.granted) return Math.max(0, Math.round(Number(antwort.steps) || 0));
    } catch { /* Health nicht verfügbar: Server fragen */ }
  }
  try {
    const liste = await ctx.api(`/schritte?von=${encodeURIComponent(ctx.date)}&bis=${encodeURIComponent(ctx.date)}`);
    const eintrag = Array.isArray(liste) ? liste.find((x) => String(x.date) === ctx.date) : null;
    return eintrag ? Math.max(0, Math.round(Number(eintrag.steps) || 0)) : null;
  } catch { return null; }
}

// Die Blätter-Reihenfolge entspricht den wf-*.html im Entwurf.
const WF_TITEL = {
  gewicht: 'Gewicht', blutzucker: 'Blutzucker', budget: 'Tagesbudget', aktivitaet: 'Aktivität',
  glp1: 'Spritze', fasten: 'Intervallfasten', supplements: 'Tabletten',
  liste: 'Vorrat & Einkauf', tagebuch: 'Notiz', notiz: 'Notiz',
};

const WF_NS = 'http://www.w3.org/2000/svg';
function wfSvg(name, attrs = {}, text = null) {
  const n = document.createElementNS(WF_NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, String(v));
  if (text != null) n.textContent = String(text);
  return n;
}

// Montag der Woche, in der `bis` liegt. Die Fenster zeigen fest Mo–So.
function wfWochenStart(bis) {
  const d = new Date(`${bis}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Kalenderwoche Mo–So als Tagesraster; Tage in der Zukunft bleiben leer.
function wfWochenRaster(bis, werte) {
  const karte = werte instanceof Map ? werte : new Map(werte ?? []);
  const start = wfWochenStart(bis);
  const reihe = [];
  for (let i = 0; i < 7; i += 1) {
    const datum = tjVorTagen(start, -i);
    const roh = karte.get(datum);
    const hat = roh !== undefined && roh !== null && Number.isFinite(Number(roh));
    reihe.push({ date: datum, value: hat ? Number(roh) : null, has_data: hat });
  }
  return reihe;
}

// Ein Wert je Tag: Lücken bleiben leer, damit der Statistik-Chart sie als Lücke zeichnet.
function wfRaster(bis, tage, werte) {
  const karte = werte instanceof Map ? werte : new Map(werte ?? []);
  const reihe = [];
  for (let i = 0; i < tage; i += 1) {
    const datum = tjVorTagen(bis, tage - 1 - i);
    const roh = karte.get(datum);
    const hat = roh !== undefined && roh !== null && Number.isFinite(Number(roh));
    reihe.push({ date: datum, value: hat ? Number(roh) : null, has_data: hat });
  }
  return reihe;
}

// Diagramm 1:1 aus der Statistik: dieselbe Geometrie und derselbe SVG-Knoten
// wie public/nutrition-view.js. Ziel-Chip, gestrichelte Ziellinie, Trend und
// Datumslabels kommen damit unverändert aus der Statistik.
function wfStatChart({ tage = [], ziel = 0, zielGut = false, label = 'Verlauf', zielLabel = null, format = null, wertText = null, mitMakros = false, height = 220 } = {}) {
  const zielZahl = Number(ziel) || 0;
  const geometry = lineChartGeometry(tage, {
    height,
    label,
    zielGut,
    target: zielZahl,
    targetLabel: zielZahl > 0 ? (zielLabel ?? `Ziel ${wfZahl(zielZahl)}`) : '',
    axisFormat: (wert) => wfZahl(wert),
    format: typeof format === 'function' ? format : (wert) => wfZahl(wert),
  });
  return chartNode(document, geometry, {
    wertText: typeof wertText === 'function' ? wertText : (bar) => wfZahl(bar.value),
    mitMakros,
  });
}

// Leerer Verlauf: gleicher Rahmen wie ein echter Chart, nur mit dem Hinweis
// „Noch keine Daten" — damit die Fenster bei fehlenden Werten nicht springen.
function wfLeerChart(label = 'Verlauf') {
  return wfStatChart({ tage: wfRaster(todayIso(), 7, new Map()), label, height: 220 });
}

// Fensterrahmen: Titel mittig, Inhalt, Knopfleiste 50/50, Blätter-Leiste darunter.
function wfFenster(ctx, name) {
  const titel = WF_TITEL[name] ?? 'Fenster';
  const mitte = el('div', { class: 'wf-mitte' });
  const inhalt = el('div', { class: 'wf-inhalt' });
  const fuss = el('div', { class: 'wf-fuss' });
  const rahmen = el('div', { class: 'wf' },
    el('div', { class: 'wf-kopf' }, el('h2', {}, titel)), mitte, inhalt, fuss);
  const dlg = dialogOeffnen(el('div', {}, rahmen), titel);
  dlg.classList.add('wf-dialog');
  return { dlg, mitte, inhalt, fuss };
}

// Grüne Karte mit veränderbaren Teilen.
function wfHero({ chip = null, klick = null, wert = '', einheit = '', werte = [], leiste = null, fuss = '' } = {}) {
  const kopf = el('div', { class: 'hero-kopf' });
  const chipKnopf = chip == null ? null
    : el('button', { type: 'button', class: 'nv-ziel-chip nv-ziel-chip--knopf' }, chip);
  if (chipKnopf) {
    if (klick) chipKnopf.addEventListener('click', klick);
    kopf.append(chipKnopf);
  }
  const wertKnoten = el('div', { class: 'hero-wert' });
  const werteKnoten = el('div', { class: 'p-werte' });
  const chartHalter = el('div', {});
  const balken = el('div', { class: 'home-balken hero-balken' }, el('i'));
  const textKnoten = el('div', { class: 'hero-text' });
  const fussKnoten = el('div', { class: 'p-fuss hero-fuss' });
  const teile = [kopf, wertKnoten, werteKnoten];
  if (leiste) teile.push(leiste);
  teile.push(chartHalter, balken, textKnoten, fussKnoten);
  const box = el('section', { class: 'p-kopf gew-kopf-karte hero nv' }, ...teile);
  chartHalter.hidden = true;
  balken.hidden = true;
  textKnoten.hidden = true;

  const setWert = (zahl, einheitText = einheit) => {
    wertKnoten.replaceChildren(document.createTextNode(String(zahl ?? '–')));
    if (einheitText) wertKnoten.append(el('small', {}, einheitText));
  };
  const setWerte = (paare = []) => {
    const liste = paare.filter(Boolean);
    werteKnoten.replaceChildren(...liste.map(([b, i]) => el('span', {}, el('b', {}, String(b)), el('i', {}, String(i)))));
    werteKnoten.hidden = !liste.length;
  };
  const setFuss = (text) => { fussKnoten.textContent = text ?? ''; fussKnoten.hidden = !text; };
  const setChart = (svg) => {
    chartHalter.replaceChildren();
    if (svg) chartHalter.append(svg);
    chartHalter.hidden = !svg;
  };
  const setText = (knoten) => {
    textKnoten.replaceChildren(...(Array.isArray(knoten) ? knoten : knoten ? [knoten] : []));
    textKnoten.hidden = !textKnoten.childNodes.length;
  };
  const setBalken = (anteil) => {
    if (anteil == null) { balken.hidden = true; return; }
    const wert2 = Math.max(0, Math.min(1, Number(anteil) || 0));
    balken.hidden = false;
    balken.firstChild.className = wert2 >= 1 ? 'gruen' : 'akzent';
    balken.firstChild.style.width = `${Math.round(wert2 * 100)}%`;
  };
  const setChip = (text) => {
    if (!chipKnopf) return;
    chipKnopf.textContent = text ?? '';
    kopf.hidden = !text;
  };

  setWert(wert, einheit);
  setWerte(werte);
  setFuss(fuss);
  return { box, setWert, setWerte, setFuss, setChart, setText, setBalken, setChip };
}

// Einklappbarer Abschnitt: Beschriftung plus Pfeil, Inhalt darunter.
function wfKlappe(beschriftung, ...inhalt) {
  const pfeil = el('span', { class: 'wf-pfeil', 'aria-hidden': 'true' }, '▾');
  const knopf = el('button', { type: 'button', class: 'wf-klappe', 'aria-expanded': 'true' },
    el('span', {}, beschriftung), pfeil);
  const koerper = el('div', { class: 'wf-klappe-koerper' }, ...inhalt);
  const setzen = (an) => {
    knopf.setAttribute('aria-expanded', String(an));
    koerper.hidden = !an;
  };
  knopf.addEventListener('click', () => setzen(knopf.getAttribute('aria-expanded') !== 'true'));
  return { box: el('div', {}, knopf, koerper), setzen };
}

// Zeitraum-Pillen 7 / 30 / 90 wie im Entwurf.
function wfPillen(aktiv, wechseln) {
  const knoepfe = new Map();
  const leiste = el('nav', { class: 'nv-periode-leiste hero-leiste', 'aria-label': 'Zeitraum' });
  for (const tage of [7, 30, 90]) {
    const knopf = el('button', {
      type: 'button', class: 'nv-periode-knopf', 'aria-current': tage === aktiv ? 'true' : 'false',
      onclick: () => wechseln(tage),
    }, `${tage} Tage`);
    knoepfe.set(tage, knopf);
    leiste.append(knopf);
  }
  return {
    leiste,
    setzen(tage) {
      for (const [key, knopf] of knoepfe) knopf.setAttribute('aria-current', key === tage ? 'true' : 'false');
    },
  };
}

const wfEnterSvg = () => {
  const svg = wfSvg('svg', { viewBox: '0 0 16 16', class: 'l-enter', 'aria-hidden': 'true' });
  for (const d of ['M11 5.2V8.2H6', 'M8.4 5.8 6 8.2 8.4 10.6']) svg.append(wfSvg('path', { d }));
  return svg;
};

// Ziel-Fenster: Titel mittig, ein Feld, optional die Richtung, Knopfleiste 50/50.
function wfZielFenster(ctx, {
  titel, schluessel, einheit, min, max, schritt = 1, wert = null, unter = '',
  optionen = null, optionAktuell = null, optionSchluessel = null,
  nachErfolg = null, nichtSpeicherbar = '',
}) {
  const inhalt = el('div', { class: 'wf-inhalt' });
  const fuss = el('div', { class: 'wf-fuss' });
  const dlg = dialogOeffnen(el('div', {}, el('div', { class: 'wf' },
    el('div', { class: 'wf-kopf' }, el('h2', {}, titel)), inhalt, fuss)), titel);
  dlg.classList.add('wf-dialog');

  const feld = el('input', {
    type: 'number', inputmode: 'decimal', step: String(schritt),
    min: String(min), max: String(max), 'aria-label': 'Neuer Zielwert',
  });
  feld.value = wert == null ? '' : String(wert);
  const meldung = el('p', { class: 'err', role: 'alert' });
  let gewaehlt = optionAktuell ?? null;
  const wahl = el('div', { class: 'wf-wahl' });
  const wahlZeichnen = () => {
    if (!optionen) return;
    wahl.replaceChildren(...optionen.map((option) => el('button', {
      type: 'button', 'aria-pressed': option.wert === gewaehlt ? 'true' : 'false',
      onclick: () => { gewaehlt = option.wert; wahlZeichnen(); },
    }, option.label)));
  };
  if (optionen) wahlZeichnen();

  inhalt.append(el('p', { class: 'meta' }, unter || 'Der Wert gilt für alle Zeiträume.'));
  if (optionen) inhalt.append(el('p', { class: 'label' }, 'Richtung'), wahl);
  inhalt.append(
    el('p', { class: 'label' }, 'Neuer Zielwert'),
    el('div', { class: 'wf-ziel-zeile' }, feld, el('span', { class: 'meta' }, einheit)),
    meldung);

  const speichern = el('button', { type: 'button', class: 'btn' }, 'Speichern');
  speichern.addEventListener('click', async () => {
    meldung.textContent = '';
    const zahl = Number(String(feld.value).replace(',', '.'));
    if (!Number.isFinite(zahl) || zahl < min || zahl > max) {
      meldung.textContent = `Bitte einen Wert zwischen ${wfZahl(min)} und ${wfZahl(max)} ${einheit} eintragen.`;
      return;
    }
    speichern.disabled = true;
    const nutzlast = { [schluessel]: zahl };
    if (optionSchluessel && gewaehlt) nutzlast[optionSchluessel] = gewaehlt;
    try {
      await ctx.api('/goals', { method: 'PUT', body: { goals: nutzlast } });
      const ok = nachErfolg ? await nachErfolg(zahl) : true;
      if (ok === false) { meldung.textContent = nichtSpeicherbar || 'Der Wert wurde nicht übernommen.'; return; }
      dlg.close();
    } catch (x) { meldung.textContent = fehlerText(x); }
    finally { speichern.disabled = false; }
  });
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Abbrechen'),
    speichern);
  feld.focus();
  feld.select?.();
  return dlg;
}
function gewichtDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'gewicht');
  const meldung = el('p', { class: 'err', role: 'alert' });
  let eintraege = [];
  let letzter = null;
  let ziel = { art: '', kg: null };
  let eintragen = null;
  const dez1 = (v) => (v == null ? '–' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

  let laden = () => {};
  const hero = wfHero({ chip: 'Ziel –', klick: () => zielAendern(), wert: '–', einheit: 'kg', fuss: 'wird geladen …' });
  const liste = el('ul', { class: 'tj-bz-liste' });
  const plusZeile = el('li', { class: 'tj-neu', role: 'button', tabindex: '0' }, el('span', { class: 'tj-plus' }, '+'), 'Eintrag');

  const deltaText = (d) => (Math.abs(d) < 0.05 ? '±0' : `${d < 0 ? '−' : '+'}${dez1(Math.abs(d))}`);

  function zeichnen() {
    const ab = wfWochenStart(ctx.date);
    const imZeitraum = eintraege.filter((x) => String(x.date) >= ab && String(x.date) <= ctx.date);
    const heute = eintraege.find((x) => String(x.date) === ctx.date);
    const stand = heute ?? letzter;
    if (!stand) {
      hero.setWert('–', 'kg');
      hero.setWerte([]);
      hero.setChart(wfLeerChart('Gewichtsverlauf'));
      hero.setChip(ziel.kg != null ? `Ziel ${dez1(ziel.kg)} kg` : 'Ziel setzen');
      hero.setFuss('noch kein Eintrag');
      liste.replaceChildren(el('li', { class: 'tj-was' }, 'Noch keine Einträge.'), plusZeile);
      return;
    }
    hero.setWert(dez1(stand.weight_kg), 'kg');
    hero.setChip(ziel.kg != null ? `Ziel ${dez1(ziel.kg)} kg` : 'Ziel setzen');
    const grenze = new Date(`${stand.date}T12:00:00`);
    grenze.setDate(grenze.getDate() - 7);
    const vor = eintraege.filter((x) => String(x.date) < String(stand.date)).reverse()
      .find((x) => new Date(`${x.date}T12:00:00`) <= grenze);
    const delta = vor ? Number(stand.weight_kg) - Number(vor.weight_kg) : null;
    const schnitt = imZeitraum.length
      ? imZeitraum.reduce((a, x) => a + Number(x.weight_kg), 0) / imZeitraum.length : null;
    hero.setWerte([
      ziel.kg != null ? [dez1(ziel.kg), 'Ziel'] : null,
      Number.isFinite(delta) ? [deltaText(delta), 'zur Vorwoche'] : null,
      schnitt != null ? [dez1(schnitt), 'Ø Woche'] : null,
    ].filter(Boolean));
    // Verlauf 1:1 aus der Statistik: Tagesraster mit Lücken, Ziel-Chip und Trend.
    const proTag = new Map();
    for (const x of imZeitraum) proTag.set(String(x.date), Number(x.weight_kg));
    hero.setChart(wfStatChart({
      tage: wfWochenRaster(ctx.date, proTag),
      ziel: ziel.kg,
      label: 'Gewichtsverlauf',
      zielLabel: ziel.kg != null ? `Ziel ${dez1(ziel.kg)} kg` : '',
      format: (wert) => `${wfZahl(wert, 1)} kg`,
      wertText: (bar) => `${wfZahl(bar.value, 1)} kg`,
    }));
    hero.setFuss(`${eintraege.length} ${eintraege.length === 1 ? 'Eintrag' : 'Einträge'} · letzter ${tagLang(letzter.date)}`);
    const zeigen = imZeitraum.slice().reverse().slice(0, 12);
    liste.replaceChildren(
      ...(zeigen.length ? zeigen.map((x) => zeile(x)) : [el('li', { class: 'tj-was' }, 'Kein Eintrag in diesem Zeitraum.')]),
      plusZeile);
  }

  const zeile = (x) => {
    const heu = String(x.date) === ctx.date;
    const weg = el('button', {
      type: 'button', class: 'l-weg', title: 'Eintrag löschen',
      'aria-label': `Gewichtseintrag vom ${tagKurz(x.date)} löschen`,
    }, '✕');
    weg.addEventListener('click', async (ev) => {
      ev.stopPropagation(); ev.preventDefault();
      try {
        await ctx.api('/progress/weight/' + encodeURIComponent(x.date), { method: 'DELETE' });
        await laden();
      } catch (err) { meldung.textContent = fehlerText(err); }
    });
    const li = el('li', heu ? { class: 'budget-editierbar', role: 'button', tabindex: '0', title: 'Antippen zum Ändern' } : {},
      el('span', { class: 'tj-zeit' }, tagKurz(x.date)),
      el('span', { class: 'tj-was' }, x.note || '—'),
      el('strong', { class: 'tj-kg' }, `${ctx.dez(x.weight_kg)} kg`),
      weg);
    if (heu) {
      li.addEventListener('click', () => zeileBearbeiten(x, li));
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zeileBearbeiten(x, li); } });
    }
    return li;
  };

  const eingabeZeile = ({ datum, kg = '', kommentar = '', ersetzen = null }) => {
    if (liste.querySelector('.tj-eingabe')) return;
    const kgFeld = el('input', { type: 'number', min: '20', max: '400', step: '0.1', inputmode: 'decimal', value: kg, placeholder: 'kg', 'aria-label': 'Gewicht in Kilogramm' });
    const notizFeld = el('input', { type: 'text', maxlength: '500', value: kommentar, placeholder: 'Kommentar (optional)', 'aria-label': 'Kommentar' });
    const zeileNeu = el('li', { class: 'tj-eingabe' },
      el('span', { class: 'tj-zeit' }, tagKurz(datum)), notizFeld, kgFeld);
    if (ersetzen) ersetzen.replaceWith(zeileNeu);
    else liste.insertBefore(zeileNeu, plusZeile);
    kgFeld.focus();
    kgFeld.select?.();
    let erledigt = false;
    const fertig = async () => {
      if (erledigt) return true;
      const roh = String(kgFeld.value).replace(',', '.').trim();
      const wert = Number(roh);
      if (!roh || !Number.isFinite(wert)) {
        erledigt = true; eintragen = null;
        if (ersetzen) zeileNeu.replaceWith(ersetzen); else zeileNeu.remove();
        return true;
      }
      erledigt = true;
      try {
        await ctx.api('/progress/weight', { method: 'POST', body: { date: datum, weight_kg: wert, note: notizFeld.value.trim() || null }, offline: true });
        await healthGewichtZuHealth(datum, wert).catch(() => {});
        eintragen = null;
        await laden();
        return true;
      } catch (x) { erledigt = false; eintragen = fertig; meldung.textContent = fehlerText(x); return false; }
    };
    eintragen = fertig;
    kgFeld.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); fertig(); }
      if (e.key === 'Escape') { erledigt = true; eintragen = null; if (ersetzen) zeileNeu.replaceWith(ersetzen); else zeileNeu.remove(); }
    });
    notizFeld.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); kgFeld.focus(); } });
    [kgFeld, notizFeld].forEach((f) => f.addEventListener('blur', () => setTimeout(() => {
      if (!zeileNeu.isConnected || erledigt) return;
      if (document.activeElement && zeileNeu.contains(document.activeElement)) return;
      fertig();
    }, 140)));
    return zeileNeu;
  };

  const zeileBearbeiten = (x, li) => {
    eingabeZeile({ datum: x.date, kg: String(x.weight_kg), kommentar: x.note ?? '', ersetzen: li });
  };

  plusZeile.addEventListener('click', () => {
    if (liste.querySelector('.tj-eingabe')) return;
    eingabeZeile({ datum: ctx.date });
  });
  plusZeile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); plusZeile.click(); } });

  function zielAendern() {
    const art = ziel.art === 'abnehmen' || ziel.art === 'langsam' ? 'abnehmen'
      : ziel.art === 'zunehmen' || ziel.art === 'muskelaufbau' ? 'zunehmen' : 'halten';
    wfZielFenster(ctx, {
      titel: 'Zielgewicht', schluessel: 'target_weight_kg', einheit: 'kg',
      min: 25, max: 400, schritt: 0.1, wert: ziel.kg,
      unter: 'Wunschgewicht und Richtung. Die Richtung entscheidet, ob ein Minus oder ein Plus als Erfolg zählt.',
      optionen: [
        { wert: 'abnehmen', label: 'Abnehmen' },
        { wert: 'halten', label: 'Halten' },
        { wert: 'zunehmen', label: 'Zunehmen' },
      ],
      optionAktuell: art,
      optionSchluessel: 'weight_direction',
      nachErfolg: async () => { await laden(); return true; },
    });
  }

  laden = () => Promise.all([
    ctx.api('/profile').then((p) => {
      const profil = p?.profile ?? p ?? {};
      const roh = Number(p?.goals?.target_weight_kg);
      ziel = {
        art: String(p?.goals?.weight_direction ?? profil.goal ?? ''),
        kg: Number.isFinite(roh) && roh > 20 ? roh : null,
      };
    }).catch(() => {}),
    ctx.api('/progress/weight?end=' + encodeURIComponent(ctx.date)),
  ]).then(([, w]) => {
    eintraege = (w?.entries ?? []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    letzter = eintraege[eintraege.length - 1] ?? null;
    zeichnen();
  }).catch(() => { meldung.textContent = 'Gewicht nicht verfügbar.'; });

  const speichern = async () => {
    if (eintragen) { const ok = await eintragen(); eintragen = null; if (ok === false) return; }
    dlg.close();
    if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Gewicht gespeichert.');
  };
  inhalt.append(hero.box, wfKlappe('Einträge', liste).box, meldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => { dlg.close(); if (layoutGeaendert) ctx.aktualisieren?.(); } }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: speichern }, 'Speichern'));
  laden();
  dlg.aktualisieren = () => laden();
  return dlg;
}

// Blutzucker: grüne Karte, Messungen des Tages und die Tagesauswertung.
// Wird im eigenen Fenster und im Tagesjournal-Reiter benutzt.
function bzBaustein(ctx, { tagebuch = false } = {}) {
  const meldung = el('p', { class: 'err', role: 'alert' });
  let ziel = null;
  let alle = [];
  let eintragen = null;
  let laden = () => {};

  const hero = wfHero({ chip: 'Ziel –', klick: () => zielAendern(), wert: '–', einheit: 'mg/dl', fuss: 'wird geladen …' });
  const liste = el('ul', { class: 'tj-bz-liste' });
  const plusZeile = el('li', { class: 'tj-neu', role: 'button', tabindex: '0' }, el('span', { class: 'tj-plus' }, '+'), 'Eintrag');

  const wertVon = (r) => Number(r.mg_dl ?? r.value);
  const anlass = (r) => r.note || (BZ_ANLAESSE.find(([k]) => k === r.occasion)?.[1] ?? 'Messung');

  function zeichnen() {
    const heute = alle.filter((r) => String(r.measured_at ?? '').slice(0, 10) === ctx.date);
    const heuteWerte = heute.map(wertVon).filter((v) => Number.isFinite(v) && v > 0);
    if (heuteWerte.length) {
      const schnitt = Math.round(heuteWerte.reduce((a, b) => a + b, 0) / heuteWerte.length);
      hero.setWert(`Ø ${schnitt}`, 'mg/dl');
      const letzte = heute.slice().sort((a, b) => String(b.measured_at).localeCompare(String(a.measured_at)))[0];
      hero.setFuss(tagebuch
        ? `${heuteWerte.length} ${heuteWerte.length === 1 ? 'Messung' : 'Messungen'} an diesem Tag`
        : `${heuteWerte.length} ${heuteWerte.length === 1 ? 'Messung' : 'Messungen'} · letzte ${tjZeit(letzte.measured_at)}`);
    } else {
      hero.setWert('–', 'mg/dl');
      hero.setFuss('keine Messung an diesem Tag');
    }
    hero.setChip(ziel != null ? `Ziel ${ziel} mg/dl` : 'Ziel setzen');

    // Tagesdurchschnitte im Zeitraum für den Verlauf.
    const proTag = new Map();
    for (const r of alle) {
      const tag = String(r.measured_at ?? '').slice(0, 10);
      const wert = wertVon(r);
      if (!tag || !Number.isFinite(wert) || wert <= 0) continue;
      if (!proTag.has(tag)) proTag.set(tag, []);
      proTag.get(tag).push(wert);
    }
    const tage = [...proTag.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([tag, werte]) => ({ tag, wert: Math.round(werte.reduce((a, b) => a + b, 0) / werte.length) }));
    const schnittAlle = tage.length ? Math.round(tage.reduce((a, x) => a + x.wert, 0) / tage.length) : null;
    const letzter = alle.slice().sort((a, b) => String(b.measured_at).localeCompare(String(a.measured_at)))[0];
    const heuteWerte2 = heute.map(wertVon).filter((v) => Number.isFinite(v) && v > 0);
    const heuteLetzte = heute.slice().sort((a, b) => String(a.measured_at).localeCompare(String(b.measured_at))).at(-1);
    const nuechtern = heute
      .filter((r) => String(r.occasion ?? '') === 'nuechtern')
      .sort((a, b) => String(a.measured_at).localeCompare(String(b.measured_at))).at(-1);
    if (tagebuch) {
      hero.setWerte([
        [nuechtern ? String(Math.round(wertVon(nuechtern))) : '—', 'nüchtern'],
        [heuteWerte2.length ? String(Math.max(...heuteWerte2)) : '—', 'höchster'],
        [heuteLetzte ? String(Math.round(wertVon(heuteLetzte))) : '—', 'letzter'],
      ]);
    } else {
      hero.setWerte([
        ziel != null ? [String(ziel), 'Ziel'] : null,
        schnittAlle != null ? [String(schnittAlle), 'Ø Woche'] : null,
        letzter ? [String(Math.round(wertVon(letzter))), 'letzter'] : null,
      ].filter(Boolean));
    }
    // Verlauf 1:1 aus der Statistik, ein Tagesmittel je Tag.
    const bzProTag = new Map(tage.map((x) => [String(x.tag), Number(x.wert)]));
    hero.setChart(wfStatChart({
      tage: wfWochenRaster(ctx.date, bzProTag),
      ziel: ziel || 0,
      label: 'Blutzuckerverlauf',
      zielLabel: ziel != null ? `Ziel ${ziel} mg/dl` : '',
      format: (wert) => `${wfZahl(wert)} mg/dl`,
      wertText: (bar) => `${wfZahl(bar.value)} mg/dl`,
    }));

    const sortiert = heute.slice().sort((a, b) => String(b.measured_at).localeCompare(String(a.measured_at)));
    liste.replaceChildren(
      ...(sortiert.length ? sortiert.map((r) => zeile(r)) : [el('li', { class: 'tj-was' }, 'Noch keine Messung an diesem Tag.')]),
      plusZeile);
  }

  const zeile = (r) => {
    const wert = Math.round(wertVon(r));
    const weg = el('button', {
      type: 'button', class: 'l-weg', title: 'Messung löschen',
      'aria-label': `Messung ${wert} mg/dl vom ${tagKurz(r.measured_at)} löschen`,
    }, '✕');
    weg.addEventListener('click', async (ev) => {
      ev.stopPropagation(); ev.preventDefault();
      try { await ctx.api('/glucose/' + encodeURIComponent(r.id), { method: 'DELETE' }); await laden(); }
      catch (x) { meldung.textContent = fehlerText(x); }
    });
    const li = el('li', { class: 'budget-editierbar', role: 'button', tabindex: '0', title: 'Antippen zum Ändern' },
      el('span', { class: 'tj-zeit' }, tjZeit(r.measured_at)),
      el('span', { class: 'tj-was' }, anlass(r)),
      el('span', { class: 'budget-zahl' }, String(wert)),
      el('strong', { class: 'tj-kg' }, 'mg/dl'),
      weg);
    li.addEventListener('click', () => zeileBearbeiten(r, li));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zeileBearbeiten(r, li); } });
    return li;
  };

  const zeileBearbeiten = (r, li) => {
    if (liste.querySelector('.tj-eingabe')) return;
    const wertFeld = el('input', { type: 'number', inputmode: 'numeric', value: String(Math.round(wertVon(r))), 'aria-label': 'Blutzuckerwert' });
    const notizFeld = el('input', { type: 'text', maxlength: '300', value: r.note ?? '', placeholder: 'Kommentar (optional)', 'aria-label': 'Kommentar' });
    const eingabe = el('li', { class: 'tj-eingabe' }, el('span', { class: 'tj-zeit' }, tjZeit(r.measured_at)), notizFeld, wertFeld);
    li.replaceWith(eingabe);
    wertFeld.focus();
    wertFeld.select?.();
    let erledigt = false;
    const fertig = async () => {
      if (erledigt) return true;
      const wert = Number(wertFeld.value);
      if (!wertFeld.value.trim() || !Number.isFinite(wert) || wert <= 0) {
        erledigt = true; eintragen = null; eingabe.replaceWith(li); return true;
      }
      erledigt = true;
      try {
        await ctx.api('/glucose/' + encodeURIComponent(r.id), { method: 'PUT', body: { value: Math.round(wert), note: notizFeld.value.trim() || null } });
        eintragen = null;
        await laden();
        return true;
      } catch (x) { erledigt = false; eintragen = fertig; meldung.textContent = fehlerText(x); return false; }
    };
    eintragen = fertig;
    wertFeld.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); fertig(); }
      if (e.key === 'Escape') { erledigt = true; eintragen = null; eingabe.replaceWith(li); }
    });
    notizFeld.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); wertFeld.focus(); } });
    [wertFeld, notizFeld].forEach((f) => f.addEventListener('blur', () => setTimeout(() => {
      if (!eingabe.isConnected || erledigt) return;
      if (document.activeElement && eingabe.contains(document.activeElement)) return;
      fertig();
    }, 140)));
  };

  const neuEintragen = () => {
    if (liste.querySelector('.tj-eingabe')) return;
    const zeit = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const wertFeld = el('input', { type: 'number', inputmode: 'numeric', placeholder: 'mg/dl', 'aria-label': 'Blutzuckerwert' });
    const notizFeld = el('input', { type: 'text', placeholder: 'Kommentar (optional)', 'aria-label': 'Kommentar' });
    const zeileNeu = el('li', { class: 'tj-eingabe' }, el('span', { class: 'tj-zeit' }, zeit), notizFeld, wertFeld);
    liste.insertBefore(zeileNeu, plusZeile);
    wertFeld.focus();
    meldung.textContent = '';
    let erledigt = false;
    const fertig = async () => {
      if (erledigt) return true;
      const wert = Number(wertFeld.value);
      if (!wertFeld.value.trim() || !Number.isFinite(wert)) {
        erledigt = true; eintragen = null; zeileNeu.remove(); return true;
      }
      erledigt = true;
      try {
        await ctx.api('/glucose', { method: 'POST', body: {
          value: wert, unit: 'mg/dl', occasion: 'sonst',
          note: notizFeld.value.trim() || null, measured_at: `${ctx.date}T${zeit}`,
        } });
        eintragen = null;
        zeileNeu.remove();
        await laden();
        return true;
      } catch (x) { erledigt = false; eintragen = fertig; meldung.textContent = fehlerText(x); return false; }
    };
    eintragen = fertig;
    wertFeld.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { erledigt = true; eintragen = null; zeileNeu.remove(); }
      if (e.key === 'Enter') { e.preventDefault(); fertig(); }
    });
    notizFeld.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); wertFeld.focus(); } });
    [wertFeld, notizFeld].forEach((f) => f.addEventListener('blur', () => setTimeout(() => {
      if (!zeileNeu.isConnected || erledigt) return;
      if (document.activeElement && zeileNeu.contains(document.activeElement)) return;
      fertig();
    }, 140)));
  };
  plusZeile.addEventListener('click', neuEintragen);
  plusZeile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); neuEintragen(); } });

  function zielAendern() {
    wfZielFenster(ctx, {
      titel: 'Blutzucker-Ziel', schluessel: 'target_glucose', einheit: 'mg/dl',
      min: 50, max: 300, schritt: 1, wert: ziel,
      unter: 'Der Zielwert gilt für alle Zeiträume und steht als Chip oben in der Karte.',
      nachErfolg: async () => { await laden(); return true; },
    });
  }

  laden = async () => {
    const von = wfWochenStart(ctx.date);
    const [g, p] = await Promise.all([
      ctx.api(`/glucose?from=${encodeURIComponent(von)}&to=${encodeURIComponent(ctx.date)}`).catch(() => null),
      ctx.api('/profile').catch(() => null),
    ]);
    if (!g) { meldung.textContent = 'Blutzucker nicht verfügbar.'; return; }
    alle = (g.woche ?? []).filter((r) => String(r.measured_at ?? '').slice(0, 10) <= ctx.date);
    const roh = Number(p?.goals?.target_glucose);
    ziel = Number.isFinite(roh) && roh >= 50 ? roh : (Number(g?.settings?.fasting_max) || null);
    zeichnen();
  };

  const speichern = async () => {
    if (eintragen) {
      const ok = await eintragen();
      eintragen = null;
      if (ok === false) return false;
    }
    return true;
  };

  const knoten = [hero.box, wfKlappe('Messungen am Tag', liste).box, meldung];
  return { knoten, laden: () => laden(), speichern };
}

function blutzuckerDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'blutzucker');
  const bz = bzBaustein(ctx);
  inhalt.append(...bz.knoten);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: async () => {
      if (!(await bz.speichern())) return;
      dlg.close();
      if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Gespeichert.');
    } }, 'Speichern'));
  bz.laden();
  dlg.aktualisieren = () => bz.laden();
  return dlg;
}

// Tagesjournal: Notiz und Blutzucker als echte Reiter, mit dem Schalter fürs Widget.
function tagebuchDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'tagebuch');
  const notizFeld = el('textarea', { class: 'p-textfeld', rows: '6', maxlength: '2000', placeholder: 'Was war heute besonders?' });
  const notizMeldung = el('p', { class: 'meta', role: 'status' });

  const laden = () => ctx.api('/notizen?date=' + encodeURIComponent(ctx.date))
    .then((n) => { notizFeld.value = n?.text ?? ''; })
    .catch(() => { notizMeldung.textContent = 'Notiz nicht verfügbar.'; });
  laden();
  dlg.aktualisieren = laden;

  const speichern = async () => {
    notizMeldung.textContent = '';
    try {
      await ctx.api('/notizen', { method: 'PUT', body: { date: ctx.date, text: notizFeld.value } });
    } catch (x) { notizMeldung.textContent = fehlerText(x); return; }
    dlg.close();
    if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Gespeichert.');
  };

  inhalt.append(
    el('p', { class: 'label' }, 'Notiz'),
    notizFeld,
    el('p', { class: 'meta' }, 'Markdown geht: **fett**, *kursiv*, - Liste, # Überschrift'),
    notizMeldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: speichern }, 'Speichern'));
  return dlg;
}
function aktivitaetDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'aktivitaet');
  const meldung = el('p', { class: 'err', role: 'alert' });
  let ziel = 10000;
  let alle = [];
  let eintragen = null;
  let tagesSchritte = null;

  let laden = () => {};
  const hero = wfHero({ chip: 'Ziel –', klick: () => zielAendern(), wert: '–', einheit: 'Schritte', fuss: 'wird geladen …' });
  const wertliste = el('ul', { class: 'wertliste' });
  const liste = el('ul', { class: 'tj-bz-liste budget-schritte' });
  const plusZeile = el('li', { class: 'tj-neu', role: 'button', tabindex: '0' }, el('span', { class: 'tj-plus' }, '+'), 'Eintrag');

  const imZeitraum = () => {
    const ab = wfWochenStart(ctx.date);
    return alle.filter((r) => String(r.date) >= ab && String(r.date) <= ctx.date)
      .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  };

  function zeichnen() {
    const tage = imZeitraum();
    const heute = tage.find((r) => String(r.date) === ctx.date);
    // Nur echte Werte zählen: Eintrag am Tag oder Gerätewert von Health Connect.
    // Ohne beides bleibt es beim Strich, statt 0 Schritte zu erfinden.
    const schritte = Number.isFinite(Number(heute?.steps)) ? Number(heute.steps) : tagesSchritte;
    const quelle = heute?.note || 'vom Health Connect';
    hero.setChip(ziel ? `Ziel ${wfZahl(ziel)}` : 'Ziel setzen');
    if (Number.isFinite(schritte)) {
      hero.setWert(wfZahl(schritte), 'Schritte');
      hero.setWerte([
        [wfZahl(ziel), 'Ziel'],
        [ziel ? `${Math.round(schritte / ziel * 100)} %` : '—', 'erreicht'],
        [ziel ? wfZahl(Math.max(0, ziel - schritte)) : '—', 'fehlen'],
      ]);
      hero.setFuss(`${quelle} · ${tagKurz(ctx.date)}`);
    } else {
      hero.setWert('–', 'Schritte');
      hero.setWerte([[wfZahl(ziel), 'Ziel'], ['—', 'erreicht'], ['—', 'fehlen']]);
      hero.setFuss('kein Eintrag an diesem Tag');
    }

    const zeigeTage = tage.slice();
    if (!heute && Number.isFinite(schritte)) zeigeTage.push({ date: ctx.date, steps: schritte, note: quelle });
    // Verlauf 1:1 aus der Statistik: mehr ist besser, Balken ab Ziel grün.
    const schritteProTag = new Map(zeigeTage
      .filter((r) => Number.isFinite(Number(r.steps)))
      .map((r) => [String(r.date), Number(r.steps)]));
    hero.setChart(wfStatChart({
      tage: wfWochenRaster(ctx.date, schritteProTag),
      ziel,
      zielGut: true,
      label: 'Schritte',
      zielLabel: `Ziel ${wfZahl(ziel)}`,
      format: (wert) => `${wfZahl(wert)} Schritte`,
      wertText: (bar) => `${wfZahl(bar.value)} Schritte`,
    }));

    const mitWert = zeigeTage.filter((r) => Number.isFinite(Number(r.steps)));
    const schnitt = mitWert.length ? Math.round(mitWert.reduce((a, r) => a + Number(r.steps), 0) / mitWert.length) : null;
    const bester = mitWert.reduce((a, r) => (!a || Number(r.steps) > Number(a.steps) ? r : a), null);
    const schwach = mitWert.reduce((a, r) => (!a || Number(r.steps) < Number(a.steps) ? r : a), null);
    wertliste.replaceChildren(
      el('li', {}, el('span', {}, 'Ø am Tag'), el('b', {}, schnitt == null ? '—' : wfZahl(schnitt))),
      el('li', {}, el('span', {}, 'bester Tag'), bester
        ? el('b', {}, wfZahl(bester.steps), el('i', { class: 'wert-datum' }, ` · ${tagKurz(bester.date)}`))
        : el('b', {}, '—')),
      el('li', {}, el('span', {}, 'schwächster Tag'), schwach
        ? el('b', {}, wfZahl(schwach.steps), el('i', { class: 'wert-datum' }, ` · ${tagKurz(schwach.date)}`))
        : el('b', {}, '—')));

    const zeigen = zeigeTage.slice().reverse().slice(0, 7);
    liste.replaceChildren(
      ...(zeigen.length ? zeigen.map((r) => zeile(r)) : [el('li', { class: 'tj-was' }, 'Noch keine Schritte.')]),
      plusZeile);
  }

  const zeile = (r) => {
    const heu = String(r.date) === ctx.date;
    const li = el('li', heu ? { class: 'budget-editierbar', role: 'button', tabindex: '0', title: 'Antippen zum Ändern' } : {},
      el('span', { class: 'tj-zeit' }, tagKurz(r.date)),
      el('span', { class: 'tj-was' }, r.note || '—'),
      el('span', { class: 'budget-zahl' }, wfZahl(r.steps)),
      el('strong', { class: 'tj-kg' }, 'Schritte'));
    if (heu) {
      li.addEventListener('click', () => zeileBearbeiten(r, li));
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zeileBearbeiten(r, li); } });
    }
    return li;
  };

  const eingabeZeile = ({ datum, schritte = '', kommentar = '', ersetzen = null }) => {
    if (liste.querySelector('.tj-eingabe')) return;
    const zahlFeld = el('input', { type: 'number', inputmode: 'numeric', value: schritte, placeholder: 'Schritte', 'aria-label': 'Schritte' });
    const notizFeld = el('input', { type: 'text', maxlength: '200', value: kommentar, placeholder: 'Kommentar (optional)', 'aria-label': 'Kommentar' });
    const zeileNeu = el('li', { class: 'tj-eingabe' }, el('span', { class: 'tj-zeit' }, tagKurz(datum)), notizFeld, zahlFeld);
    if (ersetzen) ersetzen.replaceWith(zeileNeu);
    else liste.insertBefore(zeileNeu, plusZeile);
    zahlFeld.focus();
    zahlFeld.select?.();
    let erledigt = false;
    const fertig = async () => {
      if (erledigt) return true;
      const wert = Number(zahlFeld.value);
      if (!zahlFeld.value.trim() || !Number.isFinite(wert) || wert < 0) {
        erledigt = true; eintragen = null;
        if (ersetzen) zeileNeu.replaceWith(ersetzen); else zeileNeu.remove();
        return true;
      }
      erledigt = true;
      try {
        await ctx.api('/schritte', { method: 'POST', body: { date: datum, steps: Math.round(wert), note: notizFeld.value.trim() || null }, offline: true });
        eintragen = null;
        await laden();
        return true;
      } catch (x) { erledigt = false; eintragen = fertig; meldung.textContent = fehlerText(x); return false; }
    };
    eintragen = fertig;
    zahlFeld.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); fertig(); }
      if (e.key === 'Escape') { erledigt = true; eintragen = null; if (ersetzen) zeileNeu.replaceWith(ersetzen); else zeileNeu.remove(); }
    });
    notizFeld.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); zahlFeld.focus(); } });
    [zahlFeld, notizFeld].forEach((f) => f.addEventListener('blur', () => setTimeout(() => {
      if (!zeileNeu.isConnected || erledigt) return;
      if (document.activeElement && zeileNeu.contains(document.activeElement)) return;
      fertig();
    }, 140)));
  };

  const zeileBearbeiten = (r, li) => {
    eingabeZeile({ datum: r.date, schritte: String(r.steps), kommentar: r.note ?? '', ersetzen: li });
  };

  plusZeile.addEventListener('click', () => {
    if (liste.querySelector('.tj-eingabe')) return;
    eingabeZeile({ datum: ctx.date });
  });
  plusZeile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); plusZeile.click(); } });

  function zielAendern() {
    wfZielFenster(ctx, {
      titel: 'Schrittziel', schluessel: 'target_steps', einheit: 'Schritte',
      min: 1000, max: 100000, schritt: 500, wert: ziel,
      unter: 'Das Tagesziel gilt für alle Zeiträume und wird in der Karte als Chip angezeigt.',
      nachErfolg: async () => { await laden(); return true; },
    });
  }

  laden = async () => {
    const von = tjVorTagen(ctx.date, 89);
    const [s, p, tages] = await Promise.all([
      ctx.api(`/schritte?von=${encodeURIComponent(von)}&bis=${encodeURIComponent(ctx.date)}`).catch(() => []),
      ctx.api('/profile').catch(() => null),
      schritteFuerTag(ctx).catch(() => null),
    ]);
    alle = Array.isArray(s) ? s : [];
    tagesSchritte = Number.isFinite(tages) ? tages : null;
    const roh = Number(p?.goals?.target_steps);
    ziel = Number.isFinite(roh) && roh >= 1000 ? Math.round(roh) : 10000;
    zeichnen();
  };

  const speichern = async () => {
    if (eintragen) { const ok = await eintragen(); eintragen = null; if (ok === false) return; }
    dlg.close();
    if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Schritte gespeichert.');
  };
  inhalt.append(
    hero.box,
    wfKlappe('Diese Woche', liste).box,
    el('p', { class: 'label' }, 'Auswertung · Woche'), wertliste,
    meldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: speichern }, 'Speichern'));
  laden();
  return dlg;
}

function budgetDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'budget');
  const meldung = el('p', { class: 'err', role: 'alert' });
  let profil = null;
  let rechnung = {};
  let tage = [];
  let ziel = 0;
  let bonus = 0;

  let laden = () => {};
  const hero = wfHero({ chip: '–', klick: () => zielAendern(), wert: '–', einheit: 'kcal', fuss: 'wird geladen …' });
  const tagesWerte = el('ul', { class: 'wertliste' });
  const liste = el('ul', { class: 'tj-bz-liste budget-schritte' });

  // Fest die Kalenderwoche, ohne Zeitraum-Wahl.
  const fenster = () => 'week';

  function zeichnen() {
    const heute = tage.find((t) => String(t.date) === ctx.date) ?? tage[tage.length - 1] ?? null;
    const grund = Math.round(Number(rechnung.grundumsatz) || 0);
    const alltag = Math.max(0, Math.round(Number(rechnung.gesamtumsatz) || 0) - grund);
    const defizit = Math.round(Number(rechnung.defizit) || 0);
    hero.setWert(wfZahl(ziel), 'kcal');
    hero.setChip(ziel ? `Ziel ${wfKcal(ziel)}` : 'Ziel setzen');
    hero.setWerte([
      [wfZahl(grund), 'Grundumsatz'],
      [`+${wfZahl(alltag + bonus)}`, 'Bewegung'],
      [`−${wfZahl(defizit)}`, 'Ziel'],
    ]);
    // Kalorienverlauf 1:1 aus der Statistik: Balken über dem Ziel, Trend, Ziel-Chip.
    const kalorienProTag = new Map(tage.filter((t) => t.has_data).map((t) => [String(t.date), Number(t.kcal) || 0]));
    hero.setChart(wfStatChart({
      tage: wfWochenRaster(ctx.date, kalorienProTag).map((d) => {
        const quelle = tage.find((t) => String(t.date) === d.date);
        return {
          date: d.date,
          // Tage ohne Mahlzeit bleiben Luecke, nicht 0.
          value: d.has_data ? Number(d.value) || 0 : null,
          has_data: Boolean(d.has_data),
          protein: quelle?.protein, carbs: quelle?.carbs, fat: quelle?.fat,
        };
      }),
      ziel: ziel || 0,
      label: 'Kalorienverlauf',
      zielLabel: ziel ? `Ziel ${wfKcal(ziel)}` : '',
      format: (wert) => wfKcal(wert),
      wertText: (bar) => wfKcal(bar.value),
      mitMakros: true,
    }));
    hero.setFuss(heute?.has_data
      ? `${wfZahl(heute.kcal ?? 0)} von ${wfKcal(ziel)} gegessen`
      : `- von ${wfKcal(ziel)} kcal · keine Mahlzeit erfasst`);

    const mitDaten = tage.filter((t) => t.has_data);
    const schnitt = (key) => (mitDaten.length
      ? Math.round(mitDaten.reduce((a, t) => a + Number(t[key] || 0), 0) / mitDaten.length) : 0);
    tagesWerte.replaceChildren(
      el('li', {}, el('span', {}, 'Kalorien'), el('b', {}, `${wfZahl(schnitt('kcal'))} kcal`)),
      el('li', {}, el('span', {}, 'Eiweiß'), el('b', {}, `${wfZahl(schnitt('protein'))} g`)),
      el('li', {}, el('span', {}, 'Kohlenhydrate'), el('b', {}, `${wfZahl(schnitt('carbs'))} g`)),
      el('li', {}, el('span', {}, 'Fett'), el('b', {}, `${wfZahl(schnitt('fat'))} g`)));

    const letzte = tage.filter((t) => t.has_data).slice(-7).reverse();
    liste.replaceChildren(...(letzte.length ? letzte.map((t) => {
      const diff = ziel ? Number(t.kcal) - Number(t.target_kcal || ziel) : null;
      return el('li', {},
        el('span', { class: 'tj-zeit' }, tagKurz(t.date)),
        el('span', { class: 'tj-was budget-kcal' }, wfKcal(t.kcal)),
        el('span', { class: 'budget-kcal budget-ziel' }, wfKcal(t.target_kcal || ziel)),
        el('span', { class: `budget-diff ${diff == null ? '' : diff > 0 ? 'schlecht' : 'gut'}`.trim() },
          diff == null ? '—' : `${diff > 0 ? '+' : '−'} ${wfZahl(Math.abs(diff))}`));
    }) : [el('li', { class: 'tj-was' }, 'Noch keine Tageswerte.')]));
  }

  function zielAendern() {
    wfZielFenster(ctx, {
      titel: 'Tagesbudget', schluessel: 'target_kcal', einheit: 'kcal',
      min: 1200, max: 4000, schritt: 10, wert: ziel || null,
      unter: 'Das Budget rechnet die App aus Profil und Gewicht. Frei speichern lässt sich der persönliche Wert 1.800 kcal.',
      nachErfolg: async (wert) => { await laden(); return Number(ziel) === Number(wert); },
      nichtSpeicherbar: 'Das Tagesbudget ergibt sich aus Profil und Gewicht — der Server übernimmt nur 1.800 kcal als persönlichen Wert.',
    });
  }

  laden = async () => {
    const [s, p, d] = await Promise.all([
      ctx.api(`/stats?period=${fenster()}&end=${encodeURIComponent(ctx.date)}`).catch(() => null),
      ctx.api('/profile').catch(() => null),
      ctx.api('/diary?date=' + encodeURIComponent(ctx.date)).catch(() => null),
    ]);
    profil = p?.profile ?? null;
    rechnung = p?.targets?.rechnung ?? {};
    const montag = wfWochenStart(ctx.date);
    tage = (Array.isArray(s?.days) ? s.days : []).filter((t) => String(t.date) >= montag);
    ziel = Math.round(Number(s?.targets?.kcal ?? p?.targets?.kcal ?? 0));
    bonus = Math.max(0, Math.round(Number(d?.bewegung?.bonus) || 0));
    zeichnen();
  };

  inhalt.append(
    hero.box,
    wfKlappe('Diese Woche', liste).box,
    el('p', { class: 'label' }, 'Ø pro Tag · Woche'), tagesWerte,
    meldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: () => {
      dlg.close();
      if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Gespeichert.');
    } }, 'Speichern'));
  laden();
  return dlg;
}
function spritzeDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'glp1');
  const meldung = el('p', { class: 'err', role: 'alert' });
  const hero = wfHero({ chip: '–', wert: '–', einheit: 'mg', fuss: 'wird geladen …' });
  const wertliste = el('ul', { class: 'wertliste' });
  const liste = el('ul', { class: 'tj-bz-liste spritze-liste' });
  const praeparat = el('select', { 'aria-label': 'Präparat' });
  const rhythmus = el('select', { 'aria-label': 'Rhythmus' });
  let daten = null;
  let offen = null;

  const eintragName = (key) => ((daten?.praeparate ?? []).find((p) => p.key === key)?.name ?? '').replace(' (GLP-1)', '');
  const eintragEinheit = (key) => (daten?.praeparate ?? []).find((p) => p.key === key)?.einheit ?? 'IE';
  const letzteDosis = () => {
    const d = Number(daten?.einstellung?.dose) || Number(daten?.liste?.[0]?.dose) || 0;
    return d > 0 ? String(d).replace('.', ',') : '';
  };
  const taktName = (key) => (daten?.rhythmen ?? []).find((r) => r.key === key)?.name ?? '';
  const taktTage = (key) => Number((daten?.rhythmen ?? []).find((r) => r.key === key)?.tage) || 0;

  const speichernEintrag = async (date, time, product, dose, unit, bestehende) => {
    const wert = Number(String(dose).replace(',', '.'));
    if (!Number.isFinite(wert) || wert <= 0) return false;
    const body = { date, time, product, dose: wert, unit, manual: bestehende ? Boolean(bestehende.manual) : rhythmus.value === 'manuell' };
    if (bestehende?.id) await ctx.api(`/injektionen/${bestehende.id}`, { method: 'PUT', body });
    else await ctx.api('/injektionen', { method: 'POST', body });
    await laden();
    return true;
  };

  const zeileOeffnen = (bestehend) => {
    if (liste.querySelector('.tj-eingabe')) return;
    const produkt = bestehend?.product ?? praeparat.value;
    const einheit = bestehend?.unit ?? eintragEinheit(produkt);
    const datum = bestehend?.date ?? ctx.date;
    const zeit = bestehend?.time ?? new Date().toTimeString().slice(0, 5);
    const wertFeld = el('input', { type: 'text', inputmode: 'decimal', value: bestehend ? String(bestehend.dose).replace('.', ',') : letzteDosis(), 'aria-label': 'Dosis' });
    const eingabe = el('li', { class: 'tj-eingabe spritze-eingabe' },
      el('span', { class: 'tj-zeit spritze-zeit' }, `${tagKurz(datum)} ${zeit}`),
      el('span', { class: 'tj-was' }, eintragName(produkt)),
      el('span', { class: 'spritze-dosis-feld' }, wertFeld, el('span', {}, einheit)));
    if (bestehend) {
      const zeile = liste.querySelector(`[data-eintrag="${bestehend.id}"]`);
      if (zeile) zeile.replaceWith(eingabe); else liste.insertBefore(eingabe, plusZeile);
    } else {
      liste.insertBefore(eingabe, plusZeile);
    }
    wertFeld.focus();
    wertFeld.select?.();
    let erledigt = false;
    const fertig = async () => {
      if (erledigt) return true;
      const wert = Number(String(wertFeld.value).replace(',', '.'));
      if (!Number.isFinite(wert) || wert <= 0) { erledigt = true; offen = null; eingabe.remove(); return true; }
      erledigt = true;
      try {
        await speichernEintrag(datum, zeit, produkt, wert, einheit, bestehend || null);
        offen = null;
        return true;
      } catch (x) { erledigt = false; offen = fertig; meldung.textContent = fehlerText(x); return false; }
    };
    offen = fertig;
    wertFeld.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); fertig(); }
      if (e.key === 'Escape') { erledigt = true; offen = null; eingabe.remove(); zeichnen(); }
    });
    wertFeld.addEventListener('blur', () => setTimeout(() => {
      if (!eingabe.isConnected || erledigt) return;
      if (document.activeElement && eingabe.contains(document.activeElement)) return;
      fertig();
    }, 140));
  };

  const plusText = el('span', {}, 'Eintrag');
  const plusZeile = el('li', { class: 'tj-neu spritze-neu', role: 'button', tabindex: '0' },
    el('span', { class: 'tj-plus' }, '+'), plusText);
  plusZeile.addEventListener('click', () => zeileOeffnen(null));
  plusZeile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zeileOeffnen(null); } });

  const loeschenKnopf = (r) => {
    const weg = el('button', {
      type: 'button', class: 'l-weg', title: 'Dosis löschen',
      'aria-label': `Dosis ${String(r.dose).replace('.', ',')} ${r.unit} vom ${tagKurz(r.date)} löschen`,
    }, '✕');
    weg.addEventListener('click', async (e) => {
      e.stopPropagation(); e.preventDefault();
      try {
        await ctx.api('/injektionen/' + encodeURIComponent(r.id), { method: 'DELETE' });
        await laden();
      } catch (x) { meldung.textContent = fehlerText(x); }
    });
    return weg;
  };

  function zeichnen() {
    const eintraege = daten?.liste ?? [];
    const einst = daten?.einstellung ?? {};
    const letzte = eintraege.find((r) => !r.manual) ?? eintraege[0] ?? null;
    const achtWochen = eintraege.filter((r) => String(r.date) >= tjVorTagen(ctx.date, 55))
      .slice().sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));

    if (!letzte) {
      hero.setWert('–', einst.unit || 'mg');
      hero.setChip('–');
      hero.setWerte([[eintragName(einst.product), 'Präparat'], [taktName(einst.rhythmus), 'Rhythmus'], ['—', 'nächste']]);
      hero.setFuss('noch keine Dosis');
      hero.setChart(wfLeerChart('Dosisverlauf'));
    } else {
      hero.setWert(String(letzte.dose).replace('.', ','), letzte.unit);
      hero.setChip(`${String(letzte.dose).replace('.', ',')} ${letzte.unit}`);
      const tage = taktTage(einst.rhythmus);
      const naechste = tage ? (() => {
        const d = new Date(`${letzte.date}T12:00:00`);
        d.setDate(d.getDate() + tage);
        return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
      })() : '—';
      hero.setWerte([
        [eintragName(letzte.product), 'Präparat'],
        [taktName(einst.rhythmus), 'Rhythmus'],
        [naechste, 'nächste'],
      ]);
      hero.setFuss(`zuletzt am ${tagKurz(letzte.date)} · ${String(letzte.dose).replace('.', ',')} ${letzte.unit}`);
      // Verlauf 1:1 aus der Statistik: acht Wochen als Tagesraster, je Dosis ein Balken.
      const dosisText = (wert) => `${String(wert).replace('.', ',')} ${letzte.unit}`;
      const dosisProTag = new Map(achtWochen.map((r) => [String(r.date), Number(r.dose)]));
      hero.setChart(wfStatChart({
        tage: wfRaster(ctx.date, 56, dosisProTag),
        label: 'Dosisverlauf',
        format: dosisText,
        wertText: (bar) => dosisText(bar.value),
      }));
    }

    // Auswertung der letzten acht Wochen.
    const abstaende = [];
    for (let i = 1; i < achtWochen.length; i++) {
      const a = new Date(`${achtWochen[i - 1].date}T12:00:00`);
      const b = new Date(`${achtWochen[i].date}T12:00:00`);
      abstaende.push(Math.round((b - a) / 86400000));
    }
    const mittel = abstaende.length ? abstaende.reduce((a, b) => a + b, 0) / abstaende.length : null;
    const takt = taktTage(daten?.einstellung?.rhythmus);
    const puenktlich = takt ? abstaende.filter((d) => Math.abs(d - takt) <= 1).length : null;
    const aktuelle = letzte ? `${String(letzte.dose).replace('.', ',')} ${letzte.unit}` : '—';
    wertliste.replaceChildren(
      el('li', {}, el('span', {}, 'Ø Abstand'), el('b', {}, mittel == null ? '—' : `${ctx.dez(Math.round(mittel * 10) / 10)} Tage`)),
      el('li', {}, el('span', {}, 'Dosen insgesamt'), el('b', {}, String(achtWochen.length))),
      el('li', {}, el('span', {}, 'pünktlich'), el('b', {}, puenktlich == null ? '—' : `${puenktlich} von ${achtWochen.length}`)),
      el('li', {}, el('span', {}, 'aktuelle Dosis'), el('b', {}, aktuelle)));

    const heuteAlle = eintraege.filter((r) => String(r.date) === ctx.date);
    const aeltere = eintraege.filter((r) => String(r.date) !== ctx.date).slice(0, 7);
    liste.replaceChildren(...[...heuteAlle, ...aeltere].map((r) => {
      const heute = String(r.date) === ctx.date;
      const li = el('li', heute
        ? { class: 'budget-editierbar', 'data-eintrag': String(r.id), role: 'button', tabindex: '0', title: 'Antippen zum Ändern' }
        : { 'data-eintrag': String(r.id) },
        el('span', { class: 'tj-zeit spritze-zeit' }, tagKurz(r.date)),
        el('span', { class: 'tj-was' }, `${String(r.dose).replace('.', ',')} ${r.unit}`),
        el('strong', { class: 'tj-kg' }, 'Dosis'),
        loeschenKnopf(r));
      if (heute) {
        li.addEventListener('click', () => zeileOeffnen(r));
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zeileOeffnen(r); } });
      }
      return li;
    }), plusZeile);
  }

  const laden = async () => {
    daten = await ctx.api('/injektionen');
    if (!praeparat.options.length) for (const p of daten.praeparate ?? []) praeparat.append(el('option', { value: p.key }, p.name));
    if (!rhythmus.options.length) for (const r of daten.rhythmen ?? []) rhythmus.append(el('option', { value: r.key }, r.name));
    const einst = daten?.einstellung ?? {};
    praeparat.value = einst.product ?? daten?.liste?.[0]?.product ?? 'semaglutid';
    rhythmus.value = einst.rhythmus ?? 'woechentlich';
    zeichnen();
  };

  const einstellungSpeichern = async () => {
    try {
      await ctx.api('/injektionen', { method: 'PUT', body: { product: praeparat.value, rhythmus: rhythmus.value } });
      await laden();
      if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren();
    } catch (x) { meldung.textContent = fehlerText(x); }
  };
  praeparat.addEventListener('change', einstellungSpeichern);
  rhythmus.addEventListener('change', einstellungSpeichern);

  const speichern = async () => {
    meldung.textContent = '';
    try {
      if (offen) { const ok = await offen(); offen = null; if (ok === false) return; }
      await ctx.api('/injektionen', { method: 'PUT', body: { product: praeparat.value, rhythmus: rhythmus.value } });
      dlg.close();
      if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Gespeichert.');
    } catch (x) { meldung.textContent = fehlerText(x); }
  };

  inhalt.append(
    hero.box,
    wfKlappe('Einträge', liste).box,
    el('p', { class: 'label' }, 'Auswertung · 8 Wochen'), wertliste,
    el('p', { class: 'label' }, 'Einstellung'),
    el('div', { class: 'zwei-spalten' },
      el('div', { class: 'feld' }, el('label', {}, 'Präparat'), praeparat),
      el('div', { class: 'feld' }, el('label', {}, 'Rhythmus'), rhythmus)),
    meldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: speichern }, 'Speichern'));
  laden().catch((x) => { meldung.textContent = fehlerText(x); });
  return dlg;
}

function fastenDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'fasten');
  const meldung = el('p', { class: 'err', role: 'alert' });
  const startFeld = el('input', { type: 'time', value: '07:30', 'aria-label': 'Startzeit' });
  const zielFeld = el('input', { type: 'number', min: '1', max: '48', step: '1', value: '16', 'aria-label': 'Stunden' });
  const stand = el('p', { class: 'meta' }, 'Wird geladen …');
  const hero = wfHero({ chip: '16 : 8', wert: '16', einheit: 'h', fuss: 'täglich · der Timer startet automatisch' });

  const alsMinuten = (zeit) => {
    const [h, m] = String(zeit || '07:30').split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  };
  const endeText = () => {
    const start = alsMinuten(startFeld.value);
    const stunden = Math.round(Number(zielFeld.value) || 16);
    if (start == null) return '—';
    const min = ((start + stunden * 60) % 1440 + 1440) % 1440;
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  };
  const status = () => {
    const start = alsMinuten(startFeld.value);
    const stunden = Math.round(Number(zielFeld.value) || 16);
    if (start == null) return '—';
    const jetzt = new Date();
    const min = jetzt.getHours() * 60 + jetzt.getMinutes();
    const ende = start + stunden * 60;
    const drin = ende <= 1440
      ? min >= start && min < ende
      : (min >= start || min < ende - 1440);
    return drin ? 'läuft' : 'wartet';
  };
  const zeichnen = () => {
    const stunden = Math.max(1, Math.round(Number(zielFeld.value) || 16));
    hero.setChip(`${stunden} : ${Math.max(0, 24 - stunden)}`);
    hero.setWert(String(stunden), 'h');
    hero.setWerte([
      [startFeld.value || '—', 'Start'],
      [endeText(), 'Ende'],
      [status(), 'Status'],
    ]);
  };
  startFeld.addEventListener('change', zeichnen);
  zielFeld.addEventListener('input', zeichnen);
  zeichnen();

  const zeichnenPlan = (daten) => {
    const plan = daten?.plan ?? daten ?? null;
    if (plan?.start) startFeld.value = plan.start;
    if (Number(plan?.hours)) zielFeld.value = String(Math.round(Number(plan.hours)));
    stand.textContent = plan?.start ? 'Dein Fastenfenster ist gespeichert.' : 'Noch kein Fastenfenster eingestellt.';
    zeichnen();
  };
  ctx.api('/fasten').then(zeichnenPlan).catch(() => { stand.textContent = 'Nicht verfügbar.'; zeichnen(); });

  const speichern = async () => {
    meldung.textContent = '';
    const zeit = String(startFeld.value || '').slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(zeit)) { meldung.textContent = 'Bitte eine Startzeit wählen.'; return; }
    try {
      await ctx.api('/fasten', { method: 'PUT', body: { start: zeit, hours: Number(zielFeld.value) || 16 } });
      dlg.close();
      if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Fastenfenster gespeichert.');
    } catch (x) { meldung.textContent = fehlerText(x); }
  };

  inhalt.append(
    hero.box,
    el('p', { class: 'label' }, 'Einstellung'),
    el('label', {}, 'Startzeit'), startFeld,
    el('label', {}, 'Stunden'), zielFeld,
    stand, meldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: speichern }, 'Speichern'));
  return dlg;
}

function supplementsDialog(ctx) {
  const { dlg, inhalt, fuss } = wfFenster(ctx, 'supplements');
  const meldung = el('p', { class: 'err', role: 'alert' });
  const hero = wfHero({ chip: null, wert: '–', fuss: 'wird geladen …' });
  const liste = el('div', { class: 'tabletten-liste' });
  const feld = el('input', { type: 'text', maxlength: '80', placeholder: 'z. B. Magnesium', 'aria-label': 'Neue Tablette' });

  function zeichnen(daten) {
    const eintraege = Array.isArray(daten) ? daten : (daten?.liste ?? []);
    const gesamt = eintraege.length;
    const genommen = eintraege.filter((e) => Boolean(e.genommen)).length;
    hero.setFuss(`für heute, ${tagKurz(ctx.date)}`);
    if (!gesamt) {
      hero.setWert('0 von 0');
      hero.setWerte([['0', 'genommen'], ['0', 'offen'], ['0', 'insgesamt']]);
      hero.setBalken(0);
      liste.replaceChildren(el('p', { class: 'p-hinweis' }, 'Noch nichts angelegt.'));
      return;
    }
    hero.setWert(`${genommen} von ${gesamt}`);
    hero.setWerte([
      [String(genommen), 'genommen'],
      [String(gesamt - genommen), 'offen'],
      [String(gesamt), 'insgesamt'],
    ]);
    hero.setBalken(genommen / gesamt);
    liste.replaceChildren(...eintraege.map((e) => {
      const cb = el('input', { type: 'checkbox', checked: Boolean(e.genommen), 'aria-label': e.name });
      cb.addEventListener('change', async () => {
        try { zeichnen(await ctx.api('/supplements', { method: 'PUT', body: { date: ctx.date, id: e.id, genommen: cb.checked } })); }
        catch (x) { meldung.textContent = fehlerText(x); cb.checked = !cb.checked; }
      });
      const weg = el('button', {
        type: 'button', class: 'budget-weg', title: 'Dauerhaft entfernen', 'aria-label': `${e.name} dauerhaft entfernen`,
        onclick: async () => {
          try { await ctx.api('/supplements/' + encodeURIComponent(e.id), { method: 'DELETE' }); await laden(); }
          catch (x) { meldung.textContent = fehlerText(x); }
        },
      }, '✕');
      return el('div', { class: 'tabletten-zeile' },
        el('label', { class: 'p-schalter tabletten-schalter' }, el('span', { class: 'p-label' }, e.name), cb),
        weg);
    }));
  }

  const laden = () => ctx.api('/supplements?date=' + encodeURIComponent(ctx.date)).then(zeichnen).catch(() => {});
  const anlegen = async () => {
    if (feld.value.trim().length < 3) return;
    meldung.textContent = '';
    try { zeichnen(await ctx.api('/supplements', { method: 'POST', body: { name: feld.value.trim() } })); feld.value = ''; }
    catch (x) { meldung.textContent = fehlerText(x); }
  };
  feld.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); anlegen(); } });

  inhalt.append(
    hero.box,
    el('div', { class: 'tabletten-neu' },
      el('div', { class: 'p-zeile' }, feld, el('button', { type: 'button', class: 'btn klein', onclick: anlegen }, 'Hinzufügen'))),
    el('p', { class: 'label' }, 'Deine Tabletten'), liste,
    meldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: () => {
      dlg.close();
      if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Gespeichert.');
    } }, 'Speichern'));
  laden();
  return dlg;
}
// Vorratskammer und Einkaufsliste: echte Reiter, echte Zeilen, Speichern passiert sofort.
function listenDialog(ctx) {
  const { dlg, mitte, inhalt, fuss } = wfFenster(ctx, 'liste');
  const meldung = el('p', { class: 'err', role: 'alert' });
  let daten = { vorrat: [], einkauf: [] };
  let art = 'vorrat';
  let kette = Promise.resolve();

  const tabs = el('div', { class: 'liste-tabs liste-tabs-dialog wf-tabs', role: 'tablist', 'aria-label': 'Liste wählen' });
  const tabVorrat = el('button', { type: 'button', class: 'liste-tab', role: 'tab' }, 'Vorratskammer');
  const tabEinkauf = el('button', { type: 'button', class: 'liste-tab', role: 'tab' }, 'Einkaufsliste');
  tabs.append(tabVorrat, tabEinkauf);

  const heroHalter = el('div', {});
  const feld = el('input', { type: 'text', placeholder: 'z. B. 10 Packung Eier', 'aria-label': 'Neuer Artikel' });
  const hinweis = el('p', { class: 'meta' }, 'Menge, Einheit und Name werden erkannt: „10 Packung Eier“, „2 l Milch“.');
  const eingabe = el('div', { class: 'tabletten-neu' },
    el('div', { class: 'p-zeile' }, feld, el('button', { type: 'button', class: 'btn klein' }, 'Hinzufügen')),
    hinweis);
  const label = el('p', { class: 'label' }, 'Im Vorrat');
  const liste = el('ul', { class: 'liste-zeilen vorrat-liste' });
  const leer = el('p', { class: 'liste-leer' }, 'Fehlt etwas? Ab auf die Einkaufsliste — der Reiter daneben.');

  const mengeText = (e) => (e.menge == null ? '–' : String(e.menge).replace('.', ','));
  // Zeilen werden nach jedem Serverlauf neu aus Daten gebaut. Name und Einheit
  // bleiben dabei stabil — über sie finden Klicks den aktuellen Eintrag wieder,
  // auch wenn die Liste inzwischen durch eine Serverantwort ersetzt wurde.
  const schluessel = (e) => `${String(e?.name ?? '')}\u0000${e?.einheit ?? ''}`;
  const aktuell = (welche, e) => (daten[welche] || []).find((x) => schluessel(x) === schluessel(e)) || e;

  const sichern = (welche) => {
    kette = kette.then(async () => {
      const eintraege = (daten[welche] || []).map((e) => ({ name: e.name, menge: e.menge, einheit: e.einheit }));
      try {
        // Antwort bewusst nicht zurück in `daten` übernehmen: Der lokale Stand ist
        // bereits gezeichnet, und neue Objekte würden alle offenen Zeilen-Handler
        // entwerten. Sonst klappt nur das erste Löschen je geöffnetem Fenster.
        await ctx.api('/vorrat', { method: 'PUT', body: { art: welche, eintraege } });
      } catch (x) { meldung.textContent = fehlerText(x); }
    });
    return kette;
  };

  const zeile = (e, welche) => {
    const zahl = el('b', {}, mengeText(e));
    const schritt = (richtung) => {
      const eintrag = aktuell(welche, e);
      const alt = Number(eintrag.menge);
      eintrag.menge = Math.max(0, (Number.isFinite(alt) ? alt : 0) + richtung);
      zahl.textContent = mengeText(eintrag);
      sichern(welche);
    };
    const tritt = el('span', { class: 'l-tritt' },
      el('button', { type: 'button', class: 'l-schritt', 'aria-label': `${e.name} verringern`, onclick: () => schritt(-1) }, '−'),
      zahl,
      el('button', { type: 'button', class: 'l-schritt', 'aria-label': `${e.name} erhöhen`, onclick: () => schritt(1) }, '+'));

    const weg = el('button', { type: 'button', class: 'l-weg', 'aria-label': `${e.name} entfernen`, onclick: () => {
      daten[welche] = daten[welche].filter((x) => schluessel(x) !== schluessel(e));
      zeichnen();
      sichern(welche);
    } }, '✕');

    const teile = [
      el('span', { class: 'l-name' }, e.name, e.einheit ? el('small', {}, e.einheit) : null),
      tritt,
    ];
    if (welche === 'einkauf') {
      teile.push(el('button', {
        type: 'button', class: 'l-uebernehmen', title: 'In den Vorrat übernehmen',
        'aria-label': `${e.name} in den Vorrat übernehmen`,
        onclick: () => {
          const eintrag = aktuell('einkauf', e);
          daten.einkauf = daten.einkauf.filter((x) => schluessel(x) !== schluessel(eintrag));
          const vorhanden = daten.vorrat.find((x) => x.name.toLowerCase() === eintrag.name.toLowerCase());
          if (vorhanden) vorhanden.menge = (Number(vorhanden.menge) || 0) + (Number(eintrag.menge) || 0);
          else daten.vorrat.push({ menge: eintrag.menge, einheit: eintrag.einheit, name: eintrag.name });
          zeichnen();
          sichern('einkauf');
          sichern('vorrat');
        },
      }, wfEnterSvg()));
    }
    teile.push(weg);
    return el('li', {}, ...teile);
  };

  function zeichnen() {
    const vorrat = daten.vorrat || [];
    const einkauf = daten.einkauf || [];
    const reihe = art === 'vorrat' ? vorrat : einkauf;
    tabVorrat.classList.toggle('an', art === 'vorrat');
    tabEinkauf.classList.toggle('an', art === 'einkauf');
    tabVorrat.setAttribute('aria-selected', String(art === 'vorrat'));
    tabEinkauf.setAttribute('aria-selected', String(art === 'einkauf'));

    const hero = art === 'vorrat'
      ? wfHero({
        chip: `${vorrat.length} Artikel`, wert: String(vorrat.length), einheit: 'Artikel',
        werte: [[String(vorrat.length), 'im Vorrat'], [String(einkauf.length), 'auf der Liste'], [tagKurz(ctx.date), 'zuletzt']],
        fuss: `zuletzt gepflegt am ${tagLang(ctx.date)}`,
      })
      : wfHero({
        chip: `${einkauf.length} offen`, wert: String(einkauf.length), einheit: 'offen',
        werte: [[String(einkauf.length), 'offen'], [String(vorrat.length + einkauf.length), 'gesamt'], [tagKurz(ctx.date), 'zuletzt']],
        fuss: `zuletzt am ${tagKurz(ctx.date)} · ${einkauf.length} offen`,
      });
    heroHalter.replaceChildren(hero.box);

    feld.placeholder = art === 'vorrat' ? 'z. B. 10 Packung Eier' : 'z. B. 2 Gurken';
    hinweis.textContent = art === 'vorrat'
      ? 'Menge, Einheit und Name werden erkannt: „10 Packung Eier“, „2 l Milch“.'
      : 'Menge und Einheit erkennt die App selbst — tippen, Plus, fertig.';
    label.textContent = art === 'vorrat' ? 'Im Vorrat' : 'Auf der Liste';
    leer.textContent = art === 'vorrat'
      ? 'Fehlt etwas? Ab auf die Einkaufsliste — der Reiter daneben.'
      : 'Die Eingabetaste legt den Artikel in die Vorratskammer — geholt ist geholt.';
    liste.replaceChildren(...reihe.map((e) => zeile(e, art)));
  }

  const hinzufuegen = () => {
    const text = feld.value.trim();
    if (!text) return;
    const m = text.match(/^([0-9]+(?:[.,][0-9]+)?)\s*([^\s0-9]+)?\s+(.+)$/);
    const eintrag = m
      ? { menge: Number(m[1].replace(',', '.')), einheit: m[2] || null, name: m[3].trim() }
      : { menge: null, einheit: null, name: text };
    if (!eintrag.name) return;
    const vorhanden = daten[art].find((x) => x.name.toLowerCase() === eintrag.name.toLowerCase());
    if (vorhanden) vorhanden.menge = (Number(vorhanden.menge) || 0) + (Number(eintrag.menge) || 0);
    else daten[art].push(eintrag);
    feld.value = '';
    zeichnen();
    sichern(art);
  };
  eingabe.querySelector('button').addEventListener('click', hinzufuegen);
  feld.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); hinzufuegen(); } });
  tabVorrat.addEventListener('click', () => { art = 'vorrat'; zeichnen(); });
  tabEinkauf.addEventListener('click', () => { art = 'einkauf'; zeichnen(); });

  mitte.append(tabs);
  inhalt.append(heroHalter, eingabe, label, liste, leer, meldung);
  fuss.append(
    el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen'),
    el('button', { type: 'button', class: 'btn', onclick: async () => {
      await kette;
      dlg.close();
      if (typeof ctx.aktualisieren === 'function') ctx.aktualisieren('Gespeichert.');
    } }, 'Speichern'));

  ctx.api('/vorrat').then((d) => {
    daten = { vorrat: d?.vorrat ?? [], einkauf: d?.einkauf ?? [] };
    zeichnen();
  }).catch(() => { meldung.textContent = 'Liste konnte nicht geladen werden.'; });
  return dlg;
}

// Ziel-Eingabe direkt vom Chip auf der Kachel. Die Fenster selbst bleiben im
// Entwurfsmaß; nur Gewicht, Blutzucker, Schritte und Tagesbudget haben ein Ziel.
async function widgetZiel(name, ctx) {
  const [p, s] = await Promise.all([
    ctx.api('/profile').catch(() => null),
    name === 'budget'
      ? ctx.api(`/stats?period=week&end=${encodeURIComponent(ctx.date)}`).catch(() => null)
      : Promise.resolve(null),
  ]);
  const goals = p?.goals ?? {};
  const nach = async () => {
    if (typeof ctx.aktualisieren === 'function') await ctx.aktualisieren('Ziel gespeichert.');
    return true;
  };

  if (name === 'gewicht') {
    const roh = String(goals.weight_direction ?? p?.profile?.goal ?? '');
    const art = roh === 'zunehmen' || roh === 'muskelaufbau' ? 'zunehmen'
      : roh === 'abnehmen' || roh === 'langsam' ? 'abnehmen' : 'halten';
    const kg = Number(goals.target_weight_kg);
    wfZielFenster(ctx, {
      titel: 'Zielgewicht', schluessel: 'target_weight_kg', einheit: 'kg',
      min: 25, max: 400, schritt: 0.1, wert: Number.isFinite(kg) && kg > 20 ? kg : null,
      unter: 'Wunschgewicht und Richtung. Die Richtung entscheidet, ob ein Minus oder ein Plus als Erfolg zählt.',
      optionen: [
        { wert: 'abnehmen', label: 'Abnehmen' },
        { wert: 'halten', label: 'Halten' },
        { wert: 'zunehmen', label: 'Zunehmen' },
      ],
      optionAktuell: art,
      optionSchluessel: 'weight_direction',
      nachErfolg: nach,
    });
    return;
  }

  if (name === 'blutzucker') {
    const ziel = Number(goals.target_glucose);
    wfZielFenster(ctx, {
      titel: 'Blutzucker-Ziel', schluessel: 'target_glucose', einheit: 'mg/dl',
      min: 50, max: 300, schritt: 1, wert: Number.isFinite(ziel) && ziel >= 50 ? ziel : null,
      unter: 'Der Zielwert gilt für alle Zeiträume und steht als Chip oben in der Karte.',
      nachErfolg: nach,
    });
    return;
  }

  if (name === 'aktivitaet') {
    const ziel = Number(goals.target_steps);
    wfZielFenster(ctx, {
      titel: 'Schrittziel', schluessel: 'target_steps', einheit: 'Schritte',
      min: 1000, max: 100000, schritt: 500, wert: Number.isFinite(ziel) && ziel >= 1000 ? ziel : 10000,
      unter: 'Das Tagesziel gilt für alle Zeiträume und wird in der Karte als Chip angezeigt.',
      nachErfolg: nach,
    });
    return;
  }

  if (name === 'budget') {
    const ziel = Math.round(Number(s?.targets?.kcal ?? p?.targets?.kcal ?? 0));
    wfZielFenster(ctx, {
      titel: 'Tagesbudget', schluessel: 'target_kcal', einheit: 'kcal',
      min: 1200, max: 4000, schritt: 10, wert: ziel || null,
      unter: 'Das Budget rechnet die App aus Profil und Gewicht. Frei speichern lässt sich der persönliche Wert 1.800 kcal.',
      nachErfolg: async (wert) => {
        await nach();
        return Number(wert) === 1800 || Number(wert) === Number(ziel);
      },
      nichtSpeicherbar: 'Das Tagesbudget ergibt sich aus Profil und Gewicht — der Server übernimmt nur 1.800 kcal als persönlichen Wert.',
    });
  }
}

function notizDialog(ctx) {
  return tagebuchDialog(ctx, 'notiz');
}

function widgetDialog(name, ctx) {
  if (name === 'liste') return listenDialog(ctx);
  if (name === 'gewicht') return gewichtDialog(ctx);
  if (name === 'blutzucker') return blutzuckerDialog(ctx);
  if (name === 'notiz') return tagebuchDialog(ctx, 'notiz');
  if (name === 'tagebuch') return tagebuchDialog(ctx, 'notiz');
  if (name === 'budget') return budgetDialog(ctx);
  if (name === 'aktivitaet') return aktivitaetDialog(ctx);
  if (name === 'glp1') return spritzeDialog(ctx);
  if (name === 'fasten') return fastenDialog(ctx);
  if (name === 'supplements') return supplementsDialog(ctx);
  return null;
}

// ---------- Produkte: Hauptordner → Unterordner → echte Seiten ----------
const EINHEIT = { g: 'g', kg: 'kg', ml: 'ml', l: 'l', stk: 'Stück', portion: 'Portion' };
const dez = (v) => (v == null ? '–' : Number(v).toLocaleString('de-DE', { maximumFractionDigits: 1 }));
let pFilter = { q: '', ingredient: '', group: '', subgroup: '', page: 1, all: false };

const anzahlText = (n) => Number(n || 0).toLocaleString('de-DE');
const produkteZurueck = () => ({ q: '', ingredient: '', group: '', subgroup: '', page: 1, all: false, recent: false });

function produktOrdner(item, unterordner, waehlen) {
  return karte(el, {
    als: 'button',
    groesse: 'reihe',
    klasse: 'produkt-ordner' + (unterordner ? ' unterordner' : ''),
    direkt: true,
    attribute: { onclick: waehlen, 'aria-label': `${item.label}, ${anzahlText(item.count)} Produkte` },
    inhalt: [
      el('span', { class: 'produkt-ordner-icon', 'aria-hidden': 'true' }, item.icon || '📁'),
      el('span', { class: 'produkt-ordner-copy' },
        el('strong', {}, item.label),
        el('span', { class: 'produkt-ordner-count' }, `${anzahlText(item.count)} Produkte`),
        !unterordner && item.description ? el('span', { class: 'produkt-ordner-desc' }, item.description) : ''),
    ],
  });
}

function seitenEintraege(aktuell, gesamt) {
  if (gesamt <= 7) return Array.from({ length: gesamt }, (_, i) => i + 1);
  const werte = new Set([1, gesamt, aktuell - 1, aktuell, aktuell + 1]);
  if (aktuell <= 4) [2, 3, 4, 5].forEach(n => werte.add(n));
  if (aktuell >= gesamt - 3) [gesamt - 4, gesamt - 3, gesamt - 2, gesamt - 1].forEach(n => werte.add(n));
  const sortiert = [...werte].filter(n => n >= 1 && n <= gesamt).sort((a, b) => a - b);
  const out = [];
  for (const n of sortiert) {
    if (out.length && n - out[out.length - 1] > 1) out.push('…');
    out.push(n);
  }
  return out;
}

function produktSeiten(seite, gehen) {
  if (!seite.pages || seite.pages <= 1) return el('div');
  const knopf = (ziel, text, aria, aktiv = false) => el('button', {
    type: 'button', class: 'seitenknopf' + (aktiv ? ' an' : ''), disabled: aktiv || ziel < 1 || ziel > seite.pages,
    'aria-label': aria, 'aria-current': aktiv ? 'page' : null, onclick: () => gehen(ziel),
  }, text);
  return el('nav', { class: 'seitenzahlen', 'aria-label': 'Produktseiten' },
    knopf(seite.page - 1, '←', 'Vorherige Seite'),
    ...seitenEintraege(seite.page, seite.pages).map(n => n === '…'
      ? el('span', { class: 'seiten-ellipse', 'aria-hidden': 'true' }, '…')
      : knopf(n, String(n), `Seite ${n}`, n === seite.page)),
    knopf(seite.page + 1, '→', 'Nächste Seite'));
}

// ---------- Barcode-Scanner und Produkt anlegen ----------

async function barcodeScannen(onCode) {
  const live = 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  if (!live) {
    const media = await nativeMedia();
    if (media) {
      try {
        const treffer = await media.barcodeScannen();
        if (treffer?.code) { onCode(treffer.code); return null; }
      } catch (error) {
        if (istAbbruch(error)) return null;
      }
    }
  }
  const video = el('video', { class: 'scan-video', playsinline: '', 'aria-label': 'Kamerabild' });
  video.muted = true;
  const status = el('p', { class: 'meta', role: 'status' }, 'Kamera wird geöffnet …');
  let stream = null, lauf = null, beendet = false;

  const beenden = () => {
    beendet = true;
    if (lauf) { clearInterval(lauf); lauf = null; }
    if (stream) { for (const spur of stream.getTracks()) spur.stop(); stream = null; }
    video.srcObject = null;
  };
  const schliessen = () => { beenden(); dialog.close(); };

  const hinweis = el('p', { class: 'meta' }, 'Barcode in den Rahmen halten.');
  const inhalt = el('div', { class: 'scan-dialog' },
    el('h2', {}, 'Barcode scannen'),
    video, hinweis, status,
    el('div', { class: 'produkt-aktionen' },
      el('button', { type: 'button', class: 'btn sek', onclick: () => dialog.close() }, 'Abbrechen')));
  const dialog = dialogOeffnen(inhalt, 'Barcode scannen');
  dialog.classList.add('scan-fenster');
  dialog.addEventListener('close', beenden, { once: true });
  // Kein ✕ oben — geschlossen wird unten über „Abbrechen" oder die Zurück-Taste.
  dialog.querySelector('.mz-dialog-close')?.remove();

  if (!live) {
    video.remove();
    hinweis.hidden = true;
    status.textContent = 'Dieser Browser kann keine Barcodes lesen. Bitte ein anderes Gerät nehmen.';
    return dialog;
  }

  (async () => {
    try {
      const erkennung = new window.BarcodeDetector();
      stream = await openCameraStream();
      if (beendet) { beenden(); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      status.textContent = 'Barcode in den Rahmen halten …';
      lauf = setInterval(async () => {
        if (beendet) return;
        try {
          const treffer = await erkennung.detect(video);
          const code = treffer.map(t => t.rawValue).find(wert => /^\d{6,14}$/.test(wert));
          if (code) { schliessen(); onCode(code); }
        } catch { /* noch kein lesbares Bild */ }
      }, 250);
    } catch {
      video.remove();
      hinweis.hidden = true;
      status.textContent = 'Kamera nicht verfügbar.';
    }
  })();
  return dialog;
}

// Barcode aus der Kamera: Gibt es das Produkt, wird es gezeigt. Sonst geht es
// direkt ins Anlegen — derselbe Weg wie der Barcode-Scanner unter Produkte.
async function barcodeAusKamera(code) {
  try {
    const produkt = await api('/products/' + encodeURIComponent(code));
    produktDialog(produkt);
  } catch (error) {
    if (error.status === 404) { produktHinzufuegen(code, () => heute({ date: angezeigtesDatum })); return; }
    fehler(error);
  }
}

function produktPerCode(code, gefunden) {
  return api('/products/' + encodeURIComponent(code)).then(
    () => gefunden(code),
    error => {
      if (error.status === 404) return keinProduktGefunden(code, gefunden);
      dialogOeffnen(el('div', {}, el('h2', {}, 'Suche fehlgeschlagen'),
        el('p', { class: 'err', role: 'alert' }, fehlerText(error))), 'Suche fehlgeschlagen');
      return null;
    });
}

function keinProduktGefunden(code, gefunden) {
  const inhalt = el('div', {},
    el('h2', {}, 'Kein Produkt gefunden'),
    el('p', {}, `Zu EAN ${code} ist nichts hinterlegt.`),
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn', onclick: () => { dialog.close(); produktHinzufuegen(code, gefunden); } }, 'Produkt hinzufügen'),
      el('button', { type: 'button', class: 'btn sek', onclick: () => dialog.close() }, 'Abbrechen')));
  const dialog = dialogOeffnen(inhalt, 'Kein Produkt gefunden');
  return dialog;
}

const NW_FELDER = [
  ['kcal', 'Kalorien', 'kcal'],
  ['carbs', 'Kohlenhydrate', 'g'],
  ['sugar', 'davon Zucker', 'g'],
  ['protein', 'Eiweiß', 'g'],
  ['fat', 'Fett', 'g'],
  ['fiber', 'Ballaststoffe', 'g'],
  ['salt', 'Salz', 'g'],
];

async function produktHinzufuegen(code, gefunden, vorgabe = {}) {
  const barcode = el('input', { id: 'np-barcode', name: 'barcode', type: 'text', inputmode: 'numeric', maxlength: 14, required: true, value: code });
  const nameFeld = el('input', { id: 'np-name', name: 'name', type: 'text', maxlength: 200, required: true, value: vorgabe.name ?? '' });
  const marke = el('input', { id: 'np-brand', name: 'brand', type: 'text', maxlength: 100 });
  const menge = el('input', { id: 'np-pack_amount', name: 'pack_amount', type: 'number', inputmode: 'decimal', min: '0.1', step: 'any' });
  // Leer vorbelegt: sonst gälte jede unbekannte Einheit stillschweigend als Gramm.
  const einheit = el('select', { id: 'np-pack_unit', name: 'pack_unit' },
    el('option', { value: '' }, 'Einheit'),
    ...[['g', 'g'], ['kg', 'kg'], ['ml', 'ml'], ['l', 'Liter'], ['stk', 'Stück']].map(([u, text]) => el('option', { value: u }, text)));
  const meldung = el('p', { class: 'err', role: 'alert' });
  const speichern = el('button', { type: 'submit', class: 'btn', hidden: true }, 'Produkt speichern');
  const nw = {};
  for (const [key] of NW_FELDER) nw[key] = el('input', { name: key, type: 'number', inputmode: 'decimal', min: '0', step: 'any' });
  const wert = feld => feld.value === '' ? null : Number(feld.value);
  const bildKlein = (datei) => new Promise((fertig, schief) => {
    const leser = new FileReader();
    leser.onerror = () => schief(new Error('Bild konnte nicht gelesen werden.'));
    leser.onload = () => {
      const bild = new Image();
      bild.onerror = () => schief(new Error('Bild konnte nicht geöffnet werden.'));
      bild.onload = () => {
        const max = 1400;
        const faktor = Math.min(1, max / Math.max(bild.width, bild.height));
        const leinwand = document.createElement('canvas');
        leinwand.width = Math.round(bild.width * faktor);
        leinwand.height = Math.round(bild.height * faktor);
        const stift = leinwand.getContext('2d');
        stift.fillStyle = '#fff';
        stift.fillRect(0, 0, leinwand.width, leinwand.height);
        stift.drawImage(bild, 0, 0, leinwand.width, leinwand.height);
        fertig(leinwand.toDataURL('image/jpeg', 0.82));
      };
      bild.src = String(leser.result);
    };
    leser.readAsDataURL(datei);
  });
  let fotoStandGeaendert = () => {};
  const svgIcon = (pfade) => {
    const ns = 'http://www.w3.org/2000/svg';
    const bild = document.createElementNS(ns, 'svg');
    bild.setAttribute('viewBox', '0 0 24 24');
    bild.setAttribute('width', '18');
    bild.setAttribute('height', '18');
    bild.setAttribute('fill', 'none');
    bild.setAttribute('stroke', 'currentColor');
    bild.setAttribute('stroke-width', '1.6');
    bild.setAttribute('stroke-linecap', 'round');
    bild.setAttribute('stroke-linejoin', 'round');
    bild.setAttribute('aria-hidden', 'true');
    for (const d of pfade) {
      const pfad = document.createElementNS(ns, 'path');
      pfad.setAttribute('d', d);
      bild.append(pfad);
    }
    return bild;
  };
  const fotoFeld = (titel, hinweis, { zuschneiden = true } = {}) => {
    const vorschau = el('img', { class: 'produkt-foto-bild', alt: titel, hidden: true });
    const leer = el('span', { class: 'produkt-foto-leer' }, el('b', {}, titel), el('em', {}, hinweis));

    const weg = el('button', { type: 'button', class: 'produkt-foto-weg', 'aria-label': titel + ' entfernen', hidden: true }, '✕');
    // Kachel antippen öffnet die Kameraansicht — dieselbe wie das Symbol in der Tab-Leiste.
    const aufnahme = () => fotoKamera({
      onFoto: async (datei) => {
        if (!datei) return;
        meldung.textContent = '';
        try {
          stand.daten = await bildKlein(datei);
          vorschau.src = stand.daten;
          vorschau.hidden = false;
          leer.hidden = true;
          weg.hidden = false;
          fotoStandGeaendert();
        } catch (error) { meldung.textContent = error.message; }
      },
    });
    const stand = { daten: null };
    weg.addEventListener('click', () => {
      stand.daten = null;
      vorschau.removeAttribute('src');
      vorschau.hidden = true;
      leer.hidden = false;
      weg.hidden = true;
      fotoStandGeaendert();
    });
    // Liegt schon ein Bild vor, öffnet ein Tipp den Ausschnitt — sonst die Kamera.
    const bearbeiten = async () => {
      if (!stand.daten) return;
      meldung.textContent = '';
      const zugeschnitten = await bildZuschneiden(stand.daten);
      if (!zugeschnitten) return;
      stand.daten = zugeschnitten;
      vorschau.src = zugeschnitten;
      fotoStandGeaendert();
    };
    const flaeche = el('div', { class: 'produkt-foto' }, vorschau, leer);
    flaeche.addEventListener('click', (event) => {
      if (event.target.closest('button') || event.target.closest('input')) return;
      if (stand.daten && zuschneiden) { bearbeiten(); return; }
      aufnahme();
    });
    return { knoten: el('div', { class: 'produkt-foto-feld' }, flaeche, weg), stand };
  };
  const fotoFront = fotoFeld('Produktbild', 'Antippen zum Fotografieren');
  const fotoNaehr = fotoFeld('Nährwerttabelle', 'Antippen zum Fotografieren');
  const kiScan = el('button', { type: 'button', class: 'btn produkt-ki', disabled: true }, 'KI-Scan');
  fotoStandGeaendert = () => { kiScan.disabled = !(fotoFront.stand.daten || fotoNaehr.stand.daten); };

  // Ergebnisse als einfache Liste. Jede Zeile lässt sich antippen und direkt korrigieren.
  const zahlText = (roh) => {
    const n = Number(String(roh).replace(',', '.'));
    return Number.isFinite(n) ? String(n).replace('.', ',') : String(roh);
  };
  const zeilen = [
    { label: 'Name', felder: [nameFeld], lesen: () => nameFeld.value },
    { label: 'Marke', felder: [marke], lesen: () => marke.value },
    { label: 'Füllmenge', felder: [menge, einheit], lesen: () => menge.value === '' ? '' : `${zahlText(menge.value)} ${einheit.value === 'stk' ? 'Stück' : einheit.value}`.trim() },
    ...NW_FELDER.map(([key, label, masseinheit]) => ({
      label, felder: [nw[key]],
      lesen: () => nw[key].value === '' ? '' : `${zahlText(nw[key].value)} ${masseinheit}`,
    })),
  ];
  const ergebnis = el('dl', { class: 'produkt-ergebnis', 'aria-label': 'Erfasste Produktdaten', hidden: true });
  const eingabeFuer = (feld) => {
    if (feld.tagName === 'SELECT') {
      return el('select', {}, ...Array.from(feld.options).map(o => el('option', { value: o.value, selected: o.value === feld.value }, o.textContent)));
    }
    const art = feld.type === 'number' ? 'number' : 'text';
    return el('input', { type: art, step: art === 'number' ? 'any' : null, inputmode: art === 'number' ? 'decimal' : null, value: feld.value ?? '' });
  };
  // Vor dem Scan gibt es keine Ergebnisliste – der Bogen beginnt mit Barcode und Fotos.
  let gescannt = false;
  const listeMalen = () => {
    // Nur was wirklich erfasst wurde – leere Felder tauchen hier gar nicht auf.
    const gefuellt = gescannt ? zeilen.filter(z => String(z.lesen() ?? '').trim() !== '') : [];
    ergebnis.hidden = !gefuellt.length;
    ergebnis.replaceChildren(...gefuellt.map((z) => {
      const dd = el('dd', { class: 'produkt-ergebnis-wert' });
      dd.textContent = String(z.lesen() ?? '').trim();
      const zeile = el('div', { class: 'produkt-ergebnis-zeile' }, el('dt', {}, z.label), dd);
      // Antippen des Werts macht ihn editierbar; Tippen daneben übernimmt.
      const bearbeiten = () => {
        if (dd.querySelector('input, select')) return;
        const knoepfe = z.felder.map(feld => ({ feld, knoten: eingabeFuer(feld) }));
        dd.replaceChildren(el('span', { class: 'produkt-ergebnis-edit' }, ...knoepfe.map(k => k.knoten)));
        const erster = knoepfe[0].knoten;
        erster.focus();
        if (erster.select && erster.type !== 'number') erster.select();
        let offen = true;
        const uebernehmen = () => {
          if (!offen) return;
          offen = false;
          for (const k of knoepfe) k.feld.value = k.knoten.value;
          listeMalen(); // Zeile ohne Wert verschwindet dabei von selbst
        };
        dd.addEventListener('focusout', (ev) => {
          if (!offen) return;
          if (dd.contains(ev.relatedTarget)) return;
          uebernehmen();
        });
        for (const k of knoepfe) {
          k.knoten.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); k.knoten.blur(); }
            if (ev.key === 'Escape') { k.knoten.value = k.feld.value; k.knoten.blur(); }
          });
        }
      };
      dd.addEventListener('click', bearbeiten);
      return zeile;
    }));
  };
  const listeZeigen = () => listeMalen();
  listeZeigen();

  // Zusatzzeile unter der Liste: Stückzahl und ob die Werte geschätzt sind.
  const zusatz = el('p', { class: 'produkt-hinweis', hidden: true });

  const fotosPanel = el('div', { class: 'produkt-panel' },
    el('div', { class: 'produkt-fotos' }, fotoFront.knoten, fotoNaehr.knoten));
  const stilleFelder = el('div', { hidden: true }, nameFeld, marke, menge, einheit, ...Object.values(nw));
  const form = el('form', { class: 'produkt-form', onsubmit: async event => {
    event.preventDefault();
    const fehlt = pflicht.find(([, feld]) => String(feld.value).trim() === '');
    if (fehlt) {
      fehlt[1].focus();
      meldung.textContent = fehlt[2] + ' fehlt noch.';
      return;
    }
    speichern.disabled = true;
    meldung.textContent = 'Wird gespeichert …';
    try {
      const antwort = await api('/products', { method: 'POST', body: {
        barcode: barcode.value.trim(), name: nameFeld.value.trim(), brand: marke.value.trim() || null,
        pack_amount: wert(menge), pack_unit: menge.value === '' || !einheit.value ? null : einheit.value,
        kcal: wert(nw.kcal), carbs: wert(nw.carbs),
        sugar: wert(nw.sugar), protein: wert(nw.protein),
        fat: wert(nw.fat), fiber: wert(nw.fiber), salt: wert(nw.salt),
        // stand.daten enthält nach dem Zuschneiden ausschließlich den neuen Ausschnitt.
        photos: {
          ...(fotoFront.stand.daten ? { front: fotoFront.stand.daten } : {}),
          ...(fotoNaehr.stand.daten ? { nutrition: fotoNaehr.stand.daten } : {}),
        },
      } });
      dialog.close();
      gefunden(antwort?.product?.barcode || barcode.value.trim());
    } catch (error) {
      meldung.textContent = fehlerText(error);
    } finally { speichern.disabled = false; }
  } },
    el('h2', {}, 'Produkt hinzufügen'),
    el('label', { class: 'produkt-feld produkt-barcode' }, el('span', {}, 'Barcode (EAN)'), barcode),
    fotosPanel,
    ergebnis,
    zusatz,
    stilleFelder,
    el('div', { class: 'produkt-fuss' },
      meldung,
      el('div', { class: 'produkt-aktionen' },
        el('button', { type: 'button', class: 'btn sek', onclick: () => dialog.close() }, 'Abbrechen'),
        kiScan,
        speichern)));
  form.noValidate = true;
  form.addEventListener('input', (event) => event.target.closest('.fehlt')?.classList.remove('fehlt'));
  form.addEventListener('change', (event) => event.target.closest('.fehlt')?.classList.remove('fehlt'));
  const pflicht = [
    ['produkt', barcode, 'Barcode (EAN)'],
    ['produkt', nameFeld, 'Name'],
  ];

  // Was die KI nicht gelesen hat, fragt ein kleines Fenster nach: die Felder entstehen aus der Meldung.
  const ANGABEN = {
    name: ['Name', null], barcode: ['Barcode (EAN)', null], brand: ['Marke', null],
    pack_amount: ['Füllmenge', 'Liter/ml/g/kg/Stück'], pack_unit: ['Einheit', null],
    kcal: ['Kalorien', 'kcal'], carbs: ['Kohlenhydrate', 'g'], sugar: ['davon Zucker', 'g'],
    protein: ['Eiweiß', 'g'], fat: ['Fett', 'g'], fiber: ['Ballaststoffe', 'g'], salt: ['Salz', 'g'],
  };
  const feldFuer = (key) => key === 'barcode' ? barcode : key === 'name' ? nameFeld : key === 'brand' ? marke
    : key === 'pack_amount' ? menge : key === 'pack_unit' ? einheit : nw[key] ?? null;
  const fehlendeAngaben = (felder) => {
    const eingaben = felder.map(([tab, feld, name]) => {
      const art = feld.type === 'number' ? 'number' : 'text';
      const knoten = feld.tagName === 'SELECT'
        ? el('select', {}, ...Array.from(feld.options).map(o => el('option', { value: o.value, selected: o.value === feld.value }, o.textContent)))
        : el('input', {
            type: art, inputmode: art === 'number' ? 'decimal' : (feld.getAttribute('inputmode') ?? null),
            step: art === 'number' ? 'any' : null, value: feld.value ?? '',
          });
      return { tab, feld, knoten, zeile: el('label', { class: 'produkt-feld' }, el('span', {}, name), knoten) };
    });
    const dlg = el('dialog', { class: 'mz-dialog fehlt-dialog', 'aria-label': 'Fehlende Angaben' },
      el('h2', {}, 'Noch ergänzen'),
      el('p', { class: 'meta' }, 'Diese Angaben konnte die KI nicht lesen. Bitte von Hand eintragen.'),
      el('div', { class: 'fehlt-liste' }, ...eingaben.map(e => e.zeile)),
      el('div', { class: 'produkt-aktionen' },
        el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Abbrechen'),
        el('button', { type: 'button', class: 'btn', onclick: () => {
          for (const e of eingaben) {
            e.feld.value = e.knoten.value;
            e.feld.classList.remove('fehlt');
          }
          dlg.close();
          meldung.className = '';
          meldung.textContent = '';
          listeZeigen();
          speichern.hidden = false;
        } }, 'Übernehmen')));
    dlg.dataset.history = '1';
    dlg.addEventListener('close', () => {
      dlg.remove();
      if (!dlg.dataset.ohneHistory && history.state?.dialog) { dialogRueckkehr = true; history.back(); }
    }, { once: true });
    document.body.append(dlg);
    dlg.showModal();
    history.pushState({ dialog: true, tiefe: tiefeJetzt() + 1 }, '');
    eingaben[0]?.knoten.focus();
  };

  kiScan.addEventListener('click', async () => {
    const fotos = {
      ...(fotoFront.stand.daten ? { front: fotoFront.stand.daten } : {}),
      ...(fotoNaehr.stand.daten ? { nutrition: fotoNaehr.stand.daten } : {}),
    };
    kiScan.disabled = true;
    kiScan.textContent = 'Liest …';
    meldung.textContent = '';
    try {
      const antwort = await api('/products/label-scan', { method: 'POST', body: { photos: fotos } });
      gescannt = true;
      const p = antwort?.product ?? {};
      if (p.barcode && !barcode.value.trim()) barcode.value = p.barcode;
      if (p.name) nameFeld.value = p.name;
      if (p.brand) marke.value = p.brand;
      if (p.pack_amount) menge.value = p.pack_amount;
      if (p.pack_unit) einheit.value = p.pack_unit;
      for (const [key] of NW_FELDER) {
        if (p[key] != null) nw[key].value = p[key];
      }
      // Alles gelesen: der Scan-Knopf hat seine Arbeit getan und verschwindet wieder.
      listeZeigen();
      speichern.hidden = false;
      kiScan.hidden = true;
      const teile = [];
      if (p.stueck) teile.push(`${p.stueck} ${p.stueck === 1 ? 'Stück' : 'Stück'}${p.stueck_g ? ` · ca. ${p.stueck_g} g je Stück` : ''}`);
      if (p.geschaetzt) teile.push('Schätzwerte aus allgemeinem Wissen — nicht vom Etikett');
      zusatz.textContent = teile.join(' · ');
      zusatz.hidden = !teile.length;
      // Offene Werte: was der Dienst als fehlend meldet und wirklich noch leer ist.
      const offen = (Array.isArray(antwort?.missing) ? antwort.missing : [])
        .filter(key => ANGABEN[key])
        .map(key => {
          const feld = feldFuer(key);
          if (!feld || String(feld.value).trim() !== '') return null;
          const [beschriftung, masseinheit] = ANGABEN[key];
          return ['produkt', feld, masseinheit ? beschriftung + ' (' + masseinheit + ')' : beschriftung];
        })
        .filter(Boolean);
      offen.forEach(([, feld]) => feld.classList.add('fehlt'));
      if (offen.length) fehlendeAngaben(offen);
      else {
        meldung.className = 'ok';
        meldung.textContent = 'Alle Angaben erkannt — bitte nur noch prüfen.';
      }
    } catch (error) {
      meldung.textContent = fehlerText(error);
    } finally {
      kiScan.textContent = 'KI-Scan';
      fotoStandGeaendert();
    }
  });
  const dialog = dialogOeffnen(form, 'Produkt hinzufügen');
  // Schließen geht über „Abbrechen" unten und die Zurück-Taste — das X oben ist überflüssig.
  dialog.querySelector('.mz-dialog-close')?.remove();
  if (!barcode.value.trim()) barcode.focus();
  return dialog;
}

async function produkte() {
  const [zutaten, uebersicht] = await Promise.all([api('/ingredients'), api('/product-categories')]);
  if (pFilter.group && !uebersicht.groups.some(g => g.key === pFilter.group)) pFilter = produkteZurueck();
  const q = el('input', { type: 'search', placeholder: `Suche nach Produkt, Marke oder EAN aus ${anzahlText(uebersicht.total)} Produkten`, value: pFilter.q, 'aria-label': 'Produktsuche' });
  const scan = el('button', { type: 'button', class: 'produkt-scan', 'aria-label': 'Barcode scannen', title: 'Barcode scannen',
    onclick: () => barcodeScannen(code => produktPerCode(code, zeigeCode)) }, heuteSymbol('barcode'));
  const suchfeld = el('div', { class: 'produkt-suche-feld' }, q, scan);
  // Zutatenliste als eigene Aufklappliste: ein natives Auswahlfeld mit ~200 Einträgen ließ sich nicht durchscrollen.
  let zutatWahl = pFilter.ingredient || '';
  const zutatName = (key) => zutaten.find(z => z.key === key)?.name ?? 'Alle Zutaten';
  const zutatText = el('span', { class: 'produkt-zutat-text' }, zutatName(zutatWahl));
  const zutat = el('button', { type: 'button', class: 'produkt-zutat', 'aria-label': 'Zutat', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
    zutatText, el('span', { class: 'produkt-zutat-pfeil', 'aria-hidden': 'true' }, '⌄'));
  Object.defineProperty(zutat, 'value', {
    get: () => zutatWahl,
    set: (v) => { zutatWahl = v || ''; zutatText.textContent = zutatName(zutatWahl); },
  });
  const zutatFeld = el('input', { type: 'search', placeholder: 'Zutat suchen', 'aria-label': 'Zutat suchen' });
  const zutatListe = el('div', { class: 'zutat-liste', role: 'listbox', 'aria-label': 'Zutaten' });
  const zutatMenue = el('div', { class: 'zutat-menue', hidden: true }, zutatFeld, zutatListe);
  const zutatHalter = el('div', { class: 'produkt-zutat-halter' }, zutat, zutatMenue);
  const zutatAussen = (event) => { if (!zutatHalter.contains(event.target)) zutatSchliessen(); };
  const zutatTaste = (event) => { if (event.key === 'Escape') { zutatSchliessen(); zutat.focus(); } };
  const zutatSchliessen = () => {
    zutatMenue.hidden = true;
    zutat.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', zutatAussen, true);
    document.removeEventListener('keydown', zutatTaste);
  };
  const zutatWaehlen = (key) => {
    zutatSchliessen();
    if (key === zutatWahl) return;
    zutat.value = key;
    pFilter = { q: q.value.trim(), ingredient: zutatWahl, group: '', subgroup: '', page: 1, all: false };
    zustandInUrl(); resetSichtbar(); zeichnen();
  };
  const zutatMalen = () => {
    const eintraege = [{ key: '', name: 'Alle Zutaten' }, ...zutaten];
    const t = zutatFeld.value.trim().toLowerCase();
    zutatListe.replaceChildren(...eintraege
      .filter(z => !t || z.name.toLowerCase().includes(t))
      .map(z => el('button', {
        type: 'button', role: 'option', class: 'zutat-eintrag' + (z.key === zutatWahl ? ' ist-aktiv' : ''),
        'aria-selected': String(z.key === zutatWahl), onclick: () => zutatWaehlen(z.key),
      }, z.name)));
    if (!zutatListe.childElementCount) zutatListe.append(el('p', { class: 'meta' }, 'Keine Zutat gefunden.'));
  };
  zutatFeld.addEventListener('input', zutatMalen);
  zutat.addEventListener('click', () => {
    if (!zutatMenue.hidden) { zutatSchliessen(); return; }
    zutatMalen();
    zutatMenue.hidden = false;
    zutat.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', zutatAussen, true);
    document.addEventListener('keydown', zutatTaste);
    // Kein automatischer Fokus: sonst springt auf dem Handy sofort die Tastatur hoch.
  });
  const anzahl = el('p', { class: 'meta produkt-anzahl', 'aria-live': 'polite' });
  const inhalt = el('div', { class: 'produkt-inhalt' });
  const zuruecksetzen = el('button', { class: 'btn sek', type: 'button', hidden: true }, 'Filter zurücksetzen');
  // Werkzeuge ohne Kästchen: die Leiste steht frei über der Liste.
  const suche = el('div', { class: 'produkt-toolbar', role: 'group', 'aria-label': 'Produkte suchen' },
    suchfeld, zutatHalter, zuruecksetzen);
  const pfad = el('nav', { class: 'brotkrumen', 'aria-label': 'Produktpfad' });
  // Pfad links, Anzahl rechts auf derselben Höhe.
  const pfadZeile = el('div', { class: 'pfadzeile' }, pfad, anzahl);
  const fuss = el('p', { class: 'meta' }, 'Produktdaten: ',
    el('a', { href: 'https://world.openfoodfacts.org', target: '_blank', rel: 'noopener noreferrer' }, 'Open Food Facts'),
    ' (Datenbank ODbL, Bilder CC BY-SA 3.0)');
  let timer, stand = 0;

  const resetSichtbar = () => { zuruecksetzen.hidden = !(q.value.trim() || zutat.value || pFilter.group || pFilter.subgroup || pFilter.all || pFilter.recent); };
  const zeigeCode = async (code) => {
    pFilter = { ...produkteZurueck(), q: code };
    q.value = code;
    zutat.value = '';
    resetSichtbar();
    await zeichnen();
  };
  const pfadSetzen = (group, subgroup) => {
    if (!group) {
      pfad.replaceChildren(el('span', { 'aria-current': 'page' }, 'Produkte'));
      return;
    }
    pfad.replaceChildren(
      el('button', { type: 'button', onclick: () => zurueckEbene(() => { pFilter = produkteZurueck(); zustandInUrl(); resetSichtbar(); zeichnen(); }) }, 'Produkte'),
      el('span', {}, '›'),
      subgroup
        ? el('button', { type: 'button', onclick: () => zurueckEbene(() => {
            pFilter.group = group.key; pFilter.subgroup = ''; pFilter.page = 1; pFilter.all = false; zustandInUrl(); zeichnen();
          }) }, group.label)
        : el('span', { 'aria-current': 'page' }, group.label),
      subgroup ? el('span', {}, '›') : '',
      subgroup ? el('span', { 'aria-current': 'page' }, subgroup.label) : '');
  };

  const zeigeHauptordner = () => {
    anzahl.hidden = true;
    pfadSetzen(null, null);
    const kachel = zuletztKachel();
    inhalt.replaceChildren(
      el('div', { class: 'produkt-ordner-grid' }, ...[kachel].filter(Boolean), ...uebersicht.groups.map(g => produktOrdner(g, false, () => {
        pFilter.q = ''; pFilter.ingredient = ''; q.value = ''; zutat.value = '';
        pFilter.group = g.key; pFilter.subgroup = ''; pFilter.page = 1; pFilter.all = false;
        zustandInUrl();
        resetSichtbar(); zeichnen();
      }))));
  };

  const zeigeUnterordner = async (nr) => {
    const daten = await api('/product-categories?group=' + encodeURIComponent(pFilter.group));
    if (nr !== stand) return;
    const group = daten.group;
    anzahl.hidden = false;
    pfadSetzen(group, null);
    anzahl.textContent = `${anzahlText(group.count)} Produkte in ${group.label}`;
    inhalt.replaceChildren(
      el('div', { class: 'produkt-ordner-grid unterordner-grid' },
        produktOrdner({ key: '', label: `Alle Produkte in ${group.label}`, icon: '📚', count: group.count }, true, () => {
          pFilter.subgroup = ''; pFilter.all = true; pFilter.page = 1; zustandInUrl(); zeichnen();
        }),
        ...daten.subgroups.filter(g => g.count > 0).map(s => produktOrdner(s, true, () => {
          pFilter.subgroup = s.key; pFilter.all = false; pFilter.page = 1; zustandInUrl(); zeichnen();
        }))));
  };

  // Zuletzt angesehen: Barcodes aus dem Gerätespeicher, Daten frisch vom Katalog.
  const zeigeZuletzt = async (nr) => {
    anzahl.hidden = false;
    pfadSetzen({ key: 'zuletzt', label: 'Zuletzt angesehen' }, null);
    const liste = zuletztLesen();
    if (!liste.length) {
      anzahl.textContent = '';
      inhalt.replaceChildren(el('p', { class: 'hinweisbox' }, 'Noch nichts angesehen. Öffne ein Produkt, dann steht es hier.'));
      return;
    }
    anzahl.textContent = 'Wird geladen …';
    const treffer = await Promise.all(liste.map((e) => api('/products?q=' + encodeURIComponent(String(e.barcode)))
      .then((seite) => (seite.items ?? []).find((p) => String(p.barcode) === String(e.barcode)) ?? null)
      .catch(() => null)));
    if (nr !== stand) return;
    const produkte = treffer.filter(Boolean);
    anzahl.textContent = `${produkte.length} ${produkte.length === 1 ? 'Produkt' : 'Produkte'} · zuletzt angesehen`;
    inhalt.replaceChildren(
      produkte.length
        ? el('div', { class: 'produkte-karten' }, ...produkte.map(produktKarte))
        : el('p', { class: 'hinweisbox' }, 'Die zuletzt angesehenen Produkte gibt es nicht mehr im Katalog.'),
      el('div', { class: 'produkt-zuletzt-fuss' },
        el('button', { type: 'button', class: 'btn sek', onclick: () => { zuletztLeeren(); zeichnen(true); } }, 'Liste leeren')));
  };

  const zeigeProduktliste = async (nr) => {
    const params = new URLSearchParams({ page: String(pFilter.page), limit: '24' });
    if (pFilter.q) params.set('q', pFilter.q);
    if (pFilter.ingredient) params.set('ingredient', pFilter.ingredient);
    if (pFilter.group) params.set('group', pFilter.group);
    if (pFilter.subgroup) params.set('subgroup', pFilter.subgroup);
    const seite = await api('/products?' + params);
    if (nr !== stand) return;
    anzahl.hidden = false;
    let group = null, subgroup = null;
    if (pFilter.group) {
      group = uebersicht.groups.find(g => g.key === pFilter.group) || null;
      if (pFilter.subgroup) {
        const daten = await api('/product-categories?group=' + encodeURIComponent(pFilter.group));
        if (nr !== stand) return;
        group = daten.group;
        subgroup = daten.subgroups.find(s => s.key === pFilter.subgroup) || null;
      }
    }
    const start = seite.total ? seite.offset + 1 : 0;
    const ende = Math.min(seite.offset + seite.items.length, seite.total);
    anzahl.textContent = seite.total
      ? `${anzahlText(seite.total)} ${seite.total === 1 ? 'Produkt' : 'Produkte'} · ${anzahlText(start)}–${anzahlText(ende)} angezeigt`
      : 'Keine Produkte gefunden.';
    const offHinweis = seite.notice
      ? el('p', { class: 'hinweisbox', role: 'status' }, seite.notice)
      : null;
    const gehen = (ziel) => {
      if (ziel < 1 || ziel > seite.pages) return;
      pFilter.page = ziel;
      zustandInUrl();
      zeichnen(true);
    };
    pfadSetzen(group, subgroup);
    inhalt.replaceChildren(
      ...(offHinweis ? [offHinweis] : []),
      seite.items.length
        ? el('div', { class: 'produkte-karten' }, ...seite.items.map(produktKarte))
        : pFilter.q || pFilter.ingredient
          ? el('div', { class: 'hinweisbox' },
              el('p', {}, 'Dazu wurde nichts gefunden.'),
              el('button', { type: 'button', class: 'btn', onclick: () => produktAnlegen() }, 'Produkt anlegen'))
          : el('p', { class: 'hinweisbox' }, 'In diesem Ordner sind noch keine Produkte.'),
      produktSeiten(seite, gehen));
  };

  // Aus der leeren Suche heraus ein Produkt anlegen; Barcode/Name aus dem Suchfeld übernehmen.
  const produktAnlegen = () => {
    const text = pFilter.q.trim();
    const ean = /^\d{6,14}$/.test(text) ? text : '';
    produktHinzufuegen(ean, (code) => {
      pFilter = { ...produkteZurueck(), q: code };
      q.value = code;
      zutat.value = '';
      zustandInUrl();
      resetSichtbar();
      zeichnen();
    }, { name: ean ? '' : text });
  };

  const zeichnen = async (scroll = false) => {
    const nr = ++stand;
    resetSichtbar();
    anzahl.textContent = 'Wird geladen …';
    inhalt.replaceChildren();
    try {
      if (pFilter.recent) await zeigeZuletzt(nr);
      else if (pFilter.q || pFilter.ingredient || pFilter.all || pFilter.subgroup) await zeigeProduktliste(nr);
      else if (pFilter.group) await zeigeUnterordner(nr);
      else zeigeHauptordner();
      if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      if (nr === stand) inhalt.replaceChildren(el('p', { class: 'err', role: 'alert' }, fehlerText(e)));
    }
  };

  zuruecksetzen.addEventListener('click', () => {
    clearTimeout(timer);
    pFilter = produkteZurueck();
    q.value = ''; zutat.value = ''; resetSichtbar(); q.focus(); zeichnen();
  });
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      pFilter = { q: q.value.trim(), ingredient: zutat.value, group: '', subgroup: '', page: 1, all: false };
      resetSichtbar(); zeichnen();
    }, 250);
  });
  // Auswahl und Zurücksetzen laufen über die Aufklappliste (siehe zutatWaehlen).

  // Zuletzt angesehen: liegt als eigene Kachel in der Ordnerliste, nicht mehr über der Seite.
  const zuletztKachel = () => {
    const liste = zuletztLesen();
    if (!liste.length) return null;
    return karte(el, {
      als: 'button',
      groesse: 'reihe',
      klasse: 'produkt-ordner produkt-ordner-breit',
      direkt: true,
      attribute: {
        'aria-label': `Zuletzt angesehen, ${anzahlText(liste.length)} ${liste.length === 1 ? 'Produkt' : 'Produkte'}`,
        onclick: () => {
          pFilter = { ...produkteZurueck(), recent: true };
          q.value = ''; zutat.value = '';
          resetSichtbar(); zustandInUrl(); zeichnen(true);
        },
      },
      inhalt: [
        el('span', { class: 'produkt-ordner-icon', 'aria-hidden': 'true' }, '🕘'),
        el('span', { class: 'produkt-ordner-copy' },
          el('strong', {}, 'Zuletzt angesehen'),
          el('span', { class: 'produkt-ordner-count' }, `${anzahlText(liste.length)} ${liste.length === 1 ? 'Produkt' : 'Produkte'}`),
          el('span', { class: 'produkt-ordner-desc' }, 'Die Produkte, die du zuletzt offen hattest')),
      ],
    });
  };

  main.replaceChildren(seitenKopf('Produkte', [kiKopfKnopf(angezeigtesDatum), homeMenueKnopf(angezeigtesDatum, { widgets: false })], { datum: angezeigtesDatum }), suche, pfadZeile, inhalt, fuss);
  await zeichnen();
}

// Open Food Facts kennzeichnen: OFF-Export und handverlesene Produkte mit OFF-Herkunft (source „off…")
const vonOff = (p) => typeof p.source === 'string' && p.source.startsWith('off');
const nutriscore = (g) => (g ? el('span', { class: `ns ns-${g}`, title: `Nutri-Score ${g.toUpperCase()}`, 'aria-label': `Nutri-Score ${g.toUpperCase()}` }, g.toUpperCase()) : '');

const PRODUKT_FELDER = [
  ['kcal', 'kcal'], ['carbs', 'g KH'], ['sugar', 'davon Zucker'], ['protein', 'g Eiweiß'], ['fat', 'g Fett'],
  ['fiber', 'Ballaststoffe'], ['salt', 'Salz'],
];
// hinten steht die Einheit: Salz, Ballaststoffe und Zucker zuerst, kcal/KH/Eiweiß/Fett nachgestellt
const FELD_NACHGESTELLT = new Set(['kcal', 'carbs', 'protein', 'fat']);

function produktNaehrwerte(p) {
  return PRODUKT_FELDER.flatMap(([key, text]) => p[key] == null ? [] : [el('span', {},
    FELD_NACHGESTELLT.has(key) ? `${dez(p[key])} ${text}` : `${text} ${dez(p[key])} g`)]);
}

// Lebensmittelampel: Zucker und Salz ziehen nach unten, Eiweiß und Ballaststoffe nach oben.
// Bewertet nur, wenn mindestens zwei Werte vorliegen — sonst lieber kein Punkt als ein falscher.
const ampelSchalter = () => { try { return ls.get('budget-ampel') !== '0'; } catch { return true; } };
function ampelFuer(n = {}) {
  const zahl = (v) => (v != null && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
  let punkte = 0, geprueft = 0;
  const zucker = zahl(n.sugar);
  if (zucker != null) { geprueft++; punkte += zucker <= 5 ? 1 : zucker <= 15 ? 0 : -1; }
  const salz = zahl(n.salt);
  if (salz != null) { geprueft++; punkte += salz <= 0.3 ? 1 : salz <= 1.2 ? 0 : -1; }
  const eiweiss = zahl(n.protein);
  if (eiweiss != null) { geprueft++; punkte += eiweiss >= 10 ? 1 : 0; }
  const ballast = zahl(n.fiber);
  if (ballast != null) { geprueft++; punkte += ballast >= 3 ? 1 : 0; }
  if (geprueft < 2) return null;
  return punkte >= 2 ? 'gruen' : punkte >= 0 ? 'gelb' : 'rot';
}
function ampelPunkt(n) {
  if (!ampelSchalter()) return '';
  const stufe = ampelFuer(n);
  if (!stufe) return '';
  const text = { gruen: 'gute Wahl', gelb: 'mittelmäßig', rot: 'eher ungünstig' }[stufe];
  return el('span', { class: `ampel-punkt a-${stufe}`, title: `Lebensmittelampel: ${text} (je 100 g)`,
    'aria-label': `Lebensmittelampel: ${text}` });
}

function produktKarte(p) {
  const packung = p.pack_amount != null ? `Packung ${dez(p.pack_amount)} ${EINHEIT[p.pack_unit] ?? p.pack_unit}` : 'Packung unbekannt';
  const naehrwerte = produktNaehrwerte(p);
  // Nur die Grundwerte zählen: fehlende Ballaststoffe oder Zucker sind kein Mangel.
  const unvollstaendig = ['kcal', 'carbs', 'protein', 'fat'].some((key) => p[key] == null);
  const produktSeite = `https://world.openfoodfacts.org/product/${encodeURIComponent(p.barcode)}`;
  const kategorie = [...new Set([p.category_label, p.category_subgroup_label].filter(Boolean))].join(' · ') || 'Sonstiges';
  const oeffnen = () => produktDialog(p);
  return karte(el, {
    als: 'article',
    groesse: 'reihe',
    klasse: 'produkt produkt-oeffnen',
    direkt: true,
    attribute: {
      tabindex: '0', role: 'button', 'aria-label': `${p.name}: Details öffnen`,
      onclick: oeffnen,
      onkeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); oeffnen(); } },
    },
    inhalt: [bild({ ...p, title: p.name }, 'prod', p.name),
    el('div', {},
      el('h3', {}, ampelPunkt(p), p.name, ' ', nutriscore(p.nutriscore)),
      el('div', { class: 'meta' }, [p.brand, p.store].filter(Boolean).join(' · ') || '—'),
      el('div', {}, el('span', { class: 'pill kat' }, kategorie), el('span', { class: 'pill' }, packung),
        p.variant_count > 1 ? el('span', { class: 'pill', title: 'Gleiche Ware, mehrere Etiketten' }, `${p.variant_count} Etiketten`) : '',
        p.curated ? el('span', { class: 'pill' }, 'handverlesen') : '', p.ingredient_name ? el('span', { class: 'meta' }, p.ingredient_name) : ''),
      el('div', { class: 'naehr', 'aria-label': 'Nährwerte je 100 g' }, ...naehrwerte,
        unvollstaendig ? el('span', { class: 'naehr-hinweis' }, 'Nährwerte unvollständig') : ''),
      el('div', { class: 'meta' }, 'je 100 g · EAN ', p.barcode),
      vonOff(p) ? el('p', { class: 'nachweis' }, 'Quelle: ',
        el('a', { href: produktSeite, target: '_blank', rel: 'noopener noreferrer' }, 'Open Food Facts'),
        ' · ODbL', p.image_url ? ' · Bild CC BY-SA 3.0' : '')
        : (p.image_url ? nachweis(null, p.license, p.image_source) : '')),
    ],
  });
}


async function inZwischenablage(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch {}
  try {
    const feld = el('textarea', { style: 'position:fixed;top:-1000px;left:-1000px;opacity:0;pointer-events:none' });
    feld.value = text;
    document.body.append(feld);
    feld.focus();
    feld.select();
    const ok = document.execCommand('copy');
    feld.remove();
    return ok;
  } catch {
    return false;
  }
}

// Produktbild groß über der Seite zeigen, statt einen neuen Tab zu öffnen.
// Wichtig: eigener History-Eintrag wie bei jedem Dialog, sonst verbraucht der
// erste Zurück-Druck den Eintrag des darunterliegenden Fensters.
function bildGrossZeigen(src, alt = '') {
  if (!src) return;
  const dlg = el('dialog', { class: 'bild-gross', 'aria-label': alt || 'Produktbild' });
  dlg.dataset.history = '1';
  dlg.append(el('img', { src, alt, decoding: 'async' }));
  // Tipp irgendwo oder Escape schließt wieder.
  dlg.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => {
    dlg.remove();
    if (!dlg.dataset.ohneHistory && history.state?.dialog) { dialogRueckkehr = true; history.back(); }
  }, { once: true });
  document.body.append(dlg);
  dlg.showModal();
  history.pushState({ dialog: true, tiefe: tiefeJetzt() + 1 }, '');
}

// Zuletzt verwendete Produkte: kleiner Steckbrief im Browser, damit die Kachel
// ohne Nachladen funktioniert. Nur Anzeige-Daten, keine Wahrheit.
const ZULETZT_SCHLUESSEL = 'kostbar.produkte.zuletzt';
function zuletztLesen() {
  try {
    const roh = JSON.parse(localStorage.getItem(ZULETZT_SCHLUESSEL) || '[]');
    return Array.isArray(roh) ? roh.filter((e) => e && e.barcode && e.name).slice(0, 6) : [];
  } catch { return []; }
}
function zuletztMerken(p) {
  try {
    const kurz = {
      barcode: String(p.barcode), name: p.name, brand: p.brand ?? null, image_url: p.image_url ?? null,
      kcal: p.kcal ?? null, carbs: p.carbs ?? null, protein: p.protein ?? null, fat: p.fat ?? null,
      pack_amount: p.pack_amount ?? null, pack_unit: p.pack_unit ?? null, source: p.source ?? null,
    };
    const ohne = zuletztLesen().filter((e) => String(e.barcode) !== kurz.barcode);
    localStorage.setItem(ZULETZT_SCHLUESSEL, JSON.stringify([kurz, ...ohne].slice(0, 6)));
  } catch { /* privater Modus */ }
}
function zuletztLeeren() {
  try { localStorage.removeItem(ZULETZT_SCHLUESSEL); } catch { /* privater Modus */ }
}

function produktDialog(p, date = angezeigtesDatum) {
  zuletztMerken(p);
  const packung = p.pack_amount != null ? `Packung ${dez(p.pack_amount)} ${EINHEIT[p.pack_unit] ?? p.pack_unit}` : 'Packung unbekannt';
  const kategorie = [...new Set([p.category_label, p.category_subgroup_label].filter(Boolean))].join(' · ') || 'Sonstiges';
  const produktSeite = `https://world.openfoodfacts.org/product/${encodeURIComponent(p.barcode)}`;
  // Nur die Grundwerte zählen: fehlende Ballaststoffe oder Zucker sind kein Mangel.
  const unvollstaendig = ['kcal', 'carbs', 'protein', 'fat'].some((key) => p[key] == null);
  const grossbild = bild({ ...p, title: p.name }, 'prod-gross', p.name);
  const bildflaeche = p.image_url
    ? el('button', { type: 'button', class: 'produkt-grossbild',
        title: 'Bild größer anzeigen', 'aria-label': 'Bild größer anzeigen',
        onclick: () => bildGrossZeigen(p.image_url, p.name) }, grossbild)
    : el('div', { class: 'produkt-grossbild' }, grossbild);
  const teilenKnopf = el('button', { type: 'button', class: 'btn sek produkt-dialog-teilen' }, 'Teilen');
  teilenKnopf.addEventListener('click', async () => {
    const text = [p.name, p.brand].filter(Boolean).join(' · ');
    // Link sofort kopieren, damit er auch ohne Teilen-Dialog in der Zwischenablage liegt.
    const kopie = inZwischenablage(`${text}\n${produktSeite}`);
    if (navigator.share) {
      try {
        await navigator.share({ title: p.name, text, url: produktSeite });
        return;
      } catch (fehler) {
        if (fehler?.name === 'AbortError') return;
      }
    }
    if (await kopie) {
      teilenKnopf.textContent = 'Link kopiert';
      setTimeout(() => { teilenKnopf.textContent = 'Teilen'; }, 2000);
    } else {
      window.prompt('Produktlink kopieren:', produktSeite);
    }
  });
  // Hinzufügen ganz rechts: öffnet ein zweites Fenster mit Menge und Einheit.
  const hinzuKnopf = el('button', { type: 'button', class: 'btn produkt-dialog-hinzu' }, 'Hinzufügen');
  hinzuKnopf.addEventListener('click', () => produktMengeDialog(p, (anzahl) => {
    hinzuKnopf.textContent = anzahl > 1 ? `Eingetragen ✓ (${anzahl})` : 'Eingetragen ✓';
    setTimeout(() => { hinzuKnopf.textContent = 'Hinzufügen'; }, 2400);
  }, date));
  const dlg = dialogOeffnen(el('div', { class: 'produkt-dialog' },
    bildflaeche,
    el('h2', { class: 'produkt-dialog-titel' }, ampelPunkt(p), p.name, ' ', nutriscore(p.nutriscore)),
    el('p', { class: 'meta' }, [p.brand, p.store].filter(Boolean).join(' · ') || '—'),
    el('div', { class: 'produkt-dialog-pillen' },
      el('span', { class: 'pill kat' }, kategorie), el('span', { class: 'pill' }, packung),
      p.curated ? el('span', { class: 'pill' }, 'handverlesen') : ''),
    el('div', { class: 'naehr produkt-dialog-naehr', 'aria-label': 'Nährwerte je 100 g' },
      ...produktNaehrwerte(p),
      unvollstaendig ? el('span', { class: 'naehr-hinweis' }, 'Nährwerte unvollständig') : ''),
    el('p', { class: 'meta' }, 'je 100 g · EAN ', p.barcode),
    vonOff(p)
      ? el('p', { class: 'nachweis' }, 'Quelle: ',
          el('a', { href: produktSeite, target: '_blank', rel: 'noopener noreferrer' }, 'Open Food Facts'),
          ' · ODbL', p.image_url ? ' · Bild CC BY-SA 3.0' : '')
      : (p.image_url ? nachweis(null, p.license, p.image_source) : ''),
    el('div', { class: 'produkt-dialog-fuss' },
      teilenKnopf,
      el('button', { type: 'button', class: 'btn sek produkt-dialog-schliessen', onclick: () => dlg.close() }, 'Schließen'),
      hinzuKnopf),
    ), p.name);
  // Kein ✕ im Produkt-Pop-up: Schließen über die Leiste unten, Klick daneben oder Escape.
  dlg.querySelector('.mz-dialog-close')?.remove();
  dlg.addEventListener('click', (event) => { if (event.target === dlg) dlg.close(); });
  return dlg;
}

// Zweites Fenster: Menge, Einheit, Mahlzeit. Die Nährwerte rechnen live mit,
// damit man vor dem Eintragen sieht, was auf dem Teller landet.
function rolleFuer(unit) {
  if (unit === 'ml') return 'getraenk';
  const stunde = new Date().getHours();
  if (stunde < 11) return 'fruehstueck';
  if (stunde < 15) return 'mittag';
  if (stunde < 18) return 'snack';
  return 'abend';
}

// Rezept-Portionen: gleiche Auswahl wie beim Produkt, aber in Portionen.
function rezeptMengeDialog(r, p) {
  const basisPortionen = Number(p?.factor) > 0 ? Number(p.factor) : 1;
  const basis = {
    kcal: Number(p?.kcal ?? r.kcal) || 0,
    carbs: Number(p?.carbs ?? r.carbs) || 0,
    protein: Number(p?.protein ?? r.protein) || 0,
    fat: Number(p?.fat ?? r.fat) || 0,
  };
  const zahl = el('input', { type: 'number', class: 'menge-feld', min: '0.25', step: '0.25', inputmode: 'decimal',
    value: String(basisPortionen), 'aria-label': 'Portionen' });
  const minus = el('button', { type: 'button', class: 'menge-schritt', 'aria-label': 'Weniger' }, '−');
  const plus = el('button', { type: 'button', class: 'menge-schritt', 'aria-label': 'Mehr' }, '+');
  const chipWerte = [0.5, 1, 1.5, 2];
  const chipReihe = el('div', { class: 'menge-einheiten', role: 'group', 'aria-label': 'Portionen' });
  const chips = chipWerte.map((wert) => {
    const knopf = el('button', { type: 'button', class: 'menge-chip', 'aria-pressed': 'false' },
      `${String(wert).replace('.', ',')} ${wert === 1 ? 'Portion' : 'Portionen'}`);
    knopf.addEventListener('click', () => { zahl.value = String(wert); rechnen(); });
    chipReihe.append(knopf);
    return knopf;
  });
  const wertKcal = el('strong', { class: 'menge-wert-zahl' });
  const wertKh = el('strong', { class: 'menge-wert-zahl' });
  const wertEiweiss = el('strong', { class: 'menge-wert-zahl' });
  const wertFett = el('strong', { class: 'menge-wert-zahl' });
  const mengeWerte = el('div', { class: 'menge-werte' },
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'kcal'), wertKcal),
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'Kohlenhydrate'), wertKh),
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'Eiweiß'), wertEiweiss),
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'Fett'), wertFett));
  const fehler = el('p', { class: 'err', role: 'alert' });
  const eintragen = el('button', { type: 'button', class: 'btn' }, 'Eintragen');
  const betrag = () => Number(String(zahl.value).replace(',', '.')) || 0;

  const rechnen = () => {
    const portionen = betrag();
    const faktor = basisPortionen > 0 ? portionen / basisPortionen : 0;
    wertKcal.textContent = `${Math.round(basis.kcal * faktor).toLocaleString('de-DE')} kcal`;
    wertKh.textContent = `${(basis.carbs * faktor).toFixed(1).replace('.', ',')} g`;
    wertEiweiss.textContent = `${(basis.protein * faktor).toFixed(1).replace('.', ',')} g`;
    wertFett.textContent = `${(basis.fat * faktor).toFixed(1).replace('.', ',')} g`;
    chips.forEach((knopf, i) => knopf.setAttribute('aria-pressed', String(Math.abs(portionen - chipWerte[i]) < 0.001)));
    eintragen.disabled = !(portionen > 0);
  };

  minus.addEventListener('click', () => {
    zahl.value = String(Math.max(0.25, Math.round((betrag() - 0.25) * 100) / 100));
    rechnen();
  });
  plus.addEventListener('click', () => {
    zahl.value = String(Math.round((betrag() + 0.25) * 100) / 100);
    rechnen();
  });
  zahl.addEventListener('input', rechnen);

  eintragen.addEventListener('click', async () => {
    const portionen = betrag();
    if (!(portionen > 0)) { fehler.textContent = 'Bitte eine Portion eintragen.'; return; }
    eintragen.disabled = true;
    fehler.textContent = '';
    try {
      await api('/diary', { method: 'POST', offline: true, body: {
        date: angezeigtesDatum, status: 'eaten', role: r.role,
        source_type: 'recipe', source_id: String(r.id),
        amount: portionen, unit: 'portion',
        time: HEUTE_UHR.format(new Date()),
      } });
      dlg.close();
      zeigeGespeichert(`„${r.title}“ für ${formatDate(angezeigtesDatum)} eingetragen.`);
    } catch (fehlerApi) {
      fehler.textContent = 'Konnte nicht eintragen. ' + fehlerText(fehlerApi);
      eintragen.disabled = false;
    }
  });

  const dlg = dialogOeffnen(el('div', { class: 'produkt-dialog menge-dialog' },
    el('h2', { class: 'produkt-dialog-titel' }, 'Hinzufügen'),
    el('p', { class: 'meta menge-produkt' }, r.title),
    el('p', { class: 'meta' }, [ROLLEN[r.role], formatDate(angezeigtesDatum)].filter(Boolean).join(' · ')),
    el('div', { class: 'menge-stepper' }, minus, zahl, plus),
    chipReihe,
    mengeWerte,
    fehler,
    el('div', { class: 'produkt-dialog-fuss menge-fuss' },
      el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Abbrechen'),
      eintragen),
  ), 'Hinzufügen');
  dlg.classList.add('menge-fenster');
  dlg.querySelector('.mz-dialog-close')?.remove();
  dlg.addEventListener('click', (event) => { if (event.target === dlg) dlg.close(); });
  rechnen();
  return dlg;
}

function produktMengeDialog(p, onFertig, date = angezeigtesDatum) {
  const packEinheit = ['g', 'ml', 'stk'].includes(String(p.pack_unit ?? '')) ? String(p.pack_unit) : null;
  const packMenge = Number(p.pack_amount) > 0 ? Number(p.pack_amount) : null;
  const pro100 = { kcal: Number(p.kcal) || 0, carbs: Number(p.carbs) || 0, protein: Number(p.protein) || 0, fat: Number(p.fat) || 0 };
  const einheiten = [['g', 'g'], ['ml', 'ml'], ['l', 'Liter']];
  if (packMenge && packEinheit) einheiten.push(['stk', 'Packung']);
  let einheit = packEinheit === 'ml' ? 'ml' : 'g';

  // Gramm bzw. Milliliter für die gewählte Eingabe — Liter rechnen wir in Milliliter um,
  // Stück über die Packungsgröße, damit die Werte stimmen.
  const grammFuer = (betrag, e) => {
    if (e === 'l') return betrag * 1000;
    if (e === 'stk') return packMenge ? betrag * packMenge : betrag;
    return betrag;
  };
  const alsEintrag = (betrag, e) => (e === 'l' ? { amount: Math.round(betrag * 1000), unit: 'ml' } : { amount: betrag, unit: e });

  const zahl = el('input', { type: 'number', class: 'menge-feld', min: '0', step: 'any', inputmode: 'decimal',
    value: einheit === 'ml' ? '250' : '100', 'aria-label': 'Menge' });
  const minus = el('button', { type: 'button', class: 'menge-schritt', 'aria-label': 'Weniger' }, '−');
  const plus = el('button', { type: 'button', class: 'menge-schritt', 'aria-label': 'Mehr' }, '+');
  const chipReihe = el('div', { class: 'menge-einheiten', role: 'group', 'aria-label': 'Einheit' });
  const chips = einheiten.map(([wert, text]) => {
    const knopf = el('button', { type: 'button', class: 'menge-chip', 'aria-pressed': 'false', 'data-einheit': wert }, text);
    knopf.addEventListener('click', () => einheitWechseln(wert));
    chipReihe.append(knopf);
    return knopf;
  });
  const wertKcal = el('strong', { class: 'menge-wert-zahl' });
  const wertKh = el('strong', { class: 'menge-wert-zahl' });
  const wertEiweiss = el('strong', { class: 'menge-wert-zahl' });
  const wertFett = el('strong', { class: 'menge-wert-zahl' });
  const wertSalz = el('strong', { class: 'menge-wert-zahl' });
  const mengeWerte = el('div', { class: 'menge-werte' },
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'kcal'), wertKcal),
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'Kohlenhydrate'), wertKh),
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'Eiweiß'), wertEiweiss),
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'Fett'), wertFett),
    el('div', { class: 'menge-wert' }, el('span', { class: 'menge-wert-titel' }, 'Salz'), wertSalz));
  const mengeHinweis = el('p', { class: 'meta menge-hinweis' });
  const fehler = el('p', { class: 'err', role: 'alert' });
  const eintragen = el('button', { type: 'button', class: 'btn' }, 'Eintragen');

  const betrag = () => Number(String(zahl.value).replace(',', '.')) || 0;

  const rechnen = () => {
    const e = einheit;
    const gramm = grammFuer(betrag(), e);
    const faktor = gramm / 100;
    wertKcal.textContent = `${Math.round(pro100.kcal * faktor).toLocaleString('de-DE')} kcal`;
    wertKh.textContent = `${(pro100.carbs * faktor).toFixed(1).replace('.', ',')} g`;
    wertEiweiss.textContent = `${(pro100.protein * faktor).toFixed(1).replace('.', ',')} g`;
    wertFett.textContent = `${(pro100.fat * faktor).toFixed(1).replace('.', ',')} g`;
    wertSalz.textContent = p.salt == null ? '—' : `${(Number(p.salt) * faktor).toFixed(2).replace('.', ',')} g`;
    const { amount, unit } = alsEintrag(betrag(), e);
    mengeHinweis.textContent = amount > 0
      ? `${String(amount).replace('.', ',')} ${EINHEIT[unit] ?? unit}${unit === 'stk' && packMenge ? ` · ${Math.round(gramm).toLocaleString('de-DE')} ${packEinheit ?? 'g'}` : ''}`
      : 'Menge eintragen';
    for (const knopf of chips) knopf.setAttribute('aria-pressed', String(knopf.dataset.einheit === e));
  };

  function einheitWechseln(neu) {
    const alt = einheit;
    if (neu === alt) return;
    // Beim Wechsel umrechnen, damit aus 250 ml nicht plötzlich 250 Liter werden.
    const gramm = grammFuer(betrag(), alt);
    einheit = neu;
    if (neu === 'stk' && packMenge) zahl.value = String(Math.max(0.5, Math.round((gramm / packMenge) * 10) / 10));
    else if (alt === 'stk' && packMenge) zahl.value = String(Math.round(gramm));
    else if (neu === 'l') zahl.value = String(Math.round((gramm / 1000) * 100) / 100);
    else if (alt === 'l') zahl.value = String(Math.round(gramm));
    rechnen();
  }

  const schritt = () => (einheit === 'stk' ? 1 : einheit === 'l' ? 0.25 : 50);
  minus.addEventListener('click', () => {
    zahl.value = String(Math.max(0, Math.round((betrag() - schritt()) * 100) / 100));
    rechnen();
  });
  plus.addEventListener('click', () => {
    zahl.value = String(Math.round((betrag() + schritt()) * 100) / 100);
    rechnen();
  });
  zahl.addEventListener('input', rechnen);

  let anzahl = 0;
  eintragen.addEventListener('click', async () => {
    const { amount, unit } = alsEintrag(betrag(), einheit);
    if (!(amount > 0)) { fehler.textContent = 'Bitte eine Menge eintragen.'; return; }
    eintragen.disabled = true;
    fehler.textContent = '';
    try {
      await api('/diary', { method: 'POST', offline: true, body: {
        date, status: 'eaten', role: rolleFuer(unit),
        source_type: 'product', source_id: String(p.barcode),
        amount, unit, grams: Math.round(grammFuer(betrag(), einheit) * 10) / 10,
        time: HEUTE_UHR.format(new Date()),
      } });
      zuletztMerken(p);
      anzahl += 1;
      eintragen.textContent = 'Eingetragen ✓';
      dlg.close();
      onFertig?.(anzahl);
    } catch (fehlerApi) {
      fehler.textContent = 'Konnte nicht eintragen. ' + fehlerText(fehlerApi);
      eintragen.disabled = false;
    }
  });

  const dlg = dialogOeffnen(el('div', { class: 'produkt-dialog menge-dialog' },
    el('h2', { class: 'produkt-dialog-titel' }, 'Hinzufügen'),
    date !== todayIso() ? el('p', { class: 'meta menge-datum' }, `Für ${formatDate(date)}`) : '',
    el('p', { class: 'meta menge-produkt' }, [p.name, p.brand].filter(Boolean).join(' · ')),
    el('div', { class: 'menge-stepper' }, minus, zahl, plus),
    chipReihe,
    mengeHinweis,
    mengeWerte,
    fehler,
    el('div', { class: 'produkt-dialog-fuss menge-fuss' },
      el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Abbrechen'),
      eintragen),
    ), 'Hinzufügen');
  dlg.classList.add('menge-fenster');
  dlg.querySelector('.mz-dialog-close')?.remove();
  dlg.addEventListener('click', (event) => { if (event.target === dlg) dlg.close(); });
  rechnen();
  return dlg;
}

// Akzentfarben aus dem Glas-Theme.
const AKZENTE = [
  ['green', 'Grün'], ['blue', 'Blau'], ['violet', 'Violett'], ['teal', 'Türkis'],
  ['gold', 'Gold'], ['rose', 'Rosé'], ['aurora', 'Aurora'], ['graphit', 'Graphit'],
];
const AKZENT_SCHLUESSEL = 'kostbar-akzent';
const FARBEN_SCHLUESSEL = 'kostbar-farben';
const SCHRIFT_SCHLUESSEL = 'kostbar-schrift';
const EINHEITEN_SCHLUESSEL = 'kostbar-einheiten';
// Download der Android-Fassung: versionierte Datei im Download-Ordner.
const ANDROID_VERSION = "1.1.42";
const ANDROID_DOWNLOAD = `/download/kostbar-${ANDROID_VERSION}.apk`;
const APP_VERSION = "1.1.42 · Build 134";
const farbenLesen = () => { try { return ls.get('farben') === 'hell' ? 'hell' : 'dunkel'; } catch { return 'dunkel'; } };
const farbenAnwenden = (wahl) => {
  const wert = wahl === 'system'
    ? (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'hell' : 'dunkel')
    : wahl;
  document.body.dataset.farben = wert;
};
const farbenSetzen = (wahl) => {
  try { ls.set('farben', wahl); } catch { /* privater Modus */ }
  farbenAnwenden(wahl);
};
const schriftLesen = () => { try { const n = Number(ls.get('schrift')); return n >= 85 && n <= 125 ? n : 100; } catch { return 100; } };
const schriftAnwenden = (prozent) => {
  const p = Math.min(125, Math.max(85, Number(prozent) || 100));
  document.documentElement.style.fontSize = `${p}%`;
};
const schriftSetzen = (prozent) => {
  const p = Math.min(125, Math.max(85, Number(prozent) || 100));
  try { ls.set('schrift', String(p)); } catch { /* privater Modus */ }
  schriftAnwenden(p);
};
const fotosLesen = () => { try { return ls.get('fotos') !== '0'; } catch { return true; } };
const fotosSetzen = (an) => { try { ls.set('fotos', an ? '1' : '0'); } catch { /* privater Modus */ } };
let personaDaten = null;
async function personaLaden() {
  try { personaDaten = await api('/persona'); } catch { personaDaten = null; }
  return personaDaten;
}
const budgetLesen = (key) => { try { return ls.get('budget-' + key) !== '0'; } catch { return false; } };
const erinnerungLesen = (art) => { try { return ls.get('erinnerung-' + art) === '1'; } catch { return false; } };
const erinnerungSetzen = (art, an) => { try { ls.set('erinnerung-' + art, an ? '1' : '0'); } catch { /* privater Modus */ } };
const fotoDirektLesen = () => { try { return ls.get('foto-direkt') === '1'; } catch { return false; } };
const fotoDirektSetzen = (an) => { try { ls.set('foto-direkt', an ? '1' : '0'); } catch { /* privater Modus */ } };
const einheitenLesen = () => { try { return ls.get('einheiten') === 'imperial' ? 'imperial' : 'metrisch'; } catch { return 'metrisch'; } };
const einheitenSetzen = (wahl) => { try { ls.set('einheiten', wahl === 'imperial' ? 'imperial' : 'metrisch'); } catch { /* privater Modus */ } };
const farbenName = () => (farbenLesen() === 'hell' ? 'Hell' : 'Dunkel');
function akzentLesen() {
  try {
    const key = ls.get('akzent');
    return AKZENTE.some(([k]) => k === key) ? key : 'green';
  } catch { return 'green'; }
}
function akzentSetzen(key) {
  const wahl = AKZENTE.some(([k]) => k === key) ? key : 'green';
  document.body.dataset.akzent = wahl;
  try { ls.set('akzent', wahl); } catch { /* ohne Speicher bleibt die Wahl für die Sitzung */ }
}
akzentSetzen(akzentLesen());
farbenAnwenden(farbenLesen());
schriftSetzen(schriftLesen());


// ---------- Profil: Einrichtung (G2, max. 6 Fragen) und Einstellungen ----------
const AUSWAHL = {
  sex: [['w', 'Frau'], ['m', 'Mann'], ['d', 'divers']],
  activity: [['wenig', 'wenig (viel Sitzen)'], ['mittel', 'mittel (oft auf den Beinen)'], ['viel', 'viel (körperliche Arbeit, Sport)']],
  goal: [['halten', 'Gewicht halten'], ['langsam', 'Langsam abnehmen'], ['abnehmen', 'Abnehmen'], ['muskelaufbau', 'Muskelaufbau']],
  diabetes: [['kein', 'kein Diabetes'], ['typ2', 'Typ 2 ohne Tabletten'], ['typ2_tabletten', 'Typ 2 mit Tabletten'], ['typ1_insulin', 'Typ 1 oder mit Insulin']],
  diet: [['alles', 'alles'], ['vegetarisch', 'vegetarisch']],
};
let profilDaten = null; // Antwort von GET /api/profile

function darstellungKarte() {
  const liste = el('div', { class: 'darstellung-liste', role: 'group', 'aria-label': 'Darstellung' });
  const karte = el('section', { class: 'card' }, el('h3', {}, 'Darstellung'),
    el('p', { class: 'meta' }, 'Wie Karten, Rahmen und Abstände aussehen. Gilt sofort und wird auf diesem Gerät gespeichert.'),
    liste);
  const waehlen = (key) => {
    stilSetzen(key);
    ls.set('stil', key);
    for (const knopf of liste.querySelectorAll('.darstellung-wahl')) {
      knopf.setAttribute('aria-pressed', String(knopf.dataset.stil === key));
    }
  };
  for (const [key, name, text] of STILE) {
    liste.append(el('button', {
      type: 'button', class: 'darstellung-wahl', 'data-stil': key,
      'aria-pressed': String(stilLesen() === key),
      onclick: () => waehlen(key),
    }, el('strong', {}, name), el('span', {}, text)));
  }
  return karte;
}

async function profil() {
  const inhalt = el('div', { class: 'profil-dialog profil-neu profil-zentrale' });
  const dlg = dialogOeffnen(inhalt, 'Profil');
  dlg.classList.add('profil-fenster', 'profil-zentrale-fenster');
  const neu = async () => {
    const scroll = dlg.scrollTop;
    inhalt.replaceChildren(el('p', { class: 'meta', role: 'status' }, 'Wird geladen …'));
    try {
      const [daten, kontoJetzt] = await Promise.all([
        api('/profile'), api('/konto/ich').catch(() => null),
      ]);
      profilDaten = daten;
      const p = daten.profile;
      const status = el('p', { class: 'profil-status err', role: 'status', 'aria-live': 'polite' });
      const oeffnen = async (bereich) => {
        const unterdialog = bereich === 'information' ? profilInformation()
          : bereich === 'essen' ? await profilDetails('essen')
          : await (bereich === 'sprache-einheiten'
            ? profilEinstellungen() : einstellungenBereich(bereich, () => {}));
        unterdialog.addEventListener('close', neu, { once: true });
      };
      const kachel = (symbol, name, text, bereich) => el('button', {
        type: 'button', class: 'profil-kachel', onclick: () => oeffnen(bereich).catch(fehler),
      }, el('span', { class: 'profil-kachel-symbol', 'aria-hidden': 'true' }, symbol),
      el('strong', {}, name), el('span', { class: 'profil-kachel-detail' }, text));
      const persoenlich = async () => {
        const details = await profilDetails();
        details.addEventListener('close', neu, { once: true });
      };
      const farbe = { hell: 'Hell', dunkel: 'Dunkel', system: 'System' }[farbenLesen()] ?? 'System';
      const stil = STILE.find(([key]) => key === stilLesen())?.[1] ?? 'Gruppen';
      const akzent = AKZENTE.find(([key]) => key === akzentLesen())?.[1] ?? 'Grün';
      inhalt.replaceChildren(
        el('h2', { class: 'profil-zentrale-titel' }, 'Profil'),
        p ? profilKopf(p, daten.targets, () => persoenlich().catch(fehler), kontoJetzt?.email ?? '', daten.weight?.weight_kg ?? null, true)
          : el('button', { type: 'button', class: 'p-kopf profil-einrichten', onclick: () => { dlg.close(); oeffneAssistent().catch(fehler); } },
            el('span', { class: 'p-avatar', 'aria-hidden': 'true' }, (kontoJetzt?.name || 'D').charAt(0).toUpperCase()),
            el('strong', { class: 'p-name' }, kontoJetzt?.name || 'Dein Profil'),
            el('span', { class: 'p-mail' }, kontoJetzt?.email ?? ''),
            el('span', { class: 'p-ziel' }, 'Persönliche Tagesziele einrichten'),
            el('span', { class: 'p-bearbeiten' }, 'Profil einrichten ›')),
        el('div', { class: 'profil-kacheln', 'aria-label': 'Einstellungen' },
          kachel('◐', 'Darstellung', `${stil} · ${farbe} · ${akzent} · ${schriftLesen()} %`, 'darstellung'),
          kachel('⌘', 'Sprache & Einheiten', `Deutsch · ${einheitenLesen() === 'imperial' ? 'lb, ft' : 'kg, cm'}`, 'sprache-einheiten'),
          kachel('✦', 'KI', 'Tonfall, Stimme und Direkteintragen', 'ki'),
          kachel('♧', 'Essen', 'Vorlieben, Allergien und Kochen', 'essen')),
        el('section', { class: 'p-gruppe' },
          el('h3', { class: 'p-abschnitt' }, 'Daten'),
          schalterZeile('Fotos aufbewahren', fotosLesen(), async (an) => { fotosSetzen(an); })),
        status,
        el('section', { class: 'p-gruppe' },
          el('h3', { class: 'p-abschnitt' }, 'Selten gebraucht'),
          profilZeile('Benachrichtigungen', 'Eintragen und Trinken', () => oeffnen('benachrichtigungen').catch(fehler)),
          profilZeile('Berechtigungen', 'Health Connect', () => oeffnen('health').catch(fehler)),
          ...(kontoJetzt?.verwalter ? [profilZeile('Einladungen', 'Neue Konten', () => oeffnen('einladungen').catch(fehler))] : []),
          profilZeile('Informationen', `Web-Version ${APP_VERSION}`, () => oeffnen('information').catch(fehler))),
        el('div', { class: 'profil-abschluss' },
          el('button', { type: 'button', class: 'profil-konto-loeschen', onclick: () => kontoLoeschen(neu) }, 'Konto löschen'),
          el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen')));
      dlg.scrollTop = scroll;
    } catch (error) {
      inhalt.replaceChildren(el('p', { class: 'err', role: 'alert' }, fehlerText(error)),
        el('button', { type: 'button', class: 'btn sek', onclick: neu }, 'Erneut versuchen'));
    }
  };
  await neu();
  return dlg;
}

function profilInformation() {
  const capacitor = globalThis.window?.Capacitor;
  const androidVersion = capacitor?.isNativePlatform?.()
    ? el('li', {}, 'Android-Version wird gelesen …') : null;
  const info = el('div', { class: 'profil-information' },
    el('div', { class: 'home-menue-info-kopf' },
      el('img', {
        class: 'home-menue-info-logo', src: '/icon-192.png?v=20261129-1',
        alt: '', width: '56', height: '56', loading: 'lazy',
      }),
      el('h2', {}, 'Kostbar')),
    el('p', { class: 'home-menue-info-text' },
      'Kostbar ist dein Ernährungs- und Gesundheitstagebuch: Mahlzeiten, Kalorien, Makros, Wasser, Gewicht, Blutzucker und Aktivität an einem Ort. Übersichtlich und ohne Werbung.'),
    el('ul', { class: 'home-menue-info-liste' },
      el('li', {}, `Web-Version ${APP_VERSION}`),
      androidVersion,
      el('li', {}, 'Keine Werbung, kein Tracking, keine Weitergabe an Dritte. Die Daten liegen auf dem eigenen Kostbar-Server.')),
    el('h3', { class: 'p-abschnitt' }, 'Hilfe'),
    el('p', { class: 'home-menue-info-text' }, 'Foto schicken oder eine Frage in den Chat — die KI schätzt die Werte und trägt sie auf Wunsch direkt ein.'),
    el('p', { class: 'home-menue-info-text' }, 'Im Profil findest du persönliche Angaben, App-Einstellungen und Verbindungen.'),
    el('h3', { class: 'p-abschnitt' }, 'Open Food Facts'),
    el('p', { class: 'home-menue-info-text' },
      'In Kostbar gespeicherte Produktdaten und Produktfotos werden automatisch über das zentrale Open-Food-Facts-Konto gepflegt. Das gilt für alle Kostbar-Konten und für künftig hinzugefügte Produkte. Übertragen werden nur Produkt- und Etikettinformationen, keine persönlichen Profil-, Tagebuch- oder Gesundheitsdaten.'),
    el('h3', { class: 'p-abschnitt' }, 'Lizenzen & Hinweise'),
    el('p', { class: 'home-menue-info-text' }, 'Kostbar ist ein Gerüst für deinen Alltag, keine Therapie. Ernährungsberatung und Ärztin oder Arzt gehen vor — besonders bei Diabetes-Medikamenten oder Insulin.'),
    el('p', { class: 'home-menue-info-text' }, 'Code: MIT-Lizenz. Produktdaten: Open Food Facts (ODbL), Produktbilder: CC BY-SA 3.0. Rezepte zum Teil aus dem Wikibooks-Kochbuch (CC BY-SA), KI-Bilder mit FLUX.2 [klein] 4B (Apache 2.0).'),
    el('p', { class: 'home-menue-info-download' },
      el('a', {
        href: ANDROID_DOWNLOAD, target: '_blank', rel: 'noopener noreferrer',
      }, `Android-App herunterladen (${ANDROID_VERSION})`)),
    el('p', { class: 'home-menue-info-recht' },
      el('a', { href: '#', 'data-recht': 'datenschutz' }, 'Datenschutz'),
      ' · ',
      el('a', { href: '#', 'data-recht': 'agb' }, 'AGB')));
  const dlg = dialogOeffnen(info, 'Informationen');
  dlg.classList.add('profil-fenster', 'profil-bereich-fenster');
  info.append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Schließen')));
  if (androidVersion) {
    Promise.resolve().then(() => capacitor.Plugins?.Kostbar?.appInfo?.()).then(version => {
      if (!version?.versionName || !version.versionCode) throw new Error('Android-Version fehlt');
      androidVersion.textContent = `Android-Version ${version.versionName} (Code ${version.versionCode})`;
    }).catch(() => {
      androidVersion.textContent = 'Android-Version nicht verfügbar';
    });
  }
  return dlg;
}

async function profilEinstellungen() {
  const inhalt = el('div', { class: 'profil-dialog profil-neu' });
  const titel = 'Sprache & Einheiten';
  const dlg = dialogOeffnen(inhalt, titel);
  dlg.classList.add('profil-fenster', 'profil-bereich-fenster');
  inhalt.append(el('h2', { class: 'profil-bereich-titel' }, titel));
  const sprache = el('select', { class: 'p-textfeld', 'aria-label': 'Sprache' },
    el('option', { value: 'de', selected: true }, 'Deutsch'));
  const einheiten = el('select', { class: 'p-textfeld', 'aria-label': 'Einheiten',
    onchange: () => einheitenSetzen(einheiten.value),
  },
  el('option', { value: 'metrisch', selected: einheitenLesen() === 'metrisch' }, 'kg, cm'),
  el('option', { value: 'imperial', selected: einheitenLesen() === 'imperial' }, 'lb, ft'));
  inhalt.append(
    el('label', { class: 'p-zeile p-feld' }, el('span', { class: 'p-label' }, 'Sprache'), sprache),
    el('label', { class: 'p-zeile p-feld' }, el('span', { class: 'p-label' }, 'Einheiten'), einheiten));
  inhalt.append(el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Fertig')));
  return dlg;
}


function kontoLoeschen(zurueck) {
  const inhalt = el('div');
  const dlg = dialogOeffnen(inhalt, 'Konto löschen');
  dlg.classList.add('profil-fenster');
  const meldung = el('p', { class: 'err', role: 'alert' });
  inhalt.append(
    el('p', {}, 'Wirklich löschen? Profil, Tagebuch, Gewicht, Wasser, Bewertungen und Einstellungen werden entfernt. Das lässt sich nicht rückgängig machen.'),
    meldung,
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn gef', onclick: async () => {
        try {
          await api('/konto', { method: 'DELETE' });
          dlg.close();
          // Harte Navigation statt reload: sonst laeuft die App mit dem geloeschten
          // Konto im Speicher weiter und bleibt im Zugang haengen.
          location.replace('/login.html');
        } catch (x) { meldung.textContent = fehlerText(x); }
      } }, 'Ja, löschen'),
      el('button', { type: 'button', class: 'btn sek', onclick: () => dlg.close() }, 'Nein')));
  return dlg;
}

async function einstellungenBereich(bereich, zurueck) {
  const titel = { darstellung: 'Aussehen', farben: 'Farben', schrift: 'Schriftgröße', sprache: 'Sprache', einheiten: 'Einheiten',
    fotos: 'Fotos aufbewahren', benachrichtigungen: 'Benachrichtigungen', health: 'Berechtigungen', ki: 'KI', hilfe: 'Hilfe',
    persona: 'Persona & Tonfall', teilen: 'Teilen', ueber: 'Über Kostbar', einladungen: 'Einladungen' }[bereich] ?? 'Einstellungen';
  const koerper = el('div');
  const dlg = dialogOeffnen(koerper, titel);
  dlg.classList.add('profil-fenster', 'profil-bereich-fenster');
  dlg.prepend(el('h2', { class: 'profil-bereich-titel' }, titel));
  const unten = () => el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn sek', onclick: () => { dlg.close(); zurueck(); } }, 'Fertig'));
  try {
    if (bereich === 'darstellung') {
      const liste = el('div');
      for (const [key, name, text] of STILE) {
        liste.append(el('button', {
          type: 'button', class: 'p-option', 'data-stil': key,
          'aria-pressed': String(stilLesen() === key),
          onclick: () => {
            stilSetzen(key);
            ls.set('stil', key);
            for (const knopf of liste.querySelectorAll('.p-option')) {
              knopf.setAttribute('aria-pressed', String(knopf.dataset.stil === key));
            }
          },
        }, el('b', {}, name), el('i', {}, text)));
      }
      const farben = el('div', { class: 'p-farben' });
      for (const [key, name] of AKZENTE) {
        farben.append(el('button', {
          type: 'button', class: 'p-farbe', 'data-akzent': key, 'aria-label': name,
          'aria-pressed': String(akzentLesen() === key),
          onclick: () => {
            akzentSetzen(key);
            for (const knopf of farben.querySelectorAll('.p-farbe')) {
              knopf.setAttribute('aria-pressed', String(knopf.dataset.akzent === key));
            }
          },
        }, el('i', { 'aria-hidden': 'true' }), el('span', {}, name)));
      }
      koerper.append(
        liste,
        el('h3', { class: 'p-abschnitt' }, 'Akzentfarbe'),
        farben,
        el('h3', { class: 'p-abschnitt' }, 'Hell oder dunkel'),
        (() => {
          const wahl = el('div', { class: 'p-optionen p-farbwahl' });
          const zeichnen = () => wahl.replaceChildren(
            ...[['hell', '☀️', 'Hell'], ['dunkel', '🌙', 'Dunkel']].map(([key, symbol, name]) => el('button', {
              type: 'button', class: 'p-option', 'aria-pressed': String(farbenLesen() === key),
              onclick: () => { farbenSetzen(key); zeichnen(); },
            }, el('b', {}, `${symbol} ${name}`), el('i', {}, key === 'hell' ? 'Heller Hintergrund' : 'Wie bisher'))));
          zeichnen();
          return wahl;
        })(),
        el('h3', { class: 'p-abschnitt' }, 'Schriftgröße'),
        (() => {
          const wert = el('span', { class: 'p-wert' }, `${schriftLesen()} %`);
          const regler = el('input', { type: 'range', min: '85', max: '125', step: '5', value: String(schriftLesen()),
            class: 'p-regler', 'aria-label': 'Schriftgröße in Prozent',
            oninput: () => { schriftSetzen(regler.value); wert.textContent = `${schriftLesen()} %`; } });
          return el('div', { class: 'p-regler-halter' }, el('div', { class: 'p-groesse-kopf' }, wert), regler);
        })(),
        unten());
    } else if (bereich === 'farben') {
      const liste = el('div', { class: 'p-optionen' });
      const zeichnen = () => {
        liste.replaceChildren(...[['system', 'System', 'Folgt dem Gerät'], ['hell', 'Hell', 'Heller Hintergrund'], ['dunkel', 'Dunkel', 'Wie bisher']]
          .map(([key, name, text]) => el('button', {
            type: 'button', class: 'p-option', 'aria-pressed': String(farbenLesen() === key),
            onclick: () => { farbenSetzen(key); zeichnen(); },
          }, el('b', {}, name), el('i', {}, text))));
      };
      zeichnen();
      koerper.append(liste, el('p', { class: 'p-hinweis' }, 'Gilt sofort und wird auf diesem Gerät gespeichert.'), unten());
    } else if (bereich === 'schrift') {
      const wert = el('span', { class: 'p-wert' }, `${schriftLesen()} %`);
      const regler = el('input', { type: 'range', min: '85', max: '125', step: '5', value: String(schriftLesen()),
        'aria-label': 'Schriftgröße in Prozent',
        oninput: () => { schriftSetzen(regler.value); wert.textContent = `${schriftLesen()} %`; } });
      koerper.append(
        el('div', { class: 'p-zeile' }, el('span', { class: 'p-label' }, 'Schriftgröße'), wert),
        regler,
        el('p', { class: 'p-hinweis' }, '85 bis 125 Prozent. Gilt sofort und wird auf diesem Gerät gespeichert.'),
        el('button', { type: 'button', class: 'btn sek', onclick: () => { schriftSetzen(100); regler.value = '100'; wert.textContent = '100 %'; } }, 'Zurücksetzen'),
        unten());
    } else if (bereich === 'sprache') {
      koerper.append(
        el('div', { class: 'p-zeile' }, el('span', { class: 'p-label' }, 'Sprache'), el('span', { class: 'p-wert' }, 'Deutsch')),
        el('p', { class: 'p-hinweis' }, 'Weitere Sprachen folgen. Bis dahin bleibt die App auf Deutsch.'),
        unten());
    } else if (bereich === 'einheiten') {
      const zeichnen = () => {
        koerper.replaceChildren(...[...koerper.querySelectorAll('.p-option')].length ? [] : [],
          el('div', { class: 'p-optionen' },
            ...[['metrisch', 'kg, cm', 'Kilogramm und Zentimeter'], ['imperial', 'lb, ft', 'Pfund und Fuß']].map(([key, name, text]) => el('button', {
              type: 'button', class: 'p-option', 'aria-pressed': String(einheitenLesen() === key),
              onclick: () => { einheitenSetzen(key); zeichnen(); },
            }, el('b', {}, name), el('i', {}, text)))),
          el('p', { class: 'p-hinweis' }, 'Gilt für Angaben im Profil. Die Nährwerte bleiben in Gramm.'),
          unten());
      };
      zeichnen();
    } else if (bereich === 'fotos') {
      const media = await nativeMedia();
      if (!media) {
        koerper.append(
          el('p', { class: 'p-hinweis' }, 'Fotos aufnehmen und aus Dateien wählen ist in der Android-App verfügbar.'),
          el('p', { class: 'p-hinweis' }, 'Im Browser gelten weiterhin die normalen Dateiauswahl-Regeln des Systems.'),
          unten());
      } else {
        let entwurf = null;
        const status = el('p', { class: 'p-hinweis', role: 'status' });
        const vorschau = el('img', { class: 'produkt-foto-bild', alt: 'Vorschau des gewählten Fotos', hidden: true });
        const speichern = el('button', { type: 'button', class: 'btn', disabled: true }, 'Foto speichern');
        const liste = el('div', { class: 'p-optionen' });
        const laden = async () => {
          status.className = 'p-hinweis';
          status.textContent = 'Gespeicherte Fotos werden aus dem privaten App-Speicher geladen …';
          try {
            const fotos = await media.listeFotos();
            liste.replaceChildren(...(fotos.length
              ? fotos.map((foto) => el('button', {
                  type: 'button', class: 'p-option',
                  onclick: async () => {
                    try {
                      const geladen = await media.ladeFoto(foto.name);
                      vorschau.src = geladen.dataUrl;
                      vorschau.hidden = false;
                      entwurf = null;
                      speichern.disabled = true;
                      status.className = 'ok';
                      status.textContent = `Aus privatem App-Speicher geladen: ${geladen.uri || geladen.path}`;
                    } catch (error) { status.className = 'p-hinweis'; status.textContent = fehlerText(error); }
                  },
                }, el('b', {}, foto.name), el('i', {}, foto.uri || foto.path)))
              : [el('p', { class: 'p-hinweis' }, 'Noch keine gespeicherten Fotos.')]));
            status.textContent = fotos.length ? `${fotos.length} Foto${fotos.length === 1 ? '' : 's'} im privaten App-Speicher gefunden.` : 'Noch keine gespeicherten Fotos.';
          } catch (error) {
            status.textContent = fehlerText(error);
          }
        };
        const aufnehmen = async (kamera) => {
          status.className = 'p-hinweis';
          status.textContent = kamera ? 'Kamera wird geöffnet …' : 'Dateiauswahl wird geöffnet …';
          try {
            const foto = kamera ? await media.fotoAufnehmen() : await media.fotoAusGalerie();
            entwurf = foto.dataUrl;
            vorschau.src = foto.dataUrl;
            vorschau.hidden = false;
            speichern.disabled = false;
            status.textContent = 'Vorschau bereit. Das Foto wird erst mit „Foto speichern“ dauerhaft abgelegt.';
          } catch (error) {
            status.textContent = istAbbruch(error) ? 'Abgebrochen.' : fehlerText(error);
          }
        };
        speichern.addEventListener('click', async () => {
          if (!entwurf) return;
          speichern.disabled = true;
          status.className = 'p-hinweis';
          status.textContent = 'Foto wird gespeichert …';
          try {
            const gespeichert = await media.persistiereFoto(entwurf, { prefix: 'foto' });
            status.className = 'ok';
            status.textContent = `Gespeichert im privaten App-Speicher: ${gespeichert.uri || gespeichert.path}`;
            entwurf = null;
            await laden();
          } catch (error) {
            status.textContent = fehlerText(error);
            speichern.disabled = false;
          }
        });
        koerper.append(
          el('p', { class: 'p-hinweis' }, 'Kamera und Dateiauswahl sind getrennt. Fotos bleiben im privaten App-Speicher (Directory.Data/fotos) und werden nach einem Neustart erneut aus diesem Ordner geladen.'),
          el('div', { class: 'row' },
            el('button', { type: 'button', class: 'btn', onclick: () => aufnehmen(true) }, 'Foto aufnehmen'),
            el('button', { type: 'button', class: 'btn sek', onclick: () => aufnehmen(false) }, 'Aus Dateien wählen')),
          vorschau, speichern, status,
          el('h3', { class: 'p-abschnitt' }, 'Gespeicherte Fotos'), liste,
          unten());
        await laden();
      }
    } else if (bereich === 'persona') {
      let daten = await api('/persona');
      personaDaten = daten;
      const ids = Object.keys(daten.profile);
      const wahl = el('select', { class: 'p-textfeld', 'aria-label': 'Persona wählen' },
        ...ids.map((id) => el('option', { value: id, selected: id === daten.aktiv }, daten.profile[id].label)));
      const ansprache = el('select', { class: 'p-textfeld', 'aria-label': 'Ansprache' },
        el('option', { value: 'du' }, 'du'), el('option', { value: 'Sie' }, 'Sie'));
      const beschreibung = el('textarea', { class: 'p-textfeld', rows: '5', maxlength: '800' });
      const beispiel = el('input', { class: 'p-textfeld', maxlength: '200' });
      const status = el('p', { class: 'p-hinweis' });
      const laden = () => {
        const p = daten.profile[wahl.value];
        if (!p) return;
        ansprache.value = p.ansprache;
        beschreibung.value = p.beschreibung;
        beispiel.value = p.beispiel;
      };
      wahl.addEventListener('change', laden);
      laden();
      const speichern = async () => {
        try {
          personaDaten = await api('/persona', { method: 'PUT', body: {
            aktiv: wahl.value,
            profile: { [wahl.value]: {
              ansprache: ansprache.value,
              beschreibung: beschreibung.value,
              beispiel: beispiel.value,
            } },
          } });
          daten = personaDaten;
          const p = personaDaten.profile?.[personaDaten.aktiv];
          if (p) { ansprache.value = p.ansprache; beschreibung.value = p.beschreibung; beispiel.value = p.beispiel; }
          status.className = 'ok';
          status.textContent = 'Persona gespeichert. Gilt ab der nächsten Antwort.';
        } catch (x) {
          status.className = 'p-hinweis';
          status.textContent = fehlerText(x);
        }
      };
      koerper.append(
        el('p', { class: 'p-hinweis' }, 'Der Tonfall ist die Persona: Rolle, Ansprache und Schreibweise. Profil und Werte bleiben die Fakten.'),
        wahl,
        el('label', { class: 'p-label' }, 'Ansprache'), ansprache,
        el('label', { class: 'p-label' }, 'Beschreibung'), beschreibung,
        el('label', { class: 'p-label' }, 'Beispiel'), beispiel,
        status,
        el('button', { type: 'button', class: 'btn gef', onclick: speichern }, 'Speichern'),
        unten());
    } else if (bereich === 'health') {
      const health = await nativeHealth();
      if (!health) {
        koerper.append(
          el('p', { class: 'p-hinweis' }, 'Health Connect ist nur in der Android-App verfügbar.'),
          el('p', { class: 'p-hinweis' }, 'Die übrigen Funktionen bleiben vollständig nutzbar.'),
          unten());
      } else {
        const status = el('p', { class: 'p-hinweis', role: 'status' }, 'Health-Connect-Status wird geprüft …');
        koerper.append(el('h3', { class: 'p-abschnitt' }, 'Health Connect'));
        const schalter = new Map();
        const ausgaben = new Map();
        let verfuegbar = false;
        const bereiche = [
          ['schritte', 'Schritte', 'steps'],
          ['aktivitaet', 'Aktivitätskalorien', 'active_calories'],
          ['gewicht', 'Gewicht lesen und schreiben', 'weight'],
          ['workouts', 'Workouts', 'workouts'],
        ];
        const synchronisieren = {
          schritte: async () => healthSchritteSynchronisieren({ tage: 7, neuLaden: true }),
          aktivitaet: () => healthZusatzwerteLesen(health, 'aktivitaet'),
          gewicht: () => healthGewichtSynchronisieren(),
          workouts: () => healthZusatzwerteLesen(health, 'workouts'),
        };
        for (const [key, label, permission] of bereiche) {
          let schalterFeld;
          let freigegeben = false;
          if (key === 'aktivitaet' || key === 'workouts') ausgaben.set(key, el('p', { class: 'p-hinweis', role: 'status' }));
          const zeile = schalterZeile(label, false, async (an) => {
            schalterFeld.disabled = true;
            status.className = 'p-hinweis';
            try {
              if (an) {
                status.textContent = `${label}: Freigabe wird geprüft …`;
                let freigabe = await health.permissions();
                const bereits = permission === 'weight'
                  ? Boolean(freigabe?.weight || (freigabe?.weight_read && freigabe?.weight_write))
                  : Boolean(freigabe?.[permission]);
                if (!bereits) {
                  const antwort = await health.requestPermission(permission);
                  freigabe = antwort;
                }
                const erlaubt = permission === 'weight'
                  ? Boolean(freigabe?.granted || freigabe?.weight || (freigabe?.weight_read && freigabe?.weight_write))
                  : Boolean(freigabe?.granted || freigabe?.[permission]);
                if (!erlaubt) {
                  schalterFeld.checked = false;
                  ls.set(`health-${key}`, '0');
                  status.textContent = `${label}: nicht freigegeben.`;
                  return;
                }
                freigegeben = true;
                ls.set(`health-${key}`, '1');
                status.textContent = `${label}: wird aktualisiert …`;
                const ergebnis = await synchronisieren[key]();
                if (ausgaben.has(key)) ausgaben.get(key).textContent = ergebnis?.text ?? '';
                status.className = ergebnis?.ok === false ? 'p-hinweis' : 'ok';
                status.textContent = ergebnis?.text ?? `${label}: synchronisiert.`;
              } else {
                freigegeben = false;
                ls.set(`health-${key}`, '0');
                if (ausgaben.has(key)) ausgaben.get(key).textContent = '';
                status.className = 'p-hinweis';
                status.textContent = `${label}: automatische Aktualisierung aus.`;
              }
            } catch (error) {
              schalterFeld.checked = freigegeben;
              if (!freigegeben) ls.set(`health-${key}`, '0');
              status.className = 'p-hinweis';
              status.textContent = fehlerText(error);
            } finally { schalterFeld.disabled = !verfuegbar; }
          });
          schalterFeld = zeile.querySelector('input');
          schalter.set(key, schalterFeld);
          koerper.append(zeile);
        }
        const pruefen = async () => {
          try {
            let gewichtStatus = null;
            const stand = await health.status();
            verfuegbar = Boolean(stand?.available);
            const freigaben = verfuegbar ? await health.permissions() : {};
            for (const [key, , permission] of bereiche) {
              const erlaubt = permission === 'weight'
                ? Boolean(freigaben?.weight || (freigaben?.weight_read && freigaben?.weight_write))
                : Boolean(freigaben?.[permission]);
              schalter.get(key).checked = healthEinstellungAn(key) && erlaubt;
              schalter.get(key).disabled = !verfuegbar;
              if (ausgaben.has(key) && erlaubt && healthEinstellungAn(key)) {
                try { ausgaben.get(key).textContent = (await synchronisieren[key]()).text; }
                catch (error) { ausgaben.get(key).textContent = fehlerText(error); }
              }
              if (key === 'gewicht' && erlaubt && healthEinstellungAn(key)) gewichtStatus = await synchronisieren.gewicht();
            }
            status.className = verfuegbar ? 'p-hinweis' : 'err';
            status.textContent = verfuegbar
              ? 'Freigaben aktualisieren die Werte automatisch.'
              : 'Health Connect ist auf diesem Gerät nicht verfügbar.';
            if (gewichtStatus?.ok === false) status.textContent = gewichtStatus.text;
          } catch (error) {
            status.className = 'err';
            status.textContent = fehlerText(error);
          }
        };
        koerper.append(
          status, ...ausgaben.values(),
          el('p', { class: 'p-hinweis' }, 'Gewicht wird automatisch in beide Richtungen aktualisiert, sobald der Schalter aktiviert ist.'),
          unten());
        await pruefen();
      }
    } else if (bereich === 'ki') {
      let personaJetzt = await personaLaden();
      const tonfallStatus = el('p', { class: 'profil-status profil-ki-status err', role: 'status', 'aria-live': 'polite' });
      const tonfall = el('select', { class: 'p-textfeld', 'aria-label': 'Persona und Tonfall' });
      const tonfallZeigen = () => {
        tonfall.replaceChildren(...['locker', 'sachlich', 'ermutigend', 'erklaerend', 'jugendlich'].map(key =>
          el('option', { value: key, selected: (personaJetzt?.aktiv ?? 'locker') === key }, personaJetzt?.profile?.[key]?.label ?? key)));
      };
      tonfallZeigen();
      tonfall.addEventListener('change', async () => {
        tonfall.disabled = true;
        try {
          personaJetzt = await api('/persona', { method: 'PUT', body: { aktiv: tonfall.value } });
          tonfallStatus.textContent = '';
          zeigeGespeichert('Tonfall gespeichert.');
        } catch (error) {
          tonfall.value = personaJetzt?.aktiv ?? 'locker';
          tonfallStatus.textContent = fehlerText(error);
        } finally { tonfall.disabled = false; }
      });
      // Vorlesen ist in der Android-App verfügbar.
      let stimmenAuswahl = null;
      let stimmenHinweis = null;
      if (sprachApp()) {
        let daten = null;
        try { daten = await api('/sprache/stimmen'); } catch { /* offline: Standard bleibt */ }
        // Nur VoiceStudio anbieten. Edge bleibt serverseitig verfügbar, wird hier aber
        // weder geladen noch angezeigt.
        ls.set('sprache.anbieter', 'voicestudio');
        const voiceStudio = daten?.anbieter?.voicestudio;
        const stimmen = Array.isArray(voiceStudio?.stimmen) ? voiceStudio.stimmen : [];
        const standard = typeof voiceStudio?.standard === 'string' ? voiceStudio.standard : '';
        const stimmeText = (s) => {
          const zusatz = [s.land, s.geschlecht ? `(${s.geschlecht})` : ''].filter(Boolean).join(' ');
          return zusatz ? `${s.name ?? s.id} · ${zusatz}` : String(s.name ?? s.id);
        };
        const gespeichertJetzt = ls.get('sprache.stimme') ?? '';
        if (daten && stimmen.length) {
          const vorhanden = stimmen.some((s) => s.id === gespeichertJetzt);
          if (gespeichertJetzt && !vorhanden) ls.set('sprache.stimme', standard);
        } else if (istEdgeStimme(gespeichertJetzt)) {
          ls.set('sprache.stimme', '');
        }
        stimmenAuswahl = el('select', {
          class: 'p-textfeld', 'aria-label': 'Vorlesestimme',
          onchange: () => ls.set('sprache.stimme', stimmenAuswahl.value),
        });
        stimmenHinweis = el('p', { class: 'p-hinweis' });
        const stimmenZeigen = () => {
          const gespeichert = ls.get('sprache.stimme') ?? '';
          const vorhanden = stimmen.some((s) => s.id === gespeichert);
          // Nur bei geladener Liste aufräumen: Ein kurzer Netzfehler darf die Wahl nicht löschen.
          if (gespeichert && daten && stimmen.length && !vorhanden) ls.set('sprache.stimme', standard);
          const standardName = stimmen.find((s) => s.id === standard)?.name;
          stimmenAuswahl.replaceChildren(
            el('option', { value: '', selected: !gespeichert || !vorhanden }, standardName ? `Standard (${standardName})` : 'Standard'),
            ...stimmen.map((s) => el('option', { value: s.id, selected: s.id === gespeichert }, stimmeText(s))));
          stimmenAuswahl.disabled = stimmen.length === 0;
          stimmenHinweis.hidden = stimmen.length > 0;
          stimmenHinweis.textContent = stimmen.length ? '' : 'Die VoiceStudio-Stimmenliste konnte gerade nicht geladen werden. Es gilt der VoiceStudio-Standard.';
        };
        stimmenZeigen();
      }
      koerper.append(
        el('section', { class: 'p-gruppe' },
          el('h3', { class: 'p-abschnitt' }, 'Antworten & Eintragen'),
          el('label', { class: 'p-zeile p-feld' }, el('span', { class: 'p-label' }, 'Persona & Tonfall'), tonfall),
          ...(stimmenAuswahl ? [el('label', { class: 'p-zeile p-feld' }, el('span', { class: 'p-label' }, 'Stimme'), stimmenAuswahl)] : []),
          ...(stimmenHinweis ? [stimmenHinweis] : []),
          schalterZeile('Direkteintragen', fotoDirektLesen(), async (an) => { fotoDirektSetzen(an); }),
          tonfallStatus),
        unten());
    } else if (bereich === 'benachrichtigungen') {
      const meldung = el('p', { class: 'p-hinweis', role: 'status', 'aria-live': 'polite' });
      let zustand = await erinnerungen.status();
      const statusZeigen = () => {
        if (!zustand.android) meldung.textContent = 'Lokale Erinnerungen sind in der Android-App verfügbar. Hier bleibt deine bisherige Auswahl gespeichert.';
        else if (!zustand.konto) meldung.textContent = 'Bitte zuerst anmelden. Erinnerungen gehören zu deinem Konto.';
        else if (zustand.berechtigung !== 'granted') meldung.textContent = 'Android hat Benachrichtigungen noch nicht freigegeben oder blockiert sie. Gespeicherte Auswahlen bleiben erhalten. Beim Einschalten kannst du die Freigabe erteilen.';
        else meldung.textContent = `${zustand.anzahl} tägliche Erinnerungen sind auf diesem Handy geplant. Android kann die Zustellung etwas verzögern.`;
      };
      for (const [art, name] of [['eintragen', 'Ans Eintragen erinnern'], ['trinken', 'Ans Trinken erinnern']]) {
        let schalter;
        const zeile = schalterZeile(name, erinnerungLesen(art), async (an) => {
          schalter.disabled = true;
          try {
            await erinnerungen.setzen(art, an);
            erinnerungSetzen(art, an);
            zustand = await erinnerungen.status();
            statusZeigen();
          } catch (error) {
            meldung.textContent = error.message;
            throw error;
          } finally { schalter.disabled = !zustand.android || !zustand.konto; }
        });
        schalter = zeile.querySelector('input');
        schalter.disabled = !zustand.android || !zustand.konto;
        koerper.append(zeile);
      }
      statusZeigen();
      koerper.append(
        meldung,
        el('p', { class: 'p-hinweis' },
          'Eintragen täglich um 20:00 Uhr. Trinken täglich um 09:00, 12:00, 15:00 und 18:00 Uhr. Alle Zeiten gelten in der lokalen Gerätezeit.'),
        unten());
    } else if (bereich === 'einladungen') {
      const meldung = el('p', { class: 'p-hinweis', role: 'status' });
      const linkFeld = el('input', { type: 'text', class: 'p-textfeld', readonly: true, 'aria-label': 'Einladungslink' });
      const linkBasis = `${location.origin}/registrieren.html?token=`;
      let aktuell = '';

      const anzeigen = (token) => {
        aktuell = token ? `${linkBasis}${token}` : '';
        linkFeld.value = aktuell;
        linkFeld.hidden = !aktuell;
      };
      const erzeugen = async () => {
        try {
          const e = await api('/einladungen', { method: 'POST', body: {} });
          anzeigen(e.token);
          await laden();
          try {
            await navigator.clipboard.writeText(aktuell);
            meldung.textContent = 'Link erstellt und kopiert.';
          } catch {
            linkFeld.focus();
            linkFeld.select();
            meldung.textContent = 'Link erstellt und markiert – jetzt kopieren.';
          }
        } catch (x) { meldung.textContent = fehlerText(x); }
      };

      const datum = (wert) => {
        const d = new Date(wert);
        return Number.isNaN(d.getTime()) ? '—'
          : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
      };
      const ausstehendListe = el('div');
      const ausstehend = el('details', { class: 'p-gruppe' },
        el('summary', {}, 'Ausstehende Links'),
        ausstehendListe);
      const verlaufListe = el('div');
      const verlauf = el('details', { class: 'p-gruppe' },
        el('summary', {}, 'Verlauf'),
        verlaufListe);
      const limitFeld = (konto) => {
        let gespeichert = konto.ki_limit;
        const feld = el('input', { type: 'number', min: '0', max: '100000', step: '1', inputmode: 'numeric',
          value: String(gespeichert), 'data-konto-id': String(konto.id),
          'aria-label': `KI-Anfragen pro Tag für ${konto.name} (${konto.slug})`,
        });
        feld.addEventListener('change', async () => {
          const wert = feld.value.trim();
          const limit = Number(wert);
          if (!wert || !Number.isInteger(limit) || limit < 0 || limit > 100000) {
            feld.value = String(gespeichert);
            meldung.className = 'err';
            meldung.textContent = 'Bitte eine ganze Zahl zwischen 0 und 100000 eingeben.';
            return;
          }
          feld.disabled = true;
          try {
            const antwort = await api(`/einladungen/konten/${konto.id}/ki-limit`, { method: 'PUT', body: { limit } });
            gespeichert = antwort.limit;
            feld.value = String(gespeichert);
            meldung.className = 'ok';
            meldung.textContent = `KI-Limit für ${konto.name} gespeichert.`;
          } catch (error) {
            feld.value = String(gespeichert);
            meldung.className = 'err';
            meldung.textContent = fehlerText(error);
          } finally { feld.disabled = false; }
        });
        return el('label', { class: 'einladung-ki-limit' }, feld, el('span', {}, 'KI/Tag'));
      };
      const laden = async () => {
        try {
          const d = await api('/einladungen');
          const alle = d?.einladungen ?? [];
          const offen = alle.filter((e) => e.status === 'offen');
          // Nur benutzte Links mit bekanntem Konto – verwaiste Testkonten
          // und abgelaufene Links gehören nicht in die Liste.
          const benutzt = alle.filter((e) => e.status === 'benutzt' && e.konto_name);
          const neuster = offen[0];
          if (neuster) anzeigen(neuster.token);
          else if (!aktuell) anzeigen(null);
          const liste = (eintraege, leer, inhalt) => (eintraege.length
            ? el('ul', { class: 'tj-bz-liste' }, ...eintraege.map(inhalt))
            : el('p', { class: 'p-hinweis' }, leer));
          ausstehendListe.replaceChildren(liste(offen.slice(0, 10), 'Keiner offen.', (e) => el('li', {},
            el('span', { class: 'tj-zeit' }, datum(e.angelegt_am)),
            el('span', { class: 'tj-was' }, e.name || 'ohne Namen'),
            el('strong', { class: 'tj-kg' }, 'offen'))));
          const konten = d?.konten ?? [];
          const zugeordnet = new Set();
          const zeilen = benutzt.map(e => {
            const passend = konten.filter(k => k.name === e.konto_name);
            const konto = passend.length === 1 && !zugeordnet.has(passend[0].id) ? passend[0] : null;
            if (konto) zugeordnet.add(konto.id);
            return el('li', {},
              el('span', { class: 'tj-zeit' }, datum(e.benutzt_am)),
              el('span', { class: 'tj-was' }, e.konto_name),
              ...(konto ? [limitFeld(konto)] : []),
              el('strong', { class: 'tj-kg' }, 'benutzt'));
          });
          // Konten ohne eindeutigen alten Einladungsnamen bleiben über ihre feste ID einstellbar.
          for (const konto of konten.filter(k => !zugeordnet.has(k.id))) {
            const doppelt = konten.filter(k => k.name === konto.name).length > 1;
            zeilen.push(el('li', {}, el('span', { class: 'tj-zeit' }, '—'),
              el('span', { class: 'tj-was' }, doppelt ? `${konto.name} (${konto.slug})` : konto.name),
              limitFeld(konto), el('strong', { class: 'tj-kg' }, 'Konto')));
          }
          verlaufListe.replaceChildren(zeilen.length
            ? el('ul', { class: 'tj-bz-liste' }, ...zeilen)
            : el('p', { class: 'p-hinweis' }, 'Noch keiner benutzt.'));
        } catch (error) { anzeigen(null); meldung.className = 'err'; meldung.textContent = fehlerText(error); }
      };

      koerper.append(
        el('p', { class: 'p-hinweis' }, 'Ein Link für ein neues Konto. 24 Stunden gültig, einmal verwendbar.'),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', onclick: erzeugen }, 'Einladungslink erstellen')),
        linkFeld,
        meldung,
        ausstehend,
        verlauf,
        unten());
      await laden();
    } else {
      koerper.append(
        el('p', { class: 'p-hinweis' }, 'Kostbar ist ein Gerüst für deinen Alltag, keine Therapie. Ernährungsberatung und Ärztin oder Arzt gehen vor — besonders bei Diabetes-Medikamenten oder Insulin.'),
        el('p', { class: 'p-hinweis' }, 'Code: MIT-Lizenz. Produktdaten: Open Food Facts (ODbL), Produktbilder: CC BY-SA 3.0. Rezepte zum Teil aus dem Wikibooks-Kochbuch (CC BY-SA), KI-Bilder mit FLUX.2 [klein] 4B (Apache 2.0). Einzelheiten in docs/DATENLIZENZEN.md.'),
        unten());
    }
  } catch (error) {
    koerper.replaceChildren(el('p', { class: 'err', role: 'alert' }, fehlerText(error)), unten());
  }
  return dlg;
}

// ---------- Blutzucker-Tagebuch (P4–P6, schlicht) ----------
// Freiwillig. Eingabe in zwei Tipps: Wert + Speichern (Anlass ist nach Uhrzeit und Plan vorausgewählt).
const jetztIso = () => { const d = new Date(); return `${iso(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dezDe = (x) => String(x).replace('.', ',');
const bzWert = (r, einheit) => (einheit === 'mmol/l' ? `${dezDe(r.mmol_l)} mmol/l` : `${Math.round(r.mg_dl)} mg/dl`);
const datumZeit = (s) => `${kurz(s.slice(0, 10))} ${s.slice(11, 16)}`;
const ueberZiel = (r, s) => r.occasion.startsWith('nach_') && r.mg_dl > s.post_meal_max;
let bzWoche = montag();

async function blutzucker(meldungen = null) {
  const g = await api(`/glucose?now=${encodeURIComponent(jetztIso())}&from=${bzWoche}&to=${plusTage(bzWoche, 6)}`);
  window.scrollTo(0, 0);
  main.replaceChildren(
    el('h2', {}, 'Blutzucker'),
    el('p', { class: 'meta' }, 'Freiwillig: Wenn du misst, trag den Wert hier ein. Die App passt dein Essen langsam an – erst ab drei Werten, höchstens 5 g Kohlenhydrate pro Woche.'),
    g.auto.on ? '' : el('p', { class: 'hinweisbox' }, g.auto.reason),
    ...(meldungen ?? []),
    bzEingabe(g),
    el('h3', {}, 'Woche'), bzKurve(g),
    el('h3', {}, 'Letzte Werte'), bzListe(g),
    el('h3', {}, 'Was ich angepasst habe'), bzAnpassungen(g),
    el('div', { class: 'row' }, el('a', { class: 'btn sek', href: '/api/glucose/export.csv', download: '' }, 'Als CSV exportieren (für Arzt/Beratung)')),
    el('h3', {}, 'Sicherheit'), el('ul', { class: 'bz-sicherheit' }, ...g.sicherheit.map(t => el('li', {}, t))),
    bzEinstellungen(g.settings));
}

const slotJetzt = () => { const h = new Date().getHours(); return h < 11 ? 'morgens' : h < 15 ? 'mittags' : h < 22 ? 'abends' : 'spaet'; };
function bzEingabe(g) {
  const s = g.settings, v = g.vorschlag;
  const meldung = el('div', { class: 'err', role: 'alert' });
  const form = el('form', { class: 'bz-eingabe', onsubmit: async e => {
    e.preventDefault();
    const f = form.elements;
    const body = { value: f.value.value.trim(), unit: f.unit.value, occasion: f.occasion.value, measured_at: f.measured_at.value || jetztIso() };
    if (f.note.value.trim()) body.note = f.note.value.trim();
    try {
      const x = await api('/glucose', { method: 'POST', body });
      const m = [];
      for (const h of x.sicherheit) m.push(el('p', { class: 'hinweisbox bz-' + h.art, role: 'alert' }, h.text));
      m.push(el('p', { class: 'ok', role: 'status' }, `Gespeichert: ${bzWert(x.reading, s.unit)} ${x.reading.occasion_label}`, x.reading.meal.title ? ` (${x.reading.meal.title})` : '', '.'));
      for (const a of x.anpassungen) m.push(el('p', { class: 'hinweisbox', role: 'status' }, a.reason));
      for (const h of x.hinweise) m.push(el('p', { class: 'meta' }, h));
      await blutzucker(m);
    } catch (x) { meldung.textContent = fehlerText(x); }
  } },
    el('div', { class: 'bz-zeile' },
      el('div', {}, el('label', { for: 'bz-wert' }, 'Wert'),
        el('input', { id: 'bz-wert', name: 'value', type: 'text', inputmode: 'decimal', autocomplete: 'off', required: true, placeholder: s.unit === 'mmol/l' ? 'z. B. 7,2' : 'z. B. 130' })),
      el('div', {}, el('label', { for: 'bz-einheit' }, 'Einheit'),
        el('select', { id: 'bz-einheit', name: 'unit' }, ...['mg/dl', 'mmol/l'].map(u => el('option', { value: u, selected: u === s.unit }, u))))),
    el('label', { for: 'bz-anlass' }, 'Anlass'),
    el('select', { id: 'bz-anlass', name: 'occasion' },
      ...Object.entries(g.anlaesse).map(([k, label]) => el('option', { value: k, selected: k === v.occasion }, label + (k === v.occasion && v.title ? ` (${v.title})` : '')))),
    el('details', { class: 'rechnung' }, el('summary', {}, 'Zeitpunkt oder Notiz ändern'),
      el('label', { for: 'bz-zeit' }, 'Gemessen am'), el('input', { id: 'bz-zeit', name: 'measured_at', type: 'datetime-local', value: jetztIso() }),
      el('label', { for: 'bz-notiz' }, 'Notiz (optional)'), el('input', { id: 'bz-notiz', name: 'note', type: 'text', maxlength: 300 })),
    meldung,
    el('div', { class: 'row' }, el('button', { class: 'btn', type: 'submit' }, 'Speichern')));
  return form;
}

// Wochenkurve als Inline-SVG: x = Mo–So, y = 40–300 mg/dl (Werte darüber/darunter am Rand), gestrichelte Linie = Ziel nach
// dem Essen, Band = Nüchtern-Bereich. Kreis = nach dem Essen, Quadrat = nüchtern/vor dem Essen, Raute = sonst.
function bzKurve(g) {
  const s = g.settings, W = 340, H = 180, L = 30, R = 8, T = 8, B = 22, lo = 40, hi = 300;
  const mmol = s.unit === 'mmol/l', einh = mmol ? 'mmol/l' : 'mg/dl';
  const zeige = (mg) => mmol ? dezDe(Math.round(mg / 18.016 * 10) / 10) : String(Math.round(mg));
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, a = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); n.append(...kids); return n; };
  const x = (t) => L + (W - L - R) * t / 7;
  const y = (mg) => T + (H - T - B) * (1 - (Math.min(hi, Math.max(lo, mg)) - lo) / (hi - lo));
  const tagNr = (s) => (Date.parse(s.slice(0, 10) + 'T00:00Z') - Date.parse(bzWoche + 'T00:00Z')) / 86400000;
  const kids = [
    sv('rect', { x: L, y: y(s.fasting_max), width: W - L - R, height: y(s.fasting_min) - y(s.fasting_max), class: 'bz-band' }),
    sv('line', { x1: L, x2: W - R, y1: y(s.post_meal_max), y2: y(s.post_meal_max), class: 'bz-ziel' }),
    sv('text', { x: W - R - 2, y: y(s.post_meal_max) - 3, 'text-anchor': 'end', class: 'bz-achse' }, `Ziel < ${zeige(s.post_meal_max)} ${einh}`),
  ];
  for (const v of [70, 100, 150, 200, 250, 300]) kids.push(sv('text', { x: L - 4, y: y(v) + 3, 'text-anchor': 'end', class: 'bz-achse' }, zeige(v)));
  for (let d = 0; d < 7; d++) {
    kids.push(sv('line', { x1: x(d), x2: x(d), y1: T, y2: H - B, class: 'bz-gitter' }));
    kids.push(sv('text', { x: x(d + 0.5), y: H - 6, 'text-anchor': 'middle', class: 'bz-achse' }, TAGE[d]));
  }
  const punkte = g.woche.map(r => {
    const [h, m] = r.measured_at.slice(11, 16).split(':').map(Number);
    return { r, px: x(tagNr(r.measured_at) + (h * 60 + m) / 1440), py: y(r.mg_dl) };
  });
  if (punkte.length > 1) kids.push(sv('polyline', { points: punkte.map(p => `${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(' '), class: 'bz-linie' }));
  for (const { r, px, py } of punkte) {
    const art = r.mg_dl < 70 ? 'tief' : ueberZiel(r, s) ? 'ueber' : 'im';
    const titel = sv('title', {}, `${datumZeit(r.measured_at)}: ${bzWert(r, s.unit)}, ${r.occasion_label}${r.meal.title ? ' – ' + r.meal.title : ''}`);
    kids.push(r.occasion.startsWith('nach_') ? sv('circle', { cx: px, cy: py, r: 4.5, class: 'bz-p bz-' + art }, titel)
      : r.occasion === 'sonst' ? sv('path', { d: `M${px} ${py - 5}l5 5-5 5-5-5z`, class: 'bz-p bz-' + art }, titel)
      : sv('rect', { x: px - 4, y: py - 4, width: 8, height: 8, class: 'bz-p bz-' + art }, titel));
  }
  const nach = g.woche.filter(r => r.occasion.startsWith('nach_')).map(r => r.mg_dl).sort((a, b) => a - b);
  const mitte = nach.length ? (nach.length % 2 ? nach[(nach.length - 1) / 2] : (nach[nach.length / 2 - 1] + nach[nach.length / 2]) / 2) : null;
  const label = g.woche.length ? `${g.woche.length} Werte in dieser Woche` + (mitte != null ? `, nach dem Essen im Mittel (Median) ${zeige(mitte)} ${einh}` : '') : 'Keine Werte in dieser Woche';
  const nav = (n) => () => { bzWoche = plusTage(bzWoche, 7 * n); blutzucker().catch(fehler); };
  return el('div', { class: 'card tag bz-kurve' },
    el('div', { class: 'wochenkopf' }, el('button', { class: 'btn sek', onclick: nav(-1), 'aria-label': 'Vorige Woche' }, '←'),
      el('h2', {}, `KW ${kw(bzWoche)} · ${kurz(bzWoche)}–${kurz(plusTage(bzWoche, 6))}`),
      el('button', { class: 'btn sek', onclick: nav(1), 'aria-label': 'Nächste Woche' }, '→')),
    sv('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label, class: 'bz-svg' }, ...kids),
    el('p', { class: 'meta' }, label, `. Kreis = nach dem Essen, Quadrat = nüchtern/vor dem Essen, Raute = sonst; grünes Band = nüchtern ${zeige(s.fasting_min)}–${zeige(s.fasting_max)} ${einh}.`));
}

function bzListe(g) {
  const s = g.settings;
  if (!g.letzte.length) return el('p', { class: 'meta' }, 'Noch keine Werte.');
  return el('ul', { class: 'bz-liste' }, ...g.letzte.map(r => el('li', {},
    el('span', { class: 'bz-wert' + (r.mg_dl < 70 ? ' bz-tief' : ueberZiel(r, s) ? ' bz-ueber' : '') }, bzWert(r, s.unit)),
    el('span', {}, `${datumZeit(r.measured_at)} · ${r.occasion_label}`, r.meal.title ? ` · ${r.meal.title}` : '', r.note ? ` · „${r.note}"` : '',
      ueberZiel(r, s) ? el('span', { class: 'meta' }, ' · über deinem Ziel') : ''),
    el('button', { class: 'btn sek klein', type: 'button', 'aria-label': `Wert vom ${datumZeit(r.measured_at)} löschen`, onclick: async () => {
      if (!confirm(`Wert ${bzWert(r, s.unit)} vom ${datumZeit(r.measured_at)} löschen?`)) return;
      try { await api('/glucose/' + r.id, { method: 'DELETE' }); await blutzucker(); } catch (x) { fehler(x); }
    } }, 'Löschen'))));
}

function bzAnpassungen(g) {
  if (!g.anpassungen.length) return el('p', { class: 'meta' }, 'Noch nichts – gelernt wird erst ab drei Werten zu einem Gericht oder einer Mahlzeit.');
  return el('ul', { class: 'bz-liste' }, ...g.anpassungen.map(a => el('li', { class: a.active ? '' : 'bz-zurueck' },
    el('span', {}, a.reason, el('br'), el('span', { class: 'meta' }, kurz(a.created_at.slice(0, 10)),
      a.level === 'mahlzeit' ? ` · ${ROLLEN[a.role]}: ${a.old_value} → ${a.new_value} g Kohlenhydrate` : a.target ? ` · ${a.target}` : '',
      a.active ? '' : ' · zurückgenommen')),
    a.active ? el('button', { class: 'btn sek klein', type: 'button', onclick: async () => {
      try {
        await api(`/glucose/adjustments/${a.id}/revoke`, { method: 'POST', body: {} });
        await blutzucker([el('p', { class: 'ok', role: 'status' }, 'Zurückgenommen. Gelernt wird nur aus neuen Werten.')]);
      } catch (x) { fehler(x); }
    } }, 'Zurücknehmen') : '')));
}

function bzEinstellungen(s) {
  const meldung = el('div', { class: 'err', role: 'alert' });
  const zahl = (name, label, min, max) => [el('label', { for: 'bzs-' + name }, label),
    el('input', { id: 'bzs-' + name, name, type: 'number', min, max, step: 1, value: s[name], required: true })];
  const form = el('form', { onsubmit: async e => {
    e.preventDefault();
    const f = form.elements;
    try {
      await api('/glucose/settings', { method: 'PUT', body: { post_meal_max: Number(f.post_meal_max.value), fasting_min: Number(f.fasting_min.value),
        fasting_max: Number(f.fasting_max.value), unit: f.unit.value } });
      await blutzucker([el('p', { class: 'ok', role: 'status' }, 'Zielbereich gespeichert.')]);
    } catch (x) { meldung.textContent = fehlerText(x); }
  } },
    ...zahl('post_meal_max', '1–2 Std. nach dem Essen unter (mg/dl)', 140, 250),
    ...zahl('fasting_min', 'Nüchtern von (mg/dl)', 60, 110), ...zahl('fasting_max', 'Nüchtern bis (mg/dl)', 90, 180),
    el('label', { for: 'bzs-unit' }, 'Einheit'), el('select', { id: 'bzs-unit', name: 'unit' }, ...['mg/dl', 'mmol/l'].map(u => el('option', { value: u, selected: u === s.unit }, u))),
    meldung, el('div', { class: 'row' }, el('button', { class: 'btn sek', type: 'submit' }, 'Zielbereich speichern')));
  return el('details', { class: 'rechnung' }, el('summary', {}, 'Zielbereich und Einheit'),
    el('p', { class: 'meta' }, 'Standard: unter 180 mg/dl 1–2 Stunden nach dem Essen, nüchtern 80–130 mg/dl. Sprich deinen Zielbereich mit deiner Ärztin oder deinem Arzt ab.'), form);
}

// ---------- Einkaufsliste (Scheibe 3) ----------
// ---------- Navigation ----------
const fehler = e => main.replaceChildren(el('p', { class: 'err', role: 'alert' },
  e?.offline ? NETZ_TEXT : e?.message || 'Etwas hat nicht geklappt — bitte versuche es noch einmal.'));
const ANSICHTEN = { heute: () => heute({ date: angezeigtesDatum }), recipes: () => liste(), products: () => produkte(), stats: () => statistik() };
const tabBar = tabLeiste(document, document.querySelector('nav[data-component="tab-leiste"]'), {
  symbol: heuteSymbol,
  onKamera: () => fotoKamera({
    onFoto: datei => kiChat({ date: angezeigtesDatum, startFoto: datei, aktualisieren: () => ansichtAktualisieren() }),
    onBarcode: code => barcodeAusKamera(code),
  }),
  onView: (view) => tabWechseln(view),
});
let aktuelleAnsicht = 'heute';

// Datum im Header: auf einem anderen Tab nur den Tag setzen, nicht die Ansicht wechseln.
// „Heute" im Kalender ist der einzige Weg zurück auf die Tagesansicht.
function datumWaehlen(iso) {
  if (!iso) return;
  angezeigtesDatum = iso;
  if (aktuelleAnsicht === 'heute') {
    heute({ date: iso, fokus: true }).catch(fehler);
    return;
  }
  const knopf = document.querySelector('.heute-datumzeit');
  if (!knopf) return;
  const text = iso === todayIso()
    ? HEUTE_DATUM.format(new Date(`${iso}T12:00:00`))
    : formatDate(iso, { weekday: true, long: true });
  knopf.querySelector('strong')?.replaceChildren(text);
  knopf.setAttribute('aria-label', `Datum wählen (${text})`);
}

function heuteHeute() {
  angezeigtesDatum = todayIso();
  if (aktuelleAnsicht === 'heute') {
    heute({ date: angezeigtesDatum, fokus: true }).catch(fehler);
  } else {
    tabAnzeigen('heute');
  }
}
let datenRefreshTimer = null;
window.addEventListener('kostbar-daten-geaendert', (event) => {
  const art = event.detail?.art;
  clearTimeout(datenRefreshTimer);
  datenRefreshTimer = setTimeout(() => {
    if (art === 'tagebuch' && aktuelleAnsicht === 'heute') {
      heute({ date: angezeigtesDatum, ohneScroll: true }).catch(() => {});
    } else if (art === 'produkt' && aktuelleAnsicht === 'products') {
      produkte().catch(() => {});
    }
  }, 80);
});

// Nach einem automatischen Eintrag die offene Ansicht neu laden: Heute ohne Sprung,
// die übrigen Tabs über ihren normalen Renderer.
const ansichtAktualisieren = () => (aktuelleAnsicht === 'heute'
  ? heute({ date: angezeigtesDatum, ohneScroll: true })
  : ANSICHTEN[aktuelleAnsicht]());
const zeigeAnsicht = (v) => {
  aktuelleAnsicht = v;
  // Diagramm-Tooltips gehören zur Ansicht: beim Wechsel sofort zu, nicht erst nach 5 Sekunden.
  const tooltip = document.querySelector('.nv-tooltip');
  if (tooltip) tooltip.hidden = true;
  document.querySelectorAll('.nv-chart .ist-aktiv').forEach((el) => el.classList.remove('ist-aktiv'));
  document.body.classList.add('heute-theme');
  document.querySelector('meta[name="theme-color"]').content = '#0f1013';
  tabBar.setActive(v);
};
// Tab-Ansichten bekommen keinen eigenen Verlaufseintrag. So führt Zurück aus Rezepte,
// Produkte und Statistik immer direkt zu Home statt durch die zuletzt besuchten Tabs.
const TAB_ANSICHTEN = new Set(['heute', 'recipes', 'products', 'stats']);
const tiefeJetzt = () => Number(history.state?.tiefe) || 0;
const aktuellUrl = () => `${location.pathname}${location.search}${location.hash}`;
const urlFuerAnsicht = (v, ohneFilter = false) => {
  const u = new URL(location.href);
  if (ohneFilter) ['rolle', 'kat', 'unter', 'alle', 'seite', 'zuletzt'].forEach((k) => u.searchParams.delete(k));
  u.searchParams.delete('fuerdich');
  if (v !== 'recipes' || ohneFilter) u.searchParams.delete('rezept');
  if (v !== 'recipes' || ohneFilter) u.searchParams.delete('formular');
  if (v === 'heute') u.searchParams.delete('view'); else u.searchParams.set('view', v);
  return `${u.pathname}${u.search}${u.hash}`;
};
// Vor jedem neuen Eintrag die aktuelle Scrollposition im laufenden Eintrag sichern,
// damit Zurück wieder an dieselbe Stelle führt.
const merkeScroll = () => {
  const s = history.state;
  if (s && typeof s === 'object') history.replaceState({ ...s, scroll: window.scrollY }, '');
};
const nachScroll = (y) => {
  if (!y) return;
  requestAnimationFrame(() => window.scrollTo(0, y));
};
// Eine Ebene hoch: gibt es einen Eintrag darunter, zurückgehen; sonst neu zeichnen.
const zurueckEbene = (sonst) => { if (tiefeJetzt() > 0) history.back(); else sonst(); };

// Rezeptdetail als eigener Schritt, damit Zurück zur Liste führt.
const urlRezept = (id) => {
  const u = new URL(location.href);
  u.searchParams.set('view', 'recipes');
  u.searchParams.set('rezept', String(id));
  u.searchParams.delete('formular');
  if (filter.role) u.searchParams.set('rolle', filter.role); else u.searchParams.delete('rolle');
  const ziel = `${u.pathname}${u.search}${u.hash}`;
  if (ziel === aktuellUrl()) return;
  merkeScroll();
  history.pushState({ view: 'recipes', rezept: id, tiefe: tiefeJetzt() + 1 }, '', ziel);
};

// Neues Rezept oder Bearbeiten als eigener History-Schritt, damit Browser- und
// Handy-Zurück aus dem Formular zur Rezeptliste bzw. zum Detail führen.
const urlFormular = (id = null) => {
  const u = new URL(location.href);
  u.searchParams.set('view', 'recipes');
  u.searchParams.set('formular', id == null ? 'neu' : 'bearbeiten');
  if (id == null) u.searchParams.delete('rezept'); else u.searchParams.set('rezept', String(id));
  const ziel = `${u.pathname}${u.search}${u.hash}`;
  if (ziel === aktuellUrl()) return;
  merkeScroll();
  history.pushState({
    view: 'recipes', formular: id == null ? 'neu' : 'bearbeiten',
    ...(id == null ? {} : { rezept: id }), tiefe: tiefeJetzt() + 1,
  }, '', ziel);
};

// "Für dich" ist eine eigene Ebene über der Rezeptliste. Ohne diesen Eintrag würde die
// Zurück-Taste direkt nach Home springen.
const urlFuerDich = () => {
  const u = new URL(location.href);
  u.searchParams.set('view', 'recipes');
  u.searchParams.delete('rezept');
  u.searchParams.delete('formular');
  u.searchParams.delete('rolle');
  u.searchParams.set('fuerdich', '1');
  const ziel = `${u.pathname}${u.search}${u.hash}`;
  if (ziel === aktuellUrl()) return;
  merkeScroll();
  history.pushState({ view: 'recipes', fuerdich: true, tiefe: tiefeJetzt() + 1 }, '', ziel);
};

const urlAnsicht = (v, { ersetzen = false, ohneFilter = false } = {}) => {
  const ziel = urlFuerAnsicht(v, ohneFilter);
  if (ziel === aktuellUrl()) return;
  if (ersetzen || TAB_ANSICHTEN.has(v)) {
    // An Ort und Stelle ersetzen: der Eintrag darunter bleibt Home.
    history.replaceState({ view: v, tiefe: tiefeJetzt() }, '', ziel);
  } else {
    merkeScroll();
    history.pushState({ view: v, tiefe: tiefeJetzt() + 1 }, '', ziel);
  }
};
// Filterzustand in die URL schreiben, damit Zurück-Taste und Neuladen jeden Schritt kennen.
function zustandInUrl(ersetzen = false) {
  const u = new URL(location.href);
  const set = (k, v) => { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); };
  set('view', aktuelleAnsicht === 'heute' ? '' : aktuelleAnsicht);
  set('formular', '');
  set('rolle', aktuelleAnsicht === 'recipes' ? filter.role : '');
  set('kat', aktuelleAnsicht === 'products' ? pFilter.group : '');
  set('unter', aktuelleAnsicht === 'products' ? pFilter.subgroup : '');
  set('alle', aktuelleAnsicht === 'products' && pFilter.all && pFilter.group ? '1' : '');
  set('seite', aktuelleAnsicht === 'products' && pFilter.page > 1 ? String(pFilter.page) : '');
  set('zuletzt', aktuelleAnsicht === 'products' && pFilter.recent ? '1' : '');
  const ziel = `${u.pathname}${u.search}${u.hash}`;
  if (ziel === aktuellUrl()) return;
  // Filter und Unterseiten sind eine Ebene tiefer; Zurück geht schrittweise hinauf bis Home.
  if (ersetzen) history.replaceState({ view: aktuelleAnsicht, tiefe: tiefeJetzt() }, '', ziel);
  else { merkeScroll(); history.pushState({ view: aktuelleAnsicht, tiefe: tiefeJetzt() + 1 }, '', ziel); }
}

function zustandAusUrl() {
  const p = new URLSearchParams(location.search);
  filter = { q: '', maxMin: '', role: p.get('rolle') || '' };
  const gruppe = p.get('kat') || '';
  pFilter = {
    q: '', ingredient: '', page: Number(p.get('seite')) || 1,
    group: gruppe, subgroup: p.get('unter') || '', all: gruppe ? p.get('alle') === '1' : false,
    recent: p.get('zuletzt') === '1',
  };
}

// Android-Zurück: erst offene Dialoge schließen, dann zur vorigen Ansicht (mindestens Home).
// Tab-Klick aus einer Unterseite: erst auf die Tab-Ebene zurück, dann dort ersetzen.
// Danach ist der Eintrag darunter immer Home.
let tabZiel = null;
let overlayRueckkehr = false;
let offenesHomeMenue = null;
function tabWechseln(view) {
  if (overlayRueckkehr) {
    const danach = overlayRueckkehr;
    overlayRueckkehr = () => {
      if (typeof danach === 'function') danach();
      tabWechseln(view);
    };
    return;
  }
  const tiefe = tiefeJetzt();
  if (tiefe > 0) { tabZiel = view; history.go(-tiefe); return; }
  tabAnzeigen(view);
}
function tabAnzeigen(view) {
  // Ein Tab führt immer auf seine eigene Startebene (nicht in den letzten Filter).
  if (view === 'recipes') filter = { q: '', role: '', maxMin: '' };
  if (view === 'products') pFilter = produkteZurueck();
  zeigeAnsicht(view);
  urlAnsicht(view, { ohneFilter: true, ersetzen: true });
  window.scrollTo(0, 0);
  ANSICHTEN[view]().catch(fehler);
}

// Native Zurück benutzt dieselben Ebenen wie der Browser. Auf Heute darf die
// Activity schließen, sobald kein Dialog und keine Unterseite mehr offen ist.
window.__kostbarZurueck = () => {
  if (dialogRueckkehr || dialogAbbruchRueckkehr || overlayRueckkehr || tabZiel) return 'zurueck';
  const offen = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (offen && !offen.dataset.history && !offen.classList.contains('recht-dlg')) {
    if (offen.dispatchEvent(new Event('cancel', { cancelable: true }))) offen.close();
    return 'zurueck';
  }
  if (offen || offenesHomeMenue || offenerDatumsWaehler || tiefeJetzt() > 0) {
    history.back();
    return 'zurueck';
  }
  if (aktuelleAnsicht !== 'heute') {
    tabAnzeigen('heute');
    return 'zurueck';
  }
  return 'exit';
};

window.addEventListener('popstate', (ereignis) => {
  if (dialogAbbruchRueckkehr) { dialogAbbruchRueckkehr = false; return; }
  if (dialogRueckkehr) { dialogRueckkehr = false; return; } // nur der Dialog ging zu
  if (window.__kostbarRechtRueckkehr) { window.__kostbarRechtRueckkehr = false; return; } // Rechtstext ging zu
  if (overlayRueckkehr) {
    const danach = overlayRueckkehr;
    overlayRueckkehr = false;
    if (typeof danach === 'function') danach();
    return;
  }
  if (tabZiel) {
    const ziel = tabZiel;
    tabZiel = null;
    for (const dialog of document.querySelectorAll('dialog[open]')) {
      dialog.dataset.ohneHistory = '1';
      dialog.close();
    }
    offenesHomeMenue?.schliessen(true);
    offenerDatumsWaehler?.schliessen(true);
    history.replaceState({ view: ziel, tiefe: 0 }, '', urlFuerAnsicht(ziel, true));
    tabAnzeigen(ziel);
    return;
  }
  if (ereignis.__kostbarRecht) return;
  // Verschachtelte Fenster schließen von oben nach unten. Das Menü darunter
  // bleibt stehen, wenn beispielsweise sein Datenschutztext geschlossen wird.
  const offen = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (offen) {
    if (!offen.dispatchEvent(new Event('cancel', { cancelable: true }))) {
      dialogAbbruchRueckkehr = true;
      history.forward();
      return;
    }
    offen.dataset.ohneHistory = '1';
    offen.close();
    return;
  }
  if (offenesHomeMenue) {
    if (ereignis.state?.overlay === 'menue') offenesHomeMenue.hauptAnzeigen();
    else offenesHomeMenue.schliessen(true);
    return;
  }
  if (offenerDatumsWaehler) { offenerDatumsWaehler.schliessen(true); return; }
  if (ereignis.state?.guard) {
    if (aktuelleAnsicht !== 'heute') {
      tabAnzeigen('heute');
      history.replaceState({ guard: true, tiefe: 0 }, '', location.href);
      history.pushState({ view: 'heute', tiefe: 0 }, '', location.href);
      return;
    }
    history.back();
    return;
  }
  const p = new URLSearchParams(location.search);
  const gewuenscht = p.get('view');
  const ziel = Object.hasOwn(ANSICHTEN, gewuenscht) ? gewuenscht : 'heute';
  const y = Number(ereignis.state?.scroll) || 0;
  zustandAusUrl();
  zeigeAnsicht(ziel);
  if (ziel === 'recipes' && p.get('fuerdich') === '1') {
    swipeAnsicht({ merken: false }).catch(fehler).finally(() => nachScroll(y));
    return;
  }
  const formularModus = p.get('formular');
  const rezept = p.get('rezept');
  if (ziel === 'recipes' && formularModus) {
    if (rezept) {
      api('/recipes/' + Number(rezept))
        .then((r) => formular(r, { merken: false }))
        .catch(fehler);
    } else {
      ANSICHTEN.recipes().then(() => formular(null, { merken: false })).catch(fehler);
    }
    return;
  }
  if (ziel === 'recipes' && rezept) {
    detail(Number(rezept), { merken: false }).catch(fehler).finally(() => nachScroll(y));
    return;
  }
  window.scrollTo(0, 0);
  ANSICHTEN[ziel]().catch(fehler).finally(() => nachScroll(y));
});
// Kopfzeile mit den Bausteinen der App verbinden (eine Stelle, siehe kopfzeile.js).
kopfzeileEinrichten({
  el, todayIso, formatDate, zeigeUhrzeit, datumsWaehler, heute, fehler,
  datumWaehlen, heuteHeute,
  heuteDatum: HEUTE_DATUM,
});

const startParams = new URLSearchParams(location.search);
const startAnsicht = startParams.get('view');
const startFormular = startParams.get('formular');
const startRezept = startParams.get('rezept');
const ersteAnsicht = Object.hasOwn(ANSICHTEN, startAnsicht) ? startAnsicht : 'heute';
(async () => {
  if (istAbgemeldet()) {
    await erinnerungen.abstellen().catch(() => {});
    location.replace('/login.html?abgemeldet=1');
    return;
  }
  await kontoSchluesselSetzen();
  if (!istAbgemeldet() && window.__kostbarAndroid?.health?.readSteps && healthEinstellungAn('schritte')) {
    healthSchritteSynchronisieren({ tage: SCHRITTE_TAGE, neuLaden: true }).catch(() => {});
    setInterval(() => { healthSchritteSynchronisieren({ tage: 1, neuLaden: true }).catch(() => {}); }, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) healthSchritteSynchronisieren({ tage: 2, neuLaden: true }).catch(() => {});
    });
  }
  if (typeof healthGewichtSynchronisieren === 'function') await healthGewichtSynchronisieren().catch(() => {});
  zustandAusUrl();
  zeigeAnsicht(ersteAnsicht);
  // Auch direkt geöffnete Unterseiten erhalten ihre Tabwurzel und die Ebenen
  // dazwischen. Der Schutz-Eintrag führt vom letzten Tab zurück nach Heute.
  history.replaceState({ guard: true, tiefe: 0 }, '', urlFuerAnsicht('heute', true));
  history.pushState({ view: 'heute', tiefe: 0 }, '', urlFuerAnsicht('heute', true));
  if (ersteAnsicht !== 'heute') {
    history.pushState({ view: ersteAnsicht, tiefe: 0 }, '', urlFuerAnsicht(ersteAnsicht, true));
  }
  if (ersteAnsicht === 'products') {
    const produktStart = { ...pFilter };
    pFilter = produkteZurueck();
    if (produktStart.recent) {
      pFilter.recent = true;
      zustandInUrl();
    } else if (produktStart.group) {
      pFilter.group = produktStart.group;
      zustandInUrl();
      if (produktStart.subgroup || produktStart.all) {
        pFilter.subgroup = produktStart.subgroup;
        pFilter.all = produktStart.all;
        zustandInUrl();
      }
      if (produktStart.page > 1) {
        pFilter.page = produktStart.page;
        zustandInUrl();
      }
    }
  }
  if (ersteAnsicht === 'recipes') {
    if (filter.role) zustandInUrl();
    if (startParams.get('fuerdich') === '1') return swipeAnsicht();
    if (startRezept) await detail(Number(startRezept));
  }
  if (ersteAnsicht === 'recipes' && startFormular) {
    if (startRezept) {
      const r = await api('/recipes/' + Number(startRezept));
      formular(r, { merken: false });
    } else {
      await ANSICHTEN.recipes();
      formular(null, { merken: false });
    }
    return;
  }
  if (ersteAnsicht === 'recipes' && startRezept) return;
  return ANSICHTEN[ersteAnsicht]();
})().catch(fehler).finally(() => window.kostbarStartFertig?.());
// Schritte aus Health Connect in den Server uebernehmen.
// Heute laeuft der Wert mit; die letzten Tage werden nachgezogen, weil Health
// Connect sie rueckwirkend liefert. So fuellt sich die Historie von selbst,
// auch wenn die App abends zu war.
const SCHRITTE_TAGE = 7;
let schritteLauf = null;
let schritteHeute = null;
async function healthSchritteSynchronisieren({ tage = SCHRITTE_TAGE, neuLaden = false } = {}) {
  const konto = ERINNERUNGS_KONTO;
  const health = window.__kostbarAndroid?.health;
  const aktuell = () => Boolean(konto) && konto === ERINNERUNGS_KONTO && !istAbgemeldet() && healthEinstellungAn('schritte');
  if (!health?.readSteps || schritteLauf || !aktuell()) return schritteLauf;
  schritteLauf = (async () => {
    const datumHeute = todayIso();
    let geaendert = false;
    for (let i = 0; i < Math.max(1, tage); i += 1) {
      if (!aktuell()) return;
      const d = new Date(`${datumHeute}T12:00:00`);
      d.setDate(d.getDate() - i);
      const tag = d.toISOString().slice(0, 10);
      try {
        const r = await health.readSteps(tag);
        if (!aktuell() || !r?.granted) return;
        const n = Math.max(0, Math.round(Number(r.steps) || 0));
        // 0 ist bei Health Connect meist „nichts geliefert", nicht „nicht gelaufen".
        // Solche Werte überschreiben keine vorhandenen Einträge.
        if (n <= 0) continue;
        if (tag === datumHeute && schritteHeute === n) continue;
        await api('/schritte', { method: 'POST', headers: { 'X-Kostbar-Expected-Account': String(konto) }, body: { date: tag, steps: n } });
        if (tag === datumHeute) { geaendert = schritteHeute != null && schritteHeute !== n; schritteHeute = n; }
      } catch { /* ein einzelner Tag darf scheitern */ }
    }
    if (aktuell() && geaendert && neuLaden && aktuelleAnsicht === 'heute' && angezeigtesDatum === datumHeute
        && !document.querySelector('dialog[open]')) heute({ date: datumHeute, ohneScroll: true }).catch(() => {});
  })().finally(() => { schritteLauf = null; });
  return schritteLauf;
}

offlineStatusAnzeigen();
serviceWorkerStarten().catch(error => console.warn('Kostbar Service Worker', error));
setInterval(() => {
  const uhr = main.querySelector('.heute-uhrzeit');
  if (uhr) zeigeUhrzeit(uhr);
}, 1000 * 15);

if (window.__kostbarAndroid) {
  const gewichtAktualisieren = () => {
    if (!document.hidden && !istAbgemeldet()) healthGewichtSynchronisieren().catch(() => {});
  };
  setInterval(gewichtAktualisieren, 60000);
  document.addEventListener('visibilitychange', gewichtAktualisieren);
}
