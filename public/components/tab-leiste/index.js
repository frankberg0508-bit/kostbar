// Gemeinsame Tab-Leiste für alle Ansichten.
// Wird einmal von app.js gerendert und bleibt über alle Tabs identisch.
// Gestaltung: ./styles.css — bewusst unabhängig vom Hell-/Dunkel-Theme der Seite.

export const TAB_ITEMS = Object.freeze([
  { view: 'heute', label: 'Heute' },
  { view: 'recipes', label: 'Rezepte' },
  { view: 'kamera', label: 'Foto aufnehmen', kamera: true },
  { view: 'products', label: 'Produkte' },
  { view: 'stats', label: 'Statistik' },
]);

export function tabLeiste(doc, nav, { symbol, onView, onKamera } = {}) {
  if (!nav) return { setActive() {} };
  const buttons = TAB_ITEMS.map((item) => {
    const button = doc.createElement('button');
    button.type = 'button';
    if (item.kamera) {
      button.className = 'nav-kamera';
      button.setAttribute('aria-label', item.label);
      if (symbol) button.append(symbol('foto'));
      button.addEventListener('click', () => onKamera?.());
      return button;
    }
    button.dataset.view = item.view;
    button.textContent = item.label;
    if (symbol) button.prepend(symbol(item.view));
    button.addEventListener('click', () => onView?.(item.view));
    return button;
  });
  nav.replaceChildren(...buttons);
  return {
    setActive(view) {
      for (const button of buttons) {
        if (!button.dataset.view) continue;
        const aktiv = button.dataset.view === view;
        button.classList.toggle('on', aktiv);
        if (aktiv) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      }
    },
  };
}
