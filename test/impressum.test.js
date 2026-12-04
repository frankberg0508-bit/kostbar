import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const gate = { benutzer: 'tor', passwort: 'tor-passwort', secret: 'isolierter-impressumstest-mindestens-32', tage: 30 };
const laufend = [];

async function starte(optionen) {
  const db = openDb(':memory:');
  const server = createServer(createHandler(db, publicDir, optionen));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  laufend.push({ server, db });
  return `http://127.0.0.1:${server.address().port}`;
}

after(async () => {
  for (const { server, db } of laufend) {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});

test('Impressum kommt aus der Konfiguration und ist ohne Anmeldung erreichbar', async () => {
  const base = await starte({ zugang: gate, kontoPflicht: true, impressum: { name: 'Testbetreiber', mail: 'kontakt@example.org' } });
  const antwort = await fetch(base + '/impressum.js');
  assert.equal(antwort.status, 200);
  const text = await antwort.text();
  assert.match(text, /"platzhalter":false/);
  assert.match(text, /"name":"Testbetreiber"/);
  assert.match(text, /"mail":"kontakt@example\.org"/);
});

test('ohne Konfiguration steht der Platzhalter drin', async () => {
  const base = await starte({});
  const text = await (await fetch(base + '/impressum.js')).text();
  assert.match(text, /"platzhalter":true/);
  assert.match(text, /betreiber@example\.org/);
  assert.ok(!text.includes('Testbetreiber'));
});

test('nur ein Wert gesetzt ergibt weiter den Platzhalter', async () => {
  const base = await starte({ impressum: { name: 'Nur Name' } });
  const text = await (await fetch(base + '/impressum.js')).text();
  assert.match(text, /"platzhalter":true/);
});
