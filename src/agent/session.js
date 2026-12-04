// Sitzung des Agenten: User/<slug>/agent/session.json.
// Die Verdichtung liegt in chat.db (Tabelle `verdichtung`); hier ist nur der
// Transportzustand für Claude resume.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentOrdner } from '../profil-datei.js';
import { verdichtungLesen as chatVerdichtungLesen, verdichtungSchreiben as chatVerdichtungSchreiben } from '../chat-db.js';

const SESSION = 'session.json';

const ordner = (pfade) => pfade?.agent ?? agentOrdner(pfade);
const datei = (pfade, name) => {
  const o = ordner(pfade);
  return o ? join(o, name) : null;
};

function schreiben(pfade, name, text, mode = 0o660) {
  const ziel = datei(pfade, name);
  if (!ziel) return false;
  try {
    mkdirSync(ordner(pfade), { recursive: true, mode: 0o770 });
    try { chmodSync(ordner(pfade), 0o770); } catch { /* Rechte */ }
    const temp = `${ziel}.tmp`;
    writeFileSync(temp, text, { mode });
    try { chmodSync(temp, mode); } catch { /* Rechte */ }
    renameSync(temp, ziel);
    try { chmodSync(ziel, mode); } catch { /* Rechte */ }
    return true;
  } catch { return false; }
}

export function sessionLesen(pfade = null) {
  const ziel = datei(pfade, SESSION);
  if (!ziel || !existsSync(ziel)) return null;
  try {
    const roh = JSON.parse(readFileSync(ziel, 'utf8'));
    if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return null;
    const id = typeof roh.id === 'string' && roh.id.trim() ? roh.id.trim() : null;
    const verdichtet = roh.verdichtet && typeof roh.verdichtet === 'object'
      ? { anzahl: Math.max(0, Number(roh.verdichtet.anzahl) || 0),
          am: typeof roh.verdichtet.am === 'string' ? roh.verdichtet.am : null }
      : null;
    const personaHash = typeof roh.persona_hash === 'string' && roh.persona_hash ? roh.persona_hash : null;
    return id || verdichtet ? { id, verdichtet, personaHash } : null;
  } catch { return null; }
}

export function sessionSchreiben(pfade, id, verdichtet = undefined, personaHash = undefined) {
  const alt = sessionLesen(pfade);
  const meta = verdichtet === undefined ? alt?.verdichtet ?? null : verdichtet;
  const hash = personaHash === undefined ? alt?.personaHash ?? null : personaHash;
  const daten = { id: String(id), gespeichert: new Date().toISOString() };
  if (meta) daten.verdichtet = meta;
  if (hash) daten.persona_hash = String(hash);
  return schreiben(pfade, SESSION, `${JSON.stringify(daten, null, 2)}\n`);
}

export function sessionLoeschen(pfade = null) {
  const ziel = datei(pfade, SESSION);
  if (!ziel || !existsSync(ziel)) return false;
  try { unlinkSync(ziel); return true; } catch { return false; }
}

export function verdichtungLesen(pfade = null) {
  return chatVerdichtungLesen(pfade).text;
}

export function verdichtungSchreiben(pfade, text) {
  const sauber = String(text ?? '').trim();
  if (!sauber) return false;
  return chatVerdichtungSchreiben(sauber.slice(0, 6000), 0, pfade);
}
