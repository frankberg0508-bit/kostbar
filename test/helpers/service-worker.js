// Führt public/sw.js in einer VM mit nachgebauten Cache- und Netzwerkzugriffen aus.
// So prüfen die Tests das tatsächliche Cache-Verhalten statt den Quelltext zu mustern.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

export const SW_ORIGIN = 'https://kostbar.example';
export const swQuelle = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
export const IMAGE_CACHE = 'kostbar-bilder-1';
export const SHELL_CACHE = /const SHELL_CACHE = '([^']+)'/.exec(swQuelle)[1];
export const API_CACHE = 'kostbar-api-1';

export function serviceWorker(network = async () => new Response('', { status: 503 })) {
  const speicher = new Map();
  const handlers = new Map();
  const abrufe = [];
  const schluessel = key => new URL(key.url ?? key, SW_ORIGIN).href;

  function neuerCache() {
    const eintraege = new Map();
    return {
      match: async key => eintraege.get(schluessel(key))?.clone(),
      put: async (key, value) => { eintraege.set(schluessel(key), value.clone()); },
      delete: async key => eintraege.delete(schluessel(key)),
      keys: async () => [...eintraege.keys()].map(key => new Request(key)),
    };
  }

  const caches = {
    open: async name => {
      if (!speicher.has(name)) speicher.set(name, neuerCache());
      return speicher.get(name);
    },
    delete: async name => speicher.delete(name),
    keys: async () => [...speicher.keys()],
  };

  const netz = request => {
    abrufe.push(new URL(request.url ?? String(request)).href);
    return network(request);
  };

  vm.runInNewContext(swQuelle, {
    caches,
    Request,
    Response,
    Headers,
    URL,
    fetch: netz,
    self: {
      location: { origin: SW_ORIGIN },
      clients: { matchAll: async () => [] },
      addEventListener: (typ, handler) => handlers.set(typ, handler),
    },
  });

  return {
    cacheNamen: () => [...speicher.keys()],
    abrufe: () => [...abrufe],
    async eintraege(name) {
      const cache = speicher.get(name);
      if (!cache) return [];
      return (await cache.keys()).map(key => {
        const url = new URL(key.url);
        return url.pathname + url.search;
      });
    },
    // Liefert die Antwort des Workers oder undefined, wenn er den Request bewusst nicht behandelt.
    async anfrage(path, { method = 'GET', mode, destination } = {}) {
      const url = new URL(path, SW_ORIGIN).href;
      const request = mode
        ? { url, method, mode, destination: destination ?? '' }
        : new Request(url, { method });
      const gewartet = [];
      let antwort;
      const handler = handlers.get('fetch');
      if (!handler) throw new Error('Service Worker hat keinen fetch-Handler registriert');
      handler({
        request,
        waitUntil: arbeit => gewartet.push(arbeit),
        respondWith: arbeit => { antwort = arbeit; },
      });
      try {
        return antwort ? await antwort : undefined;
      } finally {
        await Promise.all(gewartet);
      }
    },
  };
}

// Wird die Datei direkt vom Testrunner gestartet, prüft sie sich selbst; beim Import bleibt sie reiner Helfer.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  test('Service Worker lädt und registriert einen fetch-Handler', async () => {
    const sw = serviceWorker();
    assert.equal((await sw.anfrage('/bilder/rezepte/quark.jpg')).status, 503);
  });
}
