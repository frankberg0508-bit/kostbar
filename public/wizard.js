// Einrichtungsassistent: ein Schritt pro Seite, unten Weiter. Anfangsangaben als Rad-Picker,
// am Ende die Widgets für den Start. Gespeichert wird übers Profil (PUT /api/profile).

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
const WIDGET_FALLBACK = [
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

// Aus dem gespeicherten Profil in die Felder des Assistenten.
const STUFE_FAKTOR = { sehr_wenig: 1.2, wenig: 1.3, mittel: 1.5, viel: 1.7, sehr_viel: 1.9 };

// Gleiche Rechnung wie in src/targets.js — wird auch von den Tests genutzt.
export function estimateKcal({ height_cm, weight_kg, age, sex, activity, activity_factor }, deficit = 0, targetKcal) {
  const sexOffset = { m: 5, w: -161, d: -78 }[sex];
  const fein = Number(activity_factor);
  const faktor = Number.isFinite(fein) && fein > 0 ? fein : STUFE_FAKTOR[activity] ?? 1.5;
  const grund = 10 * weight_kg + 6.25 * height_cm - 5 * age + sexOffset;
  const minimum = Math.max(1500, grund);
  if (targetKcal !== undefined && targetKcal !== null) return targetKcal >= minimum ? targetKcal : null;
  return Math.ceil(Math.max(minimum, grund * faktor - deficit) / 10 - 1e-9) * 10;
}

export function startWizard(onSaved, { profile: existing = null, widgets = null, weight = null, hasWeightEntries = false, goals = {} } = {}) {
  // Erste Einrichtung: ohne Profil gibt es kein Zurueck in die App, also auch kein Schliessen.
  const ersteEinrichtung = existing == null;
  const jahrVonAlter = (alter) => (Number.isFinite(Number(alter)) ? JAHR - Number(alter) : JAHR - 30);
  const naechsteStufe = (faktor) => {
    let best = 'mittel';
    let abstand = Infinity;
    for (const [key, wert] of Object.entries(STUFE_FAKTOR)) {
      if (Math.abs(wert - faktor) < abstand) { abstand = Math.abs(wert - faktor); best = key; }
    }
    return best;
  };
  // Passende Kombination aus Beruf und Schritten zu einem Faktor suchen.
  const ausFaktor = (faktor) => {
    let best = { beruf: 'sitzend', schritte: 'bis10000', abstand: Infinity };
    for (const [beruf, berufFaktor] of Object.entries(BERUF_FAKTOR)) {
      for (const [schritte, bonus] of Object.entries(SCHRITT_BONUS)) {
        const summe = Math.round((berufFaktor + bonus) * 100) / 100;
        const abstand = Math.abs(summe - faktor);
        if (abstand < best.abstand) best = { beruf, schritte, abstand };
      }
    }
    return best;
  };
  const startFaktor = Number(existing?.activity_factor) > 0
    ? Number(existing.activity_factor)
    : STUFE_FAKTOR[existing?.activity] ?? 1.5;
  const startKombi = ausFaktor(startFaktor);

  const werte = {
    name: existing?.name ?? '',
    goal: existing?.goal === 'langsam' ? 'abnehmen' : existing?.goal ?? '',
    sex: existing?.sex ?? '',
    jahr: jahrVonAlter(existing?.age),
    groesse: Number(existing?.height_cm) || 175,
    gewicht: Number(weight) || Number(existing?.weight_kg) || 75,
    beruf: startKombi.beruf,
    schritte: startKombi.schritte,
    pace: goals?.target_kcal === 1800 ? 'persoenlich' : existing?.goal === 'abnehmen' ? 'zuegig' : 'ausgewogen',
    conditions: [...new Set([...(existing?.conditions ?? []),
      ...(existing?.diabetes_enabled && existing?.diabetes && existing.diabetes !== 'kein' ? ['diabetes'] : [])])],
    allergies: [...(existing?.allergies ?? [])],
    dislikes: (existing?.dislikes ?? []).join('\n'),
    widgets: [...(widgets?.layout?.an ?? ['notiz', 'gewicht', 'aktivitaet', 'budget'])],
  };
  const WIDGETS = widgets?.liste?.length ? widgets.liste : WIDGET_FALLBACK;
  // Ein vorhandener Gewichtseintrag ist der Startpunkt und wird hier nie neu angelegt.
  const gewichtGesperrt = hasWeightEntries || Number(weight) > 0;
  const alter = () => JAHR - werte.jahr;
  const fmt = new Intl.NumberFormat('de-DE');
  const zahl = (v, stellen) => (stellen ? Number(v).toFixed(stellen).replace('.', ',') : String(Math.round(v)));

  const aktivFaktor = () => Math.round(Math.min(2.2, Math.max(1.2,
    (BERUF_FAKTOR[werte.beruf] ?? 1.3) + (SCHRITT_BONUS[werte.schritte] ?? 0.1))) * 100) / 100;
  const aktivText = () => `${(BERUF.find(([k]) => k === werte.beruf) ?? [])[1] ?? '—'} · ${(SCHRITTE.find(([k]) => k === werte.schritte) ?? [])[1] ?? '—'} Schritte`;

  function rechnung() {
    const sexOffset = { m: 5, w: -161, d: -78 }[werte.sex] ?? 5;
    const grund = 10 * werte.gewicht + 6.25 * werte.groesse - 5 * alter() + sexOffset;
    const faktor = aktivFaktor();
    const gesamt = grund * faktor;
    const defizit = werte.goal === 'abnehmen' ? (werte.pace === 'zuegig' ? 750 : 500) : 0;
    const roh = werte.goal === 'zunehmen' ? gesamt + 300 : gesamt - defizit;
    const minimum = Math.max(1500, grund);
    const persoenlich = werte.pace === 'persoenlich' && werte.goal === 'abnehmen' && 1800 >= minimum;
    const ziel = persoenlich ? 1800 : Math.ceil(Math.max(1500, grund, roh) / 10) * 10;
    return { grund: Math.round(grund), faktor, gesamt: Math.round(gesamt), defizit, ziel };
  }
  const kcal = () => rechnung().ziel;

  const el2 = (tag, attrs = {}, ...kinder) => {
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
  const zeile = (name, wert, titel, unter, typ = 'radio') => el2('label', { class: 'kb-wizard-choice' },
    el2('input', { type: typ, name, value: wert,
      checked: (typ === 'radio' ? werte[name] === wert : (werte[name] ?? []).includes(wert)) ? '' : null,
      onchange: (e) => {
        if (typ === 'radio') werte[name] = wert;
        else werte[name] = e.target.checked
          ? [...new Set([...(werte[name] ?? []), wert])]
          : (werte[name] ?? []).filter((x) => x !== wert);
        if (name === 'conditions' && wert === 'diabetes') {
          werte.widgets = e.target.checked
            ? [...new Set([...werte.widgets, 'blutzucker'])]
            : werte.widgets.filter((x) => x !== 'blutzucker');
        }
      } }),
    el2('span', { class: 'kb-zeile' }, el2('span', { class: 'kb-wizard-choice-label' }, titel), unter ? el2('small', {}, unter) : null));

  function rad(min, max, schritt, wert, einheit, stellen, setzen) {
    let aktuell = Math.min(max, Math.max(min, wert));
    const text = (v) => zahl(v, stellen);
    const oben = el2('div', { class: 'kb-rad-neben' });
    const unten = el2('div', { class: 'kb-rad-neben' });
    const eingabe = el2('input', { class: 'kb-rad-feld', type: 'text', inputmode: 'decimal',
      'aria-label': `${einheit} eingeben`, autocomplete: 'off' });
    const stapel = el2('div', { class: 'kb-rad-stapel' }, oben, eingabe, unten);
    const rollen = (richtung) => {
      stapel.classList.remove('rollt-hoch', 'rollt-runter', 'rollt-neu');
      void stapel.offsetWidth;
      stapel.classList.add(richtung > 0 ? 'rollt-hoch' : richtung < 0 ? 'rollt-runter' : 'rollt-neu');
    };
    const zeigen = () => {
      eingabe.value = text(aktuell);
      oben.textContent = text(Math.max(min, aktuell - schritt));
      unten.textContent = text(Math.min(max, aktuell + schritt));
      setzen(aktuell);
    };
    const ausText = () => {
      const roh = Number(String(eingabe.value).replace(',', '.'));
      if (Number.isFinite(roh)) aktuell = Math.min(max, Math.max(min, Number(roh.toFixed(stellen))));
      zeigen();
      rollen(0);
    };
    const schieben = (d) => {
      aktuell = Math.min(max, Math.max(min, Number((aktuell + d * schritt).toFixed(3))));
      zeigen();
      rollen(d);
    };
    eingabe.addEventListener('change', ausText);
    eingabe.addEventListener('blur', ausText);
    eingabe.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); ausText(); eingabe.blur(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); schieben(1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); schieben(-1); }
    });
    eingabe.addEventListener('wheel', (e) => { e.preventDefault(); schieben(e.deltaY > 0 ? 1 : -1); }, { passive: false });
    zeigen();
    return el2('div', { class: 'kb-wheel-halter' }, el2('span', { class: 'kb-wheel-kopf' }, einheit), stapel);
  }

  const schritte = () => [
    { ...feld('Wie soll Kostbar dich nennen?', 'Freiwillig — der Name steht oben auf dem Startbildschirm.',
      el2('input', { type: 'text', class: 'kb-name', maxlength: 60, value: werte.name, placeholder: 'Vorname',
        oninput: (e) => { werte.name = e.target.value; } })),
      pruefen: () => (werte.name ?? '').trim() ? '' : 'Bitte trag deinen Namen ein.' },
    { ...feld('Was ist dein Ziel?', 'Danach richtet sich dein Tagesziel.', ...ZIELE.map(([k, t, u]) => zeile('goal', k, t, u))),
      pruefen: () => (werte.goal ? '' : 'Bitte wähle ein Ziel.') },
    { ...feld('Wähle dein Geschlecht', 'Männer und Frauen verbrauchen unterschiedlich viele Kalorien.',
      el2('div', { class: 'kb-tiles' },
        zeile('sex', 'w', 'Weiblich'), zeile('sex', 'm', 'Männlich'),
        el2('label', { class: 'kb-wizard-choice kb-breit' },
          el2('input', { type: 'radio', name: 'sex', value: 'd', checked: werte.sex === 'd' ? '' : null,
            onchange: () => { werte.sex = 'd'; } }),
          el2('span', { class: 'kb-wizard-choice-label' }, 'Divers')))),
      pruefen: () => (werte.sex ? '' : 'Bitte wähle dein Geschlecht.') },
    { ...feld('Deine Grunddaten', gewichtGesperrt
        ? 'Geburtsjahr und Größe. Dein Gewicht ist bereits gespeichert und bleibt unverändert.'
        : 'Geburtsjahr, Größe und Gewicht — mit den Rädern oder direkt eingetippt.',
      el2('div', { class: 'kb-wheels' },
        rad(JAHR - 100, JAHR - 18, 1, werte.jahr, 'Jahr', 0, (v) => { werte.jahr = v; }),
        rad(140, 220, 1, werte.groesse, 'cm', 0, (v) => { werte.groesse = v; }),
        gewichtGesperrt
          ? el2('div', { class: 'kb-wheel-halter' },
              el2('span', { class: 'kb-wheel-kopf' }, 'kg'),
              el2('div', { class: 'kb-rad-stapel' },
                el2('div', { class: 'kb-rad-feld' }, zahl(werte.gewicht, 1)),
                el2('div', { class: 'kb-rad-neben' }, 'gespeichert')))
          : rad(40, 200, 0.1, werte.gewicht, 'kg', 1, (v) => { werte.gewicht = v; }))) },
    { ...feld('Wie aktiv bist du beruflich?', 'Der Beruf macht oft den größten Unterschied.',
      ...BERUF.map(([k, t, u]) => zeile('beruf', k, t, u))) },
    { ...feld('Wie viele Schritte läufst du am Tag?', 'Insgesamt, inklusive Arbeitsweg und Training.',
      ...SCHRITTE.map(([k, t, u]) => zeile('schritte', k, t, u))) },
    { ...feld('Welches Tempo passt zu dir?', 'Das Tempo ändert nur, wie schnell du abnimmst.',
      ...['ausgewogen', 'zuegig'].map((k) => zeile('pace', k, k === 'ausgewogen' ? 'Ausgewogen' : 'Zügig',
        k === 'ausgewogen' ? 'etwa 500 kcal Defizit' : 'etwa 750 kcal Defizit'))),
      nur: () => werte.goal === 'abnehmen' },
    { ...feld('Dein Kalorienziel', 'Vorschlag aus deinen Angaben — du kannst es später jederzeit ändern.',
      el2('p', { class: 'kb-wizard-daily' }, el2('strong', {}, fmt.format(kcal())), ' kcal pro Tag'),
      el2('dl', { class: 'kb-rechnung' },
        el2('div', {}, el2('dt', {}, 'Grundumsatz'), el2('dd', {}, `${fmt.format(rechnung().grund)} kcal`)),
        el2('div', {}, el2('dt', {}, '× Aktivität'), el2('dd', {}, `${String(rechnung().faktor).replace('.', ',')} (${aktivText()})`)),
        el2('div', {}, el2('dt', {}, 'Gesamtumsatz'), el2('dd', {}, `${fmt.format(rechnung().gesamt)} kcal`)),
        el2('div', {}, el2('dt', {}, 'Ziel'), el2('dd', {}, `${rechnung().defizit > 0 ? '−' : '±'} ${fmt.format(rechnung().defizit)} kcal`))),
      el2('p', { class: 'kb-quelle' }, 'Grundumsatz nach Mifflin-St-Jeor, Aktivitätsfaktor nach den üblichen PAL-Werten. ',
        el2('a', { href: 'https://de.wikipedia.org/wiki/Grundumsatz', target: '_blank', rel: 'noopener' }, 'Formel und Quelle'),
        ' · ',
        el2('a', { href: 'https://www.dge.de/wissenschaft/referenzwerte/energie/', target: '_blank', rel: 'noopener' }, 'DGE-Referenzwerte'))) },
    { ...feld('Was trifft auf dich zu?', 'Mehrere Antworten möglich, alles freiwillig.',
      ...BEDINGUNGEN.map(([k, t]) => zeile('conditions', k, t, null, 'checkbox'))) },
    { ...feld('Welche Allergien hast du?', 'Diese Lebensmittel schlägt die App nie vor.',
      ...ALLERGENE.map(([k, t]) => zeile('allergies', k, t, null, 'checkbox'))), optional: true },
    { ...feld('Was magst du nicht?', 'Kommagetrennt oder Zeile für Zeile, alles freiwillig.',
      el2('textarea', { rows: '4', maxlength: '1000', class: 'kb-name', placeholder: 'z. B. keine Gurke, kein Rosenkohl',
        oninput: (e) => { werte.dislikes = e.target.value; } }, werte.dislikes)), optional: true },
    { ...feld('Was soll auf dem Startbildschirm stehen?', 'Diese Kacheln erscheinen auf „Heute". Später im Profil umschaltbar.',
      el2('div', { class: 'kb-widgets' }, ...WIDGETS.map(([id, titel, symbol]) => el2('label', { class: 'kb-widget' },
        el2('input', { type: 'checkbox', checked: werte.widgets.includes(id) ? '' : null,
          onchange: (e) => { werte.widgets = e.target.checked ? [...new Set([...werte.widgets, id])] : werte.widgets.filter((x) => x !== id); } }),
        el2('span', { class: 'kb-widget-symbol', 'aria-hidden': 'true' }, symbol || '▦'),
        el2('span', {}, titel))))) },
  ];

  let liste = schritte().filter((s) => !s.nur || s.nur());
  let step = 0;
  let speichert = false;
  const dialog = el2('dialog', { class: 'kb-wizard', 'aria-labelledby': 'kb-wizard-title' });
  dialog.addEventListener('close', () => dialog.remove());
  const meldung = el2('p', { class: 'kb-wizard-error', role: 'alert' });

  function bauen() {
    liste = schritte().filter((s) => !s.nur || s.nur());
    step = Math.min(step, liste.length - 1);
    const s = liste[step];
    const letzter = step === liste.length - 1;
    dialog.replaceChildren(el2('form', { method: 'dialog' },
      el2('div', { class: 'kb-wizard-top' },
        el2('button', { type: 'button', class: 'kb-wizard-back', 'aria-label': 'Zurück', onclick: zurueck,
          hidden: step === 0 ? '' : null }),
        el2('div', { class: 'kb-wizard-progress' },
          el2('p', {}, `Dein Weg · Teil ${step + 1} von ${liste.length}`),
          el2('div', { class: 'kb-wizard-track' }, ...liste.map((_, i) => el2('span', { class: i <= step ? 'is-filled' : '' })))),
        ersteEinrichtung ? null : el2('button', { type: 'button', class: 'kb-wizard-close', 'aria-label': 'Schließen',
          onclick: () => { if (!speichert) dialog.close(); } }, '×')),
      el2('div', { class: 'kb-wizard-body' },
        el2('h2', { id: 'kb-wizard-title', tabindex: '-1' }, s.titel),
        s.hinweis ? el2('p', { class: 'kb-wizard-note' }, s.hinweis) : null,
        el2('fieldset', {}, ...s.inhalt),
        meldung),
      el2('div', { class: 'kb-wizard-actions' },
        s.optional ? el2('button', { type: 'button', 'data-skip': '', onclick: weiter }, 'Lieber nicht') : null,
        el2('button', { type: 'button', 'data-next': '', onclick: weiter }, letzter ? 'Speichern' : 'Weiter'))));
    dialog.querySelector('.kb-wizard-body').scrollTop = 0;
    dialog.querySelector('#kb-wizard-title')?.focus({ preventScroll: true });
  }
  function weiter() {
    const s = liste[step];
    if (s?.pruefen) {
      const text = s.pruefen();
      if (text) { meldung.textContent = text; return; }
    }
    meldung.textContent = '';
    if (step < liste.length - 1) { step += 1; bauen(); return; }
    speichern();
  }
  function zurueck() {
    if (speichert) return;
    if (step > 0) { step -= 1; bauen(); }
  }

  async function speichern() {
    if (speichert) return;
    if (!werte.goal) { meldung.textContent = 'Bitte wähle ein Ziel.'; return; }
    if (!werte.sex) { meldung.textContent = 'Bitte wähle dein Geschlecht.'; return; }
    speichert = true;
    meldung.textContent = '';
    const knopf = dialog.querySelector('[data-next]');
    if (knopf) { knopf.disabled = true; knopf.textContent = 'Speichert …'; }
    const sexOffset = { m: 5, w: -161, d: -78 }[werte.sex] ?? 5;
    const grund = 10 * werte.gewicht + 6.25 * werte.groesse - 5 * alter() + sexOffset;
    const zielKcal = werte.pace === 'persoenlich' && werte.goal === 'abnehmen' && 1800 >= Math.max(1500, grund)
      ? 1800 : null;
    const diabetesAktiv = werte.conditions.includes('diabetes');
    const profile = {
      ...(existing ?? {}),
      name: werte.name.trim() || (existing?.name ?? ''),
      height_cm: werte.groesse, age: alter(), sex: werte.sex,
      activity: naechsteStufe(aktivFaktor()), activity_factor: aktivFaktor(),
      // Server-Defizite: langsam = 500 (ausgewogen), abnehmen = 750 (zuegig).
      goal: werte.goal === 'abnehmen'
        ? (zielKcal || werte.pace !== 'zuegig' ? 'langsam' : 'abnehmen')
        : werte.goal,
      target_kcal: zielKcal,
      target_weight_kg: goals?.target_weight_kg ?? existing?.target_weight_kg ?? null,
      diabetes: diabetesAktiv ? (existing?.diabetes && existing.diabetes !== 'kein' ? existing.diabetes : 'typ2') : 'kein',
      diabetes_enabled: diabetesAktiv,
      conditions: werte.conditions,
      allergies: werte.allergies,
      dislikes: werte.dislikes.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, 50),
    };
    delete profile.weight_kg;
    let ergebnis = null;
    try {
      // Das erste Gewicht ist der Startpunkt und wird vor dem Profil gespeichert.
      if (!gewichtGesperrt) {
        const heute = new Date().toISOString().slice(0, 10);
        const gewichtAntwort = await fetch('/api/progress/weight', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ date: heute, weight_kg: werte.gewicht }),
        });
        if (!gewichtAntwort.ok) {
          const fehler = await gewichtAntwort.json().catch(() => null);
          throw new Error(fehler?.error || `Das Gewicht wurde nicht gespeichert (${gewichtAntwort.status}).`);
        }
      }
      const antwort = await fetch('/api/profile', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile),
      });
      if (!antwort.ok) {
        const fehler = await antwort.json().catch(() => null);
        const details = Array.isArray(fehler?.errors) && fehler.errors.length
          ? fehler.errors.map((e) => `${e.field}: ${e.message}`).join(' · ')
          : '';
        throw new Error([fehler?.error, details].filter(Boolean).join(' — ')
          || `Der Server hat nicht gespeichert (${antwort.status}).`);
      }
      if (widgets?.speichern) {
        const order = [...(widgets.layout?.order ?? WIDGETS.map(([id]) => id))];
        widgets.speichern({ order, an: order.filter((id) => werte.widgets.includes(id)) });
      }
      ergebnis = antwort.status === 204 ? null : await antwort.json().catch(() => null);
      dialog.close();
    } catch (e) {
      speichert = false;
      meldung.textContent = e.message || 'Speichern fehlgeschlagen.';
      if (knopf) { knopf.disabled = false; knopf.textContent = 'Speichern'; }
      return;
    }
    if (typeof onSaved === 'function') {
      try { await onSaved(ergebnis); } catch (e) { console.error(e); }
    }
  }

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    if (speichert) return;
    if (step > 0) { zurueck(); return; }
    if (!ersteEinrichtung) dialog.close();
  });
  document.body.append(dialog);
  bauen();
  dialog.showModal();
}

if (typeof window !== "undefined") window.startWizard = startWizard;
