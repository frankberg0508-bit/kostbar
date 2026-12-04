#!/usr/bin/env node
// Benutzer anlegen: node scripts/benutzer-anlegen.js "Name"
// Legt User/<slug>/ aus der Vorlage an, setzt den Namen und erzeugt die leere daten.db.
import { benutzerAnlegen, benutzerListe } from '../src/users.js';

const name = process.argv.slice(2).join(' ').trim();
if (!name) {
  console.error('Aufruf: node scripts/benutzer-anlegen.js "Name"');
  console.error('Vorhanden:', benutzerListe().map(b => `${b.name} (${b.slug})`).join(', ') || 'niemand');
  process.exit(1);
}
try {
  const b = benutzerAnlegen(name);
  console.log(`Angelegt: ${b.name} in User/${b.slug} mit eigener daten.db`);
} catch (e) {
  console.error(`Nicht angelegt: ${e.message}`);
  process.exit(1);
}
