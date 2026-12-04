import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const quelle = await readFile(new URL('../public/widgets/glp1/index.js', import.meta.url), 'utf8');
const skript = quelle
  .replace(/^import .*$/gm, '')
  .replace('export const widget', 'const widget')
  + '\nglobalThis.testWidget = widget;';

async function kachelFuer(liste, date) {
  const werte = {};
  const punkte = [];
  const werteZeilen = [];
  const karte = {
    box: {},
    setWert: (wert) => { werte.wert = wert; },
    setChip: (chip) => { werte.chip = chip; },
    setVerlauf: (verlauf) => { punkte.push(...verlauf); },
    setWerte: (zeilen) => { werteZeilen.push(...zeilen); },
    setFuss: (fuss) => { werte.fuss = fuss; },
  };
  const context = vm.createContext({
    widgetKarte: () => karte,
    Number,
    String,
    Date,
    Math,
    wochenTage: (iso) => {
      const d = new Date(`${iso}T12:00:00`);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return Array.from({ length: 7 }, (_, i) => {
        const t = new Date(d);
        t.setDate(t.getDate() + i);
        const p = (n) => String(n).padStart(2, '0');
        return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
      });
    },
    globalThis: null,
  });
  context.globalThis = context;
  vm.runInContext(skript, context);
  const daten = {
    liste,
    einstellung: { product: 'semaglutid', rhythmus: 'woechentlich' },
    rhythmen: [{ key: 'woechentlich', tage: 7 }],
    praeparate: [{ key: 'semaglutid', name: 'Semaglutid (GLP-1)' }],
  };
  context.testWidget.render({ el: () => ({}), date, api: async () => daten });
  await new Promise(resolve => setImmediate(resolve));
  return { werte, punkte, werteZeilen };
}

test('Spritze setzt in einer neuen Woche alle Anzeigen auf Strich zurück', async () => {
  const ui = await kachelFuer([
    { id: 1, date: '2026-11-25', time: '08:00', product: 'semaglutid', dose: 1, unit: 'mg' },
  ], '2026-11-30');
  assert.equal(ui.werte.wert, '–');
  assert.equal(ui.werte.chip, '–');
  assert.deepEqual(ui.punkte, []);
  assert.deepEqual(JSON.parse(JSON.stringify(ui.werteZeilen)), [['–', 'pünktlich'], ['–', 'nächste']]);
  assert.match(ui.werte.fuss, /keine Injektion diese Woche/);
});

test('Spritze zeigt eine tatsächliche Dosis der laufenden Woche', async () => {
  const ui = await kachelFuer([
    { id: 1, date: '2026-11-25', time: '08:00', product: 'semaglutid', dose: 1, unit: 'mg' },
    { id: 2, date: '2026-11-30', time: '08:00', product: 'semaglutid', dose: 1, unit: 'mg' },
  ], '2026-11-30');
  assert.equal(ui.werte.wert, '1');
  assert.equal(ui.werte.chip, '1 mg');
  assert.ok(ui.punkte.length > 0);
  assert.match(ui.werte.fuss, /Semaglutid/);
});
