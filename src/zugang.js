// Zugangsschutz: ein gemeinsames Passwort, danach ein signiertes Cookie für 30 Tage.
// Kein Konto, keine Datenbank, keine Mail — nur eine Tür, die zu ist.
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

const COOKIE = 'kostbar_zugang';
const DAUER = 60 * 60 * 24 * 30;

// Seiten, die auch ohne Anmeldung geladen werden dürfen, sonst käme man nie zum Passwortfeld.
export const OFFEN = new Set([
  '/impressum.js', '/login.html', '/login.css', '/login.js', '/registrieren.html', '/registrieren.js', '/recht.css', '/recht.js',
  '/logo.svg', '/icon-192.png', '/icon-512.png',
  '/manifest.webmanifest', '/api/zugang/login', '/api/zugang/logout',
  '/api/konto/google/start', '/api/konto/google/callback', '/api/konto/ich', '/api/konto/logout',
  '/benachrichtigungen.js',
  '/api/konto/app-anmelden', '/app-anmelden.html', '/app-anmelden.js', '/app-rueckkehr.js', '/app-rueckkehr.css',
]);

export function zugangFromEnv(env = process.env) {
  const passwort = env.ZUGANG_PASSWORT ?? '';
  if (!passwort) return null;
  return {
    benutzer: env.ZUGANG_BENUTZER || 'kostbar',
    passwort,
    // Ohne eigenes Secret wird eines aus dem Passwort abgeleitet — dann bleiben Anmeldungen nach einem
    // Passwortwechsel nicht gültig, was genau richtig ist.
    secret: env.ZUGANG_SECRET || createHmac('sha256', 'kostbar-zugang').update(passwort).digest('hex'),
    tage: Number(env.ZUGANG_TAGE) > 0 ? Number(env.ZUGANG_TAGE) : 30,
  };
}

const gleich = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const zeichen = (token, secret) => createHmac('sha256', secret).update(token).digest('base64url');

function cookieWert(req) {
  for (const teil of String(req.headers.cookie ?? '').split(';')) {
    const [name, ...rest] = teil.trim().split('=');
    if (name === COOKIE) return rest.join('=');
  }
  return null;
}

// Gültig ist ein Cookie nur mit passender Signatur und nicht abgelaufenem Zeitstempel.
export function angemeldet(req, zugang) {
  const wert = cookieWert(req);
  if (!wert) return false;
  const [token, sig] = wert.split('.');
  if (!token || !sig || !gleich(sig, zeichen(token, zugang.secret))) return false;
  let daten;
  try { daten = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')); } catch { return false; }
  return daten && daten.u === zugang.benutzer && Number(daten.exp) > Date.now();
}

export function anmelden(body, zugang) {
  const benutzer = String(body?.benutzer ?? '').trim();
  const passwort = String(body?.passwort ?? '');
  // Benutzername ohne Rücksicht auf Groß-/Kleinschreibung, Passwort bleibt exakt.
  if (!gleich(benutzer.toLowerCase(), String(zugang.benutzer).toLowerCase()) || !gleich(passwort, zugang.passwort)) return null;
  const token = b64(JSON.stringify({ u: zugang.benutzer, exp: Date.now() + zugang.tage * 86400000, n: randomBytes(6).toString('hex') }));
  return { token: `${token}.${zeichen(token, zugang.secret)}`, tage: zugang.tage };
}

export function cookieKopf(wert, tage) {
  const teile = [`${COOKIE}=${wert}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (tage != null) teile.push(`Max-Age=${Math.max(0, Math.round(tage * 86400))}`);
  if (String(process.env.ZUGANG_SECURE ?? '1') === '1') teile.push('Secure');
  return teile.join('; ');
}

export const abmeldeKopf = () => cookieKopf('', 0);
