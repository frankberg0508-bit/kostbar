// Kleiner Markdown-Renderer für Notizen. Absichtlich schmal: Überschriften,
// Listen, Zitate, Trennlinie, fett, kursiv, Code und Links.
// Alles wird als DOM-Knoten gebaut — kein innerHTML, damit Text aus der Notiz
// niemals als HTML ausgeführt werden kann.

const INLINE = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;

function inlineKnoten(el, text) {
  return String(text ?? '').split(INLINE).filter(Boolean).map((teil) => {
    let m;
    if ((m = /^\*\*([^*]+)\*\*$/.exec(teil))) return el('strong', {}, m[1]);
    if ((m = /^\*([^*\n]+)\*$/.exec(teil))) return el('em', {}, m[1]);
    if ((m = /^`([^`\n]+)`$/.exec(teil))) return el('code', {}, m[1]);
    // Nur echte Webadressen werden zum Link. javascript:, data: und Pfade bleiben Text.
    if ((m = /^\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(teil))) {
      return el('a', { href: m[2], target: '_blank', rel: 'noreferrer noopener' }, m[1]);
    }
    return el('span', {}, teil);
  });
}

export function markdownKnoten(el, text) {
  const knoten = [];
  const zeilen = String(text ?? '').replace(/\r/g, '').split('\n');
  let liste = null;
  let listenTyp = '';
  let absatz = [];

  const listeSchliessen = () => {
    if (!liste) return;
    knoten.push(liste);
    liste = null;
    listenTyp = '';
  };
  const absatzSchliessen = () => {
    if (!absatz.length) return;
    const p = el('p', {});
    p.append(...inlineKnoten(el, absatz.join(' ')));
    knoten.push(p);
    absatz = [];
  };
  const allesSchliessen = () => { absatzSchliessen(); listeSchliessen(); };

  for (const roh of zeilen) {
    const zeile = roh.replace(/\s+$/, '');
    if (!zeile.trim()) { allesSchliessen(); continue; }
    let m;

    if ((m = /^(#{1,3})\s+(.*)$/.exec(zeile))) {
      allesSchliessen();
      const stufe = m[1].length;
      const tag = stufe === 1 ? 'h4' : stufe === 2 ? 'h5' : 'h6';
      const kopf = el(tag, {});
      kopf.append(...inlineKnoten(el, m[2]));
      knoten.push(kopf);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(zeile)) {
      allesSchliessen();
      knoten.push(el('hr'));
      continue;
    }
    if ((m = /^\s*[-*+]\s+(.*)$/.exec(zeile))) {
      absatzSchliessen();
      if (!liste || listenTyp !== 'ul') { listeSchliessen(); liste = el('ul'); listenTyp = 'ul'; }
      const punkt = el('li', {});
      punkt.append(...inlineKnoten(el, m[1]));
      liste.append(punkt);
      continue;
    }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(zeile))) {
      absatzSchliessen();
      if (!liste || listenTyp !== 'ol') { listeSchliessen(); liste = el('ol'); listenTyp = 'ol'; }
      const punkt = el('li', {});
      punkt.append(...inlineKnoten(el, m[1]));
      liste.append(punkt);
      continue;
    }
    if ((m = /^\s*>\s?(.*)$/.exec(zeile))) {
      allesSchliessen();
      const zitat = el('blockquote', {});
      zitat.append(...inlineKnoten(el, m[1]));
      knoten.push(zitat);
      continue;
    }

    listeSchliessen();
    absatz.push(zeile.trim());
  }
  allesSchliessen();
  return knoten;
}

export function markdownFeld(el, ziel, text) {
  ziel.replaceChildren(...markdownKnoten(el, text));
  ziel.classList.toggle('md', true);
  return ziel;
}
