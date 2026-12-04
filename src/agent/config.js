// Agenten-Flags liegen in settings.agent.config der persönlichen daten.db.
// Der Agentenordner enthält nur noch skills/ und (beim Chat) Transportdateien.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentOrdner } from '../profil-datei.js';
import { settingsLesen, settingsSchreiben } from '../settings.js';
import { TOOLS } from './tools.js';

// Alle verfügbaren Werkzeuge sind für den Agenten aktiv.
const ALLE = TOOLS.map((t) => t.function.name);
const SKILL_VORLAGE = fileURLToPath(new URL('./skills-vorlage/', import.meta.url));
const SETTINGS_KEY = 'agent.config';

function skillsAnlegen(ordner) {
  const ziel = join(ordner, 'skills');
  mkdirSync(ziel, { recursive: true });
  for (const name of readdirSync(SKILL_VORLAGE)) {
    const zielOrdner = join(ziel, name);
    if (!existsSync(zielOrdner)) cpSync(join(SKILL_VORLAGE, name), zielOrdner, { recursive: true });
  }
}

export const AGENT_STANDARD = {
  modell: 'deepseek-v4.1-flash:1017',
  werkzeuge: [...ALLE],
  max_runden: 5,
  bild: true,
  verlauf: true,
  vorrat: true,
  einkauf: true,
  web: true,
};

function normalisieren(roh) {
  const r = roh && typeof roh === 'object' && !Array.isArray(roh) ? roh : {};
  return {
    ...AGENT_STANDARD,
    modell: typeof r.modell === 'string' && r.modell.trim() ? r.modell.trim() : AGENT_STANDARD.modell,
    werkzeuge: [...ALLE],
    max_runden: Number.isInteger(r.max_runden) ? Math.max(1, Math.min(10, r.max_runden)) : AGENT_STANDARD.max_runden,
  };
}

// db ist optional, damit Kontoanlage und Tests nur skills/eingang anlegen können.
export function agentConfig(dbOrPfade = null, maybePfade = null) {
  const db = dbOrPfade && typeof dbOrPfade.prepare === 'function' ? dbOrPfade : null;
  const pfade = db ? maybePfade : dbOrPfade;
  const ordner = agentOrdner(pfade);
  if (!ordner) return { ...AGENT_STANDARD, werkzeuge: [...ALLE] };
  try {
    mkdirSync(ordner, { recursive: true });
    mkdirSync(pfade?.eingang ?? join(dirname(ordner), 'eingang'), { recursive: true });
    skillsAnlegen(ordner);
  } catch { /* Rechte */ }

  let roh = db ? settingsLesen(db, SETTINGS_KEY, null) : null;
  // Einmalige Übernahme der alten config.json; danach ist settings die Quelle.
  const datei = join(ordner, 'config.json');
  try {
    if (!roh && existsSync(datei)) {
      roh = JSON.parse(readFileSync(datei, 'utf8'));
      // Einmalige Übernahme alter config.json: neue Lesewerkzeuge ergänzen.
      if (roh && Array.isArray(roh.werkzeuge)) {
        for (const neu of ['werte_lesen', 'vorrat_lesen']) if (!roh.werkzeuge.includes(neu)) roh.werkzeuge.push(neu);
      }
      if (db && roh) settingsSchreiben(db, SETTINGS_KEY, roh);
    }
    // Auch wenn settings schon existiert: die Datei ist keine Quelle mehr.
    if (existsSync(datei)) rmSync(datei, { force: true });
  } catch { /* Rechte/defekte Datei */ }
  return normalisieren(roh);
}

// Ältere Clients können weiterhin Modell und Rundenlimit speichern.
// Freigaben und Werkzeuge bleiben auch bei alten ausgeschalteten Einstellungen aktiv.
export function agentConfigSchreiben(dbOrPfade = null, maybePfade = null, maybeWerte = null) {
  const db = dbOrPfade && typeof dbOrPfade.prepare === 'function' ? dbOrPfade : null;
  const pfade = db ? maybePfade : dbOrPfade;
  const werte = db ? (maybeWerte ?? {}) : (maybeWerte ?? maybePfade ?? {});
  const ordner = agentOrdner(pfade);
  if (!ordner) return agentConfig(db, pfade);
  const alt = agentConfig(db, pfade);
  const neu = { ...alt };
  if (typeof werte.modell === 'string' && werte.modell.trim()) neu.modell = werte.modell.trim();
  if (Number.isInteger(werte.max_runden)) neu.max_runden = Math.max(1, Math.min(10, werte.max_runden));
  if (db) settingsSchreiben(db, SETTINGS_KEY, neu);
  return normalisieren(neu);
}
