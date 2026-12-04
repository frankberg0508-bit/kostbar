# Arbeiten an Kostbar

Kostbar ist ein Ernährungs- und Gesundheitstagebuch: Node-Server, Web-Oberfläche in `public/`,
Android-App in `android/`, persönliche Daten unter `User/` (nicht versioniert).

## Ablauf

- **Alles läuft über Forgejo**: Repository `kostbar` (erreichbar über `https://repo.beispiel.de`),
  von außen `https://repo.beispiel.de`). Aufträge, Befunde und größere Änderungen gehören in Issues,
  nicht in Zurufe. Die verbindlichen Regeln stehen im Repo `regeln` (`KETTE.md`); vor jeder
  Code-Aufgabe die aktuelle Fassung laden und die Versionszeile `Regeln: Kette vX.Y.Z, Commit <SHA>`
  im Abschluss nennen.
- **Zweige**: `staging` ist der Standardbranch, `main` ist der Live-Stand. Ein Auftrag läuft auf einem
  eigenen Branch und als PR gegen `staging`; niemand committet direkt auf `main`.
- **Kleinere, klar abgegrenzte Fixes** dürfen direkt auf `main`, aber nur mit ausdrücklichem GO.
  Alles Größere über einen Branch und einen Pull Request gegen `staging`.
- **Kein Commit, kein Deploy, kein Container-Neustart und keine Datenbankänderung ohne GO.**
  Löschen und Umbenennen von Konten ebenfalls nur mit GO.

## Prüfen

```bash
node --test --test-concurrency=2 "test/*.test.js"
```

Die Suite muss grün bleiben; neue sicherheitsrelevante Entscheidungen brauchen einen Test.
Nicht das nackte `node --test` verwenden, das zieht `backups/` mit.

## Web-Änderungen

Web-Dateien liegen live unter `https://beispiel.de` (Container `Kostbar`, `public/` und `src/`
eingebunden). Der Name steht in `version.json`. Der Unraid-Deploy erhöht die Web-Buildnummer
und aktualisiert `APP_VERSION`, die Asset-URLs in `public/index.html` und den Shell-Cache in
`public/sw.js`. Lokal gleicht `node scripts/version.mjs` diese Dateien ohne Hochzählen ab.
Änderungen an Kotlin, Manifest oder `capacitor.config.json` brauchen einen neuen APK-Build.

Zugangsdaten stehen nie im Repository — nur in der Umgebung des Servers oder im Tresor.
