// Text zu MP3 über Microsoft Edge TTS oder zu WAV über VoiceStudio.
// Der Endpunkt begrenzt die Textlänge und akzeptiert nur Stimmen aus den folgenden Listen.
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { HttpError } from './recipes.js';

export const MAX_SPRACH_TEXT = 2000;
export const SPRACH_AUDIO_TYP = 'audio/mpeg';
export const VOICESTUDIO_AUDIO_TYP = 'audio/wav';
const STANDARD_ANBIETER = 'edge';
const VOICESTUDIO_URL = 'http://127.0.0.1:3900';
const VOICESTUDIO_FRIST_MS = 60_000;
// Auswahl (geprüft am 2026-12-02 aus dem Container): Katja klingt am ausgewogensten und spricht ruhig;
// Seraphina (multilingual) ist etwas heller und langsamer, Conrad/Christoph sind die männlichen Alternativen.
// Tanja und Amala sind sehr ähnlich zu Katja bzw. sprechen schneller. Ingrid/Jonas (AT) und Jan/Leni (CH)
// sind die österreichischen und schweizerischen Stimmen, die Edge TTS aktuell noch liefert.
export const STANDARD_STIMME = 'de-DE-KatjaNeural';
export const DEUTSCHE_STIMMEN = Object.freeze([
  { id: 'de-DE-KatjaNeural', name: 'Katja', geschlecht: 'weiblich', land: 'Deutschland' },
  { id: 'de-DE-SeraphinaMultilingualNeural', name: 'Seraphina', geschlecht: 'weiblich', land: 'Deutschland' },
  { id: 'de-DE-AmalaNeural', name: 'Amala', geschlecht: 'weiblich', land: 'Deutschland' },
  { id: 'de-DE-TanjaNeural', name: 'Tanja', geschlecht: 'weiblich', land: 'Deutschland' },
  { id: 'de-DE-ConradNeural', name: 'Conrad', geschlecht: 'männlich', land: 'Deutschland' },
  { id: 'de-DE-ChristophNeural', name: 'Christoph', geschlecht: 'männlich', land: 'Deutschland' },
  { id: 'de-DE-FlorianMultilingualNeural', name: 'Florian', geschlecht: 'männlich', land: 'Deutschland' },
  { id: 'de-DE-KillianNeural', name: 'Killian', geschlecht: 'männlich', land: 'Deutschland' },
  { id: 'de-AT-IngridNeural', name: 'Ingrid', geschlecht: 'weiblich', land: 'Österreich' },
  { id: 'de-AT-JonasNeural', name: 'Jonas', geschlecht: 'männlich', land: 'Österreich' },
  { id: 'de-CH-JanNeural', name: 'Jan', geschlecht: 'männlich', land: 'Schweiz' },
  { id: 'de-CH-LeniNeural', name: 'Leni', geschlecht: 'weiblich', land: 'Schweiz' },
]);
const STIMMEN = new Set(DEUTSCHE_STIMMEN.map(s => s.id));

export const VOICESTUDIO_STIMMEN = Object.freeze([
  ['d4e2184c', 'Adrian'],
  ['c2461f81', 'Ben'],
  ['f0bcf6f7', 'David'],
  ['d9f7cc51', 'Iris'],
  ['29b11256', 'Leon'],
  ['f832aade', 'Lina'],
  ['59e8b6ab', 'Nora'],
  ['8e466e36', 'Viktor'],
  ['8736209a', 'christian'],
  ['91c6ab6d', 'friedrich'],
  ['8765ac10', 'helmut'],
  ['093a75d1', 'jarvis'],
  ['a83124a1', 'jonny'],
  ['b13bb9db', 'mark'],
  ['38b8e641', 'roger'],
  ['3d43e286', 'sebastian'],
].map(([id, name]) => ({ id, name, anbieter: 'voicestudio' })));
const VOICESTUDIO_STANDARD = 'd4e2184c';
const VOICESTUDIO_IDS = new Set(VOICESTUDIO_STIMMEN.map(s => s.id));

export function stimmeAusEnv(env = process.env) {
  const ausEnv = String(env.SPRACH_STIMME ?? '').trim();
  return STIMMEN.has(ausEnv) ? ausEnv : STANDARD_STIMME;
}

// Die Profilliste lebt in VoiceStudio. Ein kurzer Cache haelt die Einstellungen
// aktuell, ohne bei jedem Aufruf die API zu fragen; faellt die Abfrage aus,
// bleibt die eingebaute Liste als Rueckfall.
let profileStand = { zeit: 0, liste: null };
export async function voiceStudioStimmen() {
  if (profileStand.liste && Date.now() - profileStand.zeit < 60_000) return profileStand.liste;
  const key = process.env.VOICESTUDIO_KEY?.trim();
  if (!key) return VOICESTUDIO_STIMMEN;
  try {
    const antwort = await fetch(new URL('/profiles', VOICESTUDIO_URL), {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(4_000),
      redirect: 'error',
    });
    if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    const daten = await antwort.json();
    const roh = Array.isArray(daten) ? daten : Array.isArray(daten?.profiles) ? daten.profiles : [];
    const liste = roh
      .map(p => ({ id: String(p?.id ?? ''), name: String(p?.name ?? '') }))
      .filter(p => p.id)
      .map(p => ({ ...p, anbieter: 'voicestudio' }));
    if (!liste.length) throw new Error('leer');
    profileStand = { zeit: Date.now(), liste };
    return liste;
  } catch {
    return VOICESTUDIO_STIMMEN;
  }
}
const stimmenIds = () => (profileStand.liste ? new Set(profileStand.liste.map(s => s.id)) : VOICESTUDIO_IDS);

export async function stimmenAuswahl(standardStimme) {
  const voiceStudio = await voiceStudioStimmen();
  return {
    stimmen: DEUTSCHE_STIMMEN,
    standard: standardStimme,
    standardAnbieter: STANDARD_ANBIETER,
    anbieter: {
      edge: { stimmen: DEUTSCHE_STIMMEN, standard: standardStimme },
      voicestudio: { stimmen: voiceStudio, standard: VOICESTUDIO_STANDARD },
    },
  };
}

// Steuerzeichen raus, damit SSML und Vorlesestimme nicht an unsichtbarem Zeug hängen bleiben.
function textBereinigen(text) {
  return String(text ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Edge TTS setzt den Text ungeschützt in SSML ein. Klammern und & müssen deshalb escaped werden,
// sonst bricht „Milch & Honig“ die Anfrage ab (oder formt eigene SSML-Tags).
function ssmlSicher(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function sprachEingabe(body, { standardStimme = STANDARD_STIMME } = {}) {
  const text = textBereinigen(body?.text);
  if (!text) throw new HttpError(400, 'Kein Text zum Vorlesen');
  if (text.length > MAX_SPRACH_TEXT) {
    throw new HttpError(413, `Der Text ist zu lang zum Vorlesen (höchstens ${MAX_SPRACH_TEXT} Zeichen)`);
  }
  const anbieter = body?.anbieter ?? STANDARD_ANBIETER;
  if (anbieter !== STANDARD_ANBIETER && anbieter !== 'voicestudio') throw new HttpError(400, 'Unbekannter Anbieter');
  if (body?.stimme != null && typeof body.stimme !== 'string') throw new HttpError(400, 'Unbekannte Stimme');
  const stimme = body?.stimme?.trim();
  const stimmen = anbieter === 'voicestudio' ? stimmenIds() : STIMMEN;
  if (stimme && !stimmen.has(stimme)) throw new HttpError(400, 'Unbekannte Stimme');
  return { text, anbieter, stimme: stimme || (anbieter === 'voicestudio' ? VOICESTUDIO_STANDARD : standardStimme) };
}

async function voiceStudioAudio(text, stimme, fristMs) {
  const key = process.env.VOICESTUDIO_KEY?.trim();
  const fehler = (grund) => new HttpError(502, `Vorlesen ist gerade nicht möglich (${grund})`);
  if (!key) throw fehler('VoiceStudio ist nicht konfiguriert');
  const body = new FormData();
  body.set('text', text);
  body.set('profile_id', stimme);
  body.set('effect_preset', 'raw');
  body.set('language', 'de');
  const signal = AbortSignal.timeout(fristMs);
  try {
    const url = new URL('/generate', process.env.VOICESTUDIO_URL?.trim() || VOICESTUDIO_URL);
    const antwort = await fetch(url, {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body, signal, redirect: 'error',
    });
    if (!antwort.ok) {
      await antwort.body?.cancel();
      throw fehler(`VoiceStudio meldet HTTP ${antwort.status}`);
    }
    if (antwort.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== VOICESTUDIO_AUDIO_TYP) {
      await antwort.body?.cancel();
      throw fehler('VoiceStudio hat kein WAV geliefert');
    }
    const audio = Buffer.from(await antwort.arrayBuffer());
    if (!audio.length) throw fehler('Leere Audioantwort von VoiceStudio');
    return audio;
  } catch (ursache) {
    if (ursache instanceof HttpError) throw ursache;
    if (signal.aborted) throw fehler('VoiceStudio: Zeitüberschreitung');
    throw fehler('VoiceStudio ist nicht erreichbar');
  }
}

// Einheiten und gängige Abkürzungen ausschreiben: Die Stimmen sollen
// "Kilokalorien" sagen statt "kcal" zu buchstabieren.
export function sprechText(text) {
  return String(text ?? '')
    .replace(/(\d(?:[.,]\d+)?)\s*kcal\b/gi, '$1 Kilokalorien')
    .replace(/(\d(?:[.,]\d+)?)\s*kJ\b/g, '$1 Kilojoule')
    .replace(/(\d(?:[.,]\d+)?)\s*mg\b/gi, '$1 Milligramm')
    .replace(/(\d(?:[.,]\d+)?)\s*[µu]g\b/gi, '$1 Mikrogramm')
    .replace(/(\d(?:[.,]\d+)?)\s*kg\b/gi, '$1 Kilogramm')
    .replace(/(\d(?:[.,]\d+)?)\s*ml\b/gi, '$1 Milliliter')
    .replace(/(\d(?:[.,]\d+)?)\s*cl\b/gi, '$1 Zentiliter')
    .replace(/(\d(?:[.,]\d+)?)\s*dl\b/gi, '$1 Deziliter')
    .replace(/(\d(?:[.,]\d+)?)\s*g\b/g, '$1 Gramm')
    .replace(/(\d(?:[.,]\d+)?)\s*l\b/g, '$1 Liter')
    .replace(/(\d(?:[.,]\d+)?)\s*%/g, '$1 Prozent')
    .replace(/(\d(?:[.,]\d+)?)\s*°C\b/g, '$1 Grad Celsius')
    .replace(/(\d(?:[.,]\d+)?)\s*EL\b/g, '$1 Esslöffel')
    .replace(/(\d(?:[.,]\d+)?)\s*TL\b/g, '$1 Teelöffel')
    .replace(/(\d(?:[.,]\d+)?)\s*Msp\.?(?=\s|$)/gi, '$1 Messerspitze')
    .replace(/(\d(?:[.,]\d+)?)\s*Stk\.?(?=\s|$)/gi, '$1 Stück')
    .replace(/(\d(?:[.,]\d+)?)\s*St\.\s*/g, '$1 Stück ')
    .replace(/(\d(?:[.,]\d+)?)\s*Port\.?(?=\s|$)/gi, '$1 Portionen')
    .replace(/(\d(?:[.,]\d+)?)\s*Pck\.?(?=\s|$)/gi, '$1 Päckchen')
    .replace(/(\d(?:[.,]\d+)?)\s*Scheiben?\b/gi, '$1 Scheiben')
    .replace(/(\d(?:[.,]\d+)?)\s*Zehen?\b/gi, '$1 Zehen')
    .replace(/\bz\.\s*B\.\s*/gi, 'zum Beispiel ')
    .replace(/\bca\.\s*/gi, 'circa ')
    .replace(/\bbzw\.\s*/gi, 'beziehungsweise ')
    .replace(/\busw\.\s*/gi, 'und so weiter ')
    .replace(/\bDr\.\s*/g, 'Doktor ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Liefert den fertigen Audiopuffer. Dienstfehler enden als 502.
export async function sprachAudio(text, {
  anbieter = STANDARD_ANBIETER,
  stimme = anbieter === 'voicestudio' ? VOICESTUDIO_STANDARD : STANDARD_STIMME,
  fristMs = anbieter === 'voicestudio' ? VOICESTUDIO_FRIST_MS : 20000,
} = {}) {
  if (!text) throw new HttpError(400, 'Kein Text zum Vorlesen');
  const sprechbar = sprechText(text);
  if (anbieter === 'voicestudio') {
    return voiceStudioAudio(sprechbar, stimme, fristMs);
  }
  const tts = new MsEdgeTTS();
  let frist;
  try {
    await tts.setMetadata(stimme, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(ssmlSicher(sprechbar));
    const stuecke = [];
    await new Promise((fertig, scheitern) => {
      frist = setTimeout(() => {
        audioStream.destroy(new Error('Zeitüberschreitung'));
        scheitern(new Error('Zeitüberschreitung'));
      }, fristMs);
      audioStream.on('data', stueck => stuecke.push(Buffer.from(stueck)));
      audioStream.once('end', fertig);
      audioStream.once('error', scheitern);
    });
    const audio = Buffer.concat(stuecke);
    if (!audio.length) throw new Error('Leere Audioantwort');
    return audio;
  } catch (fehler) {
    if (fehler instanceof HttpError) throw fehler;
    throw new HttpError(502, `Vorlesen ist gerade nicht möglich (${fehler.message})`);
  } finally {
    clearTimeout(frist);
    try { tts.close(); } catch { /* Verbindung war schon zu */ }
  }
}
