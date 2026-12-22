/*
 * Runs the block runner (the game page alone, no server) with the dodging learner of blocks-bot.js on a FAKE clock, so that a whole attempt takes seconds instead of minutes:
 * Playwright's page.clock drives requestAnimationFrame and performance.now one 16 ms frame at a time and the learner looks at the game and presses keys after every frame.
 * The server is replaced by a stub that calls every block right (and a timeout wrong): what is measured is the dodging, the walking and the time — nothing else.
 *
 *   node tests/player/blocks-sim.mjs --root <folder with labs/ and assets/css/> --runs 40 --bot human --label new [--hp 3] [--lives 3] [--mode run] [--course a,b,c --start 40]
 *   (`--lives 3` = the server forgives the first two wrong answers of an attempt like the real one; the default 1 is the old rule (the first wrong answer ends it). `--accuracy 0.8` = the learner picks the right block 80 % of the time (a seeded dice;
 *   default 1 = always right: only the dodging is measured). `perfectRate` = attempts that reached the end with no wrong answer; `avgRounds` = right answers per attempt = the points of that attempt ÷ 15.)
 *
 * Used by tests/player/blocks-fair.e2e.mjs; the CLI prints the table of the report (clear rate, hits per attempt, speed…).
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

export const PROFILES = {
  perfect: { dMin: 0, dMax: 0, sigma: 0, pressJit: 0, holdJit: 0, delta: 1, read: [0, 0], readDelay: 0 },
  human: { dMin: 0.15, dMax: 0.25, sigma: 0.03, pressJit: 1.5, holdJit: 1, delta: 3, read: [1.5, 3.5], readDelay: 0.2 },
  slow: { dMin: 0.25, dMax: 0.35, sigma: 0.05, pressJit: 2.5, holdJit: 2, delta: 3, read: [2.5, 4.5], readDelay: 0.3 },
  /** reads the whole question first (4–7 s) before it walks: for the question that takes long */
  reader: { dMin: 0.25, dMax: 0.35, sigma: 0.05, pressJit: 2.5, holdJit: 2, delta: 3, read: [4, 7], readDelay: 0.3 },
};

export async function startSim({ root = process.cwd(), size = { width: 1280, height: 720 } } = {}) {
  const ROOT = resolve(root);
  const server = http.createServer(async (req, res) => {
    try {
      const path = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
      if (!path.startsWith(ROOT)) throw new Error('outside');
      const body = await readFile(path);
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  for (const options of [process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try {
      browser = await chromium.launch({ ...options, args: ['--no-first-run', '--disable-background-networking', '--disable-gpu'] });
      break;
    } catch {}
  }
  if (!browser) throw new Error('no browser');
  const modelSrc = await readFile(join(HERE, 'blocks-model.js'), 'utf8');
  const botSrc = await readFile(join(HERE, 'blocks-bot.js'), 'utf8');

  /**
   * One attempt. Options: seed, profile (name or the bot's options), config (HL_GAME.config), rounds (questions to play, default 10), maxFrames, onFrame(state) for a look at every frame,
   * stopAt(state) → true to end it early (e.g. after the first stretch).
   */
  async function run({ seed = 1, profile = 'human', config = {}, rounds = 10, maxFrames = 60 * 60 * 6, stopAt = null, viewport = size, step = 2, trace = false, lives = 1, accuracy = 1 } = {}) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await page.clock.install({ time: 0 });
    // paused: time only moves with runFor, so a result does not depend on how busy the machine is
    await page.clock.pauseAt(1_000_000);
    await page.goto(`${base}/labs/ch-copilot-quiz-blocks/game/index.html`);
    for (let i = 0; i < 40 && !(await page.evaluate(() => window.__blkReady)); i++) await page.clock.runFor(50);
    await page.addScriptTag({ content: modelSrc });
    await page.addScriptTag({ content: botSrc });
    const bot = typeof profile === 'string' ? PROFILES[profile] : profile;
    await page.evaluate(
      ([cfg, botOptions, count, livesOfRun, knows, seedOfRun]) => {
        const HL = window.HL_GAME;
        Object.assign(HL.config, cfg);
        // the server is a stub: every block is right (`knows` = the share of blocks a learner picks right: a seeded dice), the end of the time is wrong. With `lives` ≥ 2 it forgives the wrong answers like the real one (the run ends at the `lives`-th)
        let wrong = 0;
        let dice = (seedOfRun * 2654435761) >>> 0;
        const roll = () => {
          dice = (dice + 0x6d2b79f5) | 0;
          let t = Math.imul(dice ^ (dice >>> 15), 1 | dice);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const extra = (ended) => (livesOfRun > 1 ? { wrong, ended } : {});
        HL.judge = (payload) => {
          const miss = payload.timeout || (knows < 1 && roll() >= knows);
          if (!miss) return Promise.resolve({ correct: true, timeout: false, answer: payload.lane, explanation: 'a\nb\nc', best: null, ...extra(false) });
          wrong += 1;
          return Promise.resolve({ correct: false, timeout: Boolean(payload.timeout), answer: payload.timeout || payload.lane !== 0 ? 0 : 1, explanation: 'a\nb\nc', best: null, ...extra(wrong >= livesOfRun) });
        };
        const ids = window.BLOCK_QUESTIONS.map((q) => q.id).slice(0, count);
        window.postMessage({ hl: 'host', v: 2, type: 'attempt', order: ids, layout: ids.map(() => [0, 1, 2, 3]), bestRounds: 0 }, location.origin);
        window.__bot = window.BLK_BOT.create(botOptions);
      },
      [{ seed, ...config }, { ...bot, seed, step }, rounds, lives, accuracy, seed],
    );
    await page.clock.runFor(50);
    await page.evaluate(() => document.getElementById('btn-start').click());
    let result = null;
    let frames = 0;
    let stopped = false;
    let topSpeed = 0;
    const trail = [];
    for (; frames < maxFrames; frames += step) {
      await page.clock.runFor(16 * step);
      const step_ = await page.evaluate((withTrace) => {
        const r = window.__bot.tick();
        const s = window.HL_GAME.state;
        const out = { ...r, sub: s.sub, round: s.round, ticks: s.ticks, speed: s.speed };
        if (withTrace) out.snap = { t: s.ticks, gy: s.view.gy, py: Math.round((s.view.gy - s.player.y) * 10) / 10, vy: Math.round(s.player.vy), og: s.player.onGround, duck: s.player.duck, hp: s.hp, hz: s.hazards.filter((h) => h.state === 'live').map((h) => `${h.sprite}@${h.x}/${h.y}`) };
        return out;
      }, trace);
      if (trace) trail.push(step_.snap);
      topSpeed = Math.max(topSpeed, step_.speed ?? 0);
      if (stopAt && stopAt(step_)) {
        stopped = true;
        break;
      }
      if (step_.done) break;
    }
    result = await page.evaluate(() => {
      const s = window.HL_GAME.state;
      return { ...window.__bot.result(), hp: s.hp, hits: s.hits, ticks: s.ticks, round: s.round, dodges: s.dodges };
    });
    await context.close();
    return { ...result, frames, seed, stopped, errors, topSpeed, timedOut: frames >= maxFrames, ...(trace ? { trail } : {}) };
  }
  /** The collision sizes { sprite: { w, h } } of the real sprites (Art.hazards, without the flat slime). */
  async function sizes() {
    const context = await browser.newContext({ viewport: size });
    const page = await context.newPage();
    await context.route('https://cdn.jsdelivr.net/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await page.goto(`${base}/labs/ch-copilot-quiz-blocks/game/index.html`);
    await page.waitForFunction(() => window.BLK_ART);
    const out = await page.evaluate(() =>
      Object.fromEntries(
        Object.entries(window.BLK_ART.hazards)
          .filter(([name]) => name !== 'slimeFlat')
          .map(([name, sprite]) => {
            const first = Array.isArray(sprite) ? sprite[0] : sprite;
            return [name, { w: first.w, h: first.h }];
          }),
      ),
    );
    await context.close();
    return out;
  }
  return { run, sizes, base, close: async () => { await browser.close(); server.close(); } };
}

/** Plays `runs` attempts (a few at a time) and returns their results. */
export async function many(sim, runs, options = {}, parallel = 5) {
  const out = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (;;) {
        const i = next++;
        if (i >= runs) return;
        out[i] = await sim.run({ ...options, seed: (options.seed ?? 1000) + i });
      }
    }),
  );
  return out;
}

export function summarize(results) {
  const n = results.length;
  const sum = (f) => results.reduce((a, r) => a + f(r), 0);
  const cleared = results.filter((r) => r.outcome?.kind === 'victory').length;
  const down = results.filter((r) => r.outcome?.kind === 'down');
  const secs = results.flatMap((r) => r.seconds ?? []).map((x) => x.secs).sort((a, b) => a - b);
  const q = (p) => (secs.length ? secs[Math.min(secs.length - 1, Math.floor(secs.length * p))] : null);
  const hitsRun = sum((r) => r.hurts.filter((h) => !h.q).length);
  const hitsQ = sum((r) => r.hurts.filter((h) => h.q).length);
  return {
    runs: n,
    clearRate: cleared / n,
    perfectRate: results.filter((r) => r.outcome?.kind === 'victory' && !r.wrongs).length / n,
    downInRun: down.filter((r) => !r.outcome.inQuestion).length,
    downInQuestion: down.filter((r) => r.outcome.inQuestion).length,
    timeouts: results.filter((r) => r.outcome?.kind === 'timeout').length,
    hitsPerAttempt: (hitsRun + hitsQ) / n,
    hitsRunPerAttempt: hitsRun / n,
    hitsQuestionPerAttempt: hitsQ / n,
    avgRounds: sum((r) => r.rounds) / n,
    secsMedian: q(0.5),
    secsP90: q(0.9),
    secsMax: secs.at(-1) ?? null,
    topSpeed: Math.max(...results.map((r) => r.topSpeed ?? 0)),
    errors: results.flatMap((r) => r.errors),
  };
}

/**
 * One row per running pattern of course.js: a stretch made of that pattern alone (it repeats as often as it fits), started as if `start` seconds had been run (the speed).
 * hitsPerStretch = hearts lost per stretch · clean = share of the stretches without a hit.
 */
export async function patternTable(sim, { profile = 'human', runs = 8, start = 40, ids = null, parallel = 12 } = {}) {
  await import('../../labs/ch-copilot-quiz-blocks/game/course.js');
  const list = ids ?? globalThis.BLK_COURSE.IDS;
  const rows = [];
  for (const id of list) {
    const results = await many(sim, runs, { profile, config: { course: [id], runStart: start, questionHazards: false, hp: 3 }, rounds: 1, seed: 5000, stopAt: (s) => s.sub === 'runin' || s.sub === 'play' }, parallel);
    const hits = results.reduce((a, r) => a + r.hurts.length, 0);
    rows.push({ id, hitsPerStretch: Math.round((hits / runs) * 100) / 100, clean: results.filter((r) => r.hurts.length === 0).length / runs, down: results.filter((r) => r.outcome?.kind === 'down').length });
  }
  return rows;
}

/** One row per kind of thing that flies in during a question: three of them in a row (2 s apart) while one question is played. */
export async function questionTable(sim, { profile = 'human', runs = 12, ids = null, parallel = 12, round = 1 } = {}) {
  await import('../../labs/ch-copilot-quiz-blocks/game/course.js');
  const list = ids ?? Object.keys(globalThis.BLK_COURSE.QUESTION_TYPES);
  const rows = [];
  for (const id of list) {
    const results = await many(sim, runs, { profile, config: { runHazards: false, runSeconds: 1, questionHazards: true, questionCourse: [{ id, t: 1.2 }, { id, t: 3.4 }, { id, t: 5.6 }], hp: 3 }, rounds: 1, seed: 7000 }, parallel);
    const hits = results.reduce((a, r) => a + r.hurts.length, 0);
    const secs = results.flatMap((r) => r.seconds).map((x) => x.secs).sort((a, b) => a - b);
    rows.push({ id, hitsPerQuestion: Math.round((hits / runs) * 100) / 100, clean: results.filter((r) => r.hurts.length === 0).length / runs, timeouts: results.filter((r) => r.outcome?.kind === 'timeout').length, medianSecs: secs[Math.floor(secs.length / 2)] ?? null });
  }
  return rows;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
  const sim = await startSim({ root: args.root ?? process.cwd() });
  if (args.patterns || args.qtypes) {
    const overrides = Object.fromEntries(String(args.set ?? '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split('='); return [k, v.includes(':') ? v.split(':').map(Number) : Number(v)]; }));
    const profile = { ...PROFILES[args.bot ?? 'human'], ...overrides };
    const rows = args.patterns
      ? await patternTable(sim, { profile, runs: Number(args.runs ?? 8), start: Number(args.start ?? 40), ids: args.ids ? String(args.ids).split(',') : null })
      : await questionTable(sim, { profile, runs: Number(args.runs ?? 12), ids: args.ids ? String(args.ids).split(',') : null });
    console.table(rows);
    await sim.close();
    process.exit(0);
  }
  const config = {};
  if (args.hp) config.hp = Number(args.hp);
  if (args.rs) config.roundSeconds = Number(args.rs);
  if (args.course) config.course = String(args.course).split(',');
  if (args.start) config.runStart = Number(args.start);
  if (args.qs === 'off') config.questionHazards = false;
  const started = Date.now();
  const overrides = Object.fromEntries(String(args.set ?? '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split('='); return [k, v.includes(':') ? v.split(':').map(Number) : Number(v)]; }));
  const profile = { ...PROFILES[args.bot ?? 'human'], ...overrides };
  const results = await many(sim, Number(args.runs ?? 10), { profile, config, rounds: Number(args.rounds ?? 10), seed: Number(args.seed ?? 1000), lives: Number(args.lives ?? 1), accuracy: Number(args.accuracy ?? 1) }, Number(args.parallel ?? 5));
  console.log(JSON.stringify({ label: args.label ?? '', bot: args.bot ?? 'human', set: args.set ?? '', ...summarize(results), wallSeconds: Math.round((Date.now() - started) / 1000) }, null, 1));
  if (args.dump) console.log(JSON.stringify(results.map((r) => ({ seed: r.seed, outcome: r.outcome, rounds: r.rounds, hurts: r.hurts.map((h) => `${h.phase}:${h.reason}${h.pattern ? `/${h.pattern}` : ''}@${h.round}`) })), null, 1));
  await sim.close();
}
