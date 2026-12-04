// Langzeitgedächtnis des Chats: eine eigene kleine Datenbank je Benutzer (chat.db).
// Die KI bekommt daraus nur, was sie gerade braucht — der Verlauf wächst, der Auftrag nicht.
//
// Mehrkontenbetrieb: eine Verbindung je Datenbankpfad. Ohne Pfad gilt weiterhin der global
// gesetzte Benutzerordner, damit bestehende Aufrufe unverändert funktionieren.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chatDbPfad } from './profil-datei.js';

const verbindungen = new Map();

function oeffnen(pfad) {
  const ziel = pfad ? String(pfad) : chatDbPfad();
  if (!ziel) return null;
  const vorhanden = verbindungen.get(ziel);
  if (vorhanden) return vorhanden;
  // Migration: chat.db lag früher direkt im Benutzerordner, jetzt im Agent-Ordner.
  try {
    mkdirSync(dirname(ziel), { recursive: true });
    const alt = join(dirname(ziel), '..', 'chat.db');
    if (!existsSync(ziel) && existsSync(alt)) {
      renameSync(alt, ziel);
      for (const endung of ['-wal', '-shm']) {
        if (existsSync(alt + endung)) renameSync(alt + endung, ziel + endung);
      }
    }
  } catch { /* Migration darf den Start nicht verhindern */ }
  const db = new DatabaseSync(ziel);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec('PRAGMA journal_mode = WAL');
    db.exec(`CREATE TABLE IF NOT EXISTS nachrichten (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rolle TEXT NOT NULL,
      text TEXT NOT NULL,
      karten TEXT,
      erstellt_am TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    // Kontextverdichtung: genau eine Zeile je Benutzer. Sie hält die Zusammenfassung des
    // älteren Verlaufs und bis zu welcher Nachricht sie reicht.
    db.exec(`CREATE TABLE IF NOT EXISTS verdichtung (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      text TEXT NOT NULL DEFAULT '',
      bis_id INTEGER NOT NULL DEFAULT 0,
      stand TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
  } catch (e) {
    try { db.close(); } catch { /* Aufräumen ist Beiwerk */ }
    throw e;
  }
  verbindungen.set(ziel, db);
  return db;
}

// Öffentlich für Aufrufer, die die Verbindung selbst brauchen.
export function chatDbFuer(pfad) {
  return oeffnen(pfad);
}

// Quelle darf ein Pfad, ein Pfad-Objekt ({ chatDb }) oder nichts sein (globaler Ordner).
const dbFuer = (quelle) => {
  if (!quelle) return oeffnen(null);
  if (typeof quelle === 'string') return oeffnen(quelle);
  return oeffnen(quelle.chatDb ?? null);
};

export function chatSpeichern(nutzerText, kiAntwort, karten = [], pfade = null) {
  const db = dbFuer(pfade);
  if (!db) return;
  try {
    db.prepare('INSERT INTO nachrichten(rolle,text,karten) VALUES (?,?,?)').run('user', String(nutzerText).slice(0, 4000), null);
    db.prepare('INSERT INTO nachrichten(rolle,text,karten) VALUES (?,?,?)').run('assistant', String(kiAntwort).slice(0, 4000),
      karten.length ? JSON.stringify(karten) : null);
  } catch { /* Verlauf ist Beiwerk, der Chat darf daran nicht scheitern */ }
}

// Ab welcher Nachricht ist der Verlauf noch unverdichtet? Alles darüber ist Zusammenfassung.
export function verdichtungLesen(pfade = null) {
  const db = dbFuer(pfade);
  if (!db) return { text: '', bisId: 0 };
  try {
    const zeile = db.prepare('SELECT text, bis_id FROM verdichtung WHERE id=1').get();
    return { text: String(zeile?.text ?? ''), bisId: Number(zeile?.bis_id) || 0 };
  } catch { return { text: '', bisId: 0 }; }
}

export function verdichtungSchreiben(text, bisId, pfade = null) {
  const db = dbFuer(pfade);
  if (!db) return false;
  try {
    db.prepare(`INSERT INTO verdichtung(id,text,bis_id,stand) VALUES (1,?,?,datetime('now'))
      ON CONFLICT(id) DO UPDATE SET text=excluded.text, bis_id=excluded.bis_id, stand=excluded.stand`)
      .run(String(text).slice(0, 6000), Number(bisId) || 0);
    return true;
  } catch { return false; }
}

// Nachrichten ab einer ID, aufsteigend — die Grundlage für die nächste Verdichtung.
export function chatAbId(abId, limit = 500, pfade = null) {
  const db = dbFuer(pfade);
  if (!db) return [];
  try {
    return db.prepare('SELECT id, rolle, text FROM nachrichten WHERE id > ? ORDER BY id LIMIT ?')
      .all(Number(abId) || 0, limit);
  } catch { return []; }
}

export function chatVerlauf(limit = 20, pfade = null) {
  const db = dbFuer(pfade);
  if (!db) return [];
  try {
    return db.prepare('SELECT rolle, text, karten, erstellt_am FROM nachrichten ORDER BY id DESC LIMIT ?').all(limit).reverse();
  } catch { return []; }
}

// Verbindung schließen, etwa bevor ein Benutzerordner gelöscht wird.
export function chatDbSchliessen(pfad) {
  const ziel = pfad ? String(pfad) : null;
  if (!ziel || !verbindungen.has(ziel)) return false;
  const db = verbindungen.get(ziel);
  verbindungen.delete(ziel);
  try { db.close(); return true; } catch { return false; }
}

// Alle offenen Chat-Datenbanken schließen (nur für Tests und Aufräumarbeiten gedacht).
export function chatDbsSchliessen() {
  for (const pfad of [...verbindungen.keys()]) chatDbSchliessen(pfad);
}
