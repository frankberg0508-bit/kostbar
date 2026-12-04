import { widgetKarte } from '../../components/widgetkarte/index.js?v=20261201-2';

const kurz = (iso) => `${String(iso).slice(8, 10)}.${String(iso).slice(5, 7)}.`;

// Tabletten: genommen von insgesamt, mit Fortschrittsbalken.
export const widget = {
  id: 'supplements',
  oeffnen: (ctx) => ctx.oeffnen('supplements'), titel: 'Tabletten', standardAn: true, breite: 'halb',
  render(ctx) {
    const { el } = ctx;
    const balken = el('i');
    balken.style.width = '0%';
    const leiste = el('div', { class: 'k-bar' }, balken);
    const karte = widgetKarte(el, {
      titel: 'Tabletten',
      wert: '–',
      werte: [],
      extra: leiste,
      fuss: `für heute, ${kurz(ctx.date)}`,
    });

    ctx.api('/supplements?date=' + encodeURIComponent(ctx.date)).then((daten) => {
      const liste = Array.isArray(daten) ? daten : (daten?.liste ?? []);
      const gesamt = liste.length;
      const genommen = liste.filter((e) => Boolean(e?.genommen)).length;
      const anteil = gesamt ? Math.max(0, Math.min(1, genommen / gesamt)) : 0;
      karte.setChip(`${gesamt} insgesamt`);
      karte.setWert(String(genommen), `von ${gesamt}`);
      karte.setWerte([[String(genommen), 'genommen'], [String(gesamt - genommen), 'offen']]);
      balken.style.width = `${Math.round(anteil * 100)}%`;
    }).catch(() => { karte.setFuss('nicht verfügbar'); });

    return karte.box;
  },
};
