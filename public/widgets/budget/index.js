import { widgetKarte, wochenStart, wochenSonntag, wochenTage } from '../../components/widgetkarte/index.js?v=20261201-2';

const zahl = (n) => Number(n || 0).toLocaleString('de-DE');

// Tagesbudget: gegessen, übrig, Ziel — Kennzahlen wie im Entwurf.
export const widget = {
  id: 'budget', titel: 'Tagesbudget', standardAn: true, breite: 'halb',
  oeffnen: (ctx) => ctx.oeffnen('budget'),
  render(ctx) {
    const { el } = ctx;
    const karte = widgetKarte(el, { titel: 'Tagesbudget', wert: '–', einheit: 'kcal gegessen', chipKlick: () => ctx.ziel?.('budget') });
    const ist = Math.round(Number(ctx.model?.totals?.kcal) || 0);
    const zielBasis = Math.round(Number(ctx.model?.targets?.kcal) || 0);

    Promise.all([
      ctx.api('/profile').catch(() => null),
      ctx.api(`/stats?period=week&end=${encodeURIComponent(wochenSonntag(ctx.date))}`).catch(() => null),
    ]).then(([p, s]) => {
      const ziel = Math.round(Number(s?.targets?.kcal ?? p?.targets?.kcal ?? zielBasis) || 0);
      const defizit = Math.round(Number(p?.targets?.rechnung?.defizit) || 0);
      const tage = Array.isArray(s?.days) ? s.days : [];
      const mitDaten = tage.filter((t) => t.has_data);
      const schnitt = mitDaten.length
        ? Math.round(mitDaten.reduce((a, t) => a + Number(t.kcal || 0), 0) / mitDaten.length)
        : 0;

      karte.setChip(ziel ? `${zahl(ziel)} kcal` : '');
      // Sparkline fest Montag bis Sonntag; fehlende Tage bleiben Lücken.
      const nachTag = new Map(tage.map((t) => [String(t.date), t]));
      const werte = wochenTage(ctx.date).map((tag) => {
        const t = nachTag.get(tag);
        return t?.has_data ? Number(t.kcal) || 0 : null;
      });
      karte.setVerlauf(werte);

      // Ohne Mahlzeit für heute bleibt der Tageswert ein Strich — 0 kcal würde
      // „nichts gegessen" behaupten, obwohl nur nichts erfasst ist.
      const erfasst = Number(ctx.model?.raw?.entry_count ?? 0) > 0;
      if (!erfasst) {
        karte.setWert('–', 'kcal gegessen');
        karte.setWerte([
          ['—', 'übrig'],
          [defizit ? `−${zahl(defizit)}` : '—', 'Ziel'],
        ]);
        karte.setFuss(`keine Mahlzeit erfasst · Ø ${zahl(schnitt)}`);
        return;
      }

      karte.setWert(zahl(ist), 'kcal gegessen');
      const rest = ziel - ist;
      karte.setWerte([
        [rest < 0 ? `−${zahl(Math.abs(rest))}` : zahl(rest), 'übrig'],
        [defizit ? `−${zahl(defizit)}` : '—', 'Ziel'],
      ]);
      karte.setFuss(`${zahl(ist)} von ${zahl(ziel)} kcal · Ø ${zahl(schnitt)}`);
    }).catch(() => { karte.setFuss('nicht verfügbar'); });

    return karte.box;
  },
};
