// Regenerates the tiny synthetic screenshots of the fixture labs (1280x720 PNG, flat shapes).
// Usage: node tests/fixtures/make-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const W = 1280;
const H = 720;
const ROOT_DIR = dirname(fileURLToPath(import.meta.url));

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(CRC(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function canvas(background) {
  const px = Buffer.alloc(W * H * 3);
  const rect = ([x, y, w, h], [r, g, b]) => {
    for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) {
      for (let i = Math.max(0, x); i < Math.min(W, x + w); i++) {
        const o = (j * W + i) * 3;
        px[o] = r;
        px[o + 1] = g;
        px[o + 2] = b;
      }
    }
  };
  rect([0, 0, W, H], background);
  rect([0, 0, W, 64], [15, 108, 189]);
  rect([0, 64, 220, H - 64], [233, 240, 252]);
  return { rect, px };
}

function png({ px }) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(W, 0);
  header.writeUInt32BE(H, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const BLUE = [15, 108, 189];
const WHITE = [255, 255, 255];
const GRAY = [210, 218, 232];
const GREEN = [190, 236, 214];

const shots = {
  'home.png': () => {
    const c = canvas([246, 249, 255]);
    c.rect([260, 440, 220, 60], BLUE);
    c.rect([260, 160, 700, 220], WHITE);
    return c;
  },
  'prompt.png': () => {
    const c = canvas([246, 249, 255]);
    c.rect([260, 612, 760, 64], WHITE);
    c.rect([966, 622, 44, 44], BLUE);
    return c;
  },
  'dialog.png': () => {
    const c = canvas([226, 230, 245]);
    c.rect([360, 130, 760, 480], WHITE);
    for (const y of [190, 234, 278]) c.rect([400, y, 670, 40], GRAY);
    c.rect([880, 560, 100, 36], BLUE);
    return c;
  },
  'dialog-selected.png': () => {
    const c = canvas([226, 230, 245]);
    c.rect([360, 130, 760, 480], WHITE);
    for (const y of [190, 234]) c.rect([400, y, 670, 40], GRAY);
    c.rect([400, 278, 670, 40], GREEN);
    c.rect([880, 560, 100, 36], BLUE);
    return c;
  },
  'done.png': () => {
    const c = canvas([246, 249, 255]);
    c.rect([1040, 90, 160, 52], BLUE);
    c.rect([260, 160, 700, 360], WHITE);
    return c;
  },
};

const LABS = { 'e2e-multi': Object.keys(shots), 'e2e-intro': ['home.png', 'prompt.png', 'done.png'] };
for (const [lab, files] of Object.entries(LABS)) {
  const out = join(ROOT_DIR, 'labs', lab, 'shots');
  mkdirSync(out, { recursive: true });
  for (const name of files) writeFileSync(join(out, name), png(shots[name]()));
  console.log(`✔ ${files.length}개 합성 화면 생성 → ${out}`);
}
