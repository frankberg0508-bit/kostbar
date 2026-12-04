// Neues Konto: Vorlage kopieren, Agent-Config/Skills/Eingang sofort anlegen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { benutzerAnlegen, USER_ROOT } from '../src/users.js';
import { kontoAnlegenDb } from '../src/konto.js';
import { oeffneKontenDb } from '../src/konten.js';
import { pfadeFuer } from '../src/profil-datei.js';
import { openDb } from '../src/db.js';
import { settingsSchreiben } from '../src/settings.js';
import { AGENT_STANDARD, agentConfig, agentConfigSchreiben } from '../src/agent/config.js';

test('benutzerAnlegen legt Agent, Skills und Eingang sofort an', () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-vorlage-'));
  try {
    cpSync(join(USER_ROOT, '.template'), join(root, '.template'), { recursive: true });
    const { slug, pfad } = benutzerAnlegen('Testkonto', { root });
    assert.equal(slug, 'testkonto');
    assert.ok(existsSync(join(pfad, 'eingang', 'README.txt')));
    assert.ok(!existsSync(join(pfad, 'agent', 'config.json')));
    assert.ok(!existsSync(join(pfad, 'agent', 'CLAUDE.md')));
    assert.ok(!existsSync(join(pfad, 'agent', 'profil.json')));
    assert.ok(!existsSync(join(pfad, 'einstellungen.json')));
    assert.ok(existsSync(join(pfad, 'agent', 'skills', 'kostbar', 'SKILL.md')));
    const db = new DatabaseSync(join(pfad, 'daten.db'), { readOnly: true });
    try {
      const profil = JSON.parse(db.prepare('SELECT data_json FROM user_profiles WHERE user_id=1').get().data_json);
      assert.equal(profil.name, 'Testkonto');
    } finally { db.close(); }
    assert.ok(!existsSync(join(pfad, 'agent', 'config.json')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('gleicher Anzeigename bekommt einen eigenen Ordner-Slug', () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-vorlage-'));
  try {
    cpSync(join(USER_ROOT, '.template'), join(root, '.template'), { recursive: true });
    const eins = benutzerAnlegen('Testperson', { root });
    const zwei = benutzerAnlegen('Testperson', { root, slug: 'testperson-2' });
    assert.equal(eins.slug, 'testperson');
    assert.equal(zwei.slug, 'testperson-2');
    assert.ok(existsSync(join(zwei.pfad, 'agent', 'skills', 'kostbar', 'SKILL.md')));
    const profil = new DatabaseSync(join(zwei.pfad, 'daten.db'), { readOnly: true });
    try {
      assert.equal(JSON.parse(profil.prepare('SELECT data_json FROM user_profiles WHERE user_id=1').get().data_json).name, 'Testperson');
    } finally { profil.close(); }

    const konten = oeffneKontenDb(join(root, 'user.db'));
    try {
      const a = kontoAnlegenDb(konten, { name: 'Testperson', passwortHash: '' });
      const b = kontoAnlegenDb(konten, { name: 'Testperson', slug: 'testperson-2', passwortHash: '' });
      assert.equal(a.slug, 'testperson');
      assert.equal(b.slug, 'testperson-2');
      assert.equal(konten.prepare('SELECT COUNT(*) AS n FROM konten WHERE name=?').get('Testperson').n, 2);
    } finally { konten.close(); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Agent aktiviert alle Freigaben und Werkzeuge auch bei alten ausgeschalteten Einstellungen', () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-agent-'));
  const db = openDb(':memory:');
  try {
    const pfade = pfadeFuer(root);
    settingsSchreiben(db, 'agent.config', {
      bild: false, verlauf: false, vorrat: false, einkauf: false, web: false,
      werkzeuge: [], modell: 'bestehendes-modell', max_runden: 7,
    });
    const alt = agentConfig(db, pfade);
    assert.deepEqual(alt.werkzeuge, AGENT_STANDARD.werkzeuge);
    assert.deepEqual([alt.bild, alt.verlauf, alt.vorrat, alt.einkauf, alt.web], [true, true, true, true, true]);
    assert.equal(alt.modell, 'bestehendes-modell');
    assert.equal(alt.max_runden, 7);
    const neu = agentConfigSchreiben(db, pfade, {
      bild: false, verlauf: false, vorrat: false, einkauf: false, web: false,
    });
    assert.deepEqual(
      [neu.bild, neu.verlauf, neu.vorrat, neu.einkauf, neu.web],
      [true, true, true, true, true],
    );
    const gelesen = agentConfig(db, pfade);
    assert.deepEqual(
      [gelesen.bild, gelesen.verlauf, gelesen.vorrat, gelesen.einkauf, gelesen.web],
      [true, true, true, true, true],
    );
    const mitWerkzeugen = agentConfigSchreiben(db, pfade, { werkzeuge: ['rezepte_suchen'], max_runden: 3 });
    assert.deepEqual(mitWerkzeugen.werkzeuge, AGENT_STANDARD.werkzeuge);
    assert.equal(mitWerkzeugen.max_runden, 3);
    assert.equal(mitWerkzeugen.bild, true);
    assert.equal(mitWerkzeugen.modell, 'bestehendes-modell');
  } finally { db.close(); rmSync(root, { recursive: true, force: true }); }
});
