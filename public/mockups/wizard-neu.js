// Vorschau des neuen Einrichtungsassistenten — klickbar, ohne Server.
// Aufbau: Fenster wie gehabt (Bottom-Sheet, Fortschritt, Weiter unten), Anfangsangaben neu.

const ZIELE = [
  ['abnehmen', 'Abnehmen', 'Fett verlieren mit einem Defizit, das sich halten lässt'],
  ['muskelaufbau', 'Fett verlieren und Muskeln aufbauen', 'Erhaltungskalorien, dafür mehr Eiweiß'],
  ['halten', 'Gewicht halten', 'Bleiben, wo du bist'],
  ['zunehmen', 'Zunehmen und Muskeln aufbauen', 'Leichter Überschuss'],
  ['achten', 'Auf die Ernährung achten', 'Nur den Überblick behalten, ohne Ab- oder Zunehmen'],
];
// Zwei Dinge getrennt: was der Beruf an Bewegung bringt und wie viel man sonst läuft.
const BERUF = [
  ['sitzend', 'Sitzend', 'Büro, Fahren, Bildschirmarbeit'],
  ['gehend', 'Viel auf den Beinen', 'Verkauf, Service, Unterricht'],
  ['koerperlich', 'Körperlich', 'Handwerk, Pflege, Lager'],
  ['schwer', 'Schwer', 'Bau, Landwirtschaft, Umzug'],
];
const BERUF_FAKTOR = { sitzend: 1.3, gehend: 1.5, koerperlich: 1.7, schwer: 1.9 };
const SCHRITTE = [
  ['unter3000', 'unter 3.000', 'kaum Wege zu Fuß'],
  ['bis7500', '3.000–7.500', 'normaler Alltag'],
  ['bis10000', '7.500–10.000', 'viel zu Fuß'],
  ['bis12500', '10.000–12.500', 'sehr viel zu Fuß'],
  ['ueber12500', 'über 12.500', 'plus Training'],
];
const SCHRITT_BONUS = { unter3000: 0, bis7500: 0.05, bis10000: 0.1, bis12500: 0.15, ueber12500: 0.2 };
const aktivFaktor = () => Math.round(Math.min(2.2, Math.max(1.3, (BERUF_FAKTOR[werte.beruf] ?? 1.3) + (SCHRITT_BONUS[werte.schritte] ?? 0.1))) * 100) / 100;
const aktivText = () => `${(BERUF.find(([k]) => k === werte.beruf) ?? [])[1] ?? '—'} · ${(SCHRITTE.find(([k]) => k === werte.schritte) ?? [])[1] ?? '—'} Schritte`;
const FAKTOR = new Proxy({}, { get: () => aktivFaktor() });
const DEFIZIT = { achten: 0, halten: 0, abnehmen: 500, muskelaufbau: 0, zunehmen: -300 };
const ALLERGENE = [
  ['gluten', 'Gluten'], ['krebstiere', 'Krebstiere'], ['eier', 'Eier'], ['fisch', 'Fisch'],
  ['erdnuesse', 'Erdnüsse'], ['soja', 'Soja'], ['milch', 'Milch'], ['schalenfruechte', 'Schalenfrüchte'],
  ['sellerie', 'Sellerie'], ['senf', 'Senf'], ['sesam', 'Sesam'], ['sulfite', 'Sulfite'],
  ['lupinen', 'Lupinen'], ['weichtiere', 'Weichtiere'],
];
const BEDINGUNGEN = [
  ['oft_unterwegs', 'Ich esse oft unterwegs'], ['wechselnde_essenszeiten', 'Meine Essenszeiten wechseln'],
  ['vorkochen', 'Ich koche gern vor'], ['wenig_kochzeit', 'Ich habe wenig Zeit zum Kochen'],
  ['kleines_budget', 'Ich achte auf mein Einkaufsbudget'], ['mehrere_personen', 'Ich koche für mehrere Personen'],
  ['diabetes', 'Diabetes'], ['bluthochdruck', 'Bluthochdruck'],
];
// Genau die Widgets, die die App heute hat (public/widgets/index.js).
const WIDGETS = [
  ['notiz', 'Notiz', '📝'],
  ['blutzucker', 'Blutzucker', '🩸'],
  ['gewicht', 'Gewicht', '⚖'],
  ['budget', 'Tagesbudget', '◎'],
  ['aktivitaet', 'Aktivität', '🏃'],
  ['fasten', 'Intervallfasten', '⏱'],
  ['supplements', 'Tabletten', '💊'],
  ['glp1', 'Spritze', '💉'],
];

const JAHR = new Date().getFullYear();
const werte = {
  name: 'Max',
  goal: 'achten',
  sex: 'm',
  jahr: JAHR - 30,
  groesse: 185,
  gewicht: 89.5,
  beruf: 'sitzend',
  schritte: 'bis10000',
  pace: 'ausgewogen',
  conditions: [],
  allergies: [],
  dislikes: '',
  // Vorschlag aus den Antworten; Blutzucker bleibt wählbar, wird aber nicht vorgeschlagen.
  widgets: ['notiz', 'gewicht', 'aktivitaet', 'budget'],
};
const alter = () => JAHR - werte.jahr;
const fmt = new Intl.NumberFormat('de-DE');
// Offene Rechnung: Grundumsatz nach Mifflin-St-Jeor, mal Aktivitätsfaktor, minus Defizit.
function rechnung() {
  const sexOffset = { m: 5, w: -161, d: -78 }[werte.sex] ?? 5;
  const grund = 10 * werte.gewicht + 6.25 * werte.groesse - 5 * alter() + sexOffset;
  const faktor = aktivFaktor();
  const gesamt = grund * faktor;
  const defizit = werte.goal === 'abnehmen' ? (werte.pace === 'zuegig' ? 750 : 500) : Math.abs(Math.min(0, DEFIZIT[werte.goal] ?? 0));
  const roh = werte.goal === 'zunehmen' ? gesamt + 300 : gesamt - defizit;
  const ziel = Math.ceil(Math.max(1500, grund, roh) / 10) * 10;
  return { grund: Math.round(grund), faktor, gesamt: Math.round(gesamt), defizit, ziel };
}
const kcal = () => rechnung().ziel;

const el = (tag, attrs = {}, ...kinder) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const kind of kinder.flat()) if (kind != null) n.append(kind.nodeType ? kind : document.createTextNode(String(kind)));
  return n;
};
const feld = (titel, hinweis, ...inhalt) => ({ titel, hinweis, inhalt });
// Jede Auswahl schreibt sofort in `werte` — deshalb bleibt sie beim Zurückgehen erhalten.
const zeile = (name, wert, titel, unter, typ = 'radio') => el('label', { class: 'kb-wizard-choice' },
  el('input', { type: typ, name, value: wert,
    checked: (typ === 'radio' ? werte[name] === wert : (werte[name] ?? []).includes(wert)) ? '' : null,
    onchange: (e) => {
      if (typ === 'radio') werte[name] = wert;
      else werte[name] = e.target.checked
        ? [...new Set([...(werte[name] ?? []), wert])]
        : (werte[name] ?? []).filter((x) => x !== wert);
      // Diabetes schlägt das Blutzucker-Widget vor; abschaltbar bleibt es immer.
      if (name === 'conditions' && wert === 'diabetes') {
        werte.widgets = e.target.checked
          ? [...new Set([...werte.widgets, 'blutzucker'])]
          : werte.widgets.filter((x) => x !== 'blutzucker');
      }
    } }),
  el('span', { class: 'kb-zeile' }, el('span', { class: 'kb-wizard-choice-label' }, titel), unter ? el('small', {}, unter) : null));

// Rad-Picker mit echtem Eingabefeld in der Mitte: tippen, Mausrad, Wischen oder Pfeiltasten.
function rad(min, max, schritt, wert, einheit, stellen, setzen) {
  let aktuell = Math.min(max, Math.max(min, wert));
  const text = (v) => (stellen ? v.toFixed(stellen).replace('.', ',') : String(Math.round(v)));
  const oben = el('div', { class: 'kb-rad-neben' });
  const unten = el('div', { class: 'kb-rad-neben' });
  const feld = el('input', { class: 'kb-rad-feld', type: 'text', inputmode: 'decimal',
    'aria-label': `${einheit} eingeben`, autocomplete: 'off' });
  const stapel = el('div', { class: 'kb-rad-stapel' }, oben, feld, unten);
  const rollen = (richtung) => {
    stapel.classList.remove('rollt-hoch', 'rollt-runter', 'rollt-neu');
    void stapel.offsetWidth;
    stapel.classList.add(richtung > 0 ? 'rollt-hoch' : richtung < 0 ? 'rollt-runter' : 'rollt-neu');
  };
  const zeigen = (tippen = false) => {
    if (!tippen) feld.value = text(aktuell);
    oben.textContent = text(Math.max(min, aktuell - schritt));
    unten.textContent = text(Math.min(max, aktuell + schritt));
    setzen(aktuell);
  };
  const ausText = () => {
    const roh = Number(String(feld.value).replace(',', '.'));
    if (Number.isFinite(roh)) aktuell = Math.min(max, Math.max(min, roh));
    zeigen();
    rollen(0);
  };
  const schieben = (d) => {
    aktuell = Math.min(max, Math.max(min, Number((aktuell + d * schritt).toFixed(3))));
    zeigen();
    rollen(d);
  };
  feld.addEventListener('change', ausText);
  feld.addEventListener('blur', ausText);
  feld.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); ausText(); feld.blur(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); schieben(1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); schieben(-1); }
  });
  const box = el('div', { class: 'kb-wheel' });
  // Mausrad zählt nur direkt über dem Feld, sonst scrollt die Seite normal.
  feld.addEventListener('wheel', (e) => { e.preventDefault(); schieben(e.deltaY > 0 ? 1 : -1); }, { passive: false });
  let startY = null;
  box.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (startY == null) return;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dy) > 18) schieben(dy < 0 ? 1 : -1);
    startY = null;
  }, { passive: true });
  zeigen();
  return el('div', { class: 'kb-wheel-halter' },
    el('span', { class: 'kb-wheel-kopf' }, einheit),
    stapel);
}

function schritte() {
  const liste = [
    { ...feld('Wie soll Kostbar dich nennen?', 'Freiwillig. Der Name steht später oben auf dem Startbildschirm.',
      el('input', { type: 'text', class: 'kb-name', maxlength: 60, value: werte.name, placeholder: 'Vorname',
        oninput: (e) => { werte.name = e.target.value; } })),
      optional: true },
    { ...feld('Was ist dein Ziel?', 'Danach richtet sich dein Tagesziel.', ...ZIELE.map(([k, t, u]) => zeile('goal', k, t, u))) },
    { ...feld('Wähle dein Geschlecht', 'Männer und Frauen verbrauchen unterschiedlich viele Kalorien.',
      el('div', { class: 'kb-tiles' },
        zeile('sex', 'w', 'Weiblich'),
        zeile('sex', 'm', 'Männlich'),
        el('label', { class: 'kb-wizard-choice kb-breit' },
          el('input', { type: 'radio', name: 'sex', value: 'd', checked: werte.sex === 'd' ? '' : null }),
          el('span', { class: 'kb-wizard-choice-label' }, 'Divers')))) },
    { ...feld('Deine Grunddaten', 'Geburtsjahr, Größe und Gewicht — mit den Rädern einstellen.',
      el('div', { class: 'kb-wheels' },
        rad(JAHR - 100, JAHR - 18, 1, werte.jahr, 'Jahr', 0, (v) => { werte.jahr = v; }),
        rad(140, 220, 1, werte.groesse, 'cm', 0, (v) => { werte.groesse = v; }),
        rad(40, 200, 0.1, werte.gewicht, 'kg', 1, (v) => { werte.gewicht = v; }))) },
    { ...feld('Wie aktiv bist du beruflich?', 'Der Beruf macht oft den größten Unterschied — den ganzen Tag stehen ist etwas anderes als sitzen.',
      ...BERUF.map(([k, t, u]) => zeile('beruf', k, t, u))) },
    { ...feld('Wie viele Schritte läufst du am Tag?', 'Neben dem Beruf: Wege, Spaziergänge, Training.',
      ...SCHRITTE.map(([k, t, u]) => zeile('schritte', k, t, u))) },
    { ...feld('Welches Tempo passt zu dir?', 'Das Tempo ändert nur, wie schnell du abnimmst.',
      ...['ausgewogen', 'zuegig'].map((k) => zeile('pace', k, k === 'ausgewogen' ? 'Ausgewogen' : 'Zügig',
        k === 'ausgewogen' ? 'etwa 500 kcal Defizit' : 'etwa 750 kcal Defizit'))),
      nur: () => werte.goal === 'abnehmen' },
    { ...feld('Dein Kalorienziel', 'Vorschlag aus deinen Angaben — du kannst es später jederzeit ändern.',
      el('p', { class: 'kb-wizard-daily' }, el('strong', {}, fmt.format(kcal())), ' kcal pro Tag'),
      el('dl', { class: 'kb-rechnung' },
        el('div', {}, el('dt', {}, 'Grundumsatz'), el('dd', {}, `${fmt.format(rechnung().grund)} kcal`)),
        el('div', {}, el('dt', {}, '× Aktivität'), el('dd', {}, `${String(rechnung().faktor).replace('.', ',')} (${aktivText()})`)),
        el('div', {}, el('dt', {}, 'Gesamtumsatz'), el('dd', {}, `${fmt.format(rechnung().gesamt)} kcal`)),
        el('div', {}, el('dt', {}, 'Ziel'), el('dd', {}, `${rechnung().defizit > 0 ? '−' : rechnung().defizit < 0 ? '+' : '±'} ${fmt.format(Math.abs(rechnung().defizit))} kcal`))),
      el('p', { class: 'kb-quelle' }, 'Grundumsatz nach Mifflin-St-Jeor, Aktivitätsfaktor nach den üblichen PAL-Werten. ',
        el('a', { href: 'https://de.wikipedia.org/wiki/Grundumsatz', target: '_blank', rel: 'noopener' }, 'Formel und Quelle'),
        ' · ',
        el('a', { href: 'https://www.dge.de/wissenschaft/referenzwerte/energie/', target: '_blank', rel: 'noopener' }, 'DGE-Referenzwerte'))) },
    { ...feld('Was trifft auf dich zu?', 'Mehrere Antworten möglich, alles freiwillig.',
      ...BEDINGUNGEN.map(([k, t]) => zeile('conditions', k, t, null, 'checkbox'))) },
    { ...feld('Welche Allergien hast du?', 'Diese Lebensmittel schlägt die App nie vor.',
      ...ALLERGENE.map(([k, t]) => zeile('allergies', k, t, null, 'checkbox'))), optional: true },
    { ...feld('Was magst du nicht?', 'Kommagetrennt, alles freiwillig.',
      el('textarea', { rows: '4', maxlength: '1000', placeholder: 'z. B. keine Gurke, kein Rosenkohl',
        oninput: (e) => { werte.dislikes = e.target.value; } }, werte.dislikes)), optional: true },
    { ...feld('Was soll auf dem Startbildschirm stehen?', 'Diese Kacheln erscheinen auf „Heute". Später im Profil umschaltbar.',
      el('div', { class: 'kb-widgets' }, ...WIDGETS.map(([id, titel, symbol]) => el('label', { class: 'kb-widget' },
        el('input', { type: 'checkbox', checked: werte.widgets.includes(id) ? '' : null,
          onchange: (e) => { werte.widgets = e.target.checked ? [...werte.widgets, id] : werte.widgets.filter((x) => x !== id); } }),
        el('span', { class: 'kb-widget-symbol', 'aria-hidden': 'true' }, symbol),
        el('span', {}, titel))))) },
  ];
  return liste.filter((s) => !s.nur || s.nur());
}

const dialog = el('dialog', { class: 'kb-wizard', 'aria-labelledby': 'kb-neu-titel' });
let step = Math.max(0, Number(new URLSearchParams(location.search).get('step')) || 0);
let liste = schritte();

function bauen() {
  liste = schritte();
  step = Math.min(step, liste.length - 1);
  const s = liste[step];
  dialog.replaceChildren(el('form', { method: 'dialog' },
    el('div', { class: 'kb-wizard-top' },
      el('button', { type: 'button', class: 'kb-wizard-back', 'aria-label': 'Zurück', onclick: zurueck, hidden: step === 0 ? '' : null }),
      el('div', { class: 'kb-wizard-progress' },
        el('p', {}, `Dein Weg · Teil ${step + 1} von ${liste.length}`),
        el('div', { class: 'kb-wizard-track' }, ...liste.map((_, i) => el('span', { class: i <= step ? 'is-filled' : '' })))),
      el('button', { type: 'button', class: 'kb-wizard-close', 'aria-label': 'Schließen', onclick: () => dialog.close() }, '×')),
    el('div', { class: 'kb-wizard-body' },
      el('h2', { id: 'kb-neu-titel', tabindex: '-1' }, s.titel),
      s.hinweis ? el('p', { class: 'kb-wizard-note' }, s.hinweis) : null,
      el('fieldset', {}, ...s.inhalt)),
    el('div', { class: 'kb-wizard-actions' },
      s.optional ? el('button', { type: 'button', 'data-skip': '', onclick: weiter }, 'Lieber nicht') : null,
      el('button', { type: 'button', 'data-next': '', onclick: weiter }, step === liste.length - 1 ? 'Fertig' : 'Weiter'))));
  dialog.querySelector('.kb-wizard-body').scrollTop = 0;
}
function weiter() {
  if (step < liste.length - 1) { step += 1; bauen(); return; }
  abschluss();
}
function zurueck() {
  if (step > 0) { step -= 1; bauen(); }
}
function abschluss() {
  const zielText = (ZIELE.find(([k]) => k === werte.goal) ?? [])[1] ?? werte.goal;
  const aktText = aktivText();
  dialog.replaceChildren(el('form', { method: 'dialog' },
    el('div', { class: 'kb-wizard-top' },
      el('span', {}),
      el('div', { class: 'kb-wizard-progress' }, el('p', {}, 'Fertig')),
      el('button', { type: 'button', class: 'kb-wizard-close', onclick: () => dialog.close() }, '×')),
    el('div', { class: 'kb-wizard-body' },
      el('h2', {}, 'Dein Plan steht'),
      el('p', { class: 'kb-wizard-note' }, `${werte.name || 'Du'} · ${alter()} Jahre · ${werte.groesse} cm · ${String(werte.gewicht).replace('.', ',')} kg`),
      el('p', { class: 'kb-wizard-daily' }, el('strong', {}, fmt.format(kcal())), ' kcal pro Tag'),
      el('p', { class: 'kb-wizard-note' }, `${zielText} · ${aktText}`),
      el('p', { class: 'kb-wizard-note' }, `Auf „Heute": ${werte.widgets.map((id) => WIDGETS.find(([w]) => w === id)?.[1] ?? id).join(', ') || 'keine Widgets'}`)),
    el('div', { class: 'kb-wizard-actions' },
      el('button', { type: 'button', 'data-skip': '', onclick: () => { step = 0; bauen(); } }, 'Nochmal'),
      el('button', { type: 'button', 'data-next': '', onclick: () => dialog.close() }, 'Schließen'))));
}

document.body.append(dialog);
dialog.showModal();
bauen();
document.querySelector('[data-start]')?.addEventListener('click', () => { step = 0; dialog.showModal(); bauen(); });
window.wizardNeu = { werte, kcal };
