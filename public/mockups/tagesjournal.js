(function () {
  const fenster = document.getElementById('journal-fenster');
  if (!fenster) return;
  const tabs = [...fenster.querySelectorAll('.tab')];
  const bereiche = [...fenster.querySelectorAll('.bereich')];
  const schalter = fenster.querySelector('#bereich-an');
  const zustand = { notiz: true, blutzucker: false };
  let aktiv = 'notiz';

  const zeichnen = () => {
    tabs.forEach((t) => t.classList.toggle('an', t.dataset.bereich === aktiv));
    bereiche.forEach((b) => { b.hidden = b.dataset.bereich !== aktiv; });
    schalter.checked = zustand[aktiv];
  };

  tabs.forEach((t) => t.addEventListener('click', () => { aktiv = t.dataset.bereich; zeichnen(); }));
  schalter.addEventListener('change', () => { zustand[aktiv] = schalter.checked; });

  // Plus-Zeile: neue Messung direkt in der Tabelle, Zeit kommt automatisch
  const liste = document.getElementById('bz-liste');
  const neu = document.getElementById('bz-neu');
  if (liste && neu) {
    const jetzt = () => new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    neu.addEventListener('click', () => {
      if (liste.querySelector('.eingabe-zeile')) return;
      const li = document.createElement('li');
      li.className = 'eingabe-zeile';
      const zeit = document.createElement('span');
      zeit.className = 'zeit';
      zeit.textContent = jetzt();
      const felder = document.createElement('div');
      felder.className = 'eingabe-felder';
      const wertFeld = document.createElement('input');
      wertFeld.type = 'number';
      wertFeld.inputMode = 'numeric';
      wertFeld.placeholder = 'mg/dl';
      wertFeld.setAttribute('aria-label', 'Blutzuckerwert');
      const kommentar = document.createElement('input');
      kommentar.type = 'text';
      kommentar.placeholder = 'Kommentar (optional)';
      kommentar.setAttribute('aria-label', 'Kommentar');
      felder.append(kommentar, wertFeld);
      li.append(zeit, felder);
      liste.insertBefore(li, neu);
      wertFeld.focus();
      const fertig = () => {
        const wert = wertFeld.value.trim();
        if (!wert) { li.remove(); return; }
        const zeile = document.createElement('li');
        zeile.innerHTML = '<span class="zeit"></span><span class="was"></span><span class="kcal"></span>';
        zeile.querySelector('.zeit').textContent = zeit.textContent;
        zeile.querySelector('.was').textContent = kommentar.value.trim() || 'gerade erfasst';
        zeile.querySelector('.kcal').textContent = wert;
        liste.insertBefore(zeile, li);
        li.remove();
      };
      const tasten = (e, feld) => {
        if (e.key === 'Escape') { li.remove(); return; }
        if (e.key === 'Enter') { if (feld === wertFeld && !kommentar.value) { kommentar.focus(); return; } fertig(); }
      };
      wertFeld.addEventListener('keydown', (e) => tasten(e, wertFeld));
      kommentar.addEventListener('keydown', (e) => tasten(e, kommentar));
      [wertFeld, kommentar].forEach((f) => f.addEventListener('blur', () => setTimeout(() => {
        if (!li.isConnected) return;
        if (document.activeElement && li.contains(document.activeElement)) return;
        fertig();
      }, 130)));
    });
  }

  zeichnen();
})();
