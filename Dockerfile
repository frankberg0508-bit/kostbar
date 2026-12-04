# Kostbar als Container. Das Claude-Agent-SDK und die Claude-Code-CLI kommen mit ins Image,
# damit der Kostbar-Agent als Claude-Client laeuft.
# Aufbauphase: Code, Daten und Katalog liegen komplett im Image. Ein Image = ein Neustart.
FROM node:22-alpine

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev && npm install -g @anthropic-ai/claude-code

COPY --chown=99:100 server.js ./
COPY --chown=99:100 src ./src
COPY --chown=99:100 public ./public
COPY --chown=99:100 scripts ./scripts

# Datenstand zum Build-Zeitpunkt wird mit eingefroren.
COPY --chown=99:100 data ./data
COPY --chown=99:100 User ./User
COPY --chown=99:100 katalog ./katalog

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    DATA_DIR=/app/data \
    KATALOG_DIR=/app/katalog \
    FOTO_DIR=/app/katalog/bilder/produkte

RUN mkdir -p /app/data /app/katalog/bilder/produkte
USER 99:100
EXPOSE 8787

# Der Host-Kopf von 127.0.0.1 steht auf der Allowlist.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/recipes').then(r=>process.exit(r.ok||r.status===401?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
