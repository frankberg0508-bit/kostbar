// Sucht auf Wikimedia Commons Bildkandidaten je Rezept und schreibt sie als JSON-Liste.
// Aufruf: node katalog/skripte/rezepte-bilder-suche.js <ausgabe.json> [slug ...]
// Die Auswahl trifft ein Mensch (bzw. der Agent) und trägt sie in rezepte-bilder-auswahl.js ein.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const HIER = __dirname;
const REZEPTE = JSON.parse(fs.readFileSync(path.join(HIER, '..', 'rezepte.json'), 'utf8')).rezepte;
const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'Mahlzeit/0.1 (private Hobby-App)';

// Suchbegriffe je Slug (mehrere werden nacheinander probiert)
const BEGRIFFE = {
  'quark-beeren-walnuss': ['berry quark', 'Quark mit Beeren', 'quark berries bowl'],
  'overnight-oats-skyr-himbeer': ['overnight oats', 'overnight oatmeal', 'oats jar raspberries'],
  'ruehrei-vollkornbrot-tomate': ['scrambled eggs bread tomato', 'scrambled eggs on toast'],
  'omelett-spinat-feta': ['spinach feta omelette', 'spinach omelette'],
  'huettenkaese-brot-radieschen-ei': ['radishes bread', 'radish sandwich', 'Radieschenbrot'],
  'skyr-apfel-zimt-bowl': ['skyr apple', 'yogurt apple cinnamon bowl', 'skyr'],
  'quark-hafer-pfannkuchen-beeren': ['pancakes berries', 'oatmeal pancakes', 'pancakes blueberries'],
  'harzer-roggenbrot-zwiebel': ['Harzer Käse Brot', 'Harzer Käse Zwiebeln', 'Harzer cheese'],
  'forelle-knaecke-gurke': ['smoked trout crispbread', 'smoked trout open sandwich', 'smoked trout'],
  'shakshuka-feta': ['shakshuka', 'shakshouka pan'],
  'chia-quark-kakao': ['chocolate chia pudding', 'chia pudding raspberries'],
  'protein-porridge-heidelbeeren': ['porridge blueberries walnuts', 'porridge blueberries'],
  'avocado-ei-brot': ['avocado toast poached egg', 'avocado toast egg'],
  'huettenkaese-erdbeer-mandel': ['cottage cheese strawberries', 'cottage cheese fruit'],
  'caprese-brot-ei': ['tomato mozzarella sandwich', 'caprese bruschetta', 'tomato mozzarella bread'],
  'tzatziki-quark-knaecke': ['tzatziki', 'tzatziki bowl cucumber'],
  'bauernfruehstueck-leicht': ['Bauernfrühstück', 'farmer breakfast potatoes eggs'],
  'quark-hafer-kuechlein-ofen': ['blueberry muffins', 'oat muffins', 'muffins berries'],
  'erdnuss-apfel-quark': ['quark', 'Speisequark', 'yogurt apple'],
  'pilz-lauch-ruehrei-roggenbrot': ['scrambled eggs mushrooms', 'mushroom scrambled eggs toast'],
  'linsen-dal-spinat-reis': ['dal spinach rice', 'red lentil dal', 'masoor dal'],
  'haehnchen-gemuese-bratreis': ['chicken fried rice vegetables', 'chicken fried rice'],
  'vollkornnudeln-thunfisch-zucchini': ['pasta tuna tomato sauce', 'tuna pasta'],
  'pellkartoffeln-kraeuterquark': ['Pellkartoffeln Quark', 'potatoes quark herbs', 'Kartoffeln mit Quark'],
  'puten-chili-kidneybohnen': ['chili con carne rice', 'chili con carne'],
  'kichererbsen-feta-salat-brot': ['chickpea salad feta', 'chickpea salad'],
  'ofenlachs-kartoffeln-bohnen': ['baked salmon potatoes green beans', 'salmon green beans potatoes'],
  'linseneintopf-pute': ['Linseneintopf', 'lentil stew carrots', 'lentil soup'],
  'vollkorn-bolognese-pute-linsen': ['whole wheat spaghetti bolognese', 'spaghetti bolognese'],
  'salat-thunfisch-ei-brot': ['tuna salad egg lettuce', 'tuna egg salad'],
  'haehnchen-kartoffel-brokkoli-blech': ['roast chicken potatoes broccoli', 'chicken broccoli potatoes baked'],
  'lachs-spinat-kartoffeln': ['salmon spinach potatoes', 'pan fried salmon spinach'],
  'puten-gemuesepfanne-kichererbsen': ['chicken pepper zucchini', 'chicken bell pepper stir fry', 'chickpeas chicken'],
  'garnelen-zucchini-vollkornnudeln': ['shrimp zucchini pasta', 'garlic shrimp pasta'],
  'gemuese-frittata-feta-kartoffel': ['vegetable frittata', 'potato frittata'],
  'hering-apfel-joghurt-kartoffeln': ['Heringsstipp', 'Hering Hausfrauenart', 'herring potatoes'],
  'kichererbsen-spinat-curry': ['chickpea spinach curry', 'chana palak', 'chickpea curry'],
  'puten-krautpfanne-kartoffeln': ['fried cabbage', 'cabbage stir fry meat', 'Weißkohl gebraten'],
  'linsensalat-feta-rucola': ['lentil salad feta', 'lentil salad'],
  'haehnchen-curry-blumenkohl-erbsen': ['chicken curry rice', 'chicken curry', 'cauliflower peas curry'],
  'forelle-kartoffeln-gurkensalat': ['smoked trout potatoes', 'smoked trout fillet plate'],
  'spargel-kartoffeln-ruehrei': ['asparagus scrambled eggs', 'Spargel Rührei', 'asparagus eggs potatoes'],
  'gefuellte-paprika-putenhack': ['stuffed peppers', 'gefüllte Paprika'],
  'bohnen-tomaten-suppe-feta': ['white bean soup', 'bean soup', 'tomato soup beans'],
  'ingwer-huehnersuppe-gemuese': ['chicken noodle soup vegetables', 'chicken vegetable soup'],
  'lachs-reis-bowl-avocado': ['salmon poke bowl', 'salmon rice bowl avocado'],
  'haehnchen-salat-joghurt-senf': ['grilled chicken salad', 'chicken salad lettuce'],
  'ofen-aubergine-mozzarella': ['melanzane alla parmigiana', 'baked eggplant mozzarella tomato'],
  'rosenkohl-kartoffel-pute': ['roasted brussels sprouts', 'brussels sprouts dish', 'Rosenkohl'],
  'pilz-ruehrei-huettenkaese-brot': ['scrambled eggs mushrooms bread', 'scrambled eggs with mushrooms'],
  'makrele-feldsalat-apfel': ['smoked mackerel salad', 'mackerel salad'],
  'garnelen-gemuese-wok': ['shrimp stir fry vegetables', 'shrimp broccoli stir fry'],
  'pute-kohlrabi-joghurtsosse': ['kohlrabi', 'Kohlrabi Gemüse', 'turkey breast vegetables'],
  'thunfisch-bohnen-salat': ['tuna white bean salad', 'insalata di fagioli e tonno', 'tuna bean salad'],
  'blumenkohl-brokkoli-auflauf': ['cauliflower broccoli gratin', 'cauliflower casserole', 'broccoli casserole'],
  'sauerkraut-kartoffel-pfanne-ei': ['sauerkraut fried egg', 'sauerkraut potatoes', 'Sauerkraut'],
  'apfel-walnuesse': ['apple walnuts', 'walnuts apple', 'walnuts bowl'],
  'huettenkaese-radieschen-knaecke': ['cottage cheese crispbread', 'cottage cheese bowl', 'Hüttenkäse'],
  'eier-gurke-senf': ['boiled eggs', 'hard-boiled eggs', 'eggs halved'],
  'skyr-himbeeren-mandeln': ['yogurt raspberries', 'raspberries yogurt bowl', 'skyr berries'],
  'hummus-gemuesesticks': ['hummus vegetable sticks', 'hummus carrots'],
  'harzer-knaecke-gurke': ['Harzer Käse', 'Harzer Roller', 'sour milk cheese'],
  'joghurt-zimt-haselnuss': ['yogurt hazelnuts', 'yogurt with nuts'],
  'caprese-cherrytomaten': ['caprese salad cherry tomatoes', 'caprese salad'],
  'geroestete-kichererbsen': ['roasted chickpeas', 'roasted chickpeas snack'],
  'thunfisch-dip-gurke': ['tuna cucumber', 'tuna spread', 'tuna salad'],
  'kakao-quark-creme': ['chocolate quark', 'chocolate pudding raspberries', 'chocolate mousse raspberries'],
  'erdnuesse-gouda-wuerfel': ['peanuts', 'cheese cubes', 'roasted peanuts'],
  'kohlrabi-frischkaese-dip': ['kohlrabi sticks', 'kohlrabi dip', 'kohlrabi raw'],
  'paprika-feta-creme': ['bell pepper strips dip', 'tirokafteri', 'feta dip peppers'],
  'avocado-ei-knaecke': ['avocado egg crispbread', 'avocado egg cracker', 'avocado toast egg slices']
};

const LIZENZ_OK = /^(cc0|public domain|pd\b|pdm|cc[ -]by(-sa)?[ -]\d)/i;
function lizenzOk(name) {
  if (!name) return false;
  if (/nc|nd/i.test(name.replace(/^cc[ -]by(-sa)?/i, ''))) return false;
  return LIZENZ_OK.test(name.trim());
}

const schlaf = ms => new Promise(r => setTimeout(r, ms));
const ohneHtml = s => (s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

async function suche(begriff, versuch = 0) {
  const p = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrsearch: `${begriff} filetype:bitmap`,
    gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo', iiprop: 'url|extmetadata|size', iiurlwidth: '640'
  });
  const res = await fetch(`${API}?${p}`, { headers: { 'User-Agent': UA } });
  if (res.status === 429 && versuch < 4) {
    const warte = (Number(res.headers.get('retry-after')) || 15 * (versuch + 1)) * 1000;
    console.warn(`429 – warte ${warte / 1000} s`); await schlaf(warte); return suche(begriff, versuch + 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  const seiten = Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index);
  return seiten.map(s => {
    const ii = s.imageinfo?.[0] || {}; const m = ii.extmetadata || {};
    return {
      titel: s.title, lizenz: m.LicenseShortName?.value || null, autor: ohneHtml(m.Artist?.value),
      beschreibung: ohneHtml(m.ImageDescription?.value).slice(0, 140), breite: ii.width, hoehe: ii.height,
      thumb: ii.thumburl, seite: ii.descriptionurl
    };
  }).filter(k => lizenzOk(k.lizenz) && k.breite >= 400);
}

async function main() {
  const aus = process.argv[2];
  if (!aus) { console.error('Ausgabedatei fehlt'); process.exit(1); }
  const nur = process.argv.slice(3);
  // vorhandene Ergebnisse weiterverwenden; nur leere oder ausdrücklich genannte Slugs neu suchen
  const ergebnis = fs.existsSync(aus) ? JSON.parse(fs.readFileSync(aus, 'utf8')) : {};
  for (const r of REZEPTE) {
    if (nur.length ? !nur.includes(r.slug) : (ergebnis[r.slug] || []).length > 0) continue;
    const liste = []; const gesehen = new Set();
    for (const b of BEGRIFFE[r.slug] || [r.titel]) {
      try {
        for (const k of await suche(b)) if (!gesehen.has(k.titel)) { gesehen.add(k.titel); liste.push({ ...k, begriff: b }); }
      } catch (e) { console.warn(r.slug, b, e.message); }
      await schlaf(2500);
      if (liste.length >= 10) break;
    }
    ergebnis[r.slug] = liste;
    console.log(r.slug, liste.length);
    fs.writeFileSync(aus, JSON.stringify(ergebnis, null, 1));
  }
}
module.exports = { BEGRIFFE, lizenzOk };
if (require.main === module) main();
