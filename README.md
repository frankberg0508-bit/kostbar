# Kostbar

**Planen, essen, verstehen.** Kostbar schlägt eine Woche passend zu Person und optionalem Diabetesbezug
vor. Tatsächlich Gegessenes kann freiwillig per Suche, Produkt, Rezept oder Foto erfasst werden. Die App
zeigt Tagesbudget, Makros, Restwerte und Statistiken über 7, 30, 90 und 365 Tage. Planung funktioniert
weiterhin vollständig ohne Tagebuch.

Läuft als Website und installierbare PWA im Browser, auf dem Handy zuerst gedacht. Deutsch.
Kein Cloud-Zwang, kein Konto, keine Preise. Alle Daten bleiben in einer SQLite-Datei auf dem eigenen Rechner.

**Aktueller UI-Stand (20.11.2026, V3):** Die Startansicht ist **Heute**. Die Hauptnavigation führt zu
**Heute**, **Woche**, **Rezepte**, **Produkte** und **Profil**. Statistik, Foto-Prüfmodus, Gewichtstrend und
das optionale Diabetes-Tagebuch sind eingebunden.

## Schnellstart

Voraussetzung: **Node.js ≥ 22.13** (dringend empfohlen: 22.18 oder neuer).

```bash
npm install                 # Abhängigkeiten, u. a. msedge-tts und das Claude-SDK
cp .env.example .env        # KONTO_SECRET und ZUGANG_PASSWORT eintragen
npm run import              # Katalog aus katalog/*.json erzeugen
KATALOG_DB=data/kostbar-alt.db npm start
```

Ohne `KONTO_SECRET` (mindestens 32 Zeichen) und `ZUGANG_PASSWORT` startet der Server nicht.

**Der Produktkatalog ist nicht Teil des Repositories** — er ist rund 130 MB groß und wird aus
`katalog/*.json` erzeugt (`npm run import`) oder aus Open Food Facts geladen (`npm run import:off`,
dauert lange). Fehlt er, bricht der Start mit einem Hinweis ab, statt still mit leerem Katalog zu laufen.

Dann <http://localhost:8787> öffnen. Beim ersten Start legt die App die persönliche Datenbank
`User/beispiel/daten.db` an und schreibt die Startrezepte.

Beim ersten Start erscheint „Heute“ mit Standardzielen. Unter **Profil** lässt sich das persönliche Profil
einrichten; bis dahin bleibt die App mit neutralen Werten nutzbar.

## Was die App kann

- **Rezepte**: Kategorien mit Bildern, Suche, Filter, Detailansicht und eigene Rezepte.
- **Für dich**: Swipe-Karten für Frühstück, Mittagessen, Abendbrot, Dessert, Getränke und Snacks. Rechts
  bedeutet „mag ich“, links „mag ich nicht“; ein Wisch ändert ausschließlich Vorlieben.
- **Produkte**: 232.389 Produkte aus Open Food Facts in zwölf Ordnern, Unterordner, echte Seiten und Suche.
- **Ernährungstagebuch**: freie Erfassung über gemeinsame Suche, Katalog-Snapshot, Bearbeiten und Löschen.
- **Statistik**: Kalorien, Makros, Zieltreffer und Trends für 7, 30, 90 und 365 Tage.
- **Foto als Entwurf**: Kamera/Datei, Vorschau und verpflichtende Prüfung. Ohne konfigurierten Dienst bleibt
  der manuelle Prüfweg aktiv; nichts wird automatisch eingetragen.
- **Gewicht (optional)**: Einträge, 7-Tage-Mittel und Trend.
- **Wochenplan** mit Abwechslung (dasselbe Gericht höchstens zweimal pro Woche, nie am Folgetag),
  Tauschen in einem Tipp, fester Eintrag für z. B. Kantine.
- **Portionen für dich**: Jede Mahlzeit hat einen Anteil am Tagesziel; Zutaten werden auf deine Portion
  skaliert und in Alltagsmaß gerundet („3½ Kartoffeln", „75 g Reis").
- **Freundliche Oberfläche**: Startseite „Heute" mit Bildkarten und einem Satz, warum das Gericht passt;
  Tagesbilanz in Worten statt Zahlenwand; Wochenbilanz; helles und dunkles Design.
- **Blutzucker-Tagebuch (freiwillig)**: Messwerte werden der Mahlzeit zugeordnet; ab drei Werten passt
  sich der Plan **langsam** an (höchstens 5 g Kohlenhydrate pro Woche, nie unter 130 g am Tag). Mit
  Sicherheitshinweisen und CSV-Export für Arzt oder Beratung. Keine Insulinempfehlungen.
- **Einkaufsliste** aus dem Plan: zusammengefasst, nach Abteilung sortiert, auf ganze Packungen
  aufgerundet, Abhaken je Woche gespeichert.
- **Sprache (nur in der Android-App)**: Mikrofonknopf neben dem Chat-Eingabefeld diktiert über die
  native Android-Spracherkennung ins Feld (ohne automatisch zu senden); Antworten lassen sich vorlesen
  und wieder stoppen. Im Browser bleibt beides unsichtbar.
- **Open Food Facts — geben und nehmen**: Unbekannter Barcode? Die App fragt Open Food Facts live und
  speichert den Treffer. Ist ein Produkt nirgends bekannt, erfasst du es einmal (Foto der Vorderseite und
  der Nährwerttabelle, Barcode, Name, Füllmenge). Auf Wunsch wird es an Open Food Facts geteilt —
  standardmäßig **aus**, und nur mit eigenem Konto.

## Konfiguration

Alles über Umgebungsvariablen, nichts in Dateien:

| Variable | Bedeutung | Standard |
|---|---|---|
| `KONTO_SECRET` | Schlüssel zum Signieren der Anmelde-Cookies, mindestens 32 Zeichen. **Pflicht.** Ohne ihn startet der Server nicht. | — |
| `ZUGANG_PASSWORT` | Passwort für den Vorhang vor der App. **Pflicht** im Mehrkontenbetrieb, sonst startet der Server nicht. | — |
| `ZUGANG_BENUTZER` | Benutzername für den Vorhang | `kostbar` |
| `PORT` | Port des Servers (`0` wählt einen freien Port) | `8787` |
| `HOST` | Adresse, auf der der Server lauscht | `127.0.0.1` |
| `DATA_DIR` | Ordner für Datenbank und Fotos | `./data` |
| `KATALOG_DIR` | Ordner mit Katalog und Bildern | `./katalog` |
| `OFF_BASE` | Zielserver für Open Food Facts | `https://world.openfoodfacts.org` |
| `OFF_USER` | Benutzername des OFF-Kontos (nur zum Teilen) | — |
| `OFF_PASSWORD` | Passwort des OFF-Kontos (nur zum Teilen) | — |
| `APP_HOSTS` | zusätzlich erlaubte Host-Namen (Komma-getrennt), z. B. die Domain des Reverse-Proxy | — |
| `APP_USER` | Benutzername, wenn `APP_PASSWORD` gesetzt ist | `mahlzeit` |
| `APP_PASSWORD` | optionaler HTTP-Basic-Schutz für alle Anfragen (für LAN-Betrieb; TLS macht der Proxy) | — |
| `BACKUP_DIR` | Zielordner für `npm run backup` | `data/sicherungen` |
| `BACKUP_KEEP` | wie viele Sicherungen aufbewahrt werden | `7` |
| `PHOTO_ESTIMATION_URL` | optionaler HTTPS-Dienst für Foto-Entwürfe | — |
| `PHOTO_ESTIMATION_TOKEN` | optionales Bearer-Token, nur in der Serverumgebung | — |
| `PHOTO_ESTIMATION_TIMEOUT_MS` | Zeitlimit des Foto-Dienstes | `15000` |
| `SPRACH_STIMME` | Stimme für `POST /api/sprache` (nur die deutschen Edge-Stimmen aus `src/sprache.js`) | `de-DE-KatjaNeural` |
| `VOICESTUDIO_URL` | Basis-URL eines VoiceStudio-Servers als zweiter Vorlese-Anbieter | — |
| `VOICESTUDIO_KEY` | API-Schlüssel für VoiceStudio | — |
| `IMPRESSUM_NAME` | Name des Betreibers im Impressum | Platzhalter |
| `IMPRESSUM_MAIL` | Kontaktadresse im Impressum | Platzhalter |
| `KATALOG_DB` | Pfad zur Katalogdatenbank | `data/katalog.db` |

Der Server lauscht standardmäßig nur auf dem eigenen Rechner. Für den Zugriff vom Handy im Heimnetz
`HOST=0.0.0.0` setzen — und dann entweder `APP_PASSWORD` (HTTP-Basic, nur über TLS wirklich sicher) oder
einen Reverse-Proxy mit Anmeldung davorhängen. Die App enthält Gesundheitsdaten. Einzelheiten unter
[Sicherheitsmodell](#sicherheitsmodell).

Der Server prüft den `Host`-Kopf jeder Anfrage gegen eine Allowlist (Loopback und die eigenen
Netzwerkadressen). Hinter einem Reverse-Proxy mit Domain muss dieser Name in `APP_HOSTS` stehen und der
Proxy den ursprünglichen `Host` weiterreichen (`proxy_set_header Host $host;`), sonst antwortet die App
mit 421.

### Sprache

`POST /api/sprache` nimmt `{ text, stimme? }` (höchstens 2000 Zeichen) und antwortet mit `audio/mpeg`.
Fehler kommen als JSON (`400` leerer/unbekannter Fall, `413` zu lang, `502` wenn Edge TTS nicht
antwortet). Die Route ist wie alle `/api`-Routen anmeldepflichtig und läuft über Microsoft Edge TTS
(`msedge-tts`), also nur mit Internet. Standardstimme ist `de-DE-KatjaNeural`; geprüft wurden außerdem
Tanja, Amala (weiblich), Conrad, Christoph (männlich) und die multilingualen Seraphina und Florian.
Katja klang am ausgewogensten und sprach am ruhigsten; Seraphina ist etwas heller und langsamer.
Die Stimmenwahl steckt in `DEUTSCHE_STIMMEN` in `src/sprache.js`.

Die Spracheingabe nutzt `@capacitor-community/speech-recognition` und erscheint nur, wenn
`Capacitor.isNativePlatform()` auf Android zutrifft. Einen Web-Speech-Rückfall gibt es bewusst nicht.

`OFF_USER` und `OFF_PASSWORD` gehören **nicht** ins Repository, nicht in Logs und nicht in den Browser.
Für Unraid liegen sie in der ignorierten, nur für root lesbaren Datei `privat/off.env`, die beim
Containerstart mit `--env-file` eingelesen wird.
Ohne Konto funktioniert alles außer dem Teilen; die Oberfläche sagt das auch.

## Befehle

```bash
npm start          # Server starten (legt beim ersten Start Datenbank und Katalog an)
npm test           # alle Tests (node --test)
npm run seed       # nur die Startrezepte (idempotent)
npm run import     # Katalog neu einlesen: Zutaten, Produkte, Rezepte, externe Rezepte, KI-Bilder (idempotent)
npm run import:off # großer Open-Food-Facts-Import (optional, ~12 Minuten, einige GB)
npm run backup     # konsistente Sicherung von Datenbank und Fotos nach data/sicherungen/
```

## Wo die Daten liegen

`data/` ist per `.gitignore` ausgeschlossen und gehört niemandem außer dir:

- `User/<name>/daten.db` — persönliche SQLite (Profil, Tagebuch, Gewicht, Wasser, Pläne, Blutzucker, Einkaufslisten)
- `data/katalog.db` — Katalog (Produkte, Rezepte, Zutaten), nur lesend angehängt
- `data/kostbar-alt.db` — die alte Gesamtdatei aus der Mahlzeit-Zeit, nur noch als Rückweg
- `data/fotos/` — selbst erfasste Produktfotos

Sicherung: Die Datenbank läuft im WAL-Modus. Bei laufendem Server einfach den Ordner zu kopieren kann eine
unvollständige Kopie ergeben. `npm run backup` zieht deshalb im laufenden Betrieb eine konsistente
Momentaufnahme (`VACUUM INTO`) und kopiert `data/fotos/` mit:

```
npm run backup            # → data/sicherungen/kostbar-2026-11-18t22-45-10/{daten.db,katalog.db,fotos/}
BACKUP_KEEP=30 npm run backup
```

Ältere Sicherungen werden nach `BACKUP_KEEP` (Standard 7) entfernt; andere Ordner im Ziel bleiben
unangetastet. Die Fotos unter `data/fotos/` gehören mit ins Backup — sie lassen sich sonst nicht
wiederherstellen. Zum Zurückspielen den Server beenden, den Ordner `data/` sichern und den Inhalt der
gewünschten Sicherung nach `data/` kopieren.

## Aufbau

```
server.js            Start: DB öffnen, erster Start, statische Dateien + API
src/db.js            Schema und Migrationen (PRAGMA user_version)
src/bootstrap.js     Erster Start: Startrezepte anlegen, Katalog importieren
src/planner.js       Wochenplan (rein, ohne DB)
src/nutrition-diary.js  Ernährungstagebuch, Snapshots und gemeinsame Lebensmittelsuche
src/nutrition-stats.js  Auswertung für 7/30/90/365 Tage
src/day-overview.js  Verbindet Ziele, Tagebuch und Tagesplan
src/meal-actions.js  Geplante Mahlzeit einmalig ins Tagebuch übernehmen
src/preferences.js   Swipe-Kategorien und Nutzerpräferenzen
src/photo-estimation.js  Foto-Prüfung und optionaler Provider-Adapter
src/sprache.js       Sprache: Text prüfen und über Edge TTS als MP3 erzeugen
src/progress.js      Gewichtsvalidierung und Trend (rein)
src/progress-store.js  Gewichtseinträge in SQLite
src/portion.js       Portionen, Alltagsmaß, KH-Ausgleich
src/taste.js         freier Zucker, Genuss, Abneigungen, vegetarisch
src/shopping.js      Einkaufsliste
src/glucose.js       Blutzucker-Regeln (rein)
src/off-client.js    Open Food Facts: Abfrage und Upload
src/off-share.js     Produkt erfassen, Fotos, Warteschlange
public/              PWA: HTML, CSS, Vanilla-JS, Service Worker, Icons
scripts/             seed.js, import-katalog.js, import-off.js, backup.js
katalog/             Katalogdaten und Bilder (Quellen: katalog/QUELLEN.md)
test/                node --test, ein Test je Anforderung
Dockerfile           Container für den Dauerbetrieb (Daten und Katalog als Volumes)
compose.yaml         Start mit docker compose, Port nur an 127.0.0.1
deploy/              Beispiel eines Reverse-Proxy mit Anmeldung (Caddy)
SECURITY.md          Sicherheitsmodell und Meldeweg
```

## Dokumentation

Die Anleitung steht vollständig in dieser README. Planung, Spezifikationen, Recherche und Übergaben
liegen bewusst nicht im Repository — sie sind Arbeitsmaterial und wechseln täglich.

## Dauerbetrieb (Unraid/Container)

`Dockerfile` und `compose.yaml` starten die App ohne npm-Installation. `data/` und `katalog/` bleiben
außerhalb des Images und werden eingebunden; der Port hängt nur an `127.0.0.1`.

```bash
export APP_HOSTS=mahlzeit.example.org      # Domain des Reverse-Proxy
# OFF_USER/OFF_PASSWORD nur setzen, wenn geteilt werden soll
docker compose up -d --build
docker compose logs -f
```

Davor einen Reverse-Proxy mit Anmeldung und TLS setzen (Beispiel: `deploy/Caddyfile.example`; auf Unraid
ebenso mit Nginx Proxy Manager oder SWAG möglich). Der Proxy muss `Host` unverändert weiterreichen, und
sein Name muss in `APP_HOSTS` stehen.

Sicherung im Dauerbetrieb täglich per User-Script/cron:

```bash
docker compose exec mahlzeit node scripts/backup.js
```

Die Sicherungen liegen dann unter `data/sicherungen/` auf dem Host (Anzahl über `BACKUP_KEEP`).
`docker compose down` stoppt die App; die Daten bleiben erhalten.

## Sicherheitsmodell

Kostbar ist für **eine Person** gedacht. Eine Benutzerverwaltung gibt es nicht; optional schützt
`APP_PASSWORD` alle Anfragen per HTTP-Basic. Daraus folgen drei Regeln:

1. **Nur lokal starten** (Standard `127.0.0.1`). Für Handy oder andere Geräte einen Reverse-Proxy mit
   Anmeldung und HTTPS davorhängen; `HOST=0.0.0.0` allein gibt jedem im Netz Lese- und Schreibzugriff auf
   Profil, Pläne und Blutzuckerwerte. Alternativ `APP_PASSWORD` setzen (HTTP-Basic für alle Anfragen) — über
   unverschlüsseltes HTTP ist auch das nur ein Basisschutz. Der Proxy muss den `Host`-Kopf durchreichen und
   die Domain in `APP_HOSTS` eingetragen sein (siehe [Konfiguration](#konfiguration)).
2. **Schreibwege sind geschützt**: JSON-Pflicht, Prüfung von `Origin`/`Sec-Fetch-Site` und eine
   Host-Allowlist gegen DNS-Rebinding. Lesen bleibt innerhalb des erlaubten Hosts offen — deshalb ist
   Regel 1 wichtig.
3. **Daten bleiben lokal**: `data/` und `privat/` sind gitignored. Sicherungen (`npm run backup`) enthalten
   Gesundheitsdaten und Fotos und gehören an einen geschützten Ort. Produktfotos werden vor dem Speichern
   von EXIF-/GPS-Metadaten befreit; OFF-Zugangsdaten stehen nur in der Umgebung des Servers.

Befunde bitte vertraulich melden (siehe `SECURITY.md`), nicht als öffentliches Issue mit Gesundheitsdaten.

## Lizenzen

Code: MIT (`LICENSE`). Produktdaten: Open Food Facts (ODbL), Produktbilder: CC BY-SA 3.0. Rezepte
teilweise aus dem Wikibooks-Kochbuch (CC BY-SA), Bilder von Wikimedia Commons (Lizenz je Bild),
KI-Bilder mit FLUX.2 [klein] 4B (Apache 2.0) und als „KI-Bild" gekennzeichnet.

## Medizinischer Hinweis

Kostbar ist ein Gerüst, keine Therapie. Die App gibt **keine Medikamenten- oder Insulinempfehlungen**.
Bei Werten unter 70 mg/dl oder über 300 mg/dl gilt der ärztliche Rat; Ernährungsberatung und Arzt gehen vor.
