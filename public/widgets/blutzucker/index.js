import { widgetKarte, wochenStart, wochenSonntag, wochenTage } from '../../components/widgetkarte/index.js?v=20261201-2';

const kurzDatum = (iso) => `${String(iso ?? '').slice(8, 10)}.${String(iso ?? '').slice(5, 7)}.`;

const tageZurueck = (iso, tage) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - tage);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// Blutzucker: Tagesdurchschnitt, nüchtern und letzter Wert.
export const widget = {
  id: 'blutzucker', titel: 'Blutzucker', standardAn: true, breite: 'halb',
  oeffnen: (ctx) => ctx.oeffnen('blutzucker'),
  render(ctx) {
    const { el } = ctx;
    const karte = widgetKarte(el, { titel: 'Blutzucker', wert: '–', einheit: 'mg/dl', fuss: 'keine Messung', chipKlick: () => ctx.ziel?.('blutzucker') });

    const montag = wochenStart(ctx.date);
    const sonntag = wochenSonntag(ctx.date);
    Promise.all([
      ctx.api(`/glucose?from=${encodeURIComponent(montag)}&to=${encodeURIComponent(sonntag)}`),
      ctx.api('/profile').catch(() => null),
    ]).then(([g, p]) => {
      const ziel = Number(p?.goals?.target_glucose) || Number(g?.settings?.fasting_max) || null;
      if (ziel) karte.setChip(`Ziel ${ziel}`);

      const alle = (g?.woche ?? []).filter((r) => String(r.measured_at ?? '').slice(0, 10) <= ctx.date);
      if (!alle.length) {
        karte.setWert('–', 'mg/dl');
        karte.setWerte([]);
        karte.setVerlauf([]);
        karte.setFuss('keine Messung');
        return;
      }
      const zahl = (r) => Number(r.mg_dl ?? r.value);
      const heute = alle
        .filter((r) => String(r.measured_at ?? '').slice(0, 10) === ctx.date)
        .slice()
        .sort((a, b) => String(a.measured_at).localeCompare(String(b.measured_at)));
      const werte = heute.map(zahl).filter((v) => Number.isFinite(v) && v > 0);

      // Tagesschnitte der letzten sieben Tage für den Verlauf.
      const proTag = new Map();
      for (const r of alle) {
        const d = String(r.measured_at ?? '').slice(0, 10);
        const v = zahl(r);
        if (!d || !Number.isFinite(v) || v <= 0) continue;
        if (!proTag.has(d)) proTag.set(d, []);
        proTag.get(d).push(v);
      }
      const kurve = wochenTage(ctx.date).map((tag) => {
        const v = proTag.get(tag);
        return v ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
      });
      karte.setVerlauf(kurve);

      // Der große Wert gilt nur für heute. Ohne Messung bleibt ein Strich stehen,
      // der letzte frühere Wert steht in der Fußzeile.
      if (!werte.length) {
        const frueher = alle.filter((r) => String(r.measured_at ?? '').slice(0, 10) !== ctx.date);
        const letzteFrueher = frueher[frueher.length - 1] ?? null;
        karte.setWert('–', 'mg/dl');
        karte.setWerte([]);
        karte.setFuss(letzteFrueher
          ? `keine Messung heute · letzte ${kurzDatum(letzteFrueher.measured_at)}`
          : 'keine Messung heute');
        return;
      }

      const schnitt = Math.round(werte.reduce((a, b) => a + b, 0) / werte.length);
      karte.setWert(`Ø ${schnitt}`, 'mg/dl');

      const nuechtern = heute.filter((r) => String(r.occasion ?? '') === 'nuechtern').map(zahl).filter(Number.isFinite);
      const letzte = heute[heute.length - 1];
      karte.setWerte([
        nuechtern.length ? [String(Math.round(nuechtern[nuechtern.length - 1])), 'nüchtern'] : null,
        [String(Math.round(zahl(letzte))), 'letzter'],
      ].filter(Boolean));

      karte.setFuss(`${werte.length} ${werte.length === 1 ? 'Messung' : 'Messungen'} · letzte ${String(letzte.measured_at).slice(11, 16)}`);
    }).catch(() => { karte.setFuss('nicht verfügbar'); });

    return karte.box;
  },
};
