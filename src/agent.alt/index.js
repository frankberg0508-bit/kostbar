// Agent-Loop: Modell fragen, Werkzeuge ausführen, Ergebnis zurückgeben, bis keine Werkzeuge mehr kommen.
import { HttpError } from '../recipes.js';
import { getDayOverview } from '../day-overview.js';
import { getProfile } from '../person.js';
import { einstellungenLesen } from '../einstellungen.js';
import { memoryBlock, memoryAusChat } from '../memory.js';
import { vorratBlock } from '../vorrat.js';
import { limitReservieren, CHAT_LIMIT } from '../chat-limit.js';
import { chatSpeichern, chatVerlauf } from '../chat-db.js';
import { medienSpeichern } from '../medien.js';
import { systemAuftrag } from './prompt.js';
import { TOOLS, werkzeuge } from './tools.js';
import { agentConfig } from './config.js';
import { claudeVerfuegbar, claudeAntwort } from './claude.js';
import { sammlungLeeren, sammlungLesen } from './sammel.js';

const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
const KONTEXT_NACHRICHTEN = 80;
const MAX_RUNDEN = 5;
const text = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

export async function agentReply(db, body, { provider, ctx = {}, fetchImpl = fetch } = {}) {
  if (!provider) throw new HttpError(503, 'Kein KI-Dienst eingerichtet — der Chat braucht ein Modell.');
  const b = body && typeof body === 'object' ? body : {};
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date ?? '')) ? b.date : ctx.today;
  const heute = ctx.today ?? new Date().toISOString().slice(0, 10);
  const verlauf = (Array.isArray(b.messages) ? b.messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 2000) }));
  if (!verlauf.length) throw new HttpError(400, 'Bitte zuerst eine Nachricht schreiben');
  const letzte = [...verlauf].reverse().find((m) => m.role === 'user');

  // Bild an die KI: nur echte Bilder, alles andere verfällt.
  const bildRoh = b.bild == null ? '' : String(b.bild);
  const bildTreffer = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(bildRoh);
  let bildBase64 = null;
  let bildDatei = null;
  if (bildTreffer) {
    const puffer = Buffer.from(bildTreffer[2], 'base64');
    if (puffer.length > 8 * 1024 * 1024) throw new HttpError(413, 'Das Bild ist zu groß (höchstens 8 MB).');
    bildDatei = medienSpeichern(puffer, bildTreffer[1], ctx.pfade);
    bildBase64 = bildTreffer[2];
  }

  const day = getDayOverview(db, { date }, ctx);
  const gegessen = new Set(day.entries.map((e) => e.role));
  const lage = { day, fehlt: ROLLEN.filter((r) => !gegessen.has(r)) };
  const profil = getProfile(db, ctx.userId);
  const tonfall = String(einstellungenLesen(ctx.pfade)?.tonfall ?? '').toLowerCase();
  const gedaechtnis = memoryBlock(db, ctx.pfade);
  const vorrat = vorratBlock(ctx.pfade);

  const historie = chatVerlauf(KONTEXT_NACHRICHTEN, ctx.pfade)
    .map((n) => ({ role: n.rolle === 'user' ? 'user' : 'assistant', content: String(n.text ?? '').slice(0, 2000) }));
  const kontext = historie.length && historie[historie.length - 1].content === letzte.content
    ? historie : [...historie, letzte];
  const nachrichten = [
    { role: 'system', content: systemAuftrag({ lage, profil, gedaechtnis, vorrat, bild: !!bildBase64, profilJson: JSON.stringify({ ...profil, tonfall }), tonfall }) },
    ...kontext,
  ];
  if (bildBase64) {
    const stelle = nachrichten.length - 1;
    nachrichten[stelle] = { ...nachrichten[stelle], images: [bildBase64] };
  }

  const reservierung = limitReservieren(db, heute);
  const karten = [];
  const gemerkt = [];
  const vorratLog = { vorrat: [], einkauf: [] };
  const konfig = agentConfig(ctx.pfade);

  // Claude Code übernimmt Textrunden. Bilder bleiben beim API-Agenten, weil das SDK keine
  // Bildanhänge im Prompt kennt und der API-Weg Vision direkt mitschickt.
  if (claudeVerfuegbar() && !bildBase64) {
    sammlungLeeren(ctx);
    const verlaufText = [...historie.slice(-12), letzte]
      .map((n) => `${n.role === 'user' ? 'Nutzer' : 'Assistent'}: ${n.content}`)
      .join('\n');
    const frage = `${systemAuftrag({ lage, profil, gedaechtnis, vorrat, bild: false, profilJson: JSON.stringify({ ...profil, tonfall }), tonfall })}\n\nBisheriges Gespräch:\n${verlaufText}\n\nAntworte auf die letzte Nachricht.`;
    const claudeText = await claudeAntwort({ frage, ctx, modell: konfig.modell });
    const sammlung = sammlungLesen(ctx);
    const gemerktAnzahl = memoryAusChat(db, sammlung.merken, ctx.pfade);
    const hinweise = [];
    if (sammlung.vorrat.length) hinweise.push(`Vorratskammer aktualisiert (${sammlung.vorrat.length})`);
    if (sammlung.einkauf.length) hinweise.push(`Einkaufsliste aktualisiert (${sammlung.einkauf.length})`);
    const endantwort = `${text(claudeText) || 'Dazu fällt mir gerade nichts ein.'}${hinweise.length ? `\n\n${hinweise.join(' · ')}.` : ''}`;
    chatSpeichern(letzte.content, endantwort, sammlung.karten, ctx.pfade);
    return {
      antwort: endantwort,
      karten: sammlung.karten,
      stand: { kcal: day.totals?.kcal ?? 0, ziel: day.targets?.kcal ?? 0, fehlt: lage.fehlt },
      gemerkt: gemerktAnzahl,
      vorrat: { vorrat: sammlung.vorrat, einkauf: sammlung.einkauf },
      rest: Math.max(0, reservierung.rest),
      limit: CHAT_LIMIT,
    };
  }

  const aktiveTools = TOOLS.filter((t) => konfig.werkzeuge.includes(t.function.name));
  const ausfuehren = werkzeuge(db, {
    profil, ctx, fetchImpl, karten, gemerkt, vorratLog, erlaubt: new Set(konfig.werkzeuge),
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

  const gemerktAnzahl = memoryAusChat(db, gemerkt, ctx.pfade);
  const hinweise = [];
  if (vorratLog.vorrat.length) hinweise.push(`Vorratskammer aktualisiert (${vorratLog.vorrat.length})`);
  if (vorratLog.einkauf.length) hinweise.push(`Einkaufsliste aktualisiert (${vorratLog.einkauf.length})`);
  const endantwort = `${text(antwort) || 'Dazu fällt mir gerade nichts ein.'}${hinweise.length ? `\n\n${hinweise.join(' · ')}.` : ''}`;

  chatSpeichern(letzte.content + (bildDatei ? ` [Bild: ${bildDatei}]` : ''), endantwort, karten, ctx.pfade);
  return {
    antwort: endantwort,
    karten,
    stand: { kcal: day.totals?.kcal ?? 0, ziel: day.targets?.kcal ?? 0, fehlt: lage.fehlt },
    gemerkt: gemerktAnzahl,
    vorrat: vorratLog,
    rest: Math.max(0, reservierung.rest),
    limit: CHAT_LIMIT,
  };
}
