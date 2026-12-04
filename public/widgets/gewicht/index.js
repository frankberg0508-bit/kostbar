import { widgetKarte, wochenStart, wochenSonntag, wochenTage } from '../../components/widgetkarte/index.js?v=20261201-2';

const kurz = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso ?? '')) ? `${String(iso).slice(8, 10)}.${String(iso).slice(5, 7)}.` : '');
const dez1 = (v) => Number(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const widget = {
  id: 'gewicht', titel: 'Gewicht', standardAn: true, breite: 'halb',
  oeffnen: (ctx) => ctx.oeffnen('gewicht'),
  render(ctx) {
    const { el } = ctx;
    const karte = widgetKarte(el, { titel: 'Gewicht', wert: '–', einheit: 'kg', chipKlick: () => ctx.ziel?.('gewicht') });

    let ziel = null;
    const zielLaden = ctx.api('/profile').then((p) => {
      const profil = p?.profile ?? p ?? {};
      ziel = {
        art: String(p?.goals?.weight_direction ?? profil.goal ?? ''),
        kg: Number(p?.goals?.target_weight_kg) || null,
      };
      if (ziel.kg) karte.setChip(`Ziel ${dez1(ziel.kg)} kg`);
    }).catch(() => {});

    Promise.all([zielLaden, ctx.api('/progress/weight?end=' + encodeURIComponent(ctx.date))]).then(([, w]) => {
      const liste = (w?.entries ?? []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const letzte = liste[liste.length - 1];
      if (!letzte) {
        karte.setWert('–', 'kg');
        karte.setVerlauf([]);
        karte.setFuss('noch kein Eintrag');
        return;
      }

      const tage = wochenTage(ctx.date);
      const nachTag = new Map(liste.map((x) => [String(x.date), Number(x.weight_kg)]));
      karte.setVerlauf(tage.map((tag) => nachTag.has(tag) ? nachTag.get(tag) : null));
      const eigene = liste.filter((x) => String(x.date) >= wochenStart(ctx.date) && String(x.date) <= wochenSonntag(ctx.date));
      const schnitt = eigene.length ? eigene.reduce((a, x) => a + Number(x.weight_kg), 0) / eigene.length : null;
      const heute = liste.find((x) => String(x.date) === String(ctx.date)) ?? null;

      // Der große Wert ist der Tageswert. Ohne Eintrag für heute bleibt ein Strich stehen,
      // statt den letzten Vortag als heutiges Gewicht auszugeben.
      if (!heute) {
        karte.setWert('–', 'kg');
        karte.setWerte(schnitt != null ? [[ctx.dez(schnitt), 'Ø Woche']] : []);
        karte.setFuss(`kein Eintrag für heute · letzter ${kurz(letzte.date)}`);
        return;
      }

      karte.setWert(ctx.dez(heute.weight_kg), 'kg');

      // Kennzahlen: Veränderung zur Vorwoche und der Schnitt der letzten sieben Einträge.
      const grenze = new Date(`${heute.date}T12:00:00`);
      grenze.setDate(grenze.getDate() - 7);
      const vor = liste.slice(0, -1).reverse().find((x) => new Date(`${x.date}T12:00:00`) <= grenze);
      const d = vor ? Number(heute.weight_kg) - Number(vor.weight_kg) : null;
      const delta = !Number.isFinite(d) ? null
        : Math.abs(d) < 0.05 ? '±0'
          : `${d < 0 ? '−' : '+'}${ctx.dez(Math.abs(d))}`;
      karte.setWerte([
        delta != null ? [delta, 'Vorwoche'] : null,
        schnitt != null ? [ctx.dez(schnitt), 'Ø Woche'] : null,
      ].filter(Boolean));

      karte.setFuss(`${liste.length} ${liste.length === 1 ? 'Eintrag' : 'Einträge'} · letzter ${kurz(heute.date)}`);
    }).catch(() => { karte.setFuss('nicht verfügbar'); });

    return karte.box;
  },
};
