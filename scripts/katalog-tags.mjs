// Hauptzutaten-Tags fuer den Rezeptkatalog.
// Regel: Ein Tag wird gesetzt, wenn eine Zutat mit mindestens 5 % Mengenanteil
// vorkommt ODER im Titel steht. Kleinmengen (Salz, Pfeffer, Gewuerze, Oel) fallen raus.
import { DatabaseSync } from 'node:sqlite';

const TROCKEN = process.argv.includes('--dry');
const db = new DatabaseSync('/app/data/katalog.db');

const MAP = [
  ['Fisch', /fisch|lachs|kabeljau|thunfisch|forelle|hering|garnele|shrimp|scampi|muschel|sardine|makrele/],
  ['Kartoffeln', /kartoffel|kartoffeln/],
  ['Nudeln', /nudel|pasta|spaghetti|penne|tagliatelle|makkaroni|lasagne|farfalle|rigatoni/],
  ['Reis', /\breis\b|risotto|basmati|jasmine/],
  ['Fleisch', /h(ä|ae)hnchen|h(ü|ue)hner|pute|rind|schwein|hack|kalb|lamm|speck|schinken|salami|wurst/],
  ['Ei', /\bei\b|\beier\b|eigelb|eiwei(ß|ss)/],
  ['Käse', /k(ä|ae)se|quark|sahne|schmand|cr(è|e)me fra/],
  ['Brot', /brot|br(ö|oe)tchen|baguette|toast|brioche/],
  ['Hülsenfrüchte', /linse|linsen|bohne|bohnen|kichererbse|erbse|erbsen/],
  ['Gemüse', /tomate|zwiebel|paprika|lauch|porree|karotte|m(ö|oe)hre|brokkoli|spinat|zucchini|aubergine|kohl|sellerie|pilz|champignon/],
  ['Obst', /apfel|banane|beere|orange|zitrone|birne|pfirsich|mango|ananas/],
  ['Teig', /mehl|teig|bl(ä|ae)tterteig/],
];
const IGNORE = /salz|pfeffer|gew(ü|ue)rz|zucker|erythrit|(ö|oe)l\b|essig|wasser|br(ü|ue)he|backpulver|natron|st(ä|ae)rke|vanille|zimt|muskat|kurkuma|paprikapulver|chili|sauce|so(ß|ss)e|senf|ketchup/;

const rows = db.prepare(`SELECT id, title, tags FROM recipes`).all();
const zutaten = db.prepare(`SELECT recipe_id, name, amount, unit FROM recipe_ingredients ORDER BY recipe_id, pos`).all();
const perRezept = new Map();
for (const z of zutaten) {
  if (!perRezept.has(z.recipe_id)) perRezept.set(z.recipe_id, []);
  perRezept.get(z.recipe_id).push(z);
}

const alsGramm = (z) => {
  const a = Number(z.amount) || 0;
  const u = String(z.unit ?? '').toLowerCase();
  if (u === 'g' || u === 'gramm') return a;
  if (u === 'kg') return a * 1000;
  if (u === 'ml') return a;
  if (u === 'l') return a * 1000;
  if (u === 'el') return a * 15;
  if (u === 'tl') return a * 5;
  if (u === 'stk' || u === 'stück' || u === 'stueck') return a * 60;
  return a * 50; // Portionen/Prise grob
};

let geaendert = 0;
const beispiele = [];
for (const r of rows) {
  const liste = perRezept.get(r.id) ?? [];
  const gesamt = liste.reduce((s, z) => s + alsGramm(z), 0) || 1;
  const treffer = new Set();
  const titel = String(r.title ?? '').toLowerCase();
  for (const [tag, re] of MAP) {
    const direkte = liste.some(z => re.test(String(z.name ?? '').toLowerCase()) && alsGramm(z) / gesamt >= 0.05);
    if (direkte || re.test(titel)) treffer.add(tag);
  }
  for (const z of liste) {
    if (IGNORE.test(String(z.name ?? '').toLowerCase())) continue;
    for (const [tag, re] of MAP) {
      if (re.test(String(z.name ?? '').toLowerCase()) && alsGramm(z) / gesamt >= 0.15) treffer.add(tag);
    }
  }
  if (!treffer.size) continue;
  const alt = JSON.parse(r.tags || '[]');
  const neu = [...new Set([...alt, ...treffer])].sort((a, b) => a.localeCompare(b, 'de'));
  if (neu.length === alt.length) continue;
  geaendert++;
  if (beispiele.length < 5) beispiele.push({ id: r.id, titel: r.title, alt, neu });
  if (!TROCKEN) db.prepare('UPDATE recipes SET tags = ? WHERE id = ?').run(JSON.stringify(neu), r.id);
}
console.log(JSON.stringify({ modus: TROCKEN ? 'dry' : 'write', rezepte: rows.length, geaendert, beispiele }, null, 1));
