// Foto-Erfassung als Entwurf: strikte Foto-/Provider-Prüfung, manueller Fallback, Client-Vertrag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePhotoBytes, parsePhotoDataUrl, photoFromRequest, validateProviderResponse,
  createPhotoEstimator, photoEstimatorFromEnv, createPhotoDraft,
  PRODUCT_SEARCH_ENDPOINT,
} from '../src/photo-estimation.js';
import {
  validatePhotoFile, nutritionForAmount, productSearchUrl, photoRequestBody,
  MAX_SOURCE_BYTES,
} from '../public/photo-capture.js';

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');
const PNG = `data:image/png;base64,${PNG_BASE64}`;
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('testjpeg')]);
const JPEG = `data:image/jpeg;base64,${JPEG_BYTES.toString('base64')}`;
const WEBP_BYTES = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x18, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.from('test')]);
const WEBP = `data:image/webp;base64,${WEBP_BYTES.toString('base64')}`;

const providerAnswer = (items = [], notes = null) => new Response(JSON.stringify({ items, notes }), {
  status: 200, headers: { 'content-type': 'application/json' },
});
const fields = (fn) => {
  try { fn(); } catch (e) { return e.errors.map(x => x.field); }
  return [];
};

test('Foto: Data-URL, Signatur und Größe werden streng geprüft', () => {
  for (const [url, mime, bytes] of [[PNG, 'image/png', PNG_BYTES.length], [JPEG, 'image/jpeg', JPEG_BYTES.length], [WEBP, 'image/webp', WEBP_BYTES.length]]) {
    const p = parsePhotoDataUrl(url);
    assert.equal(p.mime, mime);
    assert.equal(p.bytes, bytes);
    assert.ok(Buffer.isBuffer(p.buffer));
  }
  assert.equal(parsePhotoBytes(PNG_BYTES, 'image/png').bytes, PNG_BYTES.length);
  // MIME und echte Signatur müssen zusammenpassen.
  assert.throws(() => parsePhotoBytes(PNG_BYTES, 'image/jpeg'), e => e.status === 400 && e.errors[0].field === 'photo');
  assert.throws(() => parsePhotoDataUrl('data:image/gif;base64,R0lGODlhAQABAAAAACw='), e => e.status === 400);
  assert.throws(() => parsePhotoDataUrl('data:image/png;base64,%%%%'), e => e.status === 400);
  assert.throws(() => parsePhotoDataUrl('data:image/png;base64,' + PNG_BASE64 + '\n'), e => e.status === 400);
  assert.throws(() => parsePhotoDataUrl(''), e => e.status === 400);
  // Grenze vor dem Base64-Dekodieren: kleine Obergrenze wird sauber als 413 gemeldet.
  assert.throws(() => parsePhotoDataUrl(PNG, { maxBytes: 8 }), e => e.status === 413);
  assert.throws(() => parsePhotoBytes(Buffer.alloc(9, 0xff), 'image/jpeg', { maxBytes: 8 }), e => e.status === 413);
  assert.deepEqual(fields(() => photoFromRequest({})), ['photo']);
});

test('Providerantwort: nur vollständige, plausible Werte; nichts wird aufgefüllt', () => {
  const ok = validateProviderResponse({
    items: [{ name: '  Haferbrei  ', portion: '1 Schale', grams: 250, confidence: 0.82,
      nutrition: { kcal: 320.04, carbs: 48.06, protein: 12, fat: 6.08 } }],
    notes: '  grobe Schätzung ',
  });
  assert.equal(ok.notes, 'grobe Schätzung');
  assert.deepEqual(ok.items[0], {
    name: 'Haferbrei', portion: '1 Schale', grams: 250, confidence: 0.82,
    nutrition: { kcal: 320, carbs: 48.1, protein: 12, fat: 6.1 },
    estimated: true, source: 'provider', confirmed: false, needsCatalogMatch: false,
  });
  // Ohne Nährwerte bleibt der Katalogbezug offen; es werden keine 0-Werte erfunden.
  const ohne = validateProviderResponse({ items: [{ name: 'Apfel' }] });
  assert.equal(ohne.items[0].nutrition, null);
  assert.equal(ohne.items[0].needsCatalogMatch, true);
  assert.equal(ohne.items[0].estimated, true);
  assert.deepEqual(validateProviderResponse({ items: [] }), { items: [], notes: null });

  for (const bad of [
    null, [], {}, { items: 'x' },
    { items: [{ name: '' }] },
    { items: [{ name: 'X', nutrition: { kcal: 100, carbs: 10, protein: 2 } }] }, // unvollständig
    { items: [{ name: 'X', nutrition: { kcal: '100', carbs: 10, protein: 2, fat: 1 } }] },
    { items: [{ name: 'X', nutrition: { kcal: 100, carbs: -1, protein: 2, fat: 1 } }] },
    { items: [{ name: 'X', grams: Number.POSITIVE_INFINITY }] },
    { items: [{ name: 'X', confidence: 1.2 }] },
    { items: Array.from({ length: 13 }, (_, i) => ({ name: `X${i}` })) },
    { items: [], notes: 42 },
  ]) {
    assert.throws(() => validateProviderResponse(bad), e => e.status === 502 && e.errors[0].field === 'provider');
  }
});

test('Manueller Modus ohne Provider: Foto nur im Request, Suche statt Erfindung, keine Buchung', async () => {
  const draft = await createPhotoDraft({ photo: JPEG });
  assert.equal(draft.status, 'review');
  assert.equal(draft.mode, 'manual');
  assert.equal(draft.autoLogged, false);
  assert.equal(draft.requiresConfirmation, true);
  assert.deepEqual(draft.items, []);
  assert.deepEqual(draft.photo, { keptInRequest: true, persisted: false, mime: 'image/jpeg', bytes: JPEG_BYTES.length });
  assert.equal(draft.search.endpoint, PRODUCT_SEARCH_ENDPOINT);
  assert.equal(draft.search.autoLogged, false);
  assert.match(draft.message, /nicht gespeichert/i);
  assert.match(draft.message, /Suche/i);
  // Die Data-URL wird nie in der Antwort wiederholt.
  assert.ok(!JSON.stringify(draft).includes(JPEG_BYTES.toString('base64').slice(0, 20)));
  assert.equal((await createPhotoDraft({ photo: PNG })).photo.mime, 'image/png');
  await assert.rejects(createPhotoDraft({}), e => e.status === 400 && e.errors[0].field === 'photo');
});

test('Provider-Adapter: konfigurierter Endpoint, Token nur im Header, Antwort streng geprüft', async () => {
  const calls = [];
  const estimator = createPhotoEstimator({
    endpoint: 'https://foto.example.test/estimate', token: 'streng-geheim',
    fetchImpl: async (url, opt) => {
      calls.push({ url, opt, body: JSON.parse(opt.body) });
      return providerAnswer([{ name: 'Suppe', portion: '1 Teller', nutrition: { kcal: 240, carbs: 30, protein: 8, fat: 9 } }]);
    },
  });
  const draft = await createPhotoDraft({ photo: PNG }, { estimator });
  assert.equal(draft.mode, 'provider');
  assert.equal(draft.autoLogged, false);
  assert.equal(draft.requiresConfirmation, true);
  assert.equal(draft.items[0].estimated, true);
  assert.equal(draft.items[0].source, 'provider');
  assert.equal(draft.items[0].confirmed, false);
  assert.equal(draft.items[0].nutrition.kcal, 240);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://foto.example.test/estimate');
  assert.equal(calls[0].opt.method, 'POST');
  assert.equal(calls[0].opt.redirect, 'error');
  assert.equal(calls[0].opt.headers.authorization, 'Bearer streng-geheim');
  assert.equal(calls[0].body.image.mime, 'image/png');
  assert.equal(calls[0].body.image.base64, PNG_BASE64);
  // Weder Objekt noch Entwurf enthalten das Geheimnis oder die Data-URL.
  assert.ok(!JSON.stringify(estimator).includes('streng-geheim'));
  assert.ok(!JSON.stringify(draft).includes('streng-geheim'));
  assert.ok(!JSON.stringify(draft).includes(PNG_BASE64.slice(0, 20)));
});

test('Provider-Fehler: keine Geheimnisse, klare 502/503, Zeitlimit und Antwortgrenze', async () => {
  const endpoint = 'https://foto.example.test/estimate';
  const geheim = 'nie-im-fehler';
  const netz = createPhotoEstimator({ endpoint, token: geheim,
    fetchImpl: async () => { throw new Error(`kaputt ${geheim}`); } });
  await assert.rejects(createPhotoDraft({ photo: PNG }, { estimator: netz }), (e) => {
    assert.equal(e.status, 503);
    assert.ok(!e.message.includes(geheim));
    assert.ok(!e.message.includes(endpoint));
    return true;
  });
  const langsam = createPhotoEstimator({ endpoint,
    fetchImpl: async () => { throw Object.assign(new Error('abort'), { name: 'AbortError' }); } });
  await assert.rejects(createPhotoDraft({ photo: PNG }, { estimator: langsam }), e => e.status === 503 && /rechtzeitig/.test(e.message));
  const kaputt = createPhotoEstimator({ endpoint,
    fetchImpl: async () => new Response('kein json', { status: 200 }) });
  await assert.rejects(createPhotoDraft({ photo: PNG }, { estimator: kaputt }), e => e.status === 502);
  const zuGross = createPhotoEstimator({ endpoint, maxResponseBytes: 8,
    fetchImpl: async () => providerAnswer([{ name: 'X' }]) });
  await assert.rejects(createPhotoDraft({ photo: PNG }, { estimator: zuGross }), e => e.status === 502);
  let gelesen = 0, abgebrochen = false;
  const endlos = new ReadableStream({
    pull(controller) { gelesen++; controller.enqueue(new Uint8Array(8)); },
    cancel() { abgebrochen = true; },
  });
  const streamZuGross = createPhotoEstimator({ endpoint, maxResponseBytes: 12,
    fetchImpl: async () => new Response(endlos, { status: 200, headers: { 'content-type': 'application/json' } }) });
  await assert.rejects(createPhotoDraft({ photo: PNG }, { estimator: streamZuGross }), e => e.status === 502 && /zu groß/.test(e.errors[0].message));
  assert.ok(gelesen < 10, `Antwort wurde trotz Grenze ${gelesen}-mal gelesen`);
  assert.equal(abgebrochen, true);
  const abgelehnt = createPhotoEstimator({ endpoint,
    fetchImpl: async () => new Response(JSON.stringify({ error: 'geheim' }), { status: 401 }) });
  await assert.rejects(createPhotoDraft({ photo: PNG }, { estimator: abgelehnt }), (e) => {
    assert.equal(e.status, 502);
    assert.match(e.message, /HTTP 401/);
    assert.ok(!e.message.includes('geheim'));
    return true;
  });
});

test('Environment: ohne Endpoint manuell, Endpoint nur HTTPS ohne eingebettete Geheimnisse', () => {
  assert.equal(photoEstimatorFromEnv({}), null);
  assert.equal(photoEstimatorFromEnv({ PHOTO_ESTIMATION_TOKEN: 'nur-token' }), null);
  const e = photoEstimatorFromEnv({ PHOTO_ESTIMATION_URL: 'https://foto.example.test/x' });
  assert.ok(e);
  assert.equal(e.hasCredentials, false);
  assert.equal(photoEstimatorFromEnv({ PHOTO_ESTIMATION_URL: 'https://foto.example.test/x', PHOTO_ESTIMATION_TOKEN: ' abc ' }).hasCredentials, true);
  assert.throws(() => photoEstimatorFromEnv({ PHOTO_ESTIMATION_URL: 'http://foto.example.test/x' }), /https/);
  assert.throws(() => photoEstimatorFromEnv({ PHOTO_ESTIMATION_URL: 'https://user:pass@foto.example.test/x' }), /Zugangsdaten/);
  assert.throws(() => photoEstimatorFromEnv({ PHOTO_ESTIMATION_URL: 'https://foto.example.test/x?token=abc' }), /Parameter/);
});

test('Client: Datei-, MIME-, Größenprüfung und zwei Upload-Verträge', async () => {
  assert.deepEqual(validatePhotoFile({ type: 'image/jpeg', size: 1234 }), { ok: true, error: null });
  assert.equal(validatePhotoFile({ type: 'image/gif', size: 1234 }).ok, false);
  assert.equal(validatePhotoFile({ type: 'image/png', size: 0 }).ok, false);
  assert.equal(validatePhotoFile({ type: 'image/png', size: MAX_SOURCE_BYTES + 1 }).ok, false);
  assert.equal(validatePhotoFile(null).ok, false);

  const blob = new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' });
  const form = await photoRequestBody(blob, { mode: 'blob' });
  assert.equal(form.mode, 'blob');
  assert.equal(form.headers['content-type'], undefined);
  assert.ok(form.body instanceof FormData);
  assert.equal(form.body.get('photo').type, 'image/jpeg');
  await assert.rejects(photoRequestBody(blob, { mode: 'x' }), /Upload-Modus/);
});

test('Client: gemeinsame Suche und Nährwerte nur aus vorhandenen Katalogwerten', () => {
  assert.equal(productSearchUrl('/api/products', 'Hafer & Milch'), '/api/products?q=Hafer%20%26%20Milch&limit=8');
  assert.equal(productSearchUrl('/api/products?x=1', 'Apfel', 5), '/api/products?x=1&q=Apfel&limit=5');
  assert.deepEqual(nutritionForAmount({ kcal: 68, carbs: 4.1, sugar: null, protein: 12, fat: 0.2 }, 150),
    { kcal: 102, carbs: 6.2, sugar: null, protein: 18, fat: 0.3 });
  assert.deepEqual(nutritionForAmount({}, 100), { kcal: null, carbs: null, sugar: null, protein: null, fat: null });
  assert.equal(nutritionForAmount({ kcal: 100 }, 0), null);
  assert.equal(nutritionForAmount({ kcal: 100 }, 5001), null);
});
