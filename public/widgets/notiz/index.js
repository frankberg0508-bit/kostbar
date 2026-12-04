import { widgetKarte } from '../../components/widgetkarte/index.js?v=20261201-2';
import { markdownFeld } from '../../components/markdown/index.js';

const tagLang = (iso) => {
  const d = new Date(`${String(iso)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
};

export const widget = {
  id: 'notiz', titel: 'Notiz', standardAn: true,
  oeffnen: (ctx) => ctx.oeffnen('notiz'),
  render(ctx) {
    const { el } = ctx;
    const feld = el('div', { class: 'k-text' }, el('p', { class: 'nv-meta' }, 'Wird geladen …'));
    const karte = widgetKarte(el, {
      titel: 'Notiz', klasse: 'k-notiz', ohneWert: true,
      extra: feld,
      fuss: tagLang(ctx.date),
    });

    ctx.api('/notizen?date=' + encodeURIComponent(ctx.date))
      .then((n) => {
        const text = String(n?.text ?? '').trim();
        if (text) markdownFeld(el, feld, text);
        else feld.replaceChildren(el('p', {}, 'Noch keine Notiz für diesen Tag.'));
      })
      .catch(() => { feld.replaceChildren(el('p', {}, 'Notiz nicht verfügbar')); });
    return karte.box;
  },
};
