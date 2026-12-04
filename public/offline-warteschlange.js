// Offline-Warteschlange: Schreibversuche ohne Netz gehen nicht verloren.
// Abgelegt in IndexedDB, abgespielt sobald die App wieder Netz hat.
// Jeder Eintrag ist eine Absicht (Methode, Pfad, Rumpf), keine Momentaufnahme.
const DB_NAME = 'kostbar-offline';
const STORE = 'absichten';
const VERSION = 1;

// Ein wartender Eintrag zeigt seine Nährwerte aus der Absicht. Ändert man die Menge,
// müssen die Werte mitwachsen — dieselbe Rechnung wie auf dem Server beim Anlegen.
export function angepassteAnzeige(anzeige, alteMenge, neueMenge) {
  if (!anzeige || typeof anzeige !== 'object') return anzeige ?? null;
  const alt = Number(alteMenge) || 0;
  const neu = Number(neueMenge) || 0;
  if (!(alt > 0) || !(neu > 0) || alt === neu) return anzeige;
  const faktor = neu / alt;
  const ergebnis = { ...anzeige };
  for (const feld of ['kcal', 'carbs', 'protein', 'fat', 'fiber', 'sugar', 'salt']) {
    const wert = Number(anzeige[feld]);
    if (anzeige[feld] != null && Number.isFinite(wert)) {
      ergebnis[feld] = Math.round(wert * faktor * 100) / 100;
    }
  }
  return ergebnis;
}

let dbBereit = null;
function datenbank() {
  if (dbBereit) return dbBereit;
  dbBereit = new Promise((fertig, fehler) => {
    const anfrage = indexedDB.open(DB_NAME, VERSION);
    anfrage.onupgradeneeded = () => {
      const db = anfrage.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const speicher = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        speicher.createIndex('zeit', 'zeit');
      }
    };
    anfrage.onsuccess = () => fertig(anfrage.result);
    anfrage.onerror = () => fehler(anfrage.error);
  });
  return dbBereit;
}

async function transaktion(modus, arbeit) {
  const db = await datenbank();
  return new Promise((fertig, fehler) => {
    const tx = db.transaction(STORE, modus);
    const speicher = tx.objectStore(STORE);
    let ergebnis;
    try { ergebnis = arbeit(speicher); } catch (f) { fehler(f); return; }
    tx.oncomplete = () => fertig(ergebnis?.result ?? ergebnis);
    tx.onerror = () => fehler(tx.error);
    tx.onabort = () => fehler(tx.error);
  });
}

let aktivesKonto = null;
const kontoKennung = (wert) => /^(?:[1-9][0-9]*|lokal:[1-9][0-9]*)$/.test(String(wert ?? '')) ? String(wert) : null;
const gehoertZu = (eintrag, konto) => Boolean(konto) && eintrag?.konto === konto;

// Senden und Bearbeiten teilen die Sperre auch zwischen Browser-Tabs.
let schreibAktiv = false;
async function mitSchreibsperre(arbeit, warten = false) {
  const ausfuehren = async (sperre) => {
    if (sperre === null || schreibAktiv) throw new Error('Offline-Einträge werden gerade übertragen. Bitte kurz warten und erneut versuchen.');
    schreibAktiv = true;
    try { return await arbeit(); }
    finally { schreibAktiv = false; }
  };
  if (globalThis.navigator?.locks) {
    return navigator.locks.request('kostbar-offline-schreiben', { ifAvailable: !warten }, ausfuehren);
  }
  return ausfuehren();
}

// Lesen und Schreiben desselben Eintrags bleiben in einer IndexedDB-Transaktion.
async function eintragBearbeiten(id, bearbeiten, konto, unzugeordnet = false, erwartet = null) {
  if (!konto) return null;
  let ergebnis = null;
  await transaktion('readwrite', (speicher) => {
    const anfrage = speicher.get(id);
    anfrage.onsuccess = () => {
      const alt = anfrage.result;
      if (!alt || (unzugeordnet ? Boolean(alt.konto) : !gehoertZu(alt, konto))) return;
      if (erwartet && JSON.stringify(alt) !== JSON.stringify(erwartet)) return;
      const neu = bearbeiten(alt);
      if (neu === null) speicher.delete(id);
      else speicher.put(neu);
      ergebnis = neu ?? alt;
    };
  });
  return ergebnis;
}

export const warteschlange = {
  async kontoSetzen(konto) {
    aktivesKonto = kontoKennung(konto);
    await this.melden();
  },
  async anhaengen(absicht) {
    if (!aktivesKonto) throw new Error('Bitte zuerst ein Konto laden, damit der Offline-Eintrag zugeordnet werden kann.');
    const eintrag = { ...absicht, konto: aktivesKonto, zeit: Date.now() };
    await transaktion('readwrite', (s) => s.add(eintrag));
    await this.melden();
    return eintrag;
  },
  async offene() {
    const konto = aktivesKonto;
    if (!konto) return [];
    const alle = await transaktion('readonly', (s) => s.getAll());
    if (aktivesKonto !== konto) return [];
    return (alle ?? []).filter(eintrag => gehoertZu(eintrag, konto))
      .sort((a, b) => a.zeit - b.zeit || a.id - b.id);
  },
  async unzugeordnete() {
    if (!aktivesKonto) return [];
    const alle = await transaktion('readonly', (s) => s.getAll());
    return (alle ?? []).filter(eintrag => !eintrag.konto).sort((a, b) => a.zeit - b.zeit || a.id - b.id);
  },
  async zuordnen(id) {
    return mitSchreibsperre(async () => {
      const konto = aktivesKonto;
      const eintrag = await eintragBearbeiten(id, alt => ({ ...alt, konto }), konto, true);
      await this.melden();
      return eintrag;
    });
  },
  async entfernen(id) {
    return mitSchreibsperre(async () => {
      const entfernt = await eintragBearbeiten(id, () => null, aktivesKonto);
      await this.melden();
      return Boolean(entfernt);
    });
  },
  async nachId(id) {
    const konto = aktivesKonto;
    if (!konto) return null;
    const eintrag = await transaktion('readonly', (s) => s.get(id));
    return aktivesKonto === konto && gehoertZu(eintrag, konto) ? eintrag : null;
  },
  async aendern(id, aenderung) {
    return mitSchreibsperre(async () => {
      const eintrag = await eintragBearbeiten(id, alt => ({
        ...alt,
        ...aenderung,
        id: alt.id,
        konto: alt.konto,
        rumpf: aenderung?.rumpf ? { ...alt.rumpf, ...aenderung.rumpf } : alt.rumpf,
        anzeige: aenderung?.anzeige === undefined ? alt.anzeige : aenderung.anzeige,
      }), aktivesKonto);
      await this.melden();
      return eintrag;
    });
  },
  async leeren() {
    return mitSchreibsperre(async () => {
      const konto = aktivesKonto;
      await transaktion('readwrite', (s) => {
        const anfrage = s.getAll();
        anfrage.onsuccess = () => {
          for (const eintrag of anfrage.result ?? []) {
            if (gehoertZu(eintrag, konto)) s.delete(eintrag.id);
          }
        };
      });
      await this.melden();
    });
  },
  async anzahl() {
    return (await this.offene()).length;
  },
  async eintraegeFuerTag(datum) {
    const alle = await this.offene();
    return alle
      .filter((eintrag) => eintrag.art === 'tagebuch' && eintrag.rumpf?.date === datum)
      .map((eintrag) => ({
        id: 'offline-' + eintrag.id,
        date: eintrag.rumpf.date,
        time: eintrag.rumpf.time ?? '--:--',
        role: eintrag.rumpf.role ?? 'snack',
        status: eintrag.rumpf.status ?? 'eaten',
        title: eintrag.anzeige?.title ?? 'Eintrag',
        amount: Number(eintrag.rumpf.amount) || 0,
        unit: eintrag.rumpf.unit ?? 'g',
        kcal: Number(eintrag.anzeige?.kcal) || 0,
        carbs: Number(eintrag.anzeige?.carbs) || 0,
        protein: Number(eintrag.anzeige?.protein) || 0,
        fat: Number(eintrag.anzeige?.fat) || 0,
        fiber: eintrag.anzeige?.fiber ?? null,
        sugar: eintrag.anzeige?.sugar ?? null,
        salt: eintrag.anzeige?.salt ?? null,
        offline: true,
      }));
  },
  async melden() {
    const konto = aktivesKonto;
    const anzahl = (await this.offene()).length;
    const unzugeordnet = (await this.unzugeordnete()).length;
    if (konto === aktivesKonto) {
      window.dispatchEvent(new CustomEvent('kostbar-warteschlange', { detail: { anzahl, unzugeordnet } }));
    }
    return anzahl;
  },
};

// Erkennungsmerkmal eines Tagebucheintrags, ohne Server-IDs. Katalogware wird über ihre
// Quelle erkannt, alles andere über den Titel.
export function signatur(eintrag) {
  const quelleId = eintrag?.source_id == null ? '' : String(eintrag.source_id).trim();
  const quelle = quelleId
    ? `quelle:${eintrag.source_type ?? ''}:${quelleId}`
    : `titel:${String(eintrag.title ?? '').trim().toLowerCase()}`;
  if (!quelleId && !String(eintrag?.title ?? '').trim()) return null;
  return [eintrag?.date ?? '', eintrag?.role ?? '', quelle, Number(eintrag?.amount) || 0, eintrag?.unit ?? ''].join('|');
}

// Was liegt für diesen Tag schon auf dem Server? Ein Zähler je Merkmal, damit zwei
// gleiche Absichten auch zwei Einträge verlangen.
async function tagesStand(datum, konto) {
  const antwort = await fetch(`/api/diary?date=${encodeURIComponent(datum)}&abgleich=${Date.now()}`, {
    cache: 'no-store',
    headers: { accept: 'application/json', 'X-Kostbar-Expected-Account': konto },
  });
  if (!antwort.ok || antwort.redirected || antwort.headers.get('X-Kostbar-Account') !== konto) return null;
  const daten = await antwort.json().catch(() => null);
  const liste = Array.isArray(daten?.entries) ? daten.entries : [];
  const zaehler = new Map();
  for (const eintrag of liste) {
    if (String(eintrag?.id ?? '').startsWith('offline-')) continue;
    const merkmal = signatur(eintrag);
    if (!merkmal) continue;
    zaehler.set(merkmal, (zaehler.get(merkmal) ?? 0) + 1);
  }
  return zaehler;
}

// Kam der Eintrag schon an, obwohl die Antwort verloren ging? Dann nur aufräumen.
async function bereitsAngekommen(eintrag, staende, konto) {
  if (eintrag.art !== 'tagebuch') return false;
  const datum = eintrag.rumpf?.date;
  if (!datum) return false;
  if (!staende.has(datum)) staende.set(datum, await tagesStand(datum, konto).catch(() => null));
  const stand = staende.get(datum);
  if (!stand) return false;
  const merkmal = signatur({ ...eintrag.rumpf, title: eintrag.rumpf?.title ?? eintrag.anzeige?.title });
  if (!merkmal) return false;
  const offen = stand.get(merkmal) ?? 0;
  if (offen <= 0) return false;
  stand.set(merkmal, offen - 1);
  return true;
}

let laeuft = null;
export async function abspielen() {
  if (laeuft) return laeuft;
  const konto = aktivesKonto;
  if (!konto) return 0;
  laeuft = mitSchreibsperre(async () => {
    // Der eindeutige Abruf verhindert auch einen alten Sitzungsstand im Service Worker.
    let sitzung;
    try {
      const antwort = await fetch(`/api/konto/ich?abgleich=${Date.now()}-${Math.random()}`, {
        cache: 'no-store',
        headers: { accept: 'application/json', 'X-Kostbar-Expected-Account': konto },
      });
      if (!antwort.ok || antwort.redirected) return 0;
      sitzung = await antwort.json();
    } catch { return 0; }
    if (sitzung?.accountKey !== konto || aktivesKonto !== konto) return 0;
    const offen = await warteschlange.offene();
    const staende = new Map();
    let erledigt = 0;
    for (const eintrag of offen) {
      if (aktivesKonto !== konto || !gehoertZu(eintrag, konto)) break;
      if (eintrag.ungewiss && await bereitsAngekommen(eintrag, staende, konto).catch(() => false)) {
        if (await eintragBearbeiten(eintrag.id, () => null, konto, false, eintrag)) erledigt += 1;
        continue;
      }
      try {
        const antwort = await fetch(eintrag.pfad, {
          method: eintrag.methode,
          headers: { 'content-type': 'application/json', 'X-Kostbar-Expected-Account': konto },
          body: eintrag.rumpf === undefined ? undefined : JSON.stringify(eintrag.rumpf),
        });
        if (antwort.status === 401 || antwort.status === 403 || antwort.redirected
          || antwort.headers.get('content-type')?.includes('text/html')
          || antwort.headers.get('X-Kostbar-Account') !== konto) break;
        if (antwort.ok || (antwort.status >= 400 && antwort.status < 500 && antwort.status !== 408 && antwort.status !== 429)) {
          if (await eintragBearbeiten(eintrag.id, () => null, konto, false, eintrag)) erledigt += 1;
        } else break;
      } catch {
        await eintragBearbeiten(eintrag.id, alt => ({ ...alt, ungewiss: true }), konto).catch(() => {});
        break;
      }
    }
    await warteschlange.melden();
    return erledigt;
  }, true).finally(() => { laeuft = null; });
  return laeuft;
}

let gestartet = false;
export function autostart() {
  if (gestartet) return;
  gestartet = true;
  const versuchen = () => abspielen().then((n) => { if (n) window.dispatchEvent(new Event('kostbar-synchronisiert')); }).catch(() => {});
  window.addEventListener('online', versuchen);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) versuchen(); });
  versuchen();
}
