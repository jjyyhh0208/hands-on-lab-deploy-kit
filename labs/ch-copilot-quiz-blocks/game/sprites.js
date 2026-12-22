/*
 * Pixel art of the block runner (challenge 15) — ALL original, drawn by this code: pixel maps (strings) + a palette for the character's head and eyes and
 * the "?" mark, plain rectangles and ellipses for the rest (legs, arms, blocks, coins, the hazards of the run — cactus, pipe, log, slime, beetle, bat —, clouds, hills, skyline,
 * bushes, ground) and ten palettes (five days, five nights) for the zones. Nothing is traced or copied from any other game and no image file is loaded.
 * The game page (game.js) asks for finished frames: window.BLK_ART.
 */
(() => {
  'use strict';

  const make = (w, h) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return { canvas, ctx };
  };
  const rect = (ctx, color, x, y, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  /** Stamps a pixel map (rows of characters; '.' = nothing) with a palette ({char: colour}). */
  const stamp = (ctx, rows, palette, ox, oy) => {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const color = palette[row[x]];
        if (color) rect(ctx, color, ox + x, oy + y, 1, 1);
      }
    });
  };
  /** One-pixel dark outline around every opaque pixel (4 neighbours); the canvas must have a free margin. */
  const outline = (canvas, color) => {
    const ctx = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    const src = ctx.getImageData(0, 0, w, h).data;
    const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 0;
    ctx.fillStyle = color;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) ctx.fillRect(x, y, 1, 1);
      }
    }
    return canvas;
  };
  const rotate = (source, quarterTurns, flipX = false) => {
    const turns = ((quarterTurns % 4) + 4) % 4;
    const swap = turns % 2 === 1;
    const { canvas, ctx } = make(swap ? source.height : source.width, swap ? source.width : source.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((turns * Math.PI) / 2);
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(source, -source.width / 2, -source.height / 2);
    return canvas;
  };
  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** A filled ellipse with hard (pixel) edges. */
  const ellipse = (ctx, color, cx, cy, rx, ry) => {
    ctx.fillStyle = color;
    for (let y = -ry; y <= ry; y++) {
      const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry + 0.01))));
      ctx.fillRect(cx - half, cy + y, half * 2 + 1, 1);
    }
  };

  /* ───────── the character: a little pilot with a round helmet and a visor that shows the eyes ───────── */
  const PAL = {
    h: '#4f7df3', H: '#b3ccff', d: '#2e4fb8', v: '#1a2352', W: '#ffffff', p: '#0b1030', x: '#ff5d73',
    y: '#ffc233', Y: '#f08c00', s: '#2ec4b6', S: '#178f84', b: '#8b5cf6', B: '#6d3fd6', w: '#ffffff', g: '#cfe3ff',
  };
  const OUTLINE = '#141a3c';
  const HEAD_TOP = ['..hhhhhhhh..', '.hhhHHhhhhh.', 'hhhhHhhhhhhh', 'hvvvvvvvvvvh'];
  const HEAD_BOTTOM = ['hvvvvvvvvvvh', '.hhhhhhhhhh.', '..dddddddd..'];
  /** Three rows of the visor (10 wide): the eyes. */
  const EYES = {
    open: ['vWpvvvvWpv', 'vWpvvvvWpv', 'vWpvvvvWpv'],
    blink: ['vvvvvvvvvv', 'vWWvvvvWWv', 'vvvvvvvvvv'],
    jump: ['vWpvvvvWpv', 'vWWvvvvWWv', 'vWWvvvvWWv'],
    squint: ['vWvvvvvvWv', 'vvWvvvvWvv', 'vWvvvvvvWv'],
    happy: ['vWvvvvvvWv', 'WvWvvvvWvW', 'vvvvvvvvvv'],
    dead: ['xvxvvvvxvx', 'vxvvvvvvxv', 'xvxvvvvxvx'],
  };
  const PLAYER_W = 18;
  const PLAYER_H = 22;
  const PLAYER_ANCHOR = { x: 9, y: 21 };

  /**
   * One frame of the character. `legs`: [left, right] each { dx, up } (a leg moved sideways / lifted by `up` rows); `arms`: 'down' | 'up' | 'out';
   * `bob`: the body and the head sit 1 pixel higher.
   */
  function playerFrame({ eyes = 'open', arms = 'down', legs = [{ dx: 0, up: 0 }, { dx: 0, up: 0 }], bob = 0 }) {
    const { canvas, ctx } = make(PLAYER_W, PLAYER_H);
    const lift = -bob;
    // legs and boots (drawn first, the body covers the top)
    legs.forEach((leg, i) => {
      const x = (i === 0 ? 5 : 10) + leg.dx;
      const top = 17 + leg.up + lift;
      rect(ctx, PAL.S, x, top, 3, 4 - leg.up);
      rect(ctx, PAL.b, x - (i === 0 ? 1 : 0), 19 - leg.up + lift, 4, 2);
      rect(ctx, PAL.B, x - (i === 0 ? 1 : 0), 20 - leg.up + lift, 4, 1);
    });
    // arms
    const armTop = arms === 'up' ? 8 : arms === 'out' ? 11 : 12;
    const armLen = arms === 'up' ? 6 : 5;
    const lx = arms === 'down' ? 3 : arms === 'out' ? 2 : 2;
    const rx = arms === 'down' ? 14 : arms === 'out' ? 15 : 15;
    rect(ctx, PAL.s, lx, armTop + lift, 2, armLen);
    rect(ctx, PAL.s, rx - 1, armTop + lift, 2, armLen);
    rect(ctx, PAL.g, lx, armTop + lift + (arms === 'up' ? 0 : armLen - 1), 2, 1);
    rect(ctx, PAL.g, rx - 1, armTop + lift + (arms === 'up' ? 0 : armLen - 1), 2, 1);
    // torso with scarf and chest light
    rect(ctx, PAL.s, 5, 12 + lift, 8, 6);
    rect(ctx, PAL.S, 5, 16 + lift, 8, 2);
    rect(ctx, PAL.y, 5, 12 + lift, 8, 1);
    rect(ctx, PAL.Y, 5, 13 + lift, 3, 1);
    rect(ctx, PAL.w, 8, 14 + lift, 2, 2);
    // head: the helmet with its visor
    const head = [...HEAD_TOP, ...(EYES[eyes] ?? EYES.open).map((row) => `h${row}h`), ...HEAD_BOTTOM];
    stamp(ctx, head, PAL, 3, 2 + lift);
    rect(ctx, PAL.g, 5, 5 + lift, 2, 1); // a glint on the glass
    return outline(canvas, OUTLINE);
  }

  /**
   * The crouch (the ↓ key): the head sits right on the boots, 12 rows tall instead of 20, so a low flyer passes over the helmet. `step` alternates the feet
   * so that the character still scurries while it ducks.
   */
  function duckFrame(step) {
    const { canvas, ctx } = make(PLAYER_W, PLAYER_H);
    [5, 10].forEach((x, i) => {
      const dx = step === i ? 1 : 0;
      rect(ctx, PAL.S, x + dx, 18, 3, 2);
      rect(ctx, PAL.b, x - (i === 0 ? 1 : 0) + dx, 19, 4, 2);
      rect(ctx, PAL.B, x - (i === 0 ? 1 : 0) + dx, 20, 4, 1);
    });
    rect(ctx, PAL.s, 5, 16, 8, 3);
    rect(ctx, PAL.y, 5, 16, 8, 1);
    rect(ctx, PAL.g, 2, 16, 2, 2);
    rect(ctx, PAL.g, 14, 16, 2, 2);
    const head = [...HEAD_TOP, ...EYES.squint.map((row) => `h${row}h`), ...HEAD_BOTTOM];
    stamp(ctx, head, PAL, 3, 9);
    rect(ctx, PAL.g, 5, 12, 2, 1);
    return outline(canvas, OUTLINE);
  }

  const STAND = [{ dx: 0, up: 0 }, { dx: 0, up: 0 }];
  const FRAMES = {
    idle0: playerFrame({}),
    idle1: playerFrame({ bob: 1 }),
    blink: playerFrame({ eyes: 'blink' }),
    run0: playerFrame({ legs: [{ dx: 1, up: 0 }, { dx: -1, up: 2 }], bob: 0 }),
    run1: playerFrame({ legs: [{ dx: 0, up: 0 }, { dx: 0, up: 0 }], bob: 1 }),
    run2: playerFrame({ legs: [{ dx: 1, up: 2 }, { dx: -1, up: 0 }], bob: 0 }),
    run3: playerFrame({ legs: [{ dx: 0, up: 0 }, { dx: 0, up: 0 }], bob: 1 }),
    jump: playerFrame({ eyes: 'jump', arms: 'up', legs: [{ dx: -1, up: 2 }, { dx: 1, up: 1 }] }),
    fall: playerFrame({ eyes: 'jump', arms: 'out', legs: [{ dx: -1, up: 0 }, { dx: 1, up: 0 }] }),
    hit: playerFrame({ eyes: 'squint', arms: 'up', legs: [{ dx: -1, up: 1 }, { dx: 1, up: 1 }] }),
    happy: playerFrame({ eyes: 'happy', arms: 'up', legs: STAND }),
    dead: playerFrame({ eyes: 'dead', arms: 'out', legs: [{ dx: -1, up: 0 }, { dx: 1, up: 1 }] }),
    duck0: duckFrame(0),
    duck1: duckFrame(1),
  };
  FRAMES.dead90 = rotate(FRAMES.dead, 1);
  FRAMES.dead180 = rotate(FRAMES.dead, 2);
  FRAMES.dead270 = rotate(FRAMES.dead, 3);

  /* ───────── "?" block (20 × 20): a violet block with a bright rim and a white mark ───────── */
  const BLOCK = 20;
  const QMARK = ['.wwww.', 'ww..ww', 'ww..ww', '....ww', '...ww.', '..ww..', '..ww..', '......', '..ww..', '..ww..'];
  function questionBlock() {
    const { canvas, ctx } = make(BLOCK, BLOCK);
    rect(ctx, '#1a1450', 1, 0, 18, 20);
    rect(ctx, '#1a1450', 0, 1, 20, 18);
    rect(ctx, '#a79bff', 1, 1, 18, 18);
    rect(ctx, '#6d5df6', 2, 2, 16, 16);
    rect(ctx, '#5a49e0', 2, 14, 16, 4);
    rect(ctx, '#3a2fb0', 3, 17, 15, 1);
    rect(ctx, '#3a2fb0', 17, 3, 1, 14);
    for (const [x, y] of [[3, 3], [16, 3], [3, 16], [16, 16]]) rect(ctx, '#e7e3ff', x, y, 1, 1); // rivets
    stamp(ctx, QMARK, { w: '#2a1f8c' }, 8, 5);
    stamp(ctx, QMARK, { w: '#ffffff' }, 7, 4);
    return canvas;
  }
  /** The block with a slanted band of light across it (the shine that sweeps over the blocks every few seconds). */
  function slantedShine(position) {
    const base = questionBlock();
    const { canvas, ctx } = make(BLOCK, BLOCK);
    ctx.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (let y = 0; y < BLOCK; y++) ctx.fillRect(position - y, y, 2, 1);
    ctx.globalCompositeOperation = 'source-over';
    return canvas;
  }
  function usedBlock() {
    const { canvas, ctx } = make(BLOCK, BLOCK);
    rect(ctx, '#1a1d3a', 1, 0, 18, 20);
    rect(ctx, '#1a1d3a', 0, 1, 20, 18);
    rect(ctx, '#6a73a8', 1, 1, 18, 18);
    rect(ctx, '#4a5280', 2, 2, 16, 16);
    rect(ctx, '#2c3358', 2, 14, 16, 4);
    rect(ctx, '#2c3358', 6, 6, 8, 8);
    rect(ctx, '#3a4270', 7, 7, 6, 6);
    for (const [x, y] of [[3, 3], [16, 3], [3, 16], [16, 16]]) rect(ctx, '#8d96c8', x, y, 1, 1);
    return canvas;
  }

  /* ───────── coin (4 spin frames), star, spark ───────── */
  function coinFrame(width) {
    const { canvas, ctx } = make(10, 10);
    const x = 5 - width / 2;
    rect(ctx, '#8a5a00', x - 1, 1, width + 2, 8);
    rect(ctx, '#8a5a00', x, 0, width, 10);
    rect(ctx, '#ffd23f', x, 1, width, 8);
    if (width >= 6) {
      rect(ctx, '#e09f00', x + width - 2, 2, 2, 6);
      rect(ctx, '#fff3b0', x + 1, 2, 1, 4);
      rect(ctx, '#e09f00', x + width / 2 - 1, 3, 2, 4);
    }
    return canvas;
  }
  const COINS = [8, 6, 4, 6].map(coinFrame);
  const starCache = new Map();
  /** A small star / sparkle (cached: it is drawn many times). */
  function starFrame(color, size) {
    const key = `${color}${size}`;
    if (starCache.has(key)) return starCache.get(key);
    const { canvas, ctx } = make(size, size);
    const mid = (size - 1) / 2;
    rect(ctx, color, mid, 0, 1, size);
    rect(ctx, color, 0, mid, size, 1);
    if (size >= 7) {
      rect(ctx, '#ffffff', mid, mid, 1, 1);
      rect(ctx, color, mid - 1, mid - 1, 3, 3);
    }
    starCache.set(key, canvas);
    return canvas;
  }

  /* ───────── hazards of the run: obstacles (cactus, pipe, log, pit) and monsters (slime, beetle, bat) — all drawn here, nothing copied ───────── */
  /** A sprite with a free 1-pixel margin that gets the dark outline; `bottom` row of the art sits on the ground, the margin row below it on the grass. */
  const finish = (canvas) => outline(canvas, '#1a1030');
  /** Cactus: one stalk per entry of `heights` (rows tall); the taller ones have arms, the tallest a flower. */
  function cactus(heights) {
    const n = heights.length;
    const W = n * 8 + 4;
    const H = Math.max(...heights) + 4;
    const { canvas, ctx } = make(W, H);
    const bottom = H - 1;
    heights.forEach((h, i) => {
      const x0 = 1 + i * 8;
      const top = bottom - h;
      if (h >= 16) {
        rect(ctx, '#3fb86b', x0 + 1, bottom - 9, 3, 2);
        rect(ctx, '#3fb86b', x0 + 1, bottom - 13, 2, 5);
        rect(ctx, '#2b8f50', x0 + 1, bottom - 10, 3, 1);
      }
      if (h >= 22) {
        rect(ctx, '#3fb86b', x0 + 7, bottom - 13, 3, 2);
        rect(ctx, '#3fb86b', x0 + 8, bottom - 17, 2, 5);
        rect(ctx, '#2b8f50', x0 + 7, bottom - 14, 3, 1);
      }
      rect(ctx, '#3fb86b', x0 + 3, top, 5, h);
      rect(ctx, '#2b8f50', x0 + 6, top, 2, h);
      rect(ctx, '#8cf0b0', x0 + 3, top + 1, 1, h - 2);
      for (let y = top + 3; y < bottom - 1; y += 4) {
        rect(ctx, '#effff4', x0 + 4, y, 1, 1);
        rect(ctx, '#effff4', x0 + 6, y + 2, 1, 1);
      }
      rect(ctx, '#ff7aa8', x0 + 4, top - 1, 3, 1);
      rect(ctx, '#ffd23f', x0 + 5, top - 2, 1, 1);
    });
    return { img: finish(canvas), w: (n - 1) * 8 + 6, h: Math.max(...heights) };
  }
  /** A rusty orange conduit with a flared lip and bolts (`h` rows tall in all). */
  function pipe(h) {
    const { canvas, ctx } = make(22, h + 2);
    rect(ctx, '#e8803a', 3, 7, 16, h - 6);
    rect(ctx, '#c4602a', 15, 7, 4, h - 6);
    rect(ctx, '#ffb577', 4, 7, 2, h - 6);
    for (let y = 14; y < h; y += 9) rect(ctx, '#9a4719', 3, y, 16, 1);
    rect(ctx, '#f08a44', 1, 1, 20, 6);
    rect(ctx, '#ffc08a', 2, 2, 5, 3);
    rect(ctx, '#c4602a', 16, 2, 5, 4);
    rect(ctx, '#9a4719', 1, 6, 20, 1);
    for (const x of [5, 10, 15]) rect(ctx, '#ffe2c4', x, 3, 1, 1);
    return { img: finish(canvas), w: 18, h };
  }
  /** A fallen log: bark, a ring at the cut end. */
  function logSprite() {
    const { canvas, ctx } = make(22, 14);
    rect(ctx, '#a9683a', 4, 2, 16, 10);
    rect(ctx, '#7c4a26', 4, 9, 16, 3);
    for (const x of [8, 12, 16]) rect(ctx, '#7c4a26', x, 3, 1, 5);
    rect(ctx, '#c58a52', 5, 3, 14, 1);
    ellipse(ctx, '#e8c08c', 4, 7, 3, 5);
    ellipse(ctx, '#c8945a', 4, 7, 2, 3);
    ellipse(ctx, '#8a5a2e', 4, 7, 0, 1);
    ellipse(ctx, '#8a5a2e', 20, 7, 1, 5);
    return { img: finish(canvas), w: 18, h: 11 };
  }
  /** A jelly slime that wobbles as it walks (`squash` 0 = tall, 1 = wide) — the one monster that can be stomped. */
  function slime(squash) {
    const { canvas, ctx } = make(16, 12);
    const top = 2 + squash * 2;
    ellipse(ctx, '#6bd45a', 8, 10 - Math.round((10 - top) / 2), 7, Math.round((10 - top) / 2));
    rect(ctx, '#6bd45a', 1, 8, 14, 3);
    rect(ctx, '#46b043', 1, 9, 14, 2);
    rect(ctx, '#b6f2a2', 5, top + 1, 3, 1);
    const ey = 5 + squash;
    rect(ctx, '#ffffff', 4, ey, 3, 3);
    rect(ctx, '#ffffff', 9, ey, 3, 3);
    rect(ctx, '#1b1b3a', 4, ey + 1, 2, 2);
    rect(ctx, '#1b1b3a', 9, ey + 1, 2, 2);
    rect(ctx, '#1b3a1b', 4, ey - 1, 3, 1);
    rect(ctx, '#1b3a1b', 9, ey - 1, 3, 1);
    rect(ctx, '#1b3a1b', 6, 9, 4, 1);
    return { img: finish(canvas), w: 13, h: 9 };
  }
  function slimeFlat() {
    const { canvas, ctx } = make(16, 12);
    rect(ctx, '#6bd45a', 1, 8, 14, 3);
    rect(ctx, '#46b043', 1, 10, 14, 1);
    rect(ctx, '#1b3a1b', 4, 8, 2, 1);
    rect(ctx, '#1b3a1b', 10, 8, 2, 1);
    rect(ctx, '#b6f2a2', 6, 8, 3, 1);
    return { img: finish(canvas), w: 13, h: 3 };
  }
  /** A spiky beetle: it looks like the slime's tougher cousin and cannot be stomped (spikes on the shell). */
  function beetle(step) {
    const { canvas, ctx } = make(18, 13);
    ellipse(ctx, '#8b5cf6', 10, 7, 7, 3);
    rect(ctx, '#8b5cf6', 3, 8, 14, 3);
    rect(ctx, '#5a3bb5', 3, 10, 14, 1);
    rect(ctx, '#b39dff', 7, 5, 4, 1);
    for (const x of [6, 10, 14]) {
      rect(ctx, '#ffe27a', x, 1, 1, 1);
      rect(ctx, '#ffe27a', x - 1, 2, 3, 1);
      rect(ctx, '#e0a800', x - 1, 3, 3, 1);
    }
    rect(ctx, '#2a1f5c', 1, 7, 4, 3);
    rect(ctx, '#ff5d73', 2, 7, 1, 1);
    rect(ctx, '#2a1f5c', 4 + step, 11, 2, 1);
    rect(ctx, '#2a1f5c', 8 - step, 11, 2, 1);
    rect(ctx, '#2a1f5c', 12 + step, 11, 2, 1);
    return { img: finish(canvas), w: 15, h: 11 };
  }
  const BAT_WING = ['k.....', 'kk....', 'kkkk..', '.kkkkk', '..kkkk', '...kkk'];
  const BAT_MID = ['......', '......', 'kkkkk.', 'kkkkkk', '.kkkk.', '......'];
  /** A bat: wings up · level · down. Flies at the height of the head (duck) or at the height of the feet (jump). */
  function bat(flap) {
    const { canvas, ctx } = make(21, 11);
    const left = flap === 0 ? BAT_WING : flap === 1 ? BAT_MID : [...BAT_WING].reverse();
    const mirror = left.map((row) => [...row].reverse().join(''));
    stamp(ctx, left, { k: '#3a2370' }, 1, 1);
    stamp(ctx, mirror, { k: '#3a2370' }, 14, 1);
    // the lighter wing colour only on the leading edge of each wing
    left.forEach((row, r) => {
      const first = row.indexOf('k');
      if (first < 0) return;
      rect(ctx, '#6a4cc0', 1 + first, 1 + r, 1, 1);
      rect(ctx, '#6a4cc0', 19 - first, 1 + r, 1, 1);
    });
    ellipse(ctx, '#5b3aa8', 10, 6, 3, 3);
    rect(ctx, '#5b3aa8', 7, 2, 2, 2);
    rect(ctx, '#5b3aa8', 12, 2, 2, 2);
    rect(ctx, '#ff5d73', 8, 5, 1, 1);
    rect(ctx, '#ff5d73', 12, 5, 1, 1);
    rect(ctx, '#ffffff', 9, 8, 1, 1);
    rect(ctx, '#ffffff', 11, 8, 1, 1);
    return { img: finish(canvas), w: 14, h: 9 };
  }
  /** A rolling boulder: a round grey-brown rock with cracks and a lighter edge; the cracks turn with `turn` (0–3 quarter turns) as it rolls. */
  function boulder(turn) {
    const { canvas, ctx } = make(16, 16);
    ellipse(ctx, '#8d7e6e', 8, 8, 6, 6);
    ellipse(ctx, '#a89a88', 7, 6, 4, 4);
    rect(ctx, '#6a5d50', 4, 12, 9, 1);
    rect(ctx, '#6a5d50', 10, 10, 3, 1);
    rect(ctx, '#c9bdad', 5, 4, 3, 1);
    const cracks = [
      [[8, 5], [9, 6], [9, 7], [10, 8]],
      [[10, 8], [9, 9], [8, 10], [8, 11]],
      [[8, 11], [7, 10], [6, 9], [5, 8]],
      [[5, 8], [6, 7], [6, 6], [7, 5]],
    ][turn % 4];
    for (const [x, y] of cracks) rect(ctx, '#4c4136', x, y, 1, 1);
    rect(ctx, '#4c4136', 7, 7, 2, 2);
    return { img: finish(canvas), w: 12, h: 12 };
  }
  /** A wasp: yellow-and-black stripes, a stinger, two wings that beat (`flap` 0 = up, 1 = down). Flies on a slant. */
  function wasp(flap) {
    const { canvas, ctx } = make(20, 14);
    const wy = flap ? 5 : 1;
    ellipse(ctx, '#e8f4ff', 8, wy + 2, 3, 2);
    ellipse(ctx, '#e8f4ff', 12, wy + 2, 3, 2);
    rect(ctx, '#a8c4e8', 8, wy + 3, 5, 1);
    ellipse(ctx, '#ffc233', 10, 8, 6, 3);
    for (const x of [8, 12]) rect(ctx, '#2a1f5c', x, 6, 2, 5);
    rect(ctx, '#ffc233', 2, 7, 3, 3);
    rect(ctx, '#2a1f5c', 2, 8, 1, 1);
    rect(ctx, '#ff5d73', 1, 8, 1, 1);
    rect(ctx, '#2a1f5c', 16, 8, 3, 1);
    rect(ctx, '#2a1f5c', 18, 9, 1, 1);
    rect(ctx, '#fff6b8', 7, 6, 2, 1);
    return { img: finish(canvas), w: 13, h: 9 };
  }
  const HAZARDS = {
    boulder: [boulder(0), boulder(1), boulder(2), boulder(3)],
    wasp: [wasp(0), wasp(1)],
    cactusS: cactus([16]),
    cactusT: cactus([25]),
    cactusC: cactus([13, 20, 15]),
    pipeS: pipe(15),
    pipeT: pipe(27),
    log: logSprite(),
    slime: [slime(0), slime(1)],
    slimeFlat: slimeFlat(),
    beetle: [beetle(0), beetle(1)],
    bat: [bat(0), bat(1), bat(2)],
  };

  /* ───────── the world: layers that scroll at different speeds (themes: day / night) ───────── */
  /**
   * Palettes. The first five are for the light page theme (a day that goes on through noon, sunset and dusk), the second five for the dark one (five different nights);
   * the game takes the next one for every question, so the background is not the same two questions in a row.
   */
  const THEMES = {
    day: {
      sky: ['#79c8f5', '#8dd2f8', '#a1dbfa', '#b6e4fb', '#cbecfc', '#dff4fd', '#eefaff'],
      sun: '#fff6b8',
      cloud: '#ffffff', cloudShade: '#cfe6fb',
      city: '#9db9e8', cityWindow: '#c4d6f5',
      hillFar: '#6fc7a6', hillFarLight: '#8bd8b7',
      hillNear: '#3fae78', hillNearLight: '#5ec58f',
      bush: '#2c9a58', bushLight: '#46b872', bushDark: '#1e7a45',
      grass: ['#8be37a', '#4cc25a', '#2f9e44', '#1f7a35'], dirt: '#b9824a', dirtDark: '#8c5a2e', dirtLight: '#cf9a60',
      flower: ['#ff6b8b', '#ffd23f', '#ffffff'],
    },
    noon: {
      sky: ['#47c6e8', '#63d1ee', '#7edbf2', '#9ae4f6', '#b4ecf9', '#cdf3fb', '#e3f9fd'],
      sun: '#fffbd0',
      cloud: '#ffffff', cloudShade: '#bfe9f4',
      city: '#8fc0d8', cityWindow: '#c2e3f1',
      hillFar: '#7ccdb8', hillFarLight: '#9ae0cb',
      hillNear: '#2fa58d', hillNearLight: '#4fc0a7',
      bush: '#1f9477', bushLight: '#3ab394', bushDark: '#157459',
      grass: ['#9bef88', '#52cf6a', '#2fa853', '#1f8040'], dirt: '#c0884e', dirtDark: '#8f5d30', dirtLight: '#d6a066',
      flower: ['#ffffff', '#ffe066', '#ff8fab'],
    },
    sunset: {
      sky: ['#ff8f6b', '#ffa079', '#ffb288', '#ffc397', '#ffd3a7', '#ffe2ba', '#fff0d0'],
      sun: '#fff2b8',
      cloud: '#ffe3d0', cloudShade: '#f7b9a2',
      city: '#c98aa6', cityWindow: '#ffe2b8',
      hillFar: '#b777a6', hillFarLight: '#cf92bc',
      hillNear: '#7b5ba9', hillNearLight: '#9677c4',
      bush: '#4f8a4c', bushLight: '#6aa763', bushDark: '#386d38',
      grass: ['#cfdc6e', '#a3c24c', '#76a038', '#547a28'], dirt: '#c98a5c', dirtDark: '#98603a', dirtLight: '#dea072',
      flower: ['#ff5d8a', '#ffd23f', '#ffffff'],
    },
    dusk: {
      sky: ['#7766d8', '#8a78e2', '#9e89ea', '#b39af1', '#c9acf5', '#dcbff8', '#eed3fa'],
      sun: '#fff0c8',
      cloud: '#f6dcff', cloudShade: '#c9a8f0',
      city: '#7d79c4', cityWindow: '#ffe9a8',
      hillFar: '#6a62b8', hillFarLight: '#847cd0',
      hillNear: '#4a5aa2', hillNearLight: '#6072ba',
      bush: '#2f7068', bushLight: '#46908a', bushDark: '#215650',
      grass: ['#7be0a0', '#43bf80', '#2a9a64', '#1d7650'], dirt: '#9a7a6a', dirtDark: '#6e5448', dirtLight: '#b4947f',
      flower: ['#ffe066', '#ff8fd0', '#ffffff'],
    },
    mint: {
      sky: ['#8fdcc0', '#a1e4cc', '#b3ebd7', '#c4f1e1', '#d5f6ea', '#e5faf2', '#f3fdf9'],
      sun: '#fffbd6',
      cloud: '#ffffff', cloudShade: '#c6eee0',
      city: '#8fc3b0', cityWindow: '#d4f0e6',
      hillFar: '#80cf9c', hillFarLight: '#9de0b4',
      hillNear: '#3fa86e', hillNearLight: '#5cc487',
      bush: '#2f9658', bushLight: '#4cb574', bushDark: '#217641',
      grass: ['#b5f08a', '#6fd25a', '#3ea83e', '#2a802c'], dirt: '#b88a56', dirtDark: '#8a5f33', dirtLight: '#d0a46c',
      flower: ['#ff8fab', '#ffffff', '#ffd23f'],
    },
    night: {
      night: true,
      sky: ['#070b24', '#0b1236', '#101a4a', '#16215c', '#1e2c70', '#283a82', '#324794'],
      sun: '#f2f2ff',
      cloud: '#3b4690', cloudShade: '#27306e',
      city: '#1a2560', cityWindow: '#ffd166',
      hillFar: '#1d3f78', hillFarLight: '#27529a',
      hillNear: '#1a5a6e', hillNearLight: '#237789',
      bush: '#146048', bushLight: '#1d7d5c', bushDark: '#0e4a37',
      grass: ['#2fbf7a', '#1b9a5f', '#12724a', '#0c523a'], dirt: '#6b4a3a', dirtDark: '#4a3228', dirtLight: '#80594a',
      flower: ['#ff8fab', '#ffe066', '#cfe3ff'],
    },
    aurora: {
      night: true,
      sky: ['#04121f', '#06202e', '#083040', '#0c4252', '#115a5e', '#1a746a', '#258f78'],
      sun: '#e6fff4',
      cloud: '#2b7a7a', cloudShade: '#1d5a5e',
      city: '#12485a', cityWindow: '#b8ffe0',
      hillFar: '#135060', hillFarLight: '#1b6a7a',
      hillNear: '#0f6a62', hillNearLight: '#188579',
      bush: '#0e5c4a', bushLight: '#177a62', bushDark: '#0a4637',
      grass: ['#3fe0a0', '#22b87c', '#14895e', '#0d6446'], dirt: '#4a5a52', dirtDark: '#33403a', dirtLight: '#5d7066',
      flower: ['#9bffe0', '#ffe066', '#cfe3ff'],
    },
    violet: {
      night: true,
      sky: ['#140a2e', '#1d1042', '#2a1658', '#3a1f70', '#4d2a88', '#64389c', '#7d49b0'],
      sun: '#f5e8ff',
      cloud: '#5a3a9a', cloudShade: '#3e2874',
      city: '#2e1a68', cityWindow: '#ffd98a',
      hillFar: '#3d2a80', hillFarLight: '#5238a0',
      hillNear: '#2a2f78', hillNearLight: '#3a4294',
      bush: '#1c5a58', bushLight: '#28787a', bushDark: '#134543',
      grass: ['#46d6a0', '#27ae80', '#198560', '#116248'], dirt: '#5e4258', dirtDark: '#42293f', dirtLight: '#765370',
      flower: ['#ff9bd6', '#ffe066', '#e4d2ff'],
    },
    ember: {
      night: true,
      sky: ['#1a0b14', '#2a0f1e', '#3d1428', '#541a30', '#6e2236', '#8a2c3a', '#a63a40'],
      sun: '#ffe6d0',
      cloud: '#7a2c44', cloudShade: '#561e32',
      city: '#4a1a34', cityWindow: '#ffb86b',
      hillFar: '#5a2040', hillFarLight: '#76294f',
      hillNear: '#3e2a50', hillNearLight: '#533868',
      bush: '#27503e', bushLight: '#366a52', bushDark: '#1b3d2e',
      grass: ['#5fd48a', '#36ab68', '#228050', '#175c3a'], dirt: '#6e4438', dirtDark: '#4c2d26', dirtLight: '#855a4c',
      flower: ['#ffa06b', '#ffe066', '#ffd2d2'],
    },
    deep: {
      night: true,
      sky: ['#020a1a', '#05142d', '#081e40', '#0b2954', '#103568', '#16437d', '#1d5392'],
      sun: '#e8f4ff',
      cloud: '#24508a', cloudShade: '#183a68',
      city: '#0f2f66', cityWindow: '#8fd8ff',
      hillFar: '#0f3a6e', hillFarLight: '#174d8c',
      hillNear: '#0f4a66', hillNearLight: '#17627f',
      bush: '#0e5a58', bushLight: '#177874', bushDark: '#0a4442',
      grass: ['#35d0b0', '#1daa90', '#12806e', '#0c5c50'], dirt: '#4a5260', dirtDark: '#333a46', dirtLight: '#5e6878',
      flower: ['#8fd8ff', '#ffe066', '#cfe3ff'],
    },
  };
  /** The palettes in the order of the questions (round 1 gets the first, round 2 the second …), one list per page theme. */
  const ZONES = { day: ['day', 'noon', 'sunset', 'dusk', 'mint'], night: ['night', 'aurora', 'violet', 'ember', 'deep'] };

  function cloudTile(theme, seed) {
    const W = 640;
    const H = 90;
    const { canvas, ctx } = make(W, H);
    const rand = rng(seed);
    const count = 6;
    for (let i = 0; i < count; i++) {
      const cx = Math.round((i + 0.3 + rand() * 0.4) * (W / count));
      const cy = 24 + Math.floor(rand() * 40);
      const scale = 0.8 + rand() * 0.7;
      const parts = [[0, 0, 22, 9], [-18, 5, 16, 7], [18, 4, 17, 7], [-6, -6, 14, 8], [8, -4, 12, 7]];
      for (const copy of [-W, 0, W]) {
        for (const [dx, dy, rx, ry] of parts) ellipse(ctx, theme.cloud, cx + copy + Math.round(dx * scale), cy + Math.round(dy * scale), Math.round(rx * scale), Math.round(ry * scale));
        ctx.fillStyle = theme.cloudShade;
        ctx.fillRect(cx + copy - Math.round(36 * scale), cy + Math.round(9 * scale), Math.round(72 * scale), Math.round(3 * scale));
        ctx.clearRect(cx + copy - Math.round(40 * scale), cy + Math.round(12 * scale), Math.round(80 * scale), 30);
      }
    }
    return canvas;
  }
  function skylineTile(theme, seed) {
    const W = 512;
    const H = 74;
    const { canvas, ctx } = make(W, H);
    const rand = rng(seed);
    let x = 0;
    while (x < W) {
      const w = 14 + Math.floor(rand() * 18);
      const h = 22 + Math.floor(rand() * 44);
      const width = Math.min(w, W - x);
      rect(ctx, theme.city, x, H - h, width, h);
      rect(ctx, theme.cityWindow, x, H - h, width, 1);
      for (let wy = H - h + 4; wy < H - 4; wy += 6) {
        for (let wx = x + 3; wx < x + width - 3; wx += 5) if (rand() < 0.55) rect(ctx, theme.cityWindow, wx, wy, 2, 3);
      }
      if (rand() < 0.35) rect(ctx, theme.city, x + Math.floor(width / 2), H - h - 6, 1, 6);
      x += width + Math.floor(rand() * 6);
    }
    return canvas;
  }
  function hillTile(color, light, height, seed, w1, w2, base) {
    const W = 512;
    const { canvas, ctx } = make(W, height);
    const rand = rng(seed);
    const p1 = rand() * Math.PI * 2;
    const p2 = rand() * Math.PI * 2;
    for (let x = 0; x < W; x++) {
      const top = Math.floor(base - (Math.sin((2 * Math.PI * w1 * x) / W + p1) * 0.6 + Math.sin((2 * Math.PI * w2 * x) / W + p2) * 0.4) * (base - 6));
      const t = Math.max(0, top);
      rect(ctx, color, x, t, 1, height - t);
      rect(ctx, light, x, t, 1, 2);
      if ((x + t) % 2 === 0) rect(ctx, light, x, t + 3, 1, 1);
    }
    return canvas;
  }
  function bushTile(theme, seed) {
    const W = 512;
    const H = 56;
    const { canvas, ctx } = make(W, H);
    const rand = rng(seed);
    let x = 10;
    while (x < W - 10) {
      const kind = rand();
      for (const copy of [-W, 0, W]) {
        if (kind < 0.62) {
          const r = 9 + Math.floor(rand() * 7);
          ellipse(ctx, theme.bushDark, x + copy, H - 8, r + 3, r - 2);
          ellipse(ctx, theme.bush, x + copy - 2, H - 10, r + 1, r - 3);
          ellipse(ctx, theme.bushLight, x + copy - 4, H - 14, Math.max(3, r - 5), Math.max(2, r - 8));
        } else {
          const h = 28 + Math.floor(rand() * 16);
          for (let row = 0; row < h; row += 1) {
            const half = Math.max(1, Math.round((row / h) * 9));
            rect(ctx, row % 6 < 3 ? theme.bush : theme.bushDark, x + copy - half, H - 4 - h + row, half * 2 + 1, 1);
          }
          rect(ctx, '#5b3a22', x + copy - 1, H - 6, 3, 6);
        }
      }
      x += 34 + Math.floor(rand() * 56);
    }
    return canvas;
  }
  /** The ground: a grass edge and bricks of earth (a tile that repeats every 64 pixels), `height` rows tall. */
  function groundTile(theme, height) {
    const W = 64;
    const { canvas, ctx } = make(W, height);
    rect(ctx, theme.dirt, 0, 0, W, height);
    rect(ctx, theme.grass[0], 0, 0, W, 1);
    rect(ctx, theme.grass[1], 0, 1, W, 3);
    rect(ctx, theme.grass[2], 0, 4, W, 2);
    rect(ctx, theme.grass[3], 0, 6, W, 1);
    for (let x = 0; x < W; x += 4) rect(ctx, theme.grass[2], x, 7, 2, 1);
    for (let row = 0, y = 9; y < height; row++, y += 8) {
      rect(ctx, theme.dirtDark, 0, y, W, 1);
      const offset = row % 2 ? 8 : 0;
      for (let x = offset; x < W + 16; x += 16) rect(ctx, theme.dirtDark, x % W, y + 1, 1, 7);
      for (let x = offset + 2; x < W + 16; x += 16) rect(ctx, theme.dirtLight, x % W, y + 1, 5, 1);
    }
    return canvas;
  }
  /** A little hot-air balloon that drifts across the sky now and then. */
  function balloonSprite() {
    const { canvas, ctx } = make(20, 30);
    ellipse(ctx, '#8b5cf6', 10, 9, 8, 9);
    ellipse(ctx, '#4f7df3', 10, 9, 4, 9);
    ellipse(ctx, '#f472b6', 10, 9, 1, 9);
    rect(ctx, '#a79bff', 5, 4, 2, 2);
    rect(ctx, '#7a5a2b', 7, 19, 1, 4);
    rect(ctx, '#7a5a2b', 12, 19, 1, 4);
    rect(ctx, '#c58b3b', 6, 23, 8, 5);
    rect(ctx, '#8a5a1e', 6, 26, 8, 2);
    return outline(canvas, '#26306b');
  }

  /** Flowers, tufts and a signpost that stand on the ground and scroll with it (repeats every 640 pixels). */
  function decorTile(theme, seed) {
    const W = 640;
    const H = 20;
    const { canvas, ctx } = make(W, H);
    const rand = rng(seed);
    for (let x = 6; x < W - 6; x += 9 + Math.floor(rand() * 18)) {
      const kind = rand();
      if (kind < 0.45) {
        rect(ctx, theme.grass[1], x, H - 4, 1, 4);
        rect(ctx, theme.grass[1], x + 2, H - 3, 1, 3);
        rect(ctx, theme.grass[2], x + 1, H - 5, 1, 5);
      } else if (kind < 0.8) {
        const c = theme.flower[Math.floor(rand() * theme.flower.length)];
        rect(ctx, theme.grass[2], x, H - 5, 1, 5);
        rect(ctx, c, x - 1, H - 7, 3, 1);
        rect(ctx, c, x, H - 8, 1, 3);
        rect(ctx, '#ffd23f', x, H - 7, 1, 1);
      } else {
        ellipse(ctx, '#8a93a8', x, H - 2, 3, 2);
        rect(ctx, '#b4bccf', x - 1, H - 4, 2, 1);
      }
    }
    for (const sx of [150, 470]) {
      rect(ctx, '#6b4423', sx, H - 12, 2, 12);
      rect(ctx, '#d9a066', sx - 5, H - 17, 12, 7);
      rect(ctx, '#8a5a2b', sx - 5, H - 17, 12, 1);
      rect(ctx, '#8a5a2b', sx - 5, H - 11, 12, 1);
      rect(ctx, '#8a5a2b', sx + 1, H - 15, 4, 1);
    }
    return canvas;
  }
  /** `variant` changes the shapes of the clouds, skyline, hills and bushes a little, so two zones do not only differ by colour. */
  function world(name, groundHeight, variant = 0) {
    const theme = THEMES[name];
    const s = variant * 17;
    return {
      name,
      theme,
      night: Boolean(theme.night),
      clouds: cloudTile(theme, 11 + s),
      city: skylineTile(theme, 5 + s),
      hillFar: hillTile(theme.hillFar, theme.hillFarLight, 70, 21 + s, 2 + (variant % 2), 5 + (variant % 3), 52),
      hillNear: hillTile(theme.hillNear, theme.hillNearLight, 56, 33 + s, 3, 7 - (variant % 2), 38),
      bushes: bushTile(theme, 41 + s),
      ground: groundTile(theme, groundHeight),
      decor: decorTile(theme, 77 + s),
    };
  }

  window.BLK_ART = {
    PLAYER: { w: PLAYER_W, h: PLAYER_H, anchor: PLAYER_ANCHOR },
    BLOCK,
    frames: FRAMES,
    eyes: Object.keys(EYES),
    block: { question: questionBlock(), shine: [4, 12, 20, 28, 36].map(slantedShine), used: usedBlock() },
    balloon: balloonSprite(),
    coins: COINS,
    star: (color, size) => starFrame(color, size),
    hazards: HAZARDS,
    world,
    themes: THEMES,
    zones: ZONES,
    rotate,
    rng,
    ellipse,
  };
})();
