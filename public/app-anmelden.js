// Einmal-Code aus der Google-Anmeldung einlösen, dann direkt in die App.
const code = new URLSearchParams(location.search).get('code') ?? '';
const text = document.getElementById('text');
const weiter = document.getElementById('weiter');
const ring = document.getElementById('ring');

const fehler = () => {
  ring.hidden = true;
  text.className = 'fehler';
  text.textContent = 'Die Anmeldung hat nicht geklappt.';
  weiter.hidden = false;
};

let abgemeldet = false;
try { abgemeldet = localStorage.getItem('kostbar-abgemeldet') === '1'; } catch { /* privater Modus */ }
if (abgemeldet || !/^[A-Za-z0-9_-]{16,64}$/.test(code)) {
  fehler();
} else {
  fetch('/api/konto/app-anmelden', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  })
    .then(async (antwort) => {
      if (!antwort.ok) { fehler(); return; }
      await window.Capacitor?.Plugins?.Kostbar?.flushCookies?.();
      location.replace('/');
    })
    .catch(fehler);
}
