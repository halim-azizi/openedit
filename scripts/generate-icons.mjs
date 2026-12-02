import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderIconPng(size, maskable) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = maskable ? 0 : Math.round(size * 0.06);
  const corner = maskable ? 0 : Math.round(size * 0.18);

  const docLeft = Math.round(size * (maskable ? 0.28 : 0.24));
  const docRight = Math.round(size * (maskable ? 0.72 : 0.74));
  const docTop = Math.round(size * (maskable ? 0.24 : 0.2));
  const docBottom = Math.round(size * (maskable ? 0.78 : 0.8));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      let inBg = true;
      if (!maskable) {
        const dx = Math.max(pad + corner - x, 0, x - (size - 1 - pad - corner));
        const dy = Math.max(pad + corner - y, 0, y - (size - 1 - pad - corner));
        if (x < pad || x > size - 1 - pad || y < pad || y > size - 1 - pad) {
          inBg = false;
        } else if (dx * dx + dy * dy > corner * corner) {
          inBg = false;
        }
      }

      if (!inBg) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Diagonal blue-to-teal gradient
      const t = (x + y) / (2 * size);
      let r = Math.round(29 + (15 - 29) * t);
      let g = Math.round(78 + (118 - 78) * t);
      let b = Math.round(216 + (110 - 216) * t);
      let a = 255;

      // White document page silhouette
      const foldSize = Math.round((docRight - docLeft) * 0.28);
      const inDoc =
        x >= docLeft &&
        x <= docRight &&
        y >= docTop &&
        y <= docBottom &&
        x - (docRight - foldSize) + (docTop - y) <= 0;

      if (inDoc) {
        r = 255;
        g = 255;
        b = 255;

        const barLeft = docLeft + Math.round((docRight - docLeft) * 0.16);
        const barH = Math.max(3, Math.round(size * 0.045));
        const y1 = docTop + Math.round((docBottom - docTop) * 0.38);
        const y2 = docTop + Math.round((docBottom - docTop) * 0.56);
        const y3 = docTop + Math.round((docBottom - docTop) * 0.74);

        if (y >= y1 && y <= y1 + barH && x >= barLeft && x <= docRight - Math.round(size * 0.12)) {
          r = 29;
          g = 78;
          b = 216;
        } else if (
          y >= y2 &&
          y <= y2 + barH &&
          x >= barLeft &&
          x <= docRight - Math.round(size * 0.18)
        ) {
          r = 15;
          g = 118;
          b = 110;
        } else if (
          y >= y3 &&
          y <= y3 + barH &&
          x >= barLeft &&
          x <= docRight - Math.round(size * 0.24)
        ) {
          r = 100;
          g = 116;
          b = 139;
        }
      }

      // Accent edit badge bottom-right
      const cx = Math.round(size * (maskable ? 0.68 : 0.72));
      const cy = Math.round(size * (maskable ? 0.72 : 0.74));
      const rad = Math.round(size * 0.09);
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= rad * rad) {
        r = 245;
        g = 158;
        b = 11;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(path.join(outDir, 'icon-192.png'), renderIconPng(192, false));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), renderIconPng(512, false));
fs.writeFileSync(path.join(outDir, 'icon-maskable-512.png'), renderIconPng(512, true));
console.log('Generated PNG PWA icons in public/icons/');
