// SDK-Sitzung: resume wird verwendet; eine ungültige Sitzung wird genau einmal
// ohne resume mit dem vollen Fallback-Prompt wiederholt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeAntwort } from '../src/agent/claude.js';

test('Ungültige Sitzung: ein Retry ohne resume, danach neue Session-ID', async () => {
  const ordner = mkdtempSync(join(tmpdir(), 'kostbar-claude-'));
  try {
    const ctx = { pfade: { ordner } };
    const aufrufe = [];
    const queryFn = ({ prompt, options }) => {
      aufrufe.push({ prompt, resume: options.resume });
      return (async function* () {
        if (options.resume === 'alt') throw new Error('session nicht gefunden');
        yield { type: 'system', subtype: 'init', session_id: 'neu' };
        yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Hallo' }] } };
        yield { type: 'result', subtype: 'success', session_id: 'neu' };
      })();
    };
    const ergebnis = await claudeAntwort({
      frage: 'Neue Frage',
      fallbackFrage: 'Voller Prompt',
      ctx,
      modell: 'test',
      sessionId: 'alt',
      queryFn,
    });
    assert.deepEqual(ergebnis, { text: 'Hallo', sessionId: 'neu' });
    assert.equal(aufrufe.length, 2);
    assert.equal(aufrufe[0].resume, 'alt');
    assert.equal(aufrufe[0].prompt, 'Neue Frage');
    assert.equal(aufrufe[1].resume, undefined);
    assert.equal(aufrufe[1].prompt, 'Voller Prompt');
  } finally { rmSync(ordner, { recursive: true, force: true }); }
});

test('Ohne Sitzung wird der Fallback-Prompt verwendet und die ID übernommen', async () => {
  const ordner = mkdtempSync(join(tmpdir(), 'kostbar-claude-'));
  try {
    const ctx = { pfade: { ordner } };
    let gesehen = null;
    const queryFn = ({ prompt, options }) => {
      gesehen = { prompt, resume: options.resume };
      return (async function* () {
        yield { type: 'system', subtype: 'init', session_id: 's1' };
        yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Antwort' }] } };
        yield { type: 'result', subtype: 'success', session_id: 's1' };
      })();
    };
    const ergebnis = await claudeAntwort({
      frage: 'Kurz', fallbackFrage: 'Voll', ctx, modell: 'test', queryFn,
    });
    assert.deepEqual(ergebnis, { text: 'Antwort', sessionId: 's1' });
    assert.equal(gesehen.prompt, 'Voll');
    assert.equal(gesehen.resume, undefined);
  } finally { rmSync(ordner, { recursive: true, force: true }); }
});
