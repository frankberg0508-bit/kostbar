// Erzeugt die Legacy-Launcher-PNGs aus derselben Bildidee wie das adaptive
// Vektor-Icon. Keine zusätzliche Bildbibliothek nötig; supersampling + zlib.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WURZEL = new URL('..', import.meta.url).pathname;
const RES = join(WURZEL, 'android/app/src/main/res');
const DICHTEN = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const SS = 4;

const hex = (wert) => [parseInt(wert.slice(1, 3), 16), parseInt(wert.slice(3, 5), 16), parseInt(wert.slice(5, 7), 16), 255];
const mische = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const imKreis = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const inEllipse = (x, y, cx, cy, rx, ry, winkel) => {
  const c = Math.cos(-winkel), s = Math.sin(-winkel);
  const dx = x - cx, dy = y - cy;
  const px = dx * c - dy * s, py = dx * s + dy * c;
  return (px / rx) ** 2 + (py / ry) ** 2 <= 1;
};
const abstandPunkt = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
const bezier = (t, p0, p1, p2) => [
  (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0],
  (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1],
];
const naheKurve = (x, y, p0, p1, p2, dicke) => {
  let alt = [p0[0], p0[1]];
  for (let i = 1; i <= 48; i += 1) {
    const neu = bezier(i / 48, p0, p1, p2);
    if (abstandPunkt(x, y, alt[0], alt[1], neu[0], neu[1]) <= dicke) return true;
    alt = neu;
  }
  return false;
};

const FARBEN = {
  hintergrund: hex('#FBF7ED'),
  teller: hex('#FFF9EC'),
  ring: hex('#E1A139'),
  gruen: hex('#4E7A3D'),
  hell: hex('#FFFDF7'),
  blatt: hex('#7B9D45'),
  stiel: hex('#31562C'),
  orange: hex('#D96A2E'),
  gelb: hex('#E5A638'),
  gruenPunkt: hex('#769D43'),
};

function farbe(x, y) {
  let farbe = FARBEN.hintergrund;
  if (imKreis(x, y, 256, 256, 192)) farbe = FARBEN.teller;
  if (imKreis(x, y, 256, 256, 178)) farbe = FARBEN.teller;
  if (imKreis(x, y, 256, 256, 202) && !imKreis(x, y, 256, 256, 178)) farbe = FARBEN.ring;
  if (imKreis(x, y, 256, 270, 132)) farbe = FARBEN.gruen;
  if (imKreis(x, y, 256, 270, 112)) farbe = FARBEN.hell;
  if (naheKurve(x, y, [154, 288], [256, 346], [410, 288], 11)) farbe = FARBEN.gruen;
  if (inEllipse(x, y, 235, 190, 38, 68, -0.72)) farbe = FARBEN.gruen;
  if (inEllipse(x, y, 314, 245, 68, 38, 0.24)) farbe = FARBEN.blatt;
  if (abstandPunkt(x, y, 247, 148, 282, 238) <= 7) farbe = FARBEN.stiel;
  if (imKreis(x, y, 286, 298, 26)) farbe = FARBEN.orange;
  if (imKreis(x, y, 220, 306, 17)) farbe = FARBEN.gelb;
  if (imKreis(x, y, 309, 251, 13)) farbe = FARBEN.gruenPunkt;
  return farbe;
}

const crcTabelle = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTabelle[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (typ, daten) => {
  const l = Buffer.alloc(4); l.writeUInt32BE(daten.length);
  const t = Buffer.from(typ, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, daten])));
  return Buffer.concat([l, t, daten, crc]);
};

function png(size) {
  const roh = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    roh[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      const summe = [0, 0, 0, 0];
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const px = (x + (sx + 0.5) / SS) / size * 512;
          const py = (y + (sy + 0.5) / SS) / size * 512;
          const c = farbe(px, py);
          for (let i = 0; i < 4; i += 1) summe[i] += c[i];
        }
      }
      const offset = y * (size * 4 + 1) + 1 + x * 4;
      for (let i = 0; i < 4; i += 1) roh[offset + i] = Math.round(summe[i] / (SS * SS));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(roh, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

for (const [dichte, size] of Object.entries(DICHTEN)) {
  const ordner = join(RES, `mipmap-${dichte}`);
  mkdirSync(ordner, { recursive: true });
  const bild = png(size);
  for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) writeFileSync(join(ordner, name), bild);
  console.log(`${dichte}: ${size}x${size}`);
}
