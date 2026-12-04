import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const settings = app.slice(app.indexOf('let KONTO_SCHLUESSEL ='), app.indexOf('async function androidDatenUebernehmen('));
const healthSetting = app.slice(app.indexOf('const healthEinstellungAn ='), app.indexOf('const healthGewichtKg ='));
const start = app.indexOf('(async () => {', app.indexOf('const ersteAnsicht ='));
const startup = app.slice(start).replace('(async () => {', 'globalThis.boot = (async () => {');

function starten({ enabled = true, native = true, account = '17' } = {}) {
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  const state = { loggedOut: false, steps: 100 };
  const storage = new Map();
  const reads = [], writes = [], intervals = [], listeners = new Map();
  const context = vm.createContext({
    window: native ? { __kostbarAndroid: { health: { readSteps: async date => { reads.push(date); return { granted: true, steps: state.steps }; } } } } : {},
    document: { hidden: false, querySelector: () => null,
      addEventListener: (type, fn) => listeners.set(type, [...listeners.get(type) ?? [], fn]) },
    localStorage: {
      get length() { return storage.size; }, key: i => [...storage.keys()][i] ?? null,
      getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key),
    },
    api: async (path, options) => {
      if (path === '/konto/ich') { await ready; return { angemeldet: Boolean(account), accountKey: account, email: null }; }
      if (path === '/einstellungen') return { werte: { 'health-schritte': enabled ? '1' : '0' } };
      assert.equal(path, '/schritte');
      writes.push(structuredClone(options));
      return { ok: true };
    },
    warteschlange: { kontoSetzen: async () => {} }, autostart() {}, androidDatenUebernehmen: async () => {},
    erinnerungen: { kontoSetzen: async () => {}, abstellen: async () => {} }, erinnerungLesen: () => ({}),
    stilKontoSetzen() {}, stilSetzen() {}, stilLesen: () => 'a',
    akzentSetzen() {}, akzentLesen() {}, farbenAnwenden() {}, farbenLesen() {}, schriftAnwenden() {}, schriftLesen() {},
    istAbgemeldet: () => state.loggedOut, location: { replace() {} },
    healthGewichtSynchronisieren: async () => {}, zustandAusUrl() {}, zeigeAnsicht() {},
    history: { replaceState() {}, pushState() {} }, urlFuerAnsicht: () => '/',
    ersteAnsicht: 'heute', ANSICHTEN: { heute: async () => {} },
    startParams: new URLSearchParams(), startRezept: null, startFormular: null,
    aktuelleAnsicht: 'heute', angezeigtesDatum: '2026-11-30', heute: async () => {},
    todayIso: () => '2026-11-30', offlineStatusAnzeigen() {}, serviceWorkerStarten: async () => {},
    main: { querySelector: () => null }, fehler: error => { throw error; },
    setInterval: (fn, ms) => intervals.push({ fn, ms }), setTimeout() {}, clearTimeout() {}, console,
  });
  vm.runInContext(settings + healthSetting + startup, context);
  return { context, state, reads, writes, intervals, listeners, release,
    finish: async () => { await context.boot; await vm.runInContext('schritteLauf', context); } };
}

test('Sieben-Tage-Startimport wartet auf Konto und Einstellungen und schreibt jeden Tag ins richtige Konto', async () => {
  const app = starten();
  await Promise.resolve();
  assert.deepEqual(app.reads, []);
  assert.deepEqual(app.writes, []);
  app.release();
  await app.finish();
  const dates = ['2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26', '2026-11-25', '2026-11-24'];
  assert.deepEqual(app.reads, dates);
  assert.deepEqual(app.writes.map(write => write.body.date), dates);
  assert.ok(app.writes.every(write => write.headers['X-Kostbar-Expected-Account'] === '17'));

  app.state.steps = 120;
  await app.intervals.find(timer => timer.ms === 5 * 60 * 1000).fn();
  await vm.runInContext('schritteLauf', app.context);
  assert.deepEqual(app.reads.slice(7), ['2026-11-30']);
  for (const listener of app.listeners.get('visibilitychange')) listener();
  await vm.runInContext('schritteLauf', app.context);
  assert.deepEqual(app.reads.slice(-2), ['2026-11-30', '2026-11-29']);
});

test('Der geladene Schritte-Schalter verhindert Startimport und Schritte-Timer', async () => {
  const app = starten({ enabled: false });
  app.release();
  await app.finish();
  assert.deepEqual(app.reads, []);
  assert.deepEqual(app.writes, []);
  assert.equal(app.intervals.some(timer => timer.ms === 5 * 60 * 1000), false);
});

test('Ohne natives Health Connect bleibt der App-Start ohne Schritteimport', async () => {
  const app = starten({ native: false });
  app.release();
  await app.finish();
  assert.deepEqual(app.reads, []);
  assert.deepEqual(app.writes, []);
});

test('Ein Logout während der Kontoantwort verhindert den späteren Startimport', async () => {
  const app = starten();
  app.state.loggedOut = true;
  app.release();
  await app.finish();
  assert.deepEqual(app.reads, []);
  assert.deepEqual(app.writes, []);
  assert.equal(app.intervals.some(timer => timer.ms === 5 * 60 * 1000), false);
});
