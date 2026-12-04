// Der System-Auftrag bleibt kurz: Rolle, Profil, Persona, Tagesstand, Vorrat.
// Die Arbeit machen die Werkzeuge.
//
// Reihenfolge ist Kostensache: Der Prompt-Cache gilt nur für den unveränderten Anfang.
// Deshalb steht vorne, was sich nie ändert (Rolle, Profil, Persona), dann kommt der Verlauf,
// und ganz hinten erst das, was sich ständig bewegt (Kalorien, Vorrat). Bricht
// der Cache, sind dann nur ein paar hundert Token betroffen statt der ganze Verlauf.
import { personaBlock } from '../persona.js';
const ROLLEN_TEXT = { fruehstueck: 'Frühstück', mittag: 'Mittagessen', abend: 'Abendessen', snack: 'Snack' };

export function profilZeile(profil) {
  const p = profil ?? {};
  const teile = [];
  if (p.goal) teile.push(`Ziel: ${p.goal}`);
  if (p.height_cm) teile.push(`${p.height_cm} cm`);
  if (p.age) teile.push(`${p.age} Jahre`);
  if (Array.isArray(p.allergies) && p.allergies.length) teile.push(`Allergien: ${p.allergies.join(', ')}`);
  if (Array.isArray(p.dislikes) && p.dislikes.length) teile.push(`mag nicht: ${p.dislikes.join(', ')}`);
  return teile.length ? `Profil: ${teile.join(' · ')}` : '';
}

// Kompaktes Profil im Prompt: Grundwerte und stabile Vorlieben. Gewicht und
// Schritte bleiben draußen; sie kommen über `werte_lesen`.
export function profilKurz(profil) {
  const p = profil ?? {};
  const teile = [];
  if (p.name) teile.push(`Name: ${p.name}`);
  if (p.age) teile.push(`Alter: ${p.age}`);
  if (p.sex) teile.push(`Geschlecht: ${p.sex}`);
  if (p.height_cm) teile.push(`Größe: ${p.height_cm} cm`);
  if (p.goal) teile.push(`Ziel: ${p.goal}`);
  if (p.activity) teile.push(`Aktivität: ${p.activity}`);
  if (p.activity_factor) teile.push(`Aktivitätsfaktor: ${p.activity_factor}`);
  if (p.beruf) teile.push(`Beruf: ${p.beruf}`);
  if (p.diabetes && p.diabetes !== 'kein') teile.push(`Diabetes: ${p.diabetes}`);
  if (Array.isArray(p.conditions) && p.conditions.length) teile.push(`Bedingungen: ${p.conditions.join(', ')}`);
  if (Array.isArray(p.allergies) && p.allergies.length) teile.push(`Allergien: ${p.allergies.join(', ')}`);
  if (p.diet) teile.push(`Ernährungsform: ${p.diet}`);
  if (p.cooking_level) teile.push(`Kochlevel: ${p.cooking_level}`);
  if (p.convenience) teile.push(`Fertiggerichte: ${p.convenience}`);
  if (Number.isFinite(Number(p.sugar_budget))) teile.push(`Zuckerbudget: ${p.sugar_budget} g`);
  if (Array.isArray(p.favorites) && p.favorites.length) teile.push(`Mag: ${p.favorites.join(', ')}`);
  if (Array.isArray(p.dislikes) && p.dislikes.length) teile.push(`Mag nicht: ${p.dislikes.join(', ')}`);
  const text = teile.join(' · ').slice(0, 2500);
  return text ? `Profil: ${text}` : '';
}

// Fester Block: innerhalb einer Unterhaltung praktisch unverändert, also cachebar.
export function systemFest({ profil, persona = null, verdichtung = '', direkt = false }) {
  return [
    'Du bist der Ernährungs-Assistent in der App Kostbar. Sprich Deutsch, knapp, ohne Moralpredigt.',
    'Du hast Werkzeuge und Skills. Lies den passenden Skill, bevor du ein Gericht vorschlägst oder ein Bild auswertest.',
    direkt
      ? 'Du schlägst vor, der Nutzer entscheidet. Tagebucheinträge legst du nur über die dafür freigegebenen Werkzeuge an, Rezepte gar nicht.'
      : 'Du schlägst vor, der Nutzer entscheidet. Du legst keine Tagebucheinträge und keine Rezepte an.',
    profilKurz(profil),
    'Wenn du Körperdaten, Ziel, Aktivität oder Vorlieben brauchst, rufe profil_lesen auf.',
    personaBlock(persona),
    verdichtung ? `Bisheriger Verlauf (verdichtet):\n${String(verdichtung).slice(0, 6000)}` : '',
    'Antworte in höchstens vier Sätzen.',
  ].filter(Boolean).join('\n');
}

// Beweglicher Block: Datum, Tagesstand, Vorrat. Gehört hinter den Verlauf.
export function lageJetzt({ lage, vorrat, bild, direkt = false, eintraege = '' }) {
  return [
    `Heute ist der ${lage.day.date}. Noch offen: ${lage.fehlt.map((r) => ROLLEN_TEXT[r]).join(', ') || 'nichts'}.`,
    `Gegessen: ${Math.round(lage.day.totals?.kcal ?? 0)} kcal. Übrig: ${Math.round(lage.day.remaining?.kcal ?? 0)} kcal.`,
    eintraege ? `Bereits eingetragen am ${lage.day.date}: ${eintraege}` : '',
    direkt ? 'Direkteintragen ist an. Will der Nutzer etwas eintragen, ändern oder löschen, rufe eintrag_vorschlagen auf (ziel mahlzeit, gewicht oder blutzucker; aktion neu, aendern oder loeschen). Lies Gewicht und Blutzucker vorher mit werte_lesen. Ändere oder lösche nur, wenn der Tag genau einen passenden Eintrag hat. Sonst schreibe nichts und sage, dass es mehrdeutig ist; lösche nie einen von mehreren Einträgen. Beim Löschen nennt die Quittung den entfernten Eintrag mit kcal beziehungsweise Wert. Bei einer Mahlzeit aus einem Rezept gib die Zutaten als `zutaten` mit (je Name, menge, einheit), die Arbeitsschritte als `zubereitung` (Liste von Zeichenketten) und die Zubereitungsart als `preparation` (unbekannt, roh, gekocht oder verzehrfertig), damit sie im Tagebuch stehen. Schreibe in deiner Antwort nie, der Nutzer müsse noch bestätigen; der Server führt den Eintrag sofort aus und hängt die Quittung an. Formuliere es als bereits erledigt. Schreibe Zutaten, Zubereitungsschritte und Zubereitungsart nie in den Titel.' : '',
    'Notiz, Vorratskammer und Einkaufsliste traegst du immer selbst ein, unabhaengig vom Direkteintragen-Schalter: dafuer rufst du notiz_schreiben beziehungsweise einkauf_aendern auf. Lege dafuer keine Karte an.',
    vorrat,
    bild ? 'Der Nutzer hat ein Bild geschickt oder in deinen Eingang-Ordner gelegt. Sieh es dir genau an, bevor du antwortest.' : '',
  ].filter(Boolean).join('\n');
}

// Beide Blöcke am Stück — für den API-Pfad, der keinen Verlauf dazwischen hat.
export function systemAuftrag(args) {
  return [systemFest(args), lageJetzt(args)].filter(Boolean).join('\n\n');
}
