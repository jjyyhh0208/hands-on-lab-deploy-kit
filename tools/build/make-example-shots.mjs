// Generates the placeholder screenshots for labs/_example (flat wireframes, no text). Run: npm run make-example-shots
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const W = 1280;
const H = 720;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'labs', '_example', 'shots');

const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function canvas(bg) {
  const buf = Buffer.alloc(W * H * 3);
  const [r, g, b] = hex(bg);
  for (let i = 0; i < W * H; i++) {
    buf[i * 3] = r;
    buf[i * 3 + 1] = g;
    buf[i * 3 + 2] = b;
  }
  return buf;
}

function paint(buf, x, y, color, alpha) {
  if (x < 0 || y < 0 || x >= W || y >= H || alpha <= 0) return;
  const i = (y * W + x) * 3;
  for (let k = 0; k < 3; k++) buf[i + k] = Math.round(buf[i + k] + (color[k] - buf[i + k]) * alpha);
}

function rrect(buf, x, y, w, h, r, color, alpha = 1) {
  const rgb = typeof color === 'string' ? hex(color) : color;
  const rad = Math.min(r, w / 2, h / 2);
  for (let py = Math.floor(y); py < Math.ceil(y + h); py++) {
    for (let px = Math.floor(x); px < Math.ceil(x + w); px++) {
      const dx = Math.max(x + rad - (px + 0.5), px + 0.5 - (x + w - rad), 0);
      const dy = Math.max(y + rad - (py + 0.5), py + 0.5 - (y + h - rad), 0);
      const cover = rad === 0 ? 1 : clamp(rad - Math.hypot(dx, dy) + 0.5, 0, 1);
      paint(buf, px, py, rgb, cover * alpha);
    }
  }
}

function gradient(buf, x, y, w, h, r, stops, alpha = 1) {
  const cols = stops.map(hex);
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      const dx = Math.max(x + r - (px + 0.5), px + 0.5 - (x + w - r), 0);
      const dy = Math.max(y + r - (py + 0.5), py + 0.5 - (y + h - r), 0);
      const cover = clamp(r - Math.hypot(dx, dy) + 0.5, 0, 1);
      const t = clamp((px - x) / w, 0, 1) * (cols.length - 1);
      const i = Math.min(cols.length - 2, Math.floor(t));
      paint(buf, px, py, mix(cols[i], cols[i + 1], t - i), cover * alpha);
    }
  }
}

function circle(buf, cx, cy, r, color, alpha = 1) {
  rrect(buf, cx - r, cy - r, r * 2, r * 2, r, color, alpha);
}

const bar = (buf, x, y, w, color = '#C9D1E3', h = 10) => rrect(buf, x, y, w, h, h / 2, color);

function chrome(buf, activeNav = 0) {
  rrect(buf, 0, 0, W, 56, 0, '#FFFFFF');
  circle(buf, 34, 28, 12, '#0F6CBD');
  bar(buf, 60, 23, 120, '#B8C2DA', 12);
  circle(buf, 1236, 28, 14, '#DDE3F2');
  rrect(buf, 0, 56, 220, H - 56, 0, '#FFFFFF');
  for (let i = 0; i < 6; i++) {
    const y = 84 + i * 48;
    rrect(buf, 16, y, 188, 38, 12, i === activeNav ? '#DCEBFA' : '#FFFFFF');
    rrect(buf, 30, y + 10, 18, 18, 6, i === activeNav ? '#0F6CBD' : '#C9D1E3');
    bar(buf, 60, y + 14, 80 + (i % 3) * 14, i === activeNav ? '#0F6CBD' : '#C9D1E3');
  }
}

function shotHome() {
  const buf = canvas('#F3F6FB');
  chrome(buf, 0);
  bar(buf, 260, 100, 360, '#0B1B3F', 28);
  bar(buf, 260, 148, 520, '#B8C2DA', 14);
  for (let i = 0; i < 3; i++) {
    const x = 260 + i * 330;
    rrect(buf, x, 200, 300, 200, 22, '#FFFFFF');
    rrect(buf, x + 18, 218, 264, 100, 16, ['#E3F0FF', '#ECE6FF', '#FFE6F3'][i]);
    bar(buf, x + 18, 340, 160, '#0B1B3F', 14);
    bar(buf, x + 18, 366, 220, '#C9D1E3', 10);
  }
  rrect(buf, 260, 440, 220, 60, 18, '#0F6CBD');
  bar(buf, 310, 465, 120, '#FFFFFF', 12);
  return buf;
}

function chatBase() {
  const buf = canvas('#F3F6FB');
  chrome(buf, 1);
  rrect(buf, 260, 100, 520, 76, 22, '#FFFFFF');
  bar(buf, 286, 124, 380, '#B8C2DA', 12);
  bar(buf, 286, 146, 260, '#C9D1E3', 10);
  return buf;
}

function shotPrompt() {
  const buf = chatBase();
  rrect(buf, 260, 612, 760, 64, 22, '#FFFFFF');
  rrect(buf, 260, 612, 760, 64, 22, '#C9D1E3', 0.35);
  rrect(buf, 262, 614, 756, 60, 20, '#FFFFFF');
  bar(buf, 290, 638, 260, '#DDE3F2', 12);
  circle(buf, 988, 644, 22, '#0F6CBD');
  bar(buf, 978, 640, 20, '#FFFFFF', 8);
  return buf;
}

function shotLoading() {
  const buf = chatBase();
  gradient(buf, 260, 210, 760, 330, 28, ['#CFE3FF', '#DCD2FF', '#FFD3EA'], 0.9);
  for (let i = 0; i < 3; i++) circle(buf, 600 + i * 40, 375, 9, '#FFFFFF', 0.95 - i * 0.2);
  bar(buf, 520, 420, 240, '#FFFFFF', 12);
  rrect(buf, 260, 612, 760, 64, 22, '#FFFFFF', 0.6);
  return buf;
}

function shotResult() {
  const buf = canvas('#F3F6FB');
  chrome(buf, 2);
  bar(buf, 260, 100, 300, '#0B1B3F', 28);
  rrect(buf, 1040, 90, 160, 52, 16, '#0F6CBD');
  bar(buf, 1074, 111, 92, '#FFFFFF', 10);
  rrect(buf, 260, 190, 940, 420, 26, '#FFFFFF');
  const heights = [150, 230, 190, 290, 250];
  heights.forEach((h, i) => gradient(buf, 320 + i * 170, 570 - h, 100, h, 16, ['#2F8BFF', '#7C5CFF', '#F266B3']));
  return buf;
}

function shotDialog({ selected, folder }) {
  const buf = shotHome();
  rrect(buf, 0, 0, W, H, 0, '#0B1B3F', 0.28);
  rrect(buf, 190, 90, 900, 540, 14, '#FFFFFF');
  rrect(buf, 190, 90, 900, 44, 14, '#EEF1F8');
  rrect(buf, 190, 120, 900, 14, 0, '#EEF1F8');
  bar(buf, 214, 106, folder ? 160 : 120, '#8A94B0', 12);
  circle(buf, 1062, 112, 8, '#C9D1E3');
  rrect(buf, 190, 134, 200, 496, 0, '#F6F8FC');
  for (let i = 0; i < 5; i++) {
    rrect(buf, 202, 150 + i * 44, 176, 36, 10, i === 1 ? '#DCEBFA' : '#F6F8FC');
    rrect(buf, 214, 160 + i * 44, 16, 16, 5, '#F2B84B');
    bar(buf, 240, 164 + i * 44, 100, '#B8C2DA');
  }
  bar(buf, 420, 154, 90, '#8A94B0', 10);
  bar(buf, 760, 154, 70, '#8A94B0', 10);
  for (let i = 0; i < 6; i++) {
    const y = 190 + i * 44;
    const active = selected && i === 2;
    rrect(buf, 400, y, 670, 40, 10, active ? '#CCE4F7' : '#FFFFFF');
    rrect(buf, 416, y + 9, 22, 22, 6, folder ? '#F2B84B' : '#8FB8E8');
    bar(buf, 452, y + 15, 120 + ((i * 37) % 120), active ? '#0F6CBD' : '#8A94B0', 10);
    bar(buf, 770, y + 15, 70, '#C9D1E3', 10);
  }
  rrect(buf, 420, 560, 440, 36, 10, '#F6F8FC');
  if (selected) bar(buf, 436, 574, 210, '#0B1B3F', 10);
  rrect(buf, 880, 560, 100, 36, 10, selected ? '#0F6CBD' : '#DDE3F2');
  bar(buf, 910, 574, 40, selected ? '#FFFFFF' : '#B8C2DA', 10);
  rrect(buf, 990, 560, 80, 36, 10, '#EEF1F8');
  bar(buf, 1008, 574, 44, '#8A94B0', 10);
  return buf;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(rgb) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const shots = {
  'home.png': shotHome,
  'prompt.png': shotPrompt,
  'loading.png': shotLoading,
  'result.png': shotResult,
  'file-dialog.png': () => shotDialog({ selected: false, folder: false }),
  'file-dialog-selected.png': () => shotDialog({ selected: true, folder: false }),
  'folder-dialog.png': () => shotDialog({ selected: false, folder: true }),
  'folder-dialog-selected.png': () => shotDialog({ selected: true, folder: true }),
};

mkdirSync(OUT, { recursive: true });
for (const [name, draw] of Object.entries(shots)) {
  const png = encodePng(draw());
  writeFileSync(join(OUT, name), png);
  console.log(`wrote labs/_example/shots/${name} (${(png.length / 1024).toFixed(1)} KB)`);
}
