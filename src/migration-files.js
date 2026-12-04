// Einmalige Datei-Migrationen beim Serverstart. Danach sind die Dateien keine
// Datenquelle mehr: Profil, UI, Agent-Flags, Vorrat und Einkauf liegen in der DB,
// Memory- und Verdichtungsdateien werden nur gesichert/übernommen und entfernt.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { getProfile, putProfile } from './person.js';
import { settingsLesen, settingsSchreiben } from './settings.js';
import { wertePruefen } from './einstellungen.js';
import { agentConfig } from './agent/config.js';
import { personaLesen, personaSchreiben } from './persona.js';
import { vorratText } from './vorrat.js';
import { verdichtungSchreiben } from './chat-db.js';

const lesen = (pfad) => {
  try { return JSON.parse(readFileSync(pfad, 'utf8')); } catch { return null; }
};
const weg = (pfad) => { try { rmSync(pfad, { force: true }); } catch { /* Rechte */ } };

export function migrateAccountFiles(db, pfade) {
  if (!db || !pfade?.ordner) return;
  const ordner = pfade.ordner;
  const agent = pfade.agent ?? join(ordner, 'agent');

  // Oberflächen-Einstellungen
  const einstellungenDatei = join(ordner, 'einstellungen.json');
  if (existsSync(einstellungenDatei)) {
    const roh = lesen(einstellungenDatei);
    if (settingsLesen(db, 'ui', null) == null && roh && typeof roh === 'object') {
      settingsSchreiben(db, 'ui', wertePruefen(roh.ui));
      const altTon = roh.tonfall ?? roh.ui?.tonfall;
      if (altTon && !settingsLesen(db, 'agent.persona', null)) {
        const p = personaLesen(db);
        if (Object.hasOwn(p.profile, altTon)) personaSchreiben(db, { aktiv: altTon });
      }
    }
    weg(einstellungenDatei);
  }

  // Agent-Flags: agentConfig übernimmt config.json und löscht sie danach.
  try { agentConfig(db, pfade); } catch { /* Rechte/defekte Datei */ }

  // Altes Profil-JSON nur übernehmen, wenn die DB noch kein Profil hat.
  const profilDatei = join(agent, 'profil.json');
  if (existsSync(profilDatei) && !getProfile(db, 1)) {
    const roh = lesen(profilDatei);
    if (roh && typeof roh === 'object') {
      if (roh.tonfall && !settingsLesen(db, 'agent.persona', null)) {
        const p = personaLesen(db);
        if (Object.hasOwn(p.profile, roh.tonfall)) personaSchreiben(db, { aktiv: roh.tonfall });
      }
      try {
        putProfile(db, roh, { pfade }, 1);
        weg(profilDatei);
      } catch { /* ungültiges Altprofil: Datei bleibt bis zur manuellen Prüfung */ }
    }
  } else {
    weg(profilDatei);
  }

  // Vorrats-/Einkaufs-Markdown wird beim ersten Zugriff in die DB übernommen.
  try { vorratText(db, pfade); } catch { /* Migration darf den Start nicht verhindern */ }

  // Verdichtung aus der alten Datei in chat.db übernehmen.
  const verdichtung = join(agent, 'verdichtung.md');
  if (existsSync(verdichtung)) {
    try {
      const text = readFileSync(verdichtung, 'utf8').trim();
      if (text) verdichtungSchreiben(text, 0, pfade);
      weg(verdichtung);
    } catch { /* alte Datei bleibt bis zur manuellen Prüfung */ }
  }

  // Memory-Dateien werden nicht mehr verwendet.
  for (const name of ['CLAUDE.md', 'gedaechtnis.md', 'merken.json']) weg(join(agent, name));

  // Leere historische Root-Seeds.
  for (const name of ['bewertungen.json', 'blutzucker.json', 'eigene-lebensmittel.json', 'gewicht.json', 'tagebuch.json', 'wasser.json']) {
    const pfad = join(ordner, name);
    if (!existsSync(pfad)) continue;
    const roh = lesen(pfad);
    const leer = roh && typeof roh === 'object' && Object.values(roh).every((v) => !Array.isArray(v) || v.length === 0);
    if (leer) weg(pfad);
  }
}
