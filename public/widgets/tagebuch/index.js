import { karte } from '../../components/karte/index.js';

// Welche Bereiche im Widget stehen: pro Bereich ein Schalter im Fenster.
const STANDARD = { notiz: true, blutzucker: false };
const bereiche = () => {
  try {
    const roh = JSON.parse(localStorage.getItem('kostbar.tagebuch.bereiche') ?? 'null');
    return roh && typeof roh === 'object' ? { ...STANDARD, ...roh } : { ...STANDARD };
  } catch { return { ...STANDARD }; }
};

export const widget = {
  id: 'tagebuch', titel: 'Tagesjournal', standardAn: true, breite: 'voll',
  oeffnen: (ctx) => ctx.oeffnen('tagebuch'),
  render(ctx) {
    const { el } = ctx;
    const an = bereiche();

    const notiz = el('div', { class: 'tj-fach tj-notiz' },
      el('span', { class: 'tj-label' }, 'Notiz'),
      el('p', { class: 'tj-zitat' }, 'Wird geladen …'));

    const bz = el('div', { class: 'tj-fach' },
      el('span', { class: 'tj-label' }, 'Blutzucker'),
      el('strong', { class: 'tj-wert' }, '–'),
      el('p', { class: 'tj-leise' }, 'wird geladen …'));

    const faecher = [];
    if (an.notiz) faecher.push(notiz);
    if (an.blutzucker) faecher.push(bz);
    if (!faecher.length) faecher.push(el('p', { class: 'tj-leise' }, 'Keine Bereiche im Widget — antippen zum Einstellen.'));

    const box = karte(el, {
      groesse: 'flaeche', klasse: 'home-klein tj-kachel',
      inhalt: [
        el('div', { class: 'tj-kopf' },
          el('span', { class: 'tj-sym', 'aria-hidden': 'true' }, '📖'),
          el('h3', {}, 'Tagesjournal')),
        el('div', { class: 'tj-grid' }, ...faecher),
      ],
    });

    if (an.notiz) {
      ctx.api('/notizen?date=' + encodeURIComponent(ctx.date)).then((n) => {
        const text = String(n?.text ?? '').trim();
        notiz.querySelector('.tj-zitat').textContent = text ? `„${text}"` : 'Noch keine Notiz';
        if (!text) notiz.querySelector('.tj-zitat').classList.add('tj-leer');
      }).catch(() => { notiz.querySelector('.tj-zitat').textContent = 'Nicht verfügbar'; });
    }

    if (an.blutzucker) {
      const wertEl = bz.querySelector('.tj-wert');
      const leiseEl = bz.querySelector('.tj-leise');
      ctx.api('/glucose?from=' + encodeURIComponent(ctx.date) + '&to=' + encodeURIComponent(ctx.date)).then((g) => {
        const tag = (g?.woche ?? []).filter((r) => String(r.measured_at ?? '').slice(0, 10) === ctx.date);
        if (!tag.length) {
          wertEl.textContent = '–';
          wertEl.classList.remove('gut', 'schlecht');
          leiseEl.textContent = 'noch keine Messung';
          return;
        }
        const werte = tag.map((r) => Number(r.mg_dl ?? r.value)).filter((v) => Number.isFinite(v) && v > 0);
        const schnitt = Math.round(werte.reduce((a, b) => a + b, 0) / werte.length);
        wertEl.textContent = `Ø ${schnitt} mg/dl`;
        const imZiel = schnitt >= 90 && schnitt <= 120;
        wertEl.classList.toggle('gut', imZiel);
        wertEl.classList.toggle('schlecht', !imZiel);
        const letzte = tag[tag.length - 1];
        const uhr = letzte.measured_at ? String(letzte.measured_at).slice(11, 16) : '';
        leiseEl.textContent = `${tag.length} Messung${tag.length === 1 ? '' : 'en'}${uhr ? ` · ${uhr} Uhr` : ''}`;
      }).catch(() => { leiseEl.textContent = 'nicht verfügbar'; });
    }

    return box;
  },
};
