/**
 * Generates the PWA icons into public/icons using only Node built-ins.
 * Run once with `npx tsx scripts/make-icons.ts` and commit the PNGs.
 * The glyph is a block-drawn "中" shape: a rectangle outline split by a vertical bar.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Rgb = readonly [number, number, number];

const BACKGROUND: Rgb = [185, 28, 28];
const FOREGROUND: Rgb = [255, 255, 255];

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size: number, pixels: Uint8Array): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  const stride = size * 3;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1,
    );
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/** Renders the glyph inside a square of `content` pixels centred in a `size` canvas. */
function render(size: number, content: number): Buffer {
  const pixels = new Uint8Array(size * size * 3);
  for (let i = 0; i < size * size; i++) pixels.set(BACKGROUND, i * 3);

  const origin = Math.round((size - content) / 2);
  const unit = content / 10;
  const fill = (x0: number, y0: number, x1: number, y1: number): void => {
    for (
      let y = Math.round(origin + y0 * unit);
      y < Math.round(origin + y1 * unit);
      y++
    ) {
      for (
        let x = Math.round(origin + x0 * unit);
        x < Math.round(origin + x1 * unit);
        x++
      ) {
        pixels.set(FOREGROUND, (y * size + x) * 3);
      }
    }
  };

  // Box outline: x 1..9, y 2.5..7.5, stroke 1 unit.
  fill(1, 2.5, 9, 3.5); // top
  fill(1, 6.5, 9, 7.5); // bottom
  fill(1, 2.5, 2, 7.5); // left
  fill(8, 2.5, 9, 7.5); // right
  // Vertical bar through the middle: x 4.5..5.5, y 0.5..9.5.
  fill(4.5, 0.5, 5.5, 9.5);

  return encodePng(size, pixels);
}

const outDir = join(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// "any" icons use most of the canvas; the maskable icon keeps the glyph inside the central 80% safe zone.
writeFileSync(join(outDir, 'icon-192.png'), render(192, 160));
writeFileSync(join(outDir, 'icon-512.png'), render(512, 420));
writeFileSync(join(outDir, 'icon-maskable-512.png'), render(512, 300));
console.log(`Icons written to ${outDir}`);
