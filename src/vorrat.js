// Vorratskammer und manuelle Einkaufsliste in der persönlichen Datenbank.
// Die plan-abgeleitete Einkaufsliste (shopping_checks) ist davon getrennt.
// Die alten Markdown-Dateien werden beim ersten Zugriff einmalig importiert und gelöscht.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { einkaufPfad, vorratPfad } from './profil-datei.js';

const MAX_ZEILEN = 200;
const MAX_PROMPT = 3500;
const ZAHL = /^([0-9]+(?:[.,][0-9]+)?)\s*([^\s0-9]+)?\s+(.+)$/;
const TABELLE = { vorrat: 'pantry_items', einkauf: 'shopping_items' };

export function ensureLager(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pantry_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      amount REAL,
      unit TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shopping_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      amount REAL,
      unit TEXT,
      checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0,1)),
      source TEXT NOT NULL DEFAULT 'manuell',
      plan_item_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_shopping_items_checked ON shopping_items(checked);
  `);
}

function parse(zeile) {
  const m = String(zeile).match(ZAHL);
  if (!m) return { menge: null, einheit: null, name: String(zeile).trim() };
  return { menge: Number(m[1].replace(',', '.')), einheit: m[2] || null, name: m[3].trim() };
}

function liesDatei(pfad) {
  if (!pfad || !existsSync(pfad)) return [];
  try {
    return readFileSync(pfad, 'utf8').split('\n')
      .map((z) => z.trim())
      .filter((z) => /^[-*]\s+/.test(z))
      .map((z) => z.replace(/^[-*]\s+/, '').trim())
      .filter(Boolean)
      .slice(0, MAX_ZEILEN);
  } catch { return []; }
}

function alsListe(db, art) {
  ensureLager(db);
  const rows = db.prepare(`SELECT name, amount, unit FROM ${TABELLE[art]} ORDER BY name COLLATE NOCASE`).all();
  return rows.map((r) => ({ menge: r.amount, einheit: r.unit, name: r.name }));
}

function migrieren(db, pfade = null) {
  if (!pfade || typeof pfade !== 'object') return;
  ensureLager(db);
  for (const art of ['vorrat', 'einkauf']) {
    const vorhanden = db.prepare(`SELECT COUNT(*) AS n FROM ${TABELLE[art]}`).get().n > 0;
    const pfad = art === 'vorrat' ? (pfade.vorrat ?? vorratPfad(pfade)) : (pfade.einkauf ?? einkaufPfad(pfade));
    const alt = art === 'vorrat' ? pfade.vorratAlt : pfade.einkaufAlt;
    const quelle = liesDatei(pfad).length ? pfad : (alt && existsSync(alt) ? alt : null);
    // Nur importieren, wenn die Tabelle leer ist. Danach ist die Datei keine Quelle mehr.
    if (!vorhanden) {
      const zeilen = liesDatei(quelle);
      if (zeilen.length) {
        const liste = zeilen.map(parse).filter((e) => e.name);
        if (liste.length) saveListe(db, art, liste);
      }
    }
    if (quelle) { try { rmSync(quelle, { force: true }); } catch { /* Rechte */ } }
    if (pfad && pfad !== quelle && existsSync(pfad)) {
      try { rmSync(pfad, { force: true }); } catch { /* Rechte */ }
    }
  }
}

function anwenden(liste, aktionen) {
  const log = [];
  for (const a of (Array.isArray(aktionen) ? aktionen : []).slice(0, 30)) {
    if (!a || typeof a !== 'object') continue;
    const art = String(a.aktion ?? '').toLowerCase();
    const name = String(a.name ?? '').trim().slice(0, 120);
    if (!name) continue;
    const idx = liste.findIndex((e) => e.name.toLowerCase() === name.toLowerCase());
    const menge = a.menge == null || a.menge === '' ? null : Number(String(a.menge).replace(',', '.'));
    const einheit = a.einheit == null || a.einheit === '' ? null : String(a.einheit).slice(0, 20);
    if (art === 'del' || art === 'entfernen' || art === 'loeschen') {
      if (idx >= 0) log.push(`− ${zeileAus(liste.splice(idx, 1)[0])}`);
      continue;
    }
    if (art === 'verbrauch' || art === 'reduce' || art === 'abziehen') {
      if (idx < 0) continue;
      const e = liste[idx];
      if (menge == null || e.menge == null) { log.push(`− ${zeileAus(e)}`); liste.splice(idx, 1); continue; }
      const rest = Math.round((e.menge - menge) * 100) / 100;
      if (rest <= 0) log.push(`− ${zeileAus(e)}`);
      else log.push(`− ${zahlText(menge)} ${e.einheit || ''} ${e.name}`.replace(/\s+/g, ' '));
      if (rest <= 0) liste.splice(idx, 1); else e.menge = rest;
      continue;
    }
    if (idx >= 0) {
      const e = liste[idx];
      if (art === 'add' && menge != null && e.menge != null && (!einheit || !e.einheit || einheit === e.einheit)) {
        e.menge = Math.round((e.menge + menge) * 100) / 100;
      } else {
        if (menge != null) e.menge = menge;
        if (einheit) e.einheit = einheit;
      }
      log.push(`+ ${zeileAus(e)}`);
    } else {
      const e = { menge, einheit, name };
      liste.push(e);
      log.push(`+ ${zeileAus(e)}`);
    }
  }
  return log;
}

const zahlText = (n) => String(n).replace('.', ',');
const zeileAus = (e) => [e.menge != null ? zahlText(e.menge) : '', e.einheit || '', e.name].filter(Boolean).join(' ');

function saveListe(db, art, liste) {
  ensureLager(db);
  const tabelle = TABELLE[art];
  db.exec('BEGIN');
  try {
    db.prepare(`DELETE FROM ${tabelle}`).run();
    const insert = db.prepare(`INSERT INTO ${tabelle}(name, amount, unit${art === 'einkauf' ? ', checked' : ''})
      VALUES (?,?,?${art === 'einkauf' ? ',0' : ''})`);
    for (const e of liste.slice(0, MAX_ZEILEN)) {
      if (!e?.name) continue;
      insert.run(String(e.name).slice(0, 120),
        Number.isFinite(Number(e.menge)) ? Number(e.menge) : null,
        e.einheit == null ? null : String(e.einheit).slice(0, 20));
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function vorratText(db, pfade = null) {
  migrieren(db, pfade);
  return { vorrat: alsListe(db, 'vorrat'), einkauf: alsListe(db, 'einkauf') };
}

export function listeErsetzen(db, art, eintraege, pfade = null) {
  const istVorrat = art !== 'einkauf';
  migrieren(db, pfade);
  const liste = (Array.isArray(eintraege) ? eintraege : []).slice(0, MAX_ZEILEN)
    .map((e) => ({
      menge: e?.menge != null && e.menge !== '' ? Number(String(e.menge).replace(',', '.')) : null,
      einheit: e?.einheit ? String(e.einheit).slice(0, 20) : null,
      name: String(e?.name ?? '').trim().slice(0, 120),
    }))
    .filter((e) => e.name);
  saveListe(db, istVorrat ? 'vorrat' : 'einkauf', liste);
  return vorratText(db);
}

export function vorratBlock(db, pfade = null, { vorrat = true, einkauf = true } = {}) {
  migrieren(db, pfade);
  if (!vorrat && !einkauf) return '';
  const teile = [];
  if (vorrat) {
    const v = alsListe(db, 'vorrat').map((e) => `- ${zeileAus(e)}`).join('\n');
    teile.push('Vorratskammer (was zu Hause da ist):', v.slice(0, MAX_PROMPT) || '(leer)');
  }
  if (einkauf) {
    const e = alsListe(db, 'einkauf').map((e) => `- ${zeileAus(e)}`).join('\n');
    teile.push('Einkaufsliste (was noch geholt werden muss):', e.slice(0, MAX_PROMPT) || '(leer)');
  }
  return teile.join('\n');
}

// Führt die Aktionen aus dem Chat aus und liefert zurück, was sich geändert hat.
export function vorratAusChat(db, vorratAktionen, einkaufAktionen, pfade = null) {
  migrieren(db, pfade);
  const ergebnis = { vorrat: [], einkauf: [] };
  if (Array.isArray(vorratAktionen) && vorratAktionen.length) {
    const liste = alsListe(db, 'vorrat');
    ergebnis.vorrat = anwenden(liste, vorratAktionen);
    saveListe(db, 'vorrat', liste);
  }
  if (Array.isArray(einkaufAktionen) && einkaufAktionen.length) {
    const liste = alsListe(db, 'einkauf');
    ergebnis.einkauf = anwenden(liste, einkaufAktionen);
    saveListe(db, 'einkauf', liste);
  }
  return ergebnis;
}
