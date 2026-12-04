import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { chatBilderVorbereiten } from '../public/chat-bilder.js';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const elements = source.slice(source.indexOf('const ALLERGIEN ='), source.indexOf('function profilBearbeiten('));
const editor = source.slice(source.indexOf('function profilBearbeiten('), source.indexOf('// ---------- Widget-Fenster:'));
const hub = source.slice(source.indexOf('async function profil() {'), source.indexOf('\n\nfunction kontoLoeschen'));
const settings = source.slice(source.indexOf('async function einstellungenBereich('), source.indexOf('// ---------- Blutzucker-Tagebuch'));

class Element {
  constructor(tag, attributes = {}, ...children) {
    this.tagName = tag;
    this.attributes = attributes;
    Object.assign(this, attributes);
    this.handlers = new Map();
    this.children = [];
    this.dataset = {};
    this.scrollTop = 0;
    this.classList = { add: (...names) => { this.attributes.class = `${this.attributes.class ?? ''} ${names.join(' ')}`; } };
    this.append(...children);
  }
  append(...children) { this.children.push(...children.filter(value => value !== null && value !== undefined)); }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children = []; if (this.tagName === 'select') this._value = undefined; this.append(...children); }
  get value() { return this._value ?? (this.tagName === 'select' ? (this.children.find(child => child.selected) ?? this.children[0])?.value ?? '' : ''); }
  set value(value) { this._value = value; }
  get textContent() { return this.children.map(child => child instanceof Element ? child.textContent : String(child)).join(''); }
  set textContent(text) { this.children = [text]; }
  addEventListener(name, work) { this.handlers.set(name, [...(this.handlers.get(name) ?? []), work]); }
  async dispatch(name) {
    await this[`on${name}`]?.({ target: this });
    await Promise.all((this.handlers.get(name) ?? []).map(work => work({ target: this })));
  }
  close() { return this.dispatch('close'); }
  querySelectorAll(selector) {
    return this.children.filter(child => child instanceof Element).flatMap(child => [
      ...(selector.startsWith('.') ? (child.attributes.class ?? '').split(' ').includes(selector.slice(1)) : child.tagName === selector) ? [child] : [],
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

function setup({ admin = true, profile = true, share = true, personaFailure = false, profileFailure = false, limitFailure = false, favorites = [], konten = [{ id: 2, name: 'Testperson', slug: 'testperson', ki_limit: 120 }], android = false } = {}) {
  const dialogs = [];
  const calls = [];
  const shared = [];
  const uiStore = new Map();
  let direct = false;
  let personaData = { aktiv: 'locker', profile: { locker: { label: 'Locker', ansprache: 'du', beschreibung: 'Locker antworten', beispiel: 'Hallo' } } };
  let profileData = {
    profile: profile ? { name: 'Testperson', age: 34, sex: 'm', height_cm: 168, goal: 'halten', allergies: [], dislikes: [], favorites: structuredClone(favorites), activity_in_budget: true, weight_tracking: true } : null,
    targets: { kcal: 2150 }, weight: { weight_kg: 72.4 }, goals: { activity_in_budget: true, weight_tracking: true },
  };
  const context = vm.createContext({
    el: (...args) => new Element(...args), Promise,
    api: async (path, options) => {
      calls.push({ path, options });
      if (path === '/sprache/stimmen') {
        const edge = [
          { id: 'de-DE-KatjaNeural', name: 'Katja', geschlecht: 'weiblich', land: 'Deutschland' },
          { id: 'de-DE-ConradNeural', name: 'Conrad', geschlecht: 'männlich', land: 'Deutschland' },
          { id: 'de-AT-IngridNeural', name: 'Ingrid', geschlecht: 'weiblich', land: 'Österreich' },
        ];
        return {
          standardAnbieter: 'edge',
          standard: 'de-DE-KatjaNeural',
          stimmen: edge,
          anbieter: {
            edge: { stimmen: edge, standard: 'de-DE-KatjaNeural' },
            voicestudio: { stimmen: [{ id: 'd4e2184c', name: 'Adrian' }, { id: 'd9f7cc51', name: 'Iris' }], standard: 'd4e2184c' },
          },
        };
      }
      if (path === '/profile') {
        if (options && profileFailure) throw new Error('Speichern fehlgeschlagen.');
        if (options) profileData = { ...profileData, profile: structuredClone(options.body), goals: structuredClone(options.body) };
        return structuredClone(profileData);
      }
      if (path === '/einladungen') return { einladungen: [{ token: 'token-benutzt', status: 'benutzt', konto_name: 'Testperson', benutzt_am: '2026-11-29T12:00:00Z' }], konten: structuredClone(konten) };
      const limitRoute = path.match(/^\/einladungen\/konten\/([0-9]+)\/ki-limit$/);
      if (limitRoute) {
        if (limitFailure) throw new Error('Limit konnte nicht gespeichert werden.');
        const konto = konten.find(k => k.id === Number(limitRoute[1]));
        konto.ki_limit = options.body.limit;
        return { konto_id: konto.id, limit: konto.ki_limit };
      }
      if (path === '/konto/ich') return { slug: admin ? 'admin' : 'testperson', verwalter: Boolean(admin), email: 'test@example.org' };
      if (path === '/off/settings') return { enabled: false };
      if (path === '/persona') {
        if (options && personaFailure) throw new Error('Tonfall konnte nicht gespeichert werden.');
        if (options) personaData = { ...personaData, aktiv: options.body.aktiv, profile: { ...personaData.profile, ...options.body.profile } };
        return structuredClone(personaData);
      }
      throw new Error(`Unbekannter Testpfad ${path}`);
    },
    dialogOeffnen: (body, label) => { const dialog = new Element('dialog', { label }, body); dialogs.push(dialog); return dialog; },
    profilDaten: null, personaDaten: null, APP_VERSION: 'test', ANDROID_DOWNLOAD: '/kostbar.apk', ANDROID_VERSION: 'test',
    AUSWAHL: { goal: [['halten', 'Gewicht halten']], sex: [['m', 'Mann']] },
    listenName: (list, key, fallback) => list.find(([value]) => value === key)?.[1] ?? fallback,
    formatNumber: value => Number(value).toLocaleString('de-DE'), dezDe: value => String(value).replace('.', ','),
    personaLaden: async () => structuredClone(personaData),
    sprachApp: () => (android ? { start() {} } : null),
    ls: {
      get: (key) => (uiStore.has(key) ? String(uiStore.get(key)) : null),
      set: (key, value) => { uiStore.set(key, String(value)); },
    },
    nativeOllama: async () => android ? { hasKey: async () => ({ hasKey: true }), promptKey: async () => {}, clearKey: async () => {} } : null,
    farbenLesen: () => 'dunkel', farbenName: () => 'Grün', schriftLesen: () => 100,
    STILE: [['a', 'Gruppen']], stilLesen: () => 'a', AKZENTE: [['green', 'Grün']], akzentLesen: () => 'green',
    einheitenLesen: () => 'metrisch', budgetLesen: () => true, budgetSetzen() {},
    fotoDirektLesen: () => direct, fotoDirektSetzen: value => { direct = value; }, fotosLesen: () => true, fotosSetzen() {},
    navigator: { ...(share ? { share: async value => { shared.push(value); } } : {}), clipboard: { writeText: async value => { shared.push(value); } } },
    location: { href: 'https://kostbar.example/' },
    zeigeGespeichert() {}, fehlerText: error => error.message, fehler: error => { throw error; },
    kontoLoeschen() {}, oeffneAssistent: async () => {},
  });
  vm.runInContext(elements + editor + hub + settings, context);
  return { context, dialogs, calls, shared, profile: () => profileData, direct: () => direct, uiStore };
}

test('Profilzentrale zeigt echte Profilwerte, vier Einstellungswege und die integrierten Menüaktionen', async () => {
  const ui = setup();
  const dialog = await ui.context.profil();
  assert.deepEqual(dialog.querySelectorAll('.profil-kachel').map(tile => tile.querySelector('strong').textContent),
    ['Darstellung', 'Sprache & Einheiten', 'KI', 'Essen']);
  assert.ok(!dialog.textContent.includes('Agent'));
  assert.ok(!ui.calls.some(call => call.path === '/agent'));
  assert.match(dialog.textContent, /Testpersontest@example\.orgGewicht halten2\.150kcal72,4kg168cm/);
  assert.equal(dialog.querySelector('.p-fuss').textContent, '34 Jahre · Mann');
  assert.match(dialog.querySelector('.profil-kachel').textContent, /Gruppen · Dunkel · Grün · 100 %/);
  for (const label of ['Benachrichtigungen', 'Berechtigungen', 'Einladungen', 'Informationen', 'Konto löschen']) assert.ok(dialog.textContent.includes(label));
  const tiles = dialog.querySelectorAll('.profil-kachel');
  await tiles[1].dispatch('click');
  assert.equal(ui.dialogs.at(-1).label, 'Sprache & Einheiten');
  await ui.dialogs.at(-1).close();
  assert.ok(!dialog.textContent.includes('Hilfe & Lizenzen'));
  assert.ok(!dialog.textContent.includes('Kostbar teilen'));
  await dialog.querySelectorAll('button').find(button => button.textContent.includes('Informationen')).dispatch('click');
  const info = ui.dialogs.at(-1);
  for (const text of ['Hilfe', 'MIT-Lizenz', 'Open Food Facts', 'Wikibooks']) assert.ok(info.textContent.includes(text));
  assert.ok(!info.textContent.includes('Kontakt'));
  assert.ok(!info.textContent.includes('Kostbar teilen'));
  assert.ok(!info.querySelectorAll('a').some(link => link.href?.startsWith('mailto:')));
  assert.deepEqual(info.querySelectorAll('a').map(link => link.attributes['data-recht']).filter(Boolean), ['datenschutz', 'agb']);
  assert.ok(info.querySelectorAll('a').some(link => link.href === '/kostbar.apk'));
});

test('Ohne Profil bleiben App-Einstellungen erreichbar und Einladungen bleiben auf Admin beschränkt', async () => {
  const ui = setup({ admin: false, profile: false, share: false });
  const dialog = await ui.context.profil();
  assert.match(dialog.textContent, /Profil einrichten/);
  assert.equal(dialog.querySelectorAll('.profil-kachel').length, 4);
  assert.ok(!dialog.textContent.includes('Einladungen'));
  const info = ui.context.profilInformation();
  assert.ok(!info.textContent.includes('Kostbar teilen'));
});

test('Profil bietet keine Tagesbudget-Einstellungen an', async () => {
  const ui = setup();
  const dialog = await ui.context.profil();
  for (const label of ['Tagesbudget', 'Aktivität ins Kalorienziel einrechnen', 'Gewicht verfolgen', 'Erweiterte Nährwerte', 'Lebensmittelampel']) {
    assert.ok(!dialog.textContent.includes(label));
  }
});

test('Tonfallfehler werden im KI-Unterdialog angezeigt und die Auswahl wird zurückgesetzt', async () => {
  const ui = setup({ personaFailure: true });
  const dialog = await ui.context.einstellungenBereich('ki', () => {});
  const tone = dialog.querySelector('select');
  tone.value = 'sachlich';
  await tone.dispatch('change');
  assert.equal(tone.value, 'locker');
  assert.equal(tone.disabled, false);
  assert.match(dialog.querySelector('.profil-ki-status').textContent, /Tonfall konnte nicht gespeichert/);
});

test('KI bündelt Tonfall und Direkteintragen auch im Browser mit bestehender Speicherung', async () => {
  const ui = setup();
  const hubDialog = await ui.context.profil();
  const data = hubDialog.querySelectorAll('.p-gruppe')[0];
  assert.ok(data.textContent.includes('Fotos aufbewahren'));
  assert.ok(!data.textContent.includes('Mit Open Food Facts teilen'));
  assert.ok(!data.textContent.includes('Tonfall'));
  assert.ok(!data.textContent.includes('Direkteintragen'));
  await hubDialog.querySelectorAll('.profil-kachel')[2].dispatch('click');
  const dialog = ui.dialogs.at(-1);
  assert.equal(dialog.label, 'KI');
  assert.match(dialog.textContent, /Persona & Tonfall.*Direkteintragen/s);
  assert.ok(!dialog.textContent.includes('KI-Zugang'));
  const tone = dialog.querySelector('select');
  assert.equal(tone.value, 'locker');
  tone.value = 'sachlich';
  await tone.dispatch('change');
  assert.equal(ui.calls.at(-1).path, '/persona');
  assert.equal(ui.calls.at(-1).options.body.aktiv, 'sachlich');
  const direct = dialog.querySelector('input');
  assert.equal(direct.checked, false);
  direct.checked = true;
  await direct.dispatch('change');
  assert.equal(ui.direct(), true);
  const reopened = await ui.context.einstellungenBereich('ki', () => {});
  assert.equal(reopened.querySelector('input').checked, true);
  assert.equal(reopened.querySelector('select').value, 'sachlich');
});

test('KI zeigt unter Android zusätzlich die Stimmenauswahl', async () => {
  const ui = setup({ android: true });
  const dialog = await ui.context.einstellungenBereich('ki', () => {});
  assert.ok(!dialog.textContent.includes('KI-Zugang'));
  assert.ok(!dialog.textContent.includes('Schlüssel'));
  assert.doesNotMatch(source, /nativeOllama|kiEigenerSchluessel|kontingentEigener/);
  assert.ok(!dialog.textContent.includes('Tonfall anpassen'));
  assert.equal(dialog.querySelectorAll('select').length, 2);
  assert.deepEqual(dialog.querySelectorAll('select').map(feld => feld.attributes['aria-label']),
    ['Persona und Tonfall', 'Vorlesestimme']);
  assert.equal(ui.context.ls.get('sprache.anbieter'), 'voicestudio');
  assert.ok(!dialog.textContent.includes('Microsoft Edge'));
  assert.ok(!dialog.textContent.includes('Anbieter'));
  const stimme = dialog.querySelectorAll('select').find(feld => feld.attributes['aria-label'] === 'Vorlesestimme');
  assert.ok(stimme);
  assert.equal(stimme.value, '');
  assert.match(dialog.textContent, /Standard \(Adrian\)/);
  assert.match(dialog.textContent, /Iris/);
  assert.ok(!dialog.textContent.includes('Ingrid'));
  assert.ok(dialog.textContent.includes('Direkteintragen'));
});

test('Stimmenauswahl erscheint nur in der App und zeigt den gespeicherten Wert', async () => {
  const browser = setup();
  const ohne = await browser.context.einstellungenBereich('ki', () => {});
  assert.equal(ohne.querySelectorAll('select').length, 1);
  assert.ok(!ohne.textContent.includes('Stimme'));
  assert.ok(!browser.calls.some(call => call.path === '/sprache/stimmen'));

  const app = setup({ android: true });
  app.context.ls.set('sprache.stimme', 'de-AT-IngridNeural');
  const mit = await app.context.einstellungenBereich('ki', () => {});
  const auswahl = mit.querySelectorAll('select').find(feld => feld.attributes['aria-label'] === 'Vorlesestimme');
  assert.ok(auswahl);
  assert.equal(app.context.ls.get('sprache.anbieter'), 'voicestudio');
  assert.equal(app.context.ls.get('sprache.stimme'), 'd4e2184c');
  assert.equal(auswahl.value, 'd4e2184c');
  assert.ok(!auswahl.textContent.includes('Conrad'));
  assert.ok(!auswahl.textContent.includes('Ingrid'));
  auswahl.value = 'd9f7cc51';
  await auswahl.dispatch('change');
  assert.equal(app.context.ls.get('sprache.stimme'), 'd9f7cc51');
  assert.match(mit.textContent, /Standard \(Adrian\)/);
  const wieder = await app.context.einstellungenBereich('ki', () => {});
  assert.ok(!wieder.querySelectorAll('select').some(feld => feld.attributes['aria-label'] === 'Vorlese-Anbieter'));
  assert.equal(wieder.querySelectorAll('select').find(feld => feld.attributes['aria-label'] === 'Vorlesestimme').value, 'd9f7cc51');
  assert.equal(app.context.ls.get('sprache.anbieter'), 'voicestudio');
});

test('Sprachausgabe schickt die gespeicherte Stimme mit und fällt bei Ablehnung zurück', () => {
  // Der manuelle Vorlesen-Knopf ist entfernt; nur die automatische Ausgabe im Gespräch bleibt.
  assert.equal((source.match(/ausgabe\.spielen\(/g) ?? []).length, 1);
  assert.equal((source.match(/anbieter: 'voicestudio'/g) ?? []).length, 1);
  assert.match(source, /anbieter: 'voicestudio',\s*stimme: istEdgeStimme\(gespeicherteStimme\)/);
  assert.match(source, /ls\.set\('sprache\.anbieter', 'voicestudio'\)/);
  assert.match(source, /onStimmeAbgelehnt: \(stimme, anbieter\) => \{\s*if \(anbieter === 'voicestudio' && ls\.get\('sprache\.stimme'\) === stimme\) \{\s*ls\.set\('sprache\.stimme', ''\)/);
  assert.ok(!source.includes("anbieter: ls.get('sprache.anbieter') || 'edge'"));
  assert.ok(!source.includes('vorleseKnopf'));
  assert.ok(!source.includes('ki-chat-spur'));
});

test('Das Hauptmenü enthält die zusammengeführten Bereiche einmalig', () => {
  const menu = source.slice(source.indexOf('function homeMenueKnopf('), source.indexOf('function homeKachelWert('));
  for (const label of ["'Einstellungen'", "'Information'", "'Teilen'"]) assert.ok(!menu.includes(label));
  assert.match(menu, /profil\(\)\.catch/);
  assert.match(source, /profilDetails\(\)\.catch\(fehler\).*'Gewicht eintragen'/);
});


test('Profilkarte öffnet direkt persönliche Eingabefelder mit einem einzigen Unterdialog', async () => {
  const ui = setup();
  const profil = await ui.context.profil();
  await profil.querySelector('.p-kopf').dispatch('click');
  assert.equal(ui.dialogs.length, 2);
  const formular = ui.dialogs.at(-1);
  assert.equal(formular.label, 'Körperdaten');
  assert.equal(formular.querySelector('.p-kopf'), null);
  const inputs = formular.querySelectorAll('input');
  assert.equal(inputs[0].value, 'Testperson');
  assert.equal(inputs[1].value, 168);
  assert.equal(inputs[2].value, 34);
  assert.equal(formular.querySelector('select').value, 'm');
  inputs[2].value = '31';
  await formular.querySelector('form').onsubmit({ preventDefault() {} });
  assert.equal(ui.profile().profile.age, 31);
  assert.equal(ui.profile().profile.goal, 'halten');
});


test('Text und Fotos verwenden im Chat den vorgegebenen Serverzugang', async () => {
  const chat = source.slice(source.indexOf('  const sendenText = async (vorgabe = null, sprachAuftrag = null) => {'), source.indexOf("  const druckStarten ="));
  for (const mitFoto of [false, true]) {
    const calls = [];
    const messages = [];
    const context = vm.createContext({
      eingabe: { value: 'Mein Essen' }, fotos: mitFoto ? [{ type: 'image/png', size: 4 }] : [],
      anhaenge: new Element('div'), verlauf: new Element('div'),
      el: (...args) => new Element(...args), URL: { createObjectURL: () => 'blob:test' },
      nachricht: () => new Element('div'), alsDatenUrl: async () => 'data:image/png;base64,dGVzdA==',
      chatBilderVorbereiten,
      chatVerlauf: messages, kontext: () => messages, date: '2026-11-30', fotoDirektLesen: () => true,
      // Dieser Ausschnitt kennt nur den Sendeweg; Sprache bleibt aus (Browserfall).
      erkennung: null, sprachPhase: '', sprachStand: 0,
      composerAktualisieren() {}, vorleseInhalt: text => String(text ?? ''),
      ausgabe: { spielen: async () => {}, stoppen() {}, laeuft: () => false },
      api: async (path, options) => { calls.push({ path, options }); return { antwort: 'Erfasst', karten: [], rest: 9, limit: 10 }; },
      mdSetzen: (node, value) => { node.textContent = value; }, kontingentSetzen() {},
      fehlerText: error => { throw error; },
    });
    await vm.runInContext(chat + '\nsendenText();', context);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/chat');
    assert.deepEqual(Array.from(calls[0].options.body.bilder), mitFoto ? ['data:image/png;base64,dGVzdA=='] : []);
    assert.equal(calls[0].options.body.direkt, true);
    assert.equal(messages.at(-1).content, 'Erfasst');
  }
});


test('Essen nutzt direkte Dropdowns und erhält beide Auswahlen bei rascher Änderung', async () => {
  const ui = setup();
  const hub = await ui.context.profil();
  await hub.querySelectorAll('.profil-kachel')[3].dispatch('click');
  const dialog = ui.dialogs.at(-1);
  assert.equal(dialog.label, 'Essen');
  const selects = dialog.querySelectorAll('select');
  assert.deepEqual(selects.map(select => select.attributes['aria-label']), ['Kochlevel', 'Fertiggerichte']);
  assert.equal(dialog.querySelectorAll('.p-hinweis').length, 0);
  assert.ok(!dialog.textContent.includes('harter Ausschluss'));
  assert.ok(!dialog.textContent.includes('wird nachrangig'));
  assert.equal(dialog.querySelectorAll('.p-chip').length, 0);
  selects[0].value = 'einfach';
  selects[1].value = 'manchmal';
  await Promise.all(selects.map(select => select.dispatch('change')));
  assert.equal(ui.profile().profile.cooking_level, 'einfach');
  assert.equal(ui.profile().profile.convenience, 'manchmal');
  assert.equal(ui.profile().profile.goal, 'halten');
  const reopened = await ui.context.profilDetails('essen');
  assert.deepEqual(reopened.querySelectorAll('select').map(select => select.value), ['einfach', 'manchmal']);
});

test('Fehlgeschlagene Essensauswahl wird zurückgesetzt und bleibt bedienbar', async () => {
  const ui = setup({ profileFailure: true });
  const dialog = await ui.context.profilDetails('essen');
  const select = dialog.querySelector('select');
  select.value = 'gern';
  await select.dispatch('change');
  assert.equal(select.value, '');
  assert.equal(select.disabled, false);
  assert.match(dialog.querySelector('.profil-status').textContent, /Speichern fehlgeschlagen/);
});


test('Informationen endet mit App-Download und Rechtslinks und verwendet die aktuelle Kontaktadresse', async () => {
  const ui = setup();
  const info = ui.context.profilInformation();
  const content = info.children[0];
  assert.match(content.textContent, /zentrale Open-Food-Facts-Konto/);
  assert.match(content.textContent, /keine persönlichen Profil-, Tagebuch- oder Gesundheitsdaten/);
  assert.equal(content.children.at(-3).attributes.class, 'home-menue-info-download');
  assert.equal(content.children.at(-2).attributes.class, 'home-menue-info-recht');
  assert.equal(content.children.at(-1).querySelector('button').textContent, 'Schließen');
  const legal = await readFile(new URL('../public/recht.js', import.meta.url), 'utf8');
  // Das Impressum kommt zur Laufzeit vom Server (/impressum.js aus der .env).
  assert.match(legal, /window\.__KOSTBAR_IMPRESSUM/);
  assert.match(legal, /href="mailto:\$\{esc\(impressum\.mail\)\}"/);
  // Keine fest verdrahtete Adresse im öffentlichen Repo.
  assert.ok(!/mailto:[^"'`$]+@/.test(legal));
  assert.ok(!legal.includes('@gmail.com'));
});


test('Informationen zeigen die installierte Android-Version und den Web-Stand', async () => {
  const ui = setup();
  ui.context.window = {
    Capacitor: { isNativePlatform: () => true, Plugins: { Kostbar: {
      appInfo: async () => ({ versionName: '1.1.41', versionCode: '42' }),
    } } },
  };
  const info = ui.context.profilInformation();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(info.textContent, /Web-Version test/);
  assert.match(info.textContent, /Android-Version 1\.1\.41 \(Code 42\)/);
});

test('Informationen kennzeichnen die fehlende Versionsauskunft älterer APKs', async () => {
  const ui = setup();
  ui.context.window = { Capacitor: { isNativePlatform: () => true, Plugins: { Kostbar: {} } } };
  const info = ui.context.profilInformation();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(info.textContent, /Web-Version test/);
  assert.match(info.textContent, /Android-Version nicht verfügbar/);
});

test('Einladungen entfernen Beschreibungstexte und speichern individuelle KI-Tageslimits', async () => {
  const ui = setup();
  const dialog = await ui.context.einstellungenBereich('einladungen', () => {});
  assert.ok(!dialog.textContent.includes('Erstellt, aber noch nicht benutzt.'));
  assert.ok(!dialog.textContent.includes('Benutzte Links und wer sich damit angemeldet hat.'));
  const feld = dialog.querySelectorAll('input').find(input => input.attributes['data-konto-id'] === '2');
  assert.equal(feld.value, '120');
  feld.value = '25';
  await feld.dispatch('change');
  assert.equal(ui.calls.at(-1).path, '/einladungen/konten/2/ki-limit');
  assert.equal(ui.calls.at(-1).options.body.limit, 25);
  const reopened = await ui.context.einstellungenBereich('einladungen', () => {});
  assert.equal(reopened.querySelectorAll('input').find(input => input.attributes['data-konto-id'] === '2').value, '25');
});

test('Gleiche Anzeigenamen erhalten getrennte KI-Limitfelder über ihre Konten-IDs', async () => {
  const ui = setup({ konten: [{ id: 3, name: 'Alex', slug: 'alex', ki_limit: 10 }, { id: 4, name: 'Alex', slug: 'alex-2', ki_limit: 20 }] });
  const dialog = await ui.context.einstellungenBereich('einladungen', () => {});
  const felder = dialog.querySelectorAll('input').filter(input => input.attributes['data-konto-id']);
  assert.deepEqual(felder.map(input => input.attributes['data-konto-id']), ['3', '4']);
  assert.ok(dialog.textContent.includes('Alex (alex-2)'));
  felder[1].value = '0';
  await felder[1].dispatch('change');
  assert.equal(ui.calls.at(-1).path, '/einladungen/konten/4/ki-limit');
  assert.equal(felder[0].value, '10');
});

test('Fehlerhafte und abgelehnte Nutzerlimits setzen den Feldwert zurück', async () => {
  const ui = setup({ limitFailure: true });
  const dialog = await ui.context.einstellungenBereich('einladungen', () => {});
  const feld = dialog.querySelectorAll('input').find(input => input.attributes['data-konto-id']);
  for (const wert of ['', '-1', '1.5', '100001']) {
    feld.value = wert;
    await feld.dispatch('change');
    assert.equal(feld.value, '120');
  }
  assert.ok(!ui.calls.some(call => call.options?.method === 'PUT'));
  feld.value = '20';
  await feld.dispatch('change');
  assert.equal(feld.value, '120');
  assert.equal(feld.disabled, false);
  assert.ok(dialog.textContent.includes('Limit konnte nicht gespeichert werden.'));
});


test('Health Connect liegt unter Berechtigungen statt in einer Profilkachel', async () => {
  const ui = setup();
  const profil = await ui.context.profil();
  assert.ok(!profil.querySelectorAll('.profil-kachel').some(kachel => kachel.textContent.includes('Health Connect')));
  const zeile = profil.querySelectorAll('button').find(button => button.textContent.includes('Berechtigungen'));
  assert.match(zeile.textContent, /Health Connect/);
  await zeile.dispatch('click');
  assert.equal(ui.dialogs.at(-1).label, 'Berechtigungen');
  assert.match(source, /health: 'Berechtigungen'/);
  assert.match(source, /el\('h3', \{ class: 'p-abschnitt' \}, 'Health Connect'\)/);
});


test('Lieblingsessen werden an Kommas und Zeilen getrennt angezeigt und gespeichert', async () => {
  const ui = setup({ favorites: ['Lasagne, Burger'] });
  const dialog = await ui.context.profilDetails('essen');
  assert.match(dialog.textContent, /2 Einträge/);
  assert.deepEqual(dialog.querySelectorAll('.p-chip').map(chip => chip.textContent), ['Lasagne', 'Burger']);
  const zeile = dialog.querySelectorAll('button').find(button => button.textContent.includes('Lieblingsessen'));
  await zeile.dispatch('click');
  const editor = ui.dialogs.at(-1);
  const text = editor.querySelector('textarea');
  assert.equal(text.value, 'Lasagne\nBurger');
  text.value = 'Suppe, Salat\nPizza';
  await editor.querySelector('form').onsubmit({ preventDefault() {} });
  assert.deepEqual(ui.profile().profile.favorites, ['Suppe', 'Salat', 'Pizza']);
});
