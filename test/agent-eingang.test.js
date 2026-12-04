// Eingang-Ordner: Das neueste Bild im Agentenordner geht als Bildblock mit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pfadeFuer } from '../src/profil-datei.js';
import { eingangBild, eingangOrdner } from '../src/agent/eingang.js';

// Es wird nur gelesen, nicht dekodiert — ein PNG-Kopf genügt.
const BILD = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('Eingang: neuestes Bild gewinnt, Nicht-Bilder werden ignoriert', () => {
  const ordner = mkdtempSync(join(tmpdir(), 'kostbar-eingang-'));
  try {
    const pfade = pfadeFuer(ordner);
    assert.equal(eingangOrdner(pfade), join(ordner, 'eingang'));
    mkdirSync(eingangOrdner(pfade), { recursive: true });
    writeFileSync(join(eingangOrdner(pfade), 'alt.jpg'), BILD);
    writeFileSync(join(eingangOrdner(pfade), 'neu.png'), BILD);
    writeFileSync(join(eingangOrdner(pfade), 'notiz.txt'), 'kein Bild');
    utimesSync(join(eingangOrdner(pfade), 'alt.jpg'), new Date('2026-01-01'), new Date('2026-01-01'));
    utimesSync(join(eingangOrdner(pfade), 'neu.png'), new Date('2026-02-01'), new Date('2026-02-01'));
    const bild = eingangBild(pfade);
    assert.equal(bild.datei, 'neu.png');
    assert.equal(bild.typ, 'image/png');
    assert.equal(Buffer.from(bild.base64, 'base64').toString('hex'), BILD.toString('hex'));
  } finally { rmSync(ordner, { recursive: true, force: true }); }
});

test('Eingang: leer und zu große Bilder liefern nichts', () => {
  const ordner = mkdtempSync(join(tmpdir(), 'kostbar-eingang-'));
  try {
    const pfade = pfadeFuer(ordner);
    assert.equal(eingangBild(pfade), null);
    mkdirSync(eingangOrdner(pfade), { recursive: true });
    writeFileSync(join(eingangOrdner(pfade), 'gross.jpg'), Buffer.alloc(2048));
    assert.equal(eingangBild(pfade, 1024), null);
    assert.equal(eingangBild(pfade).datei, 'gross.jpg');
  } finally { rmSync(ordner, { recursive: true, force: true }); }
});
