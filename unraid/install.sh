#!/bin/bash
# Auf dem Unraid-Host ausführen (SSH oder Terminal), nicht im Anima-Container.
# Baut das Image, richtet Daten- und Medienordner ein und legt die dockerMan-Vorlage ab.
set -euo pipefail

PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$PROJ/data"
BILDER="$PROJ/katalog/bilder/produkte"
IMG=kostbar:1.0
NETWORK="${NETWORK:-br0}"
IP="${IP:-192.0.2.10}"
PUBLIC_HOST="${PUBLIC_HOST:-beispiel.de}"
TPL=/boot/config/plugins/dockerMan/templates-user

cd "$PROJ"
if [ ! -r .env ]; then
  echo "!! ABBRUCH: .env fehlt oder ist nicht lesbar." >&2
  exit 1
fi
echo "== Web-Version"
bash "$PROJ/unraid/version.sh" "$PROJ" "$IMG"
echo "== Image bauen: $IMG"
docker build -t "$IMG" .

echo "== Datenverzeichnis: $APP"
mkdir -p "$APP"
if [ ! -f "$APP/katalog.db" ]; then
  echo "   erster Lauf: Datenbank und Fotos aus dem Projekt übernehmen"
  rsync -a "$PROJ/data/" "$APP/"
else
  echo "   vorhandene Datenbank bleibt unangetastet"
fi
chown -R 99:100 "$APP"

echo "== dockerMan-Vorlage ablegen"
mkdir -p "$TPL"
cp "$PROJ/unraid/kostbar.xml" "$TPL/my-Kostbar.xml"

echo "== Container anlegen"
docker stop Kostbar >/dev/null 2>&1 || true
docker rm Kostbar >/dev/null 2>&1 || true
docker run -d --name Kostbar \
  --network "$NETWORK" --ip "$IP" \
  --restart unless-stopped --user 99:100 --env-file "$PROJ/.env" \
  -e HOST=0.0.0.0 -e PORT=8787 \
  -e DATA_DIR=/app/data -e KATALOG_DIR=/app/katalog -e FOTO_DIR=/app/katalog/bilder/produkte \
  -e APP_HOSTS="${APP_HOSTS:-$IP,$IP:8787,$PUBLIC_HOST,localhost,localhost:8787,127.0.0.1,127.0.0.1:8787}" \
  -v "$APP":/app/data -v "$PROJ/katalog":/app/katalog:ro -v "$BILDER":/app/katalog/bilder/produkte \
  --label net.unraid.docker.managed=dockerman \
  --label net.unraid.docker.webui=http://$IP:8787/ \
  --label net.unraid.docker.icon=http://$IP:8787/icon.png \
  "$IMG"

grep -qx "Kostbar" /var/lib/docker/unraid-autostart 2>/dev/null || echo "Kostbar" >> /var/lib/docker/unraid-autostart

echo
echo "Fertig. Erreichbar unter http://$IP:8787/"
