import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const kopfzeileSource = await readFile(new URL('../public/components/kopfzeile/index.js', import.meta.url), 'utf8');
const legalSource = await readFile(new URL('../public/recht.js', import.meta.url), 'utf8');
const navigation = source.slice(source.indexOf('const TAB_ANSICHTEN'), source.indexOf('// Kopfzeile mit den Bausteinen'));
const startup = source.slice(source.indexOf('const startParams ='), source.indexOf('// Schritte aus Health Connect'))
  .replace('(async () => {', 'window.ready = (async () => {');
const settle = () => new Promise(resolve => setImmediate(resolve));

async function app(path = '/') {
  const entries = [{ state: null, url: new URL(path, 'https://kostbar.example') }];
  const handlers = [];
  const dialogs = [];
  const rendered = [];
  let index = 0;
  const context = vm.createContext({ URL, URLSearchParams, Object, Number, Event,
    location: entries[0].url, ready: null,
    scrollY: 0, scrollTo() {}, requestAnimationFrame: work => work(),
    addEventListener: (name, handler) => { if (name === 'popstate') handlers.push(handler); },
    document: {
      querySelectorAll: () => dialogs.filter(dialog => dialog.open),
      querySelector: () => dialogs.findLast(dialog => dialog.open && dialog.legal),
      addEventListener() {},
    },
    render: view => { rendered.push(view); return Promise.resolve(); },
    history: {
      get state() { return entries[index].state; },
      pushState(state, unused, path) {
        entries.splice(index + 1);
        entries.push({ state, url: new URL(path || context.location.href, context.location) });
        index += 1;
        context.location = entries[index].url;
      },
      replaceState(state, unused, path) {
        entries[index] = { state, url: new URL(path || context.location.href, context.location) };
        context.location = entries[index].url;
      },
      back() { this.go(-1); },
      forward() { this.go(1); },
      go(offset) {
        queueMicrotask(() => {
          if (index + offset < 0 || index + offset >= entries.length) return;
          index += offset;
          context.location = entries[index].url;
          const event = { state: entries[index].state };
          handlers.forEach(handler => handler(event));
        });
      },
    },
  });
  context.window = context;
  vm.runInContext(legalSource, context);
  vm.runInContext(`
    let aktuelleAnsicht = 'heute';
    let filter = {}, pFilter = {}, dialogRueckkehr = false, dialogAbbruchRueckkehr = false, offenerDatumsWaehler = null;
    const produkteZurueck = () => ({ q: '', ingredient: '', page: 1, group: '', subgroup: '', all: false, recent: false });
    const zeigeAnsicht = view => { aktuelleAnsicht = view; };
    const ANSICHTEN = Object.fromEntries(['heute', 'recipes', 'products', 'stats'].map(view => [view, () => render(view)]));
    const fehler = error => { throw error; };
    const istAbgemeldet = () => false;
    const kontoSchluesselSetzen = async () => {};
    const api = async () => ({ id: 42 });
    const detail = async (id, { merken = true } = {}) => { if (merken) urlRezept(id); return render('detail'); };
    const swipeAnsicht = async ({ merken = true } = {}) => { if (merken) urlFuerDich(); return render('fuerdich'); };
    const formular = () => render('formular');
    ${navigation}
    ${startup}
  `, context);
  await context.ready;
  return { context, entries, rendered, dialogs,
    run: code => vm.runInContext(code, context),
    back: async () => { const result = context.__kostbarZurueck(); await settle(); return result; },
    get view() { return vm.runInContext('aktuelleAnsicht', context); },
    get depth() { return context.history.state.tiefe; },
    get params() { return context.location.searchParams; },
  };
}

test('Android Zurück durchläuft Produkt-Unterseiten, Tabwurzel und Heute vor Exit', async () => {
  const ui = await app('/?view=products&kat=milch&unter=kaese&seite=3');
  assert.equal(ui.depth, 3);
  assert.equal(await ui.back(), 'zurueck');
  assert.equal(ui.params.has('seite'), false);
  assert.equal(ui.params.get('unter'), 'kaese');
  await ui.back();
  assert.equal(ui.params.has('unter'), false);
  assert.equal(ui.params.get('kat'), 'milch');
  await ui.back();
  assert.equal(ui.depth, 0);
  assert.equal(ui.view, 'products');
  await ui.back();
  assert.equal(ui.view, 'heute');
  assert.equal(await ui.back(), 'exit');
});

test('Direkt geöffnetes Rezept führt über Kategorie und Rezepttab zurück', async () => {
  const ui = await app('/?view=recipes&rolle=mittag&rezept=42');
  assert.equal(ui.depth, 2);
  assert.equal(ui.rendered.at(-1), 'detail');
  await ui.back();
  assert.equal(ui.params.has('rezept'), false);
  assert.equal(ui.params.get('rolle'), 'mittag');
  await ui.back();
  assert.equal(ui.params.has('rolle'), false);
  assert.equal(ui.depth, 0);
  assert.equal(ui.view, 'recipes');
});

test('Direkt geöffnetes neues Rezept rendert die Rezeptliste hinter dem Editor', async () => {
  const ui = await app('/?view=recipes&formular=neu');
  assert.deepEqual(ui.rendered, ['recipes', 'formular']);
  assert.equal(ui.view, 'recipes');
});

test('Tabwechsel aus Unterseite verwirft ihre Ebenen und führt zur neuen Tabwurzel', async () => {
  const ui = await app('/?view=products&kat=milch&unter=kaese');
  ui.run("tabWechseln('stats')");
  await settle();
  assert.equal(ui.depth, 0);
  assert.equal(ui.view, 'stats');
  assert.equal(ui.params.has('kat'), false);
  await ui.back();
  assert.equal(ui.view, 'heute');
});

test('Verschachtelte Dialoge schließen einzeln und erhalten die Unterseite', async () => {
  const ui = await app('/?view=recipes&rezept=42');
  for (let level = 0; level < 2; level += 1) {
    const dialog = { open: true, dataset: { history: '1' }, dispatchEvent: () => true, close() { this.open = false; } };
    ui.dialogs.push(dialog);
    ui.run("history.pushState({ dialog: true, tiefe: tiefeJetzt() + 1 }, '')");
  }
  await ui.back();
  assert.equal(ui.dialogs[0].open, true);
  assert.equal(ui.dialogs[1].open, false);
  assert.equal(ui.params.get('rezept'), '42');
  await ui.back();
  assert.equal(ui.dialogs[0].open, false);
  assert.equal(ui.depth, 1);
  assert.equal(ui.params.get('rezept'), '42');
});

test('Rechtstext über Menü schließt bei Zurück nur den Rechtstext', async () => {
  const ui = await app();
  ui.run("let menuClosed = false; offenesHomeMenue = { schliessen: () => { menuClosed = true; } }; history.pushState({overlay: 'menue', tiefe: 1}, '')");
  const dialog = { open: true, legal: true, dataset: {}, classList: { contains: () => true }, close() { this.open = false; } };
  ui.dialogs.push(dialog);
  ui.run("history.pushState({recht: 'datenschutz', tiefe: 2}, '')");
  await ui.back();
  assert.equal(dialog.open, false);
  assert.equal(ui.run('menuClosed'), false);
  assert.equal(ui.depth, 1);
});

test('Menüaktion öffnet den Dialog nach dem Entfernen des Menüeintrags', async () => {
  const ui = await app();
  ui.run("history.pushState({overlay: 'menue', tiefe: 1}, ''); overlayRueckkehr = () => history.pushState({dialog: true, tiefe: tiefeJetzt() + 1}, ''); history.back()");
  await settle();
  assert.equal(ui.context.history.state.dialog, true);
  assert.equal(ui.depth, 1);
  assert.equal(ui.run('overlayRueckkehr'), false);
});

test('Ein Dialog ohne History wird geschlossen ohne die Eltern-Ebene zu verbrauchen', async () => {
  const ui = await app('/?view=recipes&rezept=42');
  const dialog = { open: true, dataset: {}, classList: { contains: () => false }, dispatchEvent: () => true, close() { this.open = false; } };
  ui.dialogs.push(dialog);
  await ui.back();
  assert.equal(dialog.open, false);
  assert.equal(ui.depth, 1);
  assert.equal(ui.params.get('rezept'), '42');
});

test('Tabklick während Menü-Schließen wartet auf dessen History-Schritt', async () => {
  const ui = await app('/?view=products&kat=milch');
  ui.run("history.pushState({overlay: 'menue', tiefe: tiefeJetzt() + 1}, ''); overlayRueckkehr = true; history.back(); tabWechseln('stats')");
  await settle();
  assert.equal(ui.view, 'stats');
  assert.equal(ui.depth, 0);
  assert.equal(ui.params.has('kat'), false);
  await ui.back();
  assert.equal(ui.view, 'heute');
});

test('Native Zurück delegiert an die Seite und beendet Heute ohne Doppeldruck', async () => {
  const activity = await readFile(new URL('../android/app/src/main/java/de/kostbar/app/MainActivity.java', import.meta.url), 'utf8');
  assert.match(activity, /window\.__kostbarZurueck\(\)/);
  assert.doesNotMatch(activity, /EXIT_FENSTER|letzterHomeDruck|homeZurueck/);
  const ui = await app();
  assert.equal(await ui.back(), 'exit');
});

test('Ein gesperrter Importdialog erhält bei Zurück seinen History-Eintrag', async () => {
  const ui = await app();
  const dialog = { open: true, dataset: { history: '1' }, dispatchEvent: () => false, close() { this.open = false; } };
  ui.dialogs.push(dialog);
  ui.run("history.pushState({dialog: true, tiefe: 1}, '')");
  await ui.back();
  assert.equal(dialog.open, true);
  assert.equal(ui.depth, 1);
  assert.equal(ui.context.history.state.dialog, true);
  assert.equal(ui.run('dialogAbbruchRueckkehr'), false);
});

test('Tabwechsel mit offenem Menü schließt Overlays und setzt tabZiel zurück', async () => {
  const ui = await app('/?view=products&kat=milch');
  ui.run("let menuClosed = false; offenesHomeMenue = { schliessen: () => { menuClosed = true; offenesHomeMenue = null; } }; history.pushState({overlay: 'menue', tiefe: tiefeJetzt() + 1}, ''); tabWechseln('stats')");
  await settle();
  assert.equal(ui.view, 'stats');
  assert.equal(ui.depth, 0);
  assert.equal(ui.run('menuClosed'), true);
  assert.equal(ui.run('tabZiel'), null);
  assert.equal(await ui.back(), 'zurueck');
  assert.equal(ui.view, 'heute');
});

test('Lebensmittel-Barcode, Foto, manuelle Erfassung und Portion führen erst zur Suche zurück', async () => {
  const foodDialog = source.slice(source.indexOf('function lebensmittelDialog('), source.indexOf('// Markdown darf im Feld stehen'));
  for (const mode of ['barcode', 'foto', 'manuell', 'portion']) {
    const elements = [];
    function element(tag, attrs = {}, ...children) {
      const handlers = new Map();
      const node = { tag, attrs, children: children.flat(), ...attrs,
        addEventListener: (name, handler) => handlers.set(name, handler),
        append(...next) { this.children.push(...next.flat()); },
        replaceChildren(...next) { this.children = next.flat(); },
        focus() {},
        click() { (handlers.get('click') ?? attrs.onclick)?.({}); },
        dispatchEvent(event) { handlers.get(event.type)?.(event); return !event.defaultPrevented; },
        querySelector(name) {
          for (const child of this.children) {
            if (child?.tag === name) return child;
            const nested = child?.querySelector?.(name);
            if (nested) return nested;
          }
          return null;
        },
      };
      elements.push(node);
      return node;
    }
    let dialog;
    let content;
    const context = vm.createContext({ Event, Number, Object, String,
      todayIso: () => '2026-11-29', formatDate: date => date, dez: String,
      ROLLEN_LANG: { snack: 'Snack' }, PORTIONS_EINHEITEN: { g: 'g', portion: 'Portion' },
      LEBENSMITTEL_TYPEN: { product: 'Produkt' }, portionsEinheiten: () => ['g'],
      el: element, mountPhotoCapture() {},
      api: async () => ({ items: [{ type: 'product', source_id: '123', title: 'Quark', nutrition: { kcal: 70 } }] }),
      dialogOeffnen: body => { content = body; dialog = element('dialog'); return dialog; },
    });
    vm.runInContext(foodDialog, context);
    context.lebensmittelDialog({ modus: mode === 'portion' ? 'suche' : mode, query: mode === 'portion' ? 'Quark' : '' });
    await settle();
    if (mode === 'portion') elements.find(node => node.attrs.class === 'v3-treffer').click();
    const back = new Event('cancel', { cancelable: true });
    assert.equal(dialog.dispatchEvent(back), false, `${mode} bleibt im Dialog`);
    assert.equal(content.children[0].tag, 'h2', `${mode} kehrt zur Suchansicht zurück`);
    assert.equal(elements.find(node => node.attrs.class === 'v3-portion').hidden, true);
    assert.equal(dialog.dispatchEvent(new Event('cancel', { cancelable: true })), true, 'erst auf der Suche darf der Dialog zu');
  }
});

test('Nachtrag, Tab-Rückkehr und Orb bleiben beim gewählten Kalendertag', () => {
  assert.match(source, /function produktDialog\(p, date = angezeigtesDatum\)/);
  assert.match(source, /function produktMengeDialog\(p, onFertig, date = angezeigtesDatum\)/);
  assert.match(source, /date, status: 'eaten', role: rolleFuer\(unit\)/);
  assert.match(source, /heute: \(\) => heute\(\{ date: angezeigtesDatum \}\)/);
  assert.match(source, /kiKopfKnopf\(date, aktualisieren, \{ ist: model\.totals\?\.kcal \?\? 0, ziel: model\.targets\?\.kcal \?\? 0 \}\)/);
  assert.match(source, /const orbWerteLaden = async \(\) =>/);
});

test('Rezepte-Suche baut den Kopf nur einmal und tauscht nur die Trefferliste', () => {
  const rezepte = source.slice(source.indexOf('async function liste('), source.indexOf('// Die Rezept-API liefert'));
  assert.match(rezepte, /const inhaltHost = el\('div', \{ class: 'rezept-inhalt' \}\)/);
  assert.match(rezepte, /inhaltHost\.replaceChildren\(/);
  assert.equal((rezepte.match(/main\.replaceChildren\(/g) ?? []).length, 1,
    'Suchfeld und Kopf dürfen beim Tippen nicht neu aufgebaut werden');
});

test('Rezept-Detail öffnet den Portionsdialog und trägt die Auswahl ein', () => {
  const detail = source.slice(source.indexOf('async function detail('), source.indexOf('  // Handyfotos sind oft 4–8 MB'));
  assert.match(detail, /'Bearbeiten'[\s\S]*?'Löschen'[\s\S]*?'Hinzufügen'/);
  assert.match(detail, /rezeptMengeDialog\(r, p\)/);
  const dialog = source.slice(source.indexOf('function rezeptMengeDialog('), source.indexOf('function produktMengeDialog('));
  assert.match(dialog, /source_type: 'recipe'/);
  assert.match(dialog, /unit: 'portion'/);
  assert.match(dialog, /amount: portionen/);
  assert.match(dialog, /date: angezeigtesDatum/);
});

test('Auch die Chat-Knöpfe in Rezepte, Produkte und Statistik nehmen den gewählten Tag', () => {
  assert.doesNotMatch(source, /kiKopfKnopf\(todayIso\(\)\)/);
  assert.equal((source.match(/kiKopfKnopf\(angezeigtesDatum\)/g) ?? []).length, 3);
});

test('Datum im Header setzt auf anderen Tabs nur den Tag', () => {
  assert.match(source, /function datumWaehlen\(iso\)/);
  assert.match(source, /angezeigtesDatum = iso;/);
  assert.match(source, /if \(aktuelleAnsicht === 'heute'\)/);
  assert.match(source, /knopf\.querySelector\('strong'\)\?\.replaceChildren\(text\)/);
});

test('Heute im Kalender springt zurück auf Home', () => {
  assert.match(source, /function heuteHeute\(\)/);
  assert.match(source, /else \{\n    tabAnzeigen\('heute'\);/);
  assert.match(source, /if \(onHeute\) onHeute\(\);/);
});

test('Alle Tab-Kopfzeilen zeigen das gewählte Datum', () => {
  assert.equal((source.match(/\{ datum: angezeigtesDatum \}/g) ?? []).length, 3);
  assert.match(kopfzeileSource, /onPick: iso => \{ if \(iso\) d\.datumWaehlen\(iso\); \}/);
  assert.match(kopfzeileSource, /onHeute: \(\) => d\.heuteHeute\(\)/);
});

test('Erfolgreiche Schreibvorgänge melden der sichtbaren Ansicht ein Hintergrund-Update', () => {
  assert.match(source, /kostbar-daten-geaendert/);
  assert.match(source, /art === 'tagebuch' && aktuelleAnsicht === 'heute'/);
  assert.match(source, /art === 'produkt' && aktuelleAnsicht === 'products'/);
});
