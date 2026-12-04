// Einbettbares Swipe-/Geschmacksmodul ohne Fremdpakete.
// Standard-API (optional per Optionen ersetzbar):
//   GET  /api/swipe?user_id=...&category=...&limit=...
//        -> Kartenliste oder { cards: [...] }
//   POST /api/swipe/:recipeId  { user_id, rating }
//        -> { recipe_id, rating, previous_rating }
// Ein Wisch löst ausschließlich eine Präferenz aus — keine Planung, kein Tagebuch.
//
// Nutzung:
//   import { createSwipeView } from '/swipe-view.js';
//   createSwipeView(document.querySelector('#geschmack'), { userId: 'lokal', limit: 10 });
// Dazu /swipe-view.css einbinden. Karten kommen aus der Tabelle recipes.
export const DEFAULT_USER_ID = 'lokal';
export const SWIPE_RATINGS = Object.freeze({ LIKE: 1, DISLIKE: -1, NONE: 0 });
export const SWIPE_CATEGORIES = Object.freeze([
  { key: 'fruehstueck', label: 'Frühstück' },
  { key: 'mittagessen', label: 'Mittagessen' },
  { key: 'abendbrot', label: 'Abendbrot' },
  { key: 'dessert', label: 'Dessert' },
  { key: 'getraenke', label: 'Getränke' },
  { key: 'snacks', label: 'Snacks' },
]);
const DEFAULT_LIMIT = 10;
const SWIPE_THRESHOLD = 80;

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const kid of kids.flat()) node.append(kid instanceof Node ? kid : document.createTextNode(kid ?? ''));
  return node;
};

const intFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const number = (v) => intFmt.format(Number.isFinite(Number(v)) ? Number(v) : 0);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const labelOf = (key) => SWIPE_CATEGORIES.find(c => c.key === key)?.label ?? '';
const initialOf = (card) => ((card.category || card.title || '?').trim().charAt(0) || '?').toUpperCase();
const reduceMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function requestJson(url, init) {
  let response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error('Keine Verbindung — bitte prüfe dein Netz und versuche es erneut.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Der Server hat nicht geantwortet (${response.status}).`), { status: response.status });
  return data;
}

function normalizeDeck(raw, category) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.cards) ? raw.cards : [];
  const seen = new Set();
  return list.filter(card => {
    const id = Number(card?.id);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) return false;
    const rating = Number(card.rating);
    if (rating === SWIPE_RATINGS.LIKE || rating === SWIPE_RATINGS.DISLIKE) return false;
    if (category && card.swipe_category && card.swipe_category !== category) return false;
    seen.add(id);
    return true;
  }).map(card => ({ ...card, id: Number(card.id), rating: SWIPE_RATINGS.NONE }));
}

export function createSwipeView(mount, options = {}) {
  if (!mount || typeof mount.append !== 'function') throw new TypeError('Ein Mount-Element wird erwartet');
  const userId = String(options.userId ?? DEFAULT_USER_ID);
  const categories = options.categories ?? SWIPE_CATEGORIES;
  const apiBase = String(options.apiBase ?? '').replace(/\/+$/, '');
  const loadDeck = options.loadDeck ?? (async ({ category, limit }) => {
    const query = new URLSearchParams({ user_id: userId, limit: String(limit) });
    if (category) query.set('category', category);
    return requestJson(`${apiBase}/api/swipe?${query}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
  });
  const saveRating = options.saveRating ?? (async ({ recipeId, rating }) => requestJson(
    `${apiBase}/api/swipe/${encodeURIComponent(recipeId)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ user_id: userId, rating }),
    },
  ));

  let category = options.category ?? '';
  let limit = Number(options.limit ?? DEFAULT_LIMIT);
  if (!Number.isFinite(limit) || limit < 1) limit = DEFAULT_LIMIT;
  let deck = [];
  let undoStack = [];
  let busy = false;
  let destroyed = false;
  let loadToken = 0;

  const root = el('section', { class: 'swipe-view', 'aria-label': 'Geschmack und Vorlieben' });
  const categorySelect = el('select', { id: 'swipe-category', 'aria-label': 'Kategorie für den Kartenstapel' });
  categorySelect.append(el('option', { value: '' }, 'Alle Kategorien'));
  for (const item of categories) categorySelect.append(el('option', { value: item.key }, item.label));
  categorySelect.value = category;

  const limitSelect = el('select', { id: 'swipe-limit', 'aria-label': 'Anzahl Karten' });
  for (const n of [5, 10, 20, 50]) limitSelect.append(el('option', { value: String(n) }, `${n} Karten`));
  if (![5, 10, 20, 50].includes(limit)) limitSelect.append(el('option', { value: String(limit) }, `${limit} Karten`));
  limitSelect.value = String(limit);

  const reloadButton = el('button', { class: 'swipe-button swipe-reload', type: 'button' }, 'Neu laden');
  const toolbar = el('div', { class: 'swipe-toolbar' },
    el('label', { class: 'swipe-field', for: 'swipe-category' }, categorySelect),
    el('label', { class: 'swipe-field', for: 'swipe-limit' }, limitSelect),
    reloadButton,
  );

  const stage = el('div', { class: 'swipe-stage', tabindex: '0', role: 'group', 'aria-label': 'Aktuelle Rezeptkarte' });
  const status = el('p', { class: 'swipe-status', role: 'status', 'aria-live': 'polite' });

  const dislikeButton = el('button', { class: 'swipe-button swipe-dislike', type: 'button', 'aria-keyshortcuts': 'ArrowLeft' },
    el('span', { class: 'swipe-button-main' }, 'Mag ich nicht'),
    el('span', { class: 'swipe-button-sub' }, 'nie wieder vorschlagen'),
  );
  const undoButton = el('button', { class: 'swipe-button swipe-undo', type: 'button', 'aria-keyshortcuts': 'Control+Z Meta+Z' }, 'Zurücknehmen');
  const likeButton = el('button', { class: 'swipe-button swipe-like', type: 'button', 'aria-keyshortcuts': 'ArrowRight' },
    el('span', { class: 'swipe-button-main' }, 'Mag ich'),
    el('span', { class: 'swipe-button-sub' }, 'öfter vorschlagen'),
  );
  const actions = el('div', { class: 'swipe-actions' }, dislikeButton, undoButton, likeButton);

  root.append(toolbar, stage, status, actions);
  mount.append(root);

  function setStatus(text, error = false) {
    status.textContent = text;
    status.classList.toggle('is-error', error);
  }

  function updateControls() {
    const hasCard = deck.length > 0;
    dislikeButton.disabled = busy || !hasCard;
    likeButton.disabled = busy || !hasCard;
    undoButton.disabled = busy || undoStack.length === 0;
    reloadButton.disabled = busy;
    categorySelect.disabled = busy;
    limitSelect.disabled = busy;
    root.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function media(card) {
    const frame = el('div', { class: 'swipe-card-media' });
    if (card.image_url) {
      const image = el('img', { class: 'swipe-card-image', src: card.image_url, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' });
      image.addEventListener('error', () => image.replaceWith(fallbackMedia(card)), { once: true });
      frame.append(image);
    } else {
      frame.append(fallbackMedia(card));
    }
    if (card.image_ai) frame.append(el('span', { class: 'swipe-ai-badge', title: 'KI-generiertes Bild, kein Foto' }, 'KI-Bild'));
    return frame;
  }

  function fallbackMedia(card) {
    return el('div', { class: 'swipe-card-placeholder', 'aria-hidden': 'true' }, initialOf(card));
  }

  function makeCard(card) {
    const article = el('article', { class: 'swipe-card', 'aria-label': `${card.title || 'Rezept'}, ${labelOf(card.swipe_category) || card.category || ''}` });
    const likeHint = el('div', { class: 'swipe-hint swipe-hint-like', 'aria-hidden': 'true' }, 'Mag ich');
    const dislikeHint = el('div', { class: 'swipe-hint swipe-hint-dislike', 'aria-hidden': 'true' }, 'Mag ich nicht');
    const body = el('div', { class: 'swipe-card-body' },
      el('div', { class: 'swipe-card-kicker' }, labelOf(card.swipe_category) || card.category || 'Rezept'),
      el('h3', { class: 'swipe-card-title' }, card.title || 'Ohne Titel'),
      el('p', { class: 'swipe-card-meta' },
        `${number(card.kcal)} kcal · ${number(card.carbs)} g KH · ${number(card.protein)} g Eiweiß · ${number(card.fat)} g Fett`),
      el('p', { class: 'swipe-card-extra' },
        [card.prep_min > 0 ? `${number(card.prep_min)} Min.` : null, card.servings > 0 ? `${number(card.servings)} Portion${Number(card.servings) === 1 ? '' : 'en'}` : null]
          .filter(Boolean).join(' · ') || 'Rezeptkarte'),
    );
    article.append(likeHint, dislikeHint, media(card), body);
    attachGestures(article);
    return article;
  }

  function renderEmpty(retry = false) {
    const box = el('div', { class: 'swipe-empty' });
    if (retry) {
      box.append(
        el('p', {}, 'Die Karten konnten nicht geladen werden.'),
        el('button', { class: 'swipe-button', type: 'button', onclick: load }, 'Erneut laden'),
      );
    } else {
      box.append(
        el('p', { class: 'swipe-empty-title' }, 'Keine offenen Karten.'),
        el('p', { class: 'swipe-empty-text' }, undoStack.length
          ? 'Mit „Zurücknehmen“ holst du deine letzte Entscheidung zurück.'
          : 'Wähle eine andere Kategorie oder lade später noch einmal.'),
      );
    }
    stage.replaceChildren(box);
  }

  function render() {
    if (!deck.length) renderEmpty();
    else stage.replaceChildren(makeCard(deck[0]));
    updateControls();
  }

  function focusStage() {
    if (!destroyed) stage.focus({ preventScroll: true });
  }

  async function load() {
    const token = ++loadToken;
    busy = true;
    updateControls();
    setStatus('Karten werden geladen …');
    stage.replaceChildren(el('div', { class: 'swipe-empty swipe-loading' }, 'Einen Moment …'));
    try {
      const result = await loadDeck({ userId, category, limit });
      if (destroyed || token !== loadToken) return;
      deck = normalizeDeck(result, category);
      undoStack = [];
      setStatus(deck.length ? `${deck.length} Karten bereit.` : 'Keine offenen Karten in dieser Auswahl.');
      render();
    } catch (error) {
      if (destroyed || token !== loadToken) return;
      deck = [];
      undoStack = [];
      setStatus(error.message, true);
      renderEmpty(true);
    } finally {
      if (!destroyed && token === loadToken) {
        busy = false;
        updateControls();
      }
    }
  }

  async function animateAway(cardElement, direction) {
    if (!cardElement || reduceMotion()) return;
    cardElement.classList.add('is-leaving');
    cardElement.style.transform = `translate3d(${direction === 'like' ? 115 : -115}%, 0, 0) rotate(${direction === 'like' ? 7 : -7}deg)`;
    cardElement.style.opacity = '0';
    await sleep(190);
  }

  function snapBack(cardElement) {
    if (!cardElement) return;
    cardElement.classList.remove('is-leaving');
    cardElement.style.transform = '';
    cardElement.style.opacity = '';
    cardElement.querySelectorAll('.swipe-hint').forEach(hint => { hint.style.opacity = ''; });
  }

  async function decide(direction) {
    if (busy || destroyed || !deck.length) return;
    const card = deck[0];
    const cardElement = stage.querySelector('.swipe-card');
    const rating = direction === 'like' ? SWIPE_RATINGS.LIKE : SWIPE_RATINGS.DISLIKE;
    busy = true;
    updateControls();
    try {
      await animateAway(cardElement, direction);
      const result = await saveRating({ userId, recipeId: card.id, rating });
      deck.shift();
      undoStack.push({ card, previousRating: result?.previous_rating ?? SWIPE_RATINGS.NONE });
      setStatus(direction === 'like'
        ? `„${card.title}“ gemerkt: mag ich.`
        : `„${card.title}“ gemerkt: nicht mehr vorschlagen.`);
      try { options.onChange?.({ recipeId: card.id, rating, previousRating: result?.previous_rating ?? 0 }); } catch { /* Ein Fremd-Callback darf die UI nicht blockieren. */ }
      render();
      focusStage();
    } catch (error) {
      snapBack(cardElement);
      setStatus(error.message, true);
    } finally {
      busy = false;
      updateControls();
    }
  }

  async function undo() {
    if (busy || destroyed || !undoStack.length) return;
    const last = undoStack[undoStack.length - 1];
    busy = true;
    updateControls();
    try {
      await saveRating({ userId, recipeId: last.card.id, rating: last.previousRating });
      undoStack.pop();
      deck.unshift(last.card);
      setStatus(`„${last.card.title}“ zurückgenommen.`);
      render();
      focusStage();
    } catch (error) {
      setStatus(error.message, true);
    } finally {
      busy = false;
      updateControls();
    }
  }

  function attachGestures(card) {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dragging = false;
    let horizontal = false;
    let pointerId = null;

    const hints = () => ({
      like: card.querySelector('.swipe-hint-like'),
      dislike: card.querySelector('.swipe-hint-dislike'),
    });

    const paint = (offset) => {
      dx = offset;
      card.style.transform = reduceMotion()
        ? `translate3d(${offset}px, 0, 0)`
        : `translate3d(${offset}px, 0, 0) rotate(${offset / 28}deg)`;
      card.style.opacity = String(clamp(1 - Math.abs(offset) / 900, 0.55, 1));
      const { like, dislike } = hints();
      if (like) like.style.opacity = String(offset > 0 ? clamp(offset / SWIPE_THRESHOLD, 0, 1) : 0);
      if (dislike) dislike.style.opacity = String(offset < 0 ? clamp(-offset / SWIPE_THRESHOLD, 0, 1) : 0);
    };

    const reset = () => {
      dragging = false;
      horizontal = false;
      pointerId = null;
      card.classList.remove('is-dragging');
      card.style.transform = '';
      card.style.opacity = '';
      const { like, dislike } = hints();
      if (like) like.style.opacity = '';
      if (dislike) dislike.style.opacity = '';
      dx = 0;
    };

    const start = (x, y, id = null) => {
      if (busy || destroyed) return;
      dragging = true;
      horizontal = false;
      startX = x;
      startY = y;
      pointerId = id;
      dx = 0;
      card.classList.add('is-dragging');
    };

    const move = (x, y) => {
      if (!dragging) return;
      const offset = x - startX;
      const vertical = y - startY;
      if (!horizontal) {
        if (Math.abs(offset) < 6) return;
        if (Math.abs(vertical) > Math.abs(offset)) { reset(); return; }
        horizontal = true;
      }
      paint(offset);
    };

    const finish = () => {
      if (!dragging) return;
      const offset = dx;
      reset();
      if (Math.abs(offset) >= SWIPE_THRESHOLD) decide(offset > 0 ? 'like' : 'dislike');
    };

    if ('PointerEvent' in window) {
      card.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        start(event.clientX, event.clientY, event.pointerId);
        card.setPointerCapture?.(event.pointerId);
      });
      card.addEventListener('pointermove', (event) => {
        if (!dragging || (pointerId != null && event.pointerId !== pointerId)) return;
        if (horizontal && event.cancelable) event.preventDefault();
        move(event.clientX, event.clientY);
      }, { passive: false });
      card.addEventListener('pointerup', (event) => {
        if (pointerId != null && event.pointerId !== pointerId) return;
        finish();
      });
      card.addEventListener('pointercancel', reset);
      card.addEventListener('lostpointercapture', () => { if (dragging) reset(); });
    } else {
      card.addEventListener('touchstart', (event) => {
        const touch = event.changedTouches?.[0];
        if (touch) start(touch.clientX, touch.clientY);
      }, { passive: true });
      card.addEventListener('touchmove', (event) => {
        const touch = event.changedTouches?.[0];
        if (!touch) return;
        move(touch.clientX, touch.clientY);
        if (horizontal && event.cancelable) event.preventDefault();
      }, { passive: false });
      card.addEventListener('touchend', finish);
      card.addEventListener('touchcancel', reset);
      card.addEventListener('mousedown', (event) => { if (event.button === 0) start(event.clientX, event.clientY); });
      window.addEventListener('mousemove', (event) => { if (dragging) move(event.clientX, event.clientY); });
      window.addEventListener('mouseup', () => { if (dragging) finish(); });
    }
  }

  dislikeButton.addEventListener('click', () => decide('dislike'));
  likeButton.addEventListener('click', () => decide('like'));
  undoButton.addEventListener('click', undo);
  reloadButton.addEventListener('click', load);
  categorySelect.addEventListener('change', () => { category = categorySelect.value; load(); });
  limitSelect.addEventListener('change', () => { limit = Number(limitSelect.value); load(); });

  stage.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      decide('like');
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      decide('dislike');
    }
  });

  updateControls();
  load();

  return {
    root,
    element: root,
    reload: load,
    destroy() {
      destroyed = true;
      loadToken += 1;
      root.remove();
    },
    get state() {
      return { category, limit, busy, remaining: deck.length, undoable: undoStack.length, current: deck[0] ?? null };
    },
  };
}
