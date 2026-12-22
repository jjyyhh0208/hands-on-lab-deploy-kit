// Regenerates the synthetic PNGs of tests/fixtures/labs-ext/{ch-ok,e2e-scroll}: flat 1280x720 frames plus ONE tall
// 800x2400 "scroll content" image (8 bands, ticks every 100 px labelled with their y, TOP/END/target markers).
// Usage: node tests/fixtures/make-ext-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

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

function canvas(W, H, background) {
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
  return { W, H, rect, px };
}

function png({ W, H, px }) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(W, 0);
  header.writeUInt32BE(H, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/* 5x7 pixel font: digits plus the letters of TOP / END. */
const GLYPHS = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
};

function text(c, str, x, y, scale, color) {
  let cx = x;
  for (const ch of String(str)) {
    const glyph = GLYPHS[ch];
    if (glyph) glyph.forEach((row, r) => [...row].forEach((bit, k) => bit === '1' && c.rect([cx + k * scale, y + r * scale, scale, scale], color)));
    cx += 6 * scale;
  }
}

const BLUE = [15, 108, 189];
const WHITE = [255, 255, 255];
const GRAY = [210, 218, 232];
const DARK = [40, 48, 70];

/** Base frame (1280x720): top bar, sidebar and an empty "window" where the scroll region sits. */
function frame(withWindow) {
  const c = canvas(1280, 720, [246, 249, 255]);
  c.rect([0, 0, 1280, 64], BLUE);
  c.rect([0, 64, 220, 656], [233, 240, 252]);
  if (withWindow) {
    c.rect([236, 116, 808, 488], BLUE);
    c.rect([240, 120, 800, 480], WHITE);
  }
  return c;
}

const BANDS = [
  [255, 241, 224],
  [226, 244, 232],
  [226, 236, 252],
  [247, 230, 245],
  [255, 248, 214],
  [224, 246, 246],
  [250, 232, 226],
  [233, 233, 245],
];

/** 800x2400 content: band n covers y = 300(n-1)…300n. Markers: TOP row [120,120,680,100], target row [40,1500,720,100], END row [120,2220,680,120] with a button [300,2250,200,60]. */
function content() {
  const c = canvas(800, 2400, WHITE);
  BANDS.forEach((color, i) => {
    c.rect([0, i * 300, 800, 300], color);
    text(c, i + 1, 40, i * 300 + 150 - 49, 14, DARK);
  });
  c.rect([120, 120, 680, 100], [255, 214, 153]);
  text(c, 'TOP', 300, 146, 7, DARK);
  c.rect([40, 1500, 720, 100], BLUE);
  c.rect([120, 2220, 680, 120], [190, 236, 214]);
  text(c, 'END', 140, 2252, 8, DARK);
  c.rect([300, 2250, 200, 60], [27, 140, 78]);
  for (let y = 100; y < 2400; y += 100) {
    c.rect([0, y, 800, 1], [170, 178, 196]);
    text(c, y, 690, y + 6, 3, [110, 118, 140]);
  }
  return c;
}

function simple(kind) {
  const c = frame(false);
  if (kind === 'home') {
    c.rect([260, 440, 220, 60], BLUE);
    c.rect([260, 160, 700, 220], WHITE);
  } else if (kind === 'prompt') {
    c.rect([260, 612, 760, 64], WHITE);
    c.rect([966, 622, 44, 44], BLUE);
  } else {
    c.rect([1040, 90, 160, 52], BLUE);
    c.rect([260, 160, 700, 360], WHITE);
  }
  return c;
}

const OUT = {
  'ch-ok': { 'home.png': () => simple('home'), 'prompt.png': () => simple('prompt'), 'done.png': () => simple('done'), 'feed-2400.png': content, 'base-a.png': () => frame(true) },
  'e2e-scroll': { 'base-a.png': () => frame(true), 'base-b.png': () => simple('done'), 'feed-2400.png': content },
};

for (const [lab, files] of Object.entries(OUT)) {
  const dir = join(ROOT_DIR, 'labs-ext', lab, 'shots');
  mkdirSync(dir, { recursive: true });
  for (const [name, draw] of Object.entries(files)) writeFileSync(join(dir, name), png(draw()));
  console.log(`✔ ${Object.keys(files).length}개 합성 화면 생성 → ${dir}`);
}
