// Fokussierte Tests für die einbettbaren Ansichten „Heute“ und „Statistik“.
// Kein Browser, kein Build: ein kleiner DOM-Stub trägt nur die vom Modul genutzten Knoten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MEALS, MEAL_DISTRIBUTION, MACRO_DISTRIBUTION, TARGET_NUTRIENTS, PERIODS, TARGET_TOLERANCE,
  formatNumber, formatKcal, formatGrams, formatPercent, formatDate,
  normalizeMealKey, normalizeDiary, normalizeStats, periodLabel,
  lineChartGeometry, buildLineChart, sparklineGeometry, buildSparkline,
  barGeometry, buildBars, donutGeometry, buildDonutChart, macroTargetGeometry, buildMacroTargetChart, renderToday, renderStats,
} from '../public/nutrition-view.js';

class FakeText {
  constructor(text) { this.nodeType = 3; this._text = String(text); this.children = []; }
  get textContent() { return this._text; }
  set textContent(value) { this._text = String(value); }
}

class FakeNode {
  constructor(document, tag, namespaceURI = null) {
    this.ownerDocument = document;
    this.nodeType = 1;
    this.tagName = String(tag);
    this.namespaceURI = namespaceURI;
    this.attributes = {};
    this.style = { setProperty(name, value) { this[name] = String(value); }, getPropertyValue(name) { return this[name] ?? ''; } };
    const klassen = () => new Set(this.className.split(/\s+/).filter(Boolean));
    this.classList = {
      add(...namen) { const liste = klassen(); namen.forEach((n) => liste.add(n)); this.className = [...liste].join(' '); },
      remove(...namen) { const liste = klassen(); namen.forEach((n) => liste.delete(n)); this.className = [...liste].join(' '); },
      contains: (name) => klassen().has(name),
      toggle(name, force) {
        const liste = klassen();
        const an = force === undefined ? !liste.has(name) : Boolean(force);
        if (an) liste.add(name); else liste.delete(name);
        this.className = [...liste].join(' ');
        return an;
      },
    };
    this.dataset = {};
    this.className = '';
    this.children = [];
    this.listeners = new Map();
    this._text = '';
    this.disabled = false;
    this.value = '';
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = []; this._text = ''; this.children.push(...nodes); }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === 'class') this.className = String(value);
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[key] = String(value);
    }
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) {
    delete this.attributes[name];
    if (name === 'class') this.className = '';
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }
  dispatch(type, event = {}) {
    const listeners = this.listeners.get(type) ?? [];
    return Promise.all(listeners.map((listener) => listener({ preventDefault() {}, target: this, ...event })));
  }
  matches(selector) {
    const text = String(selector).trim();
    if (text.startsWith('.')) return this.className.split(/\s+/).filter(Boolean).includes(text.slice(1));
    return this.tagName.toLowerCase() === text.toLowerCase();
  }
  querySelectorAll(selector) {
    return findAll(this, (node) => node.matches(selector));
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  get textContent() {
    return this._text + this.children.map((child) => child.textContent ?? '').join('');
  }
  set textContent(value) { this._text = String(value); this.children = []; }
}

class FakeDocument {
  constructor() {
    this.body = new FakeNode(this, 'body');
    this.listeners = new Map();
  }
  createElement(tag) { return new FakeNode(this, tag); }
  createElementNS(namespaceURI, tag) { return new FakeNode(this, tag, namespaceURI); }
  createTextNode(text) { return new FakeText(text); }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }
  querySelector(selector) { return this.body.querySelector(selector); }
  querySelectorAll(selector) { return this.body.querySelectorAll(selector); }
}

function makeContainer() {
  const document = new FakeDocument();
  const container = new FakeNode(document, 'div');
  return { document, container };
}

function walk(node, visit) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function findAll(root, predicate) {
  const found = [];
  walk(root, (node) => { if (node.nodeType === 1 && predicate(node)) found.push(node); });
  return found;
}

function byLabel(root, labelPart) {
  return findAll(root, (node) => (node.attributes['aria-label'] ?? '').includes(labelPart))[0];
}

function byText(root, text, tagName = null) {
  return findAll(root, (node) => node.textContent.trim() === text && (!tagName || node.tagName === tagName))[0];
}

async function waitFor(predicate, message = 'Bedingung wurde nicht rechtzeitig erfüllt') {
  for (let i = 0; i < 100; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail(message);
}

test('Exporte: Ansichten, Formatter und Chartfunktionen sind vorhanden', () => {
  assert.equal(typeof renderToday, 'function');
  assert.equal(typeof renderStats, 'function');
  for (const fn of [formatNumber, formatKcal, formatGrams, formatPercent, formatDate, normalizeDiary, normalizeStats,
    lineChartGeometry, buildLineChart, sparklineGeometry, buildSparkline, barGeometry, buildBars, donutGeometry, buildDonutChart,
    macroTargetGeometry, buildMacroTargetChart]) {
    assert.equal(typeof fn, 'function');
  }
  assert.deepEqual(MEALS.map((meal) => meal.key), ['fruehstueck', 'mittag', 'abend', 'snack']);
  assert.deepEqual(PERIODS.map((period) => period.label), ['7 Tage', '30 Tage', '90 Tage', '1 Jahr']);
});

test('Formatter: deutsche Zahlen, kcal, Gramm, Prozent und Datum', () => {
  assert.equal(formatNumber(1234.6), '1.235');
  assert.equal(formatNumber(1234.6, 1), '1.234,6');
  assert.equal(formatKcal(1234.6), '1.235 kcal');
  assert.equal(formatKcal(120, { estimated: true }), '≈ 120 kcal');
  assert.equal(formatGrams(12.4), '12 g');
  assert.equal(formatGrams(12.5), '13 g');
  assert.equal(formatPercent(TARGET_TOLERANCE), '10 %');
  assert.equal(formatDate('2026-11-20'), '20.11.2026');
  assert.match(formatDate('2026-11-20', { weekday: true }), /20\.11\.2026/);
  assert.equal(formatDate('kein-datum'), 'kein-datum');
  assert.equal(periodLabel('90d'), '90 Tage');
});

test('Tagebuch normalisieren: Einträge, Summen, Ziele und Restwerte', () => {
  const model = normalizeDiary({
    date: '2026-11-20',
    entries: [
      { id: 1, title: 'Haferbrei', meal: 'breakfast', portion: '1 Schale', kcal: 420, carbs: 58, protein: 18, fat: 11, time: '2026-11-20T07:30:00Z' },
      { id: 2, title: 'Apfel', role: 'snack', kcal: 80, carbs: 14, protein: 0.4, fat: 0.2, estimated: true },
    ],
    targets: { kcal: 2000, carbs: 220, protein: 95, fat: 70 },
  }, { date: '2026-11-20' });
  assert.equal(model.date, '2026-11-20');
  assert.equal(model.entries.length, 2);
  assert.equal(model.entries[0].meal, 'fruehstueck');
  assert.equal(model.entries[0].time, '07:30');
  assert.equal(model.entries[1].estimated, true);
  assert.equal(model.totals.kcal, 500);
  assert.equal(model.totals.carbs, 72);
  assert.equal(model.remaining.kcal, 1500);
  assert.equal(model.remaining.carbs, 148);
  assert.equal(model.groups.find((group) => group.key === 'fruehstueck').entries.length, 1);
  assert.equal(normalizeMealKey('Frühstück'), 'fruehstueck');
  assert.equal(normalizeMealKey('Dinner'), 'abend');
  assert.equal(normalizeMealKey('unbekannt'), 'unbekannt');
});

test('Statistik normalisieren: Tageswerte, Aggregate und Zieltreffer', () => {
  const model = normalizeStats({
    period: 'week',
    days: [
      { date: '2026-11-18', kcal: 1900, carbs: 210, protein: 90, fat: 60, target_kcal: 2000, has_data: true },
      { date: '2026-11-19', kcal: 2600, carbs: 300, protein: 110, fat: 95, target_kcal: 2000, has_data: true },
      { date: '2026-11-20', kcal: 0, carbs: 0, protein: 0, fat: 0, target_kcal: 2000, has_data: false },
    ],
  }, { period: 'week', end: '2026-11-20' });
  assert.equal(model.period, 'week');
  assert.equal(model.days.length, 3);
  assert.equal(model.daysWithData, 2);
  assert.equal(model.aggregate.avg_kcal, 2250);
  assert.equal(model.aggregate.avg_carbs, 255);
  assert.equal(model.targetDays, 2);
  assert.equal(model.targetHits, 1);
  assert.equal(model.enoughDays, false);
  assert.equal(model.empty, false);
  assert.equal(model.targetKcal, 2000);
  assert.equal(model.macroDistribution.length, 3);
  assert.deepEqual(model.macroDistribution.map((item) => item.label), ['Kohlenhydrate', 'Eiweiß', 'Fett']);
  assert.ok(model.macroDistribution.every((item) => item.percent > 0));
  assert.equal(model.mealDistribution.length, 6);
});

test('SVG-Liniendiagramm: Rolle, Titel, Pfad, Ziel und Achsen', () => {
  const svg = buildLineChart([
    { date: '2026-11-18', kcal: 1800, has_data: true },
    { date: '2026-11-19', kcal: 2100, has_data: true },
    { date: '2026-11-20', kcal: 1950, has_data: true },
  ], { target: 2000, id: 'chart-test' });
  assert.match(svg, /^<svg /);
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-labelledby="chart-test-title"/);
  assert.match(svg, /<title id="chart-test-title">/);
  assert.match(svg, /class="nv-trend" d="M/);
  assert.match(svg, /class="nv-target"/);
  assert.match(svg, /class="nv-daten-bar"/);
  assert.match(svg, /20\.11\.2026/);
  assert.equal((svg.match(/class="nv-daten-bar/g) ?? []).length, 3);
  assert.match(buildLineChart([], { id: 'empty' }), /Noch keine Daten/);

  const gapped = lineChartGeometry([
    { date: '2026-11-18', kcal: 1800, has_data: true },
    { date: '2026-11-19', kcal: 0, has_data: false },
    { date: '2026-11-20', kcal: 1950, has_data: true },
  ], { target: 2000 });
  assert.equal(gapped.points.length, 2);
  assert.equal(gapped.segments.filter((segment) => segment.length).length, 2);
  assert.equal((gapped.path.match(/M/g) ?? []).length, 2);
});

test('SVG-Sparkline und Balken: erzeugen Pfade bzw. Rechtecke', () => {
  const spark = buildSparkline([120, 180, 150, 200], { id: 'spark', label: 'Kohlenhydrate' });
  assert.match(spark, /role="img"/);
  assert.match(spark, /class="nv-spark-line" d="M/);
  assert.match(spark, /class="nv-spark-area"/);
  assert.equal((spark.match(/class="nv-dot"/g) ?? []).length, 1);
  assert.match(buildSparkline([], { id: 'spark-empty' }), /keine Daten/);

  const bars = buildBars([20, 40, 10], { id: 'bars' });
  assert.match(bars, /role="img"/);
  assert.equal((bars.match(/class="nv-bar"/g) ?? []).length, 3);
  const geometry = barGeometry([20, 40, 10], { width: 100, height: 40 });
  assert.equal(geometry.bars.length, 3);
  assert.ok(geometry.bars[1].height > geometry.bars[2].height);
  assert.match(buildBars([], { id: 'bars-empty' }), /keine Daten/);
});

test('SVG-Tortendiagramm: Segmente, Offsets, Legendenwerte und leere Verteilung', () => {
  assert.deepEqual(MACRO_DISTRIBUTION.map((item) => item.key), ['carbs', 'protein', 'fat']);
  assert.deepEqual(MEAL_DISTRIBUTION.map((item) => item.label), ['Frühstück', 'Mittag', 'Abend', 'Zwischendurch', 'Getränke', 'Dessert']);
  const geometry = donutGeometry([
    { key: 'carbs', label: 'Kohlenhydrate', value: 50, tone: 0 },
    { key: 'protein', label: 'Eiweiß', value: 25, tone: 1 },
    { key: 'fat', label: 'Fett', value: 25, tone: 2 },
  ], { centerValue: '1.800 kcal', centerLabel: 'Ø Energie' });
  assert.equal(geometry.total, 100);
  assert.equal(geometry.slices.length, 3);
  assert.deepEqual(geometry.slices.map((slice) => slice.percent), [50, 25, 25]);
  assert.deepEqual(geometry.slices.map((slice) => slice.dashOffset), [0, -50, -75]);
  const svg = buildDonutChart(geometry.slices, { id: 'donut-test', centerValue: '1.800 kcal', centerLabel: 'Ø Energie' });
  assert.match(svg, /role="img"/);
  assert.match(svg, /aria-labelledby="donut-test-title"/);
  assert.equal((svg.match(/class="nv-donut-seg/g) ?? []).length, 3);
  assert.match(svg, /nv-tone-2/);
  assert.match(svg, /1\.800 kcal/);
  assert.match(buildDonutChart([], { id: 'donut-empty' }), /keine Daten/);
  assert.equal(donutGeometry([]).empty, true);
});

test('Ziel-/Ist-Torte: vier Werte, Außenring und Innenfüllung nach Vorgabe', () => {
  assert.deepEqual(TARGET_NUTRIENTS.map((item) => item.key), ['carbs', 'protein', 'fat', 'fiber']);
  const geometry = macroTargetGeometry([
    { key: 'carbs', label: 'Kohlenhydrate', actual: 100, target: 200, tone: 0 },
    { key: 'protein', label: 'Eiweiß', actual: 90, target: 90, tone: 1 },
    { key: 'fat', label: 'Fett', actual: 30, target: 60, tone: 2 },
    { key: 'fiber', label: 'Ballaststoffe', actual: 12, target: 30, tone: 3 },
  ], { centerValue: '1.800', centerLabel: 'kcal Ø', centerSubtext: 'Ziel 2.000 kcal' });
  assert.equal(geometry.sectors.length, 4);
  assert.deepEqual(geometry.sectors.map((item) => item.ratio), [0.5, 1, 0.5, 0.4]);
  assert.ok(geometry.sectors.every((item) => item.targetPath && item.trackPath));
  assert.ok(geometry.sectors.every((item) => item.fillPath));
  const svg = buildMacroTargetChart(geometry.sectors, { id: 'target-pie', centerValue: '1.800', centerLabel: 'kcal Ø', centerSubtext: 'Ziel 2.000 kcal' });
  assert.match(svg, /role="img"/);
  assert.equal((svg.match(/class="nv-target-outer/g) ?? []).length, 4);
  assert.equal((svg.match(/class="nv-target-fill/g) ?? []).length, 4);
  assert.match(svg, /1\.800/);
  assert.match(svg, /Ziel 2\.000 kcal/);
});

test('SVG-Texte werden maskiert', () => {
  const svg = buildLineChart([{ date: '<b>', kcal: 100, has_data: true }], { id: 'escape' });
  assert.match(svg, /&lt;b&gt;/);
  assert.doesNotMatch(svg, /<b>/);
});

test('renderToday: Budget, Einnahmen, Rest, Mahlzeit, Suche, Hinzufügen und Löschen', async () => {
  const { container } = makeContainer();
  let deleted = null;
  let added = null;
  let searched = null;
  const calls = [];
  const diary = {
    date: '2026-11-20',
    entries: [{ id: 7, title: 'Haferbrei', meal: 'fruehstueck', portion: '1 Schale', kcal: 420, carbs: 58, protein: 18, fat: 11 }],
    targets: { kcal: 2000, carbs: 220, protein: 95, fat: 70 },
  };
  const model = await renderToday(container, {
    date: '2026-11-20',
    request: async (path) => { calls.push(path); return structuredClone(diary); },
    onAdd: (payload) => { added = payload; },
    onSearch: (payload) => { searched = payload; },
    onDelete: async ({ entry }) => { deleted = entry.id; },
  });

  assert.equal(calls[0], '/api/diary?date=2026-11-20');
  assert.equal(model.totals.kcal, 420);
  assert.match(container.textContent, /Heute/);
  assert.match(container.textContent, /Budget/);
  assert.match(container.textContent, /Einnahmen/);
  assert.match(container.textContent, /Rest/);
  assert.match(container.textContent, /Frühstück/);
  assert.match(container.textContent, /Haferbrei/);

  const add = byLabel(container, 'Zu Frühstück hinzufügen');
  assert.ok(add);
  await add.dispatch('click');
  assert.deepEqual(added, { date: '2026-11-20', meal: 'fruehstueck' });

  const input = findAll(container, (node) => node.tagName === 'input' && node.attributes.type === 'search')[0];
  assert.ok(input);
  input.value = 'Apfel';
  const form = findAll(container, (node) => node.tagName === 'form')[0];
  await form.dispatch('submit');
  assert.deepEqual(searched, { date: '2026-11-20', meal: null, query: 'Apfel' });

  const remove = byLabel(container, 'löschen');
  assert.ok(remove);
  await remove.dispatch('click');
  assert.equal(deleted, 7);
  assert.equal(findAll(container, (node) => node.className === 'nv-entry-title').length, 0);
  assert.match(container.textContent, /gelöscht/);
});

test('renderToday: leerer Zustand und Fehlerzustand', async () => {
  const { container } = makeContainer();
  const model = await renderToday(container, {
    date: '2026-11-20',
    request: async () => ({ date: '2026-11-20', entries: [], targets: { kcal: 2000, carbs: 220, protein: 95, fat: 70 } }),
    onAdd: () => {},
  });
  assert.equal(model.entries.length, 0);
  assert.match(container.textContent, /Noch nichts eingetragen/);

  const { container: broken } = makeContainer();
  const failed = await renderToday(broken, { date: '2026-11-20', request: async () => { throw new Error('Server kaputt'); } });
  assert.equal(failed, null);
  assert.match(broken.textContent, /Server kaputt/);
  assert.match(broken.textContent, /Erneut versuchen/);
});

test('renderStats: vier Zeiträume, Diagramm, Zieltreffer und Periodenwechsel', async () => {
  const { container } = makeContainer();
  const calls = [];
  let changed = null;
  const stats = {
    period: 'week',
    macros_share: { carbs: 46.7, protein: 20.4, fat: 32.9 },
    by_role: {
      fruehstueck: { kcal: 2100 }, mittag: { kcal: 2600 }, abend: { kcal: 2100 },
      snack: { kcal: 950 }, getraenk: { kcal: 50 }, dessert: { kcal: 200 },
    },
    aggregate: { avg_kcal: 1950, avg_carbs: 210, avg_protein: 92, avg_fat: 66, avg_fiber: 24, avg_sugar: 18, target_hits: 3, target_days: 5, days_with_data: 5 },
    targets: { kcal: 2000, carbs: 220, protein: 95, fat: 70, fiber: 30, sugar_free: 25 },
    days: [
      { date: '2026-11-16', kcal: 1900, carbs: 200, protein: 90, fat: 62, fiber: 22, sugar: 16, target_kcal: 2000, has_data: true },
      { date: '2026-11-17', kcal: 2100, carbs: 225, protein: 94, fat: 70, fiber: 25, sugar: 20, target_kcal: 2000, has_data: true },
      { date: '2026-11-18', kcal: 1850, carbs: 195, protein: 88, fat: 60, fiber: 23, sugar: 17, target_kcal: 2000, has_data: true },
      { date: '2026-11-19', kcal: 2000, carbs: 215, protein: 96, fat: 68, fiber: 26, sugar: 19, target_kcal: 2000, has_data: true },
      { date: '2026-11-20', kcal: 1900, carbs: 215, protein: 92, fat: 66, fiber: 24, sugar: 18, target_kcal: 2000, has_data: true },
    ],
  };
  const model = await renderStats(container, {
    period: 'week',
    end: '2026-11-20',
    request: async (path) => { calls.push(path); return structuredClone(stats); },
    onPeriodChange: (payload) => { changed = payload; },
  });

  const statsCalls = calls.filter((pfad) => pfad.startsWith('/api/stats'));
  assert.match(statsCalls[0], /^\/api\/stats\?period=week&end=2026-11-20/);
  assert.equal(model.daysWithData, 5);
  assert.match(container.textContent, /Statistik/);
  assert.match(container.textContent, /Wasser/);
  assert.match(container.textContent, /Ballaststoffe/);
  assert.match(container.textContent, /Zucker/);
  assert.match(container.textContent, /Kalorienverlauf/);
  assert.doesNotMatch(container.textContent, /Makroverteilung/);
  assert.doesNotMatch(container.textContent, /Kalorien nach Mahlzeit/);
  assert.equal(findAll(container, (node) => node.className.includes('nv-macro-card')).length, 0);
  assert.match(container.textContent, /Werte als Tabelle/);

  const periodButtons = findAll(container, (node) => node.tagName === 'button' && node.className.includes('nv-periode-knopf'));
  assert.equal(periodButtons.length, 4, 'Zeitraum-Auswahl vorhanden');
  assert.deepEqual(periodButtons.map((button) => button.textContent), ['7 Tage', '30 Tage', '90 Tage', '1 Jahr']);
  const ninety = periodButtons.find((button) => button.textContent === '90 Tage');
  assert.ok(ninety, 'Zeitraum-Schaltfläche 90 Tage vorhanden');
  await ninety.dispatch('click');
  await waitFor(() => calls.filter((pfad) => pfad.startsWith('/api/stats')).length >= 2
    && /90 Tage · bis 20\.11\.2026/.test(container.textContent));
  assert.match(calls.filter((pfad) => pfad.startsWith('/api/stats'))[1], /^\/api\/stats\?period=90d&end=2026-11-20/);
  assert.deepEqual(changed, { period: '90d', end: '2026-11-20' });
  assert.equal(ninety.getAttribute('aria-current'), 'true');
  assert.equal(periodButtons[0].getAttribute('aria-current'), null);
  assert.match(container.textContent, /90 Tage · bis 20\.11\.2026/);
});

test('renderStats: leerer Zustand und ausreichend-Tage-Hinweis', async () => {
  const { container } = makeContainer();
  await renderStats(container, {
    period: 'month',
    end: '2026-11-20',
    request: async () => ({ period: 'month', days: [], aggregate: { days_with_data: 0 } }),
  });
  assert.match(container.textContent, /Noch keine Daten/);
  assert.match(container.textContent, /Noch keine Einträge/);

  const { container: sparse } = makeContainer();
  await renderStats(sparse, {
    period: 'week',
    end: '2026-11-20',
    minDays: 4,
    request: async () => ({
      period: 'week',
      days: [{ date: '2026-11-20', kcal: 2000, carbs: 220, protein: 95, fat: 70, target_kcal: 2000, has_data: true }],
    }),
  });
  assert.match(sparse.textContent, /mindestens 4/);
  assert.match(sparse.textContent, /aussagekräftiger/);
});

test('Kompatibilität mit dem Tagebuch-/Statistik-Antwortformat (series/totals/averages)', async () => {
  const { container } = makeContainer();
  const calls = [];
  const request = async (path) => {
    calls.push(path);
    if (path.startsWith('/api/stats')) {
      return {
        window: 'week',
        from: '2026-11-14',
        to: '2026-11-20',
        days: 7,
        days_logged: 2,
        averages: { per_day: { kcal: 1800, carbs: 200, protein: 90, fat: 60 } },
        series: [
          { date: '2026-11-19', entry_count: 2, totals: { kcal: 1600, carbs: 190, protein: 85, fat: 55 } },
          { date: '2026-11-20', entry_count: 1, totals: { kcal: 2000, carbs: 210, protein: 95, fat: 65 } },
        ],
      };
    }
    if (path.startsWith('/api/diary')) {
      return {
        date: '2026-11-20',
        targets: { kcal: 2000, carbs: 220, protein: 95, fat: 70 },
        totals: { kcal: 0, carbs: 0, protein: 0, fat: 0 },
        remaining: { kcal: 2000, carbs: 220, protein: 95, fat: 70 },
        entries: [],
      };
    }
    throw new Error('unerwarteter Pfad: ' + path);
  };

  const model = await renderStats(container, { period: 'week', end: '2026-11-20', request });
  assert.equal(model.days.length, 2);
  assert.equal(model.daysWithData, 2);
  assert.equal(model.aggregate.avg_kcal, 1800);
  assert.equal(model.aggregate.avg_carbs, 200);
  assert.equal(model.targetKcal, 2000);
  assert.equal(model.targetHits, 1);
  assert.equal(model.targetDays, 2);
  assert.match(container.textContent, /Wasser/);
  assert.match(container.textContent, /200 g \/ 220 g/);
  assert.equal(calls.filter((pfad) => pfad.startsWith('/api/stats')).length, 1);
  assert.ok(calls.includes('/api/diary?date=2026-11-20'));
});

test('Tagebuchformat: role, amount/unit und Getränk/Dessert werden angezeigt', async () => {
  const { container } = makeContainer();
  const model = await renderToday(container, {
    date: '2026-11-20',
    request: async () => ({
      date: '2026-11-20',
      targets: { kcal: 2000, carbs: 220, protein: 95, fat: 70 },
      totals: { kcal: 250, carbs: 30, protein: 5, fat: 4 },
      remaining: { kcal: 1750, carbs: 190, protein: 90, fat: 66 },
      entries: [
        { id: 11, role: 'dessert', title: 'Joghurt', amount: 150, unit: 'g', kcal: 150, carbs: 15, protein: 5, fat: 3, time: '20:00' },
        { id: 12, role: 'getraenk', title: 'Wasser', amount: 500, unit: 'ml', kcal: 0, carbs: 0, protein: 0, fat: 0 },
      ],
    }),
    onDelete: () => {},
  });
  assert.equal(model.entries[0].meal, 'dessert');
  assert.equal(model.entries[0].portion, '150 g');
  assert.equal(model.entries[1].meal, 'getraenk');
  assert.equal(model.entries[1].portion, '500 ml');
  assert.match(container.textContent, /Dessert/);
  assert.match(container.textContent, /Getränk/);
  assert.match(container.textContent, /150 g/);
});
