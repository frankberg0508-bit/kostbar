// Jeder Nutzer hat seinen eigenen Agenten-Ordner: User/<slug>/agent/config.json.
// Kein Projektordner, keine Sessions — nur Modell, erlaubte Werkzeuge und Grenzen.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentOrdner } from '../profil-datei.js';

const ALLE = ['rezepte_suchen', 'produkte_suchen', 'web_suchen', 'vorrat_aendern', 'einkauf_aendern', 'gericht_vorschlagen', 'merken'];

const SKILL_VORLAGE = fileURLToPath(new URL('./skills-vorlage/', import.meta.url));

// Jeder neue Agent bekommt die Start-Skills. Vorhandene Skills bleiben unangetastet.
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
};

export function agentConfig(pfade = null) {
  const ordner = agentOrdner(pfade);
  if (!ordner) return { ...AGENT_STANDARD, werkzeuge: [...ALLE] };
  const datei = join(ordner, 'config.json');
  try {
    mkdirSync(ordner, { recursive: true });
    skillsAnlegen(ordner);
  } catch { /* Rechte */ }
  if (!existsSync(datei)) {
    try { writeFileSync(datei, `${JSON.stringify(AGENT_STANDARD, null, 2)}\n`); } catch { /* Rechte */ }
    return { ...AGENT_STANDARD, werkzeuge: [...ALLE] };
  }
  try {
    const roh = JSON.parse(readFileSync(datei, 'utf8'));
    const werkzeuge = Array.isArray(roh.werkzeuge) ? roh.werkzeuge.filter((w) => ALLE.includes(w)) : [...ALLE];
    return {
      modell: typeof roh.modell === 'string' && roh.modell.trim() ? roh.modell.trim() : AGENT_STANDARD.modell,
      werkzeuge,
      max_runden: Number.isInteger(roh.max_runden) ? Math.max(1, Math.min(10, roh.max_runden)) : AGENT_STANDARD.max_runden,
      bild: roh.bild !== false,
    };
  } catch { return { ...AGENT_STANDARD, werkzeuge: [...ALLE] }; }
}
