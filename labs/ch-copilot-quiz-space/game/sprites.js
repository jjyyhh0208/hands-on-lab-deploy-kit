/*
 * Pixel art of the arcade fighter game (challenge 14) — every picture is drawn by THIS CODE at start-up (rectangles, noise, a 5x7 font): there is no image,
 * sound or font file and nothing is loaded from the network. The sprites are original designs, drawn small (the whole screen is 240x320 game pixels) and
 * enlarged by whole numbers with smoothing off, so every game pixel stays a sharp square.
 *   window.ARCADE_ART = { W, H, sprites, explosions, bg, cloud, text, ... }
 */
(() => {
  'use strict';
  const W = 240;
  const H = 320;
  const BG_H = 640; // the sea picture is two screens tall and wraps around, so it can scroll for ever

  const make = (w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  };
  const rect = (g, x, y, w, h, color) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  /** A rectangle and its mirror image around the vertical centre line of a sprite that is `w` wide. */
  const rectM = (g, w, x, y, rw, rh, color) => {
    rect(g, x, y, rw, rh, color);
    rect(g, w - x - rw, y, rw, rh, color);
  };

  /** Adds a 1px dark outline around the opaque pixels (what gives old arcade sprites their clear shape). Returns a canvas 2px bigger each way. */
  function outline(source, color = '#0a1626') {
    const w = source.width;
    const h = source.height;
    const out = make(w + 2, h + 2);
    const g = out.getContext('2d');
    const src = source.getContext('2d').getImageData(0, 0, w, h).data;
    const alpha = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : src[(y * w + x) * 4 + 3]);
    g.fillStyle = color;
    for (let y = -1; y <= h; y++) {
      for (let x = -1; x <= w; x++) {
        if (alpha(x, y) > 40) continue;
        if (alpha(x - 1, y) > 40 || alpha(x + 1, y) > 40 || alpha(x, y - 1) > 40 || alpha(x, y + 1) > 40) g.fillRect(x + 1, y + 1, 1, 1);
      }
    }
    g.drawImage(source, 1, 1);
    return out;
  }
  /** The same picture painted one colour (hit flash). */
  function tinted(source, color) {
    const out = make(source.width, source.height);
    const g = out.getContext('2d');
    g.drawImage(source, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = color;
    g.fillRect(0, 0, out.width, out.height);
    return out;
  }
  const rng = (seed) => {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s / 4294967296;
    };
  };

  /* ───────── the 5x7 pixel font (letters, digits and a few signs) ───────── */
  const GLYPHS = {
    A: '01110 10001 10001 11111 10001 10001 10001',
    B: '11110 10001 10001 11110 10001 10001 11110',
    C: '01110 10001 10000 10000 10000 10001 01110',
    D: '11110 10001 10001 10001 10001 10001 11110',
    E: '11111 10000 10000 11110 10000 10000 11111',
    F: '11111 10000 10000 11110 10000 10000 10000',
    G: '01110 10001 10000 10111 10001 10001 01111',
    H: '10001 10001 10001 11111 10001 10001 10001',
    I: '01110 00100 00100 00100 00100 00100 01110',
    J: '00111 00010 00010 00010 00010 10010 01100',
    K: '10001 10010 10100 11000 10100 10010 10001',
    L: '10000 10000 10000 10000 10000 10000 11111',
    M: '10001 11011 10101 10101 10001 10001 10001',
    N: '10001 11001 10101 10011 10001 10001 10001',
    O: '01110 10001 10001 10001 10001 10001 01110',
    P: '11110 10001 10001 11110 10000 10000 10000',
    Q: '01110 10001 10001 10001 10101 10010 01101',
    R: '11110 10001 10001 11110 10100 10010 10001',
    S: '01111 10000 10000 01110 00001 00001 11110',
    T: '11111 00100 00100 00100 00100 00100 00100',
    U: '10001 10001 10001 10001 10001 10001 01110',
    V: '10001 10001 10001 10001 10001 01010 00100',
    W: '10001 10001 10001 10101 10101 11011 10001',
    X: '10001 10001 01010 00100 01010 10001 10001',
    Y: '10001 10001 01010 00100 00100 00100 00100',
    Z: '11111 00001 00010 00100 01000 10000 11111',
    0: '01110 10001 10011 10101 11001 10001 01110',
    1: '00100 01100 00100 00100 00100 00100 01110',
    2: '01110 10001 00001 00010 00100 01000 11111',
    3: '11110 00001 00001 01110 00001 00001 11110',
    4: '00010 00110 01010 10010 11111 00010 00010',
    5: '11111 10000 11110 00001 00001 10001 01110',
    6: '00110 01000 10000 11110 10001 10001 01110',
    7: '11111 00001 00010 00100 01000 01000 01000',
    8: '01110 10001 10001 01110 10001 10001 01110',
    9: '01110 10001 10001 01111 00001 00010 01100',
    '-': '00000 00000 00000 11111 00000 00000 00000',
    '/': '00001 00001 00010 00100 01000 10000 10000',
    ':': '00000 01100 01100 00000 01100 01100 00000',
    '+': '00000 00100 00100 11111 00100 00100 00000',
    '!': '00100 00100 00100 00100 00100 00000 00100',
    '.': '00000 00000 00000 00000 00000 01100 01100',
    x: '00000 00000 10001 01010 00100 01010 10001',
  };
  const glyphRows = Object.fromEntries(Object.entries(GLYPHS).map(([ch, rows]) => [ch, rows.split(' ')]));
  const textCache = new Map();
  /** A line of pixel text as a small canvas (cached): `color` letters with a dark 1px shadow/outline. 6px per letter. */
  function text(str, color = '#ffe14a', edge = '#1a1020') {
    const key = `${str}|${color}|${edge}`;
    let canvas = textCache.get(key);
    if (canvas) return canvas;
    const chars = [...String(str).toUpperCase()];
    canvas = make(Math.max(1, chars.length * 6 + 1), 9);
    const g = canvas.getContext('2d');
    chars.forEach((ch, index) => {
      const rows = glyphRows[ch];
      if (!rows) return;
      rows.forEach((row, y) => {
        for (let x = 0; x < 5; x++) {
          if (row[x] !== '1') continue;
          const px = index * 6 + x;
          rect(g, px + 1, y + 1, 1, 1, edge);
          rect(g, px, y + 1, 1, 1, edge);
          rect(g, px + 1, y, 1, 1, edge);
        }
      });
      rows.forEach((row, y) => {
        for (let x = 0; x < 5; x++) if (row[x] === '1') rect(g, index * 6 + x, y, 1, 1, color);
      });
    });
    if (textCache.size > 400) textCache.clear();
    textCache.set(key, canvas);
    return canvas;
  }

  /* ───────── the player: a green twin-boom fighter (27x22) ───────── */
  function playerFrame(frame) {
    const w = 27;
    const c = make(w, 22);
    const g = c.getContext('2d');
    rectM(g, w, 5, 17, 9, 2, '#2a6c26'); // tail plane between the booms
    rectM(g, w, 5, 17, 9, 1, '#5fb83c');
    rectM(g, w, 5, 3, 4, 17, '#2f7d29'); // booms
    rectM(g, w, 6, 4, 1, 15, '#8be05a');
    rectM(g, w, 8, 4, 1, 15, '#1c5019');
    rectM(g, w, 4, 14, 6, 2, '#2a6c26'); // tail fins
    rectM(g, w, 4, 18, 2, 3, '#1b4a1a');
    rectM(g, w, 0, 9, 14, 5, '#46a533'); // wing
    rectM(g, w, 0, 9, 14, 1, '#9be866');
    rectM(g, w, 0, 13, 14, 1, '#215e1d');
    rectM(g, w, 0, 10, 2, 3, '#d93a2b'); // red wing tips
    rectM(g, w, 4, 11, 1, 2, '#2e7d25');
    rectM(g, w, 9, 11, 1, 2, '#2e7d25');
    rectM(g, w, 4, 2, 6, 6, '#3a8f2e'); // engines
    rectM(g, w, 5, 2, 1, 6, '#8be05a');
    rect(g, 11, 4, 5, 14, '#4faa38'); // central pod
    rect(g, 11, 5, 1, 12, '#2d7326');
    rect(g, 15, 5, 1, 12, '#245f1f');
    rect(g, 12, 2, 3, 2, '#7cd352');
    rect(g, 13, 0, 1, 3, '#ffd23c'); // gun
    rect(g, 12, 6, 3, 5, '#8fe9ff'); // canopy
    rect(g, 12, 6, 1, 2, '#e8fdff');
    rect(g, 12, 10, 3, 1, '#4aa8c8');
    // spinning propellers (two looks that alternate)
    if (frame === 0) rectM(g, w, 2, 0, 10, 1, 'rgba(225,238,255,0.85)');
    else {
      rectM(g, w, 3, 0, 3, 2, 'rgba(225,238,255,0.7)');
      rectM(g, w, 8, 0, 3, 2, 'rgba(225,238,255,0.7)');
    }
    rectM(g, w, 6, 0, 2, 2, '#ffe9a6');
    return outline(c);
  }
  /** The flame under the plane (3 looks). */
  function flameFrame(frame) {
    const c = make(9, 8);
    const g = c.getContext('2d');
    const len = [4, 7, 5][frame];
    rect(g, 3, 0, 3, len, '#ff9a1f');
    rect(g, 4, 0, 1, Math.max(1, len - 2), '#fff3a8');
    rect(g, 4, len, 1, 1, '#ff5a1f');
    return c;
  }

  /* ───────── the pink little fighter (17x17, flies nose down) ───────── */
  function pinkFrame(frame) {
    const w = 17;
    const c = make(w, 17);
    const g = c.getContext('2d');
    rect(g, 4, 2, 9, 2, '#e08ab4'); // tail plane (top: it flies down)
    rect(g, 4, 2, 9, 1, '#f6b8d2');
    rect(g, 7, 1, 3, 14, '#f6b3cf'); // body
    rect(g, 7, 1, 1, 13, '#ffe3ef');
    rect(g, 9, 3, 1, 11, '#d777a2');
    rect(g, 0, 6, 17, 4, '#f8bdd6'); // wings
    rect(g, 0, 9, 17, 1, '#c8548a');
    rect(g, 0, 6, 17, 1, '#ffe8f2');
    rectM(g, w, 0, 7, 2, 2, '#e8334a'); // red marks
    rect(g, 7, 8, 3, 3, '#3a2a48'); // canopy
    rect(g, 7, 8, 1, 1, '#9ad3ff');
    rect(g, 7, 12, 3, 2, '#d9578b'); // nose
    if (frame === 0) rect(g, 5, 15, 7, 1, 'rgba(200,215,235,0.9)');
    else {
      rect(g, 7, 14, 3, 3, 'rgba(200,215,235,0.8)');
      rect(g, 5, 15, 1, 1, 'rgba(200,215,235,0.8)');
      rect(g, 11, 15, 1, 1, 'rgba(200,215,235,0.8)');
    }
    return outline(c);
  }

  /* ───────── the brown twin-boom bomber (73x42, flies nose down) ───────── */
  function bomber(frame) {
    const w = 73;
    const c = make(w, 42);
    const g = c.getContext('2d');
    // fuselage first: long, from the tail cone at the top to the glass nose at the bottom
    rect(g, 34, 0, 5, 6, '#9a6a36');
    rect(g, 31, 6, 11, 33, '#b07d44');
    rect(g, 31, 6, 1, 33, '#6a4421');
    rect(g, 41, 6, 1, 33, '#6a4421');
    rect(g, 32, 6, 3, 32, '#d1a06a');
    // tail plane with two fins
    rect(g, 22, 4, 29, 4, '#8a5a2c');
    rect(g, 22, 4, 29, 1, '#b5824a');
    rectM(g, w, 20, 1, 3, 9, '#6e4522');
    rectM(g, w, 20, 1, 1, 8, '#a8743b');
    // the engines stick out in front of and behind the wing
    for (const cx of [9, 23, 49, 63]) {
      rect(g, cx - 3, 12, 7, 22, '#8b5d2f');
      rect(g, cx - 3, 12, 2, 22, '#c9975b');
      rect(g, cx + 2, 12, 2, 22, '#5e3d1c');
      rect(g, cx - 2, 12, 5, 2, '#5e3d1c');
    }
    // wing across them: swept (the middle is thicker), rounded tips
    rect(g, 0, 16, w, 8, '#9d6c38');
    rect(g, 6, 14, 61, 2, '#9d6c38');
    rect(g, 14, 24, 45, 2, '#9d6c38');
    g.clearRect(0, 16, 1, 1);
    g.clearRect(w - 1, 16, 1, 1);
    g.clearRect(0, 23, 1, 1);
    g.clearRect(w - 1, 23, 1, 1);
    rect(g, 6, 14, 61, 1, '#6a4421');
    rect(g, 0, 16, 6, 1, '#6a4421');
    rect(g, w - 6, 16, 6, 1, '#6a4421');
    rect(g, 14, 25, 45, 1, '#d3a66f');
    rect(g, 0, 22, w, 2, '#d3a66f');
    for (const x of [15, 29, 43, 57]) rect(g, x, 16, 1, 8, '#7d5429');
    for (let x = 3; x < w; x += 5) rect(g, x, 19, 1, 1, '#d8b27a');
    // engine fronts and spinning propellers
    for (const cx of [9, 23, 49, 63]) {
      rect(g, cx - 2, 31, 5, 3, '#7a5128');
      const prop = frame === 0 ? 'rgba(215,228,242,0.92)' : 'rgba(215,228,242,0.55)';
      rect(g, cx - 6, 34, 13, 2, prop);
      rect(g, cx - 1, 33, 3, 4, '#3b2a1c');
      if (frame) rect(g, cx - 4, 36, 9, 1, 'rgba(215,228,242,0.45)');
    }
    // cockpit glass, gun turret, nose gun
    rect(g, 32, 29, 9, 7, '#7ad9b0');
    rect(g, 33, 30, 3, 2, '#d6fff0');
    rect(g, 32, 35, 9, 1, '#3f9c7a');
    rect(g, 33, 17, 7, 6, '#6b4423');
    rect(g, 34, 16, 5, 8, '#6b4423');
    rect(g, 35, 18, 3, 3, '#caa06a');
    rect(g, 36, 38, 1, 3, '#2a1f14');
    return outline(c);
  }

  /* ───────── meteors: dark rock with a glowing edge (noise shapes, 3 of each size) ───────── */
  function meteor(size, seed) {
    const random = rng(seed);
    const d = size * 2 + 5;
    const c = make(d, d);
    const g = c.getContext('2d');
    const a1 = random() * 6;
    const a2 = random() * 6;
    const craters = Array.from({ length: Math.max(2, size >> 1) }, () => ({ x: (random() - 0.5) * size * 1.2, y: (random() - 0.5) * size * 1.2, r: 1 + random() * size * 0.28 }));
    const tones = ['#2e211f', '#4b362e', '#6f5040', '#98715a'];
    const cx = d / 2;
    for (let y = 0; y < d; y++) {
      for (let x = 0; x < d; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cx;
        const dist = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        const edge = size * (1 + 0.16 * Math.sin(3 * ang + a1) + 0.1 * Math.sin(5 * ang + a2));
        if (dist > edge) continue;
        const nx = dx / edge;
        const ny = dy / edge;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        let light = nx * -0.45 + ny * -0.55 + nz * 0.7;
        for (const crater of craters) if (Math.hypot(dx - crater.x, dy - crater.y) < crater.r) light -= 0.45 + (dx - crater.x < 0 ? 0.0 : 0.15);
        light += (random() - 0.5) * 0.18;
        let color = tones[Math.max(0, Math.min(3, Math.floor(light * 3.2)))];
        if (ny > 0.35 && dist / edge > 0.72) color = dist / edge > 0.88 ? '#ffb23a' : '#e8581e'; // the edge that burns while it falls
        rect(g, x, y, 1, 1, color);
      }
    }
    return outline(c, '#1a0f10');
  }

  /* ───────── bullets, heal packs, bomb icon, small plane icon ───────── */
  function flameShot(frame) {
    const rows = [
      '...W...',
      '..OWO..',
      '.ROYOR.',
      '.ROYOR.',
      '.ROYOR.',
      '.ROYOR.',
      '.ROYOR.',
      '.ROYOR.',
      '..OYO..',
      '..OYO..',
      frame ? '..ROR..' : '...O...',
      frame ? '...R...' : '...R...',
    ];
    const pal = { W: '#fffbe0', Y: '#ffe14a', O: '#ff8a1e', R: '#c8321a' };
    const c = make(7, rows.length);
    const g = c.getContext('2d');
    rows.forEach((row, y) => [...row].forEach((ch, x) => pal[ch] && rect(g, x, y, 1, 1, pal[ch])));
    return c;
  }
  function enemyShot(big) {
    const s = big ? 7 : 5;
    const c = make(s, s);
    const g = c.getContext('2d');
    const r = s / 2;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const d = Math.hypot(x + 0.5 - r, y + 0.5 - r);
        if (d > r) continue;
        rect(g, x, y, 1, 1, d < r * 0.4 ? '#fffbe8' : d < r * 0.75 ? '#ffd34a' : '#f0482f');
      }
    }
    return outline(c, '#4a0e18');
  }
  function pack(tone) {
    const c = make(24, 30);
    const g = c.getContext('2d');
    for (let y = 0; y <= 8; y++) {
      const half = Math.round(12 * Math.sqrt(Math.max(0, 1 - ((8 - y) / 9) ** 2)));
      for (let x = 12 - half; x < 12 + half; x++) rect(g, x, y, 1, 1, Math.floor(x / 4) % 2 ? '#f4f7ff' : tone);
    }
    rect(g, 2, 8, 20, 1, '#8aa0c0');
    g.fillStyle = '#e8eef8';
    for (let i = 0; i < 9; i++) {
      g.fillRect(Math.round(2 + (5 * i) / 8), 9 + i, 1, 1);
      g.fillRect(Math.round(21 - (5 * i) / 8), 9 + i, 1, 1);
      g.fillRect(12, 9 + i, 1, 1);
    }
    rect(g, 5, 18, 14, 11, tone); // crate
    rect(g, 5, 18, 14, 1, 'rgba(255,255,255,0.6)');
    rect(g, 5, 28, 14, 1, 'rgba(0,0,0,0.3)');
    rect(g, 11, 20, 2, 7, '#ffffff'); // white cross
    rect(g, 9, 22, 6, 3, '#ffffff');
    return outline(c);
  }
  function bombIcon() {
    const c = make(13, 13);
    const g = c.getContext('2d');
    for (let y = 0; y < 13; y++) {
      for (let x = 0; x < 13; x++) {
        const d = Math.hypot(x - 6, y - 6);
        if (d <= 6.2) rect(g, x, y, 1, 1, d > 4.6 ? '#e8b83a' : '#2d3b23');
      }
    }
    g.drawImage(text('B', '#ffe14a', '#2d3b23'), 3, 2);
    return c;
  }
  function planeIcon() {
    const c = make(9, 9);
    const g = c.getContext('2d');
    rect(g, 4, 0, 1, 8, '#f6b3cf');
    rect(g, 0, 3, 9, 2, '#f8bdd6');
    rect(g, 2, 7, 5, 1, '#d9578b');
    return outline(c);
  }

  /* ───────── explosions: orange / yellow fire balls with an uneven edge, 8 looks per size ───────── */
  function explosionFrames(R, count = 8, seed = 7) {
    const random = rng(seed + R);
    const s1 = random() * 6;
    const s2 = random() * 6;
    const d = R * 2 + 6;
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const specks = Array.from({ length: 7 }, () => ({ a: random() * 6.28, r: 0.95 + random() * 0.45, c: random() < 0.5 ? '#ffd24a' : '#ff7a1a' }));
    return Array.from({ length: count }, (_, f) => {
      const t = f / (count - 1);
      const c = make(d, d);
      const g = c.getContext('2d');
      const r = R * (0.3 + 0.7 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5));
      for (let y = 0; y < d; y++) {
        for (let x = 0; x < d; x++) {
          const dx = x + 0.5 - d / 2;
          const dy = y + 0.5 - d / 2;
          const ang = Math.atan2(dy, dx);
          const edge = r * (1 + 0.2 * Math.sin(3 * ang + s1) + 0.14 * Math.sin(5 * ang + s2));
          const q = Math.hypot(dx, dy) / edge;
          if (q >= 1) continue;
          const k = q * (0.7 + 0.55 * t);
          let color = k < 0.22 ? '#fffbd0' : k < 0.46 ? '#ffe14a' : k < 0.68 ? '#ffa31c' : k < 0.86 ? '#f0561a' : '#a02a14';
          if (t > 0.55 && q > 0.6 && bayer[(y & 3) * 4 + (x & 3)] / 16 < (t - 0.55) * 1.7) {
            if (t > 0.85) continue;
            color = '#5e2c24';
          }
          rect(g, x, y, 1, 1, color);
        }
      }
      if (t > 0.1 && t < 0.9) for (const speck of specks) rect(g, Math.round(d / 2 + Math.cos(speck.a) * r * speck.r * (0.9 + t)), Math.round(d / 2 + Math.sin(speck.a) * r * speck.r * (0.9 + t)), 1, 1, speck.c);
      return c;
    });
  }

  /* ───────── the sea: blue water with lighter streaks, a coast that switches sides, and clouds on a second layer ───────── */
  const hash = (x, y, seed) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const smooth = (t) => t * t * (3 - 2 * t);
  /** Value noise: lattice of `cell` pixels, repeating every BG_H pixels vertically so the picture wraps without a seam. */
  function noise(x, y, cell, seed) {
    const rows = BG_H / cell;
    const gx = x / cell;
    const gy = y / cell;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = smooth(gx - x0);
    const fy = smooth(gy - y0);
    const ya = ((y0 % rows) + rows) % rows;
    const yb = (ya + 1) % rows;
    const a = hash(x0, ya, seed);
    const b = hash(x0 + 1, ya, seed);
    const c = hash(x0, yb, seed);
    const d = hash(x0 + 1, yb, seed);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }
  const hex = (value) => [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function ramp(tones, value, threshold) {
    const scaled = Math.max(0, Math.min(0.9999, value)) * (tones.length - 1);
    const index = Math.floor(scaled);
    return scaled - index > threshold ? tones[index + 1] : tones[index];
  }
  function seaPicture() {
    const c = make(W, BG_H);
    const g = c.getContext('2d');
    const image = g.createImageData(W, BG_H);
    const data = image.data;
    const water = [0x072a78, 0x0c3c98, 0x1450b2, 0x1e64c4, 0x3580d6].map(hex);
    const shallow = [0x2d9fd4, 0x52bde0].map(hex);
    const land = [0x9fba8c, 0x4f9a82, 0x2f7a6c, 0x1f5a5e, 0x15434f, 0x0e3340].map(hex);
    for (let y = 0; y < BG_H; y++) {
      const side = Math.sin((y / BG_H) * Math.PI * 2); // > 0: the coast is on the right, < 0: on the left
      for (let x = 0; x < W; x++) {
        const dither = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
        const u = x / W;
        const reach = Math.max(0, (u - 0.5) * 2) * Math.max(0, side) + Math.max(0, (0.5 - u) * 2) * Math.max(0, -side);
        const l = 0.58 * noise(x, y, 80, 5) + 0.3 * noise(x, y, 40, 6) + 0.12 * noise(x, y, 20, 7);
        const coast = l + reach * 0.95;
        let color;
        if (coast > 0.84) color = ramp(land, Math.sqrt(Math.min(1, (coast - 0.84) / 0.42)), dither * 0.9);
        else if (coast > 0.77) color = ramp(shallow, (coast - 0.77) / 0.07, dither);
        else {
          const v = 0.5 * noise(x * 0.7, y, 64, 1) + 0.3 * noise(x, y, 32, 2) + 0.2 * noise(x, y, 16, 3);
          color = ramp(water, (v - 0.25) * 1.9, dither);
        }
        const o = (y * W + x) * 4;
        data[o] = color[0];
        data[o + 1] = color[1];
        data[o + 2] = color[2];
        data[o + 3] = 255;
      }
    }
    g.putImageData(image, 0, 0);
    const random = rng(99);
    for (let i = 0; i < 160; i++) rect(g, Math.floor(random() * W), Math.floor(random() * BG_H), 1, 1, random() < 0.5 ? '#9fd0ff' : '#5aa4f0'); // glints on the water
    return c;
  }
  function cloudPicture() {
    const c = make(W, BG_H);
    const g = c.getContext('2d');
    const image = g.createImageData(W, BG_H);
    const data = image.data;
    for (let y = 0; y < BG_H; y++) {
      for (let x = 0; x < W; x++) {
        const dither = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
        const v = 0.65 * noise(x * 0.6, y, 64, 11) + 0.35 * noise(x, y, 32, 12);
        if (v < 0.62) continue;
        const k = (v - 0.62) / 0.22;
        if (k < dither * 0.8) continue;
        const o = (y * W + x) * 4;
        const bright = k > 0.6 + dither * 0.3;
        data[o] = bright ? 255 : 205;
        data[o + 1] = bright ? 255 : 228;
        data[o + 2] = 255;
        data[o + 3] = bright ? 84 : 52;
      }
    }
    g.putImageData(image, 0, 0);
    return c;
  }

  const build = () => {
    const sprites = {
      player: [playerFrame(0), playerFrame(1)],
      playerHit: [tinted(playerFrame(0), '#ffffff')],
      flame: [flameFrame(0), flameFrame(1), flameFrame(2)],
      pink: [pinkFrame(0), pinkFrame(1)],
      bomber: [bomber(0), bomber(1)],
      meteorS: [1, 2, 3].map((n) => meteor(6, n * 31)),
      meteorM: [1, 2, 3].map((n) => meteor(10, n * 57)),
      shot: [flameShot(0), flameShot(1)],
      enemyShot: [enemyShot(false)],
      enemyShotBig: [enemyShot(true)],
      bomb: [bombIcon()],
      planeIcon: [planeIcon()],
    };
    sprites.pinkHit = sprites.pink.map((frame) => tinted(frame, '#ffffff'));
    sprites.bomberHit = sprites.bomber.map((frame) => tinted(frame, '#ffffff'));
    const tones = ['#4f74ff', '#12a58f', '#e07a14', '#e0307a', '#8a5cff'];
    sprites.pack = tones.map((tone) => pack(tone));
    return {
      W,
      H,
      BG_H,
      sprites,
      explosions: { S: explosionFrames(7), M: explosionFrames(13), L: explosionFrames(24) },
      bg: seaPicture(),
      cloud: cloudPicture(),
      text,
      outline,
    };
  };
  window.ARCADE_ART = { W, H, BG_H, build };
})();
