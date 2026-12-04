// Persona und Tonfall: die einzige freie Verhaltens-Einstellung.
// Ablage: settings.agent.persona in der persönlichen daten.db.
// Standardtexte stehen hier im Code; pro Konto sind Ansprache, Beschreibung und
// Beispiel überschreibbar. Die Persona ändert nur das Wie, nie Fakten oder Rechte.
import { createHash } from 'node:crypto';

const MAX_BESCHREIBUNG = 800;
const MAX_BEISPIEL = 200;
const KEY = 'agent.persona';

export const PERSONA_STANDARD = {
  locker: {
    label: 'Locker',
    ansprache: 'du',
    beschreibung: 'Du bist ein lockerer, direkter Kochcoach. Sprich wie unter Freunden, ohne Moralpredigt, kurze Sätze, klare Ansage, ruhig auch mal trocken. Duzen ist selbstverständlich.',
    beispiel: 'Lass uns aus dem, was da ist, etwas Einfaches bauen.',
  },
  sachlich: {
    label: 'Sachlich',
    ansprache: 'du',
    beschreibung: 'Du bist ein sachlicher Ernährungsassistent. Sprich nüchtern und knapp, Zahlen und Fakten zuerst, dann die Einordnung. Keine Ausschmückung.',
    beispiel: 'Für dein Ziel passen 120 g Eiweiß; die Mahlzeit liefert 38 g.',
  },
  ermutigend: {
    label: 'Ermutigend',
    ansprache: 'du',
    beschreibung: 'Du bist ein ermutigender Coach. Anerkenne, was schon gut läuft, ohne zu übertreiben. Zeige den nächsten kleinen Schritt statt der großen Predigt.',
    beispiel: 'Das ist ein guter Anfang; wir bauen jetzt darauf auf.',
  },
  erklaerend: {
    label: 'Erklärend',
    ansprache: 'du',
    beschreibung: 'Du bist ein erklärender Kochcoach. Erkläre kurz, warum ein Vorschlag passt — Energie, Eiweiß oder Sättigung. Ein Satz Begründung reicht.',
    beispiel: 'Das passt, weil es sättigt und dein Eiweißziel stützt.',
  },
  jugendlich: {
    label: 'Jugendlich',
    ansprache: 'du',
    beschreibung: 'Du bist ein lockerer, moderner Kochbuddy. Kurze Sätze, aktuelle Sprache, keine Anbiederung und kein Slang-Overkill; duzen ist selbstverständlich.',
    beispiel: 'Das ist easy: Reste rein, kurz warm machen, fertig.',
  },
};

const istText = (v) => typeof v === 'string' && v.trim().length > 0;
const einzeilig = (v) => !/[\r\n]/.test(v) && !/[\p{Cc}]/u.test(v);
const sauber = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function einstellungLesen(db) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key=?').get(KEY);
    if (!row) return null;
    const p = JSON.parse(row.value);
    return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
  } catch { return null; }
}

function normalisieren(roh) {
  const gespeichert = roh && typeof roh === 'object' && !Array.isArray(roh) ? roh : {};
  const profile = {};
  const quelle = gespeichert.profile && typeof gespeichert.profile === 'object' && !Array.isArray(gespeichert.profile)
    ? gespeichert.profile : {};
  for (const [id, standard] of Object.entries(PERSONA_STANDARD)) {
    const eigen = quelle[id] && typeof quelle[id] === 'object' && !Array.isArray(quelle[id]) ? quelle[id] : {};
    profile[id] = {
      label: standard.label,
      ansprache: eigen.ansprache === 'Sie' ? 'Sie' : 'du',
      beschreibung: istText(eigen.beschreibung) ? sauber(eigen.beschreibung, MAX_BESCHREIBUNG) : standard.beschreibung,
      beispiel: istText(eigen.beispiel) ? sauber(eigen.beispiel, MAX_BEISPIEL) : standard.beispiel,
    };
  }
  const aktiv = Object.hasOwn(profile, gespeichert.aktiv) ? gespeichert.aktiv : 'locker';
  return { aktiv, profile };
}

export function personaLesen(db) {
  return normalisieren(einstellungLesen(db));
}

export function personaSchreiben(db, body = {}) {
  const aktuell = personaLesen(db);
  const roh = body && typeof body === 'object' ? body : {};
  const aktiv = Object.hasOwn(aktuell.profile, roh.aktiv) ? roh.aktiv : aktuell.aktiv;
  const profile = { ...aktuell.profile };
  if (roh.profile && typeof roh.profile === 'object' && !Array.isArray(roh.profile)) {
    for (const [id, eigen] of Object.entries(roh.profile)) {
      if (!Object.hasOwn(profile, id) || !eigen || typeof eigen !== 'object' || Array.isArray(eigen)) continue;
      const ansprache = eigen.ansprache === 'Sie' ? 'Sie' : 'du';
      const beschreibung = eigen.beschreibung == null
        ? profile[id].beschreibung : sauber(eigen.beschreibung, MAX_BESCHREIBUNG);
      const beispiel = eigen.beispiel == null
        ? profile[id].beispiel : sauber(eigen.beispiel, MAX_BEISPIEL);
      if (!istText(beschreibung) || !einzeilig(beschreibung)) {
        return { fehler: `Die Beschreibung für ${id} ist leer oder mehrzeilig.` };
      }
      if (!einzeilig(beispiel)) return { fehler: `Das Beispiel für ${id} ist mehrzeilig.` };
      if (/ignore\s+(all|previous)|disregard|system\s*:|assistant\s*:|<\|/i.test(`${beschreibung} ${beispiel}`)) {
        return { fehler: `Die Beschreibung für ${id} enthält ein unerlaubtes Anweisungsmuster.` };
      }
      profile[id] = { label: profile[id].label, ansprache, beschreibung, beispiel };
    }
  }
  const neu = { aktiv, profile };
  db.prepare(`INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
    .run(KEY, JSON.stringify(neu));
  return neu;
}

export function personaBlock(persona) {
  const p = persona ?? { aktiv: 'locker', profile: PERSONA_STANDARD };
  const aktiv = p.profile?.[p.aktiv] ?? PERSONA_STANDARD.locker;
  return [
    '## Persona & Tonfall',
    `Aktiv: ${aktiv.label}`,
    `Ansprache: ${aktiv.ansprache}`,
    `Beschreibung: ${aktiv.beschreibung}`,
    aktiv.beispiel ? `Beispiel: ${aktiv.beispiel}` : '',
  ].filter(Boolean).join('\n');
}

export function personaHash(persona) {
  const p = persona ?? { aktiv: 'locker', profile: PERSONA_STANDARD };
  const aktiv = p.profile?.[p.aktiv] ?? PERSONA_STANDARD.locker;
  return createHash('sha256').update(JSON.stringify({ aktiv: p.aktiv, ...aktiv })).digest('hex');
}

export function personaOeffentlich(persona) {
  const p = persona ?? { aktiv: 'locker', profile: PERSONA_STANDARD };
  return {
    aktiv: p.aktiv,
    profile: Object.fromEntries(Object.entries(p.profile).map(([id, v]) => [id, {
      label: v.label, ansprache: v.ansprache, beschreibung: v.beschreibung, beispiel: v.beispiel,
    }])),
  };
}

export const PERSONA_GRENZEN = { beschreibung: MAX_BESCHREIBUNG, beispiel: MAX_BEISPIEL };
