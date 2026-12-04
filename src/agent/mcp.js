// MCP-Server für den Kostbar-Agenten: Claude Code sieht nur diese Werkzeuge,
// alles andere (Bash, Dateien, Netz) wird auf der Client-Seite gesperrt.
// Start: node src/agent/mcp.js  (Env: KOSTBAR_DB, KOSTBAR_KATALOG, KOSTBAR_ORDNER)
import readline from 'node:readline';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../db.js';
import { getProfile } from '../person.js';
import { rezepteSuchen, produkteSuchen, webSuchen, webBereit } from '../chat-suche.js';
import { vorratAusChat, vorratText } from '../vorrat.js';
import { werteLesen } from '../werte.js';
import { ensureNotizen, getNotiz, putNotiz } from '../notizen.js';
import { matchesAllergy } from '../taste.js';
import { karteAus, karteErgaenzen } from './karten.js';
import { karteAusEintrag } from './eintrag.js';
import { TOOLS } from './tools.js';

const erlaubteNamen = process.env.KOSTBAR_WERKZEUGE
  ? new Set(process.env.KOSTBAR_WERKZEUGE.split(',').map((n) => n.trim()).filter(Boolean))
  : null;
const MCP_TOOLS = TOOLS
  .filter((t) => !erlaubteNamen || erlaubteNamen.has(t.function.name))
  .map((t) => ({
    name: t.function.name,
    description: t.function.description,
    inputSchema: t.function.parameters,
  }));

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
// Der im Chat gewählte Tag kommt über die Umgebung; UTC-heute ist nur der Notfall.
const datumJetzt = () => {
  const d = String(process.env.KOSTBAR_DATUM ?? '');
  return DATUM.test(d) ? d : new Date().toISOString().slice(0, 10);
};
const ordner = process.env.KOSTBAR_ORDNER || process.cwd();
const pfade = {
  ordner,
  vorrat: join(ordner, 'agent', 'vorratskammer.md'),
  einkauf: join(ordner, 'agent', 'einkaufsliste.md'),
  agent: join(ordner, 'agent'),
};
const agentOrdner = pfade.agent;
try { mkdirSync(agentOrdner, { recursive: true }); } catch { /* Rechte */ }
// Die Profil-JSON gehört dem Agenten und liegt direkt in seinem Ordner.
const db = openDb(process.env.KOSTBAR_DB || join(ordner, 'daten.db'),
  process.env.KOSTBAR_KATALOG ? { katalog: process.env.KOSTBAR_KATALOG } : {});
const profilJetzt = () => getProfile(db, 1);

function sammle(datei, wert) {
  const pfad = join(agentOrdner, datei);
  let liste = [];
  try { liste = JSON.parse(readFileSync(pfad, 'utf8')); } catch { liste = []; }
  if (!Array.isArray(liste)) liste = [];
  liste.push(wert);
  try { writeFileSync(pfad, JSON.stringify(liste)); } catch { /* Rechte */ }
}

async function ausfuehren(name, args) {
  if (erlaubteNamen && !erlaubteNamen.has(name)) {
    return { fehler: `Werkzeug ${name} ist für dieses Konto nicht freigegeben.` };
  }
  const a = args && typeof args === 'object' ? args : {};
  const profil = profilJetzt();
  if (name === 'profil_lesen') return profil ?? {};
  if (name === 'rezepte_suchen') return rezepteSuchen(db, a.begriff, profil);
  if (name === 'produkte_suchen') return produkteSuchen(db, a.begriff, profil);
  if (name === 'werte_lesen') return werteLesen(db, a, { userId: 1 });
  if (name === 'web_suchen') {
    if (!webBereit()) return { fehler: 'Internetsuche ist nicht eingerichtet.' };
    const frage = String(a.frage ?? a.begriff ?? '').trim();
    if (!frage) return { fehler: 'Keine Frage übergeben.' };
    const treffer = await webSuchen(frage, async (ziel, optionen) => {
      try {
        const antwort = await fetch(ziel, optionen);
        console.error('[web_suchen]', ziel, antwort.status);
        return antwort;
      } catch (fehler) {
        console.error('[web_suchen]', ziel, String(fehler?.message ?? fehler), String(fehler?.cause?.message ?? fehler?.cause ?? ''));
        throw fehler;
      }
    });
    if (!treffer) return { fehler: 'Die Suche lieferte keine Treffer.', frage };
    return treffer;
  }
  if (name === 'vorrat_lesen') return vorratText(db, pfade);
  if (name === 'vorrat_aendern') {
    const log = vorratAusChat(db, a.aktionen, null, pfade);
    sammle('vorrat-log.json', log.vorrat);
    return { geaendert: log.vorrat };
  }
  if (name === 'einkauf_aendern') {
    const log = vorratAusChat(db, null, a.aktionen, pfade);
    sammle('einkauf-log.json', log.einkauf);
    return { geaendert: log.einkauf };
  }
  if (name === 'eintrag_vorschlagen') {
    if (process.env.KOSTBAR_DIREKT !== '1') return { fehler: 'Direkteintragen ist aus. Schlage den Eintrag als Karte vor.' };
    const karte = karteAusEintrag(a, { db, ctx: { userId: 1, date: datumJetzt() } });
    if (!karte) return { fehler: 'Vorschlag unvollständig: ziel und die passenden Werte sind Pflicht.' };
    sammle('karten.json', karte);
    return { ok: true, vorgemerkt: karte.ziel, aktion: karte.aktion };
  }
  if (name === 'notiz_schreiben') {
    const rohTag = String(a.datum ?? '').trim();
    const tag = rohTag || datumJetzt();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tag)) return { fehler: 'Datum als JJJJ-MM-TT erwartet.' };
    const modus = a.modus === 'anhaengen' || a.modus === 'loeschen' ? a.modus : 'ersetzen';
    try {
      ensureNotizen(db);
      const alt = String(getNotiz(db, tag).text ?? '');
      const neuerText = modus === 'loeschen' ? ''
        : modus === 'anhaengen' ? [alt.trim(), String(a.text ?? '').trim()].filter(Boolean).join('\n')
          : String(a.text ?? '').trim();
      const gespeichert = putNotiz(db, { date: tag, text: neuerText });
      sammle('notiz-log.json', { datum: tag, modus });
      return { ok: true, datum: tag, text: gespeichert.text };
    } catch (error) {
      return { fehler: String(error?.message ?? error) };
    }
  }
  if (name === 'gericht_vorschlagen') {
    const ids = new Set(db.prepare('SELECT id FROM recipes WHERE kcal IS NOT NULL').all().map((r) => Number(r.id)));
    const karte = karteAus(a, db, ids);
    if (!karte) return { fehler: 'Karte unvollständig: Nährwerte und bei eigenen Gerichten mindestens eine Zutat sind Pflicht.' };
    const ergaenzt = karteErgaenzen(db, karte);
    if (matchesAllergy(ergaenzt, profil?.allergies ?? [])) {
      return { fehler: 'Dieses Gericht enthält ein hinterlegtes Allergen und wird nicht vorgeschlagen.' };
    }
    sammle('karten.json', ergaenzt);
    return { ok: true, karte: karte.titel };
  }
  return { fehler: `Unbekanntes Werkzeug: ${name}` };
}

function sende(nachricht) {
  process.stdout.write(`${JSON.stringify(nachricht)}\n`);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (zeile) => {
  let msg;
  try { msg = JSON.parse(zeile); } catch { return; }
  if (msg.method === 'initialize') {
    sende({ jsonrpc: '2.0', id: msg.id, result: {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'kostbar', version: '1.0' },
    } });
    return;
  }
  if (msg.method === 'tools/list') {
    sende({ jsonrpc: '2.0', id: msg.id, result: { tools: MCP_TOOLS } });
    return;
  }
  if (msg.method === 'tools/call') {
    try {
      const ergebnis = await ausfuehren(msg.params?.name, msg.params?.arguments);
      sende({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(ergebnis).slice(0, 8000) }] } });
    } catch (fehler) {
      sende({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `Fehler: ${fehler?.message ?? fehler}` }], isError: true } });
    }
    return;
  }
  if (msg.id != null) sende({ jsonrpc: '2.0', id: msg.id, result: {} });
});
