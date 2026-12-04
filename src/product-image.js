import { HttpError } from './recipes.js';

const OFF_IMAGE_HOSTS = new Set(['images.openfoodfacts.org', 'static.openfoodfacts.org']);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 8 * 1024 * 1024;

export function openFoodFactsImage(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && OFF_IMAGE_HOSTS.has(url.hostname)
    ? url : null;
}

export async function loadProductImage(product, network = fetch) {
  const url = openFoodFactsImage(product?.image_url_remote);
  if (!url) throw new HttpError(404, 'Kein Open-Food-Facts-Bild vorhanden');
  let response;
  try { response = await network(url, { redirect: 'error', signal: AbortSignal.timeout(10000) }); }
  catch { throw new HttpError(502, 'Das Produktbild ist gerade nicht erreichbar'); }
  if (response.status === 404) throw new HttpError(404, 'Das Produktbild wurde nicht gefunden');
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !response.body || !IMAGE_TYPES.has(type) || Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel();
    throw new HttpError(502, 'Open Food Facts hat kein passendes Produktbild geliefert');
  }
  const parts = [];
  let length = 0;
  for await (const part of response.body) {
    length += part.byteLength;
    if (length > MAX_BYTES) throw new HttpError(502, 'Das Produktbild ist zu groß');
    parts.push(part);
  }
  return { type, body: Buffer.concat(parts, length) };
}
