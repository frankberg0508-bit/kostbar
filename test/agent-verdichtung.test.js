// Standard-Verdichtungsschwelle: 256k Token (25 % des 1-Mio.-Fensters).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdichtungsSchwelle, KONTEXT_FENSTER } from '../src/agent/verdichtung.js';

test('Standard-Schwelle liegt bei 256k Token', () => {
  const altT = process.env.VERDICHTUNG_TOKENS;
  const altA = process.env.VERDICHTUNG_AB;
  delete process.env.VERDICHTUNG_TOKENS;
  delete process.env.VERDICHTUNG_AB;
  try {
    assert.equal(verdichtungsSchwelle(), 256 * 1024);
    assert.equal(256 * 1024, Math.round(KONTEXT_FENSTER * 0.25));
  } finally {
    if (altT === undefined) delete process.env.VERDICHTUNG_TOKENS; else process.env.VERDICHTUNG_TOKENS = altT;
    if (altA === undefined) delete process.env.VERDICHTUNG_AB; else process.env.VERDICHTUNG_AB = altA;
  }
});
