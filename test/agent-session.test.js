// Dauersitzung und Verdichtung: 10 Runden, Session wird wiederverwendet,
// die Verdichtung läuft genau einmal und schreibt session.json + verdichtung.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { pfadeFuer } from '../src/profil-datei.js';
import { chatDbsSchliessen, verdichtungLesen } from '../src/chat-db.js';
import { agentReply } from '../src/agent/index.js';

test('10 Runden: Session wird fortgesetzt, Verdichtung genau einmal', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-session-'));
  const altAb = process.env.VERDICHTUNG_AB;
  const altMs = process.env.VERDICHTUNG_MIN_MS;
  process.env.VERDICHTUNG_AB = '0.00001';
  process.env.VERDICHTUNG_MIN_MS = '600000';
  const db = openDb(':memory:');
  try {
    const ctx = { pfade: pfadeFuer(root), today: '2026-11-26', userId: 1 };
    const provider = { url: 'http://fake', token: null, model: 'deepseek-v4.1-flash:1017' };
    const aufrufe = [];
    let saetze = 0;
    let verdichtungen = 0;
    const fetchImpl = async (url, opt) => {
      const body = JSON.parse(opt.body);
      if (String(body.messages?.[0]?.content ?? '').includes('verdichtest')) {
        verdichtungen += 1;
        return { ok: true, json: async () => ({ message: { content: `Zusammenfassung ${verdichtungen}` } }) };
      }
      return { ok: true, json: async () => ({ message: { content: 'Antwort' } }) };
    };
    const claude = {
      verfuegbar: () => true,
      antwort: async ({ frage, fallbackFrage, sessionId }) => {
        aufrufe.push({ sessionId, frage, fallbackFrage });
        saetze += 1;
        return { text: `Antwort ${saetze}`, sessionId: sessionId ?? `sitzung-${saetze}` };
      },
    };

    for (let i = 1; i <= 10; i += 1) {
      await agentReply(db, { date: ctx.today, messages: [{ role: 'user', content: `Frage ${i}` }] }, {
        provider, ctx, fetchImpl, claude,
      });
    }

    const session = JSON.parse(readFileSync(join(root, 'agent', 'session.json'), 'utf8'));
    assert.ok(session.id);
    assert.ok(session.verdichtet?.anzahl > 0);
    assert.match(verdichtungLesen(ctx.pfade).text, /Zusammenfassung 1/);
    assert.equal(verdichtungen, 1);

    const ids = aufrufe.map((a) => a.sessionId);
    assert.equal(ids[0], null);
    assert.equal(ids.filter((id) => id === null).length, 2); // erste Runde + nach der Verdichtung
    assert.ok(ids.slice(1).some((id) => id));
    assert.match(aufrufe[0].fallbackFrage, /Nutzer: Frage 1/);
    assert.match(aufrufe[0].fallbackFrage, /Aktuelle Lage:/);
    assert.match(aufrufe[1].frage, /^Nutzer: Frage 2/);
  } finally {
    chatDbsSchliessen();
    db.close();
    if (altAb === undefined) delete process.env.VERDICHTUNG_AB; else process.env.VERDICHTUNG_AB = altAb;
    if (altMs === undefined) delete process.env.VERDICHTUNG_MIN_MS; else process.env.VERDICHTUNG_MIN_MS = altMs;
    rmSync(root, { recursive: true, force: true });
  }
});
