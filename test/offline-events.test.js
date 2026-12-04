import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const start = source.indexOf("window.addEventListener('kostbar-synchronisiert'");
const listener = source.slice(start, source.indexOf('warteschlange.melden()', start));

test('Offline-Synchronisierung erhält den geöffneten Tab auch während des Starts', () => {
  for (const [view, search, expected] of [
    ['heute', '', 1],
    ['heute', '?view=heute', 1],
    ['recipes', '?view=recipes', 0],
    ['heute', '?view=products', 0],
  ]) {
    let synchronized;
    let renders = 0;
    vm.runInNewContext(listener, {
      URLSearchParams,
      aktuelleAnsicht: view,
      location: { search },
      angezeigtesDatum: '2026-11-29',
      window: { addEventListener: (type, handler) => { synchronized = handler; } },
      heute: async () => { renders += 1; },
    });
    synchronized();
    assert.equal(renders, expected, `${view} ${search}`);
  }
});

test('Nicht verfügbarer Offline-Speicher erhält das angemeldete Konto und die Online-App', async () => {
  const start = source.indexOf('async function kontoSchluesselSetzen()');
  const initialization = source.slice(start, source.indexOf('async function androidDatenUebernehmen', start));
  const context = vm.createContext({
    api: async () => ({ email: 'TEST@example.org', accountKey: '1', aeltestes: true }),
    warteschlange: { kontoSetzen: async () => { throw new Error('IndexedDB nicht verfügbar'); } },
    autostart() {},
    erinnerungen: { kontoSetzen: async () => {} },
    erinnerungLesen: () => false,
    androidDatenUebernehmen: async () => {},
    uiLaden: async () => {},
    stilKontoSetzen() {}, stilSetzen() {}, stilLesen() {},
    akzentSetzen() {}, akzentLesen() {},
    farbenAnwenden() {}, farbenLesen() {},
    schriftAnwenden() {}, schriftLesen() {},
    ls: { get: () => null },
    KONTO_SCHLUESSEL: null,
    ICH_AELTESTES: false,
  });
  await vm.runInContext(initialization + '\nkontoSchluesselSetzen();', context);
  assert.equal(context.KONTO_SCHLUESSEL, 'test@example.org');
  assert.equal(context.ICH_AELTESTES, true);
});
