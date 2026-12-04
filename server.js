import './src/env.js';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openDb } from './src/db.js';
import { setBenutzerDatenbank } from './src/profil-datei.js';
import { createHandler } from './src/app.js';
import { voiceStudioStimmen } from './src/sprache.js';
import { erststart } from './src/bootstrap.js';
import { migrateAccountFiles } from './src/migration-files.js';
import { pfadeFuer } from './src/profil-datei.js';
import { offClientFromEnv } from './src/off-client.js';
import { processAccountQueues } from './src/off-queue.js';
import { photoEstimatorFromEnv } from './src/photo-estimation.js';
import { zugangFromEnv } from './src/zugang.js';
import { oeffneKontenDb } from './src/konten.js';
import { kontoSecretPruefen } from './src/konto.js';

const root = dirname(fileURLToPath(import.meta.url));
// S-01: Der Konto-Sitzungsschlüssel muss ein eigenes Geheimnis mit mindestens 32 Zeichen sein.
// Er wird nicht mehr aus dem Tor-Passwort abgeleitet; ohne ihn startet die App nicht.
try { kontoSecretPruefen(); } catch (e) {
  console.error('Startfehler: ' + e.message);
  process.exit(1);
}
const dataDir = process.env.DATA_DIR ?? join(root, 'data');
mkdirSync(dataDir, { recursive: true });
const katalogDb = process.env.KATALOG_DB ?? join(dataDir, 'katalog.db');
const userDb = process.env.USER_DB ?? join(root, 'User', 'beispiel', 'daten.db');
setBenutzerDatenbank(userDb);
const db = openDb(userDb, { katalog: katalogDb });
// Einmalige Datei-Migrationen: Profil, UI, Agent-Flags, Vorrat/Einkauf, alte
// Memory-/Verdichtungsdateien. Danach bleiben nur DB, Chat-Transport und Bilder.
try { migrateAccountFiles(db, pfadeFuer(dirname(userDb))); }
catch (e) { console.error('Datei-Migration: ' + e.message); }
// Zentrale Konten-Datenbank (Anmeldung + Einladungen) anlegen, falls sie fehlt.
try { oeffneKontenDb().close(); } catch (e) { console.error('Konten-Datenbank: ' + e.message); }
const port = Number(process.env.PORT ?? 8787);
// G5: Standardmäßig nur lokal erreichbar. Für Zugriff aus dem Heimnetz bewusst HOST=0.0.0.0 setzen und
// in diesem Fall einen Reverse-Proxy mit Anmeldung davorhängen (die API selbst hat keine Anmeldung).
const host = process.env.HOST ?? '127.0.0.1';
// G5: Erlaubte Host-Köpfe. Standard sind Loopback und die eigenen Netzwerkadressen; hinter einem
// Reverse-Proxy mit Domain gehört dieser Name in APP_HOSTS (Komma-getrennt), sonst antwortet der Server 421.
const allowedHosts = process.env.APP_HOSTS ?? '';
// Optionaler Schutz für den LAN-Betrieb; für das offene Internet bleibt ein TLS-Proxy mit Anmeldung Pflicht.
const basicAuth = process.env.APP_PASSWORD
  ? { user: process.env.APP_USER ?? 'mahlzeit', password: process.env.APP_PASSWORD }
  : null;
if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !basicAuth) {
  console.warn('Achtung: Der Server ist nicht nur lokal erreichbar und hat keine eigene Anmeldung. '
    + 'Bitte einen Reverse-Proxy mit Anmeldung und HTTPS davorhängen (siehe README, Abschnitt Sicherheitsmodell).');
}
const katalogDir = process.env.KATALOG_DIR ?? join(root, 'katalog'); // Bilder unter /bilder/…
// G3: Beim allerersten Start Startrezepte und Katalog anlegen; ein Fehler beim Import darf den Start nicht verhindern.
try {
  erststart(db, katalogDir, (m) => console.log(m));
} catch (e) {
  console.error('Erster Start: Katalog nicht importiert — ' + e.message);
}
// O2: selbst erfasste Produktfotos liegen bei den Katalogbildern unter bilder/produkte.
// Über FOTO_DIR umstellbar; der Ordner wird im Container separat beschreibbar eingebunden.
const fotoDir = process.env.FOTO_DIR ?? join(root, 'katalog', 'bilder', 'produkte');
mkdirSync(fotoDir, { recursive: true });
const photoDir = fotoDir;
// O1/O3: Live-Abfrage bei Open Food Facts; Zielserver über OFF_BASE, Standard ist die Produktion.
const offClient = offClientFromEnv();
const photoEstimator = photoEstimatorFromEnv();
// Eigener Zugang (Passwort + Cookie). S-06: Ohne ZUGANG_PASSWORT oder APP_PASSWORD startet die App nicht;
// sonst wäre die öffentliche Domain offen.
const zugang = zugangFromEnv();
if (!zugang && !basicAuth) {
  console.error('Startfehler: Weder ZUGANG_PASSWORT noch APP_PASSWORD ist gesetzt. '
    + 'Ohne Passwort startet die App nicht.');
  process.exit(1);
}
const server = createServer(createHandler(db, join(root, 'public'), { katalogDir, katalogDb, offClient, photoDir, allowedHosts, basicAuth, zugang, photoEstimator, impressum: { name: process.env.IMPRESSUM_NAME ?? '', mail: process.env.IMPRESSUM_MAIL ?? '' } }));
server.listen(port, host, () => {
  // Die tatsächliche Adresse nennen (PORT=0 wählt einen freien Port; der Rauchtest liest sie hier).
  const adresse = server.address();
  console.log(`Kostbar läuft auf http://${adresse.address}:${adresse.port}  (Daten: ${dataDir}, Katalog: ${katalogDir}, Produktbilder: ${fotoDir}, Teilen: ${offClient.hasCredentials ? 'Konto hinterlegt' : 'kein OFF-Konto'})`);
  // Neue VoiceStudio-Profile sollen ohne Neustart in der Stimmenauswahl erscheinen.
  voiceStudioStimmen().catch(() => {});
});

// O4: offene Uploads beim Start und danach alle 15 Minuten erneut versuchen. Ohne Konto passiert nichts.
const teilen = () => processAccountQueues(db, { offClient, photoDir, katalogDb, now: new Date(),
  onError: (error, slug) => console.error(`OFF-Warteschlange (${slug}):`, error.message) })
  .catch(e => console.error('OFF-Warteschlange:', e.message));
teilen();
setInterval(teilen, 15 * 60 * 1000).unref();
