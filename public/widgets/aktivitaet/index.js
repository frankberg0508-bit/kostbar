import { widgetKarte, wochenStart, wochenSonntag, wochenTage } from '../../components/widgetkarte/index.js?v=20261201-2';

const heuteIso = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const tageZurueck = (iso, tage) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - tage);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const zahl = (n) => Number(n || 0).toLocaleString('de-DE');

// Schritte direkt vom Gerät, sonst vom Server. Gibt null zurück, wenn beides
// gerade nicht antwortet — dann bleibt der zuletzt angezeigte Wert stehen.
async function schritteLesen(ctx) {
  const health = globalThis.__kostbarAndroid?.health;
  if (health?.readSteps && ctx.healthAn?.('schritte') !== false) {
    try {
      const antwort = await health.readSteps(ctx.date);
      const vomGeraet = Math.max(0, Math.round(Number(antwort?.steps) || 0));
      // Ein Gerätewert von 0 heißt oft nur „keine Daten". Dann gilt der Eintrag
      // auf dem Server weiter, statt die Kachel auf 0 zu setzen.
      if (antwort?.granted && vomGeraet > 0 && ctx.healthAn?.('schritte') !== false) return vomGeraet;
    } catch { /* Health nicht verfügbar: Server fragen */ }
  }
  try {
    const liste = await ctx.api(`/schritte?von=${encodeURIComponent(ctx.date)}&bis=${encodeURIComponent(ctx.date)}`);
    const eintrag = Array.isArray(liste) ? liste.find((x) => String(x.date) === ctx.date) : null;
    // Kein Eintrag heißt „nichts erfasst", nicht 0 Schritte.
    return eintrag ? Math.max(0, Math.round(Number(eintrag.steps) || 0)) : null;
  } catch { return null; }
}

// Aktivität: Schritte, erreicht, fehlen — Fußzeile nennt die Quelle.
export const widget = {
  id: 'aktivitaet', titel: 'Aktivität', standardAn: true, breite: 'halb',
  oeffnen: (ctx) => ctx.oeffnen('aktivitaet'),
  render(ctx) {
    const { el } = ctx;
    const bewegung = ctx.model?.raw?.bewegung ?? null;
    // Ohne Eintrag für heute liefert der Server 0 als Platzhalter (hatEintrag false).
    // Der große Wert bleibt dann ein Strich, statt 0 Schritte zu behaupten.
    const roh = bewegung?.hatEintrag === false ? NaN : Number(bewegung?.schritte);
    let schritte = Number.isFinite(roh) ? Math.max(0, Math.round(roh)) : null;
    let ziel = 10000;
    let quelle = schritte != null ? 'vom Health Connect' : '';
    // Der Gerätewert (Health Connect) ist ein echter Messwert, kein Platzhalter.
    let geraetewert = false;

    const karte = widgetKarte(el, { titel: 'Aktivität', wert: '–', einheit: 'Schritte', chipKlick: () => ctx.ziel?.('aktivitaet') });

    function zeichnen() {
      karte.setChip(ziel ? `Ziel ${zahl(ziel)}` : '');
      if (schritte == null) {
        karte.setWert('–', 'Schritte');
        karte.setWerte([[zahl(ziel), 'Ziel'], ['—', 'erreicht'], ['—', 'fehlen']]);
        karte.setFuss('kein Eintrag an diesem Tag');
        return;
      }
      const anteil = ziel ? Math.min(1, schritte / ziel) : 0;
      karte.setWert(zahl(schritte), 'Schritte');
      karte.setWerte([
        [`${Math.round(anteil * 100)} %`, 'erreicht'],
        [zahl(Math.max(0, ziel - schritte)), 'fehlen'],
      ]);
      karte.setFuss(quelle || 'vom Health Connect');
    }
    zeichnen();

    ctx.api('/profile').then((p) => {
      const roh = Number(p?.goals?.target_steps);
      if (Number.isFinite(roh) && roh >= 1000) { ziel = Math.round(roh); zeichnen(); }
    }).catch(() => {});

    // Verlauf der Kalenderwoche: Montag bis Sonntag. Fehlende Tage bleiben Lücken,
    // damit die Kachel immer dieselbe Woche zeigt und nicht rollierend sieben Tage.
    const montag = wochenStart(ctx.date);
    const sonntag = wochenSonntag(ctx.date);
    ctx.api(`/schritte?von=${encodeURIComponent(montag)}&bis=${encodeURIComponent(sonntag)}`)
      .then((liste) => {
        const reihe = Array.isArray(liste) ? liste : [];
        const nachTag = new Map(reihe.map((x) => [String(x.date), Number(x.steps) || 0]));
        const kurve = wochenTage(ctx.date).map((tag) => (nachTag.has(tag) ? nachTag.get(tag) : null));
        karte.setVerlauf(kurve);
        // Heute bleibt heute: ohne eigenen Eintrag (und ohne Gerätewert) steht ein
        // Strich da, statt 0 Schritte zu behaupten.
        const heuteEintrag = reihe.find((x) => String(x.date) === ctx.date);
        if (!heuteEintrag && !geraetewert && schritte != null) {
          schritte = null;
          quelle = '';
          zeichnen();
        }
        if (heuteEintrag?.note) quelle = heuteEintrag.note;
      })
      .catch(() => {});

    // Eigenständige Auffrischung: Die Kachel liest die Schritte selbst nach, statt auf
    // einen Neuaufbau der Heute-Ansicht zu warten. Nur für den heutigen Tag sinnvoll.
    if (ctx.date === heuteIso()) {
      let laeuft = false;
      const auffrischen = async () => {
        if (laeuft || !karte.box.isConnected) return;
        laeuft = true;
        try {
          const neu = await schritteLesen(ctx);
          // Auch der Wechsel von „nichts erfasst" (Strich) auf einen echten
          // Gerätewert von 0 muss auf der Kachel ankommen.
          if (neu !== null && neu !== schritte) {
            schritte = neu;
            geraetewert = true;
            zeichnen();
          }
        } finally { laeuft = false; }
      };
      const takt = setInterval(() => {
        if (!karte.box.isConnected) { clearInterval(takt); return; }
        if (!document.hidden) auffrischen();
      }, 30000);
      const beiSichtbar = () => {
        if (!karte.box.isConnected) { document.removeEventListener('visibilitychange', beiSichtbar); return; }
        if (!document.hidden) auffrischen();
      };
      document.addEventListener('visibilitychange', beiSichtbar);
      setTimeout(auffrischen, 1500);
    }

    return karte.box;
  },
};
