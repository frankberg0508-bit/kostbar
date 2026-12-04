# Kostbar als Unraid-Container

Stand 24.11.2026, läuft bereits auf dem Server.

| Punkt | Wert |
|---|---|
| Image | `kostbar:1.0` (aus `Dockerfile`, ohne npm-Pakete) |
| Netz | `br0` (ipvlan, 192.0.2.0/24) |
| IP | `192.0.2.10` fest |
| Port | `8787` → <http://192.0.2.10:8787/> |
| Domain | <https://beispiel.de/> über Zoraxy, `APP_HOSTS` enthält die Domain |
| Container | `Kostbar`, `--user 99:100`, `unless-stopped`, in `unraid-autostart` |
| Daten | `/pfad/zu/kostbar/data` → `/app/data` (SQLite-Datenbank, Sicherungen) |
| Produktbilder | `/pfad/zu/kostbar/katalog/bilder/produkte` → `/app/katalog/bilder/produkte` (selbst aufgenommene Produktfotos neben den Katalogbildern, im Browser unter `/fotos/`) |
| Katalog | `/pfad/zu/kostbar/katalog` → `/app/katalog` (nur lesend) |
| Vorlage | `/boot/config/plugins/dockerMan/templates-user/my-Kostbar.xml` |
| Labels | `net.unraid.docker.managed=dockerman`, `net.unraid.docker.webui=http://192.0.2.10:8787/`, `net.unraid.docker.icon=http://192.0.2.10:8787/icon.png` |

## Neu bauen und ausrollen

```bash
cd /pfad/zu/kostbar
bash unraid/deploy.sh
```

Der Deploy erhöht `build` in `version.json` und aktualisiert die Web-Versionsanzeige,
die Asset-Stempel in `public/index.html` und den Service-Worker-Shell-Cache. Der Schritt
läuft auch bei `OHNE_BUILD=1`, weil `public/` direkt eingebunden ist. `versionCode`
wird vom Android-Build vergeben. Bei einem Checkout-Wechsel den letzten Web-Buildzähler
mitnehmen. `unraid/install.sh` verwendet denselben Versionsschritt.

`deploy.sh` liest vor dem Hochzählen die ausgelieferte Buildnummer aus `public/sw.js` und hebt
`version.json` an, falls sie darunter liegt. Ein Rückschritt ist damit ausgeschlossen, auch wenn
eine ältere Arbeitskopie eingespielt wird. Trotzdem gilt: nach einem Deploy den neuen Stand aus
`version.json` in die Arbeitskopie zurückholen und dort committen.

Die Synchronisierung ist mit `node scripts/version.mjs` ohne Hochzählen wiederholbar.
Wenn ein hart abgebrochener Prozess eine `.version-lock.tmp` hinterlässt, erst prüfen,
ob noch ein Versionsprozess läuft. Anschließend kann die Sperre entfernt und die
Synchronisierung wiederholt werden.

## Hinweise

- Ohne `APP_PASSWORD` hat jeder im Netz 192.0.2.0/24 Lese- und Schreibzugriff. Für Zugriff von
  außerhalb ein Passwort in der Vorlage setzen oder einen Proxy mit TLS davorhängen.
- `APP_HOSTS` muss `192.0.2.10` enthalten, sonst antwortet die App mit 421.
- Der Host selbst erreicht Container auf ipvlan-Netzen nicht; der Test läuft aus dem LAN.
