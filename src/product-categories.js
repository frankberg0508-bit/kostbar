// Eigene, kurze Produktnavigation. OFF-Kategorien sind hilfreich, aber zu tief und mehrsprachig für
// eine schnelle deutsche Oberfläche. Diese Taxonomie hat eine stabile Haupt- und Unterkategorie.
export const OTHER_GROUP_KEY = 'other';
export const OTHER_SUB_KEY = 'other';

// Im Katalogmodus sind `products` und `product_categories` TEMP-Views über den gemeinsamen
// Katalog plus mögliche Altbestände im Konto. Neue Produktdaten gehören in den Katalog.
function hasTempView(db, name) {
  try {
    return !!db.prepare("SELECT 1 FROM sqlite_temp_master WHERE type='view' AND name=?").get(name);
  } catch {
    return false;
  }
}

export function productWriteTable(db) {
  return hasTempView(db, 'products') ? 'katalog.products' : 'products';
}

export function productCategoryWriteTable(db) {
  return hasTempView(db, 'product_categories') ? 'katalog.product_categories' : 'product_categories';
}

export const PRODUCT_CATEGORY_TREE = [
  {
    key: 'baby', label: 'Babynahrung', icon: '🍼', description: 'Säuglingsmilch, Breie und Gläschen',
    tags: ['en:baby-foods', 'en:baby-milks', 'en:baby-formula', 'en:infant-formulas', 'en:baby-cereals'],
    weakTags: ['en:baby-food'], names: /baby|saeugling|anfangsmilch|folgemilch|babybrei|kindermilch/,
    defaultSub: 'baby_food', subs: [
      { key: 'formula', label: 'Säuglingsmilch', icon: '🍼', tags: ['en:baby-milks', 'en:baby-formula', 'en:infant-formulas', 'en:follow-on-milks'], names: /anfangsmilch|folgemilch|saeuglingsmilch|kindermilch/ },
      { key: 'baby_food', label: 'Breie & Gläschen', icon: '🥣', tags: ['en:baby-foods', 'en:baby-cereals'], names: /brei|gläschen|glaeschen/ },
    ],
  },
  {
    key: 'supplements', label: 'Sportnahrung & Supplemente', icon: '💪', description: 'Proteinpulver, Vitamine und Sportnahrung',
    tags: ['en:dietary-supplements', 'en:bodybuilding-supplements', 'en:protein-powders', 'en:vitamins', 'en:minerals', 'en:sport-nutrition'], weakTags: [],
    names: /whey|proteinpulver|protein powder|bodybuilding|creatine|kreatin|vitamin|mineral|picolinate|supplement|sportnahrung/,
    defaultSub: 'supplement_other', subs: [
      { key: 'protein', label: 'Protein & Sportnahrung', icon: '🥤', tags: ['en:protein-powders', 'en:bodybuilding-supplements'], names: /whey|proteinpulver|protein powder|creatine|kreatin|sportnahrung/ },
      { key: 'vitamins', label: 'Vitamine & Mineralstoffe', icon: '💊', tags: ['en:vitamins', 'en:minerals', 'en:dietary-supplements'], names: /vitamin|mineral|picolinate|supplement/ },
      { key: 'supplement_other', label: 'Weitere Supplemente', icon: '💊', tags: [], names: /supplement/ },
    ],
  },
  {
    key: 'dairy', label: 'Milchprodukte & Eier', icon: '🥛', description: 'Milch, Joghurt, Quark, Käse und Eier',
    tags: ['en:dairies', 'en:dairy-products', 'en:milks', 'en:cheeses', 'en:yogurts', 'en:fermented-milks', 'en:fermented-milk-products', 'en:creams', 'en:eggs', 'en:butters', 'en:plant-based-milks', 'en:plant-based-milk-substitutes', 'en:plant-based-milk-alternatives', 'en:dairy-desserts', 'en:cream-cheeses', 'en:cow-cheeses'],
    weakTags: ['en:dairy'], names: /milch|milk|joghurt|yogurt|quark|käse|kaese|kase|cheese|butter|sahne|cream|skyr|kefir|ayran|hüttenkäse|huttenkase|huettenkaese|frischkase|eier|eiern|gouda|mozzarella|feta|parmesan|emmentaler|edamer|schmand|creme fraiche/,
    defaultSub: 'milk', subs: [
      { key: 'cheese', label: 'Käse', icon: '🧀', tags: ['en:cheeses', 'en:blue-veined-cheeses', 'en:hard-cheeses', 'en:soft-cheeses', 'en:fresh-cheeses', 'en:grated-cheeses'], names: /käse|kaese|kase|cheese|gouda|edamer|camembert|brie|mozzarella|parmesan|parmigiano|reggiano|grana|padano|cheddar|emmentaler|feta|frischkäse|frischkaese|frischkase|tilsiter|maasdam|leerdammer|bergkäse|bergkaese/ },
      { key: 'yogurt', label: 'Joghurt & Skyr', icon: '🥣', tags: ['en:yogurts', 'en:fermented-milks'], names: /joghurt|skyr|kefir/ },
      { key: 'quark', label: 'Quark', icon: '🥣', tags: ['en:quarks'], names: /quark|hüttenkäse|huettenkaese/ },
      { key: 'eggs', label: 'Eier', icon: '🥚', tags: ['en:eggs'], names: /eier|eiern/ },
      { key: 'cream_butter', label: 'Sahne & Butter', icon: '🧈', tags: ['en:creams', 'en:butters'], names: /sahne|butter|schmand|creme fraiche|crème fraîche/ },
      { key: 'milk', label: 'Milch & Alternativen', icon: '🥛', tags: ['en:milks', 'en:plant-based-milks', 'en:plant-based-milk-substitutes'], names: /milch|milk|drink|ayran|haferdrink|sojadrink|mandeldrink|reisdrink|kokosmilch|coconut milk/ },
    ],
  },
  {
    key: 'beverages', label: 'Getränke', icon: '🥤', description: 'Wasser, Säfte, Kaffee, Tee und Alkohol',
    tags: ['en:beverages', 'en:drinks', 'en:waters', 'en:mineral-waters', 'en:spring-waters', 'en:juices', 'en:fruit-juices', 'en:vegetable-juices', 'en:sodas', 'en:colas', 'en:coffees', 'en:teas', 'en:beers', 'en:wines', 'en:alcoholic-beverages', 'en:spirits', 'en:energy-drinks', 'en:beverages-and-beverages-preparations', 'en:fruit-based-beverages', 'en:juices-and-nectars', 'en:sweetened-beverages', 'en:carbonated-drinks', 'en:non-alcoholic-beverages', 'en:flavoured-soft-drinks'],
    weakTags: ['en:plant-based-beverages'], names: /wasser|water|saft|juice|limonade|cola|bier|beer|pils|lager|wein|wine|sekt|kaffee|coffee|latte|tee|tea|smoothie|energy drink|schorle|lemonade|matcha|getränk|getraenk|erfrischungs|nektar|eistee|mineralwasser|fruchtsaft/,
    defaultSub: 'other_drinks', subs: [
      { key: 'water', label: 'Wasser', icon: '💧', tags: ['en:waters', 'en:mineral-waters', 'en:spring-waters'], names: /wasser/ },
      { key: 'juice', label: 'Säfte & Schorlen', icon: '🧃', tags: ['en:juices', 'en:fruit-juices', 'en:vegetable-juices'], names: /saft|schorle|nektar|fruchtsaft/ },
      { key: 'soda', label: 'Limonaden', icon: '🥤', tags: ['en:sodas', 'en:colas', 'en:energy-drinks'], names: /limonade|cola|energy drink/ },
      { key: 'coffee', label: 'Kaffee', icon: '☕', tags: ['en:coffees'], names: /kaffee|espresso/ },
      { key: 'tea', label: 'Tee', icon: '🍵', tags: ['en:teas'], names: /\btee\b/ },
      { key: 'beer_wine', label: 'Bier, Wein & Spirituosen', icon: '🍷', tags: ['en:beers', 'en:wines', 'en:alcoholic-beverages', 'en:spirits'], names: /bier|pils|lager|wein|sekt|spirituosen/ },
      { key: 'other_drinks', label: 'Weitere Getränke', icon: '🥤', tags: [], names: /getränk|getraenk|drink/ },
    ],
  },
  {
    key: 'produce', label: 'Obst & Gemüse', icon: '🥦', description: 'Frisches Obst, Gemüse, Kräuter und Pilze',
    tags: ['en:fruits', 'en:vegetables', 'en:potatoes', 'en:mushrooms', 'en:fresh-herbs', 'en:herbs', 'en:berries', 'en:citrus-fruits', 'en:leaf-vegetables', 'en:root-vegetables', 'en:vegetables-based-foods', 'en:fruits-and-vegetables-based-foods', 'en:fruit-based-foods'],
    weakTags: ['en:vegetable-based-foods'], names: /apfel|apple|birne|banane|banana|kiwi|aprikose|mandarine|clementine|granatapfel|litschi|kirsche|pflaume|nektarine|melone|heidelbeere|dattel|feige|ingwer|kurbis|kuerbis|rosenkohl|rucola|spargel|radieschen|kohlrabi|beere|berry|erdbeer|strawberry|himbeer|blaubeer|orange|zitrone|lemon|traube|tomate|tomato|gurke|cucumber|paprika|karotte|möhre|moehre|kartoffel|potato|zwiebel|onion|knoblauch|garlic|brokkoli|broccoli|blumenkohl|spinat|spinach|salat|salad|pilz|champignon|kräuter|kraeuter|lauch|sellerie|kohl|zucchini|aubergine|avocado|mango|pfirsich|peach|ananas|pineapple|mais|corn|gemüse|gemuse|frucht|fruit|weintraube|weintrauben|apfelsaft|orangensaft/,
    defaultSub: 'vegetables', subs: [
      { key: 'fruit', label: 'Obst', icon: '🍎', tags: ['en:fruits', 'en:berries', 'en:citrus-fruits', 'en:stone-fruits', 'en:tropical-fruits'], names: /apfel|birne|banane|beere|erdbeer|himbeer|blaubeer|orange|zitrone|traube|pfirsich|pflaume|kiwi|kirsche|nektarine|melone|heidelbeere|dattel|feige|mango|ananas|avocado|aprikose/ },
      { key: 'vegetables', label: 'Gemüse', icon: '🥦', tags: ['en:vegetables', 'en:tomatoes', 'en:cucumbers', 'en:leaf-vegetables', 'en:root-vegetables', 'en:cabbages', 'en:onions'], names: /tomate|gurke|paprika|karotte|möhre|moehre|brokkoli|blumenkohl|spinat|salat|lauch|sellerie|kohl|zucchini|aubergine|zwiebel/ },
      { key: 'herbs', label: 'Kräuter', icon: '🌿', tags: ['en:fresh-herbs', 'en:herbs'], names: /kräuter|kraeuter|basilikum|petersilie|schnittlauch|dill|rosmarin|thymian/ },
      { key: 'mushrooms', label: 'Pilze', icon: '🍄', tags: ['en:mushrooms'], names: /pilz|champignon/ },
      { key: 'potatoes', label: 'Kartoffeln', icon: '🥔', tags: ['en:potatoes'], names: /kartoffel/ },
    ],
  },
  {
    key: 'meat_fish', label: 'Fleisch, Wurst & Fisch', icon: '🐟', description: 'Fleisch, Wurst, Aufschnitt und Fisch',
    tags: ['en:meats', 'en:fishes', 'en:seafood', 'en:poultry', 'en:sausages', 'en:hams', 'en:prepared-meats', 'en:meat-products', 'en:fresh-fishes', 'en:meats-and-their-products', 'en:fishes-and-their-products', 'en:poultries', 'en:chickens', 'en:salami', 'en:cured-sausages', 'en:fatty-fishes', 'en:fish-fillets'],
    weakTags: ['en:animal-products'], names: /fleisch|meat|wurst|schinken|salami|hähnchen|hahnchen|haehnchen|chicken|huhn|pute|poulet|rind|beef|schwein|pork|lamm|fisch|fish|lachs|salmon|thunfisch|tuna|forelle|garnelen|shrimp|bacon|schnitzel|nuggets|burger|steak|frikadellen|filet|wiener|geflügel|geflugel/,
    defaultSub: 'meat', subs: [
      { key: 'poultry', label: 'Geflügel', icon: '🍗', tags: ['en:poultry', 'en:chickens', 'en:turkeys'], names: /hähnchen|haehnchen|huhn|pute|geflügel|gefluegel/ },
      { key: 'beef', label: 'Rind & Kalb', icon: '🥩', tags: ['en:beef', 'en:veal'], names: /rind|kalb/ },
      { key: 'pork', label: 'Schwein & Lamm', icon: '🥩', tags: ['en:pork', 'en:lamb'], names: /schwein|lamm/ },
      { key: 'sausage', label: 'Wurst & Aufschnitt', icon: '🌭', tags: ['en:sausages', 'en:hams', 'en:prepared-meats'], names: /wurst|schinken|salami|aufschnitt/ },
      { key: 'fish', label: 'Fisch & Meeresfrüchte', icon: '🐟', tags: ['en:fishes', 'en:seafood', 'en:fresh-fishes'], names: /fisch|lachs|thunfisch|forelle|garnelen|shrimp/ },
      { key: 'meat', label: 'Weitere Fleischsorten', icon: '🥩', tags: [], names: /fleisch/ },
    ],
  },
  {
    key: 'bakery', label: 'Brot & Backwaren', icon: '🍞', description: 'Brot, Brötchen, Toast und Gebäck',
    tags: ['en:breads', 'en:bakery-products', 'en:rolls', 'en:toasts', 'en:viennoiseries', 'en:pastries'],
    weakTags: ['en:bread'], names: /brot|bread|brötchen|broetchen|baguette|toast|croissant|brezel|tortilla|wrap|oatcake/,
    defaultSub: 'bread', subs: [
      { key: 'bread', label: 'Brot', icon: '🍞', tags: ['en:breads'], names: /brot/ },
      { key: 'rolls', label: 'Brötchen', icon: '🥐', tags: ['en:rolls'], names: /brötchen|broetchen|baguette/ },
      { key: 'toast', label: 'Toast', icon: '🍞', tags: ['en:toasts'], names: /toast/ },
      { key: 'pastries', label: 'Gebäck', icon: '🥐', tags: ['en:pastries', 'en:viennoiseries'], names: /croissant|brezel|gebäck|gebaeck/ },
    ],
  },
  {
    key: 'grains', label: 'Getreide, Nudeln & Reis', icon: '🌾', description: 'Haferflocken, Müsli, Nudeln, Reis und Mehl',
    tags: ['en:cereals', 'en:cereal-products', 'en:breakfast-cereals', 'en:pastas', 'en:rices', 'en:flours', 'en:oat-flakes', 'en:mueslis', 'en:baking-mixes', 'en:cereals-and-their-products', 'en:cereal-grains', 'en:pastas-and-dumplings', 'en:noodles'],
    weakTags: ['en:cereals-and-potatoes'], names: /haferflocken|oat|müsli|musli|muesli|nudeln|noodle|pasta|spaghetti|macaroni|penne|fusilli|ravioli|gnocchi|reis|rice|couscous|quinoa|mehl|flour|backmischung|getreide|cereal|flakes|dinkel/,
    defaultSub: 'cereal', subs: [
      { key: 'oats', label: 'Haferflocken', icon: '🌾', tags: ['en:oat-flakes', 'en:oats'], names: /haferflocken|hafer/ },
      { key: 'muesli', label: 'Müsli & Cerealien', icon: '🥣', tags: ['en:mueslis', 'en:breakfast-cereals'], names: /müsli|muesli|cereal/ },
      { key: 'pasta', label: 'Nudeln', icon: '🍝', tags: ['en:pastas'], names: /nudeln|pasta|spaghetti|penne|fusilli/ },
      { key: 'rice', label: 'Reis', icon: '🍚', tags: ['en:rices'], names: /reis/ },
      { key: 'flour', label: 'Mehl & Backmischungen', icon: '🌾', tags: ['en:flours', 'en:baking-mixes'], names: /mehl|backmischung/ },
      { key: 'cereal', label: 'Weitere Getreideprodukte', icon: '🌾', tags: ['en:cereals', 'en:cereal-products'], names: /getreide|couscous|quinoa/ },
    ],
  },
  {
    key: 'ready', label: 'Fertiggerichte & Tiefkühl', icon: '🍲', description: 'Pizza, Suppen, Fertigmahlzeiten und Tiefkühlgerichte',
    tags: ['en:meals', 'en:prepared-meals', 'en:pizzas', 'en:soups', 'en:ready-made-meals', 'en:sandwiches', 'en:pasta-dishes', 'en:prepared-salads'],
    weakTags: ['en:frozen-foods', 'en:prepared-foods'], names: /fertiggericht|pizza|tiefkühl|tiefkuehl|suppe|eintopf|lasagne|auflauf/,
    defaultSub: 'ready_meals', subs: [
      { key: 'pizza', label: 'Pizza', icon: '🍕', tags: ['en:pizzas'], names: /pizza/ },
      { key: 'soups', label: 'Suppen & Eintöpfe', icon: '🍲', tags: ['en:soups'], names: /suppe|eintopf/ },
      { key: 'frozen', label: 'Tiefkühlgerichte', icon: '❄️', tags: ['en:frozen-foods'], names: /tiefkühl|tiefkuehl/ },
      { key: 'ready_meals', label: 'Fertigmahlzeiten', icon: '🍱', tags: ['en:meals', 'en:prepared-meals', 'en:ready-made-meals'], names: /fertiggericht|lasagne|auflauf/ },
    ],
  },
  {
    key: 'pantry', label: 'Vorrat, Saucen & Öle', icon: '🫙', description: 'Konserven, Saucen, Öle, Gewürze und Grundnahrungsmittel',
    tags: ['en:oils', 'en:vegetable-oils', 'en:sauces', 'en:condiments', 'en:vinegars', 'en:canned-foods', 'en:legumes', 'en:nuts', 'en:seeds', 'en:spices', 'en:seasonings', 'en:sweeteners', 'en:baking-ingredients', 'en:syrups', 'en:tomato-sauces', 'en:canned-vegetables', 'en:canned-plant-based-foods', 'en:nuts-and-their-products', 'en:dried-products'],
    weakTags: [], names: /oel|öl|olive oil|olivenol|sesame oil|rapsol|sonnenblumenol|essig|vinegar|sauce|soße|sosse|ketchup|senf|mustard|mayonnaise|gewürz|gewuerz|spice|salz|salt|pfeffer|pepper|\bzucker\b|sugar|honig|honey|konserve|beans|bohne|chick pea|lentil|linse|erbse|pea|mandel|almond|nuss|peanut|cashew|pistachio|nuesse|samen|brühe|bruehe|bouillon|baking powder|backpulver|pesto|salsa|relish|olive/,
    defaultSub: 'stock', subs: [
      { key: 'oils', label: 'Öle', icon: '🫗', tags: ['en:oils', 'en:vegetable-oils'], names: /oel|öl|olivenol|rapsol|sonnenblumenol/ },
      { key: 'sauces', label: 'Saucen & Würzmittel', icon: '🥫', tags: ['en:sauces', 'en:condiments', 'en:vinegars'], names: /sauce|soße|sosse|ketchup|senf|mayonnaise|essig/ },
      { key: 'canned', label: 'Konserven', icon: '🥫', tags: ['en:canned-foods'], names: /konserve|dose/ },
      { key: 'legumes', label: 'Hülsenfrüchte', icon: '🫘', tags: ['en:legumes'], names: /linse|bohne|erbse|kichererbse/ },
      { key: 'nuts', label: 'Nüsse & Samen', icon: '🥜', tags: ['en:nuts', 'en:seeds'], names: /mandel|nuss|nuesse|samen/ },
      { key: 'spices', label: 'Gewürze', icon: '🧂', tags: ['en:spices', 'en:seasonings'], names: /gewürz|gewuerz|salz|pfeffer/ },
      { key: 'baking', label: 'Zucker & Backzutaten', icon: '🧁', tags: ['en:sweeteners', 'en:baking-ingredients', 'en:syrups'], names: /\bzucker\b|honig|sirup|backzutat/ },
      { key: 'stock', label: 'Weitere Vorräte', icon: '🫙', tags: [], names: /brühe|bruehe/ },
    ],
  },
  {
    key: 'sweets', label: 'Süßes & Snacks', icon: '🍫', description: 'Schokolade, Kekse, Chips und Süßwaren',
    tags: ['en:sweet-snacks', 'en:confectioneries', 'en:chocolates', 'en:candies', 'en:biscuits', 'en:cookies', 'en:crisps', 'en:desserts', 'en:ice-creams', 'en:biscuits-and-crackers', 'en:biscuits-and-cakes', 'en:ice-creams-and-sorbets', 'en:chocolate-candies', 'en:bonbons', 'en:milk-chocolates', 'en:dark-chocolates', 'en:cocoa-and-its-products', 'en:cakes', 'en:sweet-spreads', 'en:jams'],
    weakTags: ['en:snacks'], names: /schokolade|chocolate|choco|schoko|keks|kekse|cookie|cookies|chips|cracker|pretzel|popcorn|bonbon|gummy|gummibär|gummibaer|kaugummi|praline|eis|ice cream|dessert|pudding|jello|brownie|cake|aufstrich|spread|marmelade|jam|konfiture|caramel/,
    defaultSub: 'snacks', subs: [
      { key: 'chocolate', label: 'Schokolade', icon: '🍫', tags: ['en:chocolates'], names: /schokolade|chocolate|choco|schoko|praline|nutella|cacao|kakao/ },
      { key: 'biscuits', label: 'Kekse', icon: '🍪', tags: ['en:biscuits', 'en:cookies'], names: /keks|kekse|cookie|cookies/ },
      { key: 'candy', label: 'Süßwaren', icon: '🍬', tags: ['en:candies', 'en:confectioneries'], names: /bonbon|gummibär|gummibaer|kaugummi/ },
      { key: 'chips', label: 'Chips & salzige Snacks', icon: '🥨', tags: ['en:crisps'], names: /chips|cracker|pretzel|popcorn/ },
      { key: 'icecream', label: 'Eis & Desserts', icon: '🍨', tags: ['en:ice-creams', 'en:desserts'], names: /\beis\b|ice cream|dessert|pudding|jello|brownie|cake/ },
      { key: 'spread', label: 'Brotaufstrich', icon: '🍯', tags: ['en:chocolate-spreads', 'en:fruit-preserves'], names: /aufstrich|spread|marmelade|jam|konfitüre|konfiture/ },
      { key: 'snacks', label: 'Weitere Snacks', icon: '🍿', tags: ['en:snacks', 'en:sweet-snacks'], names: /snack/ },
    ],
  },
];
export const PRODUCT_CATEGORY_GROUPS = Object.fromEntries(PRODUCT_CATEGORY_TREE.map(g => [g.key, g]));
export const OTHER_GROUP = {
  key: OTHER_GROUP_KEY, label: 'Sonstiges', icon: '📁', description: 'Noch nicht eindeutig zugeordnete Produkte',
  defaultSub: OTHER_SUB_KEY, subs: [{ key: OTHER_SUB_KEY, label: 'Sonstige Produkte', icon: '📁' }],
};

const normalize = (v) => String(v ?? '').toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();
const tagList = (categories) => new Set(normalize(categories).split(',').map(s => s.trim()).filter(Boolean));
const DEPARTMENT_TO_GROUP = { 'Getränke': 'beverages', 'Gemüse/Obst': 'produce', 'Milchprodukte': 'dairy', 'Fleisch/Fisch/Eier': 'meat_fish', 'Trockenware': 'grains', 'Konserven': 'pantry', 'Tiefkühl': 'ready', 'Öle/Gewürze': 'pantry' };

// Treffer zählt nur am Wortanfang: „wein" darf nicht in „schwein" anschlagen,
// „tea" nicht in „steak", „cola" nicht in „chocolate". Komposita wie „Weintraube"
// treffen weiterhin, weil das Bestimmungswort vorne steht.
const WORTZEICHEN = /[a-z0-9]/;
// 70 = Treffer am Wortanfang („Weintraube" → wein), 50 = Grundwort in einem
// längeren Kompositum („Vollkornbrot" → brot), 0 = kein Treffer.
// Ein Grundwort zählt erst ab vier Zeichen davor, sonst wäre „schwein" wieder „wein"
// und „steak" wieder „tea".
function nameScore(re, text) {
  if (!re || !text) return { score: 0, len: 0 };
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m, bestes = { score: 0, len: 0 };
  while ((m = g.exec(text)) !== null) {
    if (m[0].length === 0) { g.lastIndex++; continue; }
    if (m.index === 0 || !WORTZEICHEN.test(text[m.index - 1])) return { score: 70, len: m[0].length };
    const davor = text.slice(0, m.index).split(/[^a-z0-9]+/).pop();
    if (davor.length >= 4 && m[0].length > bestes.len) bestes = { score: 50, len: m[0].length };
  }
  return bestes;
}
const nameTrifft = (re, text) => nameScore(re, text).score > 0;

// Reihenfolge: OFF-Tag (100) → Name (70) → schwacher Tag (45) → Zutat (25).
// Ein klarer Name schlägt damit einen zu allgemeinen Tag wie en:plant-based-foods.
function bestRule(group, tags, name, department) {
  let hits = 0;
  for (const tag of group.tags ?? []) if (tags.has(tag)) hits++;
  if (hits) return { score: 100, source: 'off', hits };
  const nameWert = nameScore(group.names, name);
  if (nameWert.score) return { score: nameWert.score, source: 'name', hits: 1, len: nameWert.len };
  for (const tag of group.weakTags ?? []) if (tags.has(tag)) return { score: 45, source: 'off-schwach', hits: 1 };
  if (department && DEPARTMENT_TO_GROUP[department] === group.key) return { score: 25, source: 'zutat', hits: 1 };
  return { score: -1, source: null, hits: 0 };
}

function bestSub(group, tags, name) {
  for (const sub of group.subs ?? []) {
    if ((sub.tags ?? []).some(tag => tags.has(tag))) return { sub, source: 'off' };
  }
  for (const sub of group.subs ?? []) {
    if (nameTrifft(sub.names, name)) return { sub, source: 'name' };
  }
  return { sub: (group.subs ?? []).find(s => s.key === group.defaultSub) ?? group.subs?.[0], source: 'standard' };
}

// Reine Klassifizierung; keine Datenbankzugriffe. Gleiche Prioritäten gelten für Import und Neuberechnung.
export function classifyProduct(product) {
  const name = normalize(product?.name);
  const tags = tagList(product?.categories);
  const department = product?.ingredient_department ?? product?.department ?? null;
  let winner = null;
  for (const group of PRODUCT_CATEGORY_TREE) {
    const rule = bestRule(group, tags, name, department);
    const besser = !winner || rule.score > winner.rule.score
      || (rule.score === winner.rule.score && (rule.hits ?? 0) > (winner.rule.hits ?? 0))
      || (rule.score === winner.rule.score && (rule.hits ?? 0) === (winner.rule.hits ?? 0)
          && (rule.len ?? 0) > (winner.rule.len ?? 0));
    if (besser) winner = { group, rule };
  }
  let group = winner?.group, source = winner?.rule.source;
  if (!winner || winner.rule.score < 0) { group = OTHER_GROUP; source = 'fallback'; }
  const sub = bestSub(group, tags, name);
  if (source === 'fallback') source = 'fallback';
  else if (source === 'off' || source === 'off-schwach') source = 'off';
  else if (sub.source === 'name' && source === 'standard') source = 'name';
  const categorySubgroup = sub.sub?.key ?? OTHER_SUB_KEY;
  return {
    category_group: group.key,
    category_subgroup: categorySubgroup,
    category_source: source,
    category_confidence: group === OTHER_GROUP ? 0 : Math.min(1, Math.max(0, (winner?.rule.score ?? 0) / 100)),
  };
}

export function createProductCategorySaver(db) {
  const tabelle = productCategoryWriteTable(db);
  const up = db.prepare(`INSERT INTO ${tabelle}(barcode, group_key, sub_key, source, confidence)
    VALUES (?,?,?,?,?) ON CONFLICT(barcode) DO UPDATE SET group_key=excluded.group_key,
    sub_key=excluded.sub_key, source=excluded.source, confidence=excluded.confidence`);
  return (product) => {
    if (!product?.barcode) return null;
    const c = classifyProduct(product);
    up.run(String(product.barcode), c.category_group, c.category_subgroup, c.category_source, c.category_confidence);
    return c;
  };
}

export function saveProductCategory(db, product) {
  return createProductCategorySaver(db)(product);
}

// Einmalige Migration bzw. manuelle Neuberechnung nach einer Änderung der Regeln.
export function rebuildProductCategories(db) {
  db.exec(`DELETE FROM ${productCategoryWriteTable(db)}`);
  const save = createProductCategorySaver(db);
  const rows = db.prepare(`SELECT p.barcode, p.name, p.categories, p.ingredient_key, i.department AS ingredient_department
    FROM products p LEFT JOIN ingredients i ON i.key = p.ingredient_key ORDER BY p.id`).iterate();
  let n = 0;
  for (const row of rows) { save(row); n++; }
  return n;
}

export function categoryMeta(groupKey, subKey) {
  const group = PRODUCT_CATEGORY_GROUPS[groupKey] ?? OTHER_GROUP;
  const sub = (group.subs ?? []).find(s => s.key === subKey) ?? (group.subs ?? [])[0] ?? OTHER_GROUP.subs[0];
  return { key: group.key, label: group.label, icon: group.icon, subKey: sub.key, subLabel: sub.label, subIcon: sub.icon };
}

// Die Zählung über ~230 000 Zeilen kostete bei jedem Aufruf rund 20 ms; sie ändert sich nur beim Katalogimport.
const COUNT_TTL_MS = 60000;
let countStand = 0;
let countWert = null;
// Nach einem neuen Produkt die Zählung sofort neu ermitteln.
export function forgetProductCounts() { countWert = null; countStand = 0; }

function gruppenZahlen(db) {
  if (countWert && Date.now() - countStand < COUNT_TTL_MS) return countWert;
  countWert = new Map(db.prepare(`SELECT group_key, COUNT(*) count FROM product_categories GROUP BY group_key`).all()
    .map(r => [r.group_key, Number(r.count)]));
  countStand = Date.now();
  return countWert;
}

export function productCategoryOverview(db, groupKey = null) {
  if (groupKey != null && groupKey !== '' && groupKey !== OTHER_GROUP_KEY && !PRODUCT_CATEGORY_GROUPS[groupKey]) {
    throw new Error('unbekannte Produktkategorie');
  }
  const counts = gruppenZahlen(db);
  const groups = [...PRODUCT_CATEGORY_TREE, OTHER_GROUP].map(g => ({ key: g.key, label: g.label, icon: g.icon, description: g.description ?? '', count: counts.get(g.key) ?? 0 }));
  const total = groups.reduce((s, g) => s + g.count, 0);
  if (!groupKey) return { total, groups };
  const group = groups.find(g => g.key === groupKey);
  const subCounts = new Map(db.prepare(`SELECT sub_key, COUNT(*) count FROM product_categories
    WHERE group_key=? GROUP BY sub_key`).all(groupKey).map(r => [r.sub_key, Number(r.count)]));
  const def = PRODUCT_CATEGORY_GROUPS[groupKey] ?? OTHER_GROUP;
  const subgroups = (def.subs ?? []).map(s => ({ key: s.key, label: s.label, icon: s.icon, count: subCounts.get(s.key) ?? 0 }));
  return { total, group, subgroups };
}
