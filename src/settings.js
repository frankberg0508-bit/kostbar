// Kleine Helfer für JSON-Werte in der settings-Tabelle. Die Tabelle gehört zur
// persönlichen daten.db; Dateien wie einstellungen.json gibt es dafür nicht mehr.
export function settingsLesen(db, key, fallback = null) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    if (!row) return fallback;
    return JSON.parse(row.value);
  } catch { return fallback; }
}

export function settingsSchreiben(db, key, value) {
  db.prepare(`INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
    .run(key, JSON.stringify(value));
  return value;
}

const ZIELE = ['target_weight_kg', 'target_kcal', 'target_steps', 'target_glucose', 'weight_direction', 'weight_tracking', 'activity_in_budget'];
const RICHTUNGEN = ['abnehmen', 'halten', 'zunehmen'];

export function goalsLesen(db) {
  const roh = settingsLesen(db, 'goals', {});
  const out = {};
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return out;
  if (Number.isFinite(Number(roh.target_weight_kg)) && Number(roh.target_weight_kg) >= 25 && Number(roh.target_weight_kg) <= 400)
    out.target_weight_kg = Number(roh.target_weight_kg);
  if (Number(roh.target_kcal) === 1800) out.target_kcal = 1800;
  if (RICHTUNGEN.includes(roh.weight_direction)) out.weight_direction = roh.weight_direction;
  const schritte = Number(roh.target_steps);
  if (Number.isFinite(schritte) && schritte >= 1000 && schritte <= 100000) out.target_steps = Math.round(schritte);
  const blutzucker = Number(roh.target_glucose);
  if (Number.isFinite(blutzucker) && blutzucker >= 50 && blutzucker <= 300) out.target_glucose = Math.round(blutzucker);
  if (typeof roh.weight_tracking === 'boolean') out.weight_tracking = roh.weight_tracking;
  if (typeof roh.activity_in_budget === 'boolean') out.activity_in_budget = roh.activity_in_budget;
  return out;
}

export function goalsSchreiben(db, body = {}) {
  const alt = goalsLesen(db);
  const neu = { ...alt };
  if (Object.hasOwn(body, 'target_weight_kg')) {
    const n = Number(body.target_weight_kg);
    if (body.target_weight_kg == null) delete neu.target_weight_kg;
    else if (Number.isFinite(n) && n >= 25 && n <= 400) neu.target_weight_kg = n;
  }
  if (Object.hasOwn(body, 'weight_direction')) {
    if (body.weight_direction == null) delete neu.weight_direction;
    else if (RICHTUNGEN.includes(body.weight_direction)) neu.weight_direction = body.weight_direction;
  }
  for (const [key, min, max] of [['target_steps', 1000, 100000], ['target_glucose', 50, 300]]) {
    if (!Object.hasOwn(body, key)) continue;
    if (body[key] == null) { delete neu[key]; continue; }
    const n = Number(body[key]);
    if (Number.isFinite(n) && n >= min && n <= max) neu[key] = Math.round(n);
  }
  if (Object.hasOwn(body, 'target_kcal')) {
    if (body.target_kcal == null) delete neu.target_kcal;
    else if (Number(body.target_kcal) === 1800) neu.target_kcal = 1800;
  }
  for (const key of ['weight_tracking', 'activity_in_budget']) {
    if (typeof body[key] === 'boolean') neu[key] = body[key];
  }
  return settingsSchreiben(db, 'goals', neu);
}

export const GOAL_KEYS = ZIELE;
