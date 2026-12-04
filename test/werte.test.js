import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { werteLesen } from '../src/werte.js';

test('werte_lesen: Kategorien, exakter Tag und neue Registry-Kategorie', () => {
  const db = openDb(':memory:');
  try {
    db.prepare("INSERT INTO weight_entries(user_id,date,weight_kg) VALUES (1,'2026-11-23',89.2)").run();
    const kategorien = werteLesen(db, {}, { today: '2026-11-26' });
    assert.ok(kategorien.bereiche.some((k) => k.key === 'gewicht'));
    const gewicht = werteLesen(db, { bereich: 'gewicht', von: '2026-11-23', bis: '2026-11-23' }, { today: '2026-11-26' });
    assert.equal(gewicht.anzahl, 1);
    assert.equal(gewicht.eintraege[0].weight_kg, 89.2);
    assert.equal(gewicht.eintraege[0].datum, '2026-11-23');

    db.prepare(`INSERT INTO value_categories
      (key,label,source,date_column,fields_json,default_days,max_days,max_limit)
      VALUES ('stimmung','Stimmung','value_entries','datum','[{"key":"wert","label":"Wert"}]',30,31,50)`).run();
    db.prepare(`INSERT INTO value_entries(category,datum,values_json) VALUES ('stimmung','2026-11-23','{"wert":"gut"}')`).run();
    const stimmung = werteLesen(db, { bereich: 'stimmung', von: '2026-11-23', bis: '2026-11-23' }, { today: '2026-11-26' });
    assert.equal(stimmung.anzahl, 1);
    assert.equal(stimmung.eintraege[0].wert, 'gut');

    const unbekannt = werteLesen(db, { bereich: 'gibtsnicht' }, { today: '2026-11-26' });
    assert.match(unbekannt.fehler, /Unbekannte Kategorie/);
  } finally { db.close(); }
});
