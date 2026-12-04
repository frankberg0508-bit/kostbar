// Lädt die .env aus dem Projektordner, sofern vorhanden.
// Node bringt das selbst mit (process.loadEnvFile, ab 20.12) – keine zusätzliche Abhängigkeit.
// Muss als allererster Import geladen werden, damit die Werte vor jeder anderen Auswertung stehen.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENV_DATEI = join(dirname(dirname(fileURLToPath(import.meta.url))), '.env');

if (existsSync(ENV_DATEI)) {
  try {
    process.loadEnvFile(ENV_DATEI);
  } catch (fehler) {
    console.warn(`Hinweis: .env konnte nicht geladen werden (${fehler.message}).`);
  }
}
