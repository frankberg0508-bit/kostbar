import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb } from '../src/db.js';

// Die Produktions-KI wird auch dann nicht aufgerufen, wenn auf dem Testhost Claude installiert ist.
process.env.KOSTBAR_CLAUDE_BIN = '/kostbar-test/kein-claude';
const { createHandler } = await import('../src/app.js');

test('HTTP-Chat nimmt zehn Fotos à 5 MiB an und überträgt alle an das Modell', async () => {
  const altUrl = process.env.CHAT_URL;
  const db = openDb(':memory:');
  let bildAnzahl = 0;
  let groessen = [];
  const modell = createServer(async (req, res) => {
    const teile = [];
    for await (const teil of req) teile.push(teil);
    const b = JSON.parse(Buffer.concat(teile).toString());
    const bilder = b.messages.at(-1).images;
    bildAnzahl = bilder.length;
    groessen = bilder.map(b => Buffer.byteLength(b, 'base64'));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ message: { content: 'Alle zehn angekommen' } }));
  });
  const app = createServer(createHandler(db, new URL('../public/', import.meta.url).pathname));
  try {
    await new Promise(resolve => modell.listen(0, '127.0.0.1', resolve));
    process.env.CHAT_URL = `http://127.0.0.1:${modell.address().port}/chat`;
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    const puffer = Buffer.alloc(5 * 1024 * 1024);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(puffer);
    const bild = `data:image/png;base64,${puffer.toString('base64')}`;
    const r = await fetch(`http://127.0.0.1:${app.address().port}/api/chat`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Zehn Fotos vergleichen' }], bilder: Array(10).fill(bild) }),
    });
    const body = await r.json();
    assert.equal(r.status, 200, JSON.stringify(body));
    assert.equal(body.antwort, 'Alle zehn angekommen');
    assert.deepEqual(body.bildHinweise, []);
    assert.equal(bildAnzahl, 10);
    assert.deepEqual(groessen, Array(10).fill(5 * 1024 * 1024));
  } finally {
    await Promise.all([app, modell].map(server => new Promise(resolve => server.close(resolve))));
    db.close();
    if (altUrl === undefined) delete process.env.CHAT_URL; else process.env.CHAT_URL = altUrl;
  }
});
