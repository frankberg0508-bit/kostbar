const token = new URLSearchParams(location.search).get('token') || '';
const google = document.getElementById('google');
google.addEventListener('click', () => {
  if (token) { try { localStorage.removeItem('kostbar-abgemeldet'); } catch { /* privater Modus */ } }
});
if (token) {
  const ziel = new URL('/api/konto/google/start', location.origin);
  ziel.searchParams.set('token', token);
  const nativ = Boolean(window.Capacitor?.isNativePlatform?.());
  if (nativ) ziel.searchParams.set('app', '1');
  google.href = ziel.pathname + ziel.search;
  if (nativ) google.addEventListener('click', (ereignis) => {
    ereignis.preventDefault();
    const plugin = window.Capacitor?.Plugins?.Kostbar;
    const browserFehler = () => {
      fehler.hidden = false;
      fehler.textContent = 'Der Browser konnte nicht geöffnet werden. Bitte die App neu starten und noch einmal versuchen.';
    };
    if (typeof plugin?.openExternal === 'function') {
      plugin.openExternal({ url: ziel.href }).catch(browserFehler);
    } else {
      browserFehler();
    }
  });
} else {
  google.addEventListener('click', (e) => { e.preventDefault(); alert('Diese Seite braucht einen Einladungslink.'); });
}
const feld = document.getElementById('passwort');
const tipp = document.getElementById('tipp');
const form = document.getElementById('form');
const fehler = document.getElementById('fehler');
const knopf = document.getElementById('knopf');
const wiederholung = document.getElementById('wiederholung');
feld.addEventListener('input', () => {
  const wert = feld.value;
  if (!wert) { tipp.className = 'tipp'; tipp.textContent = 'Mindestens 8 Zeichen, gern ein Satz oder drei Wörter.'; return; }
  if (wert.length < 8) { tipp.className = 'tipp schlecht'; tipp.textContent = 'Noch zu kurz — mindestens 8 Zeichen.'; return; }
  tipp.className = 'tipp ok'; tipp.textContent = 'Passt.';
});
fehler.hidden = true;

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  fehler.hidden = true;
  if (!token) {
    fehler.hidden = false;
    fehler.textContent = 'Diese Seite braucht einen gültigen Einladungslink.';
    return;
  }
  const name = document.getElementById('name').value.trim();
  if (name.length < 2) {
    fehler.hidden = false;
    fehler.textContent = 'Bitte gib einen Namen mit mindestens 2 Zeichen ein.';
    return;
  }
  if (feld.value.length < 8) {
    fehler.hidden = false;
    fehler.textContent = 'Das Passwort muss mindestens 8 Zeichen haben.';
    return;
  }
  if (feld.value !== wiederholung.value) {
    fehler.hidden = false;
    fehler.textContent = 'Die Passwörter stimmen nicht überein.';
    return;
  }
  knopf.disabled = true;
  knopf.textContent = 'Konto wird angelegt …';
  try {
    const antwort = await fetch('/api/konto/registrieren', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, name, passwort: feld.value, wiederholung: wiederholung.value }),
    });
    const daten = await antwort.json().catch(() => null);
    if (!antwort.ok) throw new Error(daten?.error || 'Konto konnte nicht angelegt werden.');
    try { localStorage.removeItem('kostbar-abgemeldet'); } catch { /* privater Modus */ }
    await window.Capacitor?.Plugins?.Kostbar?.flushCookies?.();
    location.href = '/';
  } catch (x) {
    fehler.hidden = false;
    fehler.textContent = x.message || 'Konto konnte nicht angelegt werden.';
    knopf.disabled = false;
    knopf.textContent = 'Konto anlegen';
  }
});
