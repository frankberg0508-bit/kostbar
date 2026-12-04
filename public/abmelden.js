// Abmelden betrifft nur die Sitzung. Offline-Entwürfe und persönliche Einstellungen bleiben erhalten.
import { erinnerungen } from './benachrichtigungen.js';

const MERKER = 'kostbar-abgemeldet';
let laufend = null;

export function istAbgemeldet() {
  try { return localStorage.getItem(MERKER) === '1'; }
  catch { return false; }
}

async function sitzungscacheLeeren() {
  const worker = navigator.serviceWorker?.controller;
  if (worker) {
    await new Promise(resolve => {
      const kanal = new MessageChannel();
      const fertig = () => { clearTimeout(timeout); kanal.port1.close(); resolve(); };
      const timeout = setTimeout(fertig, 1200);
      kanal.port1.onmessage = fertig;
      worker.postMessage({ type: 'LOGOUT' }, [kanal.port2]);
    });
  }
  if (globalThis.caches) {
    const namen = await caches.keys();
    await Promise.all(namen.filter(name => /^kostbar-api(?:-|$)/.test(name)).map(name => caches.delete(name)));
  }
}

export async function abmelden() {
  if (laufend) return laufend;
  laufend = (async () => {
    let merkerVorher = null;
    try {
      merkerVorher = localStorage.getItem(MERKER);
      localStorage.setItem(MERKER, '1');
    } catch { /* privater Modus */ }
    try {
      try { await erinnerungen.abstellen(); }
      catch (error) { console.warn('Kostbar-Erinnerungen:', error); }
      const nativ = Boolean(window.Capacitor?.isNativePlatform?.());
      const plugin = window.Capacitor?.Plugins?.Kostbar;
      let lokalAbgemeldet = false;
      if (nativ && typeof plugin?.abmelden === 'function') {
        await plugin.abmelden();
        lokalAbgemeldet = true;
      }
      try {
        const antwort = await fetch('/api/konto/logout', { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(5000) });
        if (!antwort.ok || antwort.redirected || !(await antwort.json()).ok) {
          throw new Error('Die Abmeldung wurde vom Server nicht bestätigt.');
        }
      } catch (error) {
        if (!lokalAbgemeldet) throw new Error('Abmelden ist gerade nicht möglich. Bitte die Verbindung prüfen und erneut versuchen.', { cause: error });
      }
      if (nativ && !lokalAbgemeldet) {
        if (typeof plugin?.flushCookies !== 'function') throw new Error('Bitte die APK aktualisieren, damit die Abmeldung dauerhaft gespeichert werden kann.');
        await plugin.flushCookies();
      }
      await sitzungscacheLeeren().catch(() => {});
    } catch (error) {
      try {
        if (merkerVorher === null) localStorage.removeItem(MERKER);
        else localStorage.setItem(MERKER, merkerVorher);
      } catch { /* privater Modus */ }
      throw error;
    }
  })().finally(() => { laufend = null; });
  return laufend;
}
