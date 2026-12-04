// Der Einmalcode gehört ausschließlich zum festen Rücksprung in Kostbar.
const ziel = document.getElementById('app-oeffnen')?.dataset.ziel;
if (/^kostbar:\/\/anmelden\?code=[A-Za-z0-9_-]{16,64}$/.test(ziel ?? '')) {
  try { location.replace(ziel); }
  catch { /* Der sichtbare Knopf ermöglicht den Rücksprung mit Nutzergeste. */ }
}
