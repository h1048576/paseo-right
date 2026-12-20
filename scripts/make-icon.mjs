// Writes assets/icon.png: a rounded tile with the outline of a panel open on the right.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const SIZE = 256;
const SAMPLES = 4;
const TILE = [59, 66, 82];
const INK = [236, 239, 244];
const PANEL = [143, 188, 187];
const STROKE = 7;
const DIVIDER_X = 160;

const roundedRectDistance = (x, y, cx, cy, hw, hh, r) => {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
};

function colorAt(x, y) {
  if (roundedRectDistance(x, y, 128, 128, 120, 120, 56) > 0) return [0, 0, 0, 0];
  const frame = roundedRectDistance(x, y, 128, 128, 84, 68, 20);
  const divider = Math.abs(x - DIVIDER_X) <= STROKE;
  if (Math.abs(frame) <= STROKE || (divider && frame < STROKE)) return [...INK, 255];
  if (frame < -STROKE && !divider && x > DIVIDER_X) return [...PANEL, 255];
  return [...TILE, 255];
}

function pixel(x, y) {
  const sum = [0, 0, 0, 0];
  for (let sy = 0; sy < SAMPLES; sy += 1) {
    for (let sx = 0; sx < SAMPLES; sx += 1) {
      const color = colorAt(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES);
      for (let i = 0; i < 4; i += 1) sum[i] += color[i];
    }
  }
  return sum.map((value) => Math.round(value / (SAMPLES * SAMPLES)));
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const uint32 = (value) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(value);
  return b;
};
const chunk = (type, data) => Buffer.concat([uint32(data.length), Buffer.from(type, "ascii"), data, uint32(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])))]);

const stride = SIZE * 4 + 1;
const raw = Buffer.alloc(SIZE * stride);
for (let y = 0; y < SIZE; y += 1) {
  raw[y * stride] = 0;
  for (let x = 0; x < SIZE; x += 1) raw.set(pixel(x, y), y * stride + 1 + x * 4);
}

const header = Buffer.concat([uint32(SIZE), uint32(SIZE), Buffer.from([8, 6, 0, 0, 0])]);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const output = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "icon.png");
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, png);
console.log(output, png.length, "bytes");
