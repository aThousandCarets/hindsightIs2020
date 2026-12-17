import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POLY = (0xedb80000 | 0x8320) >>> 0;
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k += 1) c = (c & 1) ? (POLY ^ (c >>> 1)) >>> 0 : (c >>> 1);
  return c;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.allocUnsafe(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(w, h, rgba, opaque) {
  const ch = opaque ? 3 : 4;
  const raw = Buffer.allocUnsafe(h * (1 + w * ch));
  for (let y = 0; y < h; y += 1) {
    const row = y * (1 + w * ch);
    raw[row] = 0;
    for (let x = 0; x < w; x += 1) {
      const si = (y * w + x) * 4;
      const di = row + 1 + x * ch;
      raw[di] = rgba[si];
      raw[di + 1] = rgba[si + 1];
      raw[di + 2] = rgba[si + 2];
      if (!opaque) raw[di + 3] = rgba[si + 3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = opaque ? 2 : 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

const C = {
  bg: [0x17, 0x15, 0x14], border: [0x57, 0x50, 0x4a], fog: [0x32, 0x2e, 0x2b],
  path: [0xeb, 0xe2, 0xd2], void: [0x14, 0x12, 0x11], finish: [0xfa, 0xcc, 0x15], start: [0x22, 0xc5, 0x5e],
};

const CELLS = [
  [11, 11, 12, 12, 2, C.fog, null, 0],
  [26, 11, 12, 12, 2, C.path, C.finish, 2.5],
  [41, 11, 12, 12, 2, C.fog, null, 0],
  [11, 26, 12, 12, 2, C.fog, null, 0],
  [26, 26, 12, 12, 2, C.path, null, 0],
  [41, 26, 12, 12, 2, C.path, null, 0],
  [11, 41, 12, 12, 2, C.void, C.border, 1.2],
  [26, 41, 12, 12, 2, C.fog, null, 0],
  [41, 41, 12, 12, 2, C.path, C.start, 2.5],
];

function sdRect(px, py, [rx, ry, rw, rh, rad]) {
  const qx = Math.abs(px - (rx + rw / 2)) - (rw / 2 - rad);
  const qy = Math.abs(py - (ry + rh / 2)) - (rh / 2 - rad);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

function sampleColor(vx, vy, shapes, base) {
  let col = base;
  for (const s of shapes) {
    const d = sdRect(vx, vy, s);
    const halfSw = s[7] / 2;
    if (s[6] && Math.abs(d) <= halfSw) col = [...s[6], 255];
    else if (d <= 0) col = [...s[5], 255];
  }
  return col;
}

function renderIcon(size, scale, shapes, base) {
  const buf = new Uint8Array(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < 3; sy += 1) {
        for (let sx = 0; sx < 3; sx += 1) {
          const vx = 32 + (x + (sx + 0.5) / 3 - half) / scale;
          const vy = 32 + (y + (sy + 0.5) / 3 - half) / scale;
          const c = sampleColor(vx, vy, shapes, base);
          r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
        }
      }
      const i = (y * size + x) * 4;
      buf[i + 3] = Math.round(a / 9);
      if (a > 0) {
        buf[i] = Math.round(r / a); buf[i + 1] = Math.round(g / a); buf[i + 2] = Math.round(b / a);
      }
    }
  }
  return buf;
}

const fullShapes = [[2, 2, 60, 60, 14, C.bg, C.border, 2], ...CELLS];
const specs = [
  ["apple-touch-icon.png", 180, 180 / 64, CELLS, [...C.bg, 255], true],
  ["icon-any-192.png", 192, 192 / 64, fullShapes, [0, 0, 0, 0], false],
  ["icon-any-512.png", 512, 512 / 64, fullShapes, [0, 0, 0, 0], false],
  ["icon-maskable-512.png", 512, 5, CELLS, [...C.bg, 255], true],
];

for (const [name, size, scale, shapes, base, opaque] of specs) {
  fs.writeFileSync(path.join(rootDir, name), encodePng(size, size, renderIcon(size, scale, shapes, base), opaque));
}
