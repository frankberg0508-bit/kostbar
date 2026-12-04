// Direkteintragen: Der Schalter kommt aus dem Konto, die KI schreibt nur bei eindeutigem
// Treffer, und jede Änderung wird mit alt/neu quittiert. Kein Schreiben gegen Live-Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { pfadeFuer } from '../src/profil-datei.js';
import { chatDbsSchliessen } from '../src/chat-db.js';
import { settingsSchreiben } from '../src/settings.js';
import { addEntry, getEntry } from '../src/nutrition-diary.js';
import { putWeight, getWeight } from '../src/progress-store.js';
import { addReading, putGlucoseSettings } from '../src/tagebuch.js';
import { ensureNotizen, getNotiz, putNotiz } from '../src/notizen.js';
import { agentReply } from '../src/agent/index.js';
import { claudeAntwort } from '../src/agent/claude.js';
import { normalisiereEinheit, eintragAusfuehren, karteAusEintrag } from '../src/agent/eintrag.js';

const TAG = '2026-11-30';

function werkzeug(name, args) {
  return { content: '', tool_calls: [{ function: { name, arguments: JSON.stringify(args) } }] };
}

function providerMit(antworten) {
  let i = 0;
  const gesehen = [];
  const fetchImpl = async (_url, opt) => {
    gesehen.push(JSON.parse(opt.body));
    const message = antworten[Math.min(i, antworten.length - 1)];
    i += 1;
    return { ok: true, json: async () => ({ message }) };
  };
  return { fetchImpl, gesehen };
}

function umgebung() {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-direkt-'));
  const db = openDb(':memory:');
  const ctx = { pfade: pfadeFuer(root), today: TAG, userId: 1, date: TAG };
  return {
    root, db, ctx,
    aufraeumen() { chatDbsSchliessen(); db.close(); rmSync(root, { recursive: true, force: true }); },
  };
}

async function lauf(um, { antworten, direkt, body = {} }) {
  const { fetchImpl } = providerMit(antworten);
  return agentReply(um.db, {
    date: TAG, messages: [{ role: 'user', content: 'Bitte eintragen' }], ...(direkt === undefined ? {} : { direkt }), ...body,
  }, {
    provider: { url: 'http://fake', model: 'test' }, ctx: um.ctx, fetchImpl,
    claude: { verfuegbar: () => false },
  });
}

const mahlzeitEintrag = (um, titel, kcal = 300) => addEntry(um.db, {
  user_id: 1, date: TAG, time: '12:00', role: 'mittag', source_type: 'manual', title: titel,
  amount: 1, unit: 'portion', nutrition: { kcal, carbs: 40, protein: 10, fat: 8 },
}, um.ctx);

test('Schalter aus: Die KI schreibt nichts, auch wenn sie das Werkzeug aufruft', async () => {
  const um = umgebung();
  try {
    const r = await lauf(um, {
      direkt: false,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'neu', rolle: 'mittag', titel: 'Reis', menge: 1, einheit: 'Portion', kcal: 300,
      }), { content: 'Als Karte vorgeschlagen.' }],
    });
    assert.equal(um.db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 0);
    assert.deepEqual(r.karten, []);
    assert.equal(r.aenderungen.length, 0);
  } finally { um.aufraeumen(); }
});

test('Kontoschalter ohne direkt-Feld: settings.ui foto-direkt entscheidet', async () => {
  const an = umgebung();
  const aus = umgebung();
  try {
    settingsSchreiben(an.db, 'ui', { 'foto-direkt': '1' });
    settingsSchreiben(aus.db, 'ui', { 'foto-direkt': '0' });
    const karte = {
      ziel: 'mahlzeit', aktion: 'neu', rolle: 'mittag', titel: 'Reis', menge: 1, einheit: 'Portion', kcal: 300,
    };
    const antworten = [werkzeug('eintrag_vorschlagen', karte), { content: 'Erledigt.' }];
    const rAn = await lauf(an, { antworten });
    assert.equal(an.db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 1);
    assert.match(rAn.aenderungen[0].quittung, /Mittagessen eingetragen/);
    const rAus = await lauf(aus, { antworten: [werkzeug('eintrag_vorschlagen', karte), { content: 'Erledigt.' }] });
    assert.equal(aus.db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 0);
    assert.doesNotMatch(rAus.antwort, /eingetragen:/);
  } finally { an.aufraeumen(); aus.aufraeumen(); }
});

test('Änderung mit genau einem Treffer: Der vorhandene Eintrag wird ersetzt und quittiert', async () => {
  const um = umgebung();
  try {
    const alt = mahlzeitEintrag(um, 'Reis', 300);
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis mit Gemüse',
        menge: 1, einheit: 'Portion', kcal: 350, carbs: 45, protein: 12, fat: 9,
      }), { content: 'Angepasst.' }],
    });
    const zeilen = um.db.prepare('SELECT * FROM nutrition_entries').all();
    assert.equal(zeilen.length, 1);
    assert.equal(zeilen[0].id, alt.id);
    assert.equal(zeilen[0].title, 'Reis mit Gemüse');
    assert.match(r.aenderungen[0].quittung, /Mittagessen geändert: „Reis“.*→ „Reis mit Gemüse“/s);
    assert.equal(r.aenderungen[0].ok, true);
  } finally { um.aufraeumen(); }
});

test('Kein Treffer bei aendern: nichts geschrieben, kein Ersatz angelegt, Karte bleibt', async () => {
  const um = umgebung();
  try {
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis', menge: 1, einheit: 'Portion', kcal: 300,
      }), { content: 'Nichts geändert.' }],
    });
    assert.equal(um.db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 0);
    assert.match(r.antwort, /kein Ersatz angelegt/);
    assert.equal(r.karten.length, 1);
  } finally { um.aufraeumen(); }
});

test('Mehrere Kandidaten: nichts geschrieben, Karte bleibt antippbar', async () => {
  const um = umgebung();
  try {
    mahlzeitEintrag(um, 'Reis', 300);
    mahlzeitEintrag(um, 'Nudeln', 400);
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis mit Gemüse', menge: 1, einheit: 'Portion', kcal: 350,
      }), { content: 'Mehrdeutig.' }],
    });
    const titel = um.db.prepare('SELECT title FROM nutrition_entries ORDER BY id').all().map((z) => z.title);
    assert.deepEqual(titel, ['Reis', 'Nudeln']);
    assert.match(r.antwort, /2 passende Einträge/);
    assert.equal(r.karten.length, 1);
  } finally { um.aufraeumen(); }
});

test('Löschen mit genau einem Treffer: Eintrag weg, Quittung nennt Titel und kcal', async () => {
  const um = umgebung();
  try {
    mahlzeitEintrag(um, 'Reis', 300);
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'loeschen', rolle: 'mittag',
      }), { content: 'Gelöscht.' }],
    });
    assert.equal(um.db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 0);
    assert.match(r.aenderungen[0].quittung, /Mittagessen gelöscht: „Reis“ \(1 Portion, 300 kcal\)/);
    assert.equal(r.aenderungen[0].status, 'geloescht');
    assert.deepEqual(r.karten, []);
  } finally { um.aufraeumen(); }
});

test('Löschen bei mehreren Kandidaten: nichts gelöscht, Karte bleibt', async () => {
  const um = umgebung();
  try {
    mahlzeitEintrag(um, 'Reis', 300);
    mahlzeitEintrag(um, 'Nudeln', 400);
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'loeschen', rolle: 'mittag',
      }), { content: 'Mehrdeutig.' }],
    });
    assert.equal(um.db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 2);
    assert.match(r.antwort, /2 passende Einträge/);
    assert.match(r.antwort, /Nichts geändert/);
    assert.equal(r.aenderungen[0].status, 'mehrdeutig');
    assert.equal(r.karten.length, 1);
    assert.equal(r.karten[0].aktion, 'loeschen');
  } finally { um.aufraeumen(); }
});

test('Löschkarte trägt den eindeutigen Eintrag als expected_entry', () => {
  const um = umgebung();
  try {
    const alt = mahlzeitEintrag(um, 'Reis', 300);
    const karte = karteAusEintrag({ ziel: 'mahlzeit', aktion: 'loeschen', rolle: 'mittag' }, { db: um.db, ctx: um.ctx });
    assert.equal(karte.aktion, 'loeschen');
    assert.equal(karte.datum, TAG);
    assert.deepEqual(karte.expected_entry, { id: alt.id, date: TAG, role: 'mittag' });
  } finally { um.aufraeumen(); }
});

test('Löschen mit abweichendem expected_entry lässt den Eintrag stehen', () => {
  const um = umgebung();
  try {
    const alt = mahlzeitEintrag(um, 'Reis', 300);
    const r = eintragAusfuehren(um.db, um.ctx, {
      ziel: 'mahlzeit', aktion: 'loeschen', rolle: 'mittag', datum: TAG,
      expected_entry: { id: alt.id + 1, date: TAG, role: 'mittag' },
    });
    assert.equal(um.db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 1);
    assert.equal(r.status, 'geaendert');
    assert.match(r.quittung, /Nichts gelöscht/);
  } finally { um.aufraeumen(); }
});

test('Gewicht und Blutzucker löschen: eindeutig, Quittung nennt den Wert', async () => {
  const um = umgebung();
  try {
    putGlucoseSettings(um.db, { post_meal_max: 180, fasting_min: 80, fasting_max: 130, unit: 'mmol/l' }, um.ctx);
    putWeight(um.db, { date: TAG, weight_kg: 80.5 }, um.ctx);
    addReading(um.db, { value: 7.0, unit: 'mmol/l', occasion: 'nach_mittag', measured_at: `${TAG}T12:00` }, um.ctx);
    const rGewicht = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', { ziel: 'gewicht', aktion: 'loeschen' }),
        { content: 'Gewicht gelöscht.' }],
    });
    assert.match(rGewicht.aenderungen[0].quittung, /Gewicht gelöscht: 80,5 kg/);
    assert.equal(getWeight(um.db, { from: TAG, end: TAG }, um.ctx).entries.length, 0);
    const rZucker = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', { ziel: 'blutzucker', aktion: 'loeschen' }),
        { content: 'Blutzucker gelöscht.' }],
    });
    assert.match(rZucker.aenderungen[0].quittung, /Blutzucker gelöscht: 7 mmol\/l/);
    assert.equal(um.db.prepare('SELECT COUNT(*) AS n FROM glucose_readings').get().n, 0);
  } finally { um.aufraeumen(); }
});

test('Gewicht mit aktion neu überschreibt keinen Tageswert und verweist auf aendern', async () => {
  const um = umgebung();
  try {
    putWeight(um.db, { date: TAG, weight_kg: 80.5 }, um.ctx);
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', { ziel: 'gewicht', aktion: 'neu', gewicht_kg: 79.8 }),
        { content: 'Nicht überschrieben.' }],
    });
    assert.equal(getWeight(um.db, { from: TAG, end: TAG }, um.ctx).entries[0].weight_kg, 80.5);
    assert.match(r.antwort, /80,5 kg/);
    assert.match(r.antwort, /aktion "aendern"/);
  } finally { um.aufraeumen(); }
});

test('Notiz mit aktion neu überschreibt keinen bestehenden Text und verweist auf aendern', async () => {
  const um = umgebung();
  try {
    ensureNotizen(um.db);
    putNotiz(um.db, { date: TAG, text: 'Alter Text' });
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', { ziel: 'notiz', aktion: 'neu', text: 'Neuer Text' }),
        { content: 'Nicht überschrieben.' }],
    });
    assert.equal(getNotiz(um.db, TAG).text, 'Alter Text');
    assert.match(r.antwort, /aktion "aendern"/);
  } finally { um.aufraeumen(); }
});

test('Mahlzeit-Einheiten werden auf die Datenbankwerte normalisiert', async () => {
  const um = umgebung();
  try {
    assert.equal(normalisiereEinheit('Portion'), 'portion');
    assert.equal(normalisiereEinheit('Stück'), 'stk');
    assert.equal(normalisiereEinheit('Stueck'), 'stk');
    assert.equal(normalisiereEinheit('g'), 'g');
    assert.equal(normalisiereEinheit('ml'), 'ml');
    await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'neu', rolle: 'snack', titel: 'Apfel', menge: 2, einheit: 'Stück', kcal: 100,
      }), { content: 'Eingetragen.' }],
    });
    assert.equal(um.db.prepare('SELECT unit FROM nutrition_entries').get().unit, 'stk');
  } finally { um.aufraeumen(); }
});

test('Blutzucker-Quittung zeigt die gewählte Einheit, nicht mg/dl mit falschem Etikett', async () => {
  const um = umgebung();
  try {
    putGlucoseSettings(um.db, { post_meal_max: 180, fasting_min: 80, fasting_max: 130, unit: 'mmol/l' }, um.ctx);
    addReading(um.db, { value: 7.0, unit: 'mmol/l', occasion: 'nach_mittag', measured_at: `${TAG}T12:00` }, um.ctx);
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'blutzucker', aktion: 'aendern', wert: 6.4, einheit_blutzucker: 'mmol/l',
      }), { content: 'Angepasst.' }],
    });
    assert.match(r.aenderungen[0].quittung, /7 mmol\/l → 6,4 mmol\/l/);
    assert.doesNotMatch(r.antwort, /mg\/dl/);
    assert.equal(um.db.prepare('SELECT mg_dl FROM glucose_readings').get().mg_dl, 115);
    // Ohne genannten Anlass bleibt der gespeicherte Anlass unangetastet.
    assert.equal(um.db.prepare('SELECT occasion FROM glucose_readings').get().occasion, 'nach_mittag');
    assert.doesNotMatch(r.antwort, /Anlass:/);
    assert.doesNotMatch(r.antwort, /sonst/);
  } finally { um.aufraeumen(); }
});

test('MCP bekommt den im Chat gewählten Tag, nicht UTC-heute', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-mcp-'));
  const dbPfad = join(root, 'daten.db');
  try {
    let optionen = null;
    const queryFn = ({ options }) => {
      optionen = options;
      return (async function* () {
        yield { type: 'result', subtype: 'success', session_id: 's1' };
      })();
    };
    await claudeAntwort({
      frage: 'Kurz', fallbackFrage: 'Voll',
      ctx: { pfade: { ordner: root }, date: '2026-10-02', today: '2026-11-30' },
      modell: 'test', direkt: true, queryFn,
    });
    const env = optionen.mcpServers.kostbar.env;
    assert.equal(env.KOSTBAR_DATUM, '2026-10-02');
    assert.equal(env.KOSTBAR_DIREKT, '1');

    const kind = spawn(process.execPath, ['src/agent/mcp.js'], {
      cwd: join(import.meta.dirname, '..'),
      env: { ...process.env, KOSTBAR_ORDNER: root, KOSTBAR_DB: dbPfad, KOSTBAR_DATUM: '2026-10-02', KOSTBAR_WERKZEUGE: 'notiz_schreiben' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const zeilen = [];
    kind.stdout.setEncoding('utf8');
    let puffer = '';
    const antwort = await new Promise((fertig, scheitern) => {
      const frist = setTimeout(() => scheitern(new Error('MCP antwortet nicht')), 15000);
      kind.stdout.on('data', (stueck) => {
        puffer += stueck;
        let i;
        while ((i = puffer.indexOf('\n')) >= 0) {
          const zeile = puffer.slice(0, i); puffer = puffer.slice(i + 1);
          if (!zeile.trim()) continue;
          const nachricht = JSON.parse(zeile);
          zeilen.push(nachricht);
          if (nachricht.id === 2) { clearTimeout(frist); fertig(nachricht); }
        }
      });
      kind.on('exit', () => { clearTimeout(frist); scheitern(new Error('MCP endete vorzeitig')); });
      kind.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })}\n`);
      kind.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call',
        params: { name: 'notiz_schreiben', arguments: { modus: 'ersetzen', text: 'Gewählter Tag' } } })}\n`);
    });
    assert.equal(antwort.result.content[0].text.includes('2026-10-02'), true);
    kind.kill();
    const db2 = openDb(dbPfad);
    try {
      assert.equal(db2.prepare('SELECT text FROM day_notes WHERE date=?').get('2026-10-02')?.text, 'Gewählter Tag');
      assert.equal(db2.prepare("SELECT COUNT(*) AS n FROM day_notes WHERE date <> '2026-10-02'").get().n, 0);
    } finally { db2.close(); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Claude-Pfad bekommt den im Chat gewählten Tag und den Schalter', async () => {
  const um = umgebung();
  try {
    let gesehen = null;
    const r = await agentReply(um.db, {
      date: '2026-10-02', direkt: true, messages: [{ role: 'user', content: 'Bitte eintragen' }],
    }, {
      provider: { url: 'http://fake', model: 'test' },
      ctx: { ...um.ctx, today: '2026-11-30' },
      claude: {
        verfuegbar: () => true,
        antwort: async (optionen) => { gesehen = optionen; return { text: 'Erledigt.', sessionId: null }; },
      },
    });
    assert.equal(gesehen.ctx.date, '2026-10-02');
    assert.equal(gesehen.direkt, true);
    assert.match(r.antwort, /Erledigt/);
  } finally { um.aufraeumen(); }
});

test('Direkt injizierte Karte: Gewicht neu wird am gemeinsamen Kern abgelehnt', () => {
  const um = umgebung();
  try {
    putWeight(um.db, { date: TAG, weight_kg: 80.5 }, um.ctx);
    const e = eintragAusfuehren(um.db, um.ctx, { ziel: 'gewicht', aktion: 'neu', datum: TAG, gewicht_kg: 79.8 });
    assert.equal(e.ok, false);
    assert.equal(e.status, 'neu_ueberschreibt');
    assert.equal(getWeight(um.db, { from: TAG, end: TAG }, um.ctx).entries[0].weight_kg, 80.5);
  } finally { um.aufraeumen(); }
});

test('Blutzucker-Änderung mit genanntem Anlass quittiert alt und neu', async () => {
  const um = umgebung();
  try {
    putGlucoseSettings(um.db, { post_meal_max: 180, fasting_min: 80, fasting_max: 130, unit: 'mmol/l' }, um.ctx);
    addReading(um.db, { value: 7.0, unit: 'mmol/l', occasion: 'nach_mittag', measured_at: `${TAG}T12:00` }, um.ctx);
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'blutzucker', aktion: 'aendern', wert: 6.4, einheit_blutzucker: 'mmol/l', anlass: 'nuechtern',
      }), { content: 'Angepasst.' }],
    });
    assert.equal(um.db.prepare('SELECT occasion FROM glucose_readings').get().occasion, 'nuechtern');
    assert.match(r.aenderungen[0].quittung, /Anlass: nach dem Mittagessen → nüchtern/);
  } finally { um.aufraeumen(); }
});

test('Zutaten und Zubereitung werden beim Direkteintragen gespeichert', async () => {
  const um = umgebung();
  try {
    const r = await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'neu', rolle: 'mittag', titel: 'Reis mit Gemüse',
        menge: 1, einheit: 'Portion', kcal: 350, carbs: 45, protein: 12, fat: 9,
        zutaten: [{ name: 'Reis', menge: 80, einheit: 'g' }, { name: 'Paprika', menge: 100, einheit: 'g' }],
        preparation: 'gekocht',
      }), { content: 'Eingetragen.' }],
    });
    const zeile = um.db.prepare('SELECT * FROM nutrition_entries').get();
    assert.equal(r.aenderungen[0].ok, true);
    assert.equal(zeile.preparation, 'gekocht');
    assert.deepEqual(getEntry(um.db, zeile.id).ingredients, [
      { name: 'Reis', amount: 80, unit: 'g' },
      { name: 'Paprika', amount: 100, unit: 'g' },
    ]);
  } finally { um.aufraeumen(); }
});

test('Änderung ohne Zutatenliste löscht die vorhandenen Zutaten nicht', async () => {
  const um = umgebung();
  try {
    const alt = addEntry(um.db, {
      user_id: 1, date: TAG, time: '12:00', role: 'mittag', source_type: 'manual', title: 'Reis',
      amount: 1, unit: 'portion', nutrition: { kcal: 300, carbs: 40, protein: 10, fat: 8 },
      ingredients: [{ name: 'Reis', amount: 80, unit: 'g' }], preparation: 'roh',
    }, um.ctx);
    await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis mit Gemüse',
        menge: 1, einheit: 'Portion', kcal: 350,
      }), { content: 'Geändert.' }],
    });
    const neu = getEntry(um.db, alt.id);
    assert.equal(neu.title, 'Reis mit Gemüse');
    assert.equal(neu.preparation, 'roh');
    assert.deepEqual(neu.ingredients, [{ name: 'Reis', amount: 80, unit: 'g' }]);
  } finally { um.aufraeumen(); }
});

test('Leere Zutatenliste bei einer Änderung löscht die vorhandenen Zutaten nicht', async () => {
  const um = umgebung();
  try {
    const alt = addEntry(um.db, {
      user_id: 1, date: TAG, time: '12:00', role: 'mittag', source_type: 'manual', title: 'Reis',
      amount: 1, unit: 'portion', nutrition: { kcal: 300, carbs: 40, protein: 10, fat: 8 },
      ingredients: [{ name: 'Reis', amount: 80, unit: 'g' }], preparation: 'roh',
    }, um.ctx);
    await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis mit Gemüse',
        menge: 1, einheit: 'Portion', kcal: 350, zutaten: [],
      }), { content: 'Geändert.' }],
    });
    assert.deepEqual(getEntry(um.db, alt.id).ingredients, [{ name: 'Reis', amount: 80, unit: 'g' }]);
  } finally { um.aufraeumen(); }
});

test('Zubereitung wird nur bei Angabe geändert', async () => {
  const um = umgebung();
  try {
    const alt = addEntry(um.db, {
      user_id: 1, date: TAG, time: '12:00', role: 'mittag', source_type: 'manual', title: 'Reis',
      amount: 1, unit: 'portion', nutrition: { kcal: 300, carbs: 40, protein: 10, fat: 8 },
      ingredients: [{ name: 'Reis', amount: 80, unit: 'g' }], preparation: 'roh',
    }, um.ctx);
    await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis',
        menge: 1, einheit: 'Portion', kcal: 350, preparation: 'verzehrfertig',
      }), { content: 'Geändert.' }],
    });
    const neu = getEntry(um.db, alt.id);
    assert.equal(neu.preparation, 'verzehrfertig');
    assert.deepEqual(neu.ingredients, [{ name: 'Reis', amount: 80, unit: 'g' }]);
  } finally { um.aufraeumen(); }
});

test('Zubereitungsschritte werden beim Direkteintragen gespeichert', async () => {
  const um = umgebung();
  try {
    await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'neu', rolle: 'mittag', titel: 'Reis mit Gemüse',
        menge: 1, einheit: 'Portion', kcal: 350, carbs: 45, protein: 12, fat: 9,
        zutaten: [{ name: 'Reis', menge: 80, einheit: 'g' }, { name: 'Paprika', menge: 100, einheit: 'g' }],
        zubereitung: ['Reis garen.', 'Paprika anbraten und mischen.'],
        preparation: 'gekocht',
      }), { content: 'Eingetragen.' }],
    });
    const zeile = um.db.prepare('SELECT * FROM nutrition_entries').get();
    const gespeichert = getEntry(um.db, zeile.id);
    assert.deepEqual(gespeichert.steps, ['Reis garen.', 'Paprika anbraten und mischen.']);
    assert.deepEqual(gespeichert.snapshot.steps, ['Reis garen.', 'Paprika anbraten und mischen.']);
  } finally { um.aufraeumen(); }
});

test('Änderung ohne Zubereitungsschritte löscht die vorhandenen Schritte nicht', async () => {
  const um = umgebung();
  try {
    const alt = addEntry(um.db, {
      user_id: 1, date: TAG, time: '12:00', role: 'mittag', source_type: 'manual', title: 'Reis',
      amount: 1, unit: 'portion', nutrition: { kcal: 300, carbs: 40, protein: 10, fat: 8 },
      ingredients: [{ name: 'Reis', amount: 80, unit: 'g' }],
      steps: ['Reis garen.', 'Paprika anbraten.'],
    }, um.ctx);
    await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis mit Gemüse',
        menge: 1, einheit: 'Portion', kcal: 350,
      }), { content: 'Geändert.' }],
    });
    const neu = getEntry(um.db, alt.id);
    assert.equal(neu.title, 'Reis mit Gemüse');
    assert.deepEqual(neu.steps, ['Reis garen.', 'Paprika anbraten.']);
  } finally { um.aufraeumen(); }
});

test('Zutaten und Zubereitung bleiben getrennt', async () => {
  const um = umgebung();
  try {
    const alt = addEntry(um.db, {
      user_id: 1, date: TAG, time: '12:00', role: 'mittag', source_type: 'manual', title: 'Reis',
      amount: 1, unit: 'portion', nutrition: { kcal: 300, carbs: 40, protein: 10, fat: 8 },
      ingredients: [{ name: 'Reis', amount: 80, unit: 'g' }],
      steps: ['Reis garen.'], preparation: 'gekocht',
    }, um.ctx);
    await lauf(um, {
      direkt: true,
      antworten: [werkzeug('eintrag_vorschlagen', {
        ziel: 'mahlzeit', aktion: 'aendern', rolle: 'mittag', titel: 'Reis mit Gemüse',
        menge: 1, einheit: 'Portion', kcal: 350,
        zutaten: [{ name: 'Reis', menge: 80, einheit: 'g' }, { name: 'Paprika', menge: 100, einheit: 'g' }],
        zubereitung: ['Reis garen.', 'Paprika anbraten und mischen.'],
      }), { content: 'Geändert.' }],
    });
    const neu = getEntry(um.db, alt.id);
    assert.deepEqual(neu.ingredients, [
      { name: 'Reis', amount: 80, unit: 'g' },
      { name: 'Paprika', amount: 100, unit: 'g' },
    ]);
    assert.deepEqual(neu.steps, ['Reis garen.', 'Paprika anbraten und mischen.']);
    assert.equal(neu.preparation, 'gekocht');
  } finally { um.aufraeumen(); }
});
