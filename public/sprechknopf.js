// Reines Push-to-talk: Halten startet eine Aufnahme, Loslassen beendet sie.
// Kein Toggle und kein Hybrid. Das Flag `aktiv` ist die einzige Erlaubnis für stop():
// Es wird erst gesetzt, nachdem unser start() wirklich aufgerufen wurde.
export function sprechKnopf({
  erkennung,
  bereit = async () => {},
  aufnahme,
  stoppen,
} = {}) {
  if (typeof aufnahme !== 'function' || typeof stoppen !== 'function') {
    throw new TypeError('sprechKnopf braucht aufnahme und stoppen');
  }
  let anfrage = 0;
  let aufnahmeLauf = null;
  let aktiv = false;
  const stoppenSicher = () => {
    try { stoppen(erkennung); } catch { /* Plugin-Fehler darf PTT nicht blockieren */ }
  };

  const starten = async () => {
    if (!erkennung || aufnahmeLauf) return { gestartet: false };
    const meine = ++anfrage;
    try {
      await bereit();
    } catch (fehler) {
      // Auch nach dem Loslassen bleibt die Ursache sichtbar: kein stiller Abbruch.
      if (meine !== anfrage) return { gestartet: false, abgebrochen: true, fehler };
      return { gestartet: false, fehler };
    }
    // Während der Freigabe losgelassen oder Gesprächsmodus geschlossen: nicht starten.
    if (meine !== anfrage) return { gestartet: false, abgebrochen: true };
    let lauf;
    try { lauf = aufnahme(erkennung); }
    catch (fehler) { return { gestartet: false, fehler }; }
    if (!lauf || typeof lauf.then !== 'function') {
      return { gestartet: false, fehler: new Error('Aufnahme hat kein Ergebnis geliefert.') };
    }
    aufnahmeLauf = lauf;
    aktiv = true;
    // Das Ergebnis bleibt bis zum Loslassen in aufnahmeLauf; nur der Aufnahmezustand endet.
    const fertig = () => { if (aufnahmeLauf === lauf) aktiv = false; };
    lauf.then(fertig, fertig);
    lauf.catch(() => {});
    return { gestartet: true, lauf };
  };

  const beenden = () => {
    const lauf = aufnahmeLauf;
    if (!lauf) {
      // Noch nicht gestartet: Start verwerfen, aber nichts stoppen.
      anfrage += 1;
      aktiv = false;
      return null;
    }
    const warAktiv = aktiv;
    aufnahmeLauf = null;
    aktiv = false;
    anfrage += 1;
    if (warAktiv) stoppenSicher();
    return lauf;
  };

  const abbrechen = () => {
    const lauf = aufnahmeLauf;
    const warAktiv = aktiv;
    aufnahmeLauf = null;
    aktiv = false;
    anfrage += 1;
    if (warAktiv) stoppenSicher();
    return lauf;
  };

  return {
    starten,
    beenden,
    abbrechen,
    istAktiv: () => aktiv,
    hatAufnahme: () => Boolean(aufnahmeLauf),
  };
}
