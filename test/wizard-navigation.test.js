import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/wizard.js', import.meta.url), 'utf8');
const handler = source.slice(source.indexOf("  dialog.addEventListener('cancel'"), source.indexOf('  document.body.append(dialog);'));
const backButton = source.slice(source.indexOf('  function zurueck() {'), source.indexOf('  async function speichern()'));

function wizard({ step = 0, speichert = false, ersteEinrichtung = false } = {}) {
  const dialog = Object.assign(new EventTarget(), { open: true, close() { this.open = false; } });
  const context = vm.createContext({ dialog, step, speichert, ersteEinrichtung, bauen() {} });
  vm.runInContext(`${backButton}\n${handler}`, context);
  return { dialog, context, back() {
    const event = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(event);
    return event;
  } };
}

test('Wizard Zurück geht genau einen Schritt und hält den Dialog offen', () => {
  const ui = wizard({ step: 3 });
  const event = ui.back();
  assert.equal(ui.context.step, 2);
  assert.equal(ui.dialog.open, true);
  assert.equal(event.defaultPrevented, true);
});

test('Wizard Zurück schließt erst auf der Wurzelebene eines vorhandenen Profils', () => {
  const ui = wizard({ step: 1 });
  ui.back();
  assert.equal(ui.context.step, 0);
  assert.equal(ui.dialog.open, true);
  const event = ui.back();
  assert.equal(ui.dialog.open, false);
  assert.equal(event.defaultPrevented, true);
});

test('Ersteinrichtung erlaubt vorherige Schritte und bleibt auf der Wurzel offen', () => {
  const ui = wizard({ step: 1, ersteEinrichtung: true });
  ui.back();
  assert.equal(ui.context.step, 0);
  ui.back();
  assert.equal(ui.dialog.open, true);
  assert.equal(ui.context.step, 0);
});

test('Laufendes Speichern blockiert Native-, Browser- und sichtbaren Zurückknopf', () => {
  const ui = wizard({ step: 3, speichert: true });
  assert.equal(ui.back().defaultPrevented, true);
  vm.runInContext('zurueck()', ui.context);
  assert.equal(ui.context.step, 3);
  assert.equal(ui.dialog.open, true);
});
