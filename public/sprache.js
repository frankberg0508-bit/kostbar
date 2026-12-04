// Sprache in der Android-App: Eingabe über die native Android-Spracherkennung, Ausgabe über den
// Kostbar-Server (Microsoft Edge TTS oder VoiceStudio). Im Browser bleibt beides aus — es gibt
// bewusst keinen Web-Speech-Rückfall, damit die Funktion nur dort erscheint, wo sie funktioniert.
const SPRACH_TEXT_MAX = 2000;
const SPRACHE = 'de-DE';
// Protokoll für logcat und Browserkonsole: sagt genau, an welcher Stelle Sprache scheitert.
const melden = (...teile) => {
  const text = teile.map(t => (typeof t === 'string' ? t : JSON.stringify(t))).join(' ');
  try { console.log('[kostbar-sprache]', text); } catch { /* keine Konsole */ }
  // In der App landet jeder Schritt zusätzlich in der Statuszeile unterm Orb.
  try { globalThis.__kostbarSpur?.(text); } catch { /* egal */ }
};

// Nur Capacitor auf Android. Gibt das Plugin-Objekt oder null zurück.
export function sprachApp() {
  const capacitor = globalThis.window?.Capacitor;
  if (!capacitor || typeof capacitor.isNativePlatform !== 'function' || !capacitor.isNativePlatform()) return null;
  if (typeof capacitor.getPlatform === 'function' && capacitor.getPlatform() !== 'android') return null;
  const erkennung = capacitor.Plugins?.SpeechRecognition;
  return typeof erkennung?.start === 'function' ? erkennung : null;
}

// Die Plugin-Fehler kommen auf Englisch aus Android; hier werden die häufigen Fälle verständlich.
export function sprachFehlerText(fehler) {
  const roh = String(fehler?.message ?? fehler ?? '').trim();
  if (/permission|insufficient/i.test(roh)) return 'Kostbar darf das Mikrofon nicht nutzen. Bitte in den Android-Einstellungen erlauben.';
  if (/no match|no speech|speech timeout|no input|didn.t understand|didnt understand/i.test(roh)) return 'Ich habe nichts verstanden. Bitte noch einmal sprechen.';
  if (/network/i.test(roh)) return 'Die Spracherkennung braucht gerade eine Internetverbindung.';
  if (/busy/i.test(roh)) return 'Die Spracherkennung ist noch beschäftigt. Bitte kurz warten.';
  if (/not available|unavailable/i.test(roh)) return 'Auf diesem Gerät ist keine Spracherkennung eingerichtet.';
  return roh ? `Spracheingabe hat nicht geklappt: ${roh}` : 'Spracheingabe hat nicht geklappt.';
}

// Vor dem ersten Zuhören: Gerät prüfen und Mikrofonfreigabe abfragen.
export async function sprachBereit(erkennung) {
  const verfuegbar = await erkennung.available();
  melden('available', JSON.stringify(verfuegbar));
  const { available } = verfuegbar;
  if (!available) throw new Error('Auf diesem Gerät ist keine Spracherkennung eingerichtet.');
  let status = await erkennung.checkPermissions?.();
  melden('permissions', JSON.stringify(status));
  if (status?.speechRecognition !== 'granted') status = await erkennung.requestPermissions();
  melden('permissions nach Anfrage', JSON.stringify(status));
  if (status?.speechRecognition !== 'granted') throw new Error('Ohne Mikrofon-Freigabe geht keine Spracheingabe.');
}

// Ein Druck kann mehrere Android-Erkennungsrunden umfassen. Nur Loslassen
// schließt den Druck ab. Ergebnisse und Timer gehören jeweils ihrer eigenen Runde.
const aufnahmen = new WeakMap();
let naechsteRecognitionId = 0;
const STOP_FALLBACK_MS = 900;
const NEUSTART_MS = 250;

export function sprachAufnahme(erkennung) {
  const vorher = aufnahmen.get(erkennung);
  const segmente = [];
  const abmelden = [];
  let runde = null;
  let stopAngefordert = false;
  let erledigt = false;
  let wiederholungen = 0;
  let zeitgeber = null;
  let aufloesen;
  let ablehnen;
  const ergebnis = new Promise((res, rej) => { aufloesen = res; ablehnen = rej; });
  const besterTreffer = daten => String(daten?.matches?.[0] ?? '').trim();
  const anhaengen = text => { if (text) segmente.push(text); };

  const abschliessen = (fehler = new Error('no match')) => {
    if (erledigt) return;
    erledigt = true;
    clearTimeout(zeitgeber);
    anhaengen(runde?.teil);
    const text = segmente.join(' ');
    melden('aufnahme ende', { segmente: segmente.length });
    if (text) aufloesen(text);
    else ablehnen(fehler);
  };
  const aktuelleRunde = daten => runde && (
    daten?.recognitionId === undefined || daten.recognitionId === runde.id
  );
  const teilErgebnis = daten => {
    if (!aktuelleRunde(daten) || erledigt) return;
    const text = besterTreffer(daten);
    if (text && text !== runde.letztesSegment) runde.teil = text;
  };
  const segmentErgebnis = daten => {
    if (!aktuelleRunde(daten) || erledigt) return;
    const text = besterTreffer(daten);
    if (!text) return;
    anhaengen(text);
    runde.letztesSegment = text;
    runde.teil = '';
  };
  const rundenEnde = daten => {
    if (!aktuelleRunde(daten) || erledigt) return;
    const final = besterTreffer(daten);
    anhaengen(final || runde.teil);
    runde = null;
    const code = daten?.code;
    const keineSprache = code === 6 || code === 7;
    const fehler = code !== undefined && !keineSprache
      ? new Error(daten.message ?? `Android-Spracherkennung (Fehler ${code})`)
      : undefined;
    if (stopAngefordert) { abschliessen(fehler); return; }
    if (code === 11 || code === 8) {
      // Ein vorübergehend getrennter oder belegter Dienst braucht Zeit zur Erholung.
      if (wiederholungen < 2) {
        wiederholungen += 1;
        zeitgeber = setTimeout(rundeStarten, NEUSTART_MS);
      } else {
        abschliessen(fehler);
      }
    } else if (fehler) {
      abschliessen(fehler);
    } else {
      wiederholungen = 0;
      rundeStarten();
    }
  };
  const rundeStarten = async () => {
    if (stopAngefordert || erledigt) return;
    const id = ++naechsteRecognitionId;
    runde = { id, teil: '', letztesSegment: '' };
    try {
      const direkt = await erkennung.start({
        language: SPRACHE, maxResults: 1, partialResults: true, popup: false,
        prompt: 'Was hast du gegessen?', allowForSilence: 8000, recognitionId: id,
      });
      // Kompatibilität mit Plugin-Versionen, die fertigen Text über start() liefern.
      if (besterTreffer(direkt)) rundenEnde({ ...direkt, recognitionId: id });
    } catch (fehler) {
      if (runde?.id === id) abschliessen(fehler);
    }
  };
  const stoppen = () => {
    if (stopAngefordert || erledigt) return;
    stopAngefordert = true;
    clearTimeout(zeitgeber);
    if (!runde) { abschliessen(); return; }
    zeitgeber = setTimeout(abschliessen, STOP_FALLBACK_MS);
    return erkennung.stop?.({ recognitionId: runde.id });
  };
  const lauf = { stoppen, fertig: null };
  lauf.fertig = (async () => {
    try {
      // Bei einem neuen Druck kann der vorige noch ein letztes Ergebnis liefern.
      // Beide dürfen dabei weder Listener noch den nativen Erkenner gleichzeitig benutzen.
      await vorher?.fertig.catch(() => {});
      if (!erledigt && typeof erkennung.addListener === 'function') {
        for (const [event, listener] of [
          ['segmentResults', segmentErgebnis],
          ['partialResults', teilErgebnis],
          ['recognitionEnd', rundenEnde],
          ['endOfSegmentedSession', daten => {
            if (daten?.recognitionId === undefined) rundenEnde(daten);
          }],
        ]) {
          abmelden.push(await erkennung.addListener(event, listener));
          if (erledigt) break;
        }
      }
      rundeStarten();
      return await ergebnis;
    } catch (fehler) {
      abschliessen(fehler);
      return await ergebnis;
    } finally {
      for (const h of abmelden) { try { await h?.remove?.(); } catch { /* bereits entfernt */ } }
      if (aufnahmen.get(erkennung) === lauf) aufnahmen.delete(erkennung);
    }
  })();
  // Loslassen kann vor Abschluss der asynchronen Listener-Anmeldung passieren.
  ergebnis.catch(() => {});
  aufnahmen.set(erkennung, lauf);
  melden('aufnahme start');
  return lauf.fertig;
}

export function sprachAufnahmeStoppen(erkennung, { frist = 250 } = {}) {
  let lauf;
  try {
    const aufnahme = aufnahmen.get(erkennung);
    lauf = aufnahme ? aufnahme.stoppen() : erkennung?.stop?.();
  } catch { /* Ein synchroner Plugin-Fehler darf den Aufrufer nicht blockieren. */ }
  if (!lauf) return Promise.resolve();
  let fristUhr;
  const stop = Promise.resolve(lauf).catch(() => {});
  const fristWarten = new Promise(fertig => { fristUhr = setTimeout(fertig, frist); });
  return Promise.race([stop, fristWarten]).finally(() => clearTimeout(fristUhr));
}

// Eine Ausgabe zur Zeit: Ein neues Vorlesen stoppt die laufende Wiedergabe. Der Audiopuffer wird
// nach dem Abspielen freigegeben; onEnde läuft bei Ende, Stopp und Fehler genau einmal.
export function sprachAusgabe() {
  let stand = null;
  let lauf = 0;
  // Ein Context für alle Wiedergaben. Der Analyser liest den echten Ton, damit der
  // Mund der Kugel mitläuft statt stumpf auf und zu zu klappen.
  let ctx = null;
  let pegelTakt = null;
  const beenden = (fehler = null) => {
    if (!stand) return;
    const alt = stand;
    stand = null;
    if (pegelTakt !== null) { cancelAnimationFrame(pegelTakt); pegelTakt = null; }
    alt.onPegel?.(0);
    try { alt.audio.pause(); } catch { /* schon zu */ }
    try { alt.audio.src = ''; } catch { /* egal */ }
    try { alt.quelle?.disconnect(); } catch { /* schon weg */ }
    URL.revokeObjectURL(alt.url);
    alt.fertig?.(fehler);
    // Bei Stopp oder Fehler endet die ganze Runde; beim normalen Satzende
    // entscheidet die Satzschleife, ob noch etwas folgt.
    if (alt.onEnde && (fehler || alt.ich !== lauf)) alt.onEnde(fehler);
  };
  // Stopp zählt als neue Runde: eine noch laufende Anfrage darf danach nichts mehr abspielen.
  const stoppen = () => { lauf += 1; beenden(); };
  const laeuft = () => Boolean(stand);
  // Ein Satz pro Anfrage: Der erste Ton startet, sobald der erste Satz gerendert ist,
  // der naechste Satz rendert waehrenddessen. Bei Klonstimmen spart das die Wartezeit.
  const satzZerlegen = (text) => {
    const ganz = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, SPRACH_TEXT_MAX);
    if (!ganz) return [];
    const grob = ganz.split(/(?<=[.!?…])\s+/).filter(Boolean);
    const teile = [];
    for (const satz of grob) {
      if (satz.length <= 240) { teile.push(satz); continue; }
      let rest = satz;
      while (rest.length > 240) {
        let schnitt = rest.lastIndexOf(',', 240);
        if (schnitt < 80) schnitt = rest.lastIndexOf(' ', 240);
        if (schnitt < 40) schnitt = 240;
        teile.push(rest.slice(0, schnitt + 1).trim());
        rest = rest.slice(schnitt + 1).trim();
      }
      if (rest) teile.push(rest);
    }
    return teile.filter(Boolean);
  };
  const anfrageSatz = async (text, anbieterWahl, stimme, onStimmeAbgelehnt) => {
    const anfrage = (mitStimme) => fetch('/api/sprache', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(mitStimme
        ? { text, anbieter: anbieterWahl, stimme: mitStimme }
        : { text, anbieter: anbieterWahl }),
    });
    let antwort = await anfrage(stimme);
    let fehlerDaten = null;
    // Eine alte oder unbekannte Stimme soll das Vorlesen nicht blockieren: einmal ohne
    // Stimmenwunsch wiederholen, dann gilt der Serverstandard.
    if (antwort.status === 400 && stimme) {
      fehlerDaten = await antwort.json().catch(() => ({}));
      if (/Unbekannte Stimme/i.test(String(fehlerDaten.error ?? ''))) {
        melden('tts stimme abgelehnt, nehme Standard', anbieterWahl, stimme);
        try { onStimmeAbgelehnt?.(stimme, anbieterWahl); } catch { /* egal */ }
        antwort = await anfrage(null);
        fehlerDaten = null;
      }
    }
    if (!antwort.ok) {
      const daten = fehlerDaten ?? await antwort.json().catch(() => ({}));
      melden('tts fehler', antwort.status, daten.error ?? '');
      throw Object.assign(new Error(daten.error || 'Vorlesen ist gerade nicht möglich.'), { status: antwort.status });
    }
    return antwort.blob();
  };
  const abspielen = async (blob, onStart, onPegel, ich, onEnde = null) => {
    // start loest aus, sobald play() angenommen hat oder die Runde vorher endet;
    // ende erst, wenn der Satz wirklich durch ist. So kann spielen nach dem Start
    // zurueckkehren und die naechsten Saetze im Hintergrund weiterlaufen.
    const start = Promise.withResolvers();
    const ende = Promise.withResolvers();
    if (ich !== lauf) { start.resolve(); ende.resolve(); return { start: start.promise, ende: ende.promise }; }
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    let erledigt = false;
    const eintrag = {
      audio, url, onPegel, onEnde, ich, quelle: null,
      fertig: (fehler = null) => {
        if (erledigt) return;
        erledigt = true;
        start.resolve();
        if (fehler) ende.reject(fehler); else ende.resolve();
      },
    };
    stand = eintrag;
    if (onPegel) {
      try {
        ctx = ctx || new AudioContext();
        if (ctx.state === 'suspended') await ctx.resume();
        if (stand !== eintrag) { start.resolve(); return { start: start.promise, ende: ende.promise }; }
        const quelle = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.55;
        quelle.connect(analyser);
        analyser.connect(ctx.destination);
        eintrag.quelle = quelle;
        const zeit = new Float32Array(analyser.fftSize);
        const freq = new Uint8Array(analyser.frequencyBinCount);
        const takt = () => {
          if (stand !== eintrag) return;
          analyser.getFloatTimeDomainData(zeit);
          let quadrat = 0;
          for (let i = 0; i < zeit.length; i += 1) quadrat += zeit[i] * zeit[i];
          const rms = Math.sqrt(quadrat / zeit.length);
          let ziel = 0;
          if (rms >= 0.010) {
            analyser.getByteFrequencyData(freq);
            const binHz = ctx.sampleRate / analyser.fftSize;
            const von = Math.max(1, Math.floor(120 / binHz));
            const bis = Math.min(freq.length - 1, Math.ceil(3400 / binHz));
            let band = 0;
            for (let i = von; i <= bis; i += 1) band += freq[i];
            const stimme = Math.min(1, Math.max(0, (band / (bis - von + 1) - 30) / 120));
            const staerke = Math.min(1, Math.max(0, (rms - 0.010) / 0.17));
            ziel = Math.min(1, Math.pow(staerke, 0.7) * (0.85 + stimme * 0.15));
          }
          onPegel(ziel);
          pegelTakt = requestAnimationFrame(takt);
        };
        pegelTakt = requestAnimationFrame(takt);
      } catch { /* ohne Pegel spielt es trotzdem */ }
    }
    if (stand !== eintrag) { start.resolve(); return { start: start.promise, ende: ende.promise }; }
    audio.addEventListener('ended', () => { if (stand === eintrag) beenden(); });
    audio.addEventListener('error', () => {
      if (stand === eintrag) beenden(new Error('Die Audioausgabe ist fehlgeschlagen.'));
    });
    audio.play().then(() => {
      if (stand !== eintrag) { start.resolve(); return; }
      onStart?.();
      start.resolve();
      melden('tts laeuft', blob.size, 'bytes');
    }).catch((fehler) => {
      if (stand !== eintrag) { start.resolve(); return; }
      melden('tts play fehlgeschlagen', fehler?.name, fehler?.message);
      beenden(fehler);
    });
    return { start: start.promise, ende: ende.promise };
  };
  const spielen = async (text, { anbieter = 'edge', stimme = null, onStart = null, onEnde = null, onPegel = null, onStimmeAbgelehnt = null } = {}) => {
    const teile = satzZerlegen(text);
    if (!teile.length) throw new Error('Kein Text zum Vorlesen');
    // Ohne Auswahl gilt Edge. Der Anbieter gehoert bei jeder Anfrage mit, damit ein
    // alter Stimmenwunsch nie versehentlich beim anderen Dienst landet.
    const anbieterWahl = String(anbieter ?? '').trim() || 'edge';
    stoppen();
    const ich = lauf;
    const ersteBlob = await anfrageSatz(teile[0], anbieterWahl, stimme, onStimmeAbgelehnt);
    if (ich !== lauf) return;
    let naechste = teile.length > 1
      ? anfrageSatz(teile[1], anbieterWahl, stimme, onStimmeAbgelehnt)
      : null;
    const erster = await abspielen(ersteBlob, onStart, onPegel, ich, onEnde);
    await erster.start;
    // Der erste Satz laeuft; die restlichen werden waehrenddessen gerendert.
    void (async () => {
      let laufend = erster;
      let index = 0;
      try {
        while (true) {
          await laufend.ende;
          if (ich !== lauf) return;
          if (index + 1 >= teile.length) { onEnde?.(null); return; }
          const blob = await naechste;
          if (ich !== lauf) return;
          index += 1;
          naechste = index + 1 < teile.length
            ? anfrageSatz(teile[index + 1], anbieterWahl, stimme, onStimmeAbgelehnt)
            : null;
          laufend = await abspielen(blob, null, onPegel, ich, onEnde);
          await laufend.start;
        }
      } catch (fehler) {
        if (ich !== lauf) return;
        onEnde?.(fehler);
      }
    })();
  };
  return { spielen, stoppen, laeuft };
}

export const ausgabe = sprachAusgabe();
