import test from 'node:test';
import assert from 'node:assert/strict';
import { createOffClient, OffError } from '../src/off-client.js';

const antwort = (status, body = '{}', headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => body,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
});

test('OFF-Suche: 429 wird mit Retry-After wiederholt', async () => {
  let aufrufe = 0;
  const client = createOffClient({
    fetchImpl: async () => {
      aufrufe += 1;
      if (aufrufe === 1) return antwort(429, '{}', { 'retry-after': '0.001' });
      return antwort(200, JSON.stringify({ count: 1, products: [] }));
    },
  });
  const ergebnis = await client.search('milch', { limit: 1, versuche: 1 });
  assert.equal(aufrufe, 2);
  assert.equal(ergebnis.total, 1);
});

test('OFF-Suche: dauerhaftes 503 endet nach den Versuchen als OffError', async () => {
  let aufrufe = 0;
  const client = createOffClient({
    fetchImpl: async () => {
      aufrufe += 1;
      return antwort(503, '{}', { 'retry-after': '0.001' });
    },
  });
  await assert.rejects(client.search('milch', { limit: 1, versuche: 2 }), OffError);
  assert.equal(aufrufe, 3);
});
