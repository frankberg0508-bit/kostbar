// MCP-Server für den Kostbar-Agenten: Claude Code sieht nur diese Werkzeuge,
// alles andere (Bash, Dateien, Netz) wird auf der Client-Seite gesperrt.
// Start: node src/agent/mcp.js  (Env: KOSTBAR_DB, KOSTBAR_KATALOG, KOSTBAR_ORDNER)
import readline from 'node:readline';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../db.js';
import { getProfile } from '../person.js';
import { rezepteSuchen, produkteSuchen, webSuchen, webBereit } from '../chat-suche.js';
import { vorratAusChat } from '../vorrat.js';
import { karteAus, karteErgaenzen } from './karten.js';
import { TOOLS } from './tools.js';

const MCP_TOOLS = TOOLS.map((t) => ({
  name: t.function.name,
  description: t.function.description,
  inputSchema: t.function.parameters,
}));

const ordner = process.env.KOSTBAR_ORDNER || process.cwd();
const pfade = {
  ordner,
  vorrat: join(ordner, 'agent', 'vorratskammer.md'),
  einkauf: join(ordner, 'agent', 'einkaufsliste.md'),
  agent: join(ordner, 'agent'),
  gedaechtnis: join(ordner, 'agent', 'gedaechtnis.md'),
};
const agentOrdner = pfade.agent;
try { mkdirSync(agentOrdner, { recursive: true }); } catch { /* Rechte */ }
// Die Profil-JSON gehört dem Agenten und liegt direkt in seinem Ordner.
const db = openDb(process.env.KOSTBAR_DB || join(ordner, 'daten.db'),
  process.env.KOSTBAR_KATALOG ? { katalog: process.env.KOSTBAR_KATALOG } : {});
const profil = getProfile(db, 1);

function sammle(datei, wert) {
  const pfad = join(agentOrdner, datei);
  let liste = [];
  try { liste = JSON.parse(readFileSync(pfad, 'utf8')); } catch { liste = []; }
  if (!Array.isArray(liste)) liste = [];
  liste.push(wert);
  try { writeFileSync(pfad, JSON.stringify(liste)); } catch { /* Rechte */ }
}

async function ausfuehren(name, args) {
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'rezepte_suchen') return rezepteSuchen(db, a.begriff, profil);
  if (name === 'produkte_suchen') return produkteSuchen(db, a.begriff);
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
  if (name === 'vorrat_aendern') {
    const log = vorratAusChat(a.aktionen, null, pfade);
    sammle('vorrat-log.json', log.vorrat);
    return { geaendert: log.vorrat };
  }
  if (name === 'einkauf_aendern') {
    const log = vorratAusChat(null, a.aktionen, pfade);
    sammle('einkauf-log.json', log.einkauf);
    return { geaendert: log.einkauf };
  }
  if (name === 'gericht_vorschlagen') {
    const ids = new Set(db.prepare('SELECT id FROM recipes WHERE kcal IS NOT NULL').all().map((r) => Number(r.id)));
    const karte = karteAus(a, db, ids);
    if (!karte) return { fehler: 'Karte unvollständig: Nährwerte und bei eigenen Gerichten mindestens eine Zutat sind Pflicht.' };
    sammle('karten.json', karteErgaenzen(db, karte));
    return { ok: true, karte: karte.titel };
  }
  if (name === 'merken') {
    sammle('merken.json', { text: a.text, art: a.art ?? 'notiz' });
    return { ok: true };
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
