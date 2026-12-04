const form = document.getElementById('form');
const fehler = document.getElementById('fehler');
const knopf = document.getElementById('knopf');

const GRUND = {
  state: 'Die Anmeldung ist abgelaufen. Bitte noch einmal versuchen.',
  'kein-konto': 'Dieses Google-Konto ist nicht registriert. Bitte den Einladungslink verwenden.',
  'keine-mail': 'Google hat keine E-Mail-Adresse geliefert.',
  'google-fehler': 'Google-Anmeldung fehlgeschlagen. Bitte noch einmal versuchen.',
  abgebrochen: 'Google-Anmeldung abgebrochen.',
};

const zeige = (text) => { fehler.textContent = text; fehler.hidden = !text; };

// In der nativen App laeuft der Google-Login im System-Browser (Google blockt WebViews).
// Die Sitzung kommt per Einmal-Code kostbar://anmelden?code=... zurueck in die App.
const nativ = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
if (nativ) import('/benachrichtigungen.js').then(({ erinnerungen }) => erinnerungen.abstellen()).catch(() => {});
const googleKnopf = document.querySelector('a.google');
googleKnopf?.addEventListener('click', () => {
  try { localStorage.removeItem('kostbar-abgemeldet'); } catch { /* privater Modus */ }
});
if (nativ && googleKnopf) {
  googleKnopf.href = '/api/konto/google/start?app=1';
  googleKnopf.addEventListener('click', (ereignis) => {
    ereignis.preventDefault();
    const ziel = new URL('/api/konto/google/start?app=1', location.origin).toString();
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Kostbar;
    if (plugin && typeof plugin.loginMitGoogle === 'function') {
      plugin.loginMitGoogle({ url: ziel }).catch(() => zeige('Der Browser konnte nicht geöffnet werden. Bitte noch einmal versuchen.'));
    } else if (plugin && typeof plugin.openExternal === 'function') {
      plugin.openExternal({ url: ziel }).catch(() => zeige('Der Browser konnte nicht geöffnet werden. Bitte noch einmal versuchen.'));
    } else {
      zeige('Die Browser-Verbindung der App ist nicht verfügbar. Bitte die App neu starten.');
    }
  });
}

// Die Meldung erst zeigen, wenn die Sitzungsprüfung unten sagt, dass wirklich
// niemand angemeldet ist. Sonst blitzt beim Rücksprung aus der Google-Anmeldung
// kurz ein Fehler auf, bevor die Weiterleitung greift.
const grund = new URLSearchParams(location.search).get('fehler');
const zeigeGrund = () => { if (grund) zeige(GRUND[grund] ?? 'Anmeldung fehlgeschlagen.'); };

form.addEventListener('submit', async (ereignis) => {
  ereignis.preventDefault();
  zeige('');
  knopf.disabled = true;
  try {
    const antwort = await fetch('/api/zugang/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        benutzer: document.getElementById('benutzer').value.trim(),
        passwort: document.getElementById('passwort').value,
      }),
    });
    console.log('Kostbar-Anmeldung: HTTP ' + antwort.status + ', cookie=' + document.cookie.length);
    if (antwort.ok) {
      try { localStorage.removeItem('kostbar-abgemeldet'); } catch { /* privater Modus */ }
      await window.Capacitor?.Plugins?.Kostbar?.flushCookies?.();
      location.replace('/');
      return;
    }
    const daten = await antwort.json().catch(() => null);
    zeige(daten?.error ?? 'Anmeldung fehlgeschlagen.');
  } catch {
    zeige('Keine Verbindung. Bitte noch einmal versuchen.');
  } finally {
    knopf.disabled = false;
  }
});

// Tastatur: Feld und Knopf sichtbar halten, wenn die Bildschirmtastatur aufgeht.
const vv = window.visualViewport;
const tastaturSetzen = () => {
  if (!vv) return;
  const ueberlappung = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  document.documentElement.style.setProperty('--tastatur', `${ueberlappung > 60 ? ueberlappung : 0}px`);
};
if (vv) {
  vv.addEventListener('resize', tastaturSetzen);
  vv.addEventListener('scroll', tastaturSetzen);
  tastaturSetzen();
}
document.addEventListener('focusin', (ereignis) => {
  if (!ereignis.target.matches('input')) return;
  setTimeout(() => ereignis.target.scrollIntoView({ block: 'center' }), 150);
});

// Wer schon angemeldet ist, gehört nicht auf diese Seite. Wichtig in der App:
// Beim Neustart stellt die WebView sonst die zuletzt besuchte Anmeldeseite wieder her.
let ausdruecklichAbgemeldet = new URLSearchParams(location.search).get('abgemeldet') === '1';
try { ausdruecklichAbgemeldet ||= localStorage.getItem('kostbar-abgemeldet') === '1'; } catch { /* privater Modus */ }
if (!ausdruecklichAbgemeldet) fetch('/api/konto/ich', { cache: 'no-store' })
  .then((antwort) => (antwort.ok ? antwort.json() : null))
  .then((daten) => { if (daten?.angemeldet) { location.replace('/'); return; } zeigeGrund(); })
  .catch(() => zeigeGrund());
