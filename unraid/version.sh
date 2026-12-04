#!/bin/bash
set -euo pipefail

PROJ=$1
IMG=$2

if command -v node >/dev/null 2>&1; then
  exec node "$PROJ/scripts/version.mjs" deploy
fi

# Unraid braucht dafür kein eigenes Node. Bei einem normalen Update ist das
# Kostbar-Image bereits lokal vorhanden und bringt die Node-Runtime mit.
if ! docker image inspect "$IMG" >/dev/null 2>&1; then
  IMG=node:22-alpine
fi
exec docker run --rm --network none --user "$(id -u):$(id -g)" \
  -v "$PROJ:/work" --entrypoint node "$IMG" /work/scripts/version.mjs deploy
