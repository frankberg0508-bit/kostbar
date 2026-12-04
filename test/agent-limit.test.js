import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { pfadeFuer } from '../src/profil-datei.js';
import { chatDbsSchliessen } from '../src/chat-db.js';
import { limitSetzen, limitStand } from '../src/chat-limit.js';
import { agentReply } from '../src/agent/index.js';

for (const sdk of [false, true]) {
  test(`Agent ${sdk ? 'Claude' : 'HTTP'} meldet das Nutzerlimit und blockiert vor dem Modellaufruf`, async () => {
    const root = mkdtempSync(join(tmpdir(), 'kostbar-agent-limit-'));
    const db = openDb(':memory:');
    try {
      const ctx = { pfade: pfadeFuer(root), today: '2026-11-30', userId: 1 };
      const provider = { url: 'http://fake', token: null, model: 'test' };
      const body = { date: ctx.today, messages: [{ role: 'user', content: 'Hallo' }] };
      let aufrufe = 0;
      const fetchImpl = async () => {
        aufrufe += 1;
        return { ok: true, json: async () => ({ message: { content: 'Antwort' } }) };
      };
      const claude = {
        verfuegbar: () => sdk,
        antwort: async () => { aufrufe += 1; return { text: 'Antwort' }; },
      };
      limitSetzen(db, 1);
      const ergebnis = await agentReply(db, body, { provider, ctx, fetchImpl, claude });
      assert.equal(ergebnis.limit, 1);
      assert.equal(ergebnis.rest, 0);
      assert.equal(aufrufe, 1);
      await assert.rejects(() => agentReply(db, body, { provider, ctx, fetchImpl, claude }),
        e => e.status === 429 && /Tageslimit von 1 KI-Anfragen/.test(e.message));
      assert.equal(aufrufe, 1);
      limitSetzen(db, 3);
      const erneut = await agentReply(db, body, { provider, ctx, fetchImpl, claude });
      assert.equal(erneut.limit, 3);
      assert.equal(erneut.rest, 1);
      assert.deepEqual(limitStand(db, ctx.today), { limit: 3, benutzt: 2, rest: 1 });
    } finally {
      chatDbsSchliessen();
      db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
}
