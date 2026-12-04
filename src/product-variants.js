// Eine Ware, viele Etiketten: gleiche Produkte mit unterschiedlicher EAN werden zu einer
// Familie zusammengefasst. Die Produkte selbst bleiben unverändert — der Barcode bleibt
// eindeutig, Bilder und Nährwerte hängen weiter an jedem einzelnen Etikett.
//
// Zwei Wege in dieselbe Familie:
//  • Waagencode (EAN beginnt mit 2): Der Artikelstamm steckt in der Nummer, das Gewicht dahinter.
//    Jedes Stück hat dadurch eine eigene Nummer, obwohl es dieselbe Ware ist.
//  • Gleicher Name, gleiche Marke, gleiche Packung und gleiche Nährwerte bei anderer EAN:
//    das ist dieselbe Ware unter einem zweiten Etikett (Charge, neuer Aufdruck).
//
// Gespeichert werden nur Familien mit mindestens zwei Mitgliedern.

const norm = (v) => String(v ?? '').toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
const zahl = (v) => (v == null ? '-' : Number(v).toFixed(1));
const signatur = (p) => [p.kcal, p.carbs, p.protein, p.fat].map(zahl).join('/');

// Gruppiert wird über Name, Marke, Packung und Nährwerte — nicht über die Ziffernfolge
// der Waagennummer. Die Präfixe sind bei den Händlern nicht einheitlich: 2000000 ist
// ein Sammelcode für völlig verschiedene Produkte, 2814521 dagegen ein echter Artikel.
export function variantKey(p) {
  return `n:${[norm(p?.name), norm(p?.brand), p?.pack_amount ?? '', p?.pack_unit ?? '', signatur(p ?? {})].join('|')}`;
}

export function ensureVariantTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS product_variants(
    barcode TEXT PRIMARY KEY,
    family_key TEXT NOT NULL,
    lead_barcode TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_product_variants_family ON product_variants(family_key);
  CREATE INDEX IF NOT EXISTS idx_product_variants_lead ON product_variants(lead_barcode);`);
}

export function hasProductVariants(db) {
  try { return db.prepare(`SELECT 1 FROM product_variants LIMIT 1`).get() != null; }
  catch { return false; }
}

// Alle Familien neu bestimmen. Nur der Chef steht in der Produktliste, die Etiketten hängen daran.
export function rebuildProductVariants(db) {
  ensureVariantTable(db);
  const rows = db.prepare(`SELECT barcode, name, brand, pack_amount, pack_unit, kcal, carbs, protein, fat, image
    FROM products ORDER BY barcode`).all();
  const familien = new Map();
  for (const p of rows) {
    const key = variantKey(p);
    if (!familien.has(key)) familien.set(key, []);
    familien.get(key).push(p);
  }
  const ins = db.prepare('INSERT INTO product_variants(barcode, family_key, lead_barcode) VALUES (?,?,?)');
  let n = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DELETE FROM product_variants');
    for (const [key, gruppe] of familien) {
      if (gruppe.length < 2) continue;
      // Chef: bevorzugt ein echtes Handelsetikett (keine Waagennummer), sonst der erste.
      const chef = gruppe.find(p => !/^2\d{12}$/.test(p.barcode)) ?? gruppe[0];
      for (const p of gruppe) { ins.run(p.barcode, key, chef.barcode); n++; }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { produkte: n, familien: [...familien.values()].filter(g => g.length > 1).length };
}

// Ein einzelnes Produkt einordnen, ohne alles neu zu rechnen (für neu angelegte Produkte).
// Sucht unter gleichem Namen nach einem Partner mit identischer Signatur; das ist billig,
// weil es nur beim Anlegen läuft.
export function saveProductVariant(db, product) {
  if (!product?.barcode) return null;
  ensureVariantTable(db);
  const key = variantKey(product);
  const kandidaten = db.prepare(`SELECT barcode, name, brand, pack_amount, pack_unit, kcal, carbs, protein, fat
    FROM products WHERE barcode <> ? AND name = ? LIMIT 20`).all(product.barcode, product.name ?? '');
  const partner = kandidaten.find(k => variantKey(k) === key);
  if (!partner) return null;
  const lead = db.prepare('SELECT lead_barcode FROM product_variants WHERE barcode = ?').get(partner.barcode)?.lead_barcode
    ?? partner.barcode;
  const ins = db.prepare(`INSERT INTO product_variants(barcode, family_key, lead_barcode) VALUES (?,?,?)
    ON CONFLICT(barcode) DO UPDATE SET family_key=excluded.family_key, lead_barcode=excluded.lead_barcode`);
  ins.run(product.barcode, key, lead);
  ins.run(partner.barcode, key, lead);
  return lead;
}
