// Ergebnisse des MCP-Servers: Er schreibt sie in den Agent-Ordner, die App liest und leert sie.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DATEIEN = ['karten.json', 'vorrat-log.json', 'einkauf-log.json', 'notiz-log.json'];

function lies(pfad) {
  try {
    const roh = JSON.parse(readFileSync(pfad, 'utf8'));
    return Array.isArray(roh) ? roh : [];
  } catch { return []; }
}

export function sammlungLeeren(ctx) {
  const ordner = ctx.pfade?.agent;
  if (!ordner) return;
  try { mkdirSync(ordner, { recursive: true }); } catch { /* Rechte */ }
  for (const name of DATEIEN) { try { writeFileSync(join(ordner, name), '[]'); } catch { /* Rechte */ } }
}

export function sammlungLesen(ctx) {
  const ordner = ctx.pfade?.agent;
  if (!ordner) return { karten: [], vorrat: [], einkauf: [], notiz: [] };
  const ergebnis = {
    karten: lies(join(ordner, 'karten.json')),
    vorrat: lies(join(ordner, 'vorrat-log.json')),
    einkauf: lies(join(ordner, 'einkauf-log.json')),
    notiz: lies(join(ordner, 'notiz-log.json')),
  };
  for (const name of DATEIEN) { try { writeFileSync(join(ordner, name), '[]'); } catch { /* Rechte */ } }
  return ergebnis;
}
