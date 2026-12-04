import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { chatBildFehler, chatBildName, chatBilderVorbereiten, MAX_CHAT_BILD_BYTES } from '../public/chat-bilder.js';
import { sprachFehlerText } from '../public/sprache.js';
import { sprechKnopf } from '../public/sprechknopf.js';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const start = source.indexOf('function kiChat(');
const dialogeStart = source.indexOf('function dialogeAktualisieren(');
const dialoge = source.slice(dialogeStart, source.indexOf('const LEBENSMITTEL_TYPEN', dialogeStart));
// Den echten Chat mitsamt seinen DOM-Ereignissen ausführen.
const chat = `${dialoge}\n${source.slice(start, source.lastIndexOf('}', source.indexOf('function geplanteMahlzeiten(', start)))}`
  + '\nglobalThis.ui = { dateiWahl, senden, eingabe, anhaenge, dateiHinweis, verlauf, chat, chatDlg, orb };\n}';
const foto = (name, size = 100) => ({ name, size, type: 'image/png' });
const datenUrl = (name, bytes = 100) => {
  const puffer = Buffer.alloc(bytes, 1);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(puffer);
  return `data:image/png;base64,${puffer.toString('base64')}`;
};

function node(tag, props = {}, ...kinder) {
  const n = { tag, ...props, kinder: [], events: {}, attrs: {}, textContent: '', value: '', dataset: {},
    style: { _p: {}, setProperty(k, v) { this._p[k] = v; }, removeProperty(k) { delete this._p[k]; } },
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); }, toggle(c, an) { if (an) this._s.add(c); else this._s.delete(c); } },
    setAttribute(k, v) { this.attrs[k] = String(v); }, focus() {},
    get firstChild() { return this.kinder[0]; },
    setPointerCapture(id) { this.captured = id; },
    hasPointerCapture(id) { return this.captured === id; },
    releasePointerCapture() { this.captured = null; },
    append(...neu) { this.kinder.push(...neu); neu.forEach(k => { if (typeof k === 'object') k.parent = this; else this.textContent += String(k); }); },
    after() {},
    remove() { this.parent.kinder.splice(this.parent.kinder.indexOf(this), 1); },
    replaceChildren(...neu) { this.kinder = []; this.append(...neu); },
    addEventListener(art, handler) { this.events[art] = handler; },
  };
  n.append(...kinder.filter(k => k != null));
  return n;
}

function client(lesen = async datei => datenUrl(datei.name), serverHinweise = ['Bild 2 vom Server abgewiesen'],
  { antwort = { antwort: 'Alle angekommen', bildHinweise: serverHinweise }, dialoge: offeneDialoge = [],
    protokoll = [], nativ = false, sprachAufnahme: aufnahmeMock = null,
    sprachAufnahmeStoppen: stoppenMock = null, ausgabe: ausgabeMock = null,
    sprachBereit: bereitMock = null } = {}) {
  const requests = [];
  const sprachAufrufe = [];
  const dokument = node('document');
  const fenster = node('window');
  const c = vm.createContext({
    AbortController, window: fenster, requestAnimationFrame() {},
    dialogOeffnen: inhalt => node('dialog', { open: true }, inhalt),
    formatKcal: String, console: { log() {} },
    el: node, chatBildFehler, chatBildName, chatBilderVorbereiten,
    URL: { createObjectURL: d => `blob:${d.name}` },
    document: {
      ...dokument,
      querySelectorAll: selektor => (selektor === 'dialog[open]' ? offeneDialoge : []),
    },
    setTimeout() {}, clearTimeout() {},
    alsDatenUrl: lesen, mdSetzen(n, text) { n.textContent = text; },
    api: async (route, opt) => {
      if (route === '/chat') {
        requests.push({ route, opt });
        return typeof antwort === 'function' ? antwort() : antwort;
      }
      if (route === '/chat/limit') return { rest: 10, limit: 10 };
      return {};
    },
    fehlerText: x => x.message,
    // Sprache gehört nur in die Android-App. Ohne nativ bleibt sie aus — das ist der Browserfall.
    sprachApp: () => (nativ ? { start: async () => ({ matches: [] }), stop: async () => {} } : null),
    orbBauen: () => {
      const knoten = node('div', { class: 'korb', hidden: true });
      return { knoten, setzen() {},
        sichtbar: an => { knoten.hidden = !an; },
        zumPointerSchauen: (x, y) => { knoten.blick = [x, y]; },
        hoeren: an => { knoten.dataset.hoert = an; },
        denken: an => { knoten.dataset.denkt = an; },
        sprechen: an => { knoten.dataset.spricht = an; },
        mundPegel: wert => { knoten.dataset.pegel = wert; },
      };
    },
    sprachBereit: bereitMock ?? (async () => { sprachAufrufe.push('bereit'); }),
    sprachAufnahme: aufnahmeMock ?? (async () => {
      sprachAufrufe.push('aufnahme');
      return 'Quark mit Beeren';
    }),
    sprachAufnahmeStoppen: stoppenMock ?? (() => { sprachAufrufe.push('stopp'); }),
    sprachFehlerText,
    sprechKnopf,
    ls: { get: key => (key === 'sprache.stimme' ? 'de-DE-ConradNeural' : null), set() {} },
    istEdgeStimme: id => /^de-(DE|AT|CH)-.+Neural$/i.test(String(id ?? '')),
    ausgabe: ausgabeMock ?? {
      spielen: async (text, optionen = {}) => {
        sprachAufrufe.push('vorlesen:' + text);
        sprachAufrufe.push('stimme:' + (optionen.stimme ?? ''));
        optionen.onStart?.();
        optionen.onEnde?.();
      },
      stoppen() {}, laeuft: () => false,
    },
    protokoll,
  });
  vm.runInContext(chat + '\nkiChat({ date: "2026-11-30", kcal: { ist: 600, ziel: 2000 }, aktualisieren: async () => { protokoll.push("ansicht"); } });', c);
  return { ui: c.ui, requests, protokoll, sprachAufrufe, dokument: c.document, fenster };
}

test('Dateiauswahl mit elf Fotos zeigt die Grenze; /chat erhält alle zehn Daten-URLs', async () => {
  const { ui, requests } = client();
  ui.dateiWahl.files = Array.from({ length: 11 }, (_, i) => foto(`${i}.png`));
  ui.dateiWahl.events.change();
  assert.equal(ui.anhaenge.kinder.length, 10);
  assert.equal(ui.dateiHinweis.textContent, 'Höchstens zehn Bilder je Nachricht.');
  ui.eingabe.value = 'Bitte vergleichen';
  await ui.senden.events.click(event({ detail: 0 }));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].route, '/chat');
  assert.deepEqual(Array.from(requests[0].opt.body.bilder), ui.dateiWahl.files.slice(0, 10).map(d => datenUrl(d.name)));
  assert.equal('bild' in requests[0].opt.body, false);
  assert.equal(ui.anhaenge.kinder.length, 0);
  assert.ok(ui.verlauf.kinder[0].kinder.some(n => n.tag === 'p' && /Bild 2.*Server/.test(n.textContent)));
});

test('Zu großes Foto und Lesefehler lassen Text und andere Fotos durch', async () => {
  const { ui, requests } = client(async datei => {
    if (datei.name === 'kaputt.png') throw new Error('Lesefehler');
    // Auf der Platte winzig, erst nach dem Kodieren zu groß.
    if (datei.name === 'riesig.png') return datenUrl('riesig.png', MAX_CHAT_BILD_BYTES + 1);
    return datenUrl(datei.name);
  });
  ui.dateiWahl.files = [foto('eins.png'), foto('riesig.png', 100), foto('kaputt.png'), foto('vier.png')];
  ui.dateiWahl.events.change();
  // Beim Anhängen entscheidet keine Plattengröße; die Grenze greift beim Senden.
  assert.equal(ui.anhaenge.kinder.length, 4);
  ui.eingabe.value = 'Text bleibt';
  await ui.senden.events.click(event({ detail: 0 }));
  assert.deepEqual(Array.from(requests[0].opt.body.bilder), [datenUrl('eins.png'), datenUrl('vier.png')]);
  assert.equal(requests[0].opt.body.messages.at(-1).content, 'Text bleibt');
  assert.ok(ui.verlauf.kinder[0].kinder.some(n => n.tag === 'p' && /Bild 2.*riesig.png.*8 MiB/.test(n.textContent)));
  assert.ok(ui.verlauf.kinder[0].kinder.some(n => n.tag === 'p' && /kaputt.png.*nicht gelesen/.test(n.textContent)));
});

test('Zehn 6-MiB-Fotos mit je ~600 KB gesendeter Daten-URL gehen vollständig raus', async () => {
  const { ui, requests } = client(async () => datenUrl('foto.png', 600 * 1024), []);
  ui.dateiWahl.files = Array.from({ length: 10 }, (_, i) => foto(`${i}.png`, 6 * 1024 * 1024));
  ui.dateiWahl.events.change();
  assert.equal(ui.anhaenge.kinder.length, 10);
  ui.eingabe.value = 'Bitte alle vergleichen';
  await ui.senden.events.click(event({ detail: 0 }));
  assert.equal(requests[0].opt.body.bilder.length, 10);
  assert.equal(ui.verlauf.kinder[0].kinder.filter(n => n.tag === 'p').length, 0);
});

test('Entferntes Foto gibt den Platz für einen neuen Anhang frei', () => {
  const { ui } = client();
  ui.dateiWahl.files = Array.from({ length: 10 }, (_, i) => foto(`${i}.png`));
  ui.dateiWahl.events.change();
  ui.anhaenge.kinder[0].kinder[1].events.click();
  ui.dateiWahl.files = [foto('neu.png')];
  ui.dateiWahl.events.change();
  assert.equal(ui.anhaenge.kinder.length, 10);
  assert.equal(ui.anhaenge.kinder.at(-1).kinder[0].src, 'blob:neu.png');
});

test('Gespeicherte Nachrichten zeigen alle zehn Fotos wieder in ihrer Reihenfolge', () => {
  const dateien = Array.from({ length: 10 }, (_, i) => `2026-11-30T12-00-00-${i.toString(16).padStart(6, '0')}.png`);
  const blasen = [];
  const c = vm.createContext({
    liste: [{ rolle: 'user', text: 'Vergleiche' + dateien.map(d => ` [Bild: ${d}]`).join('') }],
    el: node, nachricht(text) { const blase = node('p', {}, text); blasen.push(blase); return blase; },
  });
  const beginn = source.indexOf('      const BILD_IM_TEXT =');
  const ende = source.indexOf("        if (rolle === 'ki' && n.karten)", beginn);
  vm.runInContext(source.slice(beginn, ende) + '\n}', c);
  assert.equal(blasen[0].textContent, 'Vergleiche');
  assert.deepEqual(blasen[0].kinder.filter(n => n.tag === 'img').map(n => n.src), dateien.map(d => `/medien/${d}`));
});

test('Automatischer Eintrag lädt die offene Ansicht und den offenen Widget-Dialog nach', async () => {
  const protokoll = [];
  const dialog = { aktualisieren: () => { protokoll.push('dialog'); } };
  const { ui } = client(undefined, [], {
    antwort: { antwort: 'Reis eingetragen.', aenderungen: [{ ok: true }] },
    dialoge: [dialog],
    protokoll,
  });
  ui.eingabe.value = 'Reis eintragen';
  await ui.senden.events.click(event({ detail: 0 }));
  assert.deepEqual(protokoll, ['ansicht', 'dialog']);
});

test('Erfolglose Änderung löst keinen Ansichts- oder Dialog-Refresh aus', async () => {
  const protokoll = [];
  const dialog = { aktualisieren: () => { protokoll.push('dialog'); } };
  const { ui } = client(undefined, [], {
    antwort: { antwort: 'Nichts geändert.', aenderungen: [{ ok: false }] },
    dialoge: [dialog],
    protokoll,
  });
  ui.eingabe.value = 'Reis ändern';
  await ui.senden.events.click(event({ detail: 0 }));
  assert.deepEqual(protokoll, []);
});

test('Chat-Kopf und Foto-Knopf übergeben die aktuelle Ansicht als Refresh', () => {
  const kopf = source.slice(source.indexOf('function kiKopfKnopf('), source.indexOf('function homeMenueKnopf('));
  assert.match(kopf, /aktualisieren = \(\) => ansichtAktualisieren\(\)/);
  assert.match(source, /onFoto: datei => kiChat\(\{ date: angezeigtesDatum, startFoto: datei, aktualisieren: \(\) => ansichtAktualisieren\(\) \}\)/);
});

test('Browser: kein Gesprächsstart und kein Vorlesen', async () => {
  const { ui, sprachAufrufe } = client();
  // Ohne App gibt es kein Mikrofon: Der Knopf bleibt der Sende-Pfeil.
  assert.equal(ui.senden.dataset.modus, 'senden');
  ui.senden.events.click(event({ detail: 0 }));
  assert.deepEqual(sprachAufrufe, [], 'Browser startet kein Gespraech');
  ui.eingabe.value = 'Hallo';
  await ui.senden.events.click(event({ detail: 0 }));
  const ki = ui.verlauf.kinder.find(n => n.class === 'ki-chat-blase ki-chat-ki');
  assert.ok(ki, 'Antwortblase vorhanden');
  assert.equal(ki.kinder.some(n => n.class === 'ki-vorlesen'), false);
});

const event = (props = {}) => ({
  button: 0, pointerId: 7, isPrimary: true, detail: 1, defaultPrevented: false,
  preventDefault() { this.defaultPrevented = true; },
  ...props,
});
const deferred = () => Promise.withResolvers();
const naechsterTakt = () => new Promise(resolve => setImmediate(resolve));

test('PTT am KI-Button erfasst den Pointer und sendet einmal erst beim Loslassen', async () => {
  const lauf = deferred();
  const aufrufe = [];
  const { ui, requests } = client(undefined, [], {
    nativ: true,
    sprachAufnahme: () => { aufrufe.push('start'); return lauf.promise; },
    sprachAufnahmeStoppen: () => { aufrufe.push('stopp'); lauf.resolve('Quark'); },
  });
  assert.equal(ui.senden.dataset.modus, 'ki');
  const down = event();
  await ui.senden.events.pointerdown(down);
  assert.equal(down.defaultPrevented, true);
  assert.equal(ui.senden.captured, 7);
  assert.deepEqual(aufrufe, ['start']);
  ui.senden.events.pointermove(event({ clientX: 70, clientY: 120 }));
  ui.senden.events.pointermove(event({ pointerId: 8, clientX: 5, clientY: 10 }));
  assert.deepEqual(ui.orb.knoten.blick, [70, 120]);
  await ui.senden.events.pointerup(event({ pointerId: 8 }));
  assert.equal(requests.length, 0);
  assert.equal(ui.orb.knoten.hidden, true);

  const up = event();
  await ui.senden.events.pointerup(up);
  assert.equal(up.defaultPrevented, true);
  assert.equal(ui.senden.captured, null);
  assert.deepEqual(aufrufe, ['start', 'stopp']);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].opt.body.messages.at(-1).content, 'Quark');
  assert.equal(ui.orb.knoten.hidden, true);
});

test('Leerer Klick öffnet keinen Modus; der PTT-Klick sendet auch einen späten Entwurf nicht mit', async () => {
  const { ui, requests, sprachAufrufe } = client(undefined, [], { nativ: true });
  await ui.senden.events.click(event());
  assert.equal(ui.orb.knoten.hidden, true);
  assert.equal(sprachAufrufe.includes('aufnahme'), false);
  assert.equal(requests.length, 0);

  await ui.senden.events.pointerdown(event());
  ui.eingabe.value = 'Entwurf';
  const loslassen = ui.senden.events.pointerup(event());
  const klick = event();
  await ui.senden.events.click(klick);
  await loslassen;
  assert.equal(klick.defaultPrevented, true);
  assert.equal(ui.eingabe.value, 'Entwurf');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].opt.body.messages.at(-1).content, 'Quark mit Beeren');

  const textDruck = event();
  ui.senden.events.pointerdown(textDruck);
  assert.equal(textDruck.defaultPrevented, false);
  await ui.senden.events.click(event());
  assert.equal(requests.length, 2);
  assert.equal(requests[1].opt.body.messages.at(-1).content, 'Entwurf');
  assert.equal(ui.orb.knoten.hidden, true);
});

test('Anhänge ohne Text behalten den Sende-Klick in der Android-App', async () => {
  const { ui, requests, sprachAufrufe } = client(undefined, [], { nativ: true });
  ui.dateiWahl.files = [foto('quark.png')];
  ui.dateiWahl.events.change();
  assert.equal(ui.senden.dataset.modus, 'senden');
  ui.senden.events.pointerdown(event());
  await ui.senden.events.click(event());
  assert.equal(sprachAufrufe.includes('aufnahme'), false);
  assert.equal(requests[0].opt.body.bilder.length, 1);
});

test('Die Kugel liegt über dem Chat und bleibt vom Halten bis zum Audioende sichtbar', async () => {
  const server = deferred();
  let optionen;
  let aufnahmen = 0;
  const { ui, requests } = client(undefined, [], {
    nativ: true, antwort: () => server.promise,
    sprachAufnahme: async () => { aufnahmen += 1; return 'Quark'; },
    ausgabe: { spielen: async (text, opts) => { optionen = opts; }, stoppen() {} },
  });
  const kugel = ui.orb.knoten;
  assert.equal(kugel.parent, ui.chat);
  assert.equal(kugel.hidden, true);
  const css = readFileSync(new URL('../public/kospa/orb.css', import.meta.url), 'utf8');
  assert.match(css, /\.korb\s*\{[^}]*position:\s*absolute;[^}]*place-items:\s*center;[^}]*pointer-events:\s*none;/);
  assert.match(css, /\.korb\[hidden\]\s*\{\s*display:\s*none/);
  await ui.senden.events.pointerdown(event());
  assert.equal(kugel.hidden, true);
  assert.equal(kugel.dataset.hoert, false);

  const gesendet = ui.senden.events.pointerup(event());
  await naechsterTakt();
  assert.equal(requests.length, 1);
  assert.equal(kugel.hidden, false);
  assert.equal(kugel.dataset.hoert, false);
  assert.equal(kugel.dataset.denkt, true);
  assert.equal(kugel.dataset.spricht, false);
  await ui.senden.events.pointerdown(event({ pointerId: 9 }));
  assert.equal(aufnahmen, 1, 'die Antwort der ersten Runde behält die Kugel');

  server.resolve({ antwort: 'Ist eingeplant.' });
  await gesendet;
  assert.equal(kugel.dataset.denkt, true, 'auch während der Audiopuffer vorbereitet wird');
  assert.equal(optionen.anbieter, 'voicestudio');
  assert.equal(optionen.stimme, undefined);
  optionen.onStart();
  optionen.onPegel(0.65);
  assert.equal(kugel.dataset.denkt, false);
  assert.equal(kugel.dataset.spricht, true);
  assert.equal(kugel.dataset.pegel, 0.65);
  assert.equal(kugel.hidden, false);
  optionen.onEnde();
  assert.equal(kugel.hidden, true);
  assert.equal(kugel.dataset.pegel, 0);
  await ui.senden.events.pointerdown(event({ pointerId: 9 }));
  assert.equal(aufnahmen, 2);
  ui.senden.events.pointercancel(event({ pointerId: 9 }));
});

test('Auswahl und Kontextmenü sind auf Button und Kugel sowie während des Haltens im Chat gesperrt', async () => {
  const { ui } = client(undefined, [], { nativ: true });
  const css = ['heute', 'orb'].map(name => readFileSync(new URL(`../public/kospa/${name}.css`, import.meta.url), 'utf8'));
  for (const [i, typ] of ['contextmenu', 'selectstart'].entries()) {
    for (const ziel of [ui.senden, ui.orb.knoten]) {
      const e = event();
      ziel.events[typ](e);
      assert.equal(e.defaultPrevented, true);
    }
    const e = event();
    ui.chat.events[typ](e);
    assert.equal(e.defaultPrevented, false);
    await ui.senden.events.pointerdown(event());
    assert.equal(ui.chat.classList.contains('ist-gedrueckt'), true);
    ui.chat.events[typ](e);
    assert.equal(e.defaultPrevented, true);
    ui.senden.events.pointercancel(event());
    assert.equal(ui.chat.classList.contains('ist-gedrueckt'), false);
    const regel = css[i].slice(css[i].indexOf(i ? '.korb {' : '.ki-chat.ist-gedrueckt,'));
    for (const deklaration of ['user-select: none', '-webkit-user-select: none', '-webkit-touch-callout: none', 'touch-action: none']) {
      assert.ok(regel.includes(deklaration));
    }
  }
});

test('Verlorene Pointer-Capture verwirft die Aufnahme', async () => {
  const lauf = deferred();
  let stopps = 0;
  const { ui, requests } = client(undefined, [], {
    nativ: true,
    sprachAufnahme: () => lauf.promise,
    sprachAufnahmeStoppen: () => { stopps += 1; lauf.resolve('Verworfen'); },
  });
  await ui.senden.events.pointerdown(event());
  ui.senden.events.lostpointercapture(event());
  await ui.senden.events.pointerup(event());
  assert.equal(stopps, 1);
  assert.equal(ui.orb.knoten.hidden, true);
  assert.equal(requests.length, 0);
});

test('Chat schließen stoppt die Aufnahme; ein verspätetes Ergebnis wird verworfen', async () => {
  const lauf = deferred();
  let stopps = 0;
  const { ui, requests } = client(undefined, [], {
    nativ: true, sprachAufnahme: () => lauf.promise, sprachAufnahmeStoppen: () => { stopps += 1; },
  });
  await ui.senden.events.pointerdown(event());
  ui.chatDlg.open = false;
  ui.chatDlg.events.close();
  lauf.resolve('Verspätet');
  await naechsterTakt();
  assert.equal(ui.orb.knoten.hidden, true);
  assert.equal(stopps, 1);
  assert.equal(requests.length, 0);
});

test('Verlassen nach dem Loslassen unterdrückt eine noch ausstehende Vorlese-Ausgabe', async () => {
  const server = deferred();
  const { ui, fenster, requests, sprachAufrufe } = client(undefined, [], {
    nativ: true, antwort: () => server.promise,
  });
  await ui.senden.events.pointerdown(event());
  const fertig = ui.senden.events.pointerup(event());
  await naechsterTakt();
  assert.equal(requests.length, 1);
  fenster.events.pagehide();
  server.resolve({ antwort: 'Zu spät' });
  await fertig;
  assert.equal(sprachAufrufe.some(a => a.startsWith('vorlesen:')), false);
  assert.equal(ui.orb.knoten.hidden, true);
});

test('Sichtbarkeitswechsel stoppt die laufende Wiedergabe', async () => {
  const aufrufe = [];
  let optionen;
  const { ui, dokument } = client(undefined, [], {
    nativ: true,
    ausgabe: {
      spielen: async (text, opts) => { optionen = opts; optionen.onStart(); },
      stoppen: () => { aufrufe.push('stopp'); optionen?.onEnde(); },
    },
  });
  await ui.senden.events.pointerdown(event());
  await ui.senden.events.pointerup(event());
  assert.equal(ui.orb.knoten.dataset.spricht, true);
  dokument.hidden = true;
  dokument.events.visibilitychange();
  assert.deepEqual(aufrufe, ['stopp', 'stopp']);
  assert.equal(ui.orb.knoten.hidden, true);
});

test('Bereitschaft wird beim Öffnen des KI-Chats vorbereitet', async () => {
  const { ui, sprachAufrufe } = client(undefined, [], { nativ: true });
  await naechsterTakt();
  assert.deepEqual(sprachAufrufe, ['bereit']);
  assert.equal(ui.orb.knoten.hidden, true);
});

test('Loslassen während der Freigabe startet keine Aufnahme und räumt die Anzeige auf', async () => {
  const freigabe = deferred();
  const { ui, sprachAufrufe } = client(undefined, [], {
    nativ: true, sprachBereit: () => freigabe.promise,
  });
  const start = ui.senden.events.pointerdown(event());
  assert.equal(ui.senden.classList.contains('ist-aufnahme'), true);
  await ui.senden.events.pointerup(event());
  assert.equal(ui.orb.knoten.hidden, true);
  freigabe.resolve();
  await start;
  assert.equal(sprachAufrufe.includes('aufnahme'), false);
  assert.match(ui.dateiHinweis.textContent, /noch nicht bereit/i);
});

test('Ein später Freigabefehler liefert die Ursache ohne sichtbare Kugel', async () => {
  const freigabe = deferred();
  const { ui } = client(undefined, [], { nativ: true, sprachBereit: () => freigabe.promise });
  const start = ui.senden.events.pointerdown(event());
  await ui.senden.events.pointerup(event());
  freigabe.reject(new Error('permission denied'));
  await start;
  assert.equal(ui.orb.knoten.hidden, true);
  assert.match(ui.dateiHinweis.textContent, /Mikrofon/i);
});

test('Bei einem Chatfehler verschwindet die Kugel, ohne den Wartehinweis vorzulesen', async () => {
  const { ui, sprachAufrufe } = client(undefined, [], {
    nativ: true, antwort: async () => { throw new Error('Chat nicht erreichbar'); },
  });
  await ui.senden.events.pointerdown(event());
  await ui.senden.events.pointerup(event());
  assert.equal(ui.orb.knoten.hidden, true);
  assert.equal(ui.verlauf.kinder.at(-1).textContent, 'Chat nicht erreichbar');
  assert.equal(sprachAufrufe.some(a => a.startsWith('vorlesen:')), false);
});

test('Leertaste hält die Sprechfunktion; erst das Loslassen sendet', async () => {
  const { ui, requests, sprachAufrufe } = client(undefined, [], { nativ: true });
  const druck = event({ key: ' ' });
  await ui.senden.events.keydown(druck);
  await ui.senden.events.keydown(event({ key: ' ', repeat: true }));
  assert.equal(druck.defaultPrevented, true);
  assert.equal(sprachAufrufe.filter(a => a === 'aufnahme').length, 1);
  assert.equal(requests.length, 0);
  await ui.senden.events.keyup(event({ key: ' ' }));
  assert.equal(requests.length, 1);
});
