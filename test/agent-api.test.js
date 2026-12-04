// API-Pfad: Wenn Claude nicht verfügbar ist, gehen Verlauf und Bild an den HTTP-Provider.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { pfadeFuer } from '../src/profil-datei.js';
import { chatDbsSchliessen, chatVerlauf } from '../src/chat-db.js';
import { agentReply } from '../src/agent/index.js';

test('API-Pfad bleibt bei Bild und Verlauf intakt', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-api-'));
  const db = openDb(':memory:');
  try {
    const ctx = { pfade: pfadeFuer(root), today: '2026-11-26', userId: 1 };
    const provider = { url: 'http://fake', token: null, model: 'test' };
    const gesehen = [];
    const fetchImpl = async (url, opt) => {
      gesehen.push(JSON.parse(opt.body));
      return { ok: true, json: async () => ({ message: { content: 'API-Antwort' } }) };
    };
    const bild = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')}`;
    const ergebnis = await agentReply(db, {
      date: ctx.today,
      messages: [{ role: 'user', content: 'Was ist das?' }],
      bild,
    }, { provider, ctx, fetchImpl, claude: { verfuegbar: () => false } });

    assert.equal(ergebnis.antwort, 'API-Antwort');
    assert.equal(gesehen.length, 1);
    assert.match(gesehen[0].messages[0].content, /Heute ist der 2026-11-26/);
    const letzte = gesehen[0].messages[gesehen[0].messages.length - 1];
    assert.deepEqual(letzte.images, [bild.split(',')[1]]);
  } finally {
    chatDbsSchliessen();
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});

for (const sdk of [false, true]) {
  test(`Zehn Fotos gehen vollständig und in Reihenfolge an ${sdk ? 'Claude' : 'den HTTP-Provider'}`, async () => {
    const root = mkdtempSync(join(tmpdir(), 'kostbar-zehn-'));
    const db = openDb(':memory:');
    try {
      const ctx = { pfade: pfadeFuer(root), today: '2026-11-30', userId: 1 };
      const bilder = Array.from({ length: 10 }, (_, i) => `data:image/png;base64,${Buffer.from(`89504e470d0a1a0a${i.toString(16).padStart(2, '0')}`, 'hex').toString('base64')}`);
      let gesehen;
      const r = await agentReply(db, { messages: [{ role: 'user', content: 'Vergleiche alle Fotos' }], bilder }, {
        provider: { url: 'http://fake', model: 'test' }, ctx,
        fetchImpl: async (url, opt) => {
          gesehen = JSON.parse(opt.body).messages.at(-1).images;
          return { ok: true, json: async () => ({ message: { content: 'Alle da' } }) };
        },
        claude: { verfuegbar: () => sdk, antwort: async ({ bilder }) => {
          gesehen = bilder.map(b => b.base64);
          return { text: 'Alle da' };
        } },
      });
      assert.equal(r.antwort, 'Alle da');
      assert.deepEqual(gesehen, bilder.map(b => b.split(',')[1]));
      assert.deepEqual(r.bildHinweise, []);
      assert.equal(readdirSync(ctx.pfade.medien).length, 10);
      assert.equal((chatVerlauf(2, ctx.pfade)[0].text.match(/\[Bild:/g) ?? []).length, 10);
    } finally { chatDbsSchliessen(); db.close(); rmSync(root, { recursive: true, force: true }); }
  });
}

test('Ungültiger Upload ersetzt kein Bild durch den Eingang und Text wird weiter beantwortet', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-bildfehler-'));
  const db = openDb(':memory:');
  try {
    const ctx = { pfade: pfadeFuer(root), today: '2026-11-30', userId: 1 };
    mkdirSync(ctx.pfade.eingang);
    writeFileSync(join(ctx.pfade.eingang, 'alt.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    const gesehen = [];
    const optionen = {
      provider: { url: 'http://fake', model: 'test' }, ctx,
      claude: { verfuegbar: () => false },
      fetchImpl: async (url, opt) => {
        gesehen.push(JSON.parse(opt.body).messages.at(-1));
        return { ok: true, json: async () => ({ message: { content: 'Text beantwortet' } }) };
      },
    };
    const messages = [{ role: 'user', content: 'Meine Textfrage' }];
    const r = await agentReply(db, { messages, bilder: ['keine Bilddatei'] }, optionen);
    assert.equal(r.antwort, 'Text beantwortet');
    assert.match(r.bildHinweise[0], /Bild 1.*ungültig/);
    assert.equal(gesehen[0].images, undefined);
    assert.equal(gesehen[0].content, messages[0].content);
    await agentReply(db, { messages, bilder: [] }, optionen);
    assert.equal(gesehen[1].images, undefined, 'explizit leere Liste nutzt keinen Eingangs-Rückfall');
    await agentReply(db, { messages }, optionen);
    assert.equal(gesehen[2].images.length, 1, 'Altclient ohne bilder-Feld behält den Eingangs-Rückfall');
  } finally { chatDbsSchliessen(); db.close(); rmSync(root, { recursive: true, force: true }); }
});

test('Ein Bild über 5 MiB schickt die ganze Bildliste an den API-Pfad', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-grosses-bild-'));
  const db = openDb(':memory:');
  try {
    const puffer = Buffer.alloc(5 * 1024 * 1024 + 1);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(puffer);
    const bilder = ['data:image/png;base64,iVBORw0KGgo=', `data:image/png;base64,${puffer.toString('base64')}`];
    let gesehen;
    await agentReply(db, { messages: [{ role: 'user', content: 'Beide Bilder' }], bilder }, {
      provider: { url: 'http://fake', model: 'test' },
      ctx: { pfade: pfadeFuer(root), today: '2026-11-30', userId: 1 },
      claude: { verfuegbar: () => true, antwort: async () => assert.fail('Diese Runde muss vollständig über HTTP laufen') },
      fetchImpl: async (url, opt) => {
        gesehen = JSON.parse(opt.body).messages.at(-1).images;
        return { ok: true, json: async () => ({ message: { content: 'Beide da' } }) };
      },
    });
    assert.deepEqual(gesehen, bilder.map(b => b.split(',')[1]));
  } finally { chatDbsSchliessen(); db.close(); rmSync(root, { recursive: true, force: true }); }
});
