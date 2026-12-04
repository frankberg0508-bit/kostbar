// Browser-Baustein für die Foto-Erfassung. Wird bewusst nicht von app.js importiert: Die spätere Ansicht
// bindet ihn mit mountPhotoCapture(container, options) ein. Kein innerHTML, keine Fremdpakete, kein
// automatischer Tagebucheintrag. Das Foto wird erst nach einem ausdrücklichen Klick geprüft; bei fehlendem
// Provider bleibt der manuelle Prüfweg über die gemeinsame Produktsuche.
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';
export const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_IMAGE_EDGE = 1600;
export const DEFAULT_PHOTO_ENDPOINT = '/api/photo-estimation';
export const DEFAULT_SEARCH_ENDPOINT = '/api/products';

export function openCameraStream() {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error('Kamera nicht verfügbar.'));
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
}
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

let uid = 0;

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'unbekannte Größe';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(Math.round(bytes / 1024 / 1024 * 10) / 10).toLocaleString('de-DE')} MB`;
}

export function validatePhotoFile(file, { maxBytes = MAX_SOURCE_BYTES } = {}) {
  if (!file || typeof file !== 'object' || typeof file.size !== 'number' || !Number.isFinite(file.size)) {
    return { ok: false, error: 'Bitte ein Foto auswählen.' };
  }
  if (!PHOTO_TYPES.has(String(file.type ?? '').toLowerCase())) return { ok: false, error: 'Nur JPEG, PNG oder WebP sind erlaubt.' };
  if (file.size <= 0) return { ok: false, error: 'Die Datei ist leer.' };
  if (file.size > maxBytes) return { ok: false, error: `Das Foto ist zu groß (max. ${formatBytes(maxBytes)}).` };
  return { ok: true, error: null };
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') return resolve(null);
    canvas.toBlob(resolve, type, quality);
  });
}

// Prüft clientseitig und verkleinert große Kamerabilder auf höchstens MAX_IMAGE_EDGE. Schlägt die
// Verkleinerung fehl, geht das Original weiter – aber nur, wenn es die Upload-Grenze einhält.
export async function preparePhoto(file, {
  maxBytes = MAX_SOURCE_BYTES, maxUploadBytes = MAX_UPLOAD_BYTES,
  maxEdge = MAX_IMAGE_EDGE, compress = true,
} = {}) {
  const check = validatePhotoFile(file, { maxBytes });
  if (!check.ok) throw new Error(check.error);
  const originalBytes = file.size;
  const fallback = () => {
    if (file.size > maxUploadBytes) throw new Error(`Das Foto ist auch nach der Vorbereitung zu groß (max. ${formatBytes(maxUploadBytes)}).`);
    return { blob: file, mime: file.type, bytes: file.size, originalBytes, width: null, height: null };
  };
  if (!compress || typeof document === 'undefined' || typeof createImageBitmap !== 'function') return fallback();

  let bitmap = null;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { return fallback(); }
  try {
    const faktor = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * faktor));
    const height = Math.max(1, Math.round(bitmap.height * faktor));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback();
    ctx.drawImage(bitmap, 0, 0, width, height);
    let best = null;
    for (const quality of [0.85, 0.72, 0.6, 0.5]) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      if (!blob) continue;
      if (!best || blob.size < best.size) best = blob;
      if (blob.size <= maxUploadBytes) break;
    }
    if (!best) return fallback();
    if (best.size > maxUploadBytes) throw new Error(`Das Foto ist auch nach der Vorbereitung zu groß (max. ${formatBytes(maxUploadBytes)}).`);
    return { blob: best, mime: best.type || 'image/jpeg', bytes: best.size, originalBytes, width, height };
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close();
  }
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') return reject(new Error('Foto konnte in diesem Browser nicht gelesen werden.'));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Foto konnte nicht gelesen werden.'));
    reader.readAsDataURL(blob);
  });
}

// Zwei klar getrennte Upload-Verträge: JSON mit data-URL (Standard, passt zum bestehenden JSON-Weg)
// oder multipart/form-data mit Blob (die spätere Route muss multipart lesen können).
export async function photoRequestBody(blob, { mode = 'dataurl', filename = 'kostbar-foto.jpg' } = {}) {
  if (mode === 'dataurl') {
    const photo = await blobToDataUrl(blob);
    return { mode, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ photo }) };
  }
  if (mode === 'blob') {
    const form = new FormData();
    form.append('photo', blob, filename);
    return { mode, headers: {}, body: form };
  }
  throw new Error('Unbekannter Upload-Modus (dataurl oder blob erwartet).');
}

export async function uploadPhoto(blob, {
  endpoint = DEFAULT_PHOTO_ENDPOINT, mode = 'dataurl', filename,
  fetchImpl = globalThis.fetch, timeoutMs = 30000,
} = {}) {
  if (typeof endpoint !== 'string' || !endpoint.trim()) throw new Error('Foto-Endpoint fehlt.');
  if (typeof fetchImpl !== 'function') throw new Error('Netzwerkzugriff ist nicht verfügbar.');
  const anfrage = await photoRequestBody(blob, { mode, filename });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST', signal: ctrl.signal,
      headers: { accept: 'application/json', ...anfrage.headers }, body: anfrage.body,
    });
    const text = await res.text();
    let daten = {};
    try { daten = text ? JSON.parse(text) : {}; }
    catch { daten = {}; }
    if (!res.ok) {
      const fehler = new Error(daten.error || `Foto-Prüfung fehlgeschlagen (HTTP ${res.status}).`);
      fehler.status = res.status; fehler.body = daten;
      throw fehler;
    }
    return daten;
  } catch (e) {
    if (e?.name === 'AbortError') throw new Error('Die Foto-Prüfung hat zu lange gedauert.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export function productSearchUrl(endpoint = DEFAULT_SEARCH_ENDPOINT, query = '', limit = 8) {
  const trenner = endpoint.includes('?') ? '&' : '?';
  return `${endpoint}${trenner}q=${encodeURIComponent(String(query ?? ''))}&limit=${encodeURIComponent(String(limit))}`;
}

// Nährwerte für die gewählte Menge ausschließlich aus lokalen Katalogwerten. Fehlende Angaben bleiben null;
// es wird nichts mit 0 oder einem Schätzwert aufgefüllt.
export function nutritionForAmount(product, amountG) {
  const menge = Number(amountG);
  if (!Number.isFinite(menge) || menge <= 0 || menge > 5000) return null;
  const faktor = menge / 100;
  const wert = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * faktor * 10 + 1e-9) / 10 : null);
  return {
    kcal: wert(product?.kcal), carbs: wert(product?.carbs), sugar: wert(product?.sugar),
    protein: wert(product?.protein), fat: wert(product?.fat),
  };
}

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'hidden') n.hidden = Boolean(v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kind of kids.flat()) n.append(kind instanceof Node ? kind : document.createTextNode(kind == null ? '' : String(kind)));
  return n;
};

const zahl = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : null);

export function mountPhotoCapture(container, options = {}) {
  if (!container || typeof container.replaceChildren !== 'function') throw new Error('Ein Container für die Foto-Erfassung fehlt.');
  if (typeof document === 'undefined') throw new Error('Die Foto-Erfassung läuft nur im Browser.');
  const opt = {
    endpoint: options.endpoint ?? DEFAULT_PHOTO_ENDPOINT,
    searchEndpoint: options.searchEndpoint ?? DEFAULT_SEARCH_ENDPOINT,
    mode: options.mode ?? 'dataurl',
    fetchImpl: options.fetchImpl ?? globalThis.fetch,
    timeoutMs: options.timeoutMs ?? 30000,
    maxSourceBytes: options.maxSourceBytes ?? MAX_SOURCE_BYTES,
    maxUploadBytes: options.maxUploadBytes ?? MAX_UPLOAD_BYTES,
    maxEdge: options.maxEdge ?? MAX_IMAGE_EDGE,
    compress: options.compress !== false,
    onDraft: typeof options.onDraft === 'function' ? options.onDraft : null,
    onConfirm: typeof options.onConfirm === 'function' ? options.onConfirm : null,
    onError: typeof options.onError === 'function' ? options.onError : null,
    autoKamera: options.autoKamera === true,
    openCamera: typeof options.openCamera === 'function' ? options.openCamera : null,
  };
  const kennung = `foto-${++uid}`;
  const state = { prepared: null, previewUrl: null, draft: null, selected: null, busy: false, searchTimer: null, searchAbort: null };

  const title = el('h2', { id: `${kennung}-titel` }, 'Foto als Entwurf');
  const intro = el('p', { class: 'foto-hinweis' },
    'Das Foto erzeugt höchstens einen prüfbaren Entwurf. Es wird nichts automatisch eingetragen oder gespeichert.');
  const cameraBtn = el('button', { type: 'button', class: 'btn' }, 'Foto aufnehmen');
  const fileBtn = el('button', { type: 'button', class: 'btn sek' }, 'Datei wählen');
  const manualBtn = el('button', { type: 'button', class: 'btn sek' }, 'Manuell prüfen');
  const cameraInput = el('input', { type: 'file', accept: PHOTO_ACCEPT, capture: 'environment', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
  const fileInput = el('input', { type: 'file', accept: PHOTO_ACCEPT, hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
  const status = el('p', { class: 'foto-status', role: 'status', 'aria-live': 'polite' });
  const previewImg = el('img', { alt: 'Vorschau des gewählten Fotos' });
  const previewCaption = el('figcaption', { class: 'meta' });
  const preview = el('figure', { class: 'foto-vorschau', hidden: true }, previewImg, previewCaption);
  const analyseBtn = el('button', { type: 'button', class: 'btn', disabled: true }, 'Foto prüfen');
  const draftList = el('div', { class: 'foto-entwurf-liste' });
  const draftNote = el('p', { class: 'foto-fussnote' },
    'Nichts wurde eingetragen. Bitte die Angaben prüfen; Nährwerte ohne Katalogbezug sind Schätzungen.');
  const draftBox = el('section', { class: 'foto-entwurf', hidden: true, 'aria-label': 'Erkannter Entwurf' },
    el('h3', {}, 'Erkannter Entwurf'), draftList, draftNote);

  const searchInput = el('input', { type: 'search', placeholder: 'Lebensmittel suchen', 'aria-label': 'Lebensmittel über die gemeinsame Suche suchen' });
  const searchInfo = el('p', { class: 'meta', role: 'status', 'aria-live': 'polite' });
  const searchResults = el('div', { class: 'foto-treffer' });
  const selectedName = el('h4');
  const selectedValues = el('p', { class: 'foto-werte' });
  const amountInput = el('input', { type: 'number', min: '1', max: '5000', step: '1', value: '100', inputmode: 'decimal', 'aria-label': 'Menge in Gramm' });
  const amountPreview = el('p', { class: 'foto-werte', 'aria-live': 'polite' });
  const confirmBtn = el('button', { type: 'button', class: 'btn' }, 'Auswahl übernehmen');
  const selectedBox = el('div', { class: 'foto-auswahl', hidden: true },
    selectedName, selectedValues,
    el('label', { for: `${kennung}-menge` }, 'Menge in Gramm'), amountInput, amountPreview, confirmBtn);
  amountInput.id = `${kennung}-menge`;
  const manualBox = el('section', { class: 'foto-manuell', hidden: true, 'aria-label': 'Manueller Prüfmodus' },
    el('h3', {}, 'Manuell prüfen'),
    el('p', { class: 'foto-hinweis' },
      'Ohne Foto-Dienst bleibt das Foto in dieser Anfrage. Wähle Lebensmittel und Portion über die gemeinsame Suche; es wird nichts automatisch gebucht.'),
    el('label', { for: `${kennung}-suche` }, 'Lebensmittel suchen'), searchInput, searchInfo, searchResults, selectedBox);

  const section = el('section', { class: 'foto-erfassung', 'aria-labelledby': `${kennung}-titel` },
    title, intro,
    el('div', { class: 'foto-aktionen' }, cameraBtn, fileBtn, manualBtn),
    cameraInput, fileInput, status, preview,
    el('div', { class: 'foto-pruefen' }, analyseBtn), draftBox, manualBox);
  searchInput.id = `${kennung}-suche`;

  container.replaceChildren(section);

  const setStatus = (text, art = '') => {
    status.textContent = text;
    if (art) status.dataset.art = art; else delete status.dataset.art;
  };
  const setBusy = (busy) => {
    state.busy = busy;
    cameraBtn.disabled = busy; fileBtn.disabled = busy; manualBtn.disabled = busy;
    analyseBtn.disabled = busy || !state.prepared;
    confirmBtn.disabled = busy;
  };
  const showManual = () => { manualBox.hidden = false; };
  const revokePreview = () => {
    if (state.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = null;
  };

  const renderDraft = (draft) => {
    draftList.replaceChildren();
    const items = Array.isArray(draft?.items) ? draft.items : [];
    for (const item of items) {
      const n = item?.nutrition;
      const werte = n
        ? `≈ ${zahl(n.kcal) ?? '?'} kcal · ${zahl(n.carbs) ?? '?'} g KH · ${zahl(n.protein) ?? '?'} g Eiweiß · ${zahl(n.fat) ?? '?'} g Fett`
        : 'Nährwerte unbekannt – bitte über die Suche zuordnen.';
      draftList.append(el('article', { class: 'foto-posten' },
        el('div', { class: 'foto-posten-kopf' },
          el('h4', {}, item?.name || 'Unbenanntes Lebensmittel'),
          el('span', { class: 'foto-badge' }, n ? 'Schätzung, bitte prüfen' : 'Katalogbezug fehlt')),
        el('p', { class: 'meta' }, item?.portion || 'Portion bitte prüfen'),
        el('p', { class: 'foto-werte' }, werte)));
    }
    draftBox.hidden = !items.length;
    if (items.length) setStatus('Entwurf erstellt. Es wurde nichts eingetragen; bitte jedes Lebensmittel und jede Portion prüfen.', 'entwurf');
  };

  const updateAmountPreview = () => {
    if (!state.selected) { amountPreview.textContent = ''; return; }
    const n = nutritionForAmount(state.selected, amountInput.value);
    if (!n) { amountPreview.textContent = 'Bitte eine Menge zwischen 1 und 5000 g angeben.'; return; }
    const teile = [
      n.kcal == null ? 'kcal nicht angegeben' : `${zahl(n.kcal)} kcal`,
      n.carbs == null ? 'KH nicht angegeben' : `${zahl(n.carbs)} g KH`,
      n.protein == null ? 'Eiweiß nicht angegeben' : `${zahl(n.protein)} g Eiweiß`,
      n.fat == null ? 'Fett nicht angegeben' : `${zahl(n.fat)} g Fett`,
    ];
    amountPreview.textContent = `Berechnet aus Katalogwerten: ${teile.join(' · ')}.`;
  };

  const selectProduct = (produkt) => {
    state.selected = produkt;
    selectedName.textContent = produkt.name || 'Unbenanntes Lebensmittel';
    const pro100 = [
      produkt.kcal == null ? 'kcal nicht angegeben' : `${zahl(produkt.kcal)} kcal`,
      produkt.carbs == null ? 'KH nicht angegeben' : `${zahl(produkt.carbs)} g KH`,
      produkt.protein == null ? 'Eiweiß nicht angegeben' : `${zahl(produkt.protein)} g Eiweiß`,
      produkt.fat == null ? 'Fett nicht angegeben' : `${zahl(produkt.fat)} g Fett`,
    ];
    selectedValues.textContent = `Je 100 g: ${pro100.join(' · ')}.${produkt.brand ? ` Marke: ${produkt.brand}.` : ''}`;
    amountInput.value = '100';
    updateAmountPreview();
    selectedBox.hidden = false;
  };

  const search = async (query) => {
    if (state.searchAbort) state.searchAbort.abort();
    const ctrl = new AbortController();
    state.searchAbort = ctrl;
    searchInfo.textContent = 'Suche läuft …';
    try {
      const res = await opt.fetchImpl(productSearchUrl(opt.searchEndpoint, query, 8), {
        headers: { accept: 'application/json' }, signal: ctrl.signal,
      });
      const daten = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(daten.error || `Suche fehlgeschlagen (HTTP ${res.status}).`);
      const items = Array.isArray(daten.items) ? daten.items : [];
      searchResults.replaceChildren();
      if (!items.length) { searchInfo.textContent = 'Keine Treffer. Bitte anders schreiben.'; return; }
      searchInfo.textContent = `${items.length} Treffer. Auswahl wird nur als Entwurf übernommen.`;
      for (const p of items) {
        const zeile = [
          p.brand || '',
          p.kcal == null ? 'kcal nicht angegeben' : `${zahl(p.kcal)} kcal je 100 g`,
        ].filter(Boolean).join(' · ');
        searchResults.append(el('button', { type: 'button', class: 'foto-treffer-item', onclick: () => selectProduct(p) },
          el('span', { class: 'foto-treffer-name' }, p.name || 'Unbenanntes Lebensmittel'),
          el('span', { class: 'meta' }, zeile)));
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
      searchInfo.textContent = e?.message || 'Suche ist nicht erreichbar.';
    }
  };

  const onFile = async (file) => {
    if (!file) return;
    revokePreview();
    preview.hidden = true; previewImg.removeAttribute('src');
    state.prepared = null; state.draft = null;
    analyseBtn.disabled = true; draftBox.hidden = true;
    const check = validatePhotoFile(file, { maxBytes: opt.maxSourceBytes });
    if (!check.ok) { setStatus(check.error, 'fehler'); return; }
    setBusy(true);
    setStatus('Foto wird geprüft und bei Bedarf verkleinert …');
    try {
      const vorbereitet = await preparePhoto(file, {
        maxBytes: opt.maxSourceBytes, maxUploadBytes: opt.maxUploadBytes,
        maxEdge: opt.maxEdge, compress: opt.compress,
      });
      state.prepared = vorbereitet;
      state.previewUrl = URL.createObjectURL(vorbereitet.blob);
      previewImg.src = state.previewUrl;
      previewCaption.textContent = vorbereitet.originalBytes > vorbereitet.bytes
        ? `${formatBytes(vorbereitet.bytes)} · ${vorbereitet.mime} · verkleinert von ${formatBytes(vorbereitet.originalBytes)}`
        : `${formatBytes(vorbereitet.bytes)} · ${vorbereitet.mime}`;
      preview.hidden = false;
      setStatus('Foto bereit. Es wurde noch nicht gesendet und nichts gespeichert.', 'bereit');
    } catch (e) {
      setStatus(e?.message || 'Foto konnte nicht vorbereitet werden.', 'fehler');
      opt.onError?.(e);
    } finally {
      setBusy(false);
      analyseBtn.disabled = !state.prepared;
    }
  };

  const analyse = async () => {
    if (!state.prepared || state.busy) return;
    setBusy(true);
    setStatus('Foto wird geprüft …');
    try {
      const draft = await uploadPhoto(state.prepared.blob, {
        endpoint: opt.endpoint, mode: opt.mode, fetchImpl: opt.fetchImpl, timeoutMs: opt.timeoutMs,
      });
      state.draft = draft;
      if (draft?.mode === 'manual') {
        showManual();
        setStatus(draft.message || 'Kein Foto-Dienst eingerichtet. Bitte manuell über die Suche prüfen.', 'manuell');
      } else {
        renderDraft(draft);
        showManual();
        setStatus(draft?.message || 'Entwurf erstellt. Es wurde nichts eingetragen.', 'entwurf');
      }
      opt.onDraft?.(draft);
    } catch (e) {
      if (e?.status === 404 || e?.status === 501) {
        showManual();
        setStatus('Die Foto-Prüfung ist auf diesem Server noch nicht eingerichtet. Das Foto bleibt lokal; bitte Lebensmittel und Portion manuell über die Suche wählen.', 'manuell');
      } else {
        showManual();
        setStatus(e?.message || 'Foto-Prüfung ist nicht erreichbar. Bitte manuell über die Suche prüfen.', 'fehler');
      }
      opt.onError?.(e);
    } finally {
      setBusy(false);
    }
  };

  const confirmSelection = () => {
    if (!state.selected) return;
    const n = nutritionForAmount(state.selected, amountInput.value);
    if (!n) { setStatus('Bitte eine Menge zwischen 1 und 5000 g angeben.', 'fehler'); return; }
    const payload = {
      source: 'produkt', barcode: state.selected.barcode,
      amount_g: Number(amountInput.value), product: state.selected, nutrition: n,
      manuallyReviewed: true, autoLogged: false,
    };
    section.dispatchEvent(new CustomEvent('mahlzeit:photo-review', { detail: payload, bubbles: true }));
    opt.onConfirm?.(payload);
    setStatus('Auswahl ist bereit. Diese Ansicht speichert nichts automatisch; bitte in der bestehenden Erfassung bestätigen.', 'bereit');
  };

  const aufnehmen = () => opt.openCamera ? opt.openCamera(onFile) : cameraInput.click();
  cameraBtn.addEventListener('click', aufnehmen);
  if (opt.autoKamera) setTimeout(() => { if (cameraBtn.isConnected) aufnehmen(); }, 60);
  fileBtn.addEventListener('click', () => fileInput.click());
  manualBtn.addEventListener('click', () => {
    showManual();
    setStatus('Manueller Prüfmodus: Foto bleibt in dieser Anfrage; Auswahl über die gemeinsame Suche. Es wird nichts automatisch gebucht.', 'manuell');
  });
  cameraInput.addEventListener('change', () => { const f = cameraInput.files?.[0]; cameraInput.value = ''; onFile(f); });
  fileInput.addEventListener('change', () => { const f = fileInput.files?.[0]; fileInput.value = ''; onFile(f); });
  analyseBtn.addEventListener('click', analyse);
  amountInput.addEventListener('input', updateAmountPreview);
  confirmBtn.addEventListener('click', confirmSelection);
  searchInput.addEventListener('input', () => {
    clearTimeout(state.searchTimer);
    const q = searchInput.value.trim();
    if (q.length < 2) {
      searchResults.replaceChildren();
      searchInfo.textContent = q ? 'Bitte mindestens zwei Zeichen eingeben.' : '';
      return;
    }
    state.searchTimer = setTimeout(() => search(q), 250);
  });

  return {
    element: section,
    analyze: analyse,
    getDraft: () => state.draft,
    destroy() {
      clearTimeout(state.searchTimer);
      state.searchAbort?.abort();
      revokePreview();
      section.remove();
    },
  };
}
