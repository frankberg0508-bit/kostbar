# Sicherheit

Tellerkreis ist in V3 eine Einzelplatz-App für einen lokalen Nutzer. Das Datenmodell führt persönliche Daten
bereits mit `user_id`, die Oberfläche bietet aber noch **keine Benutzerverwaltung** an. Optional schützt ein
HTTP-Basic-Zugang alle Anfragen. Gespeichert werden Gesundheitsdaten (Profil, Ernährungstagebuch, Gewicht,
Blutzuckerwerte und Pläne).
Das Sicherheitsmodell steht in der [README](README.md#sicherheitsmodell); kurz:

- Standardbindung ist `127.0.0.1`. Wer aus dem Heimnetz zugreifen will, setzt einen Reverse-Proxy mit
  Anmeldung und TLS davor und trägt dessen Domain in `APP_HOSTS` ein. Alternativ schützt `APP_PASSWORD`
  alle Anfragen per HTTP-Basic (nur über TLS wirklich vertraulich).
- Der `Host`-Kopf jeder Anfrage wird gegen eine Allowlist geprüft (Loopback, eigene Netzwerkadressen,
  `APP_HOSTS`). Schreibende Anfragen müssen JSON sein und dürfen nicht von fremder Herkunft kommen.
- `data/` und `privat/` sind per `.gitignore` ausgeschlossen. Zugangsdaten für Open Food Facts stehen
  ausschließlich in `OFF_USER`/`OFF_PASSWORD` in der Umgebung des Servers — nie in Dateien, Logs oder
  Antworten.
- Selbst erfasste Produktfotos werden ohne EXIF-/GPS-Metadaten gespeichert und nicht öffentlich gecacht.

## Schwachstelle melden

Bitte **kein öffentliches Issue** für Sicherheitslücken anlegen und keine echten Gesundheitsdaten
mitschicken. Melde den Befund vertraulich an die im Repository hinterlegte Kontaktadresse der
Betreiberin bzw. des Betreibers (oder über die GitHub-Funktion „Report a vulnerability“, sofern
aktiviert) — mit Version/Commit, betroffener Route und einer kurzen Reproduktion ohne persönliche Daten.

## Nicht Teil des Modells

- Noch kein Mehrbenutzerbetrieb über die Oberfläche, keine Rollen und keine Sitzungen.
- Keine Ratenbegrenzung; die App ist nicht für das offene Internet gedacht.
- Backups sind nicht verschlüsselt; ihr Schutz obliegt dem Ort, an dem sie liegen.
