// Bildübergabe an Claude Code: Der Prompt wird zur Streaming-Eingabe mit Bildblock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eingabe, claudeAntwort } from '../src/agent/claude.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const holen = async (lauf) => { const out = []; for await (const m of lauf) out.push(m); return out; };

test('Bild wird als Base64-Block an den Prompt gehängt', async () => {
  const [m] = await holen(eingabe('Beschreibe das Bild', { typ: 'image/jpeg', base64: 'QUJD' }));
  assert.equal(m.type, 'user');
  assert.equal(m.message.role, 'user');
  assert.deepEqual(m.message.content, [
    { type: 'text', text: 'Beschreibe das Bild' },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
  ]);
  assert.equal(m.parent_tool_use_id, null);
});

test('Ohne Bild bleibt es beim reinen Textblock', async () => {
  const [m] = await holen(eingabe('Nur Text', null));
  assert.deepEqual(m.message.content, [{ type: 'text', text: 'Nur Text' }]);
});

test('Zehn Bilder erhalten je einen eigenen Promptblock, auch beim Session-Retry', async () => {
  const ordner = mkdtempSync(join(tmpdir(), 'kostbar-bilder-sdk-'));
  const bilder = Array.from({ length: 10 }, (_, i) => ({ typ: i % 2 ? 'image/png' : 'image/jpeg', base64: Buffer.from(`Bild ${i}`).toString('base64') }));
  const gesehen = [];
  try {
    const queryFn = ({ prompt, options }) => (async function* () {
      const [m] = await holen(prompt);
      gesehen.push(m.message.content);
      if (options.resume) throw new Error('Sitzung abgelaufen');
      yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Alle da' }] } };
    })();
    const r = await claudeAntwort({ frage: 'Kurz', fallbackFrage: 'Voll', ctx: { pfade: { ordner } }, bilder, sessionId: 'alt', queryFn });
    assert.equal(r.text, 'Alle da');
    assert.equal(gesehen.length, 2);
    for (const content of gesehen) {
      assert.equal(content.length, 11);
      assert.deepEqual(content.slice(1).map(b => b.source.data), bilder.map(b => b.base64));
      assert.deepEqual(content.slice(1).map(b => b.source.media_type), bilder.map(b => b.typ));
    }
    assert.equal(gesehen[0][0].text, 'Kurz');
    assert.equal(gesehen[1][0].text, 'Voll');
  } finally { rmSync(ordner, { recursive: true, force: true }); }
});
