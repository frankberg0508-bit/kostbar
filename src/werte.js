// Ein einziges Lesewerkzeug für alle Werte-Listen.
// Kategorien stehen in `value_categories`; neue einfache Listen können dort mit
// source='value_entries' eingetragen werden, ohne einen neuen Tool-Handler.
// Es wird nie eine Tabelle aus dem Modell heraus ausgewählt: Quellen und Spalten
// kommen ausschließlich aus der Registry und werden vor dem Query validiert.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const IDENT = /^[a-z_][a-z0-9_]*$/i;
const MAX_STRING = 300;

const CORE = [
  {
    key: 'gewicht', label: 'Gewicht', source: 'weight_entries', date: 'date', time: null,
    user: 'user_id', fields: [
      { key: 'weight_kg', label: 'Gewicht kg' },
      { key: 'body_fat_pct', label: 'Körperfett %' },
      { key: 'note', label: 'Notiz' },
    ],
    defaultDays: 30, maxDays: 90, maxLimit: 50, sort: 10,
  },
  {
    key: 'wasser', label: 'Wasser', source: 'water_entries', date: 'date', time: null,
    user: 'user_id', fields: [{ key: 'ml', label: 'ml' }],
    defaultDays: 30, maxDays: 31, maxLimit: 50, sort: 20,
  },
  {
    key: 'blutzucker', label: 'Blutzucker', source: 'glucose_readings', date: 'measured_at', time: null,
    user: 'user_id', fields: [
      { key: 'mg_dl', label: 'mg/dl' },
      { key: 'unit', label: 'Einheit' },
      { key: 'occasion', label: 'Anlass' },
      { key: 'note', label: 'Notiz' },
      { key: 'meal_title', label: 'Mahlzeit' },
    ],
    defaultDays: 30, maxDays: 31, maxLimit: 50, sort: 30,
  },
  {
    key: 'spritzen', label: 'Spritzen', source: 'injections', date: 'date', time: 'time',
    user: null, fields: [
      { key: 'product', label: 'Präparat' },
      { key: 'dose', label: 'Dosis' },
      { key: 'unit', label: 'Einheit' },
      { key: 'note', label: 'Notiz' },
      { key: 'manual', label: 'Manuell' },
    ],
    defaultDays: 90, maxDays: 365, maxLimit: 50, sort: 40,
  },
  {
    key: 'schritte', label: 'Schritte', source: 'steps', date: 'date', time: null,
    user: null, fields: [
      { key: 'steps', label: 'Schritte' },
      { key: 'note', label: 'Notiz' },
    ],
    defaultDays: 30, maxDays: 90, maxLimit: 50, sort: 50,
  },
  {
    key: 'notizen', label: 'Notizen', source: 'day_notes', date: 'date', time: null,
    user: null, fields: [{ key: 'text', label: 'Notiz' }],
    defaultDays: 30, maxDays: 90, maxLimit: 50, sort: 60,
  },
  {
    key: 'supplements', label: 'Supplements', source: 'v_supplements', date: 'datum', time: null,
    user: null, fields: [
      { key: 'name', label: 'Präparat' },
      { key: 'genommen', label: 'Genommen' },
    ],
    defaultDays: 30, maxDays: 90, maxLimit: 50, sort: 65,
  },
  {
    key: 'tagebuch', label: 'Tagebuch', source: 'nutrition_entries', date: 'date', time: 'time',
    user: 'user_id', fields: [
      { key: 'role', label: 'Mahlzeit' },
      { key: 'title', label: 'Eintrag' },
      { key: 'amount', label: 'Menge' },
      { key: 'unit', label: 'Einheit' },
      { key: 'kcal', label: 'kcal' },
      { key: 'carbs', label: 'Kohlenhydrate' },
      { key: 'protein', label: 'Eiweiß' },
      { key: 'fat', label: 'Fett' },
    ],
    defaultDays: 30, maxDays: 31, maxLimit: 50, sort: 70,
  },
  {
    key: 'extras', label: 'Tagesextras', source: 'day_extras', date: 'date', time: null,
    user: 'user_id', fields: [
      { key: 'mode', label: 'Art' },
      { key: 'role', label: 'Mahlzeit' },
      { key: 'title', label: 'Eintrag' },
      { key: 'portion', label: 'Portion' },
      { key: 'kcal', label: 'kcal' },
      { key: 'carbs', label: 'Kohlenhydrate' },
      { key: 'protein', label: 'Eiweiß' },
      { key: 'fat', label: 'Fett' },
    ],
    defaultDays: 30, maxDays: 31, maxLimit: 50, sort: 80,
  },
];

const ERLAUBTE_QUELLEN = new Set(['v_supplements', ...CORE.map((k) => k.source), 'value_entries']);

const todayIso = (ctx = {}) => {
  if (ctx.today && DATE.test(ctx.today)) return ctx.today;
  return new Date().toISOString().slice(0, 10);
};
const dayMs = 86400000;
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * dayMs).toISOString().slice(0, 10);
const daysBetween = (von, bis) => Math.round((Date.parse(bis + 'T00:00:00Z') - Date.parse(von + 'T00:00:00Z')) / dayMs) + 1;

function gueltigesDatum(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

function quelleErlaubt(source) {
  return typeof source === 'string' && ERLAUBTE_QUELLEN.has(source) && IDENT.test(source);
}

function feldErlaubt(key) {
  return typeof key === 'string' && key !== 'values_json' && IDENT.test(key);
}

function kuerzen(value) {
  if (typeof value !== 'string') return { value, gekuerzt: false };
  if (value.length <= MAX_STRING) return { value, gekuerzt: false };
  return { value: `${value.slice(0, MAX_STRING - 1)}…`, gekuerzt: true };
}

// Legt Registry und generischen Speicher an und ergänzt fehlende Kernkategorien.
export function werteSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS value_categories (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      source TEXT NOT NULL,
      date_column TEXT NOT NULL,
      time_column TEXT,
      user_column TEXT,
      fields_json TEXT NOT NULL DEFAULT '[]',
      default_days INTEGER NOT NULL DEFAULT 30,
      max_days INTEGER NOT NULL DEFAULT 31,
      max_limit INTEGER NOT NULL DEFAULT 50,
      sort INTEGER NOT NULL DEFAULT 100
    );
    CREATE TABLE IF NOT EXISTS value_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      datum TEXT NOT NULL,
      values_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_value_entries_category_date ON value_entries(category, datum);
  `);
  // Die Supplement-Tabellen werden von supplements.js angelegt. Erst wenn sie
  // existieren, ist die normalisierte Sicht für werte_lesen verfügbar.
  try {
    db.exec(`CREATE VIEW IF NOT EXISTS v_supplements AS
      SELECT c.date AS datum, s.name AS name, c.genommen AS genommen
      FROM supplement_checks c JOIN supplements s ON s.id = c.supplement_id`);
  } catch { /* Supplements-Modul hat die Tabellen noch nicht angelegt */ }
  const insert = db.prepare(`INSERT OR IGNORE INTO value_categories
    (key,label,source,date_column,time_column,user_column,fields_json,default_days,max_days,max_limit,sort)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  for (const k of CORE) {
    insert.run(k.key, k.label, k.source, k.date, k.time, k.user, JSON.stringify(k.fields),
      k.defaultDays, k.maxDays, k.maxLimit, k.sort);
  }
}

function kategorien(db) {
  werteSchema(db);
  return db.prepare(`SELECT key,label,source,date_column,time_column,user_column,fields_json,
    default_days,max_days,max_limit,sort FROM value_categories ORDER BY sort, key`).all();
}

// Ohne Bereich werden die verfügbaren Kategorien geliefert. Mit Bereich wird
// ein inklusiver Datumsbereich gelesen; "letzter Montag" ist damit von=bis=Montag.
export function werteLesen(db, args = {}, ctx = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const liste = kategorien(db);
  const bereich = typeof a.bereich === 'string' ? a.bereich.trim() : '';
  if (!bereich) {
    return { bereiche: liste.map((k) => ({ key: k.key, label: k.label })) };
  }
  const k = liste.find((row) => row.key === bereich);
  if (!k) {
    return { fehler: `Unbekannte Kategorie: ${bereich}`, bereiche: liste.map((row) => row.key) };
  }
  if (!quelleErlaubt(k.source)) return { fehler: `Kategorie ${bereich} hat eine ungültige Quelle.` };

  const bis = a.bis == null || a.bis === '' ? todayIso(ctx) : String(a.bis);
  const von = a.von == null || a.von === '' ? addDays(bis, -(Number(k.default_days) || 30) + 1) : String(a.von);
  if (!gueltigesDatum(von) || !gueltigesDatum(bis)) {
    return { fehler: 'Datum als JJJJ-MM-TT erwarten.', von, bis };
  }
  if (von > bis) return { fehler: 'von darf nicht nach bis liegen.', von, bis };
  const tage = daysBetween(von, bis);
  if (tage > (Number(k.max_days) || 31)) {
    return { fehler: `Zeitraum zu groß: höchstens ${k.max_days} Tage für ${k.label}.`, von, bis };
  }
  const limit = Math.max(1, Math.min(Number(k.max_limit) || 50, Number.isInteger(a.limit) ? a.limit : 50));
  const fields = (() => {
    try {
      const raw = JSON.parse(k.fields_json);
      return Array.isArray(raw) ? raw.filter((f) => f && feldErlaubt(f.key)) : [];
    } catch { return []; }
  })();

  try {
    if (k.source === 'value_entries') {
      const rows = db.prepare(`SELECT datum, values_json FROM value_entries
        WHERE category=? AND datum>=? AND datum<=? ORDER BY datum DESC, id DESC LIMIT ?`)
        .all(bereich, von, bis, limit);
      let gekuerzt = false;
      const eintraege = rows.map((row) => {
        let werte = {};
        try {
          const roh = JSON.parse(row.values_json);
          if (roh && typeof roh === 'object' && !Array.isArray(roh)) werte = roh;
        } catch { /* ungültige Zeile bleibt mit leerem Werteobjekt sichtbar */ }
        const sauber = {};
        for (const [key, value] of Object.entries(werte)) {
          if (!feldErlaubt(key)) continue;
          const r = kuerzen(value);
          sauber[key] = r.value;
          if (r.gekuerzt) gekuerzt = true;
        }
        return { datum: row.datum, ...sauber };
      });
      return { bereich, label: k.label, von, bis, anzahl: eintraege.length, eintraege, gekuerzt };
    }

    const spalten = ['substr("' + k.date_column + '",1,10) AS datum'];
    if (k.time_column && IDENT.test(k.time_column)) spalten.push(`"${k.time_column}" AS zeit`);
    for (const f of fields) spalten.push(`"${f.key}" AS "${f.key}"`);
    const where = [`substr("${k.date_column}",1,10) >= ?`, `substr("${k.date_column}",1,10) <= ?`];
    const params = [von, bis];
    if (k.user_column && IDENT.test(k.user_column)) {
      where.unshift(`"${k.user_column}" = ?`);
      params.unshift(ctx.userId ?? 1);
    }
    const order = [`"${k.date_column}" DESC`];
    if (k.time_column && IDENT.test(k.time_column)) order.push(`"${k.time_column}" DESC`);
    const rows = db.prepare(`SELECT ${spalten.join(', ')} FROM "${k.source}"
      WHERE ${where.join(' AND ')} ORDER BY ${order.join(', ')} LIMIT ?`).all(...params, limit);
    let gekuerzt = false;
    const eintraege = rows.map((row) => {
      const out = { datum: row.datum };
      if (row.zeit != null) out.zeit = row.zeit;
      for (const f of fields) {
        const r = kuerzen(row[f.key]);
        out[f.key] = r.value;
        if (r.gekuerzt) gekuerzt = true;
      }
      return out;
    });
    return { bereich, label: k.label, von, bis, anzahl: eintraege.length, eintraege, gekuerzt };
  } catch (e) {
    return {
      fehler: `Liste ${k.label} ist noch nicht angelegt (${String(e?.message ?? e)}).`,
      bereich, von, bis, eintraege: [], anzahl: 0, gekuerzt: false,
    };
  }
}

export const WERTE_KATEGORIEN = CORE;
