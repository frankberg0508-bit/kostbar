// Der System-Auftrag bleibt kurz: Rolle, Tagesstand, Vorrat. Die Arbeit machen die Werkzeuge.
import { TONFALL_TEXT } from '../memory.js';
const ROLLEN_TEXT = { fruehstueck: 'Frühstück', mittag: 'Mittagessen', abend: 'Abendessen', snack: 'Snack' };

export function profilZeile(profil) {
  const p = profil ?? {};
  const teile = [];
  if (p.goal) teile.push(`Ziel: ${p.goal}`);
  if (p.height_cm) teile.push(`${p.height_cm} cm`);
  if (p.weight_kg) teile.push(`${p.weight_kg} kg`);
  if (p.age) teile.push(`${p.age} Jahre`);
  if (Array.isArray(p.allergies) && p.allergies.length) teile.push(`Allergien: ${p.allergies.join(', ')}`);
  if (Array.isArray(p.dislikes) && p.dislikes.length) teile.push(`mag nicht: ${p.dislikes.join(', ')}`);
  return teile.length ? `Profil: ${teile.join(' \u00b7 ')}` : '';
}

export function systemAuftrag({ lage, profil, gedaechtnis, vorrat, bild, profilJson = '', tonfall = '' }) {
  return [
    'Du bist der Ern\u00e4hrungs-Assistent in der App Kostbar. Sprich Deutsch, knapp, ohne Moralpredigt.',
    'Du hast Werkzeuge und Skills. Lies den passenden Skill, bevor du ein Gericht vorschlägst oder ein Bild auswertest.',
    'Du schlägst vor, der Nutzer entscheidet. Du legst keine Tagebucheinträge und keine Rezepte an.',
    profilZeile(profil),
    tonfall && TONFALL_TEXT[tonfall] ? `Tonfall (${tonfall}): ${TONFALL_TEXT[tonfall]}` : '',
    profilJson ? `Profil (JSON): ${String(profilJson).slice(0, 2000)}` : '',
    `Heute ist der ${lage.day.date}. Noch offen: ${lage.fehlt.map((r) => ROLLEN_TEXT[r]).join(', ') || 'nichts'}.`,
    `Gegessen: ${Math.round(lage.day.totals?.kcal ?? 0)} kcal. \u00dcbrig: ${Math.round(lage.day.remaining?.kcal ?? 0)} kcal.`,
    gedaechtnis,
    vorrat,
    bild ? 'Der Nutzer hat ein Bild geschickt. Sieh es dir genau an, bevor du antwortest.' : '',
    'Antworte in h\u00f6chstens vier S\u00e4tzen.',
  ].filter(Boolean).join('\n');
}
