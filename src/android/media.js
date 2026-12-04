// Native Kamera, Galerie/Dateiauswahl und Barcode. Die Aufnahme wird erst auf
// ausdrücklichen Wunsch gespeichert. Fotos bleiben im privaten App-Speicher
// (Directory.Data), nie in der Galerie und nie im Web-Speicher.
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { Directory, Filesystem } from '@capacitor/filesystem';

export const FOTO_ORDNER = 'fotos';
export const MAX_FOTO_BYTES = 12 * 1024 * 1024;
const TYPEN = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const saubererName = (name) => String(name ?? '').replace(/[^A-Za-z0-9._-]/g, '').replace(/^\.+/, '').slice(0, 120);
const zeitName = (prefix, ext) => `${prefix}-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 15)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

function datenUrlTeile(dataUrl) {
  const treffer = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl ?? ''));
  if (!treffer) throw new Error('Kein gültiges Bildformat (JPEG, PNG oder WebP erwartet).');
  return { mime: treffer[1], base64: treffer[2].replace(/\s+/g, ''), ext: TYPEN[treffer[1]] ?? 'jpg' };
}

export function createMediaStore({ filesystem = Filesystem, directory = Directory.Data } = {}) {
  const dateiPfad = (name) => `${FOTO_ORDNER}/${saubererName(name)}`;

  async function speichern(dataUrl, { prefix = 'foto' } = {}) {
    const { base64, ext } = datenUrlTeile(dataUrl);
    const groesse = Math.floor(base64.length * 3 / 4);
    if (groesse > MAX_FOTO_BYTES) throw new Error('Das Foto ist zu groß (höchstens 12 MB).');
    const name = zeitName(prefix, ext);
    const path = dateiPfad(name);
    await filesystem.writeFile({ path, data: base64, directory, recursive: true });
    let uri = null;
    try { uri = (await filesystem.getUri({ path, directory })).uri; } catch { /* Anzeige bleibt optional */ }
    return { name, path, uri, bytes: groesse };
  }

  async function liste() {
    try {
      const { files } = await filesystem.readdir({ path: FOTO_ORDNER, directory });
      return files
        .filter((datei) => datei.type === 'file' && /\.(jpe?g|png|webp)$/i.test(datei.name))
        .sort((a, b) => Number(b.mtime ?? 0) - Number(a.mtime ?? 0))
        .map((datei) => ({ name: datei.name, path: dateiPfad(datei.name), uri: datei.uri ?? null, size: Number(datei.size ?? 0), mtime: Number(datei.mtime ?? 0) }));
    } catch (error) {
      if (/not found|no such file|does not exist/i.test(String(error?.message ?? ''))) return [];
      throw error;
    }
  }

  async function lesen(name) {
    const path = dateiPfad(name);
    const { data } = await filesystem.readFile({ path, directory });
    if (typeof data !== 'string') throw new Error('Foto konnte nicht gelesen werden.');
    const ext = String(name).split('.').pop()?.toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    let uri = null;
    try { uri = (await filesystem.getUri({ path, directory })).uri; } catch { /* Anzeige bleibt optional */ }
    return { name, path, uri, dataUrl: `data:${mime};base64,${data}` };
  }

  return { speichern, liste, lesen };
}

export const mediaStore = createMediaStore();

export async function fotoAufnehmen() {
  const foto = await Camera.getPhoto({
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Camera,
    quality: 85,
    width: 1600,
    height: 1600,
    correctOrientation: true,
    saveToGallery: false,
    allowEditing: false,
  });
  if (!foto.dataUrl) throw new Error('Die Kamera hat kein Bild geliefert.');
  return { dataUrl: foto.dataUrl, mime: `image/${foto.format || 'jpeg'}`, quelle: 'kamera' };
}

export async function fotoAusGalerie() {
  const foto = await Camera.getPhoto({
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Photos,
    quality: 90,
    width: 2000,
    height: 2000,
    correctOrientation: true,
    saveToGallery: false,
    allowEditing: false,
  });
  if (!foto.dataUrl) throw new Error('Die Dateiauswahl hat kein Bild geliefert.');
  return { dataUrl: foto.dataUrl, mime: `image/${foto.format || 'jpeg'}`, quelle: 'datei' };
}

export async function barcodeScannen() {
  const unterstuetzt = await BarcodeScanner.isSupported().catch(() => ({ supported: false }));
  if (!unterstuetzt.supported) throw new Error('Barcode-Scanner wird auf diesem Gerät nicht unterstützt.');
  try {
    const modul = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!modul.available) {
      await BarcodeScanner.installGoogleBarcodeScannerModule();
      throw new Error('Der Barcode-Scanner wird gerade installiert. Bitte danach erneut scannen.');
    }
  } catch (error) {
    if (/installiert/i.test(String(error?.message ?? ''))) throw error;
    // Ohne Play-Services-Modul bleibt der native Scan trotzdem versuchbar.
  }
  const { barcodes } = await BarcodeScanner.scan({ autoZoom: true });
  const code = (barcodes ?? []).map((b) => String(b.rawValue ?? '').trim()).find((wert) => /^\d{6,14}$/.test(wert));
  if (!code) throw new Error('Kein Barcode erkannt.');
  return { code, format: (barcodes ?? [])[0]?.format ?? null };
}

export async function persistiereFoto(dataUrl, options) {
  return mediaStore.speichern(dataUrl, options);
}

export async function listeFotos() {
  return mediaStore.liste();
}

export async function ladeFoto(name) {
  return mediaStore.lesen(name);
}
