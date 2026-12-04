// Verdichtung bei 256k Token (25 % des 1-Mio.-Fensters). Die Größe wird über Zeichen / 3,5 geschätzt.
// Die letzten sechs Nachrichten bleiben wörtlich; alles Ältere wird zusammengefasst.
export const KONTEXT_FENSTER = 1_048_576;
export const VERDICHTUNG_LETZTE = 6;
const LETZTE = VERDICHTUNG_LETZTE;

const zahl = (v, standard, min = 0) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? n : standard;
};

// 256k Token sind 25 % von 1.048.576. VERDICHTUNG_TOKENS überschreibt absolut,
// VERDICHTUNG_AB überschreibt als Anteil des Kontextfensters.
export const verdichtungTokens = () => zahl(process.env.VERDICHTUNG_TOKENS, 256 * 1024);
export const verdichtungAb = () => zahl(process.env.VERDICHTUNG_AB, verdichtungTokens() / KONTEXT_FENSTER);
export const verdichtungMinMs = () => zahl(process.env.VERDICHTUNG_MIN_MS, 10 * 60 * 1000);
export const verdichtungMinNachrichten = () => zahl(process.env.VERDICHTUNG_MIN_NACHRICHTEN, 6);

export const promptGroesse = (text) => Math.ceil(String(text ?? '').length / 3.5);
export const verdichtungsSchwelle = () => Math.max(1, Math.round(KONTEXT_FENSTER * verdichtungAb()));

// Prüft, ob jetzt verdichtet werden soll. Der Zähler verhindert, dass bei jedem Aufruf
// erneut verdichtet wird, solange der Kontext über der Schwelle bleibt.
export function sollVerdichten({ historie = [], promptText = '', session = null, jetzt = Date.now() } = {}) {
  if (historie.length < LETZTE) return false;
  if (promptGroesse(promptText) < verdichtungsSchwelle()) return false;
  const letzte = session?.verdichtet;
  if (letzte) {
    const neue = historie.length - (Number(letzte.anzahl) || 0);
    if (neue < verdichtungMinNachrichten()) return false;
    const am = Date.parse(letzte.am || '');
    if (Number.isFinite(am) && jetzt - am < verdichtungMinMs()) return false;
  }
  return true;
}

// Die älteren Nachrichten seit der letzten Verdichtung, ohne die letzten sechs.
export function aeltereTeile(historie, session = null) {
  const anzahl = Number(session?.verdichtet?.anzahl) || 0;
  // Die sechs wörtlich behaltenen Nachrichten der letzten Verdichtung gehören
  // beim nächsten Mal zum älteren Teil; sonst gingen sie aus der Zusammenfassung verloren.
  const ab = Math.max(0, anzahl - LETZTE);
  const bis = Math.max(ab, historie.length - LETZTE);
  return historie.slice(ab, bis);
}

export async function verdichten({ historie, alt = '', session = null, provider, fetchImpl = fetch, modell }) {
  const alte = aeltereTeile(historie, session);
  if (!alte.length) return null;
  const verlauf = alte
    .map((n) => `${n.role === 'user' ? 'Nutzer' : 'Assistent'}: ${n.content}`)
    .join('\n');
  const system = [
    'Du verdichtest einen Chatverlauf der Ernährungs-App Kostbar.',
    'Antworte auf Deutsch, knapp und sachlich, ohne Einleitung und ohne Erfindungen.',
    'Halte fest: was wurde gegessen, was wurde vorgeschlagen, was ist offen,',
    'Vorlieben und Abneigungen, offene Aufträge. Höchstens 1200 Zeichen.',
  ].join(' ');
  const frage = [
    alt ? `Bisherige Zusammenfassung:\n${alt}` : '',
    `Ältere Nachrichten:\n${verlauf}`,
    'Fasse den Verlauf für die Fortsetzung des Gesprächs zusammen.',
  ].filter(Boolean).join('\n\n').slice(0, 60000);
  try {
    const antwort = await fetchImpl(provider.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(provider.token ? { authorization: `Bearer ${provider.token}` } : {}),
      },
      body: JSON.stringify({
        model: modell || provider.model,
        stream: false,
        messages: [{ role: 'system', content: system }, { role: 'user', content: frage }],
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!antwort?.ok) return null;
    const daten = await antwort.json().catch(() => null);
    const text = String(daten?.message?.content ?? '').trim();
    return text ? { text: text.slice(0, 6000), anzahl: historie.length } : null;
  } catch { return null; }
}
