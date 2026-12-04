import { widgetKarte, wochenTage } from '../../components/widgetkarte/index.js?v=20261201-2';

const kurz = (iso) => `${String(iso).slice(8, 10)}.${String(iso).slice(5, 7)}.`;
const dez1 = (v) => Number(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const komma = (v) => String(v).replace('.', ',');

// Spritze: aktuelle Dosis, Pünktlichkeit und nächster Termin — wie im Entwurf.
export const widget = {
  id: 'glp1', titel: 'Spritze', standardAn: true, breite: 'halb',
  oeffnen: (ctx) => ctx.oeffnen('glp1'),
  render(ctx) {
    const { el } = ctx;
    const karte = widgetKarte(el, { titel: 'Spritze', wert: '–', fuss: 'noch keine Dosis' });

    ctx.api('/injektionen').then((daten) => {
      const liste = (daten?.liste ?? []).filter((r) => String(r.date) <= String(ctx.date))
        .slice().sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
      const d = new Date(`${ctx.date}T12:00:00`);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const wochenAnfang = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const dieseWoche = liste.filter((r) => String(r.date) >= wochenAnfang && String(r.date) <= String(ctx.date));
      if (!dieseWoche.length) {
        karte.setWert('–');
        karte.setChip('–');
        karte.setVerlauf([]);
        karte.setWerte([['–', 'pünktlich'], ['–', 'nächste']]);
        karte.setFuss('keine Injektion diese Woche');
        return;
      }
      const letzte = liste[liste.length - 1];
      if (!letzte) {
        karte.setWert('–');
        karte.setChip('–');
        karte.setVerlauf([]);
        karte.setFuss('noch keine Dosis');
        return;
      }
      const einst = daten?.einstellung ?? {};
      const takt = Number((daten?.rhythmen ?? []).find((r) => r.key === (einst.rhythmus ?? 'taeglich'))?.tage) || 0;
      const name = String((daten?.praeparate ?? []).find((p) => p.key === letzte.product)?.name ?? '').replace(' (GLP-1)', '');

      const heute = liste.find((x) => String(x.date) === String(ctx.date)) ?? null;
      // Ohne Injektion heute steht ein Minus mit Einheit da, nicht die alte Dosis.
      karte.setWert(heute ? komma(heute.dose) : '-', heute?.unit || letzte.unit || '');
      karte.setChip(`${komma(letzte.dose)} ${letzte.unit || ''}`.trim());
      // Wochenverlauf Montag bis Sonntag. Die Spritze ist nicht täglich,
      // fehlende Tage bleiben deshalb Lücken statt Nullen.
      const nachTag = new Map(dieseWoche.map((r) => [String(r.date), Number(r.dose)]));
      const dosen = wochenTage(ctx.date).map((tag) => {
        const dosis = nachTag.get(tag);
        return Number.isFinite(dosis) && dosis > 0 ? dosis : null;
      });
      karte.setVerlauf(dosen);

      // Pünktlichkeit über die letzten acht Dosen.
      const acht = liste.slice(-8);
      const abstaende = [];
      for (let i = 1; i < acht.length; i += 1) {
        const a = new Date(`${acht[i - 1].date}T12:00:00`);
        const b = new Date(`${acht[i].date}T12:00:00`);
        abstaende.push(Math.round((b - a) / 86400000));
      }
      const puenktlich = takt ? abstaende.filter((d) => Math.abs(d - takt) <= 1).length : null;
      const mittel = abstaende.length ? abstaende.reduce((a, b) => a + b, 0) / abstaende.length : null;

      const naechste = takt ? (() => {
        const d = new Date(`${letzte.date}T12:00:00`);
        d.setDate(d.getDate() + takt);
        return kurz(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      })() : '—';

      karte.setWerte([
        puenktlich != null ? [`${puenktlich} von ${acht.length}`, 'pünktlich'] : null,
        [naechste, 'nächste'],
      ].filter(Boolean));
      karte.setFuss(heute
        ? `${name} · Ø Abstand ${mittel == null ? '—' : dez1(mittel)} Tage`
        : `${name || 'Insulin'} · keine Injektion heute`);
    }).catch(() => { /* Kachel bleibt leer */ });

    return karte.box;
  },
};
