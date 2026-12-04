// Lokale Android-Erinnerungen. Die fünf IDs gehören ausschließlich diesen Zeitplänen.
const IDS = { eintragen: [41001], trinken: [41011, 41012, 41013, 41014] };
const STUNDEN = { eintragen: [20], trinken: [9, 12, 15, 18] };
const EIGENE_IDS = Object.values(IDS).flat();
const KANAL = 'kostbar-erinnerungen';
let konto = null;
let wechsel = 0;
let kette = Promise.resolve();

function plugin() {
  const capacitor = globalThis.window?.Capacitor;
  if (!capacitor?.isNativePlatform?.() || capacitor.getPlatform?.() !== 'android') return null;
  const p = capacitor.Plugins?.LocalNotifications;
  return typeof p?.schedule === 'function' && typeof p?.cancel === 'function' ? p : null;
}

function nacheinander(arbeit) {
  const lauf = kette.then(arbeit);
  kette = lauf.catch(() => {});
  return lauf;
}

const abbrechen = (p, ids = EIGENE_IDS) => p.cancel({ notifications: ids.map(id => ({ id })) });

async function freigabe(p) {
  const status = await p.checkPermissions();
  if (status.display !== 'granted') return status.display;
  const { channels } = await p.listChannels();
  return channels.some(channel => channel.id === KANAL && channel.importance === 0) ? 'channel-blocked' : 'granted';
}

async function kanalAnlegen(p) {
  await p.createChannel({ id: KANAL, name: 'Kostbar-Erinnerungen',
    description: 'Tägliche Erinnerungen ans Eintragen und Trinken', importance: 3, visibility: 0 });
}

function geplante(pending, art, besitzer) {
  return Boolean(besitzer) && IDS[art].every(id => pending.some(eintrag => eintrag.id === id && eintrag.extra?.konto === besitzer));
}

async function planen(p, art, besitzer) {
  const notifications = STUNDEN[art].map((hour, index) => ({
    id: IDS[art][index],
    title: art === 'eintragen' ? 'Heute schon eingetragen?' : 'Zeit für ein Glas Wasser',
    body: art === 'eintragen' ? 'Du kannst deine Mahlzeiten für heute in Kostbar eintragen.' : 'Eine kleine Erinnerung ans Trinken.',
    schedule: { on: { hour, minute: 0, second: 0 } },
    channelId: KANAL, smallIcon: 'ic_stat_kostbar', iconColor: '#3ecf8e', autoCancel: true,
    extra: { konto: besitzer, erinnerung: art },
  }));
  try {
    await p.schedule({ notifications });
    const pending = await p.getPending();
    if (!geplante(pending.notifications, art, besitzer)) throw new Error('Android hat den Zeitplan nicht vollständig gespeichert.');
  } catch (error) {
    await abbrechen(p, IDS[art]);
    throw error;
  }
}

export const erinnerungen = {
  async kontoSetzen(neu, auswahl = {}) {
    konto = /^[1-9][0-9]*$/.test(String(neu ?? '')) ? String(neu) : null;
    const besitzer = konto;
    const stand = ++wechsel;
    const absicht = { eintragen: auswahl.eintragen === true, trinken: auswahl.trinken === true };
    return nacheinander(async () => {
      const p = plugin();
      if (!p || stand !== wechsel) return;
      await abbrechen(p);
      if (!besitzer || stand !== wechsel || await freigabe(p) !== 'granted') return;
      await kanalAnlegen(p);
      for (const art of Object.keys(IDS)) {
        if (stand !== wechsel) { await abbrechen(p); return; }
        if (absicht[art]) await planen(p, art, besitzer);
      }
      if (stand !== wechsel) await abbrechen(p);
    });
  },
  abstellen() {
    return this.kontoSetzen(null);
  },
  async setzen(art, an) {
    if (!Object.hasOwn(IDS, art)) throw new Error('Unbekannte Erinnerung.');
    const besitzer = konto;
    const stand = wechsel;
    return nacheinander(async () => {
      const p = plugin();
      if (!p) throw new Error('Erinnerungen sind in der Android-App verfügbar. Bitte gegebenenfalls die APK aktualisieren.');
      if (!besitzer || stand !== wechsel) throw new Error('Bitte zuerst am gewünschten Konto anmelden.');
      if (an) {
        if ((await p.checkPermissions()).display !== 'granted') await p.requestPermissions();
        if (stand !== wechsel) throw new Error('Das Konto wurde gewechselt. Bitte die Einstellung erneut öffnen.');
        await kanalAnlegen(p);
        if (await freigabe(p) !== 'granted') throw new Error('Android blockiert Benachrichtigungen. Bitte die Freigabe in den Android-App-Einstellungen prüfen.');
      }
      if (stand !== wechsel) throw new Error('Das Konto wurde gewechselt. Bitte die Einstellung erneut öffnen.');
      await abbrechen(p, IDS[art]);
      if (an) await planen(p, art, besitzer);
      if (stand !== wechsel) {
        await abbrechen(p);
        throw new Error('Das Konto wurde gewechselt. Die Erinnerung bleibt ausgeschaltet.');
      }
    });
  },
  async status() {
    await kette;
    const p = plugin();
    if (!p) return { android: false, konto, berechtigung: 'unavailable', anzahl: 0 };
    const berechtigung = await freigabe(p);
    const { notifications } = await p.getPending();
    const eintragen = geplante(notifications, 'eintragen', konto);
    const trinken = geplante(notifications, 'trinken', konto);
    return { android: true, konto, berechtigung, eintragen, trinken,
      anzahl: (eintragen ? 1 : 0) + (trinken ? 4 : 0) };
  },
};
