// Kategorien auf die feste Liste umstellen.
import { DatabaseSync } from 'node:sqlite';
const TROCKEN = process.argv.includes('--dry');
const db = new DatabaseSync('/app/data/katalog.db');
const FEST = ['Frühstück','Mittagessen','Abendessen','Dessert','Suppe','Eintöpfe','Salat','Beilagen','Brot','Backwaren','Zwischendurch','Getränke'];
const ROLLE = { fruehstueck: 'Frühstück', mittag: 'Mittagessen', abend: 'Abendessen', snack: 'Zwischendurch', getraenk: 'Getränke', dessert: 'Dessert' };
const DIREKT = { 'Suppe':'Suppe', 'Eintopf':'Eintöpfe', 'Salat':'Salat', 'Brot':'Brot', 'Backwaren':'Backwaren',
  'Genuss':'Dessert', 'Frühstück':'Frühstück', 'Abendessen':'Abendessen', 'Zwischendurch':'Zwischendurch', 'Getränke':'Getränke' };
const BEILAGE = new Set(['Dip','Vorspeise','Beilagen']);

const rows = db.prepare('SELECT id, title, category, role FROM recipes').all();
let geaendert = 0; const verteilung = {}; const beispiele = [];
for (const r of rows) {
  let neu = DIREKT[r.category];
  if (!neu) neu = BEILAGE.has(r.category) ? 'Beilagen' : (ROLLE[r.role] ?? 'Abendessen');
  if (!FEST.includes(neu)) neu = 'Abendessen';
  verteilung[neu] = (verteilung[neu] ?? 0) + 1;
  if (neu === r.category) continue;
  geaendert++;
  if (beispiele.length < 6) beispiele.push(`${r.title}: ${r.category || '—'} -> ${neu}`);
  if (!TROCKEN) db.prepare('UPDATE recipes SET category = ? WHERE id = ?').run(neu, r.id);
}
console.log(JSON.stringify({ modus: TROCKEN ? 'dry' : 'write', rezepte: rows.length, geaendert, verteilung, beispiele }, null, 1));
