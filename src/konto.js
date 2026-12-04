// Konten und Anmeldung: Google-OAuth, Sitzungscookie, Einladungen.
// Die Konten liegen in User/user.db (src/konten.js), die Daten in User/<slug>/daten.db.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { oeffneKontenDb } from './konten.js';
import { benutzerAnlegen, benutzerSlug } from './users.js';

export const KONTO_COOKIE = 'kostbar_konto';
const COOKIE_TAGE = 30;

const env = process.env;

// S-01: Der Sitzungsschlüssel ist ein eigenes Geheimnis und wird nicht aus dem Tor-Passwort abgeleitet.
// Mindestens 32 Zeichen; server.js bricht beim Start ab, wenn er fehlt.
export function kontoSecretPruefen(quelle = process.env) {
  const wert = String(quelle.KONTO_SECRET ?? '');
  if (wert.length < 32) {
    throw new Error('KONTO_SECRET fehlt oder ist zu kurz (mindestens 32 Zeichen). Bitte ein eigenes Zufallsgeheimnis setzen, z. B. mit "openssl rand -hex 32".');
  }
  return wert;
}

const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64url');
const signatur = (text) => createHmac('sha256', kontoSecretPruefen()).update(text).digest('base64url');
const gleich = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

function cookieWert(req, name) {
  for (const teil of String(req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = teil.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

export const sitzungCookie = (kontoId) => {
  const text = b64(JSON.stringify({ k: Number(kontoId), exp: Date.now() + COOKIE_TAGE * 86400000, n: randomBytes(6).toString('hex') }));
  return { name: KONTO_COOKIE, value: `${text}.${signatur(text)}`, tage: COOKIE_TAGE };
};
export const abmeldeCookie = () => ({ name: KONTO_COOKIE, value: '', tage: 0 });

export function kontoAusRequest(req) {
  const wert = cookieWert(req, KONTO_COOKIE);
  if (!wert) return null;
  const [text, sig] = wert.split('.');
  if (!text || !sig || !gleich(sig, signatur(text))) return null;
  let daten;
  try { daten = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')); } catch { return null; }
  if (!daten || Number(daten.exp) <= Date.now()) return null;
  const db = oeffneKontenDb();
  try { return db.prepare('SELECT * FROM konten WHERE id=? AND gesperrt=0').get(Number(daten.k)) ?? null; }
  finally { db.close(); }
}

export function kontoNachEmail(email) {
  const db = oeffneKontenDb();
  try { return db.prepare('SELECT * FROM konten WHERE email=? AND gesperrt=0').get(String(email).toLowerCase()) ?? null; }
  finally { db.close(); }
}

// Login mit Kontoname, Slug oder E-Mail. Der Slug ist die stabile, eindeutige Kennung.
export function kontoNachBenutzer(benutzer) {
  const wert = String(benutzer ?? '').trim();
  if (!wert) return null;
  const slug = benutzerSlug(wert);
  const db = oeffneKontenDb();
  try {
    return db.prepare(`SELECT * FROM konten
      WHERE gesperrt=0 AND (slug=? OR lower(name)=lower(?) OR lower(email)=lower(?))
      ORDER BY id LIMIT 1`).get(slug, wert, wert) ?? null;
  } finally { db.close(); }
}

// Streng: zuerst die feste Google-Kennung (sub). Nur wenn das Konto noch keine hat und die
// E-Mail exakt passt, wird sie einmalig verknüpft. Eine andere Kennung auf derselben Adresse wird abgewiesen.
export function kontoNachGoogle(sub, email) {
  const kennung = String(sub ?? '').trim();
  const mail = String(email ?? '').trim().toLowerCase();
  const db = oeffneKontenDb();
  try {
    if (kennung) {
      const direkt = db.prepare('SELECT * FROM konten WHERE google_sub=? AND gesperrt=0').get(kennung);
      if (direkt) return direkt;
    }
    if (!mail) return null;
    const perMail = db.prepare('SELECT * FROM konten WHERE email=? AND gesperrt=0').get(mail);
    if (!perMail) return null;
    if (perMail.google_sub) return perMail.google_sub === kennung ? perMail : null;
    if (!kennung) return null;
    db.prepare('UPDATE konten SET google_sub=? WHERE id=?').run(kennung, perMail.id);
    return db.prepare('SELECT * FROM konten WHERE id=?').get(perMail.id);
  } finally { db.close(); }
}

export function kontoAnlegenDb(db, { name, email, passwortHash, googleSub, slug: slugWahl = null }) {
  // Anzeigename und Ordner-Slug sind getrennt: gleiche Namen sind erlaubt,
  // der Slug bleibt die eindeutige Kennung (z. B. bei zwei Google-Konten "Max").
  const slug = slugWahl ? benutzerSlug(slugWahl) : benutzerSlug(name);
  // S-17: Google-Konten haben kein Passwort. "google:<sub>" ist kein Hash und wird nie gespeichert.
  const hash = typeof passwortHash === 'string' && passwortHash && !passwortHash.startsWith('google:') ? passwortHash : '';
  const info = db.prepare('INSERT INTO konten(name, slug, email, passwort_hash, google_sub) VALUES (?,?,?,?,?)')
    .run(name, slug, email ? String(email).toLowerCase() : null, hash, googleSub ?? null);
  return db.prepare('SELECT * FROM konten WHERE id=?').get(Number(info.lastInsertRowid));
}

// S-17: Passwort-Hash im Format scrypt$<salt>$<hash> (base64url).
export function passwortHashen(passwort) {
  const salt = randomBytes(16).toString('base64url');
  const hash = scryptSync(String(passwort ?? ''), salt, 64).toString('base64url');
  return `scrypt$${salt}$${hash}`;
}

// S-17: Passwort prüfen. Platzhalter (google:*) und leere Werte werden immer abgelehnt; echte Hashes
// haben das Format scrypt$<salt>$<hash> und werden mit timingSafeEqual verglichen.
export function passwortPruefen(hash, passwort) {
  const gespeichert = String(hash ?? '');
  if (!gespeichert || gespeichert.startsWith('google:')) return false;
  const teile = gespeichert.split('$');
  if (teile.length !== 3) return false;
  const [verfahren, salt, wert] = teile;
  if (verfahren !== 'scrypt' || !salt || !wert) return false;
  let soll;
  try { soll = Buffer.from(wert, 'base64url'); } catch { return false; }
  if (!soll.length) return false;
  let ist;
  try { ist = scryptSync(String(passwort ?? ''), salt, soll.length); } catch { return false; }
  return ist.length === soll.length && timingSafeEqual(ist, soll);
}

// Einladung: Token prüfen und als benutzt markieren.
export function einladungPruefen(token) {
  if (!token) return null;
  const db = oeffneKontenDb();
  try {
    const row = db.prepare('SELECT * FROM einladungen WHERE token=?').get(String(token));
    if (!row || row.benutzt_am) return null;
    if (new Date(row.gueltig_bis).getTime() <= Date.now()) return null;
    return row;
  } finally { db.close(); }
}

export function einladungVerbrauchen(token, kontoName = null) {
  const db = oeffneKontenDb();
  try {
    db.prepare("UPDATE einladungen SET benutzt_am=datetime('now'), konto_name=? WHERE token=?")
      .run(kontoName ? String(kontoName).slice(0, 64) : null, String(token));
  } finally { db.close(); }
}

// Einladungen für neue Konten: ein Link, 24 Stunden gültig, einmal verwendbar.
export const EINLADUNG_STUNDEN = 24;

export function einladungenListe() {
  const db = oeffneKontenDb();
  try {
    return db.prepare('SELECT token, name, konto_name, gueltig_bis, benutzt_am, angelegt_am FROM einladungen ORDER BY angelegt_am DESC')
      .all()
      .map((row) => {
        const abgelaufen = !row.benutzt_am && new Date(row.gueltig_bis).getTime() <= Date.now();
        return {
          token: row.token,
          name: row.name ?? '',
          konto_name: row.konto_name ?? '',
          gueltig_bis: row.gueltig_bis,
          benutzt_am: row.benutzt_am ?? null,
          angelegt_am: row.angelegt_am,
          status: row.benutzt_am ? 'benutzt' : abgelaufen ? 'abgelaufen' : 'offen',
        };
      });
  } finally { db.close(); }
}

export function einladungAnlegen({ name = null, stunden = EINLADUNG_STUNDEN } = {}) {
  const token = randomBytes(18).toString('base64url');
  const gueltig = Math.max(1, Math.min(720, Number(stunden) || EINLADUNG_STUNDEN));
  const db = oeffneKontenDb();
  try {
    const eintrag = db.prepare("INSERT INTO einladungen (token, name, gueltig_bis) VALUES (?, ?, datetime('now', ?)) RETURNING token, name, gueltig_bis, angelegt_am")
      .get(token, name ? String(name).trim().slice(0, 48) : null, `+${gueltig} hours`);
    return { ...eintrag, name: eintrag.name ?? '', status: 'offen' };
  } finally { db.close(); }
}

export function einladungLoeschen(token) {
  const db = oeffneKontenDb();
  try { return db.prepare('DELETE FROM einladungen WHERE token=?').run(String(token)).changes > 0; }
  finally { db.close(); }
}

// ---------- Google ----------
export function googleKonfiguration() {
  const pfad = env.GOOGLE_CLIENT_JSON || '';
  if (pfad && existsSync(pfad)) {
    try {
      const roh = JSON.parse(readFileSync(pfad, 'utf8'));
      const web = roh.web || roh.installed || {};
      if (web.client_id && web.client_secret) {
        return {
          clientId: web.client_id, clientSecret: web.client_secret,
          redirectUri: env.GOOGLE_REDIRECT_URI || 'https://beispiel.de/api/konto/google/callback',
          authUri: web.auth_uri || 'https://accounts.google.com/o/oauth2/v2/auth',
          tokenUri: web.token_uri || 'https://oauth2.googleapis.com/token',
        };
      }
    } catch { /* fällt unten durch */ }
  }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    return {
      clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: env.GOOGLE_REDIRECT_URI || 'https://beispiel.de/api/konto/google/callback',
      authUri: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUri: 'https://oauth2.googleapis.com/token',
    };
  }
  return null;
}

export function googleStartUrl(token = '', app = false, auth = false) {
  const cfg = googleKonfiguration();
  if (!cfg) return null;
  const state = b64(JSON.stringify({ t: token || null, app: Boolean(app), auth: Boolean(app && auth), exp: Date.now() + 10 * 60000, n: randomBytes(8).toString('hex') }));
  const zustand = `${state}.${signatur(state)}`;
  const url = new URL(cfg.authUri);
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', cfg.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', zustand);
  url.searchParams.set('access_type', 'online');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

// Einmal-Code für die App: überbrückt die getrennten Cookie-Speicher von Chrome (OAuth) und WebView.
// Gespeichert wird nur der Hash, gültig fünf Minuten, einmal einlösbar.
const appCodeHash = (code) => createHmac('sha256', 'kostbar-app-code').update(String(code)).digest('hex');

export function appCodeAnlegen(kontoId) {
  const code = randomBytes(24).toString('base64url');
  const db = oeffneKontenDb();
  try {
    db.prepare("DELETE FROM app_anmelde_codes WHERE gueltig_bis <= datetime('now')").run();
    db.prepare("INSERT INTO app_anmelde_codes (code_hash, konto_id, gueltig_bis) VALUES (?, ?, datetime('now', '+5 minutes'))")
      .run(appCodeHash(code), Number(kontoId));
  } finally { db.close(); }
  return code;
}

export function appCodeEinloesen(code) {
  const wert = String(code ?? '').trim();
  if (!wert) return null;
  const hash = appCodeHash(wert);
  const db = oeffneKontenDb();
  try {
    const zeile = db.prepare("SELECT * FROM app_anmelde_codes WHERE code_hash=? AND benutzt_am IS NULL AND gueltig_bis > datetime('now')").get(hash);
    if (!zeile) return null;
    const treffer = db.prepare("UPDATE app_anmelde_codes SET benutzt_am=datetime('now') WHERE code_hash=? AND benutzt_am IS NULL").run(hash);
    if (Number(treffer.changes) !== 1) return null;
    return db.prepare('SELECT * FROM konten WHERE id=? AND gesperrt=0').get(Number(zeile.konto_id)) ?? null;
  } finally { db.close(); }
}

export function googleStateLesen(state) {
  const [text, sig] = String(state ?? '').split('.');
  if (!text || !sig || !gleich(sig, signatur(text))) return null;
  try {
    const daten = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (!daten || Number(daten.exp) <= Date.now()) return null;
    return daten;
  } catch { return null; }
}

export async function googleCodeTauschen(code) {
  const cfg = googleKonfiguration();
  if (!cfg) throw new Error('Google ist nicht eingerichtet');
  const antwort = await fetch(cfg.tokenUri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(code), client_id: cfg.clientId, client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri, grant_type: 'authorization_code',
    }),
  });
  const daten = await antwort.json().catch(() => ({}));
  if (!antwort.ok || !daten.access_token) throw new Error(daten.error_description || 'Google-Anmeldung fehlgeschlagen');
  return daten;
}

export async function googleNutzer(accessToken) {
  const antwort = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!antwort.ok) throw new Error('Google-Profil nicht lesbar');
  return antwort.json();
}
