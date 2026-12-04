// Die Kopfzeile der App — nur hier bearbeiten.
// Aufbau: Datum links, Titel mittig, Aktionen rechts. Jede Seite liefert nur
// ihren Titel und ihre Knöpfe und holt sich das Gerüst über seitenKopf().
//
// Die Bausteine der App (el, Formatierung, Kalender, Ansichtswechsel) werden
// einmalig über kopfzeileEinrichten() hereingegeben, damit diese Datei keine
// Abhängigkeiten zurück in app.js braucht.

let d = null;

export function kopfzeileEinrichten(abhaengigkeiten) {
  d = abhaengigkeiten;
}

// Liefert die drei Bausteine. Für Ansichten, die eine eigene Kopfzeile im DOM
// haben (Tagesansicht), wird das Ergebnis dort eingesetzt.
export function kopfInhalt({ titel, titelElement = null, datum = null, aktionen = [], onDatum = null } = {}) {
  const tag = datum || d.todayIso();
  const uhr = d.el('time', { class: 'heute-uhrzeit' });
  d.zeigeUhrzeit(uhr);
  const datumText = tag === d.todayIso()
    ? d.heuteDatum.format(new Date(`${tag}T12:00:00`))
    : d.formatDate(tag, { weekday: true, long: true });
  const inhalt = [d.el('strong', {}, datumText), uhr];
  const oeffnen = onDatum || (event => d.datumsWaehler({
    anchor: event.currentTarget, date: tag,
    onPick: iso => { if (iso) d.datumWaehlen(iso); },
    onHeute: () => d.heuteHeute(),
  }));
  const datumZeit = d.el('button', {
    type: 'button', class: 'heute-datumwahl heute-datumzeit',
    title: 'Datum wählen', 'aria-label': `Datum wählen (${datumText})`,
  }, ...inhalt);
  datumZeit.addEventListener('click', oeffnen);
  const kopfTitel = titelElement || d.el('h2', {}, titel || '');
  if (titelElement && titel) kopfTitel.textContent = titel;
  return [
    d.el('div', { class: 'heute-kopf-datum' }, datumZeit),
    kopfTitel,
    d.el('div', { class: 'seiten-kopf-aktionen' }, ...[].concat(aktionen || []).filter(Boolean)),
  ];
}

// Gerüst für Ansichten ohne eigene Kopfzeile: Rezepte, Produkte, Für dich, Statistik.
export function seitenKopf(titel, aktionen = [], optionen = {}) {
  const kopf = d.el('div', { class: 'v3-head heute-kopf seiten-kopf' },
    ...kopfInhalt({ titel, aktionen, ...optionen }));
  kopf.titelElement = kopf.querySelector('h2');
  return kopf;
}
