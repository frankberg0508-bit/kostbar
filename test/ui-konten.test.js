import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const helpers = source.slice(source.indexOf('let KONTO_SCHLUESSEL ='), source.indexOf('async function androidDatenUebernehmen('));
const display = (await readFile(new URL('../public/kospa/darstellung.js', import.meta.url), 'utf8')).replace(/^export /gm, '');

function browser(storage, konto, server = {}, { offline = false, identityError = false } = {}) {
  const writes = [];
  const timers = new Map();
  const context = vm.createContext({
    document: { documentElement: { dataset: {} } },
    localStorage: {
      get length() { return storage.size; }, key: i => [...storage.keys()][i] ?? null,
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key),
    },
    setTimeout: fn => { const id = {}; timers.set(id, fn); return id; }, clearTimeout: id => timers.delete(id),
    api: async (path, options) => {
      if (path === '/konto/ich') {
        if (identityError) throw new Error('Kontoantwort nicht verfügbar');
        return konto;
      }
      assert.equal(path, '/einstellungen');
      if (options?.method === 'PUT') { writes.push(structuredClone(options.body.werte)); return {}; }
      if (offline) throw new Error('offline');
      return { werte: server };
    },
    warteschlange: { kontoSetzen: async () => {} }, autostart() {}, androidDatenUebernehmen: async () => {},
    erinnerungen: { kontoSetzen: async () => {} }, erinnerungLesen: () => ({}),
    akzentSetzen() {}, akzentLesen() {}, farbenAnwenden() {}, farbenLesen() {}, schriftAnwenden() {}, schriftLesen() {},
    console,
  });
  vm.runInContext(display + helpers + '\nglobalThis.ui = { init: kontoSchluesselSetzen, get: ls.get, set: ls.set, key: uiLokalSchluessel, setStyle: stilSetzen, readStyle: stilLesen };', context);
  return { ...context.ui, writes, flush: async () => { for (const fn of timers.values()) fn(); timers.clear(); await Promise.resolve(); } };
}

const passwortkonto = accountKey => ({ angemeldet: true, accountKey, slug: `konto-${accountKey}`, name: 'Gleicher Name', email: null, aeltestes: false });

test('Zwei Passwortkonten ohne E-Mail behalten getrennte lokale und gesendete Einstellungen', async () => {
  const storage = new Map();
  const first = browser(storage, passwortkonto('17'), { akzent: 'gruen' });
  await first.init();
  first.set('notiz', 'Nur Konto eins');
  await first.flush();
  assert.equal(first.writes.at(-1).notiz, 'Nur Konto eins');

  const second = browser(storage, passwortkonto('42'));
  await second.init();
  assert.notEqual(first.key(), second.key());
  assert.equal(second.get('akzent'), null);
  assert.equal(second.get('notiz'), null);
  assert.deepEqual(second.writes, []);
  second.set('akzent', 'blau');
  await second.flush();
  assert.deepEqual(second.writes.at(-1), { akzent: 'blau' });

  const again = browser(storage, passwortkonto('17'), {}, { offline: true });
  await again.init();
  assert.equal(again.get('akzent'), 'gruen');
  assert.equal(again.get('notiz'), 'Nur Konto eins');
});

test('Stilwahl ohne bestätigte Kontokennung ändert keine globalen oder fremden Speicherwerte', async () => {
  const storage = new Map([['kostbar.stil', 'c'], ['kostbar.stil:gast', 'f']]);
  const ui = browser(storage, { angemeldet: false });
  await ui.init();
  assert.equal(ui.readStyle(), 'a');
  ui.setStyle('e');
  ui.set('stil', 'e');
  await ui.flush();
  assert.equal(storage.get('kostbar.stil'), 'c');
  assert.equal(storage.get('kostbar.stil:gast'), 'f');
  assert.deepEqual(ui.writes, []);
});

test('Stilwahl mit bestätigtem Passwortkonto bleibt kontoeigen und funktioniert unverändert', async () => {
  const storage = new Map();
  const first = browser(storage, passwortkonto('17'));
  await first.init();
  first.setStyle('e');
  first.set('stil', 'e');
  await first.flush();
  assert.equal(first.readStyle(), 'e');
  assert.equal(first.writes.at(-1).stil, 'e');
  const second = browser(storage, passwortkonto('42'));
  await second.init();
  assert.equal(second.readStyle(), 'a');
  assert.equal(first.readStyle(), 'e');
});

test('Unzuordenbare Gast-Einstellungen bleiben erhalten und gelangen in kein Passwortkonto', async () => {
  const legacy = JSON.stringify({ akzent: 'fremd', notiz: 'Nicht zuordenbar' });
  const storage = new Map([['kostbar:ui:gast', legacy], ['kostbar:gast:home', 'fremde-kacheln'], ['kostbar.stil:gast', 'f']]);
  const existing = browser(storage, passwortkonto('17'), { akzent: 'eigen', home: 'eigene-kacheln' });
  await existing.init();
  assert.equal(existing.get('akzent'), 'eigen');
  assert.equal(existing.get('home'), 'eigene-kacheln');
  assert.equal(existing.get('notiz'), null);
  await existing.flush();
  assert.deepEqual(existing.writes, []);

  const fresh = browser(storage, passwortkonto('42'));
  await fresh.init();
  await fresh.flush();
  assert.equal(fresh.get('akzent'), null);
  assert.equal(fresh.get('home'), null);
  assert.deepEqual(fresh.writes, []);
  assert.equal(storage.get('kostbar:ui:gast'), legacy);
  assert.equal(storage.get('kostbar:gast:home'), 'fremde-kacheln');
  assert.equal(storage.get('kostbar.stil:gast'), 'f');
});

test('Bestehende E-Mail-Schlüssel und kontoeigene Altschlüssel bleiben nutzbar; Serverwerte haben Vorrang', async () => {
  const storage = new Map([
    ['kostbar:ui:mail@example.test', JSON.stringify({ akzent: 'lokal', notiz: 'Lokal erhalten' })],
    ['kostbar:mail@example.test:home', 'Alte Kontokacheln'],
  ]);
  const ui = browser(storage, { ...passwortkonto('17'), email: 'Mail@Example.Test' }, { akzent: 'server' });
  await ui.init();
  assert.equal(ui.get('akzent'), 'server');
  assert.equal(ui.get('notiz'), 'Lokal erhalten');
  assert.equal(ui.get('home'), 'Alte Kontokacheln');
  assert.equal(ui.key(), 'kostbar:ui:mail@example.test');
  await ui.flush();
  assert.deepEqual(ui.writes.at(-1), { akzent: 'server', notiz: 'Lokal erhalten', home: 'Alte Kontokacheln' });
});

test('Unbekannte Identität lädt und überschreibt auch im Fehlerfall keine gemeinsamen Gastwerte', async () => {
  for (const identityError of [false, true]) {
    const legacy = JSON.stringify({ akzent: 'fremd', notiz: 'Nicht zuordenbar' });
    const storage = new Map([['kostbar:ui:gast', legacy], ['kostbar:gast:home', 'fremde-kacheln'], ['home', 'alter-browserwert'], ['kostbar.stil', 'c']]);
    const ui = browser(storage, { angemeldet: false }, {}, { identityError });
    await ui.init();
    assert.equal(ui.get('akzent'), null);
    assert.equal(ui.get('home'), null);
    ui.set('notiz', 'Nicht einem Konto zugeordnet');
    assert.equal(storage.get('kostbar:ui:gast'), legacy);
    assert.equal(storage.get('kostbar:gast:home'), 'fremde-kacheln');
    assert.equal(storage.get('home'), 'alter-browserwert');
    assert.equal(storage.get('kostbar.stil'), 'c');
    await ui.flush();
    assert.deepEqual(ui.writes, []);
  }
});

test('Passwortkonto behält seine bestehenden Server-Einstellungen beim Wechsel auf den eindeutigen Schlüssel', async () => {
  const werte = { akzent: 'violett', stil: 'e', home: 'heute,gewicht', 'health-schritte': '1' };
  const storage = new Map([['kostbar:ui:gast', JSON.stringify({ akzent: 'anderes-konto' })]]);
  const ui = browser(storage, passwortkonto('17'), werte);
  await ui.init();
  for (const [key, value] of Object.entries(werte)) assert.equal(ui.get(key), value);
  assert.deepEqual(JSON.parse(storage.get(ui.key())), werte);
  await ui.flush();
  assert.deepEqual(ui.writes, []);
});

test('Direkteintragen liegt am Konto und wirkt nach dem Gerätewechsel', async () => {
  const erstes = new Map();
  const geraetEins = browser(erstes, passwortkonto('17'), {});
  await geraetEins.init();
  geraetEins.set('foto-direkt', '1');
  await geraetEins.flush();
  assert.equal(geraetEins.writes.at(-1)['foto-direkt'], '1');

  // Zweites Gerät: leerer Browser, nur der Serverstand des Kontos.
  const zweites = new Map();
  const geraetZwei = browser(zweites, passwortkonto('17'), { 'foto-direkt': '1' });
  await geraetZwei.init();
  assert.equal(geraetZwei.get('foto-direkt'), '1');

  // Anderes Konto sieht den Schalter nicht.
  const anderes = new Map();
  const geraetDrei = browser(anderes, passwortkonto('42'), {});
  await geraetDrei.init();
  assert.equal(geraetDrei.get('foto-direkt'), null);
});
