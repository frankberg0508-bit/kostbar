// Agent-Loop: Modell fragen, Werkzeuge ausführen, Ergebnis zurückgeben, bis keine Werkzeuge mehr kommen.
import { HttpError } from '../recipes.js';
import { getDayOverview } from '../day-overview.js';
import { getProfile } from '../person.js';
import { personaLesen, personaHash } from '../persona.js';
import { limitReservieren } from '../chat-limit.js';
import { chatSpeichern, chatVerlauf } from '../chat-db.js';
import { medienSpeichern } from '../medien.js';
import { eingangBild } from './eingang.js';
import { chatBilderLesen } from './bilder.js';
import { systemAuftrag, systemFest, lageJetzt } from './prompt.js';
import { sessionLesen, sessionSchreiben, sessionLoeschen, verdichtungLesen, verdichtungSchreiben } from './session.js';
import { sollVerdichten, verdichten, promptGroesse, VERDICHTUNG_LETZTE } from './verdichtung.js';
import { TOOLS, werkzeuge } from './tools.js';
import { agentConfig } from './config.js';
import { claudeVerfuegbar, claudeAntwort } from './claude.js';
import { sammlungLeeren, sammlungLesen } from './sammel.js';
import { settingsLesen } from '../settings.js';
import { direktAusfuehren, quittungsBlock, DIRECT_SETTING } from './eintrag.js';

const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
const ROLLEN_TEXT = { fruehstueck: 'Frühstück', mittag: 'Mittagessen', abend: 'Abendessen', snack: 'Snack' };
const KONTEXT_NACHRICHTEN = 80;
const MAX_RUNDEN = 5;
// Claude Code nimmt Bilder bis 5 MB je Content-Block; größere bleiben beim API-Agenten.
const BILD_CLAUDE_MAX = 5 * 1024 * 1024;
const text = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

export async function agentReply(db, body, {
  provider, ctx = {}, fetchImpl = fetch,
  claude = { verfuegbar: claudeVerfuegbar, antwort: claudeAntwort },
} = {}) {
  if (!provider) throw new HttpError(503, 'Kein KI-Dienst eingerichtet — der Chat braucht ein Modell.');
  const b = body && typeof body === 'object' ? body : {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date ?? '')) ? b.date : ctx.today;
  const heute = ctx.today ?? new Date().toISOString().slice(0, 10);
  // Schalter am Konto: Die Anfrage darf ihn ausdrücklich setzen; fehlt das Feld,
  // gilt der gespeicherte UI-Wert des Kontos (dort liegt "foto-direkt").
  const direkt = Object.hasOwn(b, 'direkt')
    ? (b.direkt === true || b.direkt === '1' || b.direkt === 'true')
    : (() => {
      const ui = settingsLesen(db, 'ui', {});
      return Boolean(ui && typeof ui === 'object' && ui[DIRECT_SETTING] === '1');
    })();
  const verlauf = (Array.isArray(b.messages) ? b.messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 2000) }));
  if (!verlauf.length) throw new HttpError(400, 'Bitte zuerst eine Nachricht schreiben');
  const letzte = [...verlauf].reverse().find((m) => m.role === 'user');

  const konfig = agentConfig(db, ctx.pfade);
  // profil_lesen bleibt immer verfügbar; die übrigen Flags entfernen Datenquellen und Werkzeuge.
  let werkzeugeAktiv = [...new Set([...konfig.werkzeuge, 'profil_lesen'])]
    .filter((w) => !(w === 'web_suchen' && konfig.web === false))
    .filter((w) => !(w === 'vorrat_lesen' && konfig.vorrat === false))
    .filter((w) => !(w === 'vorrat_aendern' && konfig.vorrat === false))
    .filter((w) => !(w === 'einkauf_aendern' && konfig.einkauf === false));
  // Ohne Schalter gibt es auch keinen Schreibweg für die KI.
  if (!direkt) werkzeugeAktiv = werkzeugeAktiv.filter((w) => w !== 'eintrag_vorschlagen');

  // Fehlerhafte Anhänge einzeln melden; Text und gültige Bilder bleiben nutzbar.
  const upload = konfig.bild !== false ? chatBilderLesen(b) : { bilder: [], hinweise: [], explizit: false };
  const bilder = upload.bilder.map(({ puffer, ...bild }) => ({
    ...bild, datei: medienSpeichern(puffer, bild.typ, ctx.pfade),
  }));
  // Nur ohne Upload auf den Eingang zurückfallen, nie statt eines abgewiesenen Fotos.
  if (konfig.bild !== false && !upload.explizit) {
    const eingang = eingangBild(ctx.pfade);
    if (eingang) bilder.push({ ...eingang, datei: `eingang/${eingang.datei}` });
  }
  const bildVermerk = bilder.filter(bild => bild.datei).map(bild => ` [Bild: ${bild.datei}]`).join('');

  const day = getDayOverview(db, { date }, ctx);
  const gegessen = new Set(day.entries.map((e) => e.role));
  const lage = { day, fehlt: ROLLEN.filter((r) => !gegessen.has(r)) };
  // Nur im Direktmodus bekommt das Modell die vorhandenen Einträge des gewählten Tages.
  const eintraege = direkt ? day.entries.slice(0, 20).map((e) =>
    `${ROLLEN_TEXT[e.role] ?? e.role} „${e.title}“ (${e.amount} ${e.unit}${e.kcal != null ? `, ${Math.round(e.kcal)} kcal` : ''})`
  ).join('; ') : '';
  const profil = getProfile(db, ctx.userId);
  const persona = personaLesen(db);
  const personaWert = personaHash(persona);

  const historie = konfig.verlauf === false ? [] : chatVerlauf(KONTEXT_NACHRICHTEN, ctx.pfade)
    .map((n) => ({ role: n.rolle === 'user' ? 'user' : 'assistant', content: String(n.text ?? '').slice(0, 2000) }));
  const kontext = historie.length && historie[historie.length - 1].content === letzte.content
    ? historie : [...historie, letzte];
  const nachrichten = [
    { role: 'system', content: systemAuftrag({ lage, profil, persona, bild: bilder.length > 0, direkt, eintraege }) },
    ...kontext,
  ];
  if (bilder.length) {
    const stelle = nachrichten.length - 1;
    nachrichten[stelle] = { ...nachrichten[stelle], images: bilder.map(bild => bild.base64) };
  }

  const reservierung = limitReservieren(db, heute);
  const karten = [];
  const vorratLog = { vorrat: [], einkauf: [] };
  const notizLog = [];

  // Claude Code übernimmt Text- und Bildrunden: das SDK nimmt Bildblöcke im Prompt an.
  // Nur Bilder über 5 MB bleiben beim API-Agenten, der Vision direkt mitschickt.
  const claudeBilder = bilder.map(({ base64, typ }) => ({ base64, typ }));
  if (claude.verfuegbar() && ctx.pfade?.ordner && bilder.every(bild => bild.bytes <= BILD_CLAUDE_MAX)) {
    sammlungLeeren(ctx);
    let session = konfig.verlauf === false ? null : sessionLesen(ctx.pfade);
    // Eine geänderte Persona darf nicht in einer alten resume-Session weiterleben.
    if (session?.personaHash && session.personaHash !== personaWert) {
      sessionLoeschen(ctx.pfade);
      session = null;
    }
    let verdichtung = konfig.verlauf === false ? '' : verdichtungLesen(ctx.pfade);
    let verdichtetJetzt = null;
    const verlaufText = [...historie.slice(-12), letzte]
      .map((n) => `${n.role === 'user' ? 'Nutzer' : 'Assistent'}: ${n.content}`)
      .join('\n');
    const lageText = lageJetzt({ lage, bild: bilder.length > 0, direkt, eintraege });
    let festText = systemFest({ profil, persona, verdichtung, direkt });
    let frageOhneSession = [
      festText,
      `Bisheriges Gespräch:\n${verlaufText || '(noch keins)'}`,
      `Aktuelle Lage:\n${lageText}`,
      'Antworte auf die letzte Nachricht.',
    ].filter(Boolean).join('\n\n');

    // Für die Schätzung zählt der ganze Verlauf; die Session trägt ihn ohnehin mit.
    const alle = konfig.verlauf === false ? [] : chatVerlauf(1000, ctx.pfade)
      .map((n) => ({ role: n.rolle === 'user' ? 'user' : 'assistant', content: String(n.text ?? '').slice(0, 2000) }));
    const historieAlle = alle.length && alle[alle.length - 1].content === letzte.content ? alle : [...alle, letzte];
    // Nach einer Verdichtung trägt die Sitzung nur die Zusammenfassung, die sechs
    // behaltenen Nachrichten und alles Neue — nicht den ganzen chat.db-Verlauf.
    const effektiv = session?.verdichtet?.anzahl
      ? historieAlle.slice(Math.max(0, Number(session.verdichtet.anzahl) - VERDICHTUNG_LETZTE))
      : historieAlle;
    const messText = [
      festText,
      `Bisheriges Gespräch:\n${effektiv.map((n) => `${n.role === 'user' ? 'Nutzer' : 'Assistent'}: ${n.content}`).join('\n') || '(noch keins)'}`,
      `Aktuelle Lage:\n${lageText}`,
      'Antworte auf die letzte Nachricht.',
    ].filter(Boolean).join('\n\n');
    const vorher = promptGroesse(messText);

    if (konfig.verlauf !== false && sollVerdichten({ historie: historieAlle, promptText: messText, session })) {
      const summe = await verdichten({ historie: historieAlle, alt: verdichtung, session, provider, fetchImpl, modell: konfig.modell });
      if (summe && verdichtungSchreiben(ctx.pfade, summe.text)) {
        verdichtung = summe.text;
        sessionLoeschen(ctx.pfade);
        session = null;
        verdichtetJetzt = { anzahl: historieAlle.length, am: new Date().toISOString() };
        festText = systemFest({ profil, persona, verdichtung, direkt });
        const letzte6 = historieAlle.slice(-6)
          .map((n) => `${n.role === 'user' ? 'Nutzer' : 'Assistent'}: ${n.content}`)
          .join('\n');
        frageOhneSession = [
          festText,
          `Bisheriges Gespräch:\n${letzte6 || '(noch keins)'}`,
          `Aktuelle Lage:\n${lageText}`,
          'Antworte auf die letzte Nachricht.',
        ].filter(Boolean).join('\n\n');
        console.log(`[verdichtung] ${vorher} -> ${promptGroesse(frageOhneSession)} Token (geschätzt), ${historieAlle.length} Nachrichten`);
      } else if (summe) {
        console.error('[verdichtung] Zusammenfassung nicht speicherbar; Sitzung bleibt.');
      } else {
        console.error('[verdichtung] Zusammenfassung fehlgeschlagen; Verlauf bleibt unverdichtet.');
      }
    }

    const mitSession = Boolean(session?.id);
    const frageMitSession = [
      `Nutzer: ${letzte.content}`,
      `Aktuelle Lage:\n${lageText}`,
      'Antworte auf die letzte Nachricht.',
    ].filter(Boolean).join('\n\n');
    const lauf = await claude.antwort({
      frage: mitSession ? frageMitSession : frageOhneSession,
      fallbackFrage: frageOhneSession,
      ctx: { ...ctx, date },
      modell: konfig.modell,
      bilder: claudeBilder,
      sessionId: mitSession ? session.id : null,
      werkzeuge: werkzeugeAktiv,
      maxRunden: konfig.max_runden,
      direkt,
    });
    const claudeText = lauf?.text ?? '';
    if (lauf?.sessionId && konfig.verlauf !== false) {
      sessionSchreiben(ctx.pfade, lauf.sessionId, verdichtetJetzt ?? session?.verdichtet ?? null, personaWert);
    }
    const sammlung = sammlungLesen(ctx);
    const hinweise = [];
    if (sammlung.vorrat.length) hinweise.push(`Vorratskammer aktualisiert (${sammlung.vorrat.length})`);
    if (sammlung.einkauf.length) hinweise.push(`Einkaufsliste aktualisiert (${sammlung.einkauf.length})`);
    if (sammlung.notiz?.length) hinweise.push('Tagesnotiz aktualisiert');
    const direktErgebnis = direkt
      ? direktAusfuehren(db, { ...ctx, date }, sammlung.karten, date)
      : { karten: sammlung.karten, ergebnisse: [] };
    const quittungen = quittungsBlock(direktErgebnis.ergebnisse);
    const endantwort = [`${text(claudeText) || 'Dazu fällt mir gerade nichts ein.'}${hinweise.length ? `\n\n${hinweise.join(' · ')}.` : ''}`, quittungen]
      .filter(Boolean).join('\n\n');
    chatSpeichern(letzte.content + bildVermerk, endantwort, direktErgebnis.karten, ctx.pfade);
    return {
      antwort: endantwort,
      bildHinweise: upload.hinweise,
      karten: direktErgebnis.karten,
      aenderungen: direktErgebnis.ergebnisse,
      stand: { kcal: day.totals?.kcal ?? 0, ziel: day.targets?.kcal ?? 0, fehlt: lage.fehlt },
      vorrat: { vorrat: sammlung.vorrat, einkauf: sammlung.einkauf },
      notiz: sammlung.notiz ?? [],
      rest: Math.max(0, reservierung.rest),
      limit: reservierung.limit,
    };
  }

  const aktiveTools = TOOLS.filter((t) => werkzeugeAktiv.includes(t.function.name));
  const ausfuehren = werkzeuge(db, {
    profil, ctx: { ...ctx, date }, fetchImpl, karten, vorratLog, notizLog, erlaubt: new Set(werkzeugeAktiv), direkt,
  });
  let antwort = '';

  const rufeModell = async () => {
    const antwortHttp = await fetchImpl(provider.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(provider.token ? { authorization: 'Bearer ' + provider.token } : {}) },
      body: JSON.stringify({ model: konfig.modell || provider.model, stream: false, messages: nachrichten, tools: aktiveTools }),
      signal: AbortSignal.timeout(90000),
    }).catch(() => null);
    if (!antwortHttp) throw new HttpError(502, 'Der KI-Dienst ist nicht erreichbar');
    if (!antwortHttp.ok) throw new HttpError(502, 'Der KI-Dienst hat nicht geantwortet (' + antwortHttp.status + ')');
    const daten = await antwortHttp.json().catch(() => null);
    return daten?.message ?? null;
  };

  for (let runde = 0; runde < Math.max(1, Math.min(10, konfig.max_runden || MAX_RUNDEN)); runde += 1) {
    const msg = await rufeModell();
    if (!msg) break;
    if (msg.content) antwort = String(msg.content);
    nachrichten.push(msg);
    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (!calls.length) break;
    for (const call of calls) {
      const name = call?.function?.name;
      const args = call?.function?.arguments;
      let ergebnis;
      try { ergebnis = await ausfuehren(name, args); }
      catch (error) { ergebnis = { fehler: String(error?.message ?? error) }; }
      nachrichten.push({ role: 'tool', tool_name: name, content: JSON.stringify(ergebnis).slice(0, 8000) });
    }
  }

  const hinweise = [];
  if (vorratLog.vorrat.length) hinweise.push(`Vorratskammer aktualisiert (${vorratLog.vorrat.length})`);
  if (vorratLog.einkauf.length) hinweise.push(`Einkaufsliste aktualisiert (${vorratLog.einkauf.length})`);
  if (notizLog.length) hinweise.push(`Tagesnotiz aktualisiert (${notizLog.length})`);
  const direktErgebnis = direkt
    ? direktAusfuehren(db, { ...ctx, date }, karten, date)
    : { karten, ergebnisse: [] };
  const quittungen = quittungsBlock(direktErgebnis.ergebnisse);
  const endantwort = [`${text(antwort) || 'Dazu fällt mir gerade nichts ein.'}${hinweise.length ? `\n\n${hinweise.join(' · ')}.` : ''}`, quittungen]
    .filter(Boolean).join('\n\n');

  chatSpeichern(letzte.content + bildVermerk, endantwort, direktErgebnis.karten, ctx.pfade);
  return {
    antwort: endantwort,
    bildHinweise: upload.hinweise,
    karten: direktErgebnis.karten,
    aenderungen: direktErgebnis.ergebnisse,
    stand: { kcal: day.totals?.kcal ?? 0, ziel: day.targets?.kcal ?? 0, fehlt: lage.fehlt },
    vorrat: vorratLog,
    notiz: notizLog,
    rest: Math.max(0, reservierung.rest),
    limit: reservierung.limit,
  };
}
