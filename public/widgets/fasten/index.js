import { widgetKarte } from '../../components/widgetkarte/index.js?v=20261201-2';

// Fester Tagesplan: Startzeit und Stunden gelten jeden Tag, der Timer läuft automatisch.
export const widget = {
  id: 'fasten',
  oeffnen: (ctx) => ctx.oeffnen('fasten'), titel: 'Intervallfasten', standardAn: true, breite: 'halb',
  render(ctx) {
    const { el } = ctx;
    const balken = el('i');
    balken.style.width = '0%';
    const leiste = el('div', { class: 'k-bar' }, balken);
    const karte = widgetKarte(el, {
      titel: 'Intervallfasten',
      wert: '–',
      einheit: 'h',
      werte: [['—', 'Start'], ['—', 'Ende']],
      extra: leiste,
      fuss: 'kein Fastenfenster',
    });

    const uhr = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

    ctx.api('/fasten').then((daten) => {
      const plan = daten?.plan ?? null;
      if (!plan?.start) return;
      const [h, m] = String(plan.start).split(':').map(Number);
      const stunden = Number(plan.hours) || 16;
      const essen = Math.max(0, 24 - stunden);
      karte.setChip(`${stunden} : ${essen}`);
      karte.setWert(String(stunden), 'h');

      const jetzt = Date.now();
      const startHeute = new Date();
      startHeute.setHours(h, m, 0, 0);
      const fenster = stunden * 3600000;

      // Drei Fälle: läuft gerade · beginnt heute noch · beginnt erst morgen.
      let aktiv = false;
      let beginn = 0;
      let ende = 0;
      for (const versatz of [-86400000, 0]) {
        const start = startHeute.getTime() + versatz;
        const stopp = start + fenster;
        if (jetzt >= start && jetzt < stopp) { aktiv = true; beginn = start; ende = stopp; }
      }
      if (!aktiv) {
        if (jetzt < startHeute.getTime()) { beginn = startHeute.getTime(); ende = beginn + fenster; }
        else { beginn = startHeute.getTime() + 86400000; ende = beginn + fenster; }
      }

      karte.setWerte([[uhr(beginn), 'Start'], [uhr(ende), 'Ende']]);
      if (aktiv) {
        const vorbei = Math.min(1, Math.max(0, (jetzt - beginn) / fenster));
        balken.style.width = `${(vorbei * 100).toFixed(1)}%`;
        karte.setFuss('läuft · Timer aktiv');
      } else {
        balken.style.width = '0%';
        karte.setFuss('wartet · Timer aktiv');
      }
    }).catch(() => { /* Kachel bleibt bei „kein Fastenfenster" */ });

    return karte.box;
  },
};
