import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const native = await readFile(new URL('../android/app/src/main/java/de/kostbar/app/HealthConnectPlugin.kt', import.meta.url), 'utf8');
const start = app.indexOf('const healthEinstellungAn =');
const end = app.indexOf("\nconst nativeMedia =", start);
const helper = app.slice(start, end);

function syncContext({ healthWeight, healthGranted = true, entries = [], writeResult = { written: true }, enabled = true } = {}) {
  const calls = [];
  const settings = new Map();
  const state = { health: { granted: healthGranted, weight_kg: healthWeight }, entries: structuredClone(entries),
    writeResult, enabled, pending: [], storageBroken: false, reads: 0, writeOptions: [] };
  const now = Date.parse('2026-11-30T12:00:00Z');
  const health = {
    readWeight: async () => {
      state.reads++;
      await state.beforeRead?.(state.reads);
      return { ...state.health };
    },
    writeWeight: async (date, kg, options) => {
      calls.push({ date, kg, kind: 'write' });
      state.writeOptions.push(options);
      if (state.writeResult.written) state.health = { granted: true, weight_kg: kg,
        measured_at: options.measured_at, origin: 'de.kostbar.app', client_record_version: options.version };
      return state.writeResult;
    },
    permissions: async () => ({ weight: true }),
  };
  const context = vm.createContext({
    nativeHealth: async () => health,
    ls: {
      get: key => {
        if (state.storageBroken) throw new Error('storage unavailable');
        return key === 'health-gewicht' ? (state.enabled ? '1' : '0') : settings.get(key) ?? null;
      },
      set: (key, value) => {
        if (state.storageBroken) throw new Error('storage unavailable');
        settings.set(key, value);
      },
    },
    localStorage: {
      getItem: key => {
        if (state.storageBroken) throw new Error('storage unavailable');
        return settings.get(key) ?? null;
      },
      setItem: (key, value) => {
        if (state.storageBroken) throw new Error('storage unavailable');
        settings.set(key, value);
      },
      removeItem: key => { settings.delete(key); },
    },
    ERINNERUNGS_KONTO: '1',
    istAbgemeldet: () => false,
    warteschlange: { offene: async () => state.pending },
    todayIso: () => '2026-11-30',
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    api: async (path, options) => {
      calls.push({ path, options });
      if (!options?.method || options.method === 'GET') return { entries: structuredClone(state.entries) };
      if (state.postError) throw state.postError;
      const { expected_entry, ...entry } = options.body;
      state.entries = [entry];
      return { entries: structuredClone(state.entries) };
    },
  });
  vm.runInContext(helper + '\nglobalThis.sync = healthGewichtSynchronisieren;\nglobalThis.toHealth = healthGewichtZuHealth;\nglobalThis.extras = healthZusatzwerteLesen;', context);
  return { context, calls, state, settings };
}

test('Health-Connect-Gewicht wird übernommen, wenn Kostbar heute keinen Eintrag hat', async () => {
  const ui = syncContext({ healthWeight: 82.3 });
  const result = await ui.context.sync();
  assert.equal(result.ok, true);
  const write = ui.calls.find(call => call.path === '/progress/weight' && call.options?.method === 'POST');
  assert.equal(write.options.body.date, '2026-11-30');
  assert.equal(write.options.body.weight_kg, 82.3);
});

test('Heutiges Kostbar-Gewicht wird nach Health Connect geschrieben', async () => {
  const ui = syncContext({ healthWeight: null, entries: [{ date: '2026-11-30', weight_kg: 81.9 }] });
  await ui.context.sync();
  const write = ui.calls.find(call => call.kind === 'write');
  assert.deepEqual(write, { date: '2026-11-30', kg: 81.9, kind: 'write' });
});

test('Gewicht schreibt nur bei aktivem Schalter und heutigem Datum zurück', async () => {
  const on = syncContext({ healthWeight: 81.9 });
  assert.equal(await on.context.toHealth('2026-11-30', 81.9), true);
  assert.equal(await on.context.toHealth('2026-11-29', 81.8), false);
  const off = syncContext({ healthWeight: 81.9, enabled: false });
  assert.equal(await off.context.toHealth('2026-11-30', 81.9), false);
});

test('Health-Connect-UI verwendet vier Schiebeschalter statt Freigeben- und Lesen-Knöpfen', () => {
  const a = app.lastIndexOf("} else if (bereich === 'health') {");
  const z = app.indexOf("} else if (bereich === 'ki') {", a);
  const block = app.slice(a, z);
  assert.equal((block.match(/schalterZeile\(/g) ?? []).length, 1);
  for (const text of ['Schritte', 'Aktivitätskalorien', 'Gewicht lesen und schreiben', 'Workouts']) assert.ok(block.includes(text));
  for (const old of ["'Freigeben'", "'Lesen'", "'Gewicht schreiben'", "readWeight(todayIso())"]) assert.ok(!block.includes(old));
});

test('Gewichtsfreigabe wird nativ gemeinsam für Lesen und Schreiben angefragt', () => {
  assert.match(native, /"weight" -> setOf\([\s\S]*getReadPermission\(WeightRecord::class\)[\s\S]*getWritePermission\(WeightRecord::class\)/);
  assert.match(native, /val requested = permissionsFor\(type\)/);
  assert.match(native, /granted\.containsAll\(requested\)/);
  assert.match(native, /\.put\("weight", granted\.containsAll\(permissionsFor\("weight"\)\)\)/);
});

const weightEntry = (kg, extra = {}) => ({ date: '2026-11-30', weight_kg: kg, ...extra });
const weightWrites = (ui) => ui.calls.filter(call => call.kind === 'write' || call.options?.method === 'POST');

test('Erster uneindeutiger Gewichtskonflikt bewahrt beide Werte', async () => {
  const ui = syncContext({ healthWeight: 81, entries: [weightEntry(82)] });
  const result = await ui.context.sync();
  assert.equal(result.ok, false);
  assert.match(result.text, /Kostbar 82 kg, Health Connect 81 kg/);
  assert.equal(weightWrites(ui).length, 0);
  assert.equal(ui.state.entries[0].weight_kg, 82);
  assert.equal(ui.state.health.weight_kg, 81);
  assert.equal((await ui.context.sync()).ok, false);
});

test('Neuere Health-Messung nach bekanntem Abgleich aktualisiert Kostbar und erhält Zusatzfelder', async () => {
  const ui = syncContext({ healthWeight: 82, entries: [weightEntry(82, { body_fat_pct: 20, note: 'Kommentar' })] });
  await ui.context.sync();
  ui.state.health = { granted: true, weight_kg: 81, measured_at: '2026-11-30T11:00:00Z', origin: 'waage' };
  await ui.context.sync();
  assert.equal(ui.state.entries[0].weight_kg, 81);
  assert.equal(ui.state.entries[0].body_fat_pct, 20);
  assert.equal(ui.state.entries[0].note, 'Kommentar');
  assert.equal(ui.calls.filter(call => call.kind === 'write').length, 0);
  await ui.context.sync();
  assert.equal(weightWrites(ui).length, 1);
});

test('Nur in Kostbar geändertes Gewicht wird einmal nach Health Connect übertragen', async () => {
  const ui = syncContext({ healthWeight: 82, entries: [weightEntry(82)] });
  await ui.context.sync();
  ui.state.entries[0].weight_kg = 83;
  await ui.context.sync();
  await ui.context.sync();
  assert.equal(ui.state.health.weight_kg, 83);
  assert.equal(weightWrites(ui).length, 1);
});

test('Gleichzeitige Änderungen werden nicht gegenseitig überschrieben', async () => {
  const ui = syncContext({ healthWeight: 82, entries: [weightEntry(82)] });
  await ui.context.sync();
  ui.state.entries[0].weight_kg = 83;
  ui.state.health.weight_kg = 81;
  assert.equal((await ui.context.sync()).ok, false);
  assert.equal(weightWrites(ui).length, 0);
});

test('Bewusstes Speichern in der Gewicht-Kachel löst einen bestehenden Konflikt', async () => {
  const ui = syncContext({ healthWeight: 81, entries: [weightEntry(83)] });
  assert.equal(await ui.context.toHealth('2026-11-30', 83), true);
  assert.equal(ui.state.health.weight_kg, 83);
  await ui.context.sync();
  assert.equal(weightWrites(ui).length, 1);
});

test('Spätere Health-Messung überholt eine fehlgeschlagene manuelle Schreibabsicht', async () => {
  const ui = syncContext({ healthWeight: 81, entries: [weightEntry(83)], writeResult: { written: false } });
  await assert.rejects(ui.context.toHealth('2026-11-30', 83), /nicht.*geschrieben/);
  ui.state.writeResult = { written: true };
  ui.state.health = { granted: true, weight_kg: 80, measured_at: '2026-11-30T13:00:00Z' };
  assert.equal((await ui.context.sync()).ok, false);
  assert.equal(ui.state.health.weight_kg, 80);
});

test('Fehlgeschlagenes Schreiben wird mit derselben nativen Version wiederholt', async () => {
  const ui = syncContext({ healthWeight: 81, entries: [weightEntry(83)], writeResult: { written: false } });
  await assert.rejects(ui.context.toHealth('2026-11-30', 83));
  ui.state.writeResult = { written: true };
  await ui.context.sync();
  assert.equal(ui.state.writeOptions[0].version, ui.state.writeOptions[1].version);
  assert.equal(ui.state.health.weight_kg, 83);
});

test('Fehlender Speicher und beschädigter alter Sync-Merker verursachen keine Vorrang-Schreibzugriffe', async () => {
  for (const brokenStorage of [false, true]) {
    const ui = syncContext({ healthWeight: 81, entries: [weightEntry(82)] });
    ui.settings.set('kostbar:health:1:gewicht-sync', JSON.stringify({ konto: '1', date: '2026-11-30', app: '82', health: 81, revision: 'invalid' }));
    ui.state.storageBroken = brokenStorage;
    assert.equal((await ui.context.sync()).ok, false);
    assert.equal(weightWrites(ui).length, 0);
  }
});

test('Kontowechsel während eines nativen Abrufs verhindert den Schreibzugriff', async () => {
  const ui = syncContext({ healthWeight: 81 });
  ui.state.beforeRead = () => { ui.context.ERINNERUNGS_KONTO = '2'; };
  assert.equal((await ui.context.sync()).ok, false);
  assert.equal(weightWrites(ui).length, 0);
});

test('Parallel gestartete Abgleiche teilen denselben laufenden Auftrag', async () => {
  const ui = syncContext({ healthWeight: 81 });
  const first = ui.context.sync();
  assert.equal(ui.context.sync(), first);
  await first;
  assert.equal(weightWrites(ui).length, 1);
});

test('Wartende Offline-Gewichte werden vor dem Health-Abgleich bestätigt', async () => {
  const ui = syncContext({ healthWeight: 81, entries: [weightEntry(83)] });
  ui.state.pending = [{ pfad: '/api/progress/weight', rumpf: weightEntry(83) }];
  assert.equal(await ui.context.toHealth('2026-11-30', 83), false);
  assert.equal(weightWrites(ui).length, 0);
  ui.state.pending = [];
  await ui.context.sync();
  assert.equal(ui.state.health.weight_kg, 83);
});

test('Löschen eines App-Eintrags wird durch einen unveränderten Health-Wert nicht rückgängig gemacht', async () => {
  const ui = syncContext({ healthWeight: 82, entries: [weightEntry(82)] });
  await ui.context.sync();
  ui.state.entries = [];
  await ui.context.sync();
  await ui.context.sync();
  assert.equal(ui.state.entries.length, 0);
  assert.equal(weightWrites(ui).length, 0);
  ui.state.health.weight_kg = 81;
  await ui.context.sync();
  assert.equal(ui.state.entries[0].weight_kg, 81);
});

test('Aktivitätskalorien und Workouts zeigen gelesene Werte im vorhandenen Status', async () => {
  const ui = syncContext();
  const health = { readActiveCalories: async () => ({ granted: true, kcal: 321.4 }),
    readWorkouts: async () => ({ granted: true, workouts: [{ sport: 'Laufen', duration_min: 24 }] }) };
  assert.match((await ui.context.extras(health, 'aktivitaet')).text, /321 kcal/);
  assert.match((await ui.context.extras(health, 'workouts')).text, /Laufen · 24 Min/);
  await assert.rejects(ui.context.extras({ readActiveCalories: async () => ({ granted: false }) }, 'aktivitaet'), /nicht freigegeben/);
});

test('Aktivitätswidget respektiert den ausgeschalteten Schritt-Schalter auch nach laufendem Abruf', async () => {
  const source = await readFile(new URL('../public/widgets/aktivitaet/index.js', import.meta.url), 'utf8');
  const start = source.indexOf('async function schritteLesen(');
  const end = source.indexOf('\n// Aktivität:', start);
  let reads = 0;
  let enabled = false;
  const context = vm.createContext({ __kostbarAndroid: { health: { readSteps: async () => {
    reads++;
    enabled = false;
    return { granted: true, steps: 123 };
  } } } });
  vm.runInContext(source.slice(start, end) + '\nglobalThis.read = schritteLesen;', context);
  const ctx = { date: '2026-11-30', healthAn: () => enabled, api: async () => [ { date: '2026-11-30', steps: 55 } ] };
  assert.equal(await context.read(ctx), 55);
  assert.equal(reads, 0);
  enabled = true;
  assert.equal(await context.read(ctx), 55);
  assert.equal(reads, 1);
});

test('Geänderte Schritte rufen die Heute-Funktion auf und verlassen vergangene Tage nicht', async () => {
  const start = app.indexOf('async function healthSchritteSynchronisieren(');
  const end = app.indexOf('\nofflineStatusAnzeigen();', start);
  let steps = 100;
  const rendered = [];
  const context = vm.createContext({ window: { __kostbarAndroid: { health: { readSteps: async () => ({ granted: true, steps }) } } },
    healthEinstellungAn: () => true, ERINNERUNGS_KONTO: '1', istAbgemeldet: () => false,
    schritteLauf: null, schritteHeute: null, SCHRITTE_TAGE: 1,
    todayIso: () => '2026-11-30', aktuelleAnsicht: 'heute', angezeigtesDatum: '2026-11-30',
    document: { querySelector: () => null }, api: async () => ({}), heute: async opt => { rendered.push(opt.date); } });
  vm.runInContext(app.slice(start, end) + '\nglobalThis.sync = healthSchritteSynchronisieren;', context);
  await context.sync({ tage: 1, neuLaden: true });
  steps = 120;
  await context.sync({ tage: 1, neuLaden: true });
  assert.deepEqual(rendered, ['2026-11-30']);
  context.angezeigtesDatum = '2026-11-29';
  steps = 130;
  await context.sync({ tage: 1, neuLaden: true });
  assert.deepEqual(rendered, ['2026-11-30']);
});


test('Schritte ausschalten oder Konto wechseln während des Imports stoppt weitere Schreibzugriffe', async () => {
  const start = app.indexOf('async function healthSchritteSynchronisieren(');
  const end = app.indexOf('\nofflineStatusAnzeigen();', start);
  for (const change of ['off', 'account']) {
    let enabled = true;
    let reads = 0;
    let writes = 0;
    const context = vm.createContext({ window: { __kostbarAndroid: { health: { readSteps: async () => {
      reads++;
      if (change === 'off') enabled = false;
      else context.ERINNERUNGS_KONTO = '2';
      return { granted: true, steps: 123 };
    } } } },
      healthEinstellungAn: () => enabled, ERINNERUNGS_KONTO: '1', istAbgemeldet: () => false,
      schritteLauf: null, schritteHeute: null, SCHRITTE_TAGE: 7, todayIso: () => '2026-11-30',
      aktuelleAnsicht: 'heute', angezeigtesDatum: '2026-11-30', document: { querySelector: () => null },
      api: async () => { writes++; return {}; }, heute: async () => {} });
    vm.runInContext(app.slice(start, end) + '\nglobalThis.sync = healthSchritteSynchronisieren;', context);
    await context.sync({ tage: 7, neuLaden: true });
    assert.equal(reads, 1);
    assert.equal(writes, 0);
  }
});

test('Identischer Gewichtsstand erzeugt keine wiederholten lokalen Metadaten-Schreibzugriffe', async () => {
  const ui = syncContext({ healthWeight: 82, entries: [weightEntry(82)] });
  let writes = 0;
  const set = ui.context.localStorage.setItem;
  ui.context.localStorage.setItem = (...args) => { writes++; set(...args); };
  await ui.context.sync();
  assert.equal(writes, 1);
  await ui.context.sync();
  assert.equal(writes, 1);
});


test('Gewichtsabgleich liest beide Serverstände ausdrücklich ohne Cache', async () => {
  const ui = syncContext({ healthWeight: 81 });
  await ui.context.sync();
  const reads = ui.calls.filter(call => call.path?.startsWith('/progress/weight?'));
  assert.equal(reads.length, 2);
  assert.ok(reads.every(call => call.options?.cache === 'no-store'));
});


test('Health-Anfragen bleiben serverseitig an das gestartete Konto gebunden', async () => {
  const ui = syncContext({ healthWeight: 81 });
  await ui.context.sync();
  assert.ok(ui.calls.filter(call => call.path?.startsWith('/progress/weight')).every(call => call.options?.headers?.['X-Kostbar-Expected-Account'] === '1'));
  assert.match(app, /'content-type': 'application\/json', \.\.\.opt\.headers/);
});

test('Sync-Metadaten anderer Konten werden nicht als bekannte Baseline verwendet', async () => {
  const ui = syncContext({ healthWeight: 82, entries: [weightEntry(82)] });
  await ui.context.sync();
  ui.context.ERINNERUNGS_KONTO = '2';
  ui.state.health.weight_kg = 81;
  assert.equal((await ui.context.sync()).ok, false);
  assert.equal(weightWrites(ui).length, 0);
  assert.ok(ui.settings.has('kostbar:health:1:gewicht-sync'));
  assert.equal(ui.settings.has('kostbar:health:2:gewicht-sync'), false);
});


test('Health-Import bindet den vollständigen zuvor gelesenen App-Eintrag atomar', async () => {
  const entry = weightEntry(82, { id: 7, created_at: '2026-11-30 07:00:00', note: 'Kommentar', body_fat_pct: 20 });
  const ui = syncContext({ healthWeight: 82, entries: [entry] });
  await ui.context.sync();
  ui.state.health.weight_kg = 81;
  await ui.context.sync();
  const post = ui.calls.find(call => call.options?.method === 'POST');
  assert.deepEqual(JSON.parse(JSON.stringify(post.options.body.expected_entry)), entry);
  const missing = syncContext({ healthWeight: 81 });
  await missing.context.sync();
  assert.equal(missing.calls.find(call => call.options?.method === 'POST').options.body.expected_entry, null);
});

test('Serverkonflikt beim Health-Import erhält Werte und bestätigte Baseline', async () => {
  const ui = syncContext({ healthWeight: 82, entries: [weightEntry(82)] });
  await ui.context.sync();
  const baseline = ui.settings.get('kostbar:health:1:gewicht-sync');
  ui.state.health.weight_kg = 81;
  ui.state.postError = Object.assign(new Error('Gewicht wurde inzwischen geändert'), { status: 409 });
  await assert.rejects(ui.context.sync(), /inzwischen geändert/);
  assert.equal(ui.state.entries[0].weight_kg, 82);
  assert.equal(ui.state.health.weight_kg, 81);
  assert.equal(ui.settings.get('kostbar:health:1:gewicht-sync'), baseline);
});

test('Aktivitätswidget zeigt die Kalenderwoche Montag bis Sonntag', async () => {
  const source = await readFile(new URL('../public/widgets/aktivitaet/index.js', import.meta.url), 'utf8');
  const start = source.indexOf('// Verlauf der Kalenderwoche');
  const ende = source.indexOf('karte.setVerlauf', start);
  assert.ok(start > 0 && ende > start, 'Wochenblock vorhanden');
  const block = source.slice(start, ende);
  assert.match(block, /const montag = wochenStart\(ctx\.date\)/);
  assert.match(block, /const sonntag = wochenSonntag\(ctx\.date\)/);
  assert.match(block, /\/schritte\?von=\$\{encodeURIComponent\(montag\)\}&bis=\$\{encodeURIComponent\(sonntag\)\}/);
  assert.match(block, /wochenTage\(ctx\.date\)\.map/);
  assert.match(block, /nachTag\.has\(tag\)/);
});

test('Sparkline behält fehlende Tage als eigene Slots', async () => {
  const source = await readFile(new URL('../public/components/widgetkarte/index.js', import.meta.url), 'utf8');
  const start = source.indexOf('export function spark(');
  const block = source.slice(start, source.indexOf('/**', start));
  assert.match(block, /const anzahl = roh\.length/);
  assert.match(block, /if \(wert == null \|\| !Number\.isFinite\(wert\)\) return/);
});
