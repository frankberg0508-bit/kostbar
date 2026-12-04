#!/bin/bash
# Bauen und ausrollen in einem Schritt. Auf dem Unraid-Host ausführen:
#   bash unraid/deploy.sh
set -euo pipefail

PROJ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMG=kostbar:1.0
NETWORK="${NETWORK:-br0}"
IP="${IP:-192.0.2.10}"
PUBLIC_HOST="${PUBLIC_HOST:-beispiel.de}"
TPL=/boot/config/plugins/dockerMan/templates-user/my-Kostbar.xml
HOSTS="${HOSTS:-$IP,$IP:8787,$PUBLIC_HOST,localhost,localhost:8787,127.0.0.1,127.0.0.1:8787}"

cd "$PROJ"

ENV_DATEI="$PROJ/.env"
if [ ! -r "$ENV_DATEI" ]; then
  echo "!! ABBRUCH: .env fehlt oder ist nicht lesbar." >&2
  exit 1
fi

# Docker-Env-Dateien enthalten reine Werte. Keine Shell-Ausdrücke ausführen.
unset KONTO_SECRET ZUGANG_PASSWORT LABEL_SCAN_TOKEN SUCHE_URL SUCHE_TOKEN SUCHE_ART \
  GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET VOICESTUDIO_URL VOICESTUDIO_KEY
ZEILENTRENNER=
while IFS= read -r ZEILE || { [ -n "$ZEILE" ] && ZEILENTRENNER=$'\n'; }; do
  case "$ZEILE" in
    KONTO_SECRET=*|ZUGANG_PASSWORT=*|LABEL_SCAN_TOKEN=*|SUCHE_URL=*|SUCHE_TOKEN=*|SUCHE_ART=*|\
    GOOGLE_CLIENT_ID=*|GOOGLE_CLIENT_SECRET=*|VOICESTUDIO_URL=*|VOICESTUDIO_KEY=*)
      printf -v "${ZEILE%%=*}" '%s' "${ZEILE#*=}"
      ;;
  esac
done < "$ENV_DATEI"

# S-06: Ohne Tor-Passwort gar nicht erst bauen.
if [ -z "${ZUGANG_PASSWORT:-}" ]; then
  echo "!! ABBRUCH: ZUGANG_PASSWORT ist in .env nicht gesetzt." >&2
  exit 1
fi

# S-01: Konto-Schlüssel einmal erzeugen, einen vorhandenen Wert nie überschreiben.
if [ -z "${KONTO_SECRET+x}" ]; then
  if command -v openssl >/dev/null 2>&1; then
    KONTO_SECRET=$(openssl rand -hex 32)
  else
    KONTO_SECRET=$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")
  fi
  if [ "${#KONTO_SECRET}" -eq 64 ]; then
    chmod 600 "$ENV_DATEI"
    printf '%sKONTO_SECRET=%s\n' "$ZEILENTRENNER" "$KONTO_SECRET" >> "$ENV_DATEI"
    echo "== Konto-Secret: neu erzeugt (.env)"
  else
    KONTO_SECRET=
  fi
fi
if [ "${#KONTO_SECRET}" -lt 32 ]; then
  echo "!! ABBRUCH: KONTO_SECRET ist leer oder zu kurz (mindestens 32 Zeichen)." >&2
  exit 1
fi
chmod 600 "$ENV_DATEI"

echo "== Web-Version"
# Schutz gegen einen Rückschritt: die aktuell ausgelieferte Buildnummer aus public/sw.js lesen.
# Liegt version.json darunter (z. B. nach einem Sync aus einer älteren Arbeitskopie), wird der
# Zähler vorher angehoben. Sonst ginge der Build von 117 auf 116 zurück und Browser behielten
# ihren alten Cache.
LIVE_BUILD=$(sed -n "s/^const SHELL_CACHE = 'kostbar-shell-\([0-9]*\)';.*/\1/p" "$PROJ/public/sw.js" 2>/dev/null | head -1)
# JSON wird mit node gelesen, nicht mit sed: sonst würde eine andere Schreibweise wie
# "build" : 117 den Schutz stillschweigend aushebeln.
QUELL_BUILD=$(node -e "try{const v=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));if(Number.isInteger(v.build))process.stdout.write(String(v.build))}catch{}" "$PROJ/version.json" 2>/dev/null || true)
if [ -n "$LIVE_BUILD" ] && [ -n "$QUELL_BUILD" ] && [ "$QUELL_BUILD" -lt "$LIVE_BUILD" ]; then
  echo "!! version.json steht auf $QUELL_BUILD, live läuft $LIVE_BUILD — Zähler wird angehoben."
  node -e "const f='$PROJ/version.json',fs=require('fs');const v=JSON.parse(fs.readFileSync(f,'utf8'));v.build=$LIVE_BUILD;fs.writeFileSync(f,JSON.stringify(v,null,2)+'\n')"
fi
bash "$PROJ/unraid/version.sh" "$PROJ" "$IMG"

# Daten liegen mit im Image: vorher stoppen, damit die DBs inklusive WAL
# in einem sauberen Stand kopiert werden.
# OHNE_BUILD=1 ueberspringt den Build komplett (nur Container neu). Fuer
# Aenderungen an public/ und src/ reicht das, weil beide live gemountet sind.
if [ "${OHNE_BUILD:-0}" = "1" ]; then
  echo "== bauen uebersprungen (OHNE_BUILD=1)"
else
  echo "== container stoppen (sauberer DB-Stand fuer den Build)"
  docker stop Kostbar >/dev/null 2>&1 || true
  echo "== bauen"
  docker build -t "$IMG" .
fi

echo "== vorlage"
cp unraid/kostbar.xml "$TPL"

KI=(-e "ZUGANG_BENUTZER=${ZUGANG_BENUTZER:-kostbar}")
echo "== Zugang: Passwort gesetzt (Benutzer ${ZUGANG_BENUTZER:-kostbar})"
if [ -n "${VOICESTUDIO_KEY:-}" ]; then
  export VOICESTUDIO_URL="${VOICESTUDIO_URL:-http://192.0.2.15:3900}"
  KI+=(-e VOICESTUDIO_URL)
  echo "== TTS: VoiceStudio als zweiter Anbieter"
fi
if [ -n "${LABEL_SCAN_TOKEN:-}" ]; then
  KI+=(-e LABEL_SCAN_URL=https://ollama.com/api/chat -e LABEL_SCAN_MODEL=deepseek-v4.1-flash:1017)
  echo "== KI: Ollama, deepseek-v4.1-flash:1017"
else
  echo "== KI: LABEL_SCAN_TOKEN fehlt – Scan bleibt aus"
fi

if [ -n "${SUCHE_URL:-}" ]; then
  # Ollama Cloud nutzt denselben Schlüssel wie das Modell.
  export SUCHE_TOKEN="${SUCHE_TOKEN:-${LABEL_SCAN_TOKEN:-}}" SUCHE_ART="${SUCHE_ART:-searxng}"
  KI+=(-e SUCHE_TOKEN -e SUCHE_ART)
  echo "== Internetsuche: eingerichtet"
fi

if [ -n "${GOOGLE_CLIENT_ID:-}" ] && [ -n "${GOOGLE_CLIENT_SECRET:-}" ]; then
  KI+=(-e GOOGLE_REDIRECT_URI=https://$PUBLIC_HOST/api/konto/google/callback)
  echo "== Google-Anmeldung: Client gesetzt"
fi

echo "== container neu"
docker stop Kostbar >/dev/null 2>&1 || true
docker rm Kostbar >/dev/null 2>&1 || true
docker run -d --name Kostbar \
  --network "$NETWORK" --ip "$IP" \
  --restart unless-stopped --user 99:100 --env-file "$ENV_DATEI" \
  -e HOST=0.0.0.0 -e PORT=8787 \
  -e DATA_DIR=/app/data -e KATALOG_DIR=/app/katalog -e FOTO_DIR=/app/katalog/bilder/produkte \
  -e APP_HOSTS="$HOSTS" -e USER_DB=/tmp/kostbar/daten.db -e KATALOG_DB=/app/data/katalog.db "${KI[@]}" \
  -v "$PROJ/User":/app/User \
  -v "$PROJ/public":/app/public -v "$PROJ/src":/app/src \
  -v "$PROJ/server.js":/app/server.js:ro -v "$PROJ/scripts":/app/scripts:ro \
  --label net.unraid.docker.managed=dockerman \
  --label net.unraid.docker.webui=http://$IP:8787/ \
  --label net.unraid.docker.icon=http://$IP:8787/icon.png \
  "$IMG" >/dev/null

grep -qx Kostbar /var/lib/docker/unraid-autostart 2>/dev/null || echo Kostbar >> /var/lib/docker/unraid-autostart

echo "== prüfen"
for i in $(seq 1 20); do
  status=$(docker inspect Kostbar --format '{{.State.Health.Status}}' 2>/dev/null || echo start)
  [ "$status" = healthy ] && break
  sleep 2
done
docker ps --filter name=Kostbar --format 'Container: {{.Names}} {{.Status}}'

# Alte Image-Schichten nicht liegen lassen.
docker image prune -f >/dev/null 2>&1 || true
echo -n "HTTP: "
curl -s -o /dev/null -w '%{http_code}\n' --max-time 8 http://$IP:8787/
